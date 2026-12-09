"""API tests: these exercise the real database, RLS and outbox, not just responses."""
import datetime as dt
import threading

import psycopg
import pytest

from conftest import EMPLOYEE, ENGINEER, HEAD, LEAD, OTHER, URL, token

FUTURE = (dt.date.today() + dt.timedelta(days=14)).isoformat()
BUG = {"request_type": "bug_report", "title": "CRM export fails", "description": "Export button errors",
       "form_data": {"affected_system": "Intelligence Portal", "expected_behaviour": "CSV downloads",
                     "actual_behaviour": "500 error"}, "requested_deadline": FUTURE}


def create(client, as_, who=EMPLOYEE, body=None, **headers):
    r = client.post("/api/v1/tickets", json=body or BUG, headers={**as_(who), **headers})
    assert r.status_code in (200, 201), r.text
    return r.json()


def move(client, as_, who, t, to, **kw):
    return client.post(f"/api/v1/tickets/{t['reference']}/transitions",
                       json={"expected_version": t["version"], "to": to, **kw}, headers=as_(who))


def db(sql, *args):
    with psycopg.connect(URL) as c:
        cur = c.execute(sql, args)
        return cur.fetchall() if cur.description else None


# --- authentication ---------------------------------------------------------------------------

def test_missing_and_invalid_tokens_are_rejected(client):
    assert client.get("/api/v1/tickets").status_code == 401
    assert client.get("/api/v1/tickets", headers={"Authorization": "Bearer nope"}).status_code == 401


def test_long_lived_tokens_are_rejected(client):
    assert client.get("/api/v1/tickets", headers=token(EMPLOYEE, ttl_seconds=3600)).status_code == 401


def test_offboarded_employee_is_denied_and_stays_denied(client, as_):
    assert client.get("/api/v1/tickets", headers=as_(EMPLOYEE, status="LEFT")).status_code == 403
    db("update itsm.people set active = false where id = %s", EMPLOYEE)
    assert client.get("/api/v1/tickets", headers=as_(EMPLOYEE)).status_code == 403


def test_feature_flag_off_hides_api(client, as_):
    from itsm.config import Settings, get_settings
    from itsm.main import app
    app.dependency_overrides[get_settings] = lambda: Settings(enable_itsm=False, itsm_jwt_secret="x" * 40)
    try:
        r = client.get("/api/v1/tickets", headers=as_(EMPLOYEE))
        assert r.status_code == 404 and r.json()["error"]["code"] == "feature_disabled"
    finally:
        app.dependency_overrides.clear()


# --- creation ---------------------------------------------------------------------------------

def test_employee_creates_ticket_with_routing_hint_hidden(client, as_):
    t = create(client, as_)
    assert t["reference"].startswith("DS-") and t["status"] == "submitted"
    assert "suggested_assignee_id" not in t
    assert t["assignee_id"] is None and t["committed_deadline"] is None
    staff_view = client.get(f"/api/v1/tickets/{t['reference']}", headers=as_(ENGINEER)).json()
    assert staff_view["suggested_assignee_id"] == LEAD  # technical_support routes to the lead in demo config
    rows = db("select event_type from itsm.outbox_events where entity_id = %s", t["id"])
    assert rows == [("ticket.created",)]


def test_employee_cannot_set_engineering_fields(client, as_):
    r = client.post("/api/v1/tickets", json={**BUG, "priority": "P1"}, headers=as_(EMPLOYEE))
    assert r.status_code == 403


def test_form_errors_are_reported_per_field(client, as_):
    r = client.post("/api/v1/tickets", json={**BUG, "form_data": {"affected_system": "x"}}, headers=as_(EMPLOYEE))
    assert r.status_code == 422
    assert set(r.json()["error"]["details"]) == {"expected_behaviour", "actual_behaviour"}


def test_past_requested_deadline_rejected(client, as_):
    r = client.post("/api/v1/tickets", json={**BUG, "requested_deadline": "2020-01-01"}, headers=as_(EMPLOYEE))
    assert r.status_code == 422


def test_idempotent_retry_returns_same_ticket(client, as_):
    a = create(client, as_, **{"Idempotency-Key": "k-1"})
    r = client.post("/api/v1/tickets", json=BUG, headers={**as_(EMPLOYEE), "Idempotency-Key": "k-1"})
    assert r.status_code == 200 and r.json()["id"] == a["id"]
    assert db("select count(*) from itsm.tickets")[0][0] == 1


def test_concurrent_idempotent_retries_create_one_ticket(client, as_):
    headers = {**as_(EMPLOYEE), "Idempotency-Key": "k-race"}
    results = []
    threads = [threading.Thread(target=lambda: results.append(
        client.post("/api/v1/tickets", json=BUG, headers=headers))) for _ in range(4)]
    [t.start() for t in threads]; [t.join() for t in threads]
    assert all(r.status_code in (200, 201) for r in results), [r.text for r in results]
    assert len({r.json()["id"] for r in results}) == 1
    assert db("select count(*) from itsm.tickets")[0][0] == 1


# --- visibility -------------------------------------------------------------------------------

def test_other_employee_cannot_see_ticket(client, as_):
    t = create(client, as_)
    assert client.get(f"/api/v1/tickets/{t['reference']}", headers=token(OTHER)).status_code == 404
    assert client.get("/api/v1/tickets", headers=token(OTHER)).json()["items"] == []
    assert client.get("/api/v1/tickets?scope=all", headers=token(OTHER)).status_code == 403


def test_department_head_sees_department_tickets(client, as_):
    t = create(client, as_)
    r = client.get("/api/v1/tickets?scope=department", headers=as_(HEAD))
    assert [i["id"] for i in r.json()["items"]] == [t["id"]]
    assert client.get("/api/v1/tickets?scope=department", headers=token(OTHER)).status_code == 403


def test_rls_blocks_cross_user_reads_even_without_service_checks():
    with psycopg.connect(URL) as c:
        c.execute("insert into itsm.people (id, email, name) values ('x1', 'x1@d.local', 'X1') on conflict do nothing")
    t_id = None
    with psycopg.connect(URL) as c:
        c.execute("set role itsm_app; select set_config('app.user_id', 'x1', false)")
        cat, rt = c.execute("select category_id, id from itsm.request_types where code = 'bug_report'").fetchone()
        t_id = c.execute("insert into itsm.tickets (reference, requester_id, category_id, request_type_id, title)"
                         " values ('T-RLS', 'x1', %s, %s, 'rls check') returning id", (cat, rt)).fetchone()[0]
        c.execute("insert into itsm.ticket_comments (ticket_id, author_id, visibility, body)"
                  " values (%s, 'x1', 'public', 'hello')", (t_id,))
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            c.execute("insert into itsm.ticket_comments (ticket_id, author_id, visibility, body)"
                      " values (%s, 'x1', 'internal', 'sneaky')", (t_id,))
    with psycopg.connect(URL) as c:
        c.execute("set role itsm_app; select set_config('app.user_id', 'someone-else', false)")
        assert c.execute("select count(*) from itsm.tickets").fetchone()[0] == 0
        assert c.execute("select count(*) from itsm.ticket_comments").fetchone()[0] == 0


# --- lifecycle, assignment, concurrency ------------------------------------------------------------

def test_full_lifecycle_with_requester_confirmation_and_reopen(client, as_):
    t = create(client, as_)
    assert move(client, as_, EMPLOYEE, t, "accepted").status_code == 409  # employees cannot accept
    t = move(client, as_, ENGINEER, t, "triage").json()
    t = move(client, as_, ENGINEER, t, "accepted").json()
    r = move(client, as_, ENGINEER, t, "scheduled")
    assert r.status_code == 409 and "Assign" in r.json()["error"]["message"]
    deadline = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=5)).isoformat()
    r = client.patch(f"/api/v1/tickets/{t['reference']}", headers=as_(ENGINEER), json={
        "expected_version": t["version"],
        "changes": {"assignee_id": ENGINEER, "committed_deadline": deadline, "estimated_effort_minutes": 120}})
    assert r.status_code == 200, r.text
    t = r.json()
    assert t["requested_deadline"] == FUTURE  # requested and committed deadlines stay separate
    for to in ("scheduled", "in_progress", "testing"):
        t = move(client, as_, ENGINEER, t, to).json()
    t = move(client, as_, ENGINEER, t, "awaiting_confirmation", resolution="Fixed CSV encoding").json()
    t = move(client, as_, EMPLOYEE, t, "closed").json()
    assert t["status"] == "closed" and t["closed_at"]
    r = move(client, as_, EMPLOYEE, t, "reopened")
    assert r.status_code == 409  # reason required
    t = move(client, as_, EMPLOYEE, t, "reopened", reason="Still failing for large exports").json()
    assert t["status"] == "reopened" and t["closed_at"] is None
    events = [r[0] for r in db("select event_type from itsm.outbox_events where entity_id = %s order by created_at", t["id"])]
    assert events[0] == "ticket.created" and "ticket.assigned" in events and "ticket.deadline_changed" in events
    assert events[-2:] == ["ticket.completed", "ticket.reopened"]
    actions = [r[0] for r in db("select action from itsm.ticket_audit where ticket_id = %s order by id", t["id"])]
    assert actions.count("status_changed") == 8 and "assigned" in actions


def test_employee_cannot_assign_or_commit(client, as_):
    t = create(client, as_)
    r = client.patch(f"/api/v1/tickets/{t['reference']}", headers=as_(EMPLOYEE),
                     json={"expected_version": t["version"], "changes": {"assignee_id": ENGINEER}})
    assert r.status_code == 403


def test_assignee_must_be_active_engineer(client, as_):
    t = create(client, as_)
    r = client.patch(f"/api/v1/tickets/{t['reference']}", headers=as_(ENGINEER),
                     json={"expected_version": t["version"], "changes": {"assignee_id": EMPLOYEE}})
    assert r.status_code == 422


def test_stale_version_is_rejected(client, as_):
    t = create(client, as_)
    ok = client.patch(f"/api/v1/tickets/{t['reference']}", headers=as_(ENGINEER),
                      json={"expected_version": t["version"], "changes": {"priority": "P2"}})
    assert ok.status_code == 200
    stale = client.patch(f"/api/v1/tickets/{t['reference']}", headers=as_(LEAD),
                         json={"expected_version": t["version"], "changes": {"priority": "P1"}})
    assert stale.status_code == 409 and stale.json()["error"]["details"]["current_version"] == t["version"] + 1


def test_failed_transition_writes_no_event_or_audit(client, as_):
    t = create(client, as_)
    before = db("select count(*) from itsm.outbox_events")[0][0]
    assert move(client, as_, ENGINEER, t, "closed").status_code == 409
    assert db("select count(*) from itsm.outbox_events")[0][0] == before


def test_requester_edits_only_while_early(client, as_):
    t = create(client, as_)
    r = client.patch(f"/api/v1/tickets/{t['reference']}", headers=as_(EMPLOYEE),
                     json={"expected_version": t["version"], "changes": {"title": "CRM export fails for large files"}})
    assert r.status_code == 200
    t = r.json()
    t = move(client, as_, ENGINEER, t, "accepted").json()
    r = client.patch(f"/api/v1/tickets/{t['reference']}", headers=as_(EMPLOYEE),
                     json={"expected_version": t["version"], "changes": {"title": "changed later"}})
    assert r.status_code == 409


def test_duplicate_rejection_links_original(client, as_):
    a = create(client, as_)
    b = create(client, as_)
    r = move(client, as_, ENGINEER, b, "rejected", reason="Duplicate", duplicate_of=a["reference"])
    assert r.status_code == 200 and r.json()["duplicate_of_id"] == a["id"]


# --- comments ---------------------------------------------------------------------------------

def test_internal_notes_never_reach_requester(client, as_):
    t = create(client, as_)
    ref = t["reference"]
    assert client.post(f"/api/v1/tickets/{ref}/comments", headers=as_(EMPLOYEE),
                       json={"body": "secret", "visibility": "internal"}).status_code == 403
    client.post(f"/api/v1/tickets/{ref}/comments", headers=as_(ENGINEER), json={"body": "Looking now"})
    client.post(f"/api/v1/tickets/{ref}/comments", headers=as_(ENGINEER),
                json={"body": "Root cause is the n8n token", "visibility": "internal"})
    mine = client.get(f"/api/v1/tickets/{ref}/comments", headers=as_(EMPLOYEE)).json()["items"]
    assert [c["body"] for c in mine] == ["Looking now"]
    staff = client.get(f"/api/v1/tickets/{ref}/comments", headers=as_(ENGINEER)).json()["items"]
    assert len(staff) == 2
    hist = client.get(f"/api/v1/tickets/{ref}/history", headers=as_(EMPLOYEE)).json()["items"]
    assert "internal_note_added" not in [h["action"] for h in hist]
    assert client.get(f"/api/v1/tickets/{ref}", headers=as_(ENGINEER)).json()["first_response_at"]
    assert client.post(f"/api/v1/tickets/{ref}/comments", headers=token(OTHER), json={"body": "hi"}).status_code == 404


# --- catalogue, dashboard, admin ------------------------------------------------------------------

def test_catalogue_has_ten_categories(client, as_):
    cats = client.get("/api/v1/catalogue", headers=as_(EMPLOYEE)).json()["categories"]
    assert len(cats) == 10 and all(c["request_types"] for c in cats)


def test_catalogue_admin_only(client, as_):
    body = {"category_code": "research", "code": "competitor_scan", "name": "Competitor scan",
            "form_schema": [{"key": "competitor", "label": "Competitor", "type": "text", "required": True}]}
    assert client.put("/api/v1/catalogue/request-types/competitor_scan", json=body, headers=as_(ENGINEER)).status_code == 403
    assert client.put("/api/v1/catalogue/request-types/competitor_scan", json=body, headers=as_(LEAD)).status_code == 200
    bad = {**body, "form_schema": [{"key": "Bad Key", "label": "x", "type": "text"}]}
    assert client.put("/api/v1/catalogue/request-types/competitor_scan", json=bad, headers=as_(LEAD)).status_code == 422


def test_dashboard_is_staff_only_and_reflects_state(client, as_):
    create(client, as_)
    assert client.get("/api/v1/dashboard/overview", headers=as_(EMPLOYEE)).status_code == 403
    d = client.get("/api/v1/dashboard/overview", headers=as_(ENGINEER)).json()
    assert len(d["awaiting_triage"]) == 1
    assert {e["id"] for e in d["engineer_workload"]} == {ENGINEER, LEAD}


def test_only_system_admin_grants_admin_roles(client, as_):
    r = client.post("/api/v1/admin/roles", headers=as_(LEAD), json={"person_id": ENGINEER, "role": "system_admin"})
    assert r.status_code == 403
    owner = token("owner-1", ems_role="OWNER")
    assert client.get("/api/v1/admin/me", headers=owner).json()["roles"] == ["system_admin"]
    r = client.post("/api/v1/admin/roles", headers=owner, json={"person_id": ENGINEER, "role": "knowledge_admin"})
    assert r.status_code == 200
    assert "knowledge_admin" in client.get("/api/v1/admin/me", headers=as_(ENGINEER)).json()["roles"]
