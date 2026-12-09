from __future__ import annotations

import json
from typing import Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from ..auth import Principal, current_principal, require_admin
from ..db import tx
from ..domain.forms import FormError, validate_schema
from ..errors import Invalid, NotFound

router = APIRouter(prefix="/catalogue", tags=["catalogue"])


@router.get("")
def catalogue(include_inactive: bool = False, p: Principal = Depends(current_principal)):
    show_all = include_inactive and p.is_admin
    with tx(p) as cur:
        cur.execute("select * from service_categories where active or %s order by sort_order, name", (show_all,))
        cats = cur.fetchall()
        cur.execute("select * from request_types where active or %s order by sort_order, name", (show_all,))
        types = cur.fetchall()
    by_cat: dict[str, list] = {}
    for t in types:
        by_cat.setdefault(str(t["category_id"]), []).append({
            "id": str(t["id"]), "code": t["code"], "name": t["name"], "description": t["description"],
            "kind": t["kind"], "form_schema": t["form_schema"], "requires_approval": t["requires_approval"],
            "active": t["active"]})
    return {"categories": [{"id": str(c["id"]), "code": c["code"], "name": c["name"],
                            "description": c["description"], "active": c["active"],
                            "request_types": by_cat.get(str(c["id"]), [])} for c in cats]}


class RequestTypeIn(BaseModel):
    category_code: str
    code: str = Field(..., pattern=r"^[a-z][a-z0-9_]{1,79}$")
    name: str = Field(..., min_length=2, max_length=120)
    description: str = ""
    kind: Literal["request", "incident", "change"] = "request"
    form_schema: list[dict[str, Any]] = Field(default_factory=list)
    default_priority: Literal["P1", "P2", "P3", "P4"] = "P3"
    requires_approval: bool = False
    active: bool = True


@router.put("/request-types/{code}")
def upsert_request_type(code: str, body: RequestTypeIn, p: Principal = Depends(require_admin)):
    if code != body.code:
        raise Invalid("Path code and body code differ")
    try:
        schema = validate_schema(body.form_schema)
    except FormError as exc:
        raise Invalid("Invalid form definition", details=exc.errors) from exc
    with tx(p) as cur:
        cur.execute("select id from service_categories where code = %s", (body.category_code,))
        cat = cur.fetchone()
        if not cat:
            raise NotFound("Unknown category")
        cur.execute(
            """
            insert into request_types (category_id, code, name, description, kind, form_schema,
                                       default_priority, requires_approval, active)
            values (%s, %s, %s, %s, %s, %s::jsonb, %s, %s, %s)
            on conflict (code) do update set category_id = excluded.category_id, name = excluded.name,
              description = excluded.description, kind = excluded.kind, form_schema = excluded.form_schema,
              default_priority = excluded.default_priority, requires_approval = excluded.requires_approval,
              active = excluded.active
            returning id
            """,
            (cat["id"], body.code, body.name, body.description, body.kind, json.dumps(schema),
             body.default_priority, body.requires_approval, body.active),
        )
        return {"id": str(cur.fetchone()["id"]), "code": body.code}
