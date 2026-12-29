"""Member records added by the capability-harvest features.

Rows with a ``user_id`` belong to one member and go with their account. Guides
and tracks belong to a game and are shared by everyone who can see it.
"""
from datetime import datetime, timezone

from sqlalchemy import Date, Numeric, SmallInteger

from oneirodex.models.orm import db

__all__ = ['GogCopy', 'GameCapture', 'UserGameCopy', 'ListFeed', 'DevicePairing', 'PcSaveSnapshot', 'ControllerProfile', 'UserGameRating',
           'RetroarchFile', 'RetroarchFileVersion', 'SavePlaythrough', 'UserSecondFactor', 'UserPasskey',
           'GameGuide', 'UserGuidePlace', 'GameTrack', 'MusicPlaylist', 'UserPcSpecs',
           'UserHardware', 'HardwareReceipt', 'SpareKey', 'GameSeries', 'GameSeriesLookup',
           'DownloadCacheItem', 'DownloadCacheLog']


def _now():
    return datetime.now(timezone.utc)


class UserGameCopy(db.Model):
    """A copy of a game a member keeps (INSP-18): physical detail, private to them.

    Price, value, shelf location and who borrowed it never appear in another
    member's view or in a library export. A copy put on the swap list shows what
    it is and its condition, and nothing else.
    """

    __tablename__ = 'user_game_copies'

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True)
    #: Empty for a game that is not in the library, or no longer: ``title`` and ``system`` say what it is.
    game_uuid = db.Column(db.String(36), db.ForeignKey('games.uuid', ondelete='SET NULL'), nullable=True, index=True)
    title = db.Column(db.String(255), nullable=True)
    system = db.Column(db.String(80), nullable=True)
    barcode = db.Column(db.String(14), nullable=True)
    kind = db.Column(db.String(16), nullable=False, default='physical')  # physical | digital
    edition = db.Column(db.String(120), nullable=True)
    region = db.Column(db.String(32), nullable=True)
    condition = db.Column(db.String(16), nullable=True)  # sealed | mint | good | fair | poor
    completeness = db.Column(db.String(16), nullable=True)  # cib | boxed | loose | manual
    grade_game = db.Column(db.String(16), nullable=True)  # the same words as condition
    grade_box = db.Column(db.String(16), nullable=True)
    grade_manual = db.Column(db.String(16), nullable=True)
    graded_by = db.Column(db.String(40), nullable=True)
    grade = db.Column(db.String(20), nullable=True)
    cert_number = db.Column(db.String(40), nullable=True)
    #: The member's own fields, ``[{'name': ..., 'value': ...}]``.
    own_fields = db.Column(db.JSON, nullable=True)
    #: On the household's swap list: everyone but children may see what it is, never what it cost.
    swap = db.Column(db.Boolean, nullable=False, default=False, server_default=db.text('false'))
    swap_note = db.Column(db.String(200), nullable=True)
    price_paid = db.Column(Numeric(10, 2), nullable=True)
    value_now = db.Column(Numeric(10, 2), nullable=True)
    currency = db.Column(db.String(3), nullable=True)
    acquired_on = db.Column(Date, nullable=True)
    location = db.Column(db.String(120), nullable=True)
    lent_to = db.Column(db.String(120), nullable=True)
    lent_on = db.Column(Date, nullable=True)
    notes = db.Column(db.Text, nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)

    def to_dict(self):
        return {
            'id': self.id,
            'game_uuid': self.game_uuid,
            'title': self.title,
            'system': self.system,
            'barcode': self.barcode,
            'grade_game': self.grade_game,
            'grade_box': self.grade_box,
            'grade_manual': self.grade_manual,
            'graded_by': self.graded_by,
            'grade': self.grade,
            'cert_number': self.cert_number,
            'own_fields': self.own_fields or [],
            'swap': bool(self.swap),
            'swap_note': self.swap_note,
            'kind': self.kind,
            'edition': self.edition,
            'region': self.region,
            'condition': self.condition,
            'completeness': self.completeness,
            'price_paid': str(self.price_paid) if self.price_paid is not None else None,
            'value_now': str(self.value_now) if self.value_now is not None else None,
            'currency': self.currency,
            'acquired_on': self.acquired_on.isoformat() if self.acquired_on else None,
            'location': self.location,
            'lent_to': self.lent_to,
            'lent_on': self.lent_on.isoformat() if self.lent_on else None,
            'notes': self.notes,
            'updated_at': self.updated_at.isoformat() if self.updated_at else None,
        }


class ListFeed(db.Model):
    """A private RSS/JSON feed of one of a member's lists (INSP-26).

    The URL carries a random token; only its SHA-256 is stored. Anyone holding
    the URL can read the list's game names, so the member creates, sees and
    revokes each feed deliberately. The feed shows what its owner can see.
    """

    __tablename__ = 'list_feeds'

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True)
    kind = db.Column(db.String(16), nullable=False)  # collection | favorites | wishlist | releases
    collection_uuid = db.Column(db.String(36), nullable=True)
    token_hash = db.Column(db.String(64), nullable=False, unique=True)
    token_hint = db.Column(db.String(8), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)
    last_read_at = db.Column(db.DateTime(timezone=True), nullable=True)

    def to_dict(self):
        return {
            'id': self.id,
            'kind': self.kind,
            'collection_uuid': self.collection_uuid,
            'token_hint': self.token_hint,
            'created_at': self.created_at.isoformat() if self.created_at else None,
            'last_read_at': self.last_read_at.isoformat() if self.last_read_at else None,
        }


class DevicePairing(db.Model):
    """A short-code pairing request from a companion or thin client (INSP-12).

    The device starts it anonymously and shows the code (and a QR of the
    approve link). A signed-in member approves it in the browser. The device
    then claims an API token with its poll secret. No token exists until the
    claim, and only the poll secret's SHA-256 is stored.
    """

    __tablename__ = 'device_pairings'

    id = db.Column(db.Integer, primary_key=True)
    pairing_id = db.Column(db.String(36), nullable=False, unique=True)
    code = db.Column(db.String(16), nullable=False, index=True)
    poll_secret_hash = db.Column(db.String(64), nullable=False)
    device_name = db.Column(db.String(100), nullable=False)
    preset = db.Column(db.String(16), nullable=False, default='companion')
    status = db.Column(db.String(16), nullable=False, default='pending')
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=True, index=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)


class PcSaveSnapshot(db.Model):
    """One uploaded copy of a member's PC save folders for a game (INSP-1).

    The desktop companion zips the game's save folders (from the community
    save-location manifest) and uploads them with the revision it last synced.
    A different parent than the newest revision is a conflict the companion
    resolves with the member. Archives live on disk under the library volume;
    the newest few revisions per member and game are kept.
    """

    __tablename__ = 'pc_save_snapshots'
    __table_args__ = (
        db.UniqueConstraint('user_id', 'game_uuid', 'revision', name='uq_pc_save_revision'),
    )

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True)
    game_uuid = db.Column(db.String(36), db.ForeignKey('games.uuid', ondelete='CASCADE'), nullable=False, index=True)
    revision = db.Column(db.Integer, nullable=False)
    parent_revision = db.Column(db.Integer, nullable=True)
    device_name = db.Column(db.String(100), nullable=False)
    content_sha256 = db.Column(db.String(64), nullable=False)
    size_bytes = db.Column(db.BigInteger, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)

    def to_dict(self):
        return {
            'revision': self.revision,
            'parent_revision': self.parent_revision,
            'device_name': self.device_name,
            'content_sha256': self.content_sha256,
            'size_bytes': self.size_bytes,
            'created_at': self.created_at.isoformat() if self.created_at else None,
        }


class ControllerProfile(db.Model):
    """A member's gamepad-to-keyboard mapping for one PC game (INSP-25).

    ``mapping`` holds control name -> key name pairs (see
    ``oneirodex.utils.controller_profiles``). The desktop companion turns it
    into an AntiMicroX profile and loads it while the game runs, so a game
    without controller support plays from a pad on every device.
    """

    __tablename__ = 'controller_profiles'
    __table_args__ = (
        db.UniqueConstraint('user_id', 'game_uuid', name='uq_controller_profile_user_game'),
    )

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True)
    game_uuid = db.Column(db.String(36), db.ForeignKey('games.uuid', ondelete='CASCADE'), nullable=False, index=True)
    mapping = db.Column(db.JSON, nullable=False, default=dict)
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)

    def to_dict(self):
        return {
            'game_uuid': self.game_uuid,
            'mapping': dict(self.mapping or {}),
            'updated_at': self.updated_at.isoformat() if self.updated_at else None,
        }


class UserGameRating(db.Model):
    """A member's own score for a game: 1-10, shown as half stars out of five.

    The tier list is worked out from it (S, A, B, C, D), so there is one thing
    to set, not two. Private to the member.
    """

    __tablename__ = 'user_game_ratings'
    __table_args__ = (
        db.UniqueConstraint('user_id', 'game_uuid', name='uq_user_game_rating_user_game'),
    )

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True)
    game_uuid = db.Column(db.String(36), db.ForeignKey('games.uuid', ondelete='CASCADE'), nullable=False, index=True)
    rating = db.Column(SmallInteger, nullable=False)
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)


class RetroarchFile(db.Model):
    """One file a member's RetroArch devices keep in step through cloud sync.

    ``link`` says how a battery save relates to the game's own save:
    ``none`` (just a file), ``linked`` (its bytes are the game's battery save,
    shared with browser play), ``choose`` (both existed and differ, so the
    member picks) or ``apart`` (the member kept them separate).
    An empty ``md5`` marks a file some device deleted.
    """

    __tablename__ = 'retroarch_files'
    __table_args__ = (
        db.UniqueConstraint('user_id', 'path', name='uq_retroarch_file_path'),
    )

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True)
    game_uuid = db.Column(db.String(36), db.ForeignKey('games.uuid', ondelete='SET NULL'), nullable=True, index=True)
    path = db.Column(db.String(512), nullable=False)
    link = db.Column(db.String(8), nullable=False, default='none')
    md5 = db.Column(db.String(32), nullable=False, default='')
    size_bytes = db.Column(db.BigInteger, nullable=False, default=0)
    version = db.Column(db.Integer, nullable=False, default=0)
    # Which revision of the game's battery save ``md5`` was worked out from.
    save_revision = db.Column(db.Integer, nullable=True)
    device_name = db.Column(db.String(100), nullable=True)
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)

    versions = db.relationship(
        'RetroarchFileVersion', cascade='all, delete-orphan', passive_deletes=True,
        order_by='RetroarchFileVersion.version.desc()',
    )


class RetroarchFileVersion(db.Model):
    """The bytes of one upload of a RetroArch file; the newest few are kept."""

    __tablename__ = 'retroarch_file_versions'
    __table_args__ = (
        db.UniqueConstraint('file_id', 'version', name='uq_retroarch_file_version'),
    )

    id = db.Column(db.Integer, primary_key=True)
    file_id = db.Column(db.Integer, db.ForeignKey('retroarch_files.id', ondelete='CASCADE'), nullable=False, index=True)
    version = db.Column(db.Integer, nullable=False)
    md5 = db.Column(db.String(32), nullable=False)
    size_bytes = db.Column(db.BigInteger, nullable=False)
    device_name = db.Column(db.String(100), nullable=True)
    saved_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class SavePlaythrough(db.Model):
    """A named run through a game with saves of its own.

    The active one's saves sit in the game's normal slots, so browser play and
    synced devices need not know about playthroughs. The others are parked in
    slots of their own until the member switches to them.
    """

    __tablename__ = 'save_playthroughs'
    __table_args__ = (
        db.UniqueConstraint('user_id', 'game_uuid', 'name', name='uq_save_playthrough_name'),
    )

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True)
    game_uuid = db.Column(db.String(36), db.ForeignKey('games.uuid', ondelete='CASCADE'), nullable=False, index=True)
    name = db.Column(db.String(60), nullable=False)
    active = db.Column(db.Boolean, nullable=False, default=False)
    pinned = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class UserSecondFactor(db.Model):
    """An authenticator app on an account, and the recovery codes beside it.

    ``secret`` is encrypted; ``recovery`` holds hashes of the unused codes. Until
    ``confirmed_at`` is set the member has not proved the app works, and signing
    in does not ask for a code.
    """

    __tablename__ = 'user_second_factors'

    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    secret = db.Column(db.Text, nullable=False)
    confirmed_at = db.Column(db.DateTime(timezone=True), nullable=True)
    # The 30-second step of the last code that was accepted: a code works once.
    last_step = db.Column(db.BigInteger, nullable=False, default=0)
    recovery = db.Column(db.JSON, nullable=False, default=list)


class UserPasskey(db.Model):
    """A passkey that signs its member in without a password."""

    __tablename__ = 'user_passkeys'

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True)
    name = db.Column(db.String(60), nullable=False)
    credential_id = db.Column(db.LargeBinary, nullable=False, unique=True)
    # The authenticator's attested credential data: its model id, the id and the public key.
    credential = db.Column(db.LargeBinary, nullable=False)
    sign_count = db.Column(db.BigInteger, nullable=False, default=0)
    # The host name it was made for. Browsers offer it there and nowhere else.
    rp_id = db.Column(db.String(253), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)
    last_used_at = db.Column(db.DateTime(timezone=True), nullable=True)


class GameGuide(db.Model):
    """A walkthrough kept with a game: a PDF, a book, plain text or Markdown."""

    __tablename__ = 'game_guides'

    id = db.Column(db.Integer, primary_key=True)
    game_uuid = db.Column(db.String(36), db.ForeignKey('games.uuid', ondelete='CASCADE'), nullable=False, index=True)
    title = db.Column(db.String(160), nullable=False)
    kind = db.Column(db.String(12), nullable=False)  # pdf | epub | comic | text | markdown
    file_name = db.Column(db.String(64), nullable=False, unique=True)
    size_bytes = db.Column(db.BigInteger, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class UserGuidePlace(db.Model):
    """Where a member stopped reading: a page, how far down a text (0 to 1), or a book's
    chapter counted from 0 with how far down it after the point."""

    __tablename__ = 'user_guide_places'

    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    guide_id = db.Column(db.Integer, db.ForeignKey('game_guides.id', ondelete='CASCADE'), primary_key=True)
    place = db.Column(db.Float, nullable=False, default=0)
    #: The member's own marks: [{place, label}].
    bookmarks = db.Column(db.JSON, nullable=True)
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class GameTrack(db.Model):
    """A soundtrack file found in a game's folder. The file stays where it is."""

    __tablename__ = 'game_tracks'
    __table_args__ = (db.UniqueConstraint('game_uuid', 'path', name='uq_game_track_path'),)

    id = db.Column(db.Integer, primary_key=True)
    game_uuid = db.Column(db.String(36), db.ForeignKey('games.uuid', ondelete='CASCADE'), nullable=False, index=True)
    path = db.Column(db.String(1024), nullable=False)  # below the game's folder, with forward slashes
    title = db.Column(db.String(255), nullable=False)
    position = db.Column(db.Integer, nullable=False, default=0)


class MusicPlaylist(db.Model):
    """A member's own list of soundtrack tracks, in order."""

    __tablename__ = 'music_playlists'

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True)
    name = db.Column(db.String(80), nullable=False)
    track_ids = db.Column(db.JSON, nullable=False, default=list)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class UserPcSpecs(db.Model):
    """The PC a member plays on, to compare with a game's requirements."""

    __tablename__ = 'user_pc_specs'

    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    cpu = db.Column(db.String(120), nullable=True)
    gpu = db.Column(db.String(120), nullable=True)
    ram_gb = db.Column(db.Float, nullable=True)
    free_gb = db.Column(db.Float, nullable=True)


class UserHardware(db.Model):
    """A console, controller or other piece of kit a member keeps, private to them."""

    __tablename__ = 'user_hardware'

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True)
    name = db.Column(db.String(120), nullable=False)
    kind = db.Column(db.String(16), nullable=False, default='console')
    system = db.Column(db.String(80), nullable=True)
    serial = db.Column(db.String(80), nullable=True)
    condition = db.Column(db.String(16), nullable=True)
    price_paid = db.Column(Numeric(10, 2), nullable=True)
    value_now = db.Column(Numeric(10, 2), nullable=True)
    currency = db.Column(db.String(3), nullable=True)
    acquired_on = db.Column(Date, nullable=True)
    location = db.Column(db.String(120), nullable=True)
    lent_to = db.Column(db.String(120), nullable=True)
    lent_on = db.Column(Date, nullable=True)
    notes = db.Column(db.Text, nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class HardwareReceipt(db.Model):
    """A receipt for a piece of hardware.

    The file is in the database, so a backup holds it and deleting the account
    or the hardware takes it along.
    """

    __tablename__ = 'hardware_receipts'

    id = db.Column(db.Integer, primary_key=True)
    hardware_id = db.Column(db.Integer, db.ForeignKey('user_hardware.id', ondelete='CASCADE'),
                            nullable=False, index=True)
    file_name = db.Column(db.String(160), nullable=False)
    media_type = db.Column(db.String(40), nullable=False)
    data = db.Column(db.LargeBinary, nullable=False)


class SpareKey(db.Model):
    """A spare game key somebody in the household may take. ``secret`` is encrypted.

    ``redeemed_at`` alone says whether it is gone, so it stays gone when the
    account that took it is deleted.
    """

    __tablename__ = 'spare_keys'

    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(200), nullable=False)
    store = db.Column(db.String(40), nullable=False)
    note = db.Column(db.String(300), nullable=True)
    secret = db.Column(db.Text, nullable=False)
    added_by = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='SET NULL'), nullable=True, index=True)
    added_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)
    redeemed_by = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='SET NULL'), nullable=True, index=True)
    redeemed_at = db.Column(db.DateTime(timezone=True), nullable=True)


class GameSeries(db.Model):
    """A series as IGDB lists it, kept so the page needs no lookup."""

    __tablename__ = 'game_series'

    id = db.Column(db.Integer, primary_key=True)
    #: ``c<id>`` for an IGDB collection, ``f<id>`` for a franchise.
    igdb_key = db.Column(db.String(24), nullable=False, unique=True)
    name = db.Column(db.String(255), nullable=False)
    #: [{igdb_id, name, date, cover}] in release order.
    entries = db.Column(db.JSON, nullable=False, default=list)
    fetched_at = db.Column(db.DateTime(timezone=True), nullable=False, default=_now)


class GameSeriesLookup(db.Model):
    """That a game's series were asked for, and which ones came back."""

    __tablename__ = 'game_series_lookups'

    game_uuid = db.Column(db.String(36), db.ForeignKey('games.uuid', ondelete='CASCADE'), primary_key=True)
    igdb_id = db.Column(db.Integer, nullable=False)
    series_keys = db.Column(db.JSON, nullable=False, default=list)


class DownloadCacheItem(db.Model):
    """What one thing (a Steam depot, or a whole store) has put in the LAN download cache."""

    __tablename__ = 'download_cache_items'

    service = db.Column(db.String(40), primary_key=True)
    item = db.Column(db.String(40), primary_key=True)  # a Steam depot number, else ''
    stored_bytes = db.Column(db.BigInteger, nullable=False, default=0)
    served_bytes = db.Column(db.BigInteger, nullable=False, default=0)
    last_used_at = db.Column(db.DateTime(timezone=True), nullable=False)


class DownloadCacheLog(db.Model):
    """How far the cache's access log has been read."""

    __tablename__ = 'download_cache_logs'

    path = db.Column(db.String(512), primary_key=True)
    inode = db.Column(db.BigInteger, nullable=False, default=0)
    position = db.Column(db.BigInteger, nullable=False, default=0)
    read_at = db.Column(db.DateTime(timezone=True), nullable=True)


class GameCapture(db.Model):
    """A screenshot or clip found in the captures folder. The file itself is never changed.

    ``owner_id`` is the member whose folder it is in. Without one, only admins
    see it until they share it.
    """

    __tablename__ = 'game_captures'

    id = db.Column(db.Integer, primary_key=True)
    #: Below the captures folder, with ``/`` between folders.
    path = db.Column(db.String(1024), nullable=False, unique=True)
    kind = db.Column(db.String(8), nullable=False)  # image | clip
    size = db.Column(db.BigInteger, nullable=False, default=0)
    modified = db.Column(db.BigInteger, nullable=False, default=0)  # the file's mtime in ns
    taken_at = db.Column(db.DateTime(timezone=True), nullable=False, index=True)
    owner_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'), nullable=True, index=True)
    shared = db.Column(db.Boolean, nullable=False, default=False)
    game_uuid = db.Column(db.String(36), db.ForeignKey('games.uuid', ondelete='SET NULL'), nullable=True, index=True)
    session_id = db.Column(db.Integer, db.ForeignKey('play_sessions.id', ondelete='SET NULL'), nullable=True,
                           index=True)
    #: How the game was found: steam | name | session, ``hand`` once somebody chose, None when it was not.
    matched_by = db.Column(db.String(8), nullable=True)


class GogCopy(db.Model):
    """An admin's own GOG installers, kept on this server for one system and language."""

    __tablename__ = 'gog_copies'
    __table_args__ = (
        db.UniqueConstraint('product_id', 'system', 'language', name='uq_gog_copy'),
    )

    id = db.Column(db.Integer, primary_key=True)
    #: Whose GOG sign-in is used. The files stay when that account goes.
    owner_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='SET NULL'), nullable=True, index=True)
    product_id = db.Column(db.String(32), nullable=False)
    title = db.Column(db.String(255), nullable=False)
    system = db.Column(db.String(8), nullable=False)  # windows | mac | linux
    language = db.Column(db.String(16), nullable=False)
    extras = db.Column(db.Boolean, nullable=False, default=False)
    status = db.Column(db.String(12), nullable=False, default='waiting', index=True)  # waiting|downloading|done|failed
    error = db.Column(db.String(300), nullable=True)
    version = db.Column(db.String(128), nullable=True)
    #: A version GOG has and this copy does not.
    newer = db.Column(db.String(128), nullable=True)
    folder = db.Column(db.String(200), nullable=False)  # below the copies folder
    done_bytes = db.Column(db.BigInteger, nullable=False, default=0)
    total_bytes = db.Column(db.BigInteger, nullable=False, default=0)
    files = db.Column(db.JSON, nullable=True)  # [{name, size, md5}]
    updated_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    checked_at = db.Column(db.DateTime(timezone=True), nullable=True)
