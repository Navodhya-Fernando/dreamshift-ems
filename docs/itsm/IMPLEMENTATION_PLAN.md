# DreamShift ITSM: implementation plan and progress

Branch: `feature/itsm-dev`. Every phase lands as small commits that keep EMS CI green.
Nothing is deployed or connected to live services without explicit approval.

Legend: [x] done · [~] in progress · [ ] not started · (B) blocked on credentials or a decision

## Phase 0: discovery and architecture audit
- [x] Locate EMS repository and read structure, models, auth, RBAC, realtime, jobs, CI
- [x] Locate Projects & Payments portal (Supabase) for reuse of the Postgres/RLS pattern
- [ ] (B) Locate Intelligence Portal and its API (needed for the HQ lead scenario)
- [x] Architecture decision records and integration boundary (`ARCHITECTURE.md`)
- [x] This plan

## Phase 1: standalone ITSM core (`services/itsm`)
- [ ] Service skeleton: settings, feature flags, health, structured errors, `.env.example`
- [ ] Postgres migrations (additive, versioned) and migration runner
- [ ] Authentication adapter: verify EMS-issued JWT; dev token helper for local use only
- [ ] ITSM roles and department mapping
- [ ] Service catalogue with 10 categories and JSON-schema dynamic forms
- [ ] Ticket engine: reference numbers, lifecycle state machine enforced server-side,
      optimistic concurrency, requested vs committed deadlines, links (parent, related, duplicate)
- [ ] Comments with public/internal visibility, audit history, outbox events in the same transaction
- [ ] Assignment and reassignment with audit; engineers cannot be committed by employees
- [ ] Engineering dashboard API (triage queue, overdue, upcoming, workload, awaiting requester)
- [ ] RLS policies as a second enforcement layer
- [ ] Tests: auth, roles, lifecycle, concurrency, duplicate prevention, internal-note isolation

## Phase 2: EMS integration (all behind `ENABLE_ITSM`)
- [ ] EMS BFF proxy `/api/itsm/[...path]` with per-call employment status check
- [ ] My Requests, request form (dynamic), ticket page with conversation
- [ ] Engineering console routes under `/itsm`
- [ ] Signed event webhook into EMS notifications
- [ ] Ticket cards in chat and Convert message to ticket
- [ ] Regression: existing EMS smoke test passes with flags off and on

## Phase 3: knowledge and system registry
- [ ] Article lifecycle with immutable versions and approval
- [ ] Ingestion pipeline (Markdown first; Drive/GitHub adapters mocked), PII/secret detection
- [ ] CMDB items, dependency graph API and admin UI

## Phase 4: AI assistant
- [ ] Provider abstraction (mock default), budgets, timeouts, usage records
- [ ] Hybrid retrieval with RRF and permission filtering, citations
- [ ] LangGraph intent routing and tools, confirmation for writes
- [ ] HQ lead-ownership end-to-end scenario test

## Phase 5: scheduling and operations
- [ ] Availability, leave, consultation slots, transaction-safe booking
- [ ] Google Calendar FreeBusy adapter (mock until credentials)
- [ ] Recurring operational tasks; integration event intake with grouping and dedupe
- [ ] Outbox worker retries, failed-event replay

## Phase 6: hardening
- [ ] Security, accessibility, responsive and performance passes
- [ ] DEPLOYMENT_GUIDE, ROLLBACK_PLAN, TEST_REPORT, KNOWN_LIMITATIONS

## Credentials and decisions needed before production integration
See `ENVIRONMENT_SETUP.md` once written. Production values are never committed.
