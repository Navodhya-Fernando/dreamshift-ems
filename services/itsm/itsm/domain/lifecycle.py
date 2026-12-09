"""Ticket lifecycle state machine, enforced on the server.

Submitted → Triage → Accepted → Scheduled → In Progress → Testing → Awaiting Requester
Confirmation → Closed, plus Waiting for Information, Blocked, On Hold, Rejected, Cancelled and
Reopened. Engineers drive delivery; requesters may only cancel, answer, confirm or reopen.
"""
from __future__ import annotations

from dataclasses import dataclass

STATUSES = (
    "submitted", "triage", "accepted", "scheduled", "in_progress", "testing",
    "awaiting_confirmation", "closed", "waiting_for_info", "blocked", "on_hold",
    "rejected", "cancelled", "reopened",
)
TERMINAL = frozenset({"closed", "rejected", "cancelled"})
OPEN = frozenset(STATUSES) - TERMINAL
ACTIVE_WORK = frozenset({"accepted", "scheduled", "in_progress", "testing", "blocked", "on_hold", "reopened"})

# Transitions engineers (staff) may make.
STAFF_TRANSITIONS: dict[str, frozenset[str]] = {
    "submitted": frozenset({"triage", "accepted", "waiting_for_info", "rejected", "cancelled"}),
    "triage": frozenset({"accepted", "waiting_for_info", "rejected", "cancelled"}),
    "accepted": frozenset({"scheduled", "in_progress", "waiting_for_info", "on_hold", "cancelled"}),
    "scheduled": frozenset({"in_progress", "blocked", "on_hold", "cancelled"}),
    "in_progress": frozenset({"testing", "awaiting_confirmation", "waiting_for_info", "blocked", "on_hold"}),
    "testing": frozenset({"in_progress", "awaiting_confirmation", "blocked"}),
    "awaiting_confirmation": frozenset({"closed", "in_progress"}),
    "waiting_for_info": frozenset({"triage", "accepted", "in_progress", "cancelled"}),
    "blocked": frozenset({"in_progress", "scheduled", "on_hold", "cancelled"}),
    "on_hold": frozenset({"accepted", "scheduled", "in_progress", "cancelled"}),
    "reopened": frozenset({"triage", "accepted", "in_progress"}),
    "closed": frozenset({"reopened"}),
    "rejected": frozenset(),
    "cancelled": frozenset(),
}

# Transitions the requester may make on their own ticket.
REQUESTER_TRANSITIONS: dict[str, frozenset[str]] = {
    "submitted": frozenset({"cancelled"}),
    "triage": frozenset({"cancelled"}),
    "accepted": frozenset({"cancelled"}),
    "scheduled": frozenset({"cancelled"}),
    "on_hold": frozenset({"cancelled"}),
    "waiting_for_info": frozenset({"triage", "cancelled"}),
    "awaiting_confirmation": frozenset({"closed", "reopened"}),
    "closed": frozenset({"reopened"}),
}


@dataclass(frozen=True)
class TicketState:
    status: str
    assignee_id: str | None
    committed_deadline: object | None
    resolution: str | None


class TransitionError(ValueError):
    pass


def allowed_transitions(status: str, *, is_staff: bool, is_requester: bool) -> frozenset[str]:
    allowed: set[str] = set()
    if is_staff:
        allowed |= STAFF_TRANSITIONS.get(status, frozenset())
    if is_requester:
        allowed |= REQUESTER_TRANSITIONS.get(status, frozenset())
    return frozenset(allowed)


def check_transition(
    state: TicketState,
    to: str,
    *,
    is_staff: bool,
    is_requester: bool,
    resolution: str | None = None,
    reason: str | None = None,
) -> None:
    """Raise ``TransitionError`` unless the move is valid for this actor and ticket."""
    if to not in STATUSES:
        raise TransitionError(f"Unknown status '{to}'")
    if to == state.status:
        raise TransitionError(f"Ticket is already {to}")
    if to not in allowed_transitions(state.status, is_staff=is_staff, is_requester=is_requester):
        raise TransitionError(f"Cannot move from {state.status} to {to}")
    if to in {"scheduled", "in_progress", "testing", "awaiting_confirmation"} and not state.assignee_id:
        raise TransitionError(f"Assign an engineer before moving to {to}")
    if to == "scheduled" and not state.committed_deadline:
        raise TransitionError("Set a committed deadline before scheduling")
    if to == "awaiting_confirmation" and not (resolution or state.resolution):
        raise TransitionError("Add resolution details before asking the requester to confirm")
    if to == "closed" and is_staff and not is_requester and not (resolution or state.resolution):
        raise TransitionError("Add resolution details before closing")
    if to in {"rejected", "cancelled", "on_hold", "blocked", "waiting_for_info", "reopened"} and not (reason or "").strip():
        raise TransitionError(f"A reason is required to move to {to}")
