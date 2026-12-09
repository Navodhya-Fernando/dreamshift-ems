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
