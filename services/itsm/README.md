# DreamShift ITSM service

The ticketing, service catalogue and (later) knowledge, CMDB and AI assistant backend for the
DreamShift ITSM and AI service desk. Python 3.12+, FastAPI, Postgres 16 (+ pgvector later).

Architecture, decisions and the phase plan are in [`docs/itsm/`](../../docs/itsm/). This service is
**not deployed** and EMS does not call it until `ENABLE_ITSM` is switched on.

## Run locally

```bash
cd services/itsm
uv venv && uv pip install -e '.[dev]'          # or: python -m venv .venv && pip install -e '.[dev]'
cp .env.example .env                            # set ITSM_JWT_SECRET, ENABLE_ITSM=true, ALLOW_DEV_TOKENS=true

# A disposable local Postgres (example on port 5433)
initdb -D /tmp/itsm-pg -A trust -U postgres && pg_ctl -D /tmp/itsm-pg -o '-p 5433' start
createdb -h 127.0.0.1 -p 5433 -U postgres itsm_dev
createdb -h 127.0.0.1 -p 5433 -U postgres itsm_test

python -m itsm.migrate                          # additive, checksummed migrations
python -m itsm.seed --demo                      # catalogue + clearly labelled DEMO people
uvicorn itsm.main:app --reload --port 8090      # OpenAPI docs at http://localhost:8090/docs
```

Get a development token (only when `ALLOW_DEV_TOKENS=true` and `APP_ENV` is development/test):

```bash
curl -XPOST localhost:8090/api/v1/dev/token -H 'content-type: application/json' \
  -d '{"person_id":"demo-employee"}'
```

## Tests

```bash
python -m pytest            # needs the local itsm_test database; refuses any non-local URL
```

## Layout

```
itsm/
  config.py        settings and feature flags; production refuses dev shortcuts
  db.py            pooled connections; every request runs as itsm_app with RLS settings
  auth.py          verifies EMS-signed tokens, mirrors people, resolves ITSM roles
  domain/          lifecycle (state machine), forms, tickets, routing, events (outbox + audit)
  api/             tickets, catalogue, dashboard, admin routers
  migrate.py       migration runner
  seed.py          catalogue seed (any env) and demo seed (development only)
migrations/        0001 core schema, 0002 row level security
tests/             unit + API tests against a real local Postgres
```
