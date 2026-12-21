# Observability E5: identified product events — what signed-in users do, active users, feature adoption

**Initiatives:** [plat_observability](../../../../../planning/initiatives/plat_observability.md) · **Status:** done: server and browser parts built and checked on the rig (12-20); the tracker change waits on amuro's review; D6 before a public client site · **Created by:** ssangdod@albany.edu · **Edited by:** ssangdod@albany.edu

**Project:** DMS library (dms-server) · **Topic:** dms-server · **Started:** 2026-12-19

## Objective

Answer the design's questions 1 and 2 (`observability-design.md`): **who uses DMS and what do they do with it**.
Per app: daily / weekly / monthly active users, which actions and features are used and by how many people,
and whether new users come back. All server-side first, at no cost to the client.

## Already decided

- **D3 (2026-12-14):** the user id goes on the new events only; reports stay per app and never join one person's
  activity across apps. `plat_web_analytics`'s pageviews stay anonymous.
- **D7 (2026-12-19):** rows with a user id are kept **90 days by default, configurable**. Anonymous totals built
  from them are kept **1 year**.
- **One switch (2026-12-15):** `DMS_TELEMETRY_USER_IDS=off` blanks every user id before it is held. An app can turn it
  off for itself, never on.
- **D6 (open):** client sites' privacy policies may need to mention identified events. It doesn't block building,
  but must be settled before E5 reaches a public client site.

## What exists

- Every row write goes through one decision (`routes/auth/index.js` `authorize` → `judge.js`) and then one
  `appendChangeLog` per row inside its transaction, with the user id (`dms.controller.js`, and `/sync/push`).
- The formats declare a vocabulary of **verbs** per row kind and which fields each governs, e.g. the page format:
  `create-page`, `edit-page`, `publish-page` (`sections` when `published` isn't `draft`), `edit-page-permissions`
  (`authPermissions`). The judge turns a write into the verbs it needs.
- `<app> Admin` writes skip the judge (`isAppAdmin` → allow), so "the verb the caller was granted" doesn't name
  admins' writes: most authors' writes.
- `change_log` is pruned to 30 days (`DMS_SYNC_COMPACT_DAYS`), so events can't be rebuilt from it later.
- The telemetry writer (E1) already supports aggregate tables keyed by `user_id` (blanked under the switch).

## Design

### 1. Table: `user_events` (aggregate, identified)

Key `app, user_id, event, kind` → `count`, per minute per process, like every E1 table. One row per user per event
per minute, not one per write: a bulk import of 100,000 dataset rows is one row with a count.

- `event`: what the write was (§2). `kind`: the row kind from the type string (`page`, `component`, `source`, `data`, …),
  a label only, never branched on.
- **Retention: `DMS_TELEMETRY_USER_ID_DAYS` (default 90).** No hourly rollup, since a rollup would keep the ids for a year.
  The same setting caps every other table that holds a user id (`error_samples`, 90 d today): a row with an id is
  never kept longer than it.

### 2. Server capture: what the write needed, named by the formats' verbs

- `authorize` already works out the write's keys and patch. A new helper next to the judge,
  **`verbsFor(rule, op, keys, patch, maps)`**, returns the verbs the format's rule **requires** for that write,
  whoever is asking. It is the judge's requirement step without the grants check. So an admin's publish and an
  editor's publish are both `publish-page`.
- `authorize` puts them on the decision (`needs`). The write routes pass them through `reqMeta`, which
  `appendChangeLog` already receives. Its `afterCommit` counts `user_events` once per judged row: **a write that
  rolls back isn't counted**, and a synced browser replaying the change isn't counted again.
- A kind with no rule, or a write that needs no named verb: `event` = the operation (`create` / `edit` / `delete`).
- **No type names in the core**: a new pattern's verbs become its events with no server change.
- Rows written by a cascade (a page delete removing its sections) aren't counted separately; only the row the caller
  asked to write is.
- **One event per write**: a requirement is any of its verbs, so it's named by the first; a write needing several
  is named by all of them joined (`edit-page+publish-page`: a publish that also changes `published`).
- Three non-row events, counted where they happen:
  - `sign-in` at the password login.
  - `session` at a token renewal (`POST /auth`): the client renews its token on each load, so readers who never
    write count as active. Its project is the app (`PROJECT_NAME` is the app on the client).
  - `upload` at the DMS file upload route (uploads aren't row writes).

### 3. Daily totals (anonymous, 1 year)

A step of the telemetry job (`jobs.js`, same lease), once per closed UTC day (job_state `usage:day`), reading
`user_events`:

| Table | Grain | Holds |
|---|---|---|
| `usage_daily` | day × app × event × kind | events, distinct users |
| `active_users_daily` | day × app | DAU; WAU and MAU (distinct users over the 7 / 30 days ending that day); new users |
| `cohorts_weekly` | cohort week × app × week offset (0–12) | users of that cohort active in that week |

- Distinct users can't be added up afterwards, so they're counted at each day's close while the ids exist.
- **"New" means not seen in the last 90 days** (or whatever the id period is). A user who comes back after a longer
  break counts as new. Cohort rows are rebuilt daily while their week is inside the id period, then frozen. That
  gives 12-week retention curves (D-E5-3).
- These tables have no user id; with very few users in an app, a total can still point to one person, so reads
  stay `all-sites` for now (D-E5-2).

### 4. Reads

`GET /dms-admin/_telemetry/usage?app=&days=` (`all-sites`): active users per day, events per day by event, top
events by users, cohort curves. E6 (the Ops page) shows them. Names (a join to the auth DB) only for `all-sites`.

### 5. Client part (built 2026-12-20; amuro to review the tracker diff)

The session-to-user link (`session_links`, a `links: true` table) for pageviews and UI actions of signed-in users.

**Changed from the plan: the server links the session, the browser never names the user.** The plan had DmsSite pass
`user_id` to the tracker's `configure()` and the public collector store it. Anyone can post to the collector, so that
would let any page claim to be any user. Instead the auth pattern sends the tracker's session id
(`dmsAnalytics.session()`) as `analytics_session` with the password sign-in (`POST /login`) and each token renewal
(`POST /auth`: on every load and hourly), and the auth server links it to the user it just verified
(`usage.link`). The tracker sends no user id and the collector gets none to drop. Sign-out calls
`dmsAnalytics.reset()`, so the next pageviews start a new session.

- Once per app, session and user per process an hour (a renewal on every load would repeat it). Session ids are
  checked (`[\w-]{8,64}`); a missing or bad one links nothing.
- Kept for the id period, like every table with a user id; `DMS_TELEMETRY_USER_IDS=off` stores nothing (E1's rule).
- Reading: join `session_links.session_id` with the app's analytics table (both in the DMS database). No report reads
  it yet: the `/usage` report and the Ops page show server events.
- Gaps: a session the tracker starts after 30 idle minutes, in a tab that stays open, is linked at the next hourly
  renewal; OAuth and device sign-ins link at the next page load. Other sign-in paths don't send the session.

## Decisions for the owner

- [x] **D-E5-1 · Event names.** → **(a) the formats' verbs** (owner, 2026-12-19); Alex to be told about `verbsFor`. (a) **the verbs the formats declare** (`publish-page`, `create-page`,
  `edit-source-data` …), via `verbsFor` in `routes/auth`; data-driven, names "publish" with no type knowledge; a
  small change in the auth module Alex owns, so tell him. (b) operation × row kind (`create page`, `edit component`)
  with no auth change, but "publish" isn't visible (it's an edit of a page).
- [x] **D-E5-2 · Who sees usage reports in E5.** → **(a) `all-sites` only** (owner, 2026-12-19). (a) `all-sites` only, names included; app-facing reports later,
  with E6 or after. (b) also each app's own admins, totals only, no names.
- [x] **D-E5-3 · Cohorts longer than 12 weeks.** → **(a) 12-week curves** (owner, 2026-12-19). (a) no: 12-week curves, consistent with D7. (b) keep one
  identified row per user per app (`first_seen`) for as long as the user stays active, deleted after the id period
  of inactivity: long cohorts and a true "new user", but an identified row older than 90 days.

## Implementation (server part, 2026-12-19)

Built as designed, with three changes found while building:
- **One event per write**, named by its needed verbs joined with `+` (above). The first cut named every verb of
  every requirement, which counted each component write as both `edit-page` and `publish-page`.
- **`session`** added (token renewals), so active users include readers.
- **The id-period cap also covers hourly rollups** of a table keyed by `user_id`: the rollup keeps the key.
  `test-telemetry.js`'s fixture table is one, and its retention case now expects 90 days there.

Tests: `test-telemetry-usage` 8/8 on SQLite and on Postgres (Docker). Regression, all passing: the other telemetry
suites, graph, workflow, controller, auth (vocabulary, reach, creator, all-sites, field reads, access, grantees,
summary), the delete, parent-id, sweep, change-history and transaction suites, formats, storage, theme drafts,
static releases, file intake, push, device login, passwords. `test-sync` has one failure that predates this work
(its source check still looks for `setNotifyChange(notifyChange)`; 76a2a5ed made it `notifyAll`).

**Tell Alex**: `routes/auth/judge.js` gained `verbsFor`, and `authorize` puts `needs` on every write decision
(`routes/auth/index.js` `mark`). It doesn't change any allow / deny.

**`needs` only with usage on** (after the real-data run): `authorize` works out a write's verbs only while usage is
recorded (`usage.on()`), so `DMS_TELEMETRY_USAGE=off` costs nothing on the write path.

## Real-data run (2026-12-19)

**Rig.** The E2 rig (`claude-perf-pg`, garage's 2026-12-16 backups: MitigateNY 4 GB, `npmrdsv5`, the hub, the auth
database). A scratch copy of dms-server (this code, `NODE_ENV=production`, only two rig configs, per-app split, auth
in log mode as the server defaults). Two rig users added to the scratch auth database: an editor in `Albany County
HMP Admin` (edit / create / publish on the `mitigateny_albany` pattern, a real grant) and one in `AVAIL`. Writes went
through `/graph` and `/sync/push` from a script (the dms CLI fails in this checkout: its installed `@availabs/dms` is
older than the CLI and lacks `patterns/static_app/appFiles.js`).

**Counted, as `telemetry.user_events` and `/usage` show them:**

| Done | Counted |
|---|---|
| editor: title edit on an Albany page | `edit-page` |
| editor: the same save again | nothing (no change) |
| editor: `published` set | `publish-page` |
| editor: title and `published` in one save | `edit-page+publish-page` |
| editor: create a page, then delete it | `create-page`, `edit-page` |
| editor: two `/sync/push` edits (sync mode) | `edit-page` twice, once each |
| AVAIL user: an MNY edit | `edit-page` under `mitigat-ny-prod` |
| AVAIL user, editor: TransportNY edits | `edit-page` under `npmrdsv5` only (multi-tenant) |
| two sign-ins; three token renewals | `sign-in` ×2; `session` ×3, each under the project renewed |

- The editor's TransportNY edit was a would-deny (no grant there). In log mode the write goes through, so it is
  counted: it happened. Under `enforce` it is refused and counts nothing.
- `/usage` refuses a user without `all-sites` (correct: no default holder). Granted on the scratch site with
  `scripts/grant-all-sites.js`, it answered after the grants cache's 30 s, with the six events, distinct users and
  both users' emails from the auth database. `active` and `cohorts` stay empty until a UTC day closes (the unit
  tests cover them).
- **SSR mode: not run** (no SSR build on this machine; the E2/E3 SSR run is pending for the same reason). By the
  code: the SSR render reads the session cookie through `createSessionResolver` and never calls the renewal
  handler, so a server-rendered page counts nothing; the hydrated client renews once on load and at most hourly
  after (`patterns/auth/providers.jsx`), as in SPA mode. One `session` per load in both modes, no double count.

**Budget (D4: ≤ 0.1 ms p99 per request).** In-process, on 400 real MitigateNY pages and components with their
real grants and rules, four patches each (title, `published`, both, `sections`), the editor as the user, cached
snapshots (so the timing is the guard's work, not the database's):

| | p50 | p99 | mean |
|---|---|---|---|
| `authorize`, usage on | 12.1 µs | 20.6 µs | 12.7 µs |
| `authorize`, usage off | 9.3 µs | 16.1 µs | 9.6 µs |
| the added steps alone (rule + maps, `verbsFor`, `note`, `commit`), 8,000 | 3.6 µs | 7.1 µs | (max 0.4 ms, once) |

About 3 µs per write, 14 times under the budget. A real write took 135 to 270 ms end to end, almost all database.
Names over that set: `edit-page` 7,430, `publish-page` 380, `edit-page+publish-page` 190.

Left:
- ~~SSR mode on a real SSR build (with E2/E3's).~~ Done 12-19 (Testing Checklist).
- No test drives a real rollback, `upload`, or `/sync/push`, `sign-in` and `session` through their routes in the
  suite; the last three were checked live above.
- ~~The client part (amuro).~~ Built 12-20 (§5); amuro to review the tracker diff. D6 before a public client site.

## Files Requiring Changes

- [x] `packages/dms-server/src/telemetry/usage.js`: new; the table, `record()`, the daily totals, the reads
- [x] `packages/dms-server/src/routes/auth/judge.js` (+ `index.js`): `verbsFor`; `needs` on the decision
- [x] `packages/dms-server/src/routes/dms/dms.controller.js`, `routes/sync/sync.js`: count in `afterCommit`
- [x] the login handler, token renewal and the DMS file upload route: `sign-in`, `session`, `upload`
- [x] `packages/dms-server/src/telemetry/jobs.js`: daily totals step; `DMS_TELEMETRY_USER_ID_DAYS` on identified tables
- [x] `packages/dms-server/src/telemetry/routes.js`: `/usage`
- [x] `packages/dms-server/tests/test-telemetry-usage.js` (Postgres through `DMS_TEST_DB`; no `-pg.js`); docs (`telemetry.md`, `dms-server-env.md`, `tests/CLAUDE.md`)
- [x] Browser part (12-20): `telemetry/usage.js` (`session_links`, `link`), `auth/handlers/auth.js` (login and renewal link
  the session), `patterns/auth/api.js` + `pages/authLogin.jsx` (send `analytics_session`), `pages/authLogout.jsx`
  (`reset`), dms-template `public/analytics.js` (`session()`, `reset()`). Not tested through the UI sign-in form: the
  rig runs signed in by token, so the renewal path was checked live and the sign-in path by the code

## Testing Checklist

- [x] An editor's and an app Admin's publish both count as `publish-page`; an edit as `edit-page`; a create, a delete
- [ ] A rolled-back write isn't counted (by reading only: `commit` runs in `afterCommit`)
- [x] A `/sync/push` write counts once (live, on the rig)
- [x] Noted but not committed isn't counted; committed counts once; an unchanged edit isn't a write
- [ ] A bulk dataset import is one row per user per minute (by the E1 writer's design; not tested here)
- [x] `DMS_TELEMETRY_USER_IDS=off`: counts kept, no ids
- [x] `user_events` and `error_samples` pruned at `DMS_TELEMETRY_USER_ID_DAYS`
- [x] Daily totals: DAU / WAU / MAU and distinct users per event against hand-counted values; idempotent rerun;
  cohorts
- [x] Per app only; `/usage` all-sites only
- [x] Budget on the write path: ~3 µs a write, p99 7 µs (rig bench)
- [x] Multi-tenant and sync modes on a real-data restore
- [x] SSR mode on a real SSR build (by the code: nothing counted by the render; the client renews once per load).
  12-19, an SSR build of this tree (`deploy/build_ssr.mjs` into a scratch folder, `NODE_ENV=production DMS_SSR=1`, API baked as `api.localhost`, production hosts blocked): 20 signed-in server renders (cookie) counted nothing; one
  hydrated load per host renewed once (`POST /auth`) and counted one `session` under that host's app
- [x] Session links (§5): `test-telemetry-usage` (once an hour, bad ids refused, nothing with user ids off). On the
  rig (12-20, the Vite dev client, signed in by token): each load's renewal sent the tracker's session id, and
  `telemetry.session_links` held one row per session, all for the signed-in user (1506), none for the anonymous ones
- [x] SQLite + Postgres
