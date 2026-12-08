"""Queued (requested) rematches: reviewed duplicates, job roots, skip reasons."""
from __future__ import annotations

from types import SimpleNamespace
from uuid import uuid4

from oneirodex.models import Game, Library, LibraryPlatform, UnmatchedFolder


def _library(db_session, folder=None):
    library = Library(
        name=f'Rematch_{uuid4().hex[:6]}', platform=LibraryPlatform.PCWIN,
        last_scan_folder=folder,
    )
    db_session.add(library)
    db_session.flush()
    return library


def test_requested_rematch_keeps_reviewed_duplicates(db_session, monkeypatch):
    from oneirodex.utils import match_audit

    library = _library(db_session)
    game = Game(uuid=str(uuid4()), name='Old Title', library_uuid=library.uuid,
                full_disk_path='/games/New Title')
    db_session.add(game)
    db_session.flush()
    plain = UnmatchedFolder(library_uuid=library.uuid, folder_path='/games/copy-a',
                            status='Duplicate', matched_game_uuid=game.uuid)
    reviewed = UnmatchedFolder(library_uuid=library.uuid, folder_path='/games/copy-b',
                               status='Duplicate', matched_game_uuid=game.uuid,
                               review_decision={'decision': 'keep'})
    flagged = UnmatchedFolder(library_uuid=library.uuid, folder_path='/games/copy-c',
                              status='Duplicate', matched_game_uuid=game.uuid,
                              bad_match_reason='wrong_game')
    db_session.add_all([plain, reviewed, flagged])
    db_session.commit()

    monkeypatch.setattr(match_audit, 'match_disagreement', lambda *_a, **_k: {'label': 'New Title'})
    monkeypatch.setattr(match_audit, 'is_person_chosen', lambda *_a, **_k: False)
    monkeypatch.setattr(match_audit, 'resolve_folder_identity',
                        lambda *_a, **_k: {'kind': 'igdb', 'payload': {}})
    monkeypatch.setattr(match_audit, '_same_identity', lambda *_a: False)
    monkeypatch.setattr(match_audit, '_better_fit', lambda *_a: True)

    def rename(target, _payload):
        target.name = 'New Title'
        return True

    monkeypatch.setattr(match_audit, 'apply_igdb_identity', rename)
    monkeypatch.setattr('oneirodex.utils.event_logging.log_system_event', lambda *_a, **_k: None)

    assert match_audit.recheck_game_match(game, library, requested=True)
    db_session.expire_all()
    assert db_session.get(UnmatchedFolder, plain.id).status == 'Unmatched'
    assert db_session.get(UnmatchedFolder, reviewed.id).status == 'Duplicate'
    assert db_session.get(UnmatchedFolder, flagged.id).status == 'Duplicate'


def test_queue_rematch_uses_configured_root_outside_last_scan_and_reports_reasons(
    db_session, monkeypatch, tmp_path,
):
    from oneirodex.utils import scan_queue
    from oneirodex.utils.services import scan_recheck

    base = tmp_path / 'games'
    (base / 'Sub').mkdir(parents=True)
    (base / 'Other Game').mkdir()
    (base / 'Sub' / 'Inside Game').mkdir()
    # A subfolder scan moved last_scan_folder to Sub.
    library = _library(db_session, str(base / 'Sub'))
    outside = Game(uuid=str(uuid4()), name='Other Game', library_uuid=library.uuid,
                   full_disk_path=str(base / 'Other Game'))
    inside = Game(uuid=str(uuid4()), name='Inside Game', library_uuid=library.uuid,
                  full_disk_path=str(base / 'Sub' / 'Inside Game'))
    missing = Game(uuid=str(uuid4()), name='Gone', library_uuid=library.uuid,
                   full_disk_path=str(base / 'Gone'))
    ignored = UnmatchedFolder(library_uuid=library.uuid, folder_path=str(base / 'Other Game'),
                              status='Ignore')
    db_session.add_all([outside, inside, missing, ignored])
    db_session.commit()

    created = []
    monkeypatch.setattr(scan_recheck, 'get_allowed_base_directories', lambda _app: [str(base)])
    monkeypatch.setattr(scan_recheck, 'apply_game_access_filters', lambda statement, _user: statement)
    monkeypatch.setattr(scan_recheck, 'allowed_library_uuids', lambda _user: None)
    monkeypatch.setattr(scan_queue, 'drain_scan_queue', lambda *_a, **_k: None)
    monkeypatch.setattr(
        scan_queue, 'create_scan_job_row',
        lambda **kwargs: created.append(kwargs) or SimpleNamespace(id=str(len(created))),
    )
    app = SimpleNamespace(logger=SimpleNamespace(warning=lambda *_a, **_k: None))

    result = scan_recheck.queue_match_jobs(
        app, [ignored.id, 'no-such-row'], [outside.uuid, inside.uuid, missing.uuid],
        user=SimpleNamespace(role='admin'),
    )

    assert result['queued'] == 2
    assert result['skipped'] == 3
    assert result['skipped_reasons'] == {'not_found': 1, 'not_eligible': 1, 'unavailable': 1}
    roots = {job['folder_path']: job['match_targets']['games'] for job in created}
    assert roots == {str(base): [outside.uuid], str(base / 'Sub'): [inside.uuid]}
