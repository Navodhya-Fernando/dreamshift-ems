"""Test fixtures. Tests run only against a local, disposable database."""
from __future__ import annotations

import os
import re

os.environ.update({
    "APP_ENV": "test",
    "DATABASE_URL": os.environ.get("ITSM_TEST_DATABASE_URL", "postgresql://postgres@127.0.0.1:5433/itsm_test"),
    "ITSM_JWT_SECRET": "test-only-secret-not-for-production-use-0123456789",
    "ENABLE_ITSM": "true",
    "ALLOW_DEV_TOKENS": "true",
})
if not re.match(r"^postgresql://[^@]*@(127\.0\.0\.1|localhost)(:\d+)?/itsm_test$", os.environ["DATABASE_URL"]):
    raise RuntimeError("Refusing to run tests outside a local itsm_test database")

import psycopg  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from itsm.auth import mint_token  # noqa: E402
from itsm.config import get_settings  # noqa: E402
from itsm.migrate import migrate  # noqa: E402
from itsm.seed import seed_demo  # noqa: E402

URL = os.environ["DATABASE_URL"]


@pytest.fixture(scope="session", autouse=True)
def database():
    with psycopg.connect(URL, autocommit=True) as conn:
        conn.execute("drop schema if exists itsm cascade")
    migrate(URL, verbose=False)
    seed_demo()
    yield


@pytest.fixture(autouse=True)
def clean_tickets():
    yield
    with psycopg.connect(URL, autocommit=True) as conn:
        conn.execute("truncate itsm.idempotency_keys, itsm.ticket_links, itsm.ticket_comments, itsm.ticket_audit,"
                     " itsm.outbox_events, itsm.tickets cascade")
        conn.execute("update itsm.people set active = true")


@pytest.fixture(scope="session")
def client():
    from itsm.main import app
    with TestClient(app) as c:
        yield c


def token(person_id: str, *, ems_role: str = "EMPLOYEE", status: str = "ACTIVE", email: str | None = None,
          name: str | None = None, **kw) -> dict:
    t = mint_token(get_settings(), sub=person_id, email=email or f"{person_id}@dreamshift.local",
                   name=name or person_id, ems_role=ems_role, employment_status=status, **kw)
    return {"Authorization": f"Bearer {t}"}


EMPLOYEE = "demo-employee"
OTHER = "other-employee"
HEAD = "demo-head"
ENGINEER = "demo-engineer"
LEAD = "demo-lead"


@pytest.fixture
def as_():
    return lambda pid, **kw: token(pid, email={
        EMPLOYEE: "demo.employee@dreamshift.local", HEAD: "demo.head@dreamshift.local",
        ENGINEER: "demo.engineer@dreamshift.local", LEAD: "demo.lead@dreamshift.local"}.get(pid), **kw)
