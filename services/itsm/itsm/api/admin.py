"""ITSM administration: roles, engineers, departments and routing rules.

Every change is configuration data, so people and ownership are never hardcoded (ADR-010).
"""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from ..auth import Principal, current_principal, require_admin
from ..db import tx
from ..errors import Forbidden, NotFound

router = APIRouter(prefix="/admin", tags=["admin"])

Role = Literal["department_head", "engineer", "technology_admin", "knowledge_admin", "system_admin"]
_PRIVILEGED = {"technology_admin", "system_admin"}


@router.get("/me")
def me(p: Principal = Depends(current_principal)):
    return {"id": p.user_id, "email": p.email, "name": p.name, "ems_role": p.ems_role,
            "roles": sorted(p.roles), "is_staff": p.is_staff, "is_admin": p.is_admin,
            "department_id": p.department_id, "head_of_departments": list(p.head_of_departments)}


@router.get("/people")
def people(p: Principal = Depends(require_admin)):
    with tx(p) as cur:
        cur.execute("select p.id, p.name, p.email, p.ems_role, p.active, d.code as department,"
                    " coalesce(array_agg(r.role) filter (where r.role is not null), '{}') as roles"
                    " from people p left join role_assignments r on r.person_id = p.id"
                    " left join departments d on d.id = p.department_id"
                    " group by p.id, d.code order by p.name")
        return {"items": cur.fetchall()}


class RoleChange(BaseModel):
    person_id: str
    role: Role
    grant: bool = True


@router.post("/roles")
def change_role(body: RoleChange, p: Principal = Depends(require_admin)):
    if body.role in _PRIVILEGED and "system_admin" not in p.roles:
        raise Forbidden("Only a system administrator can change administrator roles")
    if body.person_id == p.user_id and not body.grant:
        raise Forbidden("You cannot remove your own role")
    with tx(p) as cur:
        cur.execute("select 1 from people where id = %s", (body.person_id,))
        if not cur.fetchone():
            raise NotFound("Person has not signed in to ITSM yet")
        if body.grant:
            cur.execute("insert into role_assignments (person_id, role, granted_by) values (%s, %s, %s)"
                        " on conflict do nothing", (body.person_id, body.role, p.user_id))
        else:
            cur.execute("delete from role_assignments where person_id = %s and role = %s",
                        (body.person_id, body.role))
    return {"ok": True}


class EngineerIn(BaseModel):
    person_id: str
    title: str = Field(..., max_length=120)
    expertise: list[str] = Field(default_factory=list, max_length=30)
    weekly_capacity_minutes: int = Field(..., ge=0, le=60 * 80)
    reserved_incident_pct: int = Field(10, ge=0, le=100)
    active: bool = True


@router.put("/engineers")
def upsert_engineer(body: EngineerIn, p: Principal = Depends(require_admin)):
    with tx(p) as cur:
        cur.execute(
            """insert into engineer_profiles (person_id, title, expertise, weekly_capacity_minutes,
                                              reserved_incident_pct, active)
               values (%s, %s, %s, %s, %s, %s)
               on conflict (person_id) do update set title = excluded.title, expertise = excluded.expertise,
                 weekly_capacity_minutes = excluded.weekly_capacity_minutes,
                 reserved_incident_pct = excluded.reserved_incident_pct, active = excluded.active""",
            (body.person_id, body.title, body.expertise, body.weekly_capacity_minutes,
             body.reserved_incident_pct, body.active))
        cur.execute("insert into role_assignments (person_id, role, granted_by) values (%s, 'engineer', %s)"
                    " on conflict do nothing", (body.person_id, p.user_id))
    return {"ok": True}


@router.get("/engineers")
def engineers(p: Principal = Depends(current_principal)):
    with tx(p) as cur:
        cur.execute("select e.person_id, p.name, e.title, e.expertise, e.active from engineer_profiles e"
                    " join people p on p.id = e.person_id where e.active and p.active order by p.name")
        return {"items": cur.fetchall()}


class RoutingRuleIn(BaseModel):
    category_code: str | None = None
    request_type_code: str | None = None
    system_ref: str | None = None
    primary_person_id: str
    backup_person_id: str | None = None
    precedence: int = 100


@router.post("/routing-rules", status_code=201)
def add_rule(body: RoutingRuleIn, p: Principal = Depends(require_admin)):
    with tx(p) as cur:
        cat = rt = None
        if body.category_code:
            cur.execute("select id from service_categories where code = %s", (body.category_code,))
            cat = (cur.fetchone() or {}).get("id") or _missing("category")
        if body.request_type_code:
            cur.execute("select id from request_types where code = %s", (body.request_type_code,))
            rt = (cur.fetchone() or {}).get("id") or _missing("request type")
        cur.execute("insert into routing_rules (category_id, request_type_id, system_ref, primary_person_id,"
                    " backup_person_id, precedence) values (%s, %s, %s, %s, %s, %s) returning id",
                    (cat, rt, body.system_ref, body.primary_person_id, body.backup_person_id, body.precedence))
        return {"id": str(cur.fetchone()["id"])}


@router.get("/routing-rules")
def rules(p: Principal = Depends(require_admin)):
    with tx(p) as cur:
        cur.execute("select r.id::text, c.code as category_code, t.code as request_type_code, r.system_ref,"
                    " r.primary_person_id, r.backup_person_id, r.precedence, r.active from routing_rules r"
                    " left join service_categories c on c.id = r.category_id"
                    " left join request_types t on t.id = r.request_type_id order by r.precedence")
        return {"items": cur.fetchall()}


class DepartmentIn(BaseModel):
    code: str = Field(..., pattern=r"^[a-z][a-z0-9_-]{1,39}$")
    name: str
    head_person_id: str | None = None


@router.put("/departments")
def upsert_department(body: DepartmentIn, p: Principal = Depends(require_admin)):
    with tx(p) as cur:
        cur.execute("insert into departments (code, name, head_person_id) values (%s, %s, %s)"
                    " on conflict (code) do update set name = excluded.name, head_person_id = excluded.head_person_id"
                    " returning id::text", (body.code, body.name, body.head_person_id))
        return {"id": cur.fetchone()["id"]}


class MembershipIn(BaseModel):
    person_id: str
    department_code: str | None


@router.put("/department-members")
def set_department(body: MembershipIn, p: Principal = Depends(require_admin)):
    with tx(p) as cur:
        dept = None
        if body.department_code:
            cur.execute("select id from departments where code = %s", (body.department_code,))
            dept = (cur.fetchone() or {}).get("id") or _missing("department")
        cur.execute("update people set department_id = %s where id = %s returning id", (dept, body.person_id))
        if not cur.fetchone():
            raise NotFound("Person has not signed in to ITSM yet")
    return {"ok": True}


def _missing(what: str):
    raise NotFound(f"Unknown {what}")
