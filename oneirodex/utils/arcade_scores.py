"""Scores and achievements of the arcade's own games: bowling, darts, the two shooters and the rest."""
from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert

from oneirodex.models import ArcadeBadge, ArcadeScore, User
from oneirodex.models.household import _now
from oneirodex.runtime_native.db_session import native_db as db
from oneirodex.utils.arcade_files import ArcadeError
from oneirodex.utils.presence import activity_hidden_user_ids

#: Every game that keeps a score, and the most anyone can get.
GAMES = {
    'bowling': 300, 'skee': 900, 'hoops': 999, 'darts': 540, 'hockey': 7, 'moles': 9_999, 'punch': 999,
    'gallery': 9_999_999, 'night': 9_999_999,
}
#: What a round can bring, by the game it is earned in.
BADGES = {
    'bowling': {'strike', 'turkey', 'lane-king'},
    'skee': {'high-roller'},
    'hoops': {'hot-hand'},
    'darts': {'bullseye', 'ton-eighty'},
    'hockey': {'ice-cool', 'shut-out'},
    'moles': {'mole-boss'},
    'punch': {'iron-fist'},
    'gallery': {'sharp-eye', 'two-guns'},
    'night': {'night-owl', 'two-guns'},
}
REGULAR = 50
TOP = 5


def board(user) -> dict:
    """This member's scores and achievements, and the best of everyone who shares what they play."""
    mine = {row.game: row for row in db.session.execute(
        select(ArcadeScore).where(ArcadeScore.user_id == user.id)).scalars()}
    rows = db.session.execute(
        select(ArcadeScore.game, ArcadeScore.best, ArcadeScore.user_id, User.name)
        .join(User, User.id == ArcadeScore.user_id)
        .where(User.state.is_(True))
        .order_by(ArcadeScore.best.desc(), ArcadeScore.best_at)
    ).all()
    hidden = activity_hidden_user_ids({row.user_id for row in rows}, viewer=user)
    top: dict[str, list[dict]] = {}
    for row in rows:
        best = top.setdefault(row.game, [])
        if row.user_id not in hidden and len(best) < TOP:
            best.append({'name': row.name, 'score': row.best})
    badges = db.session.execute(
        select(ArcadeBadge).where(ArcadeBadge.user_id == user.id).order_by(ArcadeBadge.earned_at)).scalars()
    return {
        'games': [
            {'id': game, 'best': mine[game].best if game in mine else 0,
             'plays': mine[game].plays if game in mine else 0, 'top': top.get(game, [])}
            for game in GAMES
        ],
        'badges': [{'id': row.badge, 'earned_at': row.earned_at.isoformat()} for row in badges],
    }


def add(user, body: dict) -> dict:
    """Keeps a round. Says which achievements are new, and whether it was this member's best."""
    game, score, asked = body.get('game'), body.get('score'), body.get('badges') or []
    if not isinstance(game, str) or game not in GAMES:
        raise ArcadeError('Unknown game')
    if type(score) is not int or not 0 <= score <= GAMES[game]:
        raise ArcadeError('That score is not possible')
    if not isinstance(asked, list) or not all(isinstance(badge, str) for badge in asked):
        raise ArcadeError('Unknown achievement')
    before = db.session.execute(
        select(ArcadeScore.best).where(ArcadeScore.user_id == user.id, ArcadeScore.game == game)
    ).scalar_one_or_none()
    now = _now()
    row = insert(ArcadeScore).values(user_id=user.id, game=game, best=score, plays=1, best_at=now)
    db.session.execute(row.on_conflict_do_update(
        index_elements=['user_id', 'game'],
        set_={
            'plays': ArcadeScore.plays + 1,
            'best': func.greatest(ArcadeScore.best, score),
            'best_at': func.greatest(ArcadeScore.best_at, now) if before is None or score > before
            else ArcadeScore.best_at,
        },
    ))
    earned = set(asked) & BADGES[game]
    played = {row.game: row.plays for row in db.session.execute(
        select(ArcadeScore.game, ArcadeScore.plays).where(ArcadeScore.user_id == user.id))}
    if set(played) >= set(GAMES):
        earned.add('all-rounder')
    if sum(played.values()) >= REGULAR:
        earned.add('regular')
    fresh = []
    if earned:
        fresh = list(db.session.execute(
            insert(ArcadeBadge)
            .values([{'user_id': user.id, 'badge': badge, 'earned_at': now} for badge in sorted(earned)])
            .on_conflict_do_nothing().returning(ArcadeBadge.badge)
        ).scalars())
    db.session.commit()
    return {**board(user), 'fresh': sorted(fresh), 'record': before is None or score > before}
