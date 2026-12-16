# Publishing to the hub: sign up, get a tenant, publish and roll back a static app from a terminal or an agent

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) (primary), [tes_self_service_signup](../../../../../planning/initiatives/tes_self_service_signup.md) · **Status:** done (P1–P7, 2026-12-14; follow-ups listed) · **Created by:** amuro@albany.edu · **Edited by:** amuro@albany.edu

## Goal

Stage 6 of the [master plan](../../../../../planning/shared/agent-built-apps-master-plan.md). A stranger:

1. signs up on a multi-tenant DMS server (the hub) and gets a tenant, in a browser, with no help from the lab;
2. signs their terminal or their agent in to that tenant;
3. publishes a `static_app` from a folder (`dms publish`) or from an agent (MCP), gets a URL that a signed-out
   visitor can open;
4. publishes again (a new version) and rolls back.

Exit (master plan): a new account publishes a static app from a terminal and updates it, with no help from the lab.
Here that is run against a local multi-tenant server on `*.localhost`; putting it on the real hub is a deploy, which
is the owner's (see "What done means" in `planning/planning-rules.md`).

Owner's direction (2026-12-14): "lets build the full task for the phase 6 publishing to the hub then build it".

## What exists today (read from code 2026-12-14)

- **Tenants.** A tenant is a `{instance}|{slug}:tenant` row in the hub app plus a `tenants: [{ref,id}]` entry on
  the hub's site row; the tenant's own site is `app=<slug>`. App, auth project and subdomain share the slug.
  Host to app: `utils/subdomain.js` `resolveHost`, `routes/appSettings/store.js` `appForHost`.
- **Sign-up runs in the browser** (`patterns/auth/pages/authSignup.jsx:63-186`): `POST /init/setup` (anonymous, no
  password rule, no rate limit), then anonymous `dms.data.create/edit` of the tenant row, the hub's `tenants` array
  (read-modify-write: two sign-ups at once can lose one), the tenant site and its patterns. **This works only because
  the hub runs in `log` auth mode**; under `enforce` it fails, and in `log` anyone can write the hub's rows. There
  is no server endpoint that creates a tenant (`tenant-signup-production-readiness.md` Phase 1, never built).
- **Tokens** carry a project; a tenant's rights come from `<slug> Admin`. `dms login` and the MCP OAuth flow both
  bind a token to the app named in the request. Bare `/mcp` means `DMS_APP` (the hub), even on a tenant's host.
- **Static apps have no versions.** Files are live rows; `dms app push` edits them one at a time, so a failed push
  leaves a half-updated app, and there is nothing to roll back to.
- **One content origin per server** (`DMS_APP_CONTENT_ORIGIN` or the request host on `DMS_APP_CONTENT_PORT`), so
  every app on a hub shares browser storage with every other. The hub sets neither variable.
- **Themes:** a tenant admin can already publish a theme plugin for their own site (`manage-themes`); names are
  first-come across the server.
- **Mail:** nodemailer on `SMTP_*`; with no `SMTP_HOST`, `sendEmail` returns `false`. The hub has no mail keys.

## Decisions (agent's defaults, 2026-12-14; the owner can overturn any)

- **D1. Sign-up is one server endpoint.** `POST /tenants/signup` creates the account (or uses a signed-in existing
  account), the project and groups, the tenant row, the hub's `tenants` entry, the tenant site and its patterns,
  in that order, inside one serialized step so concurrent sign-ups can't lose each other. The browser form calls
  it; nothing in sign-up relies on anonymous `dms.data` writes, so a hub can run in `enforce`.
- **D2. Sign-up stays in the browser.** The CLI and MCP don't create accounts: `dms signup` and the MCP's
  `hub_signup_link` print the hub's sign-up page. The person fills it in.
- **D3. Hardening built now:** a password rule (at least 10 characters, server and client); a persistent per-IP
  and per-email limit on sign-ups; the reserved-name list expanded; `/init/setup` refuses to create a new project
  on a multi-tenant server once the hub is set up (sign-up goes through D1). Email verification: if mail is set
  up, publishing is held until the address is verified; with no mail, the tenant is marked unverified and works
  (the hub has no mail today). No CAPTCHA (it needs a third-party service; owner's call).
- **D4. Static app releases.** Publishing makes an immutable, numbered release: file content is stored once per
  SHA-256 as immutable blob rows, and a release row maps paths to blobs. The pattern row points at its live
  release; publishing and rollback each change that one pointer. Visitors get the live release; editors can
  preview the working files. An app that has never been published keeps today's behaviour (working files are
  live), so local development is unchanged.
- **D5. One content origin per app** when `DMS_APP_CONTENT_ORIGIN` is a template, e.g.
  `https://{app}--{instance}.usercontent.example.org`; the server routes such a host to that app and refuses other
  apps' paths on it. Locally `http://{app}--{instance}.localhost:<port>` works with no DNS. The real domain is
  the owner's decision (already listed on the initiative); a separate registrable domain is recommended.
- **D6. `/mcp` on a tenant's host means that tenant**, not the hub, when the URL names no app.
- **Out of scope:** React plugins from strangers (the browser half of isolation is open); custom domains; billing
  and quotas; theme-name namespacing (noted as a follow-up).

## Phases

- [x] **P1. Server sign-up (D1, D3).** `POST /tenants/signup`, the serialized hub-row update, password rule,
  persistent limits, reserved names, `/init/setup` restriction, the verification flag and its gate.
  `authSignup.jsx` calls the endpoint. Tests in `packages/dms-server/tests/`, under `enforce`.
  **Done 2026-12-14**, with these deviations:
  - The endpoint makes the account, the project and groups, the tenant's **site row**, the tenant row and the hub
    entry. The site's **patterns** (auth, admin, the template's) are written by the sign-up page right after,
    **as the new admin** with the token the endpoint returns (`sendTokenWith(falcorGraph(...), token)`), not by
    the server: templates live in the theme (client code) and a pattern row is stamped from the client registry,
    which dms-server cannot read; building auth/admin rows server-side would name pattern types in the core
    (`src/dms/CLAUDE.md`, "DMS interprets data"). Those writes are the owner's own, so nothing in sign-up is an
    anonymous write. An interrupted page leaves a site with an account and no patterns (logged, not undone).
  - The tenant site row gets `authPermissions` = the new site's defaults and the hub site row's stamped
    `authRules` (one client bundle serves both).
  - Existing accounts: by password, or by the caller's token (no password). Hub staff (`manage-tenants`) may sign
    someone else up (the Tenants list, `tenantList.jsx`, now calls the endpoint) and get no token for them; an
    existing account needs no password from staff. The Tenants list still writes the patterns with the staff
    session, as before (works in `log`; under `enforce` staff need grants on the new site: not addressed).
  - A taken name is checked against tenant rows, auth projects, the `<slug> Admin/Public` groups (global: a
    leftover group would hand its members the new site) and DMS apps with a site row. `--` is refused (D5's
    `{app}--{instance}` hosts).
  - Limits: `signup_attempts` (auth DB, all four SQL files); `DMS_SIGNUP_LIMIT_PER_IP` (10),
    `DMS_SIGNUP_LIMIT_PER_EMAIL` (5), `DMS_SIGNUP_WINDOW_MINUTES` (60). Every attempt past the shape checks counts.
  - Serialization: an in-process queue around the whole sign-up, and the hub row append written with the
    controller's `expect` (stored text): `DMS_STALE_ROW` re-reads, so other servers or admin edits can't be lost.
    A failure after the auth step undoes the rows, the groups, the project and a new account.
  - Verification: tenant row `email_verified: false` always; with mail set up the welcome / confirm mail goes out
    from the endpoint (`welcome.js mailWelcome`, shared with `/tenants/welcome`). `signup.js` exports
    `tenantVerified(app)` and `mayPublish(app)` (held only when mail is configured) for P2/P4.
  - `/init/setup` on a multi-tenant server with `DMS_APP` set: only the hub's own project (an already initialized
    project still answers "already initialized", which `createSite.jsx` relies on).
  - Not built: the subdomain-availability check as you type, the two-step form, CAPTCHA (D3: owner's call).
- [x] **P2. Static app releases (D4).** Blob and release row kinds and rules, publish and rollback endpoints,
  the content origin serving the live release, editor preview of working files. Tests.
  **Done 2026-12-14** (`dms-server/src/app_content/releases.js`, `app_content/index.js`; client
  `patterns/static_app/static_app.format.js`, `appInstance.format.js`, `AppView.jsx`, `contentOrigin.js`):
  - Rows: `{instance}|blob` `{ sha256, content, encoding, mime, size }` (rule `serverOnly: ['edit', 'delete']`;
    create by `edit-app`, the write check recomputes the sum and refuses a second blob of one sum) and
    `{instance}|release` `{ version, files: { path: blob_id }, mimes?, created_at, created_by, note }` (rule
    `serverOnly: true`, plus a write check that always refuses, so a site whose formats predate the kinds is
    covered too). `serverOnly` now also takes a list of ops (`routes/auth/index.js`, one line). Neither kind is
    mirrored in `rules.js` (file / record aren't either); **a site must re-register its formats**
    (`dms-server formats --apply`) before the new rules apply; until then blobs fall to "no rule: signed in".
  - The pointer: pattern row `live_release` = the release's row id. Verb: **`edit-app`** (no new verb: publishing
    is the power to change the files). The type gets a pattern-instance format (`appInstance.format.js`) whose
    `edit-app` entry claims `fields: ['live_release']`, so through the row API that field needs `edit-app` and
    `edit-pattern` (which claims `*`) is not enough. `format-entries.mjs` lists it.
  - Endpoints (`/_dms/apps/:app/static/:instance/…`): `POST publish {note?}`, `GET releases`,
    `POST rollback {version?}` (none: the release before the live one), `POST preview`, and `GET live` (what the
    app page frames; open to whoever may open the app). The four editor routes are judged by `requireCan` as the
    `edit-app` verb on a file row of the app (the file rule: pattern grants, site `*`, `<app> Admin`), enforced
    under every mode. Publish runs in one transaction (`controller.transactRows`, new, generic) with the pattern
    row locked first, so concurrent publishes take distinct versions.
  - Verification hook: on a multi-tenant server, publish calls `routes/tenants/signup.js mayPublish(app)` (P1)
    and answers 403 `code: email_unverified` when it says no.
  - Content origin: once published, `/_app/<app>/<instance>/…` serves the live release (`Cache-Control:
    no-cache` + ETag); `/_app_v/<n>/<app>/<instance>/…` any version, `public, max-age=31536000, immutable` (the app
    page frames this one); working files `no-store`. A pointer that names no release of the same instance is a
    404 "live release is missing", never another app's files.
  - **Preview (choice):** the content origin stays cookieless. An editor's app page with `?preview=working` asks
    `POST …/preview` (judged on the main origin, where the user's token is) for a signed link,
    `/_app_preview/<exp>.<hmac>/<app>/<instance>/` (HMAC of app, instance and expiry under a key derived from
    `JWT_SECRET`; one hour). It is a capability URL: whoever holds it sees the working files until it expires.
    Relative paths in the app resolve under it; an absolute `/_app/...` path loads the live version.
  - Live pointer caching: the content origin reads the pattern row at most every 2 s per app; publish and
    rollback clear it at once, a pointer changed through the row API shows within 2 s.
- [x] **P3. Per-app content origins (D5).** Host template parsing, host-to-app routing and refusal, `*.localhost`
  default for local multi-tenant runs. Tests.
  **Done 2026-12-14** (`app_content/index.js` `contentOriginFor`, `hostScope`, `hostLabel`):
  - `DMS_APP_CONTENT_ORIGIN` with `{app}` (required) and optionally `{instance}` in the host name. Names go in a
    host label as lowercase letters / digits, `_` → `-u`, `-` → `-h`: reversible, and `--` never occurs inside a
    name, so `{app}--{instance}` parses. Names with capitals or labels over 63 characters get no origin (null:
    the page says the server can't show the app). Slugs with `--` are therefore fine; P1 refuses them anyway.
  - The content listener matches the request's host name against the template: another app's (or instance's)
    path there, or a host that isn't the template's, is 404. The bridge and Tailwind scripts are served on every
    host.
  - Default: no `DMS_APP_CONTENT_ORIGIN`, `DMS_MULTI_TENANT=1`, a page on `localhost` / `*.localhost` →
    `http://{app}--{instance}.localhost:<DMS_APP_CONTENT_PORT>`; on such a server a plain `localhost:<port>` host
    still serves as the shared origin.
  - `GET /_app_content/origin?app=&instance=` answers the app's origin (`per_app` true/false); without the
    parameters a per-app server answers null. The app page uses the per-app origin for the frame and the bridge's
    origin checks. There is no CSP `frame-src` on the DMS page today, so nothing to change there.
  - Tests: `tests/test-static-releases.js` (new, in `npm test`, 25 checks) and `test-app-content.js` (+2).
    Browser check (headless Chrome, a starter app on 4960 / content 4961 with the template
    `http://{app}--{instance}.localhost:4961`, the source tree copied over its installed packages): the frame on
    `http://sa-uapp--hello.localhost:4961`, sandboxed, the bridge's user / create / list from the working files
    and from the release frame, another app's path 404 on that origin, publish → v1 on `/_app_v/1/`, a working
    edit invisible to a signed-out visitor, the editor's preview showing it, preview refused signed out, v2,
    rollback to v1, the releases list: 23 / 23.
- [x] **P4. CLI.** `dms signup`, `dms login --host` against a tenant, `dms publish` (create the pattern if missing,
  push, release, print the URL), `dms releases`, `dms rollback [version]`. Tests against a throwaway server.
  **Done 2026-12-14** (`dms-cli/src/commands/publish.js`, `src/utils/staticApp.js`, `bin/dms.js`; server
  `dms-server/src/routes/hostSite.js`):
  - **Which site a host shows:** new read-only `GET /_dms/site` → `{ app, type, tenant, multi_tenant, signup_url }`
    (`appForHost`; 404 for an unknown tenant's host; type is `DMS_TYPE`, the tenants' site type). `signup_url`:
    `DMS_SIGNUP_URL`, else on a multi-tenant server `<proto>://<root domain>[:port]<auth path>/signup`, else null.
    Uses `X-Forwarded-Host` like `/mcp`'s `publicBase`.
  - **`dms login`** with no `--app` asks `/_dms/site`; a tenant's answer (or any answer when no app is
    configured) sets app and type. The session now also stores `type`. `whoami`, `app ls/push/pull`, `publish`,
    `releases`, `rollback`, `preview` take the app from the stored session when its host matches (else the
    same `/_dms/site` rule), and the token from the session for that app (`sessionTokenFor` still refuses a
    mismatch; tested).
  - **`dms publish [dir] [--name] [--base-url] [--note]`:** `dms-app.json` required; instance = `--name` or the
    manifest `name` as a slug; creates the app when missing (`createStaticApp`, now shared with the MCP in
    `dms-cli/src/utils/staticApp.js` and stamping the pattern-instance format too, so `live_release` is claimed
    for `edit-app` as the admin's Add pattern does); pushes with prune (`app.js pushFolder`: every local problem
    found before any write, first refused write stops), then `POST …/publish`; prints version, page URL and
    content URL. A push failure exits before publishing; `email_unverified` gets its own message.
  - `dms releases`, `dms rollback [version]`, `dms preview`: `--name`, else `./dms-app.json`'s name, else the
    site's only app. `dms signup [--hub] [--no-open]`: prints the page, offers to open it on a TTY.
  - The release endpoints answer `{ error: "text", code? }` (not `{ error: { code, message } }`); the client reads both.
  - Tests: `dms-cli/test/publish.js` (`npm run test:publish`, own temp SQLite DBs, multi-tenant, enforce,
    ports 4972/4973): 14 checks incl. the MCP ones below.
- [x] **P5. MCP.** `static_app_publish`, `static_app_releases`, `static_app_rollback`, `hub_signup_link`; bare
  `/mcp` resolved by host (D6). Tests.
  **Done 2026-12-14** (`dms-mcp/src/server.js`, `site.js`; `dms-server/src/auth/oauth.js`, `src/mcp/index.js`):
  - Tools (stdio and remote): `static_app_publish {name?, note?}`, `static_app_releases {name?}`,
    `static_app_rollback {name?, version?}`, `static_app_preview {name?}`, `hub_signup_link {}` (`name` optional
    when the site has one app, as the other `static_app_*` tools). Publish/rollback/preview add `page_url`; in
    remote mode the calls send the public host so `url` is the user's address. The write/delete/push/check tool
    descriptions say writes go to the working files once an app is published.
  - D6: `oauth.defaultSiteFor(base)` (via `hostSite.siteForHost`): on a multi-tenant server a tenant's host is
    the tenant's site, an unknown tenant's host is none (404 / invalid_target), any other host the hub's; used by
    the protected-resource metadata, `/mcp` and `authorize` (no resource), so the consent's project is the tenant's.
    Consequence: a hub must not set `DMS_PUBLIC_URL` (noted in `dms-server-env.md`).
  - Tests: `test-oauth.js` +3 (defaultSiteFor cases, a tenant-host authorize → consent → token bound to the
    tenant, HTTP metadata / 401 / tool call on a tenant host); dms-mcp has no test folder, so the tools are
    exercised against a real server in `dms-cli/test/publish.js` (remote mode, MCP SDK in-memory client:
    create, write, publish v1, preview, v2, releases, rollback, the email hold).
  - Docs: `dms/docs/publishing.md` (new; `docs_list` picks up `docs/*.md` by itself), `static-apps.md`,
    `create-dms-app/template/AGENTS.md`, `dms-mcp/README.md`, `dms-cli/docs/README.md`, env row `DMS_SIGNUP_URL`.
- [x] **P6. End to end on a local multi-tenant hub.** A local server with `DMS_MULTI_TENANT=1`, root `localhost`,
  `DMS_AUTH_MODE=enforce`: a new person signs up in a headless browser, `dms login` + `dms publish` a static app,
  a signed-out visitor opens it on its own origin, a second publish, a rollback. Then a fresh agent with only the
  remote connector on the tenant's host publishes and updates an app.
  **Done 2026-12-14.** The five packages `npm pack`ed from the working tree; a hub app made by the packed
  `create-dms-app`, production build (`npm run build`, `NODE_ENV=production npx dms-server --port 4980`), `.env`:
  `DMS_MULTI_TENANT=1`, `DMS_ROOT_DOMAIN=localhost` (and the `VITE_` twins for the build), `DMS_AUTH_MODE=enforce`,
  `DMS_APP_CONTENT_PORT=4981`, `DMS_APP_CONTENT_ORIGIN=http://{app}--{instance}.localhost:4981`. The hub's site and
  admin from its first-run form (`/list/create`, Simple Site), then `npx dms-server formats --apply` (28 rows).
  Every step in headless Chrome or a terminal, as the stranger:
  - Sign-up at `http://localhost:4980/auth/signup` (name, subdomain `rye_test`, email, password) → 200, the page
    sent them to `http://rye_test.localhost:4980/auth/login`; signed in, their admin lists Admin / Auth / Pages. A
    second tenant (`oat_test`) the same way.
  - Terminal (the packed CLI installed in its own folder): `dms login --host http://rye_test.localhost:4980`, code
    approved on the tenant's device page → session for `rye_test`; `dms publish` (no flags) → created the app, v1;
    a signed-out visitor sees "Guestbook v1" in a frame on `http://rye-utest--guestbook.localhost:4981`; heading
    changed, `dms publish` → v2 seen; `dms releases` (2, v2 live); `dms rollback` → v1 seen again. Signed in, the
    bridge's `user()` and `rows('entry').list()` answer in the frame.
  - Fresh agent: OAuth on the bare `http://rye_test.localhost:4980/mcp` (consent "…work on rye_test as <the
    stranger>", approved in Chrome), then `claude -p --model sonnet` with only the 35 `mcp__dms__*` tools and a
    one-paragraph tip-calculator brief: 11 tool calls, 0 errors, 26 s, $0.13; v1 then v2 published; a signed-out
    visitor sees "Split the Bill" (v2) at `/tip` from `http://rye-utest--tip-ucalculator.localhost:4981`.
  - Isolation and enforce (10/10): the two tenants' apps have different origins; each origin 404s the other's
    path; a key the guestbook origin stores is `null` on the peek origin (top level and framed); signed out,
    `dms.data.create` of a hub `site:site` row, `dms.data.edit` of the hub site row and a hub pattern create all
    answer 401.
  Bugs found and fixed (each with a test in `dms-cli/test/publish.js`):
  - `routes/hostSite.js` and `mcp/index.js` `HOST_RE` refused `_` in a host name, so a tenant named with `_`
    (allowed by sign-up) was read as the hub: `/_dms/site` answered `hub`, `dms login` signed in to the hub and
    `/mcp` would have been the hub's. Both now allow `_`.
  - `dms publish` / `releases` / `rollback` / `preview` with no `--host` (as `publishing.md` shows) failed
    "Missing required configuration: host, app": `resolveSiteConfig` now takes the host from the `dms login`
    session when none is given.
  - The MCP's `static_app_check` / `static_app_url` asked `GET /_app_content/origin` with no app, which a per-app
    server answers null: the agent was told "the server has no content origin set up". `appUrls` now sends
    `app` and `instance`.
  - The starter's `src/App.jsx` passed neither `isMultiTenant` nor `rootDomain` to `DmsSite` (the server render
    did): now from `VITE_DMS_MULTI_TENANT` / `VITE_DMS_ROOT_DOMAIN`.
  Gaps left (not fixed): a stranger installing only the packed `@availabs/dms-cli` gets the registry's
  `@availabs/dms` of the same version (peer dependency), which lacks `appFiles.js`: the CLI crashes until the two
  are published together (bump versions at release); `dms-server formats` registers only the hub's app, so tenant
  sites run on the stamped rules (publishing worked); the default `Logo` theme masks
  `/themes/tessera/tessera-mark-v6.svg`, a dms-template asset a starter app doesn't have (404 on every page);
  after sign-up the stranger signs in again on their tenant's host (expected: another origin). In a headless run the
  agent gets its token from a scripted OAuth flow, not from `claude mcp add`'s own browser step.
- [x] **P7. Docs.** A "Publish to a hub" guide in the package docs; the starter's `AGENTS.md`; the env rows; a hub
  settings note for the owner (enforce, SMTP, content origin, DNS) — notes only, no deploy steps.
  Done: `packages/dms/docs/publishing.md`, the starter's `AGENTS.md`, the env rows, and
  `documentation/running-a-publishing-hub.md` (settings, DNS and certificates, after setup).

## Follow-ups (not in this task)

- Theme names are first-come across a server; namespace them by tenant.
- CAPTCHA or proof-of-work on sign-up.
- Tenant lifecycle (suspend, delete), quotas.
- React plugins from strangers.
- Tenant sites get no `formats` rows (`dms-server formats` registers the hub's app only), so they run on the
  rules stamped on their rows; until then the `blob` kind's create rule is not applied on a tenant site.
- The sign-up page writes the new site's patterns after the endpoint returns; a page closed in between leaves a
  site with no patterns, and nothing retries.
- Hub staff adding a tenant from the Tenants list write its patterns with the staff session, which needs grants
  on the new site under enforce.
- `@availabs/dms-cli` and `@availabs/dms` must be published together with bumped versions: the packed CLI on its
  own pulls the registry's older `@availabs/dms`, which lacks `appFiles.js`.
- The default logo requests `/themes/tessera/tessera-mark-v6.svg`, which only dms-template has (404 on every
  starter page).
- Tenant names allow `_`, which some DNS and certificate tooling rejects.
- After sign-up the person signs in again on their tenant's host (a different origin).
- The connector step in P6 was scripted; try `claude mcp add` and the Claude / ChatGPT apps against a real hub.

## Progress log

- 2026-12-14 · Plan written from a read of the tenancy, sign-up, token, plugin, static_app, mail and hub-deploy
  code. Supersedes Phase 1 and part of Phase 2 of `tenant-signup-production-readiness.md`.
- 2026-12-14 · P1 built: `dms-server/src/routes/tenants/signup.js` (+ `index.js` route, `welcome.js` shared mail,
  `auth/handlers/auth.js` initSetup, `signup_attempts` in the four auth SQL files), `authSignup.jsx` and
  `tenantList.jsx` call it. `tests/test-tenant-signup.js` (in `npm test`): 24 checks under enforce, pass. See P1's
  deviations above.
- 2026-12-14 · P2 and P3 built (see their notes above): releases (blob / release rows, publish, releases,
  rollback, preview, live), the content origin serving the live release, versioned immutable URLs, per-app
  origins from a host template and the `*.localhost` default. Ready for P4 / P5: the endpoints are plain JSON
  under `/_dms/apps/:app/static/:instance/` (contracts in `packages/dms/docs/static-apps.md`).
- 2026-12-14 · P4 and P5 built (see their notes above). New server route `GET /_dms/site` (`routes/hostSite.js`),
  D6 in `auth/oauth.js` / `mcp/index.js`, CLI `signup` / `publish` / `releases` / `rollback` / `preview`, MCP
  `static_app_publish` / `_releases` / `_rollback` / `_preview` / `hub_signup_link`. Part of P7 done with them:
  `dms/docs/publishing.md`, the starter's `AGENTS.md`, the `DMS_SIGNUP_URL` env row (the hub settings note is
  still open). Tests: `dms-cli/test/publish.js` 14/14, `dms-cli` `npm test` 42/42, `test/plugin.js` 21/21,
  `test-oauth.js` 29/29, dms-server `npm test` exit 0 (1155 checks, none failed).
- 2026-12-14 · P6 run end to end on a local hub from the packed packages (see P6 above): sign-up, terminal
  login / publish v1 / v2 / rollback, a fresh Sonnet agent over the bare tenant `/mcp` (11 calls, 0 errors, v2
  live), isolation and enforce checks 10/10. Four fixes (`hostSite.js` / `mcp/index.js` host regex, the CLI's
  host from the session, the MCP's per-app origin lookup, the starter's multi-tenant props). Tests:
  `dms-cli/test/publish.js` 14/14 (new checks: an `_` tenant's `/_dms/site`, `dms releases` with no `--host`,
  `static_app_check` with no warnings on a per-app server), create-dms-app `test.js` ok, dms-cli `npm test` 42/42, dms-server `npm test` exit 0 (1155 checks, none failed).
- 2026-12-14 · P7 finished: `documentation/running-a-publishing-hub.md`. The agent's P6 screenshots and the
  running hub re-checked by hand (`/_dms/site` on the tenant's host, the app's live version, a cross-app path
  404 on its origin). Client tests: the 20 known failures, no new ones. Task done.
