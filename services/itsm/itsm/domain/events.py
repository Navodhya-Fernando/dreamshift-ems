"""Transactional outbox and audit helpers.

``emit`` must be called with the same cursor as the state change it describes, so the change and
its event commit or roll back together (ADR-006).
"""
from __future__ import annotations

import json
import uuid
from typing import Any

from psycopg import Cursor


def _json(value: Any) -> str:
    return json.dumps(value, default=str)


def emit(
    cur: Cursor,
    event_type: str,
    *,
    entity_type: str,
    entity_id: str,
    payload: dict,
    actor_id: str | None,
    idempotency_key: str | None = None,
    correlation_id: str | None = None,
    version: int = 1,
) -> None:
    cur.execute(
        "select itsm.enqueue_event(%s, %s, %s, %s, %s, %s::jsonb, %s::uuid, %s)",
        (
            event_type, version, actor_id, entity_type, entity_id, _json(payload),
            correlation_id or str(uuid.uuid4()),
            idempotency_key or f"{event_type}:{entity_id}:{uuid.uuid4()}",
        ),
    )


def audit(
    cur: Cursor,
    ticket_id: str,
    actor_id: str | None,
    action: str,
    *,
    before: dict | None = None,
    after: dict | None = None,
    reason: str | None = None,
) -> None:
    cur.execute(
        "insert into ticket_audit (ticket_id, actor_id, action, before, after, reason)"
        " values (%s, %s, %s, %s::jsonb, %s::jsonb, %s)",
        (ticket_id, actor_id, action,
         _json(before) if before is not None else None,
         _json(after) if after is not None else None, reason),
    )
