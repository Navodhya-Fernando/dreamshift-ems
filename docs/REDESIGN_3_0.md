# DreamShift EMS 3.0 — redesign plan and progress

EMS 3.0 rebuilds the app as a project-management and time-tracking system (ClickUp + Clockify style), on a macOS-style glass interface with light and dark themes. Work happens on the `v3` branch; `master` keeps running until switch-over.

## Phases

| Phase | Scope | Status |
|---|---|---|
| 0. Foundations | Design tokens, light/dark/auto theme, glass app shell (sidebar, top-bar timer, ⌘K palette, inbox count, offline indicator), loading skeletons, performance fixes, data-normalisation script | **Done** |
| 1. Work | Workspace → Project → Task hierarchy; Board, List, Timeline views; task side panel; custom statuses; server-rendered data | Next |
| 2. Time | Timer, weekly timesheet, approvals, idle detection | |
| 3. Offline & notifications | Offline queue for changes, inbox redesign, push rules, quiet hours | |
| 4. Integrations | Google Calendar (webhooks), Meet, Drive, Gmail, Tasks; then Notion, Jira, Slack, GitHub; ClickUp and Clockify importers | |
| 5. Analytics | Daily time roll-ups, team dashboards, utilisation, on-time delivery | |
| 6. Planning | Workload view, Gantt dependencies, automations | |
| 7. Switch-over | Run the data script on production, regression pass, merge to `master` | |

## Phase 0 — what changed

**Design system**
- `src/styles/tokens.css` holds every colour, surface and radius. Pages not yet redesigned keep working because the old variable names (`--bg-surface`, `--text-primary`, …) now point at the new tokens.
- Light, Dark and Match-system themes. The choice is saved per browser and applied before first paint (no flash). Switch it from the sidebar or with ⌘K.
- Icons come from Hugeicons (free set, MIT) through one registry, `src/components/ui/Icon.tsx`.

**App shell** (`src/components/layout/`)
- Translucent sidebar with navigation, unread inbox count, your workspaces, connection status, profile, sign-out and the theme switch.
- Top bar with the live timer (pause, resume, stop), Meet, notifications popover and **New task** (opens the create dialog on My tasks from anywhere).
- ⌘K / Ctrl+K palette: jump to any page, run commands, or search tasks, projects and meetings.
- `src/app/loading.tsx` shows a skeleton immediately while any page loads.
- New glass sign-in and password-reset screens.

**Performance**
- The signed-in session is passed from the server, so pages no longer wait for a separate `/api/auth/session` round trip before loading data.
- The sidebar uses a light `/api/sidebar?lite=1` response (names and counts only, no task aggregation).
- FullCalendar, the largest dependency, now loads only when the calendar renders (calendar page −55 KB gzipped). Unused `chart.js`, `react-chartjs-2` and dead files were removed.
- MongoDB connections fail fast (8 s) instead of hanging requests for 30 s, with a bounded pool.

## Database normalisation (run before Phase 1 ships)

Old Streamlit records store ids as strings, use snake_case fields and identify assignees by email or name, which forces every query to match several ways and skip indexes. `scripts/v3-normalize-data.mjs` copies those values into the canonical fields.

```bash
npm run db:normalize            # dry run (uses .env): prints what would change, writes nothing
npm run db:normalize -- --apply # saves backups/v3-normalize-<time>.json first, then writes
npm run db:normalize -- --restore backups/<file>.json   # undo an applied run exactly
```

It reads `MONGODB_URI` and `DB_NAME` from `.env` in the project folder. It is additive: it never deletes documents or legacy fields, ambiguous names are never guessed, and each applied run is recorded in `migration_runs`. Tests: `tests/v3-normalize.test.mjs`.
