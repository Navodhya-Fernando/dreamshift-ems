# Why EMS screens load slowly, and what changed

Measured on 9 Dec 2026 on a local copy with realistic volume: 40 people, 8 workspaces, 60 projects,
9,000 tasks, 40,000 messages, 30,000 notifications and 20,000 time entries. The person did not need to send a report.

## Finding 1: the code is fast; distance to the database is not
With the database next to the app, every page's data is ready in 20–40 ms. The database itself works for
under 25 ms per page. A test proxy then added 200 ms round trips, as between a Vercel function in the US
(the default region, `iad1`) and MongoDB Atlas in Singapore. With that delay:
- pages took 0.45–1.0 s once the app was warm;
- the first page after a cold start took 1.6 s.

Real Atlas adds a TLS handshake and authentication on a cold connection, so 2–3 s is likely.

**Fix:** `vercel.json` now pins functions to Singapore (`"regions": ["sin1"]`), next to Atlas. If the Vercel
dashboard already shows Singapore under Settings → Functions → Function Region, this changes nothing. If it
shows Washington, D.C., this is the main cure. Also turn on Fluid compute (Settings → Functions), which keeps
warm instances and their database connections.

## Finding 2: fewer round trips and much less data
| Page | Before | After (200 ms round trips) | Change |
|---|---|---|---|
| Home | 664 ms | 441 ms | Workspace names and people load with the tasks: one round trip instead of two |
| My tasks | 694 ms | 474 ms | Same loader as Home |
| Analytics | 660 ms | 442 ms | Same loader |
| Timesheet | 849 ms | 672 ms | Same loader |
| Projects | 1,057 ms, 2.7 MB from the database | 886 ms, about 300 rows | Project stats are counted inside MongoDB instead of downloading every task |

The page text was compared before and after on the same data, and the numbers shown are identical.

## Not changed / still to check
- Atlas tier. A shared tier (M0/M2/M5) throttles and is slower than a dedicated M10. Check under Atlas → Database.
- The diagnostics endpoint (`/api/admin/diagnostics/performance`, admin only) on this branch reports the real
  timings from production, if you ever want them.
