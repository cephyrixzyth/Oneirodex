"""Shared account-deletion relation handling for Flask and native routes."""
from __future__ import annotations

import hashlib
import os
import re
from pathlib import Path

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError

from oneirodex.utils.periodic_worker import PeriodicWorker

_ABSOLUTE_PATH_PATTERN = re.compile(
    r'(?<![\w])(?:[A-Za-z]:\\|\\\\)[^\s\'"<>|]+'
    r'|(?<![:/\w])/(?:[^\s\'"<>|]+)',
)


def _storage_roots() -> tuple[Path, Path]:
    from oneirodex.utils.runtime_config import get_runtime_config
    from oneirodex.utils.library_paths import library_dir

    config = get_runtime_config() or {}
    upload = Path(config.get('UPLOAD_FOLDER') or library_dir()).resolve()
    saves = Path(config.get('EMULATOR_SAVES_PATH') or (upload / 'saves')).resolve()
    return upload, saves


def _relative_path(root: Path, path: str) -> str:
    target = Path(os.path.abspath(path))
    try:
        return target.relative_to(root).as_posix()
    except ValueError as exc:
        raise ValueError('User file is outside its configured storage root') from exc


def _user_file_candidates(session, user) -> list[tuple[str, str, str]]:
    """Return (kind, resolved root, relative file) candidates, never caller paths."""
    from oneirodex.models import (
        ChatMessageAttachment,
        EmulatorSave,
        EmulatorSaveGeneration,
    )
    from oneirodex.utils.avatar import AVATAR_URL_PREFIX, is_shipped_avatar

    upload_root, saves_root = _storage_roots()
    candidates: set[tuple[str, str, str]] = set()

    avatar_path = user.avatarpath or ''
    if avatar_path.startswith(AVATAR_URL_PREFIX) and not is_shipped_avatar(avatar_path):
        filename = Path(avatar_path).name
        if filename and filename == avatar_path[len(AVATAR_URL_PREFIX):]:
            for name in (filename, _thumbnail_name(filename)):
                candidates.add(('avatar', str(upload_root), f'images/avatars_users/{name}'))

    attachments = session.execute(
        select(ChatMessageAttachment.file_name).where(
            ChatMessageAttachment.uploaded_by_user_id == user.id,
        ),
    ).scalars()
    for filename in attachments:
        if filename and Path(filename).name == filename:
            candidates.add(('attachment', str(upload_root), f'chat-attachments/{filename}'))

    saves = list(session.execute(
        select(EmulatorSave).where(EmulatorSave.user_id == user.id),
    ).scalars())
    save_paths: set[str] = {row.storage_path for row in saves if row.storage_path}
    save_ids = [row.id for row in saves]
    if save_ids:
        save_paths.update(
            path for path in session.execute(
                select(EmulatorSaveGeneration.storage_path).where(
                    EmulatorSaveGeneration.save_id.in_(save_ids),
                ),
            ).scalars() if path
        )
    for path in save_paths:
        relative = _relative_path(saves_root, path)
        candidates.add(('save', str(saves_root), relative))

    from oneirodex.models import PcSaveSnapshot
    from oneirodex.utils.pc_save_sync import pc_saves_root

    pc_root = pc_saves_root()
    for game_uuid, revision in session.execute(
        select(PcSaveSnapshot.game_uuid, PcSaveSnapshot.revision).where(
            PcSaveSnapshot.user_id == user.id,
        ),
    ).all():
        if game_uuid and Path(game_uuid).name == game_uuid:
            candidates.add(('pc_save', str(pc_root), f'{int(user.id)}/{game_uuid}/{int(revision)}.zip'))

    from oneirodex.models import RetroarchFile, RetroarchFileVersion
    from oneirodex.utils.retroarch_sync import blob_name, storage_root

    retroarch_root = str(storage_root())
    for file_id, version in session.execute(
        select(RetroarchFile.id, RetroarchFileVersion.version)
        .join(RetroarchFileVersion, RetroarchFileVersion.file_id == RetroarchFile.id)
        .where(RetroarchFile.user_id == user.id),
    ).all():
        candidates.add(('retroarch', retroarch_root, blob_name(user.id, file_id, version)))

    return sorted(candidates)


def _thumbnail_name(filename: str) -> str:
    stem, extension = os.path.splitext(filename)
    return f'{stem}_thumbnail{extension}'


def _candidate_still_referenced(
    session, kind: str, root: str, relative: str, *, exclude_user_id: int | None = None,
) -> bool:
    from oneirodex.models import (
        ChatMessageAttachment,
        CustomEmoji,
        EmulatorSave,
        EmulatorSaveGeneration,
        User,
    )
    from oneirodex.utils.avatar import AVATAR_URL_PREFIX

    absolute = os.path.abspath(Path(root) / relative)
    if kind == 'game_image':
        from oneirodex.models import Game, Image, Library
        from oneirodex.utils.image_paths import image_path_under_save_dir

        target = Path(root) / relative
        for column in (Image.url, Library.image_url, Game.cover):
            names = session.scalars(select(column).where(column.endswith(target.name, autoescape=True)))
            if any(image_path_under_save_dir(url, root) == target for url in names):
                return True
        return False
    if kind == 'avatar':
        name = Path(relative).name
        stem, extension = os.path.splitext(name)
        if stem.endswith('_thumbnail'):
            name = f'{stem[:-10]}{extension}'
        stored = AVATAR_URL_PREFIX + name
        statement = select(User.id).where(User.avatarpath == stored)
        if exclude_user_id is not None:
            statement = statement.where(User.id != exclude_user_id)
        return session.execute(statement.limit(1)).first() is not None
    if kind == 'attachment':
        return session.execute(
            select(ChatMessageAttachment.id).where(
                ChatMessageAttachment.file_name == Path(relative).name,
            ).limit(1),
        ).first() is not None
    if kind == 'custom_emoji':
        return session.execute(
            select(CustomEmoji.id).where(
                CustomEmoji.file_name == Path(relative).name,
            ).limit(1),
        ).first() is not None
    if kind == 'save':
        return (
            session.execute(
                select(EmulatorSave.id).where(EmulatorSave.storage_path == absolute).limit(1),
            ).first() is not None
            or session.execute(
                select(EmulatorSaveGeneration.id).where(
                    EmulatorSaveGeneration.storage_path == absolute,
                ).limit(1),
            ).first() is not None
        )
    if kind == 'pc_save':
        from oneirodex.models import PcSaveSnapshot

        parts = Path(relative).parts
        if len(parts) != 3 or not parts[0].isdigit() or not parts[2].removesuffix('.zip').isdigit():
            return False
        return session.execute(
            select(PcSaveSnapshot.id).where(
                PcSaveSnapshot.user_id == int(parts[0]),
                PcSaveSnapshot.game_uuid == parts[1],
                PcSaveSnapshot.revision == int(parts[2].removesuffix('.zip')),
            ).limit(1),
        ).first() is not None
    if kind == 'retroarch':
        from oneirodex.models import RetroarchFileVersion

        file_id, _, version = Path(relative).stem.partition('-')
        return file_id.isdigit() and version.isdigit() and session.execute(
            select(RetroarchFileVersion.id).where(
                RetroarchFileVersion.file_id == int(file_id),
                RetroarchFileVersion.version == int(version),
            ).limit(1),
        ).first() is not None
    raise ValueError('Unknown user deletion file kind')


def _enqueue_file_candidates(
    session,
    candidates: list[tuple[str, str, str]],
    *,
    exclude_avatar_user_id: int | None = None,
) -> list[int]:
    from oneirodex.models import UserDeletionFileJob

    job_ids = []
    for kind, root, relative in candidates:
        if _candidate_still_referenced(
            session,
            kind,
            root,
            relative,
            exclude_user_id=exclude_avatar_user_id if kind == 'avatar' else None,
        ):
            existing = session.execute(
                select(UserDeletionFileJob).where(
                    UserDeletionFileJob.root_path == root,
                    UserDeletionFileJob.relative_path == relative,
                ).limit(1),
            ).scalars().first()
            if existing is not None:
                session.delete(existing)
            continue
        job = session.execute(
            select(UserDeletionFileJob).where(
                UserDeletionFileJob.root_path == root,
                UserDeletionFileJob.relative_path == relative,
            ).limit(1),
        ).scalars().first()
        if job is None:
            path_key = hashlib.sha256(f'{root}\0{relative}'.encode('utf-8')).hexdigest()
            job = UserDeletionFileJob(
                path_key=path_key,
                root_path=root,
                relative_path=relative,
            )
            try:
                with session.begin_nested():
                    session.add(job)
                    session.flush()
            except IntegrityError:
                job = session.execute(
                    select(UserDeletionFileJob).where(
                        UserDeletionFileJob.root_path == root,
                        UserDeletionFileJob.relative_path == relative,
                    ).limit(1),
                ).scalars().first()
                if job is None:
                    raise
        job_ids.append(job.id)
    session.flush()
    return job_ids


def _image_identity(target: Path):
    stat = target.lstat()
    return f'{stat.st_dev}:{stat.st_ino}:{stat.st_size}:{stat.st_mtime_ns}'


def enqueue_game_image_cleanup(session, urls, image_root):
    """Queue only verified existing local artwork after removing its database references."""
    from oneirodex.models import UserDeletionFileJob
    from oneirodex.utils.image_paths import image_path_under_save_dir

    root = Path(image_root).resolve()
    for url in set(urls):
        path = image_path_under_save_dir(url, root)
        if path is None or path.is_symlink() or not path.is_file():
            continue
        identity = _image_identity(path)
        relative = path.relative_to(root).as_posix()
        for job_id in _enqueue_file_candidates(session, [('game_image', str(root), relative)]):
            session.get(UserDeletionFileJob, job_id).image_identity = identity


def enqueue_avatar_replacement_cleanup(
    session, app, user_id: int, previous_path: str | None, new_path: str | None,
) -> list[int]:
    """Queue old avatar bytes in the same transaction as the avatar pointer update."""
    from oneirodex.utils.avatar import AVATAR_URL_PREFIX, is_shipped_avatar

    if not previous_path or previous_path == new_path:
        return []
    if not previous_path.startswith(AVATAR_URL_PREFIX) or is_shipped_avatar(previous_path):
        return []
    filename = Path(previous_path).name
    if not filename or filename != previous_path[len(AVATAR_URL_PREFIX):]:
        return []
    upload_root = Path(app.config.get('UPLOAD_FOLDER') or _storage_roots()[0]).resolve()
    stem, extension = os.path.splitext(filename)
    candidates = [
        ('avatar', str(upload_root), f'images/avatars_users/{filename}'),
        ('avatar', str(upload_root), f'images/avatars_users/{stem}_thumbnail{extension}'),
    ]
    return _enqueue_file_candidates(
        session, candidates, exclude_avatar_user_id=user_id,
    )


def process_pending_file_jobs(session, *, limit: int = 100) -> int:
    """Purge queued files safely; return the number still awaiting cleanup."""
    from oneirodex.models import UserDeletionFileJob

    jobs = list(session.execute(
        select(UserDeletionFileJob)
        .where(UserDeletionFileJob.state.in_(('pending', 'failed')))
        .order_by(UserDeletionFileJob.id)
        .limit(limit)
        .with_for_update(skip_locked=True),
    ).scalars())
    for job in jobs:
        job.attempts += 1
        try:
            root = Path(job.root_path).resolve()
            relative = Path(job.relative_path)
            expected_key = hashlib.sha256(
                f'{job.root_path}\0{job.relative_path}'.encode('utf-8'),
            ).hexdigest()
            if job.path_key != expected_key:
                raise ValueError('path_key_mismatch')
            if relative.is_absolute() or '..' in relative.parts:
                raise ValueError('unsafe_relative_path')
            target = root / relative
            parent = target.parent
            while parent != root:
                if parent.is_symlink():
                    raise ValueError('unsafe_symlink_parent')
                parent = parent.parent
            if target.is_symlink():
                raise ValueError('unsafe_symlink_target')
            target.parent.resolve().relative_to(root)
            if job.image_identity is not None and target.exists():
                if (_image_identity(target) != job.image_identity or
                        _candidate_still_referenced(session, 'game_image', str(root), relative.as_posix())):
                    session.delete(job)
                    continue
            target.unlink(missing_ok=True)
            session.delete(job)
        except Exception as exc:  # retain a path-free retry record
            job.state = 'failed'
            job.last_error_code = (
                'unsafe_path' if isinstance(exc, ValueError)
                else type(exc).__name__[:64]
            )
    session.commit()
    return int(session.execute(
        select(func.count()).select_from(UserDeletionFileJob).where(
            UserDeletionFileJob.state.in_(('pending', 'failed')),
        ),
    ).scalar_one())


def delete_user_account(session, user) -> int:
    """Delete DB-owned data atomically, then purge safe owned files after commit."""
    candidates = _user_file_candidates(session, user)
    anonymize_user_audit_events(session, user)
    anonymize_user_retained_content(session, user)
    delete_user_owned_rows(session, user)
    session.delete(user)
    session.flush()
    job_ids = _enqueue_file_candidates(session, candidates)
    session.commit()
    try:
        process_pending_file_jobs(session)
        if not job_ids:
            return 0
        from oneirodex.models import UserDeletionFileJob
        return int(session.execute(
            select(func.count()).select_from(UserDeletionFileJob).where(
                UserDeletionFileJob.id.in_(job_ids),
                UserDeletionFileJob.state.in_(('pending', 'failed')),
            ),
        ).scalar_one())
    except Exception:
        session.rollback()
        return max(1, len(job_ids))


_cleanup_worker = PeriodicWorker('user-deletion-file-cleanup')


def start_file_cleanup_worker(app, *, interval_seconds: int = 60):
    """Retry committed file jobs when the app starts and until shutdown."""
    def run_once():
        from oneirodex.runtime_native.db_session import native_db

        with app.app_context():
            from oneirodex.utils.security import get_allowed_base_directories
            from oneirodex.utils.services.game_disk_delete import reconcile_game_disk_deletions

            try:
                pending = reconcile_game_disk_deletions(
                    native_db.session, allowed_bases=get_allowed_base_directories(app),
                )
                if pending:
                    app.logger.warning('Game disk deletion recovery remains pending (%s jobs)', pending)
            except Exception as exc:
                native_db.session.rollback()
                app.logger.warning('Game disk deletion recovery failed (%s)', type(exc).__name__)
            try:
                from oneirodex.utils.services.update_moves import reconcile_update_moves

                review = reconcile_update_moves(native_db.session)
                if review:
                    app.logger.warning('Organize updates: %s interrupted move(s) need review', review)
            except Exception as exc:
                native_db.session.rollback()
                app.logger.warning('Organize updates recovery failed (%s)', type(exc).__name__)
            try:
                remaining = process_pending_file_jobs(native_db.session)
                if remaining:
                    app.logger.warning('Account deletion file cleanup remains pending (%s jobs)', remaining)
            except Exception as exc:
                native_db.session.rollback()
                app.logger.warning('Account deletion file cleanup retry failed (%s)', type(exc).__name__)

    return _cleanup_worker.start(run_once, interval=interval_seconds)


def anonymize_user_audit_events(session, user) -> None:
    """Keep useful audit history while removing direct identifiers for a user."""
    from oneirodex.models import SystemEvents

    identifiers = [value for value in (user.name, user.email, user.user_id) if value]
    predicates = [SystemEvents.audit_user == user.id]
    predicates.extend(
        SystemEvents.event_text.icontains(value, autoescape=True)
        for value in identifiers
    )
    events = session.execute(
        select(SystemEvents).where(or_(*predicates)).with_for_update()
    ).scalars()
    for event in events:
        own_event = event.audit_user == user.id
        text = _replace_identifiers(event.event_text, identifiers)
        if own_event:
            # Paths are only scrubbed from this account's own events; rows that
            # merely matched the name search belong to other people's history.
            text = _ABSOLUTE_PATH_PATTERN.sub('[redacted path]', text)
        if text != event.event_text:
            event.event_text = text
        if own_event:
            event.audit_user = None


def _redact_notification_payload(value, identifiers: list[str], user_id: int, key=None):
    if isinstance(value, dict):
        return {
            name: _redact_notification_payload(item, identifiers, user_id, name)
            for name, item in value.items()
        }
    if isinstance(value, list):
        return [
            _redact_notification_payload(item, identifiers, user_id, key)
            for item in value
        ]
    if isinstance(value, str):
        return _redact_account_text(value, identifiers)
    if key and str(key).casefold() in {'user_id', 'actor_user_id', 'member_id'}:
        if value == user_id:
            return None
    return value


def anonymize_user_retained_content(session, user) -> None:
    """Keep shared records while removing direct identifiers from retained text."""
    from oneirodex.models import (
        Announcement,
        GameCollection,
        GameRelatedMedia,
        GameRequest,
        PcCheat,
        SupportTicket,
        UnmatchedFolder,
        UserNotification,
    )

    identifiers = [value for value in (user.name, user.email, user.user_id) if value]
    retained_text = (
        (Announcement, Announcement.author_user_id, ('title', 'body')),
        (GameRelatedMedia, GameRelatedMedia.created_by_user_id,
         ('title', 'creator', 'summary', 'external_url', 'cover_url')),
        (PcCheat, PcCheat.created_by_user_id, ('label', 'payload', 'notes')),
        (GameRequest, GameRequest.resolved_by_user_id, ('title', 'notes')),
        (SupportTicket, SupportTicket.resolved_by_user_id,
         ('title', 'body', 'area', 'role_at_submit', 'deploy_hint', 'client_hint',
          'url_hint', 'logs', 'github_issue_url')),
    )
    for model, actor_column, fields in retained_text:
        rows = session.execute(
            select(model).where(actor_column == user.id).with_for_update()
        ).scalars()
        for row in rows:
            for field in fields:
                value = getattr(row, field)
                if isinstance(value, str):
                    setattr(row, field, _redact_account_text(value, identifiers))
            setattr(row, actor_column.key, None)

    public_collections = session.execute(
        select(GameCollection).where(
            GameCollection.owner_user_id == user.id,
            or_(GameCollection.is_public.is_(True), GameCollection.is_system.is_(True)),
        ).with_for_update()
    ).scalars()
    for collection in public_collections:
        collection.name = _redact_account_text(collection.name, identifiers) or 'Collection'
        collection.description = _redact_account_text(collection.description, identifiers)
        collection.owner_user_id = None

    feedback = session.execute(
        select(UnmatchedFolder).where(
            UnmatchedFolder.bad_match_by_user_id == user.id,
        ).with_for_update()
    ).scalars()
    for row in feedback:
        row.bad_match_note = _redact_account_text(row.bad_match_note, identifiers)

    notifications = session.execute(
        select(UserNotification).where(
            UserNotification.actor_user_id == user.id,
            UserNotification.user_id != user.id,
        ).with_for_update()
    ).scalars()
    member_profile_path = re.compile(
        rf'(^|/)members/{re.escape(str(user.id))}(?:$|[/?#])',
        re.IGNORECASE,
    )
    for row in notifications:
        row.title = _redact_account_text(row.title, identifiers) or 'Notice'
        row.body = _redact_account_text(row.body, identifiers)
        if row.link and member_profile_path.search(row.link):
            row.link = None
        row.payload = _redact_notification_payload(
            row.payload or {}, identifiers, user.id,
        )


def _replace_identifiers(text: str, identifiers: list[str]) -> str:
    """Replace whole identifiers only: deleting "tom" must not touch "Custom"."""
    for value in identifiers:
        pattern = rf'(?<![A-Za-z0-9_]){re.escape(value)}(?![A-Za-z0-9_])'
        text = re.sub(pattern, '[deleted account]', text, flags=re.IGNORECASE)
    return text


def _redact_account_text(text: str | None, identifiers: list[str]) -> str | None:
    if not text:
        return text
    text = _replace_identifiers(text, identifiers)
    return _ABSOLUTE_PATH_PATTERN.sub('[redacted path]', text)


def delete_user_owned_rows(session, user) -> None:
    """Delete private rows and anonymize references to retained audit records."""
    from oneirodex.models import (
        DownloadRequest,
        DuplicateFixLog,
        GameCollection,
        InviteToken,
        Newsletter,
        UserAttractModeSettings,
        user_favorites,
        user_game_status,
    )

    # These tables have no ORM ownership cascade or database ON DELETE action.
    session.execute(
        delete(GameCollection).where(
            GameCollection.owner_user_id == user.id,
            GameCollection.is_public.is_(False),
            GameCollection.is_system.is_(False),
        )
    )
    session.execute(
        update(GameCollection).where(
            GameCollection.owner_user_id == user.id,
        ).values(owner_user_id=None)
    )
    session.execute(delete(user_favorites).where(user_favorites.c.user_id == user.id))
    session.execute(delete(user_game_status).where(user_game_status.c.user_id == user.id))
    session.execute(delete(DownloadRequest).where(DownloadRequest.user_id == user.id))
    session.execute(delete(Newsletter).where(Newsletter.sender_id == user.id))
    session.execute(delete(InviteToken).where(InviteToken.creator_user_id == user.user_id))
    session.execute(
        update(InviteToken).where(InviteToken.used_by == user.user_id).values(used_by=None)
    )
    session.execute(
        delete(UserAttractModeSettings).where(
            UserAttractModeSettings.user_id == user.user_id
        )
    )
    identifiers = [value for value in (user.name, user.email, user.user_id) if value]
    duplicate_predicates = [DuplicateFixLog.actor_user_id == user.id]
    for value in identifiers:
        duplicate_predicates.extend((
            DuplicateFixLog.folder_path.icontains(value, autoescape=True),
            DuplicateFixLog.notes.icontains(value, autoescape=True),
        ))
    duplicate_logs = session.execute(
        select(DuplicateFixLog).where(or_(*duplicate_predicates)).with_for_update()
    ).scalars()
    for log in duplicate_logs:
        actor_owned = log.actor_user_id == user.id
        # Retained duplicate triage rows can contain operator paths and free text.
        # Keep the action and match metadata, but remove paths and account identifiers.
        if actor_owned or any(value.casefold() in (log.folder_path or '').casefold()
                              for value in identifiers):
            log.folder_path = '[redacted path]'
        log.notes = _redact_account_text(log.notes, identifiers)
        if actor_owned:
            log.actor_user_id = None
