# Platform web analytics: one analytics table per app, routed by app and type, with an Analytics settings page

**Initiatives:** [plat_web_analytics](../../../../../planning/initiatives/plat_web_analytics.md) · **Status:** cut over (Phase 5); Phase 6 built · **Release:** commit, deploy dms-server, run the bot reclassify script on mercury, rebuild the sites · **Created by:** amuro@albany.edu · **Edited by:** amuro@albany.edu

**Project:** DMS library (dms-server + admin pattern) · **Topic:** dms-server · **Started:** 2026-12-01

## Objective

Make web analytics part of the DMS platform, not something a site sets up. Every app (tenant) gets its
own analytics table as part of the DMS database design, the way it gets its own `data_items` and
`formats`. The default page shell sends pageviews to that table using the **app and type of the site
instance being viewed**, with no per-site configuration. Each app's Settings gets an **Analytics** page.
Exposing the table to a DataManager pgEnv (a `data_manager.sources` / `views` record pointing at it)
is possible, but opt-in, not the default.

This builds on the site-web-analytics work (dms-template hub,
[`planning/shared/tasks/current/site-web-analytics.md`](../../../../../planning/shared/tasks/current/site-web-analytics.md)):
the tracker, the parsing and bot rules, the rate limiter and the tests carry over. What changes is where
the data lives (the DMS database, per app, not a DAMA view), how traffic is routed (app + type, not
`pgEnv` + `viewId`) and where it is reported (app Settings, not a Datasets page).

## Scope

**In:**
- A per-app analytics table, created on first use like `formats`, in both split modes and both databases
  (Postgres and SQLite).
- A public collector in dms-server, keyed by app + type, writing to that app's table.
- A tracker that every DMS site loads by default, which learns its app and type from the running site.
- An Analytics sub page in app Settings (own Settings and the hub's tenant page), with the server routes
  behind it.
- An opt-in "show this table in a DataManager" action.
- The bot rules learned from the first two weeks of data (below).

**Out:**
- Replacing a real analytics product: no funnels, no heatmaps, no cross-site identity, no cookies.
- Geo lookup from IPs (`country` / `region` / `city` were never filled; a decision below).
- Turning off the current collector and DAMA tables for MitigateNY and TransportNY. They keep working
  until a cutover step in this task.

## Current state (2026-12-01)

- **The site-web-analytics task (Phases 0–1) is deployed and recording.** MitigateNY (`hazmit_dama` view 1985)
  since 2026-11-18 and TransportNY (`npmrds2` view 2539) since 2026-11-23. Rows are well formed, there's
  no runaway flood, and no pageview is counted twice.
- **Routing is per build, by DAMA ids.** `vite.config.js` `analyticsTag` writes
  `data-pg-env` / `data-view-id` into `index.html` from `VITE_ANALYTICS_*`, set per site in
  `deploy/targets.json`. A site without those values records nothing. A multi-tenant server's tenants
  share one build, so they can't have one view each.
- **The collector is a dms-template data type** (`data-types/analytics/`), mounted at
  `/dama-admin/:pgEnv/analytics/views/:viewId/events`. It writes into a DAMA view whose table is in that
  pgEnv's `analytics` schema. The tracker posts cross-origin to dmsserver.availabs.org, because site
  hosting answers a site's own Host before any API route.
- **About half of MitigateNY's rows are a crawler.** Of about 9,050 rows from 18 Nov to 1 Dec, about 4,440
  share these signs:
  - 4 desktop Chrome user agents, on Windows or Mac, with a viewport under 479 px wide;
  - no referrer, and a different /16 network for every visit (about 2,300 IPs);
  - it opens protected pages such as `/admin/dmp`, `/cenrep/cat/Deprecated` and old dataset versions,
    then lands on `/auth/login` about 3.5 s later.

  `isBot` (user-agent based) doesn't catch it. TransportNY shows none of it.
- **What dms-server already has that this builds on:**
  - **Per-app storage.** `db/table-resolver.js`: `resolveSchema`, `ensureSchema`, and `ensureFormatsTable`
    as the model for a per-app system table created on first use (`dms_<app>.formats` / `formats__<app>`).
  - **Per-app admin routes.** The `/_dms/apps/:app/<family>`, `/tenants/:tenant/<family>` and
    `/hub/<family>` route families, with the authority checks in `routes/tenants/index.js` and
    `routes/appSettings/index.js`. These are what the Settings pages call.
  - **Routes ahead of site hosting.** `index.js` mounts some public routes before the sites
    middleware (the installed plugins' files, the manifest and icons by Host). A collector can sit
    there too and be **same-origin** on every hosted site.
  - **Host to app.** `routes/appSettings/store.js` `appForHost` (tenant subdomains), `siteRowOf(app)`,
    and the domains store.
  - **Settings sub pages.** `patterns/admin/settingsRegistry.js` (`registerSettingsPages`;
    `{ name, path, component, can, forTenant }`), rendered by `pages/settingsPages.jsx` with
    `target.apiBase`. Background: [`app-settings-pages.md`](../completed/app-settings-pages.md).
  - **Head tags.** The SSR head-tag hook (`headTags(req)` from `routes/appSettings`), which already adds
    per-site tags by Host.

## Proposed changes

### 1. Storage: an `analytics` table per app

A system table beside `data_items` and `formats`, resolved and created like `formats`:

| Split mode | Postgres | SQLite |
|---|---|---|
| per-app (default) | `dms_<app>.analytics` | `analytics__<app>` |
| legacy | `dms.analytics` (shared, `app` column) | `analytics` |

- **Created on first write** by `ensureAnalyticsTable(db, app, dbType, splitMode)` in
  `db/table-resolver.js`, cached in `_tableCache`. A new app gets one with no extra step. "By default"
  means the server makes it the first time a pageview arrives, or when Settings → Analytics is first opened.
- **Columns: a clean schema, not the legacy 36.**
  - `id` (bigserial / integer pk) and `created_at`;
  - `type`, the site instance type (e.g. `prod`), so one app with several sites keeps them apart;
  - `session_id` (a real column; the DAMA tables keep it in `gclid`);
  - `event_name`, `url_path`, `url_query`, `page_title`;
  - `referrer_domain`, `referrer_path`, `host`;
  - `screen`, `language`, `browser`, `os`, `device`;
  - `ip` (inet / text) and `utm_*`;
  - `flags` (text array / json list, e.g. `{bot_viewport}`; empty = clean; see 4);
  - `data` (json) for event properties.

  The dms-server rule of one SQL shape for both databases applies: `$N` params, the existing
  `jsonExtract` / `typeCast` helpers.
- **Indexes:** `(created_at)` and `(type, created_at)`. Pageview volume is a few thousand a day per
  busy site, so a plain table is fine for years. With no retention limit (D4), revisit partitioning by
  month once a table passes ~10M rows.
- **The legacy table** goes in `sql/dms/create_*.sql` plus `migrate_dms_core.sql` (and the `.sqlite.sql`
  pair), so `test:schema-drift` covers it. Per-app tables are DDL on first use, like `formats`, so the
  drift guard doesn't see them; give them their own test instead (see Testing).
- **Retention (D4, decided):** keep every row, with no deletion job for now.

### 2. Collector: `POST /_dms/analytics/events`, keyed by app + type

- **Body:** `{ app, type, events: [...] }`, sent as `text/plain` (a CORS simple request, no preflight). The
  event shape is the tracker's current one. `parseEvents` / `buildRow` / `parseUserAgent` / `getDevice` /
  `createRateLimiter` move from `data-types/analytics/collect.js` into dms-server, minus the DAMA column
  mapping.
- **Mounted ahead of site hosting**, so the tracker posts **same-origin** to the site it is on
  (`/_dms/analytics/events`). No cross-origin host, no CORS, and ad blockers are less likely to drop it
  than a third-party analytics host. It also answers on the API host, for a dev build or a site whose
  API is elsewhere.
- **Validation:**
  - `app` must match `APP_NAME` and have a site row on this server (`siteRowOf(app)`, cached);
  - `type` must be one of that app's site types;
  - the request's Host or Origin must belong to that app: its registered domains (domains store), its
    tenant subdomain (`appForHost`), or a hosted site's `site.json` hosts. **This replaces the
    hand-kept `allowed_hosts` list.** Anything else is dropped, with a count, never an error page;
  - `localhost` and `*.localhost` are written only when the server isn't production
    (`NODE_ENV !== 'production'` or an env flag), so dev traffic stays out of prod tables.
- **Writes** are one multi-row parameterized `INSERT` into the app's table. Rate limiting is per IP,
  unchanged (`DMS_ANALYTICS_RATE_PER_MIN`). It answers `{ ok, inserted, dropped }`, and always `204`
  to a beacon.
- **Auth:** public by design. It's a core route registered on the Express app, so it doesn't pass
  through the write gate, which only wraps data-type and plugin routes (`dama/datatypes/auth.js`). It
  writes only the analytics table, never `data_items`.

### 3. Tracker: loaded by default, configured by the running site

- **The default `index.html` loads the tracker**, with no per-site attributes:
  `<script defer src="/analytics.js">`. That is dms-template's `index.html`, and the SSR shell's,
  which every build and every tenant share. `vite.config.js` `analyticsTag` and the `VITE_ANALYTICS_*`
  values in `deploy/targets.json` go away once every site is cut over (Phase 5).
- **App and type come from the running site.** Once `DmsSite` (`render/spa/dmsSiteFactory.jsx`) has
  resolved the site, including the tenant on a multi-tenant server, it calls
  `window.dmsAnalytics?.configure({ app, type, endpoint, disabled })`. Until then the tracker buffers
  pageviews (it has the current 300 ms settle already). If it is never configured (not a DMS page),
  it sends nothing.
  - This keeps the tag static and lets one build serve many tenants.
  - It needs only one line in the library, which knows app and type and nothing about analytics
    vocabulary.
- **The page head also carries the app and type (D2, decided),** so the first pageview never waits for
  hydration:
  - **SSR-served sites:** the SSR head-tag hook (`headTags(req)`) writes the tag with `data-app` /
    `data-type` for the site the request's Host shows (`appForHost` for tenants, the server's own
    app/type otherwise).
  - **Static builds (site hosting / Netlify):** the build writes them from `VITE_DMS_APP` /
    `VITE_DMS_TYPE`, which every build already has. It's a small Vite `transformIndexHtml`, replacing
    `analyticsTag`, with no per-site analytics values.
  - **`configure()` stays as the fallback and the override:** a multi-tenant SPA that resolves its
    tenant in the browser, or a page whose head carried nothing. When both are present, `configure()` wins.
- **Opting out:** an app turns tracking off in Settings → Analytics (`app_settings.analytics.enabled`, read
  by `DmsSite` and passed as `disabled`). A browser can still set `localStorage['avail.disabled']`, and
  the existing `data-do-not-track` behaviour carries over as a per-app setting.
- **Kept from the current tracker:**
  - one pageview per path change (query-only changes ignored);
  - the 60-a-minute and 1,000-a-session caps;
  - batching, and `sendBeacon` on page hide;
  - `window.avail.track(name)` and `data-avail-event` clicks.

  The browser test (`tracker.browser.mjs`) moves with it.

### 4. Bot rules (from the 2026-11 data)

**Server side, in `buildRow` / the collector:**
- Flag a desktop operating system (Windows, Mac OS, Linux, Chrome OS) with a screen under 479 px wide
  (`bot_viewport`). That signature covers ~49% of MitigateNY's rows and none of the real traffic seen.
- Flag a user agent on the bot list (`bot_ua`), instead of dropping it as the current collector does.

**Client side:**
- Send nothing when `navigator.webdriver` is true.
- Send a `bot_hint` when the screen and the operating system disagree.

**Storage (D3, decided):** flagged rows are **stored**, with their `flags`, never dropped. Every count on
the Settings page and in the DataManager view's default report excludes rows with any flag, and shows
how many were excluded. A rule can be tightened later without losing data. The rate limiter and the
per-session cap still drop rows, since those protect the server, not the report.

### 5. Analytics settings page

- A built-in Settings sub page, `{ path: 'analytics', name: 'Analytics', forTenant: true, can }`, registered in
  `settingsRegistry.js` like Overview. It renders on an app's own Settings and on the hub's tenant
  page, and calls `${target.apiBase}/analytics/...`.
- **Contents**, a first version modelled on the current Datasets Setup page:
  - pageviews and sessions for 1 / 7 / 30 days, with bots excluded and the excluded count shown;
  - a daily chart, then top pages, referrers, hosts, and device/browser;
  - by site type when the app has more than one;
  - the on/off switch and the Do Not Track setting;
  - "Show in DataManager…" (6).

  Copy follows the admin **tool** register (`src/dms/voice/writing_style.md`).
- **Server routes:** `GET /analytics/summary?days=`, `GET /analytics/top?dim=&days=` and
  `POST /analytics/settings`. They are mounted on the three bases (`/_dms/apps/:app`, `/tenants/:tenant`,
  `/hub`) like `app-settings`. **Who may use them (D5, decided): an existing admin permission, with no new
  verb.** That's hub staff, or the app's own admins holding the verb the App settings page already
  requires (`manage-themes` on the site row; `routes/appSettings/index.js`). The page's `can` and the
  routes check the same verb.
- **Charts:** use the platform's chart components through `ThemeContext` UI, not a one-off chart.
  - An author who wants a richer report builds a page over the DataManager view from (6) (D1).
  - The Settings page is a fixed overview, not the report builder.

### 6. Opt-in: show the table in a DataManager pgEnv (how reports read it: D1, decided)

Reports beyond the Settings overview read the analytics through a **DataManager record** (D1). It's
still opt-in: nothing is added to a pgEnv until an admin does it.

- **The action:** "Show in DataManager…" on the Analytics page, `POST /analytics/expose { pgEnv }`.
  - It creates a `data_manager.sources` row (type `analytics`, category `Analytics`, `metadata.columns`
    from the schema, with `desc` and `description` both set) and one view.
  - The source records the app it mirrors (`statistics.analytics = { app, mode }`), so the page can say
    where it already is.
- **Same database (the pgEnv and the DMS database are one Postgres database):** the view's
  `table_schema` / `table_name` point straight at `dms_<app>.analytics`. Nothing is copied. The route
  checks this (`current_database()` and the server address) rather than trusting a config name.
- **Another database (D6, decided): copy to the pgEnv's `analytics` schema.**
  - The view gets its own table there, named `s{source}_v{view}_<app>_analytics` like other DAMA views,
    with the same columns.
  - A scheduled job copies new rows across in id order. It keeps `last_copied_id` in the view's
    metadata and copies in batches, on the existing DAMA schedule machinery (`data_manager` schedules),
    hourly by default.
  - The copy is append-only, matching keep-forever retention (D4). Flags are copied too.
  - The first run backfills everything.
  - The Analytics page shows the last copy time and the row lag.
- **Removing it** deletes the source and view records (and, in copy mode, the copy table and its
  schedule). The rows in `dms_<app>.analytics` are never touched.
- **SQLite DMS databases** can only use copy mode, since there's nothing to point at.

### 7. History and cutover for MitigateNY and TransportNY

1. Deploy the new collector and the tracker change. During this time **both** collectors run: the
   `analyticsTag` build values stay, and the new tracker posts to both endpoints. This lets the two
   tables be compared for a week.
2. Compare daily counts between the new tables and the DAMA views, bots excluded.
3. **Import history (D7, decided):** a one-off script (`src/scripts/import-analytics-history.js`,
   dry run by default) copies every DAMA row into the app's table:
   - `gclid` → `session_id`;
   - the site type is set per app (`prod`);
   - `flags` come from the same rules as live traffic (D3), plus `import_runaway` on sessions over the
     per-session cap. That covers the July 2026 TransportNY flood (~300k rows; worst sessions
     `a2d194c2-…` 112k and `b1a27157-…` 91k).
   - It covers MitigateNY (`hazmit_dama` view 1985, mitigat-ny-prod, since 2025) and TransportNY
     (`npmrds2` view 2539; the app name is confirmed at run time).
   - It is idempotent: it carries the source row's `event_id` and skips rows already imported.
   - It runs after the side-by-side week, so the overlap is imported once.
4. Remove `analyticsTag`, the `VITE_ANALYTICS_*` values, the `deploy-mnyprod` prefix and the
   `data-types/analytics` collector. Mark the two DAMA sources archived (they stay readable). Retire
   the avail-falcor route.

## Decisions (owner, 2026-12-01)

- [x] **D1 (how reports read the table):** through a **DataManager record** (6), added on request from
  the Analytics page. No DMS internal source.
- [x] **D2 (first pageview):** **add the app and type to the page head:** SSR head tags for SSR sites,
  build-time attributes for static builds, `configure()` as the fallback (3).
- [x] **D3 (bot rows):** **store them flagged** (`flags`); reports exclude flagged rows by default (4).
- [x] **D4 (retention):** **keep everything, for now.** No deletion job; revisit partitioning at ~10M rows.
- [x] **D5 (who sees Analytics):** **an existing admin permission:** hub staff, or `manage-themes` on
  the site row, the same as App settings. No new verb.
- [x] **D6 (pgEnv on another database):** **copy into that pgEnv's `analytics` schema**, appended
  hourly by a DAMA schedule (6).
- [x] **D7 (history):** **import** the MitigateNY and TransportNY DAMA rows, flagged by the same rules (7).
- [x] **D8 (privacy):** **store full IPs, for now.** Tessera tenants still need a line in the privacy
  policy (the site-completeness / legal-gaps item in `todo.md`).

## Phases

### Phase 1 (storage + collector, dms-server) — BUILT 2026-12-01
- [x] `db/table-resolver.js`: `resolveAnalyticsTable`, `buildAnalyticsTableSQL`, `ensureAnalyticsTable`.
- [x] `routes/analytics/collect.js` (moved from `data-types/analytics/collect.js`): parsing, user agent,
  device, bot flags (`bot_ua`, `bot_viewport`, `bot_hint`), rate limiter.
- [x] `routes/analytics/hosts.js`: which hosts belong to an app (hosted sites, tenants, the app's own list).
- [x] `routes/analytics/store.js`: inserts, settings on the site row, summary / top queries.
- [x] `routes/analytics/index.js`: `POST /_dms/analytics/events`, mounted before the hosted sites.

### Phase 2 (tracker) — BUILT 2026-12-01
- [x] `public/analytics.js`: app/type from `configure()` > `window.__DMS_ANALYTICS__` > `data-app`/`data-type`;
  waits (≤20 pageviews) until it knows; skips `navigator.webdriver`; `bot_hint`; the cutover second post.
- [x] `DmsSite` (`render/spa/dmsSiteFactory.jsx` `onResolvedSiteData`) calls `configure()` and leaves
  `window.__DMS_ANALYTICS__`, with the site's `enabled` / `do_not_track`.
- [x] `vite.config.js` `analyticsTag`: every build gets the tag (`data-app`, `data-type`, `data-api-host`; app
  and type left out of a multi-tenant build). SSR head: `routes/analytics` `headTag`, added to `getHeadTags`.

### Phase 3 (Analytics settings page + routes) — BUILT 2026-12-01
- [x] Routes on `/_dms/apps/:app/analytics`, `/hub/analytics`, `/tenants/:tenant/analytics`: summary, top,
  settings, expose, unexpose, sync. Hub staff or `manage-themes` (D5).
- [x] `patterns/admin/pages/settings/analytics.jsx` + `analytics.theme.js`, registered in `settingsRegistry.js`
  (`path: 'analytics'`, order 15, `forTenant`). Cards: traffic, tracking, DataManager.

### Phase 4 (DataManager record, D1 / D6) — BUILT 2026-12-01
- [x] `routes/analytics/expose.js`: same database → a Postgres VIEW in the pgEnv's `analytics` schema; another
  database → a copy table appended in id order (`ON CONFLICT (id) DO NOTHING`), first copy at once, then
  hourly (`DMS_ANALYTICS_COPY_INTERVAL_MIN`). Only pgEnvs the app is attached to.
- [x] History import: `src/scripts/import-analytics-history.js` (D7), dry run by default, re-runnable.

### Phase 5 (cutover for MitigateNY and TransportNY) — IN PROGRESS
Done:
1. [x] dms-server deployed with the collector (live by 12-02); MitigateNY rebuilt with the new tracker on 12-03
   (both posts: the new table and view 1985). TransportNY was not rebuilt (its live build is from 11-30, old tag).
2. [x] Side-by-side, MitigateNY 12-04..12-07 (checked 12-08): the old view got 2,890 pageviews, the new table
   2,264 rows, ~22% fewer. Cause: EasyPrivacy's generic rule `/analytics/event$domain=~app.diagrams.net`
   (uBlock Origin, Brave, AdGuard) matches `/_dms/analytics/events` but not the old
   `/dama-admin/…/analytics/views/1985/events`. No collector drop path explains it.
   - Nearly every new row was flagged `unverified_host` (3,007 of 3,013): the hosts were never listed. The
     county sites are `<county>.hazardmitigation.ny.gov` since the ny.gov cutover, not `*.mitigateny.org`.
   - Two unflagged `localhost` rows reached the prod table on 12-07 (the dev-host drop depended on `NODE_ENV`).
3. [x] Owner's decisions (2026-12-08):
   - **Neutral collector path:** `/_dms/visits`, tested clear on EasyPrivacy, EasyList, uBlock Privacy and
     AdGuard Tracking. The tracker sends the last events before a page closes with `fetch` keepalive, not
     `sendBeacon` (`*$ping,third-party` blocks cross-site beacons). The old path still answers, for builds
     made before the rename.
   - **No TransportNY week:** MitigateNY's days showed the collector works; both sites cut over at once.
4. [x] Fixes (2026-12-08, built, tested, not committed):
   - Dev hosts are stored flagged `dev_host` on every server (`DMS_ANALYTICS_ALLOW_DEV_HOSTS=1` stores them
     unflagged); `NODE_ENV` plays no part.
   - Saving allowed hosts clears `unverified_host` on the rows those hosts already sent (`store.reverifyHosts`),
     so MitigateNY's days since 12-03 count once its hosts are listed.
   - The import skips an old row whose live twin is already in the table (same session, path and event within
     10 s, each live row used once). Without this, the side-by-side days would have been counted twice; with it,
     overlap visits that only the old collector saw (blocked from the new one) are still imported.
5. [x] Cutover code: the tracker's second post, the build's `data-legacy-host` / `data-pg-env` / `data-view-id`,
   the `VITE_ANALYTICS_PG_ENV` / `VIEW_ID` / `DOMAINS` values (targets.json tnyprod + mnyprod, `deploy-mnyprod`,
   `.env.example`), and the `data-types/analytics` collector (folder, `register-datatypes.js` line,
   `src/data-types.js` pages) are removed.

6. [x] Owner committed and pushed (dms 3a2b7484, dms-template 35ab8106) and deployed dms-server (17:08 UTC 12-08)
   and tnyprod (17:21 UTC). Checked 12-08: `/_dms/visits` answers, the old DataManager route answers 404 (both
   old views' last rows 17:10 / 16:45 UTC), transportny.org's tag carries only `data-app="npmrdsv5"
   data-type="dev2" data-api-host`, and the running server accepts its hosts (mercury's site list).
   **mnyprod did NOT publish:** the local `dist/` (12:16 EST) has the new tag, but Netlify still serves the 12-03
   build (`fwd=miss`, so not a cache). That build still posts to `/_dms/analytics/events`, which still answers,
   so MitigateNY keeps collecting, minus the blocked visitors, until `deploy-mnyprod` is re-run.
7. [x] MitigateNY hosts saved on prod (12-08): `hazardmitigation.ny.gov`, `*.hazardmitigation.ny.gov`,
   `mitigateny.org`, `*.mitigateny.org`. The re-verify cleared `unverified_host` on 1,782 rows (12-03..12-08).
8. [x] History imported on mercury (12-08, inside `dms-template-server`, `--db dms-mercury-3`):
   - MitigateNY, view 1985 → `dms_mitigat_ny_prod.analytics`: 246,695 rows written, 2,341 skipped as live twins.
     All-time since 2025-08-06: 156,706 clean pageviews, 93,030 flagged. Overlap days now match the old view's
     human counts (12-04 643 vs 644; 12-07 757 vs 750).
   - TransportNY, view 2539 → `dms_npmrdsv5.analytics`: 509,825 rows written (no live rows yet to twin).
   - The first `--apply` failed before writing anything: 5,000 rows × 24 columns = 120,000 parameters, over
     Postgres's 65,535 limit (the tests used `--batch 300`). Re-run with `--batch 2000`. Fixed since: inserts go in
     chunks of `floor(65535 / 24)` rows, and the test now applies 3,005 rows at the default batch. Not yet committed.

To do:
9. [x] `deploy-mnyprod` re-run (12-08, ~18:02 UTC): production serves the new tag (`/_dms/visits`). Import chunking fix built, not committed.
10. [ ] Owner: retire the avail-falcor route (`avail-falcor/dama/routes/data_types/analytics/`, found by its
   folder walk) and mark the two old DAMA sources archived (they stay readable).
11. [x] (Phase 6: `bot_stale`) A second crawler, unflagged in both tables: desktop Chrome **145** on Linux (current Chrome is 158), from
   `104.224.0.0/16` and `46.202.0.0/16`, no referrer, one page per session, ~250 rows a day (1,334 of the old view's
   1,625 Linux-desktop rows, 12-03..12-08). It is ~70% of MitigateNY's clean rows since 12-03. Needs a rule
   (owner to choose: a per-site "flag these networks" list in Settings, or a stale-browser-version flag).
12. [ ] After the mnyprod deploy: Windows/macOS visitors should rise to the old view's level (old 12-03..12-08:
   1,431 Windows desktop/laptop/tablet rows; new: 482). The gap was larger than 22% for real visitors, since
   crawlers reached both endpoints alike; a third of those visitors were on the NYS network (`161.11.0.0/16`).

### Phase 6 (bot column, stale-browser rule, Analytics page charts) — BUILT 2026-12-08, not committed
Owner, 2026-12-08: "a bot column and by default filter that traffic out of the analytics views, although
maybe show it in one graph or card"; "the main bar graph stacked by domain/subdomain, and a date range
selector, just back / forward given the time frame".
- [x] `bot` column (Postgres boolean / SQLite 0/1): true when any flag is a `bot_` reason. New tables get it
  in the DDL; older ones on first open (`table-resolver addAnalyticsBotColumn`: added once, then set from the
  stored flags in one UPDATE). The collector writes it; the history import writes it; DataManager sources get
  it (last column, so CREATE OR REPLACE VIEW works; copy tables gain it on the next run).
- [x] `bot_stale`: a plain Chrome / Edge more than 8 releases behind the newest Chrome in real use in the
  app's own last 30 days (highest major with ≥ 20 rows and ≥ 1% of Chrome rows; `store.newestChromeFor`,
  cached an hour). Never a hard-coded version. Chromium forks that report old numbers on purpose (Samsung
  Internet, in-app web views, Opera, …) are left out. Catches the Linux Chrome 145 crawler (newest 158).
- [x] `src/scripts/reclassify-analytics.js --app <app> [--db] [--apply]`: dry run by default; marks stored
  rows bot_stale, judging "newest" month by month (UTC), carried forward; re-runnable.
- [x] Reports: counts still leave every flagged row out; `summary.totals.bots`, `all_events` and
  `by_day[].bots` give the automated traffic; `?offset=N` steps the window back N windows (every report route).
- [x] Analytics page: the daily chart is stacked by host (the app's six busiest over the last year, so a host
  keeps its colour as the window steps; the rest are "other"), with a legend naming each host and its total;
  ‹ › step the window back and forward (forward stops at now); a new "automated traffic" card: bot rows, their
  share of all rows, other rows left out, a daily bot chart and the left-out reasons (moved from the traffic card).
  Colours: new tokens `--t-series-1..6` in `ui/defaultTheme.js`, light and dark (validated with the dataviz
  palette checker: passes both modes; three light colours are under 3:1 on the surface, hence the legend).
- [x] Copy batch fix: the hourly copy sent 5,000 rows × 28 columns in one INSERT (140,000 parameters, over
  Postgres's 65,535), so any copy of more than ~2,300 rows failed its first run. Now sized from the column count.
- Tests: `test:analytics` 20/20 on SQLite and on Docker Postgres (bot column, bot_stale, an older table gaining
  the column, the reclassify script month by month, bot counts, per-host days adding up, an earlier window);
  `test:pg:analytics` 13/13 (a 3,000+ row copy in several INSERTs, `bot` copied and imported); tracker end to
  end 18/18; production build exit 0; the page rendered in Chromium from canned data, light and dark, ‹ › clicked.
- [x] 2026-12-08, server deployed (image `9cf7413a` / dms `6df9bcd1`): reclassify applied on mercury, 15,048
  MitigateNY rows and 11,812 TransportNY rows flagged `bot_stale` (spot-checked: Chrome 81/99/133 on Windows with a
  new session per page, Linux Chrome 137 sending thousands of rows from a few sessions); `bot` agrees with the
  flags on every row; new crawler rows are flagged live (newest Chrome: MitigateNY 158, TransportNY 159).
- [x] **Bug found the same day: every pageview from the 12-08 builds was dropped.** DmsSite's `configure()` sent
  the site row's whole type (`prod:site`, from `dmsConfig.format.type`); the collector wants the instance
  (`prod`) and refused it. TransportNY lost everything from its 17:21 UTC build, MitigateNY from its ~18:02 UTC
  build (the old collector is gone, so those visits are not recoverable). Fixed both ends: the collector reads
  `prod:site` as `prod` (restores collection for the live builds as soon as the server is deployed), and DmsSite
  sends `getInstance(type)`. Test added. Not committed.
- [x] Imported history carried MitigateNY's dev and design sites (devmny.org, lhmpdesign2.devmny.org, …) as clean
  rows: the old collectors stored any host. The reclassify script (renamed `reclassify-analytics.js`) now also
  flags imported rows from hosts that don't belong to the app `unverified_host`, as the collector flags a live
  row; listing a host in Settings clears it again. Test added. Not committed; to run after the next deploy.

## Deviations from the plan (2026-12-01)

- **Legacy split mode: the shared `dms.analytics` table is created on first use too,** like the per-app
  ones, not by a create script plus migration. Nothing else reads it, and this keeps one code path, so
  `test:schema-drift` isn't involved. Checked by hand on a temp SQLite legacy database: two apps share
  the table and their counts stay apart.
- **The copy job is a dms-server timer, not a DAMA schedule.** DAMA schedules fire data-type workers;
  the analytics code is core, not a data type. The job's state is the copy table's own `max(id)`, so a
  restart or two runs at once still copy each row once. Last run and lag show on the Settings page.
- **Same-database exposures are a Postgres VIEW in the pgEnv's `analytics` schema,** not a view row
  pointing at `dms_<app>.analytics` itself. Deleting the source from the Datasets pages drops its table;
  this way it drops the view, never the app's rows.
- **The DataManager source type is `dms_analytics`,** not `analytics`, because dms-template maps
  `analytics` to the old collector's pages (its Setup page would describe the wrong collector).
- **Host checks replace the allowlist, with one fallback:** an app whose hosts nobody knows (none hosted
  here, none listed) still gets its rows, flagged `unverified_host`, so a new site isn't silently empty.
  A host known to belong to another app is dropped.
- **The tracker posts to the API host** (`data-api-host`), not the page's own origin, since sites on
  Netlify (MitigateNY today) never reach dms-server on their own host. The collector also answers on
  every hosted site's host.
- **No email in the exposure record:** the site row is public (every visitor's browser loads it), so
  `analytics_settings` holds nothing private. The DataManager source keeps the creator as `user_id`.
- **Day boundaries:** America/New_York on Postgres (`DMS_ANALYTICS_TZ`), UTC on SQLite.
- **(2026-12-08) The collector path is `/_dms/visits`,** not `/_dms/analytics/events`: a tracker blocklist rule
  matched the first path (Phase 5, step 3). The old path still answers.
- **(2026-12-08) Dev hosts are stored flagged `dev_host`** (decision D3, store bots flagged), not dropped on production.

## Files changed

**dms-server (`src/dms/packages/dms-server/`):**
- `src/db/table-resolver.js`: the analytics table resolver, DDL and ensure.
- New `src/routes/analytics/`: `index.js` (collector, Settings routes, `headTag`), `collect.js`, `hosts.js`,
  `store.js`, `expose.js`.
- `src/index.js`: the collector before the hosted sites; the Settings routes and the copy job beside
  `registerAppSettingsRoutes`; `headTag` in `getHeadTags`.
- New `src/scripts/import-analytics-history.js`.
- New `tests/test-analytics.js` (in `npm test`), `tests/test-analytics-pg.js` (`npm run test:pg:analytics`);
  `package.json` scripts; `tests/CLAUDE.md` rows.

**dms client (`src/dms/packages/dms/src/`):**
- `render/spa/dmsSiteFactory.jsx`: `configure()` in `onResolvedSiteData`.
- `patterns/admin/settingsRegistry.js`: the built-in Analytics page.
- New `patterns/admin/pages/settings/analytics.jsx`, `analytics.theme.js`.

**docs:** `src/dms/documentation/dms-server-env.md` (`DMS_ANALYTICS_*` rows), dms-template `.env.example`.

**dms-template:**
- `public/analytics.js` (rewritten), `vite.config.js` (`analyticsTag`).
- New `tests/analytics-tracker.browser.mjs` (end to end, Playwright).
- `data-types/analytics/` removed at the cutover (2026-12-08), with its `register-datatypes.js` line and
  `src/data-types.js` pages; `deploy/targets.json`, `package.json` (`deploy-mnyprod`) lose the `VITE_ANALYTICS_*` values.

## Testing checklist

- [x] SQLite (`npm run test:analytics`, 15/15): first pageview creates `analytics__<app>`; drops (unknown app,
  type it lacks, tracking off, another app's host, localhost on production, rate limit); stored flags;
  Settings routes 401/403/404, counts without flagged rows, top lists, settings validation; SSR head tag.
- [x] The same file on Docker Postgres (15/15), with `dms_<app>.analytics`.
- [x] Legacy split mode: shared table, apps kept apart (by hand, temp SQLite config).
- [x] Postgres DataManager (`npm run test:pg:analytics`, 12/12): same-database VIEW, live; another database →
  copy, each row once, flags carried, `syncAll` finds it, last run + lag reported; refusals (same pgEnv
  twice, a pgEnv the site doesn't use); removal leaves the app's rows; the history import (dry run writes
  nothing, flags `bot_viewport` / `dev_host` / `bot_ua` / `import_runaway`, a re-run writes 0).
- [x] Tracker end to end (`node tests/analytics-tracker.browser.mjs`, 18/18, real Chromium → real collector →
  SQLite): static tag, SSR head, multi-tenant `configure()` after waiting; one pageview per path; 500
  `replaceState` add none; referrer, popstate, click events; per-minute cap; pagehide beacon; text/plain
  with no preflight cross-origin; nothing from `navigator.webdriver` or a switched-off site; the cutover
  second post. (Headless Chromium's own "HeadlessChrome" user agent was stored `bot_ua`, as it should be.)
- [x] Production build (`vite build`, mitigat-ny-prod values): exit 0; `index.html` carries
  `data-app="mitigat-ny-prod" data-type="prod" data-api-host=… data-pg-env="hazmit_dama" data-view-id="1985"`;
  the Analytics page is its own chunk.
- [x] The real server boots with the wiring (spare port, SQLite): the collector answers before the hosted
  sites; `/_dms/apps/:app/analytics` answers 401 signed out.
- [x] The whole dms-server suite, file by file: 43 of 44 pass. `tests/test-config-dirs.js` fails at its last
  case ("opts.dirs replaces the env": `loadConfig(name, { dirs: [B] })` doesn't find the config); neither
  that test nor `db/config.js` is touched by this work. Because `npm test` stops at the first failure, it
  currently stops there, before the other files run.
- [x] Settings page in a running admin, signed in (2026-12-08, live on www.devmny.org/list/settings/analytics, MitigateNY's data, screenshot only): all routes 200; traffic card with the 30-day chart, top pages / referrers / hosts / devices / browsers and the left-out reasons; tracking card with the saved hosts; DataManager card with the pgEnv picker. Saving and Show in DataManager were not clicked.
- [ ] Two tenants on a multi-tenant server, each into its own table (covered by the app+type routing tests,
  not on a real hub).
- [x] Cutover comparison (MitigateNY, 12-04..12-07): the new table had ~22% fewer events than view 1985; the
  cause is a blocklist rule on the first path (Phase 5, step 2), fixed by the rename.
- [x] 2026-12-08 fixes: `npm run test:analytics` 17/17 and the same file on Docker Postgres 17/17
  — dev hosts flagged, listing hosts clears `unverified_host`, the old path still
  answers; `test:pg:analytics` 12/12 — the import skips live twins and imports the blocked visit; the tracker
  end to end 18/18 — every post to `/_dms/visits`, pagehide by fetch keepalive, a page with the old attributes
  posts once; production build exit 0, the tag carries only `data-app`, `data-type`, `data-api-host`.
- [ ] After the deploy: MitigateNY's daily counts on the new table, unflagged, close to view 1985's old numbers.
