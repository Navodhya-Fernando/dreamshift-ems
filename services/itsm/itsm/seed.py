"""Seed data.

``seed_catalogue`` installs the initial service catalogue and is safe in any environment (it only
inserts missing rows and never overwrites an edited one).

``seed_demo`` creates clearly labelled DEMO people, engineers, a department and routing rules for
local development. It refuses to run in production. Real engineers, owners and routing rules are
entered through the admin API, never in code.

Run: ``python -m itsm.seed`` (catalogue) or ``python -m itsm.seed --demo``.
"""
from __future__ import annotations

import json
import sys

from .config import get_settings
from .db import close_pool, tx

T = lambda key, label, type_="text", required=False, **kw: {  # noqa: E731
    "key": key, "label": label, "type": type_, "required": required, **kw}

COMMON_DEADLINE_NOTE = "Requested deadlines are a preference; engineering confirms a committed date."

CATEGORIES = [
    ("technical_support", "Technical Support and Bugs", "Something is broken or not working as expected."),
    ("automation", "Automation Engineering", "Automate a manual process or change an existing workflow."),
    ("email_campaigns", "Email and Newsletter Campaigns", "Set up, schedule or change an email campaign."),
    ("data_bi", "Data and Business Intelligence", "Reports, dashboards and data questions."),
    ("research", "Research and Intelligence", "Research to support a business decision."),
    ("software_development", "Software Development", "New features or changes to internal software."),
    ("infrastructure", "Infrastructure and DevOps", "Hosting, deployments, domains and environments."),
    ("security_access", "Security and Access Management", "Access requests, permissions and security concerns."),
    ("knowledge_training", "Knowledge and Training", "Documentation, how-to guides and training."),
    ("solutions_consulting", "Solutions Consulting", "Talk through a problem with an engineer."),
]

REQUEST_TYPES = [
    ("technical_support", "bug_report", "Report a bug", "incident", "P3", False, [
        T("affected_system", "Affected system", "system", True),
        T("expected_behaviour", "What did you expect to happen?", "textarea", True),
        T("actual_behaviour", "What happened instead?", "textarea", True),
        T("reproduction_steps", "Steps to reproduce", "textarea"),
        T("screenshots", "Screenshots or files", "attachment"),
    ]),
    ("technical_support", "system_outage", "Report an outage", "incident", "P1", False, [
        T("affected_system", "Affected system", "system", True),
        T("started_at", "When did it start?", "datetime"),
        T("people_affected", "Who is affected?", "select", options=["Just me", "My team", "Everyone", "Clients"]),
    ]),
    ("automation", "automation_request", "Request an automation", "request", "P3", False, [
        T("current_process", "Current manual process", "textarea", True),
        T("desired_outcome", "Desired outcome", "textarea", True),
        T("trigger", "What should start it?", "text"),
        T("frequency", "How often does this happen?", "select", options=["Daily", "Weekly", "Monthly", "Ad hoc"]),
        T("systems_involved", "Systems involved", "text"),
        T("manual_minutes_per_run", "Manual effort per run (minutes)", "number", min=0, max=10000),
        T("expected_benefit", "Expected business benefit", "textarea"),
    ]),
    ("email_campaigns", "email_campaign", "Email campaign request", "request", "P3", True, [
        T("objective", "Campaign objective", "textarea", True),
        T("audience", "Target audience", "text", True),
        T("content_link", "Approved content (link)", "url"),
        T("send_at", "Scheduled date and time", "datetime", True),
        T("time_zone", "Time zone", "text", True),
        T("recurrence", "Recurrence", "select", options=["One-off", "Weekly", "Monthly"]),
        T("approval_needed_from", "Who must approve before sending?", "text"),
        T("testing", "Testing requirements", "textarea"),
    ]),
    ("data_bi", "data_report", "Data report request", "request", "P3", False, [
        T("business_question", "Business question", "textarea", True),
        T("metrics", "Required metrics", "textarea", True),
        T("date_range", "Date range", "text"),
        T("filters", "Filters", "text"),
        T("output_format", "Output format", "select", options=["Dashboard", "Spreadsheet", "Slides", "One-off answer"]),
        T("recurrence", "Recurrence", "select", options=["One-off", "Weekly", "Monthly"]),
    ]),
    ("research", "research_request", "Research request", "request", "P3", False, [
        T("objective", "Research objective", "textarea", True),
        T("decision", "Business decision being supported", "textarea", True),
        T("scope", "Scope", "textarea"),
        T("geography", "Geography", "text"),
        T("deliverable", "Expected deliverable", "select", options=["Summary", "Report", "Dataset", "Presentation"]),
        T("depth", "Research depth", "select", options=["Quick scan", "Standard", "Deep dive"]),
    ]),
    ("software_development", "feature_request", "Feature or change request", "change", "P3", False, [
        T("affected_system", "Which system?", "system", True),
        T("problem", "What problem should this solve?", "textarea", True),
        T("proposed_change", "What would you like changed?", "textarea"),
    ]),
    ("infrastructure", "infrastructure_request", "Infrastructure request", "request", "P3", False, [
        T("affected_system", "Which system or service?", "system"),
        T("details", "What is needed?", "textarea", True),
    ]),
    ("security_access", "access_request", "Access request", "request", "P2", True, [
        T("system", "System", "system", True),
        T("access_level", "Access needed", "select", True, options=["View", "Edit", "Admin"]),
        T("reason", "Why is this access needed?", "textarea", True),
        T("until", "Access needed until (optional)", "date"),
    ]),
    ("security_access", "security_concern", "Report a security concern", "incident", "P1", False, [
        T("what_happened", "What happened?", "textarea", True),
        T("affected_system", "Affected system", "system"),
    ]),
    ("knowledge_training", "documentation_request", "Documentation or training request", "request", "P4", False, [
        T("topic", "Topic", "text", True),
        T("audience", "Who is it for?", "text"),
    ]),
    ("solutions_consulting", "consultation", "Ask for a consultation", "request", "P4", False, [
        T("topic", "What would you like to discuss?", "textarea", True),
    ]),
]


def seed_catalogue() -> None:
    with tx(None) as cur:
        for i, (code, name, desc) in enumerate(CATEGORIES):
            cur.execute("insert into service_categories (code, name, description, sort_order)"
                        " values (%s, %s, %s, %s) on conflict (code) do nothing", (code, name, desc, i))
        for i, (cat, code, name, kind, prio, approval, form) in enumerate(REQUEST_TYPES):
            cur.execute(
                "insert into request_types (category_id, code, name, kind, default_priority, requires_approval,"
                " form_schema, sort_order, description)"
                " select id, %s, %s, %s, %s, %s, %s::jsonb, %s, %s from service_categories where code = %s"
                " on conflict (code) do nothing",
                (code, name, kind, prio, approval, json.dumps(form), i, COMMON_DEADLINE_NOTE, cat))


DEMO_PEOPLE = [
    # (id, email, name, ems_role) — fictional development accounts, never production data.
    ("demo-lead", "demo.lead@dreamshift.local", "DEMO Engineering Lead", "ADMIN"),
    ("demo-engineer", "demo.engineer@dreamshift.local", "DEMO Data and Web Engineer", "EMPLOYEE"),
    ("demo-employee", "demo.employee@dreamshift.local", "DEMO Employee", "EMPLOYEE"),
    ("demo-head", "demo.head@dreamshift.local", "DEMO Department Head", "EMPLOYEE"),
]


def seed_demo() -> None:
    if not get_settings().is_dev:
        raise SystemExit("Refusing to seed demo data outside development/test")
    seed_catalogue()
    with tx(None) as cur:
        for pid, email, name, role in DEMO_PEOPLE:
            cur.execute("insert into people (id, email, name, ems_role) values (%s, %s, %s, %s)"
                        " on conflict (id) do nothing", (pid, email, name, role))
        cur.execute("insert into departments (code, name, head_person_id) values ('demo-ops', 'DEMO Operations',"
                    " 'demo-head') on conflict (code) do nothing returning id")
        cur.execute("update people set department_id = (select id from departments where code = 'demo-ops')"
                    " where id in ('demo-employee', 'demo-head')")
        for pid, title, skills, cap in (
            ("demo-lead", "Technology and Solutions Engineering Lead", ["automation", "infrastructure", "security"], 1200),
            ("demo-engineer", "Data and Web Systems Engineer", ["data", "web", "email"], 1200),
        ):
            cur.execute("insert into engineer_profiles (person_id, title, expertise, weekly_capacity_minutes)"
                        " values (%s, %s, %s, %s) on conflict do nothing", (pid, title, skills, cap))
            cur.execute("insert into role_assignments (person_id, role) values (%s, 'engineer') on conflict do nothing",
                        (pid,))
        cur.execute("insert into role_assignments (person_id, role) values ('demo-lead', 'technology_admin')"
                    " on conflict do nothing")
        cur.execute("select count(*) as n from routing_rules")
        if cur.fetchone()["n"] == 0:
            cur.execute(
                "insert into routing_rules (category_id, primary_person_id, backup_person_id, precedence)"
                " select id, %s, %s, 100 from service_categories where code = any(%s)",
                ("demo-engineer", "demo-lead", ["data_bi", "email_campaigns", "software_development", "research"]))
            cur.execute(
                "insert into routing_rules (category_id, primary_person_id, backup_person_id, precedence)"
                " select id, %s, %s, 100 from service_categories where code <> all(%s)",
                ("demo-lead", "demo-engineer", ["data_bi", "email_campaigns", "software_development", "research"]))


if __name__ == "__main__":
    try:
        seed_demo() if "--demo" in sys.argv else seed_catalogue()
    finally:
        close_pool()
