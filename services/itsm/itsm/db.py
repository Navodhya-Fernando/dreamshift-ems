"""Database access.

Every request runs in one transaction that drops to the non-owner ``itsm_app`` role and publishes
the caller's identity to Row Level Security policies through ``SET LOCAL`` settings (ADR-003).
"""
from __future__ import annotations

from contextlib import contextmanager
from typing import TYPE_CHECKING, Iterator

from psycopg import Cursor, sql
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .config import get_settings

if TYPE_CHECKING:
    from .auth import Principal

_pool: ConnectionPool | None = None


def get_pool() -> ConnectionPool:
    global _pool
    if _pool is None:
        s = get_settings()
        _pool = ConnectionPool(
            s.database_url,
            min_size=1,
            max_size=s.db_pool_max,
            kwargs={"options": "-c search_path=itsm,public", "autocommit": False},
            open=True,
        )
    return _pool


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


@contextmanager
def tx(principal: "Principal | None" = None) -> Iterator[Cursor]:
    """One transaction, RLS-scoped to ``principal`` (or to no one, for system work)."""
    s = get_settings()
    with get_pool().connection() as conn:
        with conn.transaction():
            with conn.cursor(row_factory=dict_row) as cur:
                cur.execute(sql.SQL("SET LOCAL ROLE {}").format(sql.Identifier(s.db_app_role)))
                cur.execute(
                    "select set_config('app.user_id', %s, true),"
                    " set_config('app.is_staff', %s, true),"
                    " set_config('app.head_of', %s, true),"
                    " set_config('app.is_system', %s, true)",
                    (
                        principal.user_id if principal else "",
                        "on" if principal and principal.is_staff else "off",
                        ",".join(principal.head_of_departments) if principal else "",
                        "on" if principal is None else "off",
                    ),
                )
                yield cur
