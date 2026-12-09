"""Authentication adapter (ADR-002).

EMS stays the identity provider. Its server-side proxy signs a short-lived JWT for the signed-in
user after re-checking that the user is still employed; this module verifies it, mirrors the
person into ``itsm.people`` and resolves ITSM roles.
"""
from __future__ import annotations

import time
import uuid
from dataclasses import dataclass, field

import jwt
from fastapi import Depends, Header

from .config import Settings, get_settings
from .db import tx
from .errors import Forbidden, Unauthorized

STAFF_ROLES = frozenset({"engineer", "technology_admin", "system_admin"})
ADMIN_ROLES = frozenset({"technology_admin", "system_admin"})


@dataclass(frozen=True)
class Principal:
    user_id: str
    email: str
    name: str
    ems_role: str
    roles: frozenset[str] = field(default_factory=frozenset)
    department_id: str | None = None
    head_of_departments: tuple[str, ...] = ()

    @property
    def is_staff(self) -> bool:
        return bool(self.roles & STAFF_ROLES)

    @property
    def is_admin(self) -> bool:
        return bool(self.roles & ADMIN_ROLES)

    def has(self, *roles: str) -> bool:
        return bool(self.roles & set(roles))


def mint_token(
    settings: Settings,
    *,
    sub: str,
    email: str,
    name: str,
    ems_role: str = "EMPLOYEE",
    employment_status: str = "ACTIVE",
    ttl_seconds: int = 300,
) -> str:
    """Sign a token the way EMS does. Used by tests and the development token endpoint only."""
    now = int(time.time())
    claims = {
        "iss": settings.itsm_jwt_issuer,
        "aud": settings.itsm_jwt_audience,
        "sub": sub,
        "email": email,
        "name": name,
        "ems_role": ems_role,
        "employment_status": employment_status,
        "iat": now,
        "exp": now + ttl_seconds,
        "jti": str(uuid.uuid4()),
    }
    return jwt.encode(claims, settings.itsm_jwt_secret, algorithm="HS256")


def verify_token(settings: Settings, token: str) -> dict:
    if not settings.itsm_jwt_secret:
        raise Unauthorized("ITSM_JWT_SECRET is not configured")
    try:
        claims = jwt.decode(
            token,
            settings.itsm_jwt_secret,
            algorithms=["HS256"],
            audience=settings.itsm_jwt_audience,
            issuer=settings.itsm_jwt_issuer,
            options={"require": ["exp", "iat", "sub", "aud", "iss"]},
            leeway=5,
        )
    except jwt.PyJWTError as exc:
        raise Unauthorized(f"Invalid token: {exc}") from exc
    if claims["exp"] - claims["iat"] > settings.itsm_jwt_max_ttl_seconds:
        raise Unauthorized("Token lifetime too long")
    if not str(claims.get("email") or "").strip():
        raise Unauthorized("Token has no email")
    return claims


def _load_principal(claims: dict) -> Principal:
    user_id = str(claims["sub"])
    email = str(claims["email"]).strip().lower()
    name = str(claims.get("name") or email)
    ems_role = str(claims.get("ems_role") or "EMPLOYEE").upper()
    claimed_active = str(claims.get("employment_status") or "ACTIVE").upper() == "ACTIVE"
    bootstrap = Principal(user_id=user_id, email=email, name=name, ems_role=ems_role)

    with tx(bootstrap) as cur:
        cur.execute(
            """
            insert into people (id, email, name, ems_role, active)
            values (%s, %s, %s, %s, %s)
            on conflict (id) do update
              set email = excluded.email, name = excluded.name, ems_role = excluded.ems_role,
                  active = people.active and excluded.active, last_seen_at = now()
            returning active, department_id
            """,
            (user_id, email, name, ems_role, claimed_active),
        )
        person = cur.fetchone()
        if not claimed_active or not person["active"]:
            raise Forbidden("This account no longer has access")
        cur.execute("select role from role_assignments where person_id = %s", (user_id,))
        roles = {r["role"] for r in cur.fetchall()}
        cur.execute("select id::text from departments where head_person_id = %s", (user_id,))
        heads = tuple(r["id"] for r in cur.fetchall())

    if ems_role == "OWNER":
        roles.add("system_admin")  # bootstrap: the company owner can always administer ITSM
    if heads:
        roles.add("department_head")
    return Principal(
        user_id=user_id,
        email=email,
        name=name,
        ems_role=ems_role,
        roles=frozenset(roles),
        department_id=str(person["department_id"]) if person["department_id"] else None,
        head_of_departments=heads,
    )


def current_principal(
    authorization: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> Principal:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise Unauthorized("Missing bearer token")
    return _load_principal(verify_token(settings, authorization.split(" ", 1)[1].strip()))


def require_staff(p: Principal = Depends(current_principal)) -> Principal:
    if not p.is_staff:
        raise Forbidden("Engineering access required")
    return p


def require_admin(p: Principal = Depends(current_principal)) -> Principal:
    if not p.is_admin:
        raise Forbidden("Technology administrator access required")
    return p
