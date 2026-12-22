# Observability E4: error tracking — server exceptions, failed Falcor routes, client errors

**Initiatives:** [plat_observability](../../../../../planning/initiatives/plat_observability.md) (primary), [mny_its_security_remediation](../../../../../planning/initiatives/mny_its_security_remediation.md) · **Status:** done: server and browser parts built and checked on the rig (12-20); the tracker change waits on amuro's review · **Created by:** ssangdod@albany.edu · **Edited by:** ssangdod@albany.edu

**Project:** DMS library (dms-server, the tracker) · **Topic:** dms-server · **Started:** 2026-12-18

## Objective

Answer the error half of **"how are the servers holding up?"** (and what breaks in users' browsers): every error
grouped into one row per **fingerprint**, with how often it happens, on which app, route and release, when it was
first and last seen, and a sample (message, stack, route, user) to debug it from. Sentry / Datadog Error Tracking,
in DMS's own `telemetry` tables. E2 counts 5xx responses; E4 says *what* failed.

Rules as for every task (`observability-design.md`): nothing on the request path but O(1) counting; the client
tracker stays within its budget (≤ 6 KB gz total, ≤ 1% p75 LCP/INP); reports per app; user ids only under
`DMS_TELEMETRY_USER_IDS`.

## What exists today

| Source | Today | Gap |
|---|---|---|
| Uncaught exception / unhandled rejection | `utils/process-safety.js` logs it (first, every 10th, every 100th) and keeps the process up; a `logEntry` hook gets each one | not stored, not counted per kind |
| Failed Falcor route | becomes a `$error` path value in a **200** response (`falcor-router errorToPathValue`); E3's `falcor_metrics.errors` counts it by route; the stack goes to the console | no message, no stack, no grouping |
| Express `next(err)` | Express's default handler: 500 + console | not grouped; E2 counts the 5xx |
| A route that catches and answers `res.status(500).json({ error })` itself | E2 counts the 5xx | no error object reaches anything shared |
| SSR render failure | `render/ssr2/express/setup.mjs` logs and calls `next(error)` | as `next(err)` |
| Browser: `window.onerror`, unhandled rejections, a React render error | nothing. Only two local error boundaries exist (`SectionIslands.jsx`, `sideNavEditor.jsx`); a render error elsewhere blanks the page | everything |

Production client builds emit **no source maps**, so a browser stack is minified: `a.js:1:48213`.

## Design

### 1. Tables (through the E1 writer)

- **`error_metrics`** (aggregate, retention 90 d raw / 1 y hourly): key `app`, `source` (`server` | `falcor` |
  `ssr` | `client`), `kind` (`uncaughtException`, `unhandledRejection`, `route`, `express`, `onerror`,
  `rejection`, `render`), `fingerprint`, `release`; measure `count`. First / last seen = min / max minute over a
  fingerprint's rows; the trend is the minute series.
- **`error_samples`** (append, retention 90 d): one row per fingerprint per process per minute at most (later ones
  only counted): `app`, `source`, `kind`, `fingerprint`, `release`, `type` (`TypeError`), `message` (scrubbed, ≤ 500
  chars), `stack` (scrubbed, ≤ 4 KB, ≤ 30 frames), `route` (the request's route template / page path, never a raw
  URL with a query), `user_id` (blanked by `DMS_TELEMETRY_USER_IDS=off`), `browser` (client: family + major
  version only, never the full user agent). Capped by the writer's per-table append cap per minute.

### 2. Fingerprint

Sentry's grouping, simplified: `type` + the **normalized message** (numbers, hex ids, UUIDs, quoted strings,
emails and URLs made `?`) + the **top 3 in-app frames** as `file:function` (no line or column: they change with
every edit; frames from `node_modules` and Node internals skipped). Hashed to 16 hex characters; the readable
form is the sample. Cached per stack string (an error loop costs one hash).

Client stacks are minified, so a client fingerprint uses the message and the frames' **file names without their
content hash** (`index-3f9a.js` → `index.js`) and function names when the bundle kept them: errors group within a
build and mostly across builds; exact frames need source maps (D-E4-4).

### 3. Server capture

- `process-safety.js`: its `logEntry` hook also records the fault (kind `uncaughtException` / `unhandledRejection`).
- `telemetry/falcor.js` (E3's wrapper already holds the error): records it with the route pattern as `route`.
  A JSON Graph error a route *returns* on purpose (a `$error` value for "not found") is not an exception and is not
  recorded; only a throw or rejection is.
- An Express error middleware, mounted last in `src/index.js`, records `next(err)` (including SSR's), then hands
  the error on unchanged (`next(err)`), so responses don't change.
- The request's context (E3's AsyncLocalStorage store) gives `app`, `route` and `user_id`.
- Release: the server's `package.json` version plus the git commit when known (`DMS_RELEASE`, else
  `git rev-parse --short HEAD` once at start, else the version alone).
- Routes that answer 500 themselves stay counted by E2 only. A helper `telemetry.error(err, { kind })` is exported
  for code that wants to record what it swallows; existing routes aren't rewritten in this task.

### 4. Client capture (depends on D-E4-1)

In the tracker (`public/analytics.js`), off the critical path like everything else in it:
- `window.addEventListener('error')` and `('unhandledrejection')`; a React error boundary around the page content in
  DmsSite (D-E4-3) calling `window.dmsAnalytics.error(err, { kind: 'render' })`.
- Per page load at most 10 errors and at most 1 of each fingerprint (computed in the browser with the same rules);
  queued and sent with the next pageview batch (idle or page hidden), never one request per error.
- Errors from other origins (browser extensions, third-party scripts: `Script error.` with no stack) are dropped.
- Release = the build id (`deploy-info.json`, already served with each hosted build; `X-Site-Build`).
- Collector: the analytics collector (`routes/analytics/collect.js`) accepts an `errors` array beside the events,
  with its existing drops (unknown app, another app's host, rate limit) and a per-IP error cap; rows go to the
  telemetry tables, not the analytics table.
- Budget: the addition must stay under ~1.5 KB gz (the tracker is 4.2 KB gz of its 6 KB).

### 5. Scrubbing (D-E4-2)

Messages and stacks can carry data (a value in a failed query's message, an email in a validation error, a token in
a URL). Before a sample is held: emails, bearer / JWT-looking tokens, long digit runs and URL query strings are
replaced; message ≤ 500 chars, stack ≤ 4 KB. Parameter values are never attached (E3's rule).

### 6. Reads

`read.js`: `topErrors(db, { from, to, app?, source?, release? })` → fingerprint, source, kind, count, first_seen,
last_seen, releases, the latest sample; `errorSeries(fingerprint)`; `errorSamples(fingerprint)`. Health route:
`section=errors`. An app's own errors are readable by that app's admins later (E6 decides the page); for now the
all-sites route only.

## Decisions for the owner

- [x] **D-E4-1 · Client errors through amuro's tracker and collector?** → **(a) server capture now, the client part once amuro agrees** (owner, 2026-12-18); **then (b): build it now and ask amuro to review the diff** (owner, 2026-12-20: "Do them"). The initiative says to coordinate before
  changing `public/analytics.js` or `routes/analytics/`. Options: (a) build server capture now and the client part
  once amuro agrees; (b) build both now and ask amuro to review the tracker diff; (c) a separate small error script
  and endpoint, leaving the analytics files alone (a second script tag and request path to maintain).
- [x] **D-E4-2 · Keep scrubbed samples for 90 days, with the user id?** → **yes, scrubbed, user id under the switch** (owner, 2026-12-18). Proposed: yes, scrubbed as in §5, user id
  under `DMS_TELEMETRY_USER_IDS` like every other table. The alternative is counts and stacks only (no message,
  no user), which makes many errors hard to debug.
- [x] **D-E4-3 · A page-level React error boundary in DmsSite.** → **(a) capture and show a small failure message**; built with the client part (owner, 2026-12-18). Today a render error blanks the whole page. A
  boundary is needed to *capture* render errors; it also changes what a user sees. Options: (a) capture and show a
  small "this part of the page failed to load" message in place of the page content; (b) capture and rethrow, so
  users see what they see today.
- [x] **D-E4-4 · Source maps.** → **not in E4** (owner, 2026-12-18). Without them client stacks stay minified (grouping by message + file still works).
  Generating hidden source maps (`build.sourcemap: 'hidden'`, kept on the server, never linked from the bundle)
  would let the server show real file / line in samples. Proposed: not in E4; a later bonus once client errors show
  whether it's needed.

## Implementation (server part, 2026-12-18)

Built and tested: `test-telemetry-errors` 12/12 on SQLite and Postgres; telemetry, telemetry-http, telemetry-db,
graph, workflow, controller and falcor-response-limit pass. Live on the real-data rig: four failing UDA routes
grouped under one fingerprint with app and route pattern, the release recorded (version alone: no git checkout
there). **The client part waits for amuro** (D-E4-1): the tracker, the collector and the page error boundary
(D-E4-3).

**Deviations:**
1. The fingerprint cache has two levels: a stack's frame lines → its in-app frames, then type + normalized message +
   frames → fingerprint. Keyed on the whole stack it missed on every occurrence of an error loop, because a stack's
   first line repeats the message and its id.
2. Recording costs about 5 µs per error on top of formatting `err.stack` (another 5 µs, paid by anything that logs
   it). The 20,000-error loop in the test takes about 10 µs per error in all. Errors aren't per-request work, so the
   D4 per-request budget doesn't apply; an error loop's cost is bounded and one sample a minute is kept.
3. An Express error with a 4xx status (body-parser's 400 for a malformed body, seen on the live check) is the
   client's and isn't recorded; E2 counts the response.
4. **E2 fix:** once a route passes an error to `next()`, Express resets `req.params`, so a 500 from an `/:app/...`
   route lost its app in `http_metrics` too. `telemetry/http.js appOf` now reads `:app` from the path against the
   matched template (only for templates naming `:app`).
5. SSR failures: kind `ssr` when the error comes from the SSR mount (`req.telemetryRoute.kind === 'ssr'` with no
   Express route), route `[ssr]`. A per-page SSR route isn't known at that point.
6. `process-safety.js` gained an `onFault(kind, err)` option, called before any exit; a recorder that throws can't
   turn a fault into a second one.
7. No `user_id` index or join: samples hold the numeric id only (D-E4-2); names come from the auth DB when a page
   shows them (E6).

## Implementation (browser part, 2026-12-20)

Built as designed, with these changes:
1. **The page boundary (D-E4-3) is React Router's own.** Every route already has an error element (the patterns'
   error pages, `RootErrorBoundary` elsewhere), so a render error in a route shows the pattern's "something went wrong"
   page, not a blank one; the line in "What exists today" was out of date. Capture is `RouterProvider`'s `onError`
   (React Router 8), passed through DmsSite's auth provider: render, loader and action errors, once each, with the
   route pattern (`kind` `render` or `route`). A 4xx response a loader throws on purpose isn't sent. An error outside
   the router reaches the window's `error` event, which the tracker listens to; no second boundary was added.
2. **The server fingerprints browser errors, not the browser.** The tracker keeps one per type and message a page
   load (a cheap key) and sends type, message and stack; `errors.js clientFrames` makes the frames (Chrome and
   Firefox formats, file name without its build hash, function name, extension and tracker frames skipped). The
   rules stay in one place and the tracker stays small.
3. **Release:** `vite.config.js` puts `data-release` on the tracker tag at build: `VITE_DMS_RELEASE`, else
   `<template commit>+<dms commit>` (what `deploy-info.json` names), else the build time. A dev server has none.
4. **The collector also drops** a crawler's user agent (Playwright's headless Chrome included), a developer's host
   unless `DMS_ANALYTICS_ALLOW_DEV_HOSTS=1`, and more than 30 a minute per IP. Errors can come alone (`events: []`).
5. **New-error alerts (E8) leave browser errors out**: any visitor's page can send one, with its own text, which
   would land in the ops mail. They are read on the Ops page, where a client sample shows its browser.
6. `error_samples` gained `browser` (family + major version); the writer adds the column to an existing table.
7. **SSR and hydration:** a failure in the server render is recorded by the server (`ssr`); if the hydrated page
   then fails too, that is a second failure, recorded as `client`. Nothing records one failure twice.

**Size:** the tracker went from 4.17 to 5.23 KB gzipped (+1.06 KB, under the 1.5 KB budget; total under 6 KB). All
of it runs only when an error happens or a batch is sent. The `perf/` on/off run was not done: no new work runs on a
page that has no errors.

**Checked on the rig** (12-20, the E5 rig: MitigateNY restore, this server code, the Vite dev client): an uncaught
error, an unhandled rejection, a failed data load (Falcor's rejection) and a render error (the page view made to throw
by rewriting its module in the browser only) each reached `error_metrics` / `error_samples` as `client` with the
scrubbed message (`[email]`, `[n]`), route (`/*` from React Router for the render error), `Chrome 151` and no user; an
extension error, a cross-origin `Script error.` and a repeat were not sent; the page showed the pattern's error page;
the Ops page lists them as `client · onerror / rejection / render` and opens their samples. The build's tag carried
`data-release="0a863768+10f07f1a"`. Tests: `test-telemetry-errors` 14/14, `test-analytics` 23/23,
`test-telemetry-alerts` 13/13, on SQLite and Postgres.

## Files Requiring Changes

- [x] `packages/dms-server/src/telemetry/errors.js`: new; tables, fingerprint, scrub, `record`, `error()` helper
- [x] `packages/dms-server/src/utils/process-safety.js` / `src/index.js`: the fault hook; the last error middleware
- [x] `packages/dms-server/src/telemetry/falcor.js`: record route throws
- [x] `packages/dms-server/src/telemetry/read.js`, `routes.js`: `topErrors`, `errorSamples`, `section=errors`
- [x] Client: dms-template `public/analytics.js` (`error`, listeners, `errors` in the batch) and `vite.config.js`
  (`data-release`); `routes/analytics/index.js` + `collect.js` (`errors`, `collectErrors`); `telemetry/errors.js`
  (`recordClient`, `clientFrames`, `browser`); `render/spa/dmsSiteFactory.jsx` (`onError`); `telemetry/alerts.js`
  (server groups only); the Ops page's sample line. **amuro to review the tracker and collector diff.**
- [x] Tests: `tests/test-telemetry-errors.js` (+ `-pg`) (the tracker size check comes with the client part); docs: `telemetry.md`,
  `dms-server-env.md` (`DMS_TELEMETRY_ERRORS`, `DMS_RELEASE`), `tests/CLAUDE.md`

## Testing Checklist

- [x] Fingerprints: the same error from two requests with different ids / values groups; a different call site
  doesn't; line changes don't split a group; node_modules frames ignored
- [x] Server: an uncaught exception, an unhandled rejection, a Falcor route throw (the response unchanged), a
  `next(err)`, an SSR failure each recorded once with app, route, release; a returned `$error` value isn't
- [x] Samples: one per fingerprint per minute, the rest counted; scrubbing (email, token, digits, query string);
  size caps; no user id with `DMS_TELEMETRY_USER_IDS=off`
- [x] An error loop (10,000 throws a second) stays within budget and bounded memory
- [x] Client: onerror / rejection / render captured, per-page caps, cross-origin `Script error.` and extension errors
  dropped, batched with pageviews; collector drops as for visits; tracker size within budget (+1.06 KB gz). The
  `perf/` on/off run not done (nothing new runs on a page without errors)
- [x] Multi-tenant: errors attributed to the request's app (server: from the request; browser: the app the tracker is
  configured with, which DmsSite sets to the tenant's: by the code, not run on a tenant host); SSR and hydration don't double-count one failure (deviation 7)
- [x] `change_log` untouched; `DMS_TELEMETRY_ERRORS=off`
