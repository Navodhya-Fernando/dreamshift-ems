# DreamShift ITSM: Phase 0 architecture audit and decisions

Status: draft for review · Branch: `feature/itsm-dev` · Written 2026-12-09

This document records what exists today (read from the code, not assumed), where the new
ITSM and AI service desk plugs in, and why. Nothing in this branch has been deployed, and no
production database, environment variable or external service has been touched.

---

## 1. What exists today (audit)

### 1.1 Repositories found

| System | Repository | Stack | Notes |
|---|---|---|---|
| EMS | `Navodhya-Fernando/dreamshift-ems` (`master`) | Next.js 16 App Router, React 19, TypeScript, MongoDB + Mongoose, NextAuth 4 | Deployed on Vercel (`vercel.json` cron). |
| Projects & Payments | `Dreamshift-Inc/ems-salary-portal` (`main`) | Next.js 15, Supabase (Postgres, Auth, RLS, SECURITY DEFINER RPCs) | Separate identity (Supabase Auth). The only DreamShift system already on Postgres. |
| Intelligence Portal, Data Administration, Business Analytics | **not located** | unknown | Needed for the HQ lead-ownership scenario. See open questions. |

### 1.2 EMS application structure

- `src/app/**` pages (server and client components) and `src/app/api/**` route handlers. There is
  no separate backend; all business logic is in route handlers and `src/lib/**`.
- `src/models/**` 18 Mongoose models: User, Workspace, WorkspaceMember, Project, Task, Comment,
  TimeEntry, ActiveTimer, Conversation, Message, Notification, Meeting, RecurringTask,
  TaskTemplate, Role, PushDevice, GoogleCalendarConnection, GoogleTaskLink, SystemJobRun.
- `src/components/layout/*` app shell: Sidebar (static `GROUPS` nav array), ShellTopbar,
  CommandSearch (⌘K), TimerProvider, OfflineSync, service worker registration.
- Design system: `src/styles/tokens.css` (glass, light/dark), Hugeicons registry in
  `src/components/ui/Icon.tsx`. Documented in `docs/REDESIGN_3_0.md`.

### 1.3 Data

- MongoDB, database name from `DB_NAME` (default `dreamshift`). Connection cached for serverless
  (`src/lib/mongoose.ts`, pool 10, 8 s server selection timeout).
- **No department concept.** `User` has `designation`, `role`, `employmentStatus` (`ACTIVE`/`LEFT`)
  and preferences. Workspaces are the only grouping.
- Messaging: `Conversation` (group or 1:1, `participantIds`) and `Message` (sender, recipients,
  reply-to, reactions, read/delivered states). No attachments, mentions or card payloads yet.
- Notifications: `Notification` (`userId`, `type` enum `assignment|mention|deadline|system`,
  title, message, `link`, `isRead`, `metadata`). `notifyUser` / `notifyUserOnce` in
  `src/lib/notifications.ts` already give deduplication and web push.

### 1.4 Authentication and RBAC

- NextAuth credentials provider, bcrypt password check, JWT session strategy, secret
  `APP_SECRET_KEY`. Users with `employmentStatus = LEFT` cannot sign in.
- Platform roles: `OWNER`, `ADMIN`, `WORKSPACE_ADMIN`, `EMPLOYEE` (`src/lib/roles.ts`), with
  permission codes `company.monitor`, `company.users.manage`, `company.roles.assign`,
  `workspace.members.manage`, `workspace.read`. Stored `Role` documents can narrow but not widen.
- `src/proxy.ts` (Next 16 middleware) protects pages; **API routes are excluded from the matcher**,
  so every route handler calls `getServerSession` itself.
- `src/lib/tenancy.ts` currently grants every signed-in user every workspace (documented in
  `docs/RBAC.md` as intentional for now).
- **Finding:** JWT sessions are not re-checked against `employmentStatus` on each request, so an
  offboarded user keeps a working session until the token expires (NextAuth default 30 days).
  ITSM must not inherit this gap; see ADR-002.

### 1.5 Real time, jobs, integrations

- Real time: Server-Sent Events (`/api/messages/events`) fed by an in-process listener map with
  optional Redis pub/sub fan-out (`REDIS_URL`). Works on Vercel per instance; Redis makes it
  cross-instance.
- Jobs: Vercel cron (`/api/cron/*`, protected by `CRON_SECRET`), `SystemJobRun` records.
- Email: **Brevo**, not AWS SES (`BREVO_API_KEY`, `EMAIL_FROM`).
- Google Calendar and Google Tasks OAuth integrations exist (`GOOGLE_CALENDAR_*`).
- Web push via VAPID (`EMS_VAPID_*`).
- Rate limiting: in-memory per instance (`src/lib/rateLimit.ts`).

### 1.6 Testing and CI

- `npm test`: Node test runner over `tests/*.test.mjs` (pure library tests).
- `.github/workflows/verify.yml`: tests, `tsc --noEmit`, `next build`, then an authenticated API
  smoke test (`tests/integration/ems-smoke.mjs`) against a throwaway MongoDB replica set. The
  smoke test refuses to run against anything but loopback `ems_test` and refuses live provider
  keys. This is the existing regression net; ITSM work must keep it green.

### 1.7 Environment variables in use (EMS, must not change)

`MONGODB_URI`, `DB_NAME`, `APP_SECRET_KEY`, `NEXTAUTH_URL`, `APP_BASE_URL`, `CRON_SECRET`,
`REDIS_URL`, `BREVO_API_KEY` (+ legacy aliases `BREVO_KEY`, `SENDINBLUE_API_KEY`),
`BREVO_FROM_EMAIL`/`BREVO_SENDER_EMAIL`/`EMAIL_FROM`, `BREVO_SENDER_NAME`/`EMAIL_FROM_NAME`,
`GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`, `GOOGLE_CALENDAR_REDIRECT_URI`,
`GOOGLE_CALENDAR_TOKEN_KEY`, `EMS_VAPID_PRIVATE_KEY`, `EMS_VAPID_SUBJECT`, `EMS_DEMO_DATA`.

### 1.8 Where the brief and reality differ

| Brief assumes | Reality | Consequence |
|---|---|---|
| EMS on Postgres/Supabase with RLS | EMS is MongoDB + NextAuth | ITSM gets its own Postgres; EMS stays the identity source. |
| Supabase Realtime for messaging | EMS already has durable messaging + SSE | Extend EMS messaging, do not build a second chat system. |
| AWS SES email | Brevo | Deliver ITSM email through EMS's existing Brevo path. |
| Departments exist | No department field | ITSM owns a department mapping until EMS has one. |
| Deploy on Cloud Run | EMS on Vercel | ITSM service on Cloud Run (container); EMS stays on Vercel. |

---

## 2. Target architecture

```mermaid
flowchart LR
  B[Browser] --> EMS[EMS Next.js on Vercel]
  EMS -- "BFF proxy /api/itsm/*\nshort-lived signed JWT" --> ITSM[ITSM service\nFastAPI on Cloud Run]
  EMS --> M[(MongoDB\nusers, messages,\nnotification inbox)]
  ITSM --> P[(Postgres itsm schema\ntickets, catalogue, KB,\nCMDB, outbox, pgvector)]
  ITSM -- "outbox worker\nHMAC-signed webhook" --> EMS
  ITSM -. adapters, off by default .-> X[n8n, Google Calendar,\nIntelligence API, LLM provider]
```

- **ITSM service** (`services/itsm/`, Python 3.12+, FastAPI) is a modular monolith with domain
  packages: `catalogue`, `tickets`, `routing`, `knowledge`, `cmdb`, `scheduling`, `events`,
  `assistant`. It is the single source of truth for tickets, catalogue, knowledge, CMDB,
  availability and the event outbox.
- **EMS** remains the single source of truth for people, sign-in, chat and the employee
  notification inbox. New EMS screens (Ask DreamShift, My Requests, Knowledge Base, Book Support,
  Engineering console) are additive routes behind feature flags.
- The browser never calls ITSM directly. EMS route handlers act as a backend-for-frontend.

---

## 3. Architecture decision records

### ADR-001 Integration boundary: separate ITSM service with its own Postgres
**Decision.** Build ITSM as a separate FastAPI service with its own Postgres database (schema
`itsm`), in `services/itsm/` of the EMS repo. EMS integrates over HTTP and signed webhooks.
**Why.** pgvector, full-text search, RLS and transactional outbox all need Postgres; adding them to
MongoDB would mean re-platforming EMS, which the brief forbids. A separate process keeps EMS's
code, data and deployment untouched until a flag is switched on. One service (not many) keeps it
manageable for a two-person team.
**Rejected.** (a) ITSM inside EMS on MongoDB: no pgvector/RLS, would force Atlas Vector Search and
re-implementing outbox guarantees. (b) Several microservices: no requirement justifies it.

### ADR-002 Identity: EMS is the identity provider, ITSM trusts short-lived signed tokens
**Decision.** EMS's BFF (`/api/itsm/[...path]`) checks the NextAuth session, **re-reads the user's
`employmentStatus` and `role` from MongoDB on every call**, then forwards to ITSM with a 5-minute
JWT (`HS256`, secret `ITSM_JWT_SECRET`, `iss=dreamshift-ems`, `aud=dreamshift-itsm`) carrying
`sub` (EMS user id), `email`, `name`, `ems_role`, `jti`. ITSM keeps its own role assignments
(Engineer, Technology/Knowledge/System Administrator, Department Head) keyed by EMS user id.
**Why.** No change to EMS sign-in; offboarding takes effect on the next request even though EMS JWT
sessions are long-lived; ITSM never sees passwords. Asymmetric keys (EdDSA) can replace HS256 later
without changing the claim shape.

### ADR-003 Authorisation at two layers
Role and object checks in service code (every endpoint), plus Postgres RLS as a backstop. The
service connects as a non-owner role and sets `app.user_id` and `app.roles` with `SET LOCAL` per
transaction; policies on `tickets`, `ticket_comments`, `attachments` and `kb_chunks` read them.
Internal notes are a separate visibility value filtered by both layers. Frontend hiding is never
relied on.

### ADR-004 Messaging: extend EMS chat, keep ticket threads in ITSM
The ticket conversation (public comments) lives in ITSM and is shown in EMS's ticket page. EMS
chat gets an additive, optional `card` field on `Message` so a ticket card can be posted into a
conversation. "Convert to ticket" sends only the selected message ids (explicit user action) to
the BFF, which loads them with the caller's existing conversation access check. One ticket maps
to one conversation via a unique `(source, external_ref)` key, so retries never create duplicates.
Supabase Realtime is not introduced: EMS already persists messages and pushes over SSE, and a
second realtime channel would split the source of truth.

### ADR-005 Notifications: EMS inbox is authoritative
ITSM writes events to its outbox. A worker delivers them to EMS `POST /api/integrations/itsm/events`
(HMAC-SHA256 over timestamp + body, 5-minute replay window, idempotency key). EMS turns them into
`Notification` rows through `notifyUserOnce`, so dedupe, push and preferences are reused. Email
goes through EMS's Brevo path; Discord is an optional adapter.

### ADR-006 Background work: Postgres outbox, no broker
Events are inserted in the same transaction as the state change (`itsm.outbox_events`). A worker
claims batches with `FOR UPDATE SKIP LOCKED`, retries with exponential backoff, moves exhausted
events to `failed` for manual replay, and consumers record processed idempotency keys. No Redis,
Kafka or queue service is needed at 30-500 employees.

### ADR-007 Knowledge and RAG in Postgres
`kb_articles` + `kb_article_versions` (immutable) + `kb_chunks` with `tsvector` and `vector`
columns. Hybrid retrieval uses reciprocal rank fusion. Only `published` versions whose audience
matches the caller are retrievable; the filter runs in SQL before any text reaches a model.
pgvector is optional at start-up; without it the service falls back to full-text only and says so.

### ADR-008 AI assistant: LangGraph behind a provider abstraction
LangGraph graph in the ITSM service, tools are thin wrappers over the same service functions the
REST API uses (same permission checks). Write tools return a proposed action that the user must
confirm through a separate endpoint. Default provider is a deterministic mock; real providers are
enabled by `LLM_PROVIDER` and never silently fall back to mock when `APP_ENV=production`.

### ADR-009 Engineer workspace UI lives in EMS
The engineering command centre is a set of EMS routes under `/itsm`, visible only when
`ENABLE_ITSM` is on and the user holds an ITSM engineer/admin role. This reuses the design system,
⌘K, sign-in and navigation instead of building a third frontend.

### ADR-010 Configuration, not code, for people and routing
Engineers (Methsara, Navodhya), ownership, routing rules, categories, form schemas, CMDB items and
dependencies are seed data in development and admin-editable rows in production. No names in code.

---

## 4. Safest integration boundary

1. Phase 1 ships **only new files** (`services/itsm/**`, `docs/itsm/**`) plus an additive
   `.gitignore` exception for `.env.example` files. EMS runtime code is untouched.
2. Phase 2 adds EMS routes and components that render nothing and call nothing unless
   `ENABLE_ITSM=true`; the existing smoke test runs with the flag off and must stay green.
3. EMS model changes are additive optional fields (`Message.card`, `Notification.type += 'ticket'`)
   with no backfill.

## 5. Potential breaking changes and mitigations

| Risk | Mitigation |
|---|---|
| Extending `Notification.type` enum | Add values only; old readers ignore unknown types. Ship behind flag. |
| New sidebar items | Rendered only when the flag and role allow. |
| Vercel build picking up Python | `services/itsm` holds no `.ts`/`.tsx`; verify `next build` in CI. |
| Offboarded users keeping EMS sessions | ITSM BFF re-checks status per call (ADR-002). Fixing EMS-wide is out of scope; listed in KNOWN_LIMITATIONS. |
| Second identity in Payments portal | Out of scope; a future ITSM adapter can map by email. |

## 6. Open questions for the team

1. Which repository holds the Intelligence Portal (HQ, "Crystal" lead follow-up configuration), and
   does it expose an API we may read with a service account?
2. Is there a Postgres we should use for development (a new Supabase project, or local Postgres
   only until approval)?
3. Confirm Brevo (not SES) is the email channel for ITSM notifications.
4. Who are the department heads, and what departments should seed the ITSM mapping?
