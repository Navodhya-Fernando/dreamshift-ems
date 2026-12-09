"""Engineering command centre overview (staff only)."""
from __future__ import annotations

from fastapi import APIRouter, Depends

from ..auth import Principal, require_staff
from ..db import tx
from ..domain.lifecycle import ACTIVE_WORK, TERMINAL
from ..domain.tickets import serialize

router = APIRouter(prefix="/dashboard", tags=["dashboard"])

_BASE = ("select t.*, rq.name as requester_name, a.name as assignee_name, c.name as category_name"
         " from tickets t join people rq on rq.id = t.requester_id"
         " join service_categories c on c.id = t.category_id left join people a on a.id = t.assignee_id ")


@router.get("/overview")
def overview(p: Principal = Depends(require_staff)):
    terminal = list(TERMINAL)
    with tx(p) as cur:
        def rows(where: str, args: tuple = (), order: str = "t.created_at desc", limit: int = 10):
            cur.execute(_BASE + "where " + where + f" order by {order} limit {limit}", args)
            return [serialize(r, p) for r in cur.fetchall()]

        data = {
            "awaiting_triage": rows("t.status in ('submitted','triage','reopened')", order="t.created_at"),
            "high_priority_incidents": rows("t.kind = 'incident' and t.priority in ('P1','P2') and t.status <> all(%s)",
                                            (terminal,)),
            "overdue_commitments": rows("t.committed_deadline < now() and t.status <> all(%s)", (terminal,),
                                        order="t.committed_deadline"),
            "upcoming_deadlines": rows("t.committed_deadline between now() and now() + interval '7 days'"
                                       " and t.status <> all(%s)", (terminal,), order="t.committed_deadline"),
            "awaiting_requester": rows("t.status in ('waiting_for_info','awaiting_confirmation')", order="t.updated_at"),
            "pending_approvals": rows("t.approval_status = 'pending' and t.status <> all(%s)", (terminal,)),
            "recently_completed": rows("t.status = 'closed'", order="t.closed_at desc"),
        }
        cur.execute(
            """
            select p.id, p.name, e.title, e.weekly_capacity_minutes, e.reserved_incident_pct,
                   count(t.id) filter (where t.status = any(%s)) as open_tickets,
                   coalesce(sum(t.estimated_effort_minutes) filter (where t.status = any(%s)), 0) as open_estimate_minutes,
                   count(t.id) filter (where t.committed_deadline < now() and t.status <> all(%s)) as overdue
            from engineer_profiles e join people p on p.id = e.person_id
            left join tickets t on t.assignee_id = p.id
            where e.active and p.active
            group by p.id, p.name, e.title, e.weekly_capacity_minutes, e.reserved_incident_pct
            order by p.name
            """,
            (list(ACTIVE_WORK), list(ACTIVE_WORK), terminal),
        )
        data["engineer_workload"] = [
            {**r, "planned_capacity_minutes": r["weekly_capacity_minutes"] * (100 - r["reserved_incident_pct"]) // 100}
            for r in cur.fetchall()]
        cur.execute("select status, count(*) as n from tickets group by status")
        data["counts_by_status"] = {r["status"]: r["n"] for r in cur.fetchall()}
    return data
