# Analytics page: build design A ("the one page") as Settings → Analytics

**Initiatives:** [plat_web_analytics](../../../../../planning/initiatives/plat_web_analytics.md) · **Status:** built, not committed · **Release:** owner review; commit; deploy dms-server, then rebuild the sites (the page needs the new `/dashboard` route) · **Created by:** amuro@albany.edu · **Edited by:** —

**Project:** DMS library (dms-server analytics routes + admin pattern) · **Topic:** patterns/admin · **Started:** 2026-12-09

## Objective

Owner, 2026-12-09: "Ok this is great lets take this design a and implement it as the current analytics page."

Design A is the Tessera v6 mockup `src/themes/tessera/design_system_v6/pages/analytics-a-dashboard.html` (generator
`scripts/analytics_a.py`, research and decisions in the dms-template task
`planning/tessera/tasks/current/tessera-v6-analytics-designs.md`). It replaces the "traffic" card of the built page
(`packages/dms/src/patterns/admin/pages/settings/analytics.jsx`, from `platform-web-analytics.md` §5).

## What design A is (as reviewed by the owner)

- **One filter row:** period (7 / 30 / 90 / 365 days) with ‹ › stepping one whole period, "vs previous period"
  (always on), the site-type picker (when the app has more than one), the active filter chips with "clear".
- **KPI strip:** Now (sessions in the last 5 minutes; only when the window ends now), Visits, Visitors, Pageviews,
  Views per visit, Bounce rate, Visit duration, each with its change against the previous period and a definition
  on hover. Visits lead.
- **Main chart:** columns stacked by host (domain / subdomain; the app's six busiest hosts of the last year keep
  their colour, the rest are "other"), a Visits | Pageviews toggle, and the previous period's total as a thin grey
  line over the columns. A tooltip per day.
- **Four cards, every row a filter:** Pages (top / entry / exit), Sources (channels / referrers / campaigns),
  Devices (device / browser / OS / language), Hosts (visits + a sparkline, the chart's colours).
- **Automated traffic** (the existing card, unchanged in substance) and a one-line "left out" note.
- Below the dashboard, unchanged: tracking settings and DataManager.
- **Not built** (owner, 2026-12-09, moved to an "ideas" section of the mockup): Goals and events, Locations.
  Also not built: the state-reference section (mockup scaffolding), notes on days, Share.

## Definitions (as the mockup states them)

- **Visit** = one `session_id`: the tracker's UUID in localStorage, per site origin, renewed after 30 idle minutes
  (`public/analytics.js`). Exact.
- **Visitors** = distinct (day, IP, user agent). Undercounts shared office networks; the tile says so.
- **Bounce rate** = visits with one event. **Visit duration** = median of last − first event, over visits with
  more than one event. **Views per visit** = pageviews ÷ visits.
- A visit belongs to the window by its rows in the window (a visit across the edge counts in both, as today).
- **Channel** of a visit, from its first row's referrer: Direct (none, or the visit's own host), Search, Social,
  Email and work apps, AI assistants, Government (.gov / .mil / .us), Education (.edu), Your other sites (another
  host of this app), Other sites. A generic classifier in the server; no app's names in it.
- **Filters** select visits: `page` = visits that viewed it; `entry` / `exit` = visits that began / ended there;
  `host`, `referrer`, `channel`, `device`, `browser`, `os`, `language`, `campaign` = the visit's first row. Several
  filters AND together. Every number on the page (except automated traffic and Now) counts only matching visits.

## Plan

### Phase 1 — Server: one dashboard report

- [x] `store.dashboard(app, { days, offset, type, filters })` in `routes/analytics/store.js`: totals and previous
  totals; per day × host visits and pageviews; previous period per-day totals; top pages, entry, exit; referrers
  (all, for the channel totals) and the top ones; campaigns; device / browser / OS / language; hosts with daily
  visits; live; automated traffic (bots per day, by reason, other left out). SQLite and Postgres
- [x] `GET <base>/dashboard` on every analytics base (same auth as the others); filters as repeated `f=dim:value`
- [x] Tests in `tests/test-analytics.js`: totals agree with the rows; per-host stacks add up; a page filter and a
  device filter; the previous window; bad filter dims refused (400)
- [x] `documentation` / test table row updated

### Phase 2 — The page

- [x] `analytics.jsx`: design A replaces the traffic card; the automated-traffic, tracking and DataManager cards
  stay. Filters held in the page; a click on a row adds one
- [x] `analytics.theme.js`: every class a theme key (no Tailwind in markup), Tessera tokens; chart colours stay
  `--t-series-1..6`, other = pencil, the comparison line = `--t-pencil`
- [x] Hover tooltip on the chart columns (the bot bars keep their native titles)

### Phase 3 — Check

- [x] `npm run test:analytics` (and on Postgres if Docker is available)
- [x] The page against real-shaped data: a local server with MitigateNY's March rows imported into a scratch app
- [ ] Owner review; then commit and deploy (owner)

## Files

- `packages/dms-server/src/routes/analytics/store.js`, `index.js`
- `packages/dms-server/tests/test-analytics.js`
- `packages/dms/src/patterns/admin/pages/settings/analytics.jsx`, `analytics.theme.js`

## Follow-ups (not in this task)

- Filters and period in the URL (bookmark / share a view).
- Goals and events (needs tagged events), locations (needs a region column), notes on days.

## Progress log

- 2026-12-09 — Task created from the owner's go-ahead on design A. Linked to initiative `plat_web_analytics`.
- 2026-12-09 — Phase 1 built: `store.dashboard()` + `GET <base>/dashboard` (per-visit SQL in one WITH clause: `ev`
  rows numbered per visit, `vs` one row per visit, `vc` + channel from a generic SQL CASE, `m` the filtered visits);
  median duration by ORDER BY … OFFSET (both databases). Test added; `test-analytics.js` 22/22 on SQLite and on
  Postgres (Docker). Checked on real-shaped data (MitigateNY Feb–Mar 2026 rows shifted to end now, in a scratch app in
  the local test SQLite): 1,209 visits vs 1,459, 3,516 pageviews, bounce 61%, duration 1m 27s, 96 visits through the
  Natural hazards filter — the mockup's numbers (visitors 463 vs 459: UTC days on SQLite).
- 2026-12-09 — Phase 2 built: `analytics.jsx` rebuilt around the report (filter row, KPI strip, stacked chart with
  Visits | Pageviews and the previous-window line, Pages / Sources / Devices / Hosts with row filters); automated
  traffic, tracking and DataManager cards kept. Theme keys in `analytics.theme.js`. Checked in a scratch harness
  (`dms-template/scratchpad/analytics-harness/`, gitignored) with the real responses: no errors, no overflow at 390,
  light and dark, a row click adds the filter and every card follows, tooltip per column. ESLint clean apart from the
  repo-wide prop-types rule.
