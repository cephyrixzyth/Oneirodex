"""Empty the database so the next start runs the setup wizard (``--force-setup``).

    python -m oneirodex.utils.force_setup

Every table goes, Alembic's own included, so the next start builds the schema
from the first migration like a new install does. Files on disk stay.
"""
from __future__ import annotations

import sys

from sqlalchemy import create_engine, text


def drop_everything(engine) -> int:
    """Drop every table and enum type in ``public``, all or nothing."""
    with engine.begin() as conn:
        quote = conn.dialect.identifier_preparer.quote
        tables = conn.execute(text(
            "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
        )).scalars().all()
        for table in tables:
            conn.execute(text(f'DROP TABLE public.{quote(table)} CASCADE'))
        enums = conn.execute(text(
            'SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace '
            "WHERE n.nspname = 'public' AND t.typtype = 'e' ORDER BY t.typname"
        )).scalars().all()
        for enum in enums:
            conn.execute(text(f'DROP TYPE public.{quote(enum)} CASCADE'))
    return len(tables)


def main() -> int:
    from dotenv import load_dotenv

    load_dotenv()
    from config import Config

    engine = create_engine(Config.SQLALCHEMY_DATABASE_URI)
    try:
        count = drop_everything(engine)
    except Exception as exc:  # noqa: BLE001 - driver errors can carry the database URL
        sys.stderr.write(f'Database reset failed ({type(exc).__name__}); nothing was changed.\n')
        return 1
    finally:
        engine.dispose()
    sys.stdout.write(
        f'Database reset complete: {count} tables dropped.\n'
        'Start Oneirodex again and the setup wizard will run.\n'
    )
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
