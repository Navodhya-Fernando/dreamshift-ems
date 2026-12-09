# DreamShift ITSM integration (EMS side)

The ITSM and AI service desk backend, its architecture audit, decision records and plan live in the
private repository **`Dreamshift-Inc/dreamshift-itsm`** (`docs/ARCHITECTURE.md`,
`docs/IMPLEMENTATION_PLAN.md`).

This branch only adds the EMS side, and all of it is inert unless `ENABLE_ITSM=true`:

| Piece | Path |
|---|---|
| Proxy from EMS to ITSM (re-checks employment status on every call, signs a 5-minute token) | `src/app/api/itsm/[...path]/route.ts`, `src/lib/itsm/server.ts`, `src/lib/itsm/token.ts` |
| Signed ITSM event webhook into the EMS inbox | `src/app/api/integrations/itsm/events/route.ts`, `src/lib/itsm/webhook.ts`, `src/lib/itsm/events.ts` |

## Environment variables (EMS, all new, none existing are changed)

| Variable | Purpose |
|---|---|
| `ENABLE_ITSM` | `true` turns the ITSM screens, proxy and webhook on. Default off. |
| `ITSM_API_BASE_URL` | Base URL of the ITSM service, e.g. `http://localhost:8090`. |
| `ITSM_JWT_SECRET` | Shared HS256 secret (32+ chars) used to sign user tokens for ITSM. Same value as the service's `ITSM_JWT_SECRET`. |
| `ITSM_EVENTS_WEBHOOK_SECRET` | HMAC secret the ITSM outbox worker uses to sign events sent to EMS. |
| `ITSM_DISPLAY_TIME_ZONE` | Optional. Time zone for meeting times written into inbox notifications. Default `Asia/Colombo`. |

## Screens (only when `ENABLE_ITSM=true`)

| Route | Who | What |
|---|---|---|
| `/requests` | everyone | My Requests: open/closed, needs-your-reply banner |
| `/requests/new` | everyone | Catalogue picker and dynamic form (one idempotency key per form); suggests matching help articles while typing |
| `/requests/[ref]` | requester, department head, engineers | Ticket, conversation, cancel / answer / confirm / reopen |
| `/itsm` | ITSM staff | Engineering overview: triage queue, incidents, overdue, upcoming, workload |
| `/itsm/tickets`, `/itsm/tickets/[ref]` | ITSM staff | Filterable queue; assign, prioritise, commit dates, estimate, internal notes, transitions |
| `/help`, `/help/[slug]` | everyone | Plain-language search and published help articles (only those the person may read) |
| `/itsm/knowledge`, `/itsm/knowledge/[slug]` | ITSM staff | Write articles; send for review, approve (by someone else), make live, take offline; secret warnings |
| `/itsm/systems`, `/itsm/systems/[code]` | ITSM staff | Systems registry, owners, connections, "if this goes down" impact, confirm unverified entries |
| `/help/book` | everyone | Talk to an engineer: pick a person, pick a free time, say what it is about; your upcoming meetings with Cancel |
| `/itsm/schedule` | ITSM staff | Meetings with me, my working hours, time off, recurring work that opens tickets on schedule |
| `/itsm/access` | service desk admins | Role groups (what each can do, who is in it), one-person allow/block exceptions with end dates, change history. People are picked from the EMS directory via `POST /api/itsm/access/members`; nobody is pre-created |

Sidebar shows **Requests** for everyone and **Engineering** for ITSM staff, only when the flag is on.
Access is enforced by the ITSM API and database, not by hiding links.

## Verification status

- Unit tests (`tests/itsm-integration.test.mjs`), `tsc`, lint of changed files and `next build` pass.
- EMS-signed tokens were checked against a running ITSM service (create + list as an employee).
- Browser check (Playwright, 9 Dec 2026): real EMS and ITSM on local MongoDB/Postgres with test accounts, desktop
  and phone, Asia/Colombo. Booking, engineer schedule, assistant, requests, engineering and access screens.
  Adding these checks to CI (which already starts MongoDB) is still to do.
