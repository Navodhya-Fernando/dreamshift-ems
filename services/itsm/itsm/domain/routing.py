"""Request routing: suggest an owner from configured rules.

Rules, engineers and capacities are configuration rows; nothing about specific people lives in
code (ADR-010). The suggestion is advisory: an engineer still accepts or reassigns the ticket,
so an employee can never commit engineering capacity by submitting a request.
"""
from __future__ import annotations

from psycopg import Cursor

from .lifecycle import ACTIVE_WORK


def _open_load_minutes(cur: Cursor, person_id: str) -> int:
    cur.execute(
        "select coalesce(sum(coalesce(estimated_effort_minutes, 0)), 0) as m from tickets"
        " where assignee_id = %s and status = any(%s)",
        (person_id, list(ACTIVE_WORK)),
    )
    return int(cur.fetchone()["m"])


def _available(cur: Cursor, person_id: str | None) -> dict | None:
    if not person_id:
        return None
    cur.execute(
        "select p.id, e.weekly_capacity_minutes, e.reserved_incident_pct from people p"
        " join engineer_profiles e on e.person_id = p.id"
        " where p.id = %s and p.active and e.active",
        (person_id,),
    )
    return cur.fetchone()


def suggest_assignee(
    cur: Cursor, *, category_id: str, request_type_id: str, related_systems: list[str]
) -> tuple[str | None, str]:
    """Return ``(person_id, explanation)``."""
    cur.execute(
        """
        select r.*, case
                 when r.request_type_id is not null then 1
                 when r.system_ref is not null then 2
                 when r.category_id is not null then 3
                 else 4 end as specificity
        from routing_rules r
        where r.active
          and (r.request_type_id is null or r.request_type_id = %s)
          and (r.category_id is null or r.category_id = %s)
          and (r.system_ref is null or r.system_ref = any(%s))
        order by specificity, precedence
        """,
        (request_type_id, category_id, related_systems or []),
    )
    for rule in cur.fetchall():
        primary = _available(cur, rule["primary_person_id"])
        backup = _available(cur, rule["backup_person_id"])
        if primary and backup:
            usable = primary["weekly_capacity_minutes"] * (100 - primary["reserved_incident_pct"]) // 100
            if usable and _open_load_minutes(cur, primary["id"]) >= usable:
                return backup["id"], "Backup owner: primary owner is at capacity"
        if primary:
            return primary["id"], "Primary owner from routing rules"
        if backup:
            return backup["id"], "Backup owner: primary owner unavailable"
    return None, "No routing rule matched; needs triage"
