from __future__ import annotations

import datetime as dt
from typing import Any, Literal

from fastapi import APIRouter, Depends, Header, Query, Response
from psycopg.errors import UniqueViolation
from pydantic import BaseModel, Field

from ..auth import Principal, current_principal
from ..domain import tickets as svc

router = APIRouter(prefix="/tickets", tags=["tickets"])


class TicketCreate(BaseModel):
    request_type: str = Field(..., max_length=80)
    title: str = Field(..., min_length=3, max_length=200)
    description: str = Field("", max_length=20000)
    form_data: dict[str, Any] = Field(default_factory=dict)
    business_impact: str = Field("", max_length=4000)
    business_justification: str = Field("", max_length=4000)
    requested_deadline: dt.date | None = None
    related_systems: list[str] = Field(default_factory=list, max_length=20)
    # Engineer-only on create (rejected for employees):
    priority: Literal["P1", "P2", "P3", "P4"] | None = None
    kind: Literal["request", "incident", "change"] | None = None


class TicketPatch(BaseModel):
    expected_version: int
    changes: dict[str, Any]


class TransitionIn(BaseModel):
    expected_version: int
    to: str
    reason: str | None = Field(None, max_length=4000)
    resolution: str | None = Field(None, max_length=20000)
    duplicate_of: str | None = None


class CommentIn(BaseModel):
    body: str = Field(..., min_length=1, max_length=20000)
    visibility: Literal["public", "internal"] = "public"


class LinkIn(BaseModel):
    other: str
    kind: Literal["related", "blocks", "depends_on"]


@router.post("", status_code=201)
def create(body: TicketCreate, response: Response, p: Principal = Depends(current_principal),
           idempotency_key: str | None = Header(default=None, max_length=128)):
    data = body.model_dump(exclude_none=True)
    try:
        ticket, created = svc.create_ticket(p, data, idempotency_key=idempotency_key)
    except UniqueViolation:
        # Two concurrent retries with the same key: the loser returns the winner's ticket.
        ticket, created = svc.create_ticket(p, data, idempotency_key=idempotency_key)
    if not created:
        response.status_code = 200
    return ticket


@router.get("")
def list_(p: Principal = Depends(current_principal),
          scope: Literal["mine", "assigned", "department", "all"] = "mine",
          status: str | None = None, assignee: str | None = None, category: str | None = None,
          priority: str | None = None, department: str | None = None, q: str | None = Query(None, max_length=100),
          limit: int = 50, offset: int = 0):
    return {"items": svc.list_tickets(p, scope=scope, status=status, assignee=assignee, category=category,
                                      priority=priority, department=department, q=q, limit=limit, offset=offset)}


@router.get("/{ref}")
def get(ref: str, p: Principal = Depends(current_principal)):
    return svc.get_ticket(p, ref)


@router.patch("/{ref}")
def patch(ref: str, body: TicketPatch, p: Principal = Depends(current_principal)):
    return svc.update_ticket(p, ref, body.expected_version, body.changes)


@router.post("/{ref}/transitions")
def move(ref: str, body: TransitionIn, p: Principal = Depends(current_principal)):
    return svc.transition(p, ref, body.expected_version, body.to, reason=body.reason,
                          resolution=body.resolution, duplicate_of=body.duplicate_of)


@router.get("/{ref}/comments")
def comments(ref: str, p: Principal = Depends(current_principal)):
    return {"items": svc.list_comments(p, ref)}


@router.post("/{ref}/comments", status_code=201)
def comment(ref: str, body: CommentIn, p: Principal = Depends(current_principal)):
    return svc.add_comment(p, ref, body.body, visibility=body.visibility)


@router.get("/{ref}/history")
def history(ref: str, p: Principal = Depends(current_principal)):
    return {"items": svc.history(p, ref)}


@router.post("/{ref}/links", status_code=204)
def link(ref: str, body: LinkIn, p: Principal = Depends(current_principal)):
    svc.link(p, ref, body.other, body.kind)
