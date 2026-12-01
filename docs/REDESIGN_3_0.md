# DreamShift EMS 3.0 — redesign plan and progress

EMS 3.0 rebuilds the app as a project-management and time-tracking system (ClickUp + Clockify style), on a macOS-style glass interface with light and dark themes. Work happens on the `v3` branch; `master` keeps running until switch-over.

## Phases

| Phase | Scope | Status |
|---|---|---|
| 0. Foundations | Design tokens, light/dark/auto theme, glass app shell (sidebar, top-bar timer, ⌘K palette, inbox count, offline indicator), loading skeletons, performance fixes, data-normalisation script | **Done** |
| 1. Work | Workspace → Project → Task hierarchy; Board, List, Timeline, Workload and Discussion views; task side panel; custom statuses; server-rendered data | **Done** |
| 2. Time | Timer, weekly timesheet, manual entries, away detection (approvals later) | **Done** |
| 3. Offline & notifications | Offline reading and change queue, inbox redesign, device notifications page | **Done** |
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

## Phase 1 — what changed

**Server-rendered work pages.** `/workspaces`, `/projects/workspace/[id]` and `/projects/[id]` are now server components. They read MongoDB directly through `src/lib/work/data.ts` (batched queries on the canonical ObjectId fields), so the page arrives with its data instead of loading a shell and then calling three APIs. Health, progress and overdue maths live in `src/lib/work/metrics.ts` (tested in `tests/work-metrics.test.mjs`).

**Workspaces.** Directory cards show a 0–100 health score, progress, open and overdue tasks, logged time and members. A workspace page has KPIs, a projects table (status, owner, progress, deadline), upcoming deadlines, recent changes, members with roles and open work (admins can invite), and the weekly report.

**Projects.** One page with five views, kept in the URL (`?view=list`):
- **Board**: columns follow the project's own statuses; drag cards between them, quick-add at the foot of each column.
- **List**: sortable table with inline status changes and one-click complete.
- **Timeline**: five-week Gantt from start to due dates with a today line; move two weeks at a time.
- **Workload**: tasks per person split by status, with overdue counts and logged time.
- **Discussion**: the project thread.

Filters (title, assignee incl. "Assigned to me", priority) apply to Board, List and Timeline. Clicking a task opens a side panel (`?task=<id>`, so it can be linked): title, status, assignees, priority, dates, time tracked, start/stop the timer, description, subtasks, comments, duplicate, delete and open the full page. Edits are optimistic and roll back with a message if the save fails. The **Project** menu edits details, statuses and template, duplicates or deletes (type the name to confirm).

**Fixes.** Task updates now store dates as real dates (they were saved as text) and an explicit empty date clears it; subtasks are validated; `updatedAt` is set on every edit. The CSS build was dropping the unprefixed `backdrop-filter` wherever the `-webkit-` form was also written, so Chrome and Edge showed no glass blur; the prefixed lines are removed and the build adds them.

**Reviewing without a database.** `EMS_DEMO_DATA=1` makes the three work pages render sample data. It is ignored on Vercel and in tests, so it can never show sample data in production.

## Hardening pass (after Phase 1)

- **Server-rendered** Home, My tasks, Inbox, Projects, task page, Timesheet, Import, Recurring and Analytics read only the fields they show (`src/lib/work/mine.ts`, `data.ts`). `/api/tasks` supports `fields=lite`, `limit`, `before`, `q`; notifications support `before`.
- **Recurring tasks** also run from normal traffic, at most every 15 minutes (`src/lib/recurringKick.ts`), so a missed daily cron no longer delays them.
- **Time**: away detection (`src/components/time/IdleWatcher.tsx`), backdated starts, discard idle time, manual entries, new timesheet with CSV export.
- **Offline**: `public/ems-sw.js` keeps pages and API reads on the device; `src/lib/offline.ts` queues edits in IndexedDB and replays them on reconnect; sign-out clears everything.
- **Data cleanup**: `npm run db:normalize` now also converts text dates (run it again with `--apply`; backup and `--restore` as before).
- **Repo cleanup**: archived Streamlit app, Python devcontainer, template SVGs, unused APIs (`/api/dashboard`, `/api/stats`) and stylesheets removed.
- Still on their previous screens, restyled: Messages, Administration, Profile, Task templates, Meetings.

## Database normalisation (run before Phase 1 ships)

Old Streamlit records store ids as strings, use snake_case fields and identify assignees by email or name, which forces every query to match several ways and skip indexes. `scripts/v3-normalize-data.mjs` copies those values into the canonical fields.

```bash
npm run db:normalize            # dry run (uses .env): prints what would change, writes nothing
npm run db:normalize -- --apply # saves backups/v3-normalize-<time>.json first, then writes
npm run db:normalize -- --restore backups/<file>.json   # undo an applied run exactly
```

It reads `MONGODB_URI` and `DB_NAME` from `.env` in the project folder. It is additive: it never deletes documents or legacy fields, ambiguous names are never guessed, and each applied run is recorded in `migration_runs`. Tests: `tests/v3-normalize.test.mjs`.
