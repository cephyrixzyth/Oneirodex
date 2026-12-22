"""Household chat channels + DMs (Wave 15) + reactions/search (Wave 17) + rooms (Wave 2b)."""

from __future__ import annotations

import re
from collections import defaultdict
from datetime import datetime, timezone

from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert

from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.models import (
    ChatChannel,
    ChatChannelMember,
    ChatMessage,
    ChatMessageReaction,
    User,
)
from oneirodex.utils.chat_attachments import (
    attachments_for_messages,
    bind_attachments_to_message,
)
from oneirodex.utils.custom_emoji import ALLOWED_REACTIONS, custom_reaction_keys
from oneirodex.utils.notifications import notify_user
from oneirodex.utils.role_catalog import normalize_role, role_at_least

MENTION_RE = re.compile(r'@([A-Za-z0-9_.-]{2,64})')
PROTECTED_CHANNEL_SLUGS = frozenset({'general', 'looking-for-players'})


def parse_chat_limit(raw: str | None, *, default: int, maximum: int) -> int:
    """Parse a bounded chat pagination limit or raise a client-safe error."""
    try:
        requested = int(raw) if raw not in (None, '') else default
    except (TypeError, ValueError, OverflowError) as exc:
        raise ValueError('limit must be an integer') from exc
    return min(maximum, max(1, requested))


def is_allowed_reaction(emoji: str) -> bool:
    key = (emoji or '').strip()
    if key in ALLOWED_REACTIONS:
        return True
    if key.startswith(':') and key.endswith(':') and len(key) >= 4:
        return key in custom_reaction_keys()
    return False


_DEFAULT_CHANNELS = (
    ('general', '#general', True),
    ('looking-for-players', '#looking-for-players', True),
)


def ensure_default_channels() -> None:
    present = set(db.session.execute(
        select(ChatChannel.slug).where(
            ChatChannel.slug.in_([slug for slug, _name, _safe in _DEFAULT_CHANNELS]),
        )
    ).scalars().all())
    missing = [row for row in _DEFAULT_CHANNELS if row[0] not in present]
    for slug, name, child_safe in missing:
        db.session.add(
            ChatChannel(
                kind='channel',
                name=name,
                slug=slug,
                is_child_safe=child_safe,
            )
        )
    db.session.commit()


def _is_member(channel_id: int, user_id: int) -> ChatChannelMember | None:
    return db.session.execute(
        select(ChatChannelMember).where(
            ChatChannelMember.channel_id == channel_id,
            ChatChannelMember.user_id == user_id,
        )
    ).scalars().first()


def ensure_channel_membership(channel: ChatChannel, user: User) -> ChatChannelMember:
    row = _is_member(channel.id, user.id)
    if row:
        return row
    # ON CONFLICT: a second tab joining at the same moment is not an error.
    db.session.execute(
        pg_insert(ChatChannelMember)
        .values(channel_id=channel.id, user_id=user.id)
        .on_conflict_do_nothing(constraint='uq_chat_channel_member')
    )
    db.session.commit()
    return _is_member(channel.id, user.id)


def _space_allows(user: User, channel: ChatChannel) -> bool:
    """A channel inside a space follows the space's membership (invite-only
    spaces are private). Channels outside any space are household-wide."""
    if getattr(channel, 'space_id', None) is None:
        return True
    from oneirodex.utils import chat_spaces

    return chat_spaces.user_can_access_channel(user, channel)


def user_can_access_channel(user: User, channel: ChatChannel) -> bool:
    if channel.archived_at is not None:
        return False
    if not _space_allows(user, channel):
        return False
    role = normalize_role(getattr(user, 'role', None))
    if channel.kind == 'channel':
        if role == 'child' and not channel.is_child_safe:
            return False
        return True
    # DM: must be a member
    return _is_member(channel.id, user.id) is not None


def _unread_counts(user_id: int) -> dict[int, int]:
    """Unread message count per channel the member has a row in."""
    rows = db.session.execute(
        select(ChatChannelMember.channel_id, func.count(ChatMessage.id))
        .join(ChatMessage, ChatMessage.channel_id == ChatChannelMember.channel_id)
        .where(
            ChatChannelMember.user_id == user_id,
            ChatMessage.id > func.coalesce(ChatChannelMember.last_read_message_id, 0),
        )
        .group_by(ChatChannelMember.channel_id)
    ).all()
    return {channel_id: int(count or 0) for channel_id, count in rows}


def list_channels_for_user(user: User) -> list[dict]:
    ensure_default_channels()
    role = normalize_role(getattr(user, 'role', None))
    channels = db.session.execute(
        select(ChatChannel).order_by(ChatChannel.kind.asc(), ChatChannel.name.asc())
    ).scalars().all()
    members = {
        row.channel_id: row
        for row in db.session.execute(
            select(ChatChannelMember).where(ChatChannelMember.user_id == user.id)
        ).scalars().all()
    }
    visible: list[tuple[ChatChannel, ChatChannelMember]] = []
    for ch in channels:
        if ch.archived_at is not None:
            continue
        if ch.kind == 'channel':
            if role == 'child' and not ch.is_child_safe:
                continue
            if not _space_allows(user, ch):
                continue  # an invite-only space this member is not in
            member = members.get(ch.id) or ensure_channel_membership(ch, user)
            visible.append((ch, member))
            continue
        member = members.get(ch.id)
        if member:
            visible.append((ch, member))
    unread = _unread_counts(user.id)
    out = []
    for ch, member in visible:
        payload = ch.to_dict()
        payload['muted'] = bool(member.muted)
        payload['unread'] = unread.get(ch.id, 0)
        out.append(payload)
    return out


def set_channel_muted(user: User, channel: ChatChannel, muted: bool) -> bool:
    """Persist per-user mute for a channel or DM the user can access."""
    if not user_can_access_channel(user, channel):
        raise PermissionError('Not found')
    if channel.kind == 'channel':
        member = ensure_channel_membership(channel, user)
    else:
        member = _is_member(channel.id, user.id)
        if member is None:
            raise PermissionError('Not found')
    member.muted = bool(muted)
    db.session.commit()
    return bool(member.muted)


def open_or_create_dm(user: User, other: User) -> ChatChannel:
    if user.id == other.id:
        raise ValueError('Cannot DM yourself')
    # Two opens at once (both people, or a double click) must not each
    # create a channel: take a lock on the pair for this transaction.
    low, high = sorted((int(user.id), int(other.id)))
    db.session.execute(
        text('SELECT pg_advisory_xact_lock(hashtext(:lock_key))'),
        {'lock_key': f'chat-dm:{low}:{high}'},
    )
    # Find existing DM with exactly these two members
    mine = {
        m.channel_id
        for m in db.session.execute(
            select(ChatChannelMember).where(ChatChannelMember.user_id == user.id)
        ).scalars().all()
    }
    theirs = {
        m.channel_id
        for m in db.session.execute(
            select(ChatChannelMember).where(ChatChannelMember.user_id == other.id)
        ).scalars().all()
    }
    for cid in mine & theirs:
        ch = db.session.get(ChatChannel, cid)
        if ch and ch.kind == 'dm':
            db.session.commit()
            return ch
    names = sorted([user.name, other.name])
    rejoined = _rejoin_left_dm(user, other, theirs - mine, f'{names[0]} / {names[1]}')
    if rejoined is not None:
        return rejoined
    ch = ChatChannel(
        kind='dm',
        name=f'{names[0]} / {names[1]}',
        slug=None,
        is_child_safe=True,
        created_by_user_id=user.id,
    )
    db.session.add(ch)
    db.session.flush()
    db.session.add(ChatChannelMember(channel_id=ch.id, user_id=user.id))
    db.session.add(ChatChannelMember(channel_id=ch.id, user_id=other.id))
    db.session.commit()
    return ch


def _rejoin_left_dm(user: User, other: User, candidate_ids, pair_name: str) -> ChatChannel | None:
    """Put ``user`` back into the DM with ``other`` that they left earlier.

    Leaving drops only the leaver's membership, so the other person still has
    the conversation. Opening it again must reuse that channel: a second one
    would leave them writing into a room nobody else is looking at.
    """
    if not candidate_ids:
        return None
    channels = db.session.execute(
        select(ChatChannel)
        .where(ChatChannel.id.in_(candidate_ids), ChatChannel.kind == 'dm')
        .order_by(ChatChannel.id.desc())
    ).scalars().all()
    for ch in channels:
        member_count = int(db.session.execute(
            select(func.count()).select_from(ChatChannelMember)
            .where(ChatChannelMember.channel_id == ch.id)
        ).scalar() or 0)
        if member_count != 1:
            continue
        was_mine = ch.created_by_user_id == user.id or ch.name == pair_name
        if not was_mine:
            was_mine = db.session.execute(
                select(ChatMessage.id)
                .where(ChatMessage.channel_id == ch.id, ChatMessage.user_id == user.id)
                .limit(1)
            ).first() is not None
        if not was_mine:
            continue
        last_id = db.session.execute(
            select(func.max(ChatMessage.id)).where(ChatMessage.channel_id == ch.id)
        ).scalar()
        db.session.add(ChatChannelMember(
            channel_id=ch.id, user_id=user.id, last_read_message_id=last_id,
        ))
        db.session.commit()
        return ch
    return None


def _slugify_channel(name: str, slug: str | None = None) -> str:
    raw = (slug or name or '').strip().lower()
    clean = re.sub(r'[^a-z0-9-]+', '-', raw)
    clean = re.sub(r'-+', '-', clean).strip('-')[:64]
    return clean


def create_household_channel(
    creator: User,
    *,
    name: str,
    slug: str = '',
    is_child_safe: bool = True,
) -> ChatChannel:
    """Create a household group channel (room).

    ACL: authenticated ``user`` / ``librarian`` / ``admin`` may create.
    ``child`` accounts cannot create rooms. Only librarian+ may set
    ``is_child_safe=False``; members force child-safe rooms.
    """
    role = normalize_role(getattr(creator, 'role', None))
    if role == 'child':
        raise PermissionError('Child accounts cannot create channels')
    if not role_at_least(role, 'user'):
        raise PermissionError('Not allowed to create channels')
    display = (name or '').strip()
    clean_slug = _slugify_channel(display, slug)
    if not clean_slug:
        raise ValueError('Invalid name or slug')
    if db.session.execute(select(ChatChannel).where(ChatChannel.slug == clean_slug)).scalars().first():
        raise ValueError('Channel already exists')
    # Only librarian/admin may mark a room as not child-safe
    safe = True if role == 'user' else bool(is_child_safe)
    ch = ChatChannel(
        kind='channel',
        name=(display or f'#{clean_slug}')[:120],
        slug=clean_slug,
        is_child_safe=safe,
        created_by_user_id=creator.id,
    )
    db.session.add(ch)
    db.session.commit()
    ensure_channel_membership(ch, creator)
    return ch


def user_can_manage_channel(user: User, channel: ChatChannel) -> bool:
    """Creator or librarian+ can archive / manage a household channel."""
    if channel.kind != 'channel':
        return False
    role = normalize_role(getattr(user, 'role', None))
    if role_at_least(role, 'librarian'):
        return True
    return channel.created_by_user_id is not None and channel.created_by_user_id == user.id


def archive_channel(user: User, channel: ChatChannel) -> ChatChannel:
    """Soft-delete a household channel (hide from lists / block access)."""
    if channel.kind != 'channel':
        raise ValueError('Only household channels can be archived')
    if channel.archived_at is not None:
        return channel
    if channel.slug in PROTECTED_CHANNEL_SLUGS and not role_at_least(
        getattr(user, 'role', None), 'librarian'
    ):
        raise PermissionError('Protected channels require librarian or admin')
    if not user_can_manage_channel(user, channel):
        raise PermissionError('Not allowed to archive this channel')
    channel.archived_at = datetime.now(timezone.utc)
    db.session.commit()
    return channel


def leave_channel(user: User, channel: ChatChannel) -> None:
    """Leave a DM (drop membership). Household channels use mute or archive."""
    if channel.kind == 'dm':
        member = _is_member(channel.id, user.id)
        if member is None:
            raise PermissionError('Not found')
        db.session.delete(member)
        db.session.commit()
        return
    if channel.kind == 'channel':
        # Open household rooms: leave = mute (membership retained for ACL)
        set_channel_muted(user, channel, True)
        return
    raise ValueError('Unsupported channel kind')


def list_messages(
    channel_id: int,
    *,
    limit: int = 50,
    before_id: int | None = None,
    since_id: int | None = None,
    viewer_user_id: int | None = None,
) -> list[dict]:
    q = select(ChatMessage).where(ChatMessage.channel_id == channel_id)
    if since_id:
        # Incremental poll: newer than since_id, oldest-first within the window.
        q = q.where(ChatMessage.id > since_id)
        rows = list(
            db.session.execute(
                q.order_by(ChatMessage.id.asc()).limit(max(1, min(limit, 100)))
            ).scalars().all()
        )
    else:
        if before_id:
            q = q.where(ChatMessage.id < before_id)
        rows = list(
            db.session.execute(
                q.order_by(ChatMessage.id.desc()).limit(max(1, min(limit, 100)))
            ).scalars().all()
        )
        rows.reverse()
    reaction_map = _reactions_for_messages([m.id for m in rows], viewer_user_id=viewer_user_id)
    attachment_map = attachments_for_messages([m.id for m in rows])
    author_ids = {msg.user_id for msg in rows}
    authors: dict[int, User] = {}
    if author_ids:
        authors = {
            u.id: u
            for u in db.session.execute(select(User).where(User.id.in_(author_ids))).scalars().all()
        }
    out = []
    for msg in rows:
        author = authors.get(msg.user_id)
        meta = reaction_map.get(msg.id, {'reactions': {}, 'mine': []})
        out.append(
            msg.to_dict(
                author_name=getattr(author, 'name', None),
                reactions=meta['reactions'],
                mine=meta['mine'],
                attachments=attachment_map.get(msg.id, []),
            )
        )
    return out


def _reactions_for_messages(
    message_ids: list[int],
    *,
    viewer_user_id: int | None,
) -> dict[int, dict]:
    if not message_ids:
        return {}
    rows = db.session.execute(
        select(ChatMessageReaction).where(ChatMessageReaction.message_id.in_(message_ids))
    ).scalars().all()
    counts: dict[int, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    mine: dict[int, list[str]] = defaultdict(list)
    for row in rows:
        counts[row.message_id][row.emoji] += 1
        if viewer_user_id is not None and row.user_id == viewer_user_id:
            mine[row.message_id].append(row.emoji)
    return {
        mid: {'reactions': dict(counts[mid]), 'mine': mine.get(mid, [])}
        for mid in message_ids
    }


def toggle_reaction(message: ChatMessage, user: User, emoji: str) -> dict:
    emoji = (emoji or '').strip()
    if not is_allowed_reaction(emoji):
        raise ValueError('Unsupported emoji')
    channel = db.session.get(ChatChannel, message.channel_id)
    if not channel or not user_can_access_channel(user, channel):
        raise PermissionError('Forbidden')
    existing = db.session.execute(
        select(ChatMessageReaction).where(
            ChatMessageReaction.message_id == message.id,
            ChatMessageReaction.user_id == user.id,
            ChatMessageReaction.emoji == emoji,
        )
    ).scalars().first()
    if existing:
        db.session.delete(existing)
        db.session.commit()
        active = False
    else:
        # ON CONFLICT: a double click lands twice; the second is a no-op.
        db.session.execute(
            pg_insert(ChatMessageReaction)
            .values(message_id=message.id, user_id=user.id, emoji=emoji)
            .on_conflict_do_nothing(constraint='uq_chat_message_reaction')
        )
        db.session.commit()
        active = True
    meta = _reactions_for_messages([message.id], viewer_user_id=user.id)[message.id]
    return {'active': active, 'reactions': meta['reactions'], 'mine': meta['mine']}


def search_messages(user: User, query: str, *, limit: int = 20) -> list[dict]:
    q = (query or '').strip()
    if len(q) < 2:
        raise ValueError('Query too short')
    if len(q) > 120:
        q = q[:120]
    escaped = q.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')
    pattern = f'%{escaped}%'
    # Work out which rooms the member can open first: limiting before that
    # let matches in other people's rooms use up the whole page.
    channels = {
        ch.id: ch
        for ch in db.session.execute(
            select(ChatChannel).where(ChatChannel.archived_at.is_(None))
        ).scalars().all()
        if user_can_access_channel(user, ch)
    }
    if not channels:
        return []
    rows = db.session.execute(
        select(ChatMessage)
        .where(
            ChatMessage.channel_id.in_(list(channels)),
            ChatMessage.body.ilike(pattern, escape='\\'),
        )
        .order_by(ChatMessage.id.desc())
        .limit(max(1, min(limit, 50)))
    ).scalars().all()
    author_ids = {msg.user_id for msg in rows if msg.user_id}
    authors = {
        u.id: u
        for u in db.session.execute(select(User).where(User.id.in_(author_ids))).scalars().all()
    } if author_ids else {}
    attachment_map = attachments_for_messages([msg.id for msg in rows])
    out = []
    for msg in rows:
        channel = channels[msg.channel_id]
        author = authors.get(msg.user_id)
        out.append({
            'message': msg.to_dict(
                author_name=getattr(author, 'name', None),
                attachments=attachment_map.get(msg.id, []),
            ),
            'channel': channel.to_dict(),
        })
    return out


def post_message(
    channel: ChatChannel,
    user: User,
    body: str,
    *,
    parent_message_id: int | None = None,
    attachment_ids: list[int] | None = None,
) -> ChatMessage:
    text = (body or '').strip()
    ids = list(attachment_ids or [])
    if not text and not ids:
        raise ValueError('Message required')
    if text and len(text) > 4000:
        raise ValueError('Message too long')
    if not text:
        # Attachment-only messages use a stable placeholder body for search/notify.
        text = ''
    if not user_can_access_channel(user, channel):
        raise PermissionError('Forbidden')
    ensure_channel_membership(channel, user)
    parent_id = None
    if parent_message_id is not None:
        parent = db.session.get(ChatMessage, int(parent_message_id))
        if not parent or parent.channel_id != channel.id:
            raise ValueError('Invalid parent message')
        parent_id = parent.id
    msg = ChatMessage(
        channel_id=channel.id,
        user_id=user.id,
        body=text,
        parent_message_id=parent_id,
    )
    db.session.add(msg)
    db.session.flush()
    if ids:
        bind_attachments_to_message(
            channel=channel,
            user=user,
            message_id=msg.id,
            attachment_ids=ids,
        )
    else:
        db.session.commit()
    _fanout_mentions_and_dm(channel, user, msg)
    return msg


def mark_channel_read(channel_id: int, user_id: int, message_id: int) -> None:
    member = _is_member(channel_id, user_id)
    if not member:
        return
    if member.last_read_message_id is None or message_id > member.last_read_message_id:
        member.last_read_message_id = message_id
        db.session.commit()


def _fanout_mentions_and_dm(channel: ChatChannel, author: User, msg: ChatMessage) -> None:
    names = {m.group(1).lower() for m in MENTION_RE.finditer(msg.body)}
    notified: set[int] = set()
    if names:
        users = db.session.execute(
            select(User).where(func.lower(User.name).in_(list(names)))
        ).scalars().all()
        for target in users:
            if target.id == author.id or target.id in notified:
                continue
            membership = _is_member(channel.id, target.id)
            if membership is None or membership.muted:
                continue
            # A membership row alone is not access: rows left from before
            # invite-only spaces were enforced, or from a removed member,
            # would otherwise carry the message text to a non-member.
            if not user_can_access_channel(target, channel):
                continue
            notify_user(
                target.id,
                kind='mention',
                title=f'{author.name} mentioned you',
                body=msg.body[:160],
                link='/chat',
                actor_user_id=author.id,
                payload={'channel_id': channel.id, 'message_id': msg.id},
                pref_flag='notify_mentions',
            )
            notified.add(target.id)
    if channel.kind == 'dm':
        members = db.session.execute(
            select(ChatChannelMember).where(
                ChatChannelMember.channel_id == channel.id,
                ChatChannelMember.user_id != author.id,
                ChatChannelMember.muted.is_(False),
            )
        ).scalars().all()
        for member in members:
            if member.user_id in notified:
                continue
            notify_user(
                member.user_id,
                kind='dm',
                title=f'Message from {author.name}',
                body=msg.body[:160],
                link='/chat',
                actor_user_id=author.id,
                payload={'channel_id': channel.id, 'message_id': msg.id},
                pref_flag='notify_chat',
            )
