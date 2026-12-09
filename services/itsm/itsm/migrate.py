"""Apply ``migrations/*.sql`` in order, once each.

Applied files are checksummed; editing a migration that has already run is refused, so changes
must be new, additive migration files. Run with ``python -m itsm.migrate``.
"""
from __future__ import annotations

import hashlib
import sys
from pathlib import Path

import psycopg

from .config import get_settings

MIGRATIONS_DIR = Path(__file__).resolve().parent.parent / "migrations"


def migrate(database_url: str | None = None, *, verbose: bool = True) -> list[str]:
    url = database_url or get_settings().database_url
    applied_now: list[str] = []
    with psycopg.connect(url, autocommit=False) as conn:
        with conn.cursor() as cur:
            cur.execute("select pg_advisory_lock(hashtext('itsm.migrate'))")
            cur.execute(
                "create schema if not exists itsm;"
                "create table if not exists itsm.schema_migrations ("
                " version text primary key, checksum text not null,"
                " applied_at timestamptz not null default now())"
            )
            conn.commit()
            cur.execute("select version, checksum from itsm.schema_migrations")
            done = dict(cur.fetchall())
            for path in sorted(MIGRATIONS_DIR.glob("*.sql")):
                body = path.read_text()
                checksum = hashlib.sha256(body.encode()).hexdigest()
                if path.name in done:
                    if done[path.name] != checksum:
                        raise RuntimeError(f"{path.name} changed after it was applied; add a new migration instead")
                    continue
                cur.execute(body)
                cur.execute(
                    "insert into itsm.schema_migrations (version, checksum) values (%s, %s)",
                    (path.name, checksum),
                )
                conn.commit()
                applied_now.append(path.name)
                if verbose:
                    print(f"applied {path.name}")
            cur.execute("select pg_advisory_unlock(hashtext('itsm.migrate'))")
            conn.commit()
    return applied_now


if __name__ == "__main__":
    migrate(sys.argv[1] if len(sys.argv) > 1 else None)
