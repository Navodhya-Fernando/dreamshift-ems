"""Ticket engine: creation, updates, lifecycle, comments and links.

All checks here are authoritative. RLS (migration 0002) repeats the visibility rules in the
database so a bug in this module cannot leak another person's tickets or internal notes.
"""
from __future__ import annotations

import datetime as dt
import json
from typing import Any

from psycopg import Cursor, sql

from ..auth import Principal
from ..config import get_settings
from ..db import tx
from ..errors import Conflict, Forbidden, Invalid, NotFound
from . import lifecycle
from .events import audit, emit
from .forms import FormError, validate_submission
from .routing import suggest_assignee

STAFF_FIELDS = {
    "priority", "assignee_id", "committed_deadline", "estimated_effort_minutes",
    "actual_effort_minutes", "related_systems", "parent_id", "kind", "approval_status",
}
REQUESTER_FIELDS = {
    "title", "description", "business_impact", "business_justification",
    "requested_deadline", "form_data",
}
# Employees may suggest affected systems when they submit; engineers own them afterwards.
CREATE_STAFF_ONLY = STAFF_FIELDS - {"related_systems"}
REQUESTER_EDITABLE_STATUSES = {"submitted", "triage", "waiting_for_info"}
STAFF_ONLY_KEYS = {"suggested_assignee_id"}


def serialize(row: dict, p: Principal) -> dict:
    out = {k: (v.isoformat() if isinstance(v, (dt.date, dt.datetime)) else v) for k, v in row.items()}
    for k in ("id", "category_id", "request_type_id", "department_id", "parent_id", "duplicate_of_id"):
        if out.get(k) is not None:
            out[k] = str(out[k])
    if not p.is_staff:
        for k in STAFF_ONLY_KEYS:
            out.pop(k, None)
    out["links"] = {
        "ems": f"{get_settings().ems_base_url}/requests/{out['reference']}",
        "itsm": f"{get_settings().itsm_public_base_url}/tickets/{out['reference']}",
    }
    return out


def _fetch(cur: Cursor, ref_or_id: str, *, for_update: bool = False) -> dict:
    query = "select * from tickets where reference = %s" if "-" in ref_or_id and len(ref_or_id) < 32 \
        else "select * from tickets where id::text = %s"
    cur.execute(query + (" for update" if for_update else ""), (ref_or_id,))
    row = cur.fetchone()
    if not row:
        raise NotFound("Ticket not found")
    return row


def _parse_deadline(value: Any) -> dt.date | None:
    if value in (None, ""):
        return None
    try:
        d = dt.date.fromisoformat(str(value))
    except ValueError as exc:
        raise Invalid("requested_deadline must be YYYY-MM-DD") from exc
    if d < dt.date.today():
        raise Invalid("requested_deadline cannot be in the past")
    return d


def create_ticket(p: Principal, data: dict, *, idempotency_key: str | None = None, source: str = "portal",
                  source_ref: str | None = None) -> tuple[dict, bool]:
    """Create a ticket. Returns ``(ticket, created)``; ``created`` is False for a replay."""
    forbidden = (CREATE_STAFF_ONLY & data.keys()) if not p.is_staff else set()
    if forbidden:
        raise Forbidden(f"Only engineers can set: {', '.join(sorted(forbidden))}")

    with tx(p) as cur:
        if idempotency_key:
            cur.execute("select ticket_id from idempotency_keys where person_id = %s and key = %s",
                        (p.user_id, idempotency_key))
            hit = cur.fetchone()
            if hit:
                return serialize(_fetch(cur, str(hit["ticket_id"])), p), False
        if source_ref:
            cur.execute("select * from tickets where source = %s and source_ref = %s", (source, source_ref))
            existing = cur.fetchone()
            if existing:
                return serialize(existing, p), False

        cur.execute(
            "select t.*, c.active as category_active from request_types t"
            " join service_categories c on c.id = t.category_id where t.code = %s",
            (data.get("request_type"),),
        )
        rtype = cur.fetchone()
        if not rtype or not rtype["active"] or not rtype["category_active"]:
            raise Invalid("Unknown or inactive request type")
        try:
            form = validate_submission(rtype["form_schema"], data.get("form_data"))
        except FormError as exc:
            raise Invalid("Some fields need attention", details=exc.errors) from exc

        requested = _parse_deadline(data.get("requested_deadline"))
        related = [str(s)[:100] for s in (data.get("related_systems") or [])][:20]
        cur.execute("select department_id from people where id = %s", (p.user_id,))
        dept = (cur.fetchone() or {}).get("department_id")

    # Routing reads everyone's workload, so it runs as a system query; it only produces a hint.
    with tx(None) as sys_cur:
        suggested, why = suggest_assignee(sys_cur, category_id=str(rtype["category_id"]),
                                          request_type_id=str(rtype["id"]), related_systems=related)

    with tx(p) as cur:
        cur.execute("select nextval('ticket_number_seq') as n")
        reference = f"{get_settings().ticket_reference_prefix}-{cur.fetchone()['n']}"
        values = {
            "reference": reference,
            "kind": data.get("kind") if p.is_staff and data.get("kind") else rtype["kind"],
            "requester_id": p.user_id,
            "department_id": dept,
            "category_id": rtype["category_id"],
            "request_type_id": rtype["id"],
            "title": str(data.get("title") or "").strip(),
            "description": str(data.get("description") or "").strip(),
            "form_data": json.dumps(form),
            "business_impact": str(data.get("business_impact") or "").strip()[:4000],
            "business_justification": str(data.get("business_justification") or "").strip()[:4000],
            "requested_deadline": requested,
            "priority": data.get("priority") if p.is_staff and data.get("priority") else rtype["default_priority"],
            "related_systems": related,
            "approval_required": rtype["requires_approval"],
            "approval_status": "pending" if rtype["requires_approval"] else "not_required",
            "suggested_assignee_id": suggested,
            "source": source,
            "source_ref": source_ref,
        }
        if not 3 <= len(values["title"]) <= 200:
            raise Invalid("Title must be 3 to 200 characters")
        cols = list(values)
        cur.execute(
            sql.SQL("insert into tickets ({}) values ({}) on conflict do nothing returning *").format(
                sql.SQL(", ").join(map(sql.Identifier, cols)),
                sql.SQL(", ").join(sql.Placeholder() * len(cols))),
            [values[c] for c in cols],
        )
        row = cur.fetchone()
        if row is None:  # a concurrent request created the same source_ref first
            cur.execute("select * from tickets where source = %s and source_ref = %s", (source, source_ref))
            return serialize(cur.fetchone(), p), False
        tid = str(row["id"])
        if idempotency_key:
            cur.execute("insert into idempotency_keys (key, person_id, ticket_id) values (%s, %s, %s)",
                        (idempotency_key, p.user_id, tid))
        audit(cur, tid, p.user_id, "created", after={"status": row["status"], "reference": reference},
              reason=why)
        emit(cur, "ticket.created", entity_type="ticket", entity_id=tid, actor_id=p.user_id,
             idempotency_key=f"ticket.created:{tid}",
             payload={"reference": reference, "title": row["title"], "requester_id": p.user_id,
                      "category_id": str(row["category_id"]), "priority": row["priority"],
                      "suggested_assignee_id": suggested})
        return serialize(row, p), True


def get_ticket(p: Principal, ref: str) -> dict:
    with tx(p) as cur:
        row = _fetch(cur, ref)
        result = serialize(row, p)
        result["allowed_transitions"] = sorted(lifecycle.allowed_transitions(
            row["status"], is_staff=p.is_staff, is_requester=row["requester_id"] == p.user_id))
        return result


def list_tickets(p: Principal, *, scope: str = "mine", status: str | None = None, assignee: str | None = None,
                 category: str | None = None, priority: str | None = None, department: str | None = None,
                 q: str | None = None, limit: int = 50, offset: int = 0) -> list[dict]:
    where, args = [], []
    if scope == "mine":
        where.append("t.requester_id = %s"); args.append(p.user_id)
    elif scope == "assigned":
        where.append("t.assignee_id = %s"); args.append(p.user_id)
    elif scope == "department":
        if not p.head_of_departments and not p.is_staff:
            raise Forbidden("Department head access required")
        where.append("t.department_id::text = any(%s)"); args.append(list(p.head_of_departments))
    elif scope == "all":
        if not p.is_staff:
            raise Forbidden("Engineering access required")
    else:
        raise Invalid("scope must be mine, assigned, department or all")
    if status == "open":
        where.append("t.status <> all(%s)"); args.append(list(lifecycle.TERMINAL))
    elif status:
        where.append("t.status = %s"); args.append(status)
    for col, val in (("t.assignee_id", assignee), ("c.code", category), ("t.priority", priority),
                     ("d.code", department)):
        if val:
            where.append(f"{col} = %s"); args.append(val)
    if q:
        where.append("(t.title ilike %s or t.reference ilike %s or t.description ilike %s)")
        like = f"%{q.strip()[:100]}%"; args += [like, like, like]
    query = ("select t.*, c.code as category_code, c.name as category_name, rt.name as request_type_name,"
             " rq.name as requester_name, a.name as assignee_name from tickets t"
             " join service_categories c on c.id = t.category_id"
             " join request_types rt on rt.id = t.request_type_id"
             " join people rq on rq.id = t.requester_id"
             " left join people a on a.id = t.assignee_id"
             " left join departments d on d.id = t.department_id"
             + (" where " + " and ".join(where) if where else "")
             + " order by t.created_at desc limit %s offset %s")
    with tx(p) as cur:
        cur.execute(query, [*args, min(max(limit, 1), 200), max(offset, 0)])
        return [serialize(r, p) for r in cur.fetchall()]


def update_ticket(p: Principal, ref: str, expected_version: int, changes: dict) -> dict:
    unknown = changes.keys() - STAFF_FIELDS - REQUESTER_FIELDS
    if unknown:
        raise Invalid(f"Unknown fields: {', '.join(sorted(unknown))}")
    with tx(p) as cur:
        row = _fetch(cur, ref, for_update=True)
        is_requester = row["requester_id"] == p.user_id
        staff_changes = STAFF_FIELDS & changes.keys()
        if staff_changes and not p.is_staff:
            raise Forbidden(f"Only engineers can change: {', '.join(sorted(staff_changes))}")
        req_changes = REQUESTER_FIELDS & changes.keys()
        if req_changes and not p.is_staff:
            if not is_requester:
                raise Forbidden("Only the requester can edit this request")
            if row["status"] not in REQUESTER_EDITABLE_STATUSES:
                raise Conflict("This request can no longer be edited; add a comment instead")
        if row["version"] != expected_version:
            raise Conflict("This ticket was changed by someone else; reload and try again",
                           details={"current_version": row["version"]})

        values: dict[str, Any] = {}
        for key, value in changes.items():
            if key == "requested_deadline":
                values[key] = _parse_deadline(value)
            elif key == "form_data":
                cur.execute("select form_schema from request_types where id = %s", (row["request_type_id"],))
                try:
                    values[key] = json.dumps(validate_submission(cur.fetchone()["form_schema"], value))
                except FormError as exc:
                    raise Invalid("Some fields need attention", details=exc.errors) from exc
            elif key == "assignee_id" and value is not None:
                cur.execute("select 1 from engineer_profiles e join people p on p.id = e.person_id"
                            " where e.person_id = %s and e.active and p.active", (value,))
                if not cur.fetchone():
                    raise Invalid("Assignee must be an active engineer")
                values[key] = value
            elif key == "committed_deadline" and value is not None:
                try:
                    parsed = dt.datetime.fromisoformat(str(value))
                except ValueError as exc:
                    raise Invalid("committed_deadline must be an ISO date-time") from exc
                if parsed.tzinfo is None:
                    raise Invalid("committed_deadline must include a time zone")
                values[key] = parsed
            elif key == "priority" and value not in ("P1", "P2", "P3", "P4"):
                raise Invalid("priority must be P1 to P4")
            elif key == "parent_id" and value is not None:
                parent = _fetch(cur, str(value))
                if str(parent["id"]) == str(row["id"]) or parent["parent_id"] is not None:
                    raise Invalid("Parent must be a different top-level ticket")
                values[key] = parent["id"]
            else:
                values[key] = value
        if not values:
            raise Invalid("No changes")
        before = {k: row[k] for k in values}
        assigns = [sql.SQL("{} = {}").format(sql.Identifier(k), sql.Placeholder()) for k in values]
        cur.execute(
            sql.SQL("update tickets set {}, version = version + 1, updated_at = now()"
                    " where id = %s and version = %s returning *").format(sql.SQL(", ").join(assigns)),
            [*values.values(), row["id"], expected_version],
        )
        new = cur.fetchone()
        tid = str(row["id"])
        if "assignee_id" in values and before["assignee_id"] != new["assignee_id"]:
            audit(cur, tid, p.user_id, "assigned", before={"assignee_id": before["assignee_id"]},
                  after={"assignee_id": new["assignee_id"]})
            emit(cur, "ticket.assigned", entity_type="ticket", entity_id=tid, actor_id=p.user_id,
                 payload={"reference": new["reference"], "assignee_id": new["assignee_id"],
                          "previous_assignee_id": before["assignee_id"], "requester_id": new["requester_id"]})
        if "committed_deadline" in values and before["committed_deadline"] != new["committed_deadline"]:
            audit(cur, tid, p.user_id, "deadline_committed", before={"committed_deadline": before["committed_deadline"]},
                  after={"committed_deadline": new["committed_deadline"]})
            emit(cur, "ticket.deadline_changed", entity_type="ticket", entity_id=tid, actor_id=p.user_id,
                 payload={"reference": new["reference"], "committed_deadline": new["committed_deadline"],
                          "requester_id": new["requester_id"]})
        rest = {k: v for k, v in values.items() if k not in ("assignee_id", "committed_deadline")}
        if rest:
            audit(cur, tid, p.user_id, "updated", before={k: before[k] for k in rest},
                  after={k: new[k] for k in rest})
        return serialize(new, p)


def transition(p: Principal, ref: str, expected_version: int, to: str, *, reason: str | None = None,
               resolution: str | None = None, duplicate_of: str | None = None) -> dict:
    with tx(p) as cur:
        row = _fetch(cur, ref, for_update=True)
        if row["version"] != expected_version:
            raise Conflict("This ticket was changed by someone else; reload and try again",
                           details={"current_version": row["version"]})
        is_requester = row["requester_id"] == p.user_id
        if not p.is_staff and not is_requester:
            raise Forbidden("You cannot change this ticket")
        if to == "reopened" and row["status"] == "closed" and not p.is_staff:
            window = dt.timedelta(days=get_settings().reopen_window_days)
            if row["closed_at"] and dt.datetime.now(dt.timezone.utc) - row["closed_at"] > window:
                raise Conflict("This request was closed too long ago to reopen; please raise a new one")
        try:
            lifecycle.check_transition(
                lifecycle.TicketState(row["status"], row["assignee_id"], row["committed_deadline"], row["resolution"]),
                to, is_staff=p.is_staff, is_requester=is_requester, resolution=resolution, reason=reason)
        except lifecycle.TransitionError as exc:
            raise Conflict(str(exc)) from exc

        dup_id = None
        if duplicate_of:
            if to != "rejected" or not p.is_staff:
                raise Invalid("duplicate_of is only valid when an engineer rejects a ticket")
            dup = _fetch(cur, duplicate_of)
            if dup["id"] == row["id"]:
                raise Invalid("A ticket cannot duplicate itself")
            dup_id = dup["id"]

        cur.execute(
            """
            update tickets set status = %s, version = version + 1, updated_at = now(),
              resolution = coalesce(%s, resolution),
              duplicate_of_id = coalesce(%s, duplicate_of_id),
              closed_at = case when %s in ('closed','rejected','cancelled') then now()
                               when %s = 'reopened' then null else closed_at end,
              first_response_at = case when first_response_at is null and %s then now() else first_response_at end
            where id = %s and version = %s returning *
            """,
            (to, resolution, dup_id, to, to, p.is_staff and not is_requester, row["id"], expected_version),
        )
        new = cur.fetchone()
        tid = str(row["id"])
        audit(cur, tid, p.user_id, "status_changed", before={"status": row["status"]}, after={"status": to},
              reason=reason)
        event = {"closed": "ticket.completed", "reopened": "ticket.reopened"}.get(to, "ticket.status_changed")
        emit(cur, event, entity_type="ticket", entity_id=tid, actor_id=p.user_id,
             payload={"reference": new["reference"], "from": row["status"], "to": to, "reason": reason,
                      "requester_id": new["requester_id"], "assignee_id": new["assignee_id"]})
        return serialize(new, p)


def add_comment(p: Principal, ref: str, body: str, *, visibility: str = "public", source: str = "itsm") -> dict:
    body = (body or "").strip()
    if not body:
        raise Invalid("Comment cannot be empty")
    if visibility not in ("public", "internal"):
        raise Invalid("visibility must be public or internal")
    if visibility == "internal" and not p.is_staff:
        raise Forbidden("Only engineers can write internal notes")
    with tx(p) as cur:
        row = _fetch(cur, ref)
        if not p.is_staff and row["requester_id"] != p.user_id:
            raise Forbidden("Only the requester and engineers can comment")
        cur.execute(
            "insert into ticket_comments (ticket_id, author_id, visibility, body, source)"
            " values (%s, %s, %s, %s, %s) returning *",
            (row["id"], p.user_id, visibility, body[:20000], source),
        )
        c = cur.fetchone()
        tid = str(row["id"])
        if p.is_staff and visibility == "public" and row["first_response_at"] is None and row["requester_id"] != p.user_id:
            cur.execute("update tickets set first_response_at = now() where id = %s", (row["id"],))
        if visibility == "public":
            audit(cur, tid, p.user_id, "commented", after={"comment_id": str(c["id"])})
            emit(cur, "ticket.comment_added", entity_type="ticket", entity_id=tid, actor_id=p.user_id,
                 idempotency_key=f"ticket.comment_added:{c['id']}",
                 payload={"reference": row["reference"], "comment_id": str(c["id"]), "author_id": p.user_id,
                          "requester_id": row["requester_id"], "assignee_id": row["assignee_id"],
                          "excerpt": body[:280]})
        else:
            audit(cur, tid, p.user_id, "internal_note_added", after={"comment_id": str(c["id"])})
        return _comment(c)


def list_comments(p: Principal, ref: str) -> list[dict]:
    with tx(p) as cur:
        row = _fetch(cur, ref)
        cur.execute(
            "select c.*, a.name as author_name from ticket_comments c left join people a on a.id = c.author_id"
            " where c.ticket_id = %s and (c.visibility = 'public' or %s) order by c.created_at",
            (row["id"], p.is_staff),
        )
        return [_comment(c) for c in cur.fetchall()]


def history(p: Principal, ref: str) -> list[dict]:
    with tx(p) as cur:
        row = _fetch(cur, ref)
        cur.execute("select a.*, pe.name as actor_name from ticket_audit a left join people pe on pe.id = a.actor_id"
                    " where a.ticket_id = %s order by a.id", (row["id"],))
        return [{**r, "ticket_id": str(r["ticket_id"]), "created_at": r["created_at"].isoformat()}
                for r in cur.fetchall()]


def link(p: Principal, ref: str, other: str, kind: str) -> None:
    if not p.is_staff:
        raise Forbidden("Engineering access required")
    if kind not in ("related", "blocks", "depends_on"):
        raise Invalid("kind must be related, blocks or depends_on")
    with tx(p) as cur:
        a, b = _fetch(cur, ref), _fetch(cur, other)
        if a["id"] == b["id"]:
            raise Invalid("Cannot link a ticket to itself")
        cur.execute("insert into ticket_links (from_ticket_id, to_ticket_id, kind, created_by)"
                    " values (%s, %s, %s, %s) on conflict do nothing", (a["id"], b["id"], kind, p.user_id))
        audit(cur, str(a["id"]), p.user_id, "linked", after={"to": b["reference"], "kind": kind})


def _comment(c: dict) -> dict:
    return {"id": str(c["id"]), "ticket_id": str(c["ticket_id"]), "author_id": c["author_id"],
            "author_name": c.get("author_name"), "visibility": c["visibility"], "body": c["body"],
            "source": c["source"], "created_at": c["created_at"].isoformat()}
