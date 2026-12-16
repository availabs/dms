# `static_app` pattern: publish plain HTML/JS that uses DMS rows and auth from a sandbox

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) · **Status:** doing · **Created by:** amuro@albany.edu · **Edited by:** amuro@albany.edu

**Topic:** patterns / dms-server · **Started:** 2026-12-09

## Objective

A built-in pattern type that serves a folder of plain HTML, JS, CSS and assets as an app, and lets that app read
and write DMS rows as the signed-in user without ever holding the user's token. It is the way a stranger's
(usually agent-written) app can run on a hub: no React, no build step, no code of theirs in dms-server or in the
DMS page.

Owner, 2026-12-09: "I like the idea of the static app pattern". The first app is sf2e-aerth
(`dms-template/planning/shared/tasks/current/sf2e-static-app-port.md`).

## Scope

**In:** the pattern type; how an app's files are stored and served; the sandbox; the bridge between the app and
DMS; the manifest that declares the app's row kinds and auth rules; a local dev loop on SQLite.

**Out:** third-party server code; publishing from a terminal to the hub (`dms login` / `dms publish`, a later
task of the same initiative); a registry; real-time rooms (a decision on the initiative).

## Current state (2026-12-09, read from the code, nothing built)

- **Client plugin code is not a trust boundary.** The sign-in token is in `localStorage` (`userToken`,
  `patterns/auth/api.js`), so any script on a DMS page can act as the visitor. `render/ssr2/handler.jsx` calls
  `plugins/load.js loadPlugins`, which `import()`s the plugin bundle in the Node process, so a "client" plugin
  also runs on the server. `dms-plugin-system.md` (R4, D1) says the same: untrusted UI needs a sandboxed
  cross-origin iframe and gives up server rendering.
- **Row kinds and rules are already data.** A pattern declares formats through `siteConfig`; rules are
  interpreted by `dms-server/src/routes/auth/judge.js`. "Only the author may edit" exists as `creator: true`
  (`dms-template/src/plugins/chat/chat.format.js`).
- **Formats reach the server only by `register-formats.js`**, run at deploy (owner, 2026-11-06). No client
  writes the `formats` table.
- **Plugin packages are already a file list.** `index.json` names every file; the server fetches, checks and
  stores a release per version (`dms-server/src/plugins/installer.js`, `store.js`).
- **No plain-JS client.** Data goes through Falcor inside the React library's `api/` layer.

## Proposed design

### 1. The pattern

`static_app`, registered in `patterns/index.js` like the other built-ins, generic: each app is a manifest plus
files, and the core learns nothing about any one app. Its view renders the site's `UI.Layout` (so the user menu
and nav still work) around one sandboxed iframe that fills the content area. `admin: { addable: true }`.

### 2. Files

An app is a folder with a manifest and its files. Reuse the plugin package's `index.json` file list and the
installer's fetch-check-store, so one release format covers both. The server stores and serves the files; it
never imports or executes them, and they are not server-rendered.

### 3. The sandbox

The files are served from a **separate origin** per app (`<app>.usercontent.<domain>`), in an
`<iframe sandbox="allow-scripts allow-forms allow-same-origin …">`. On another origin the app can't read the
DMS page's `localStorage` or DOM. Locally: a second port.

### 4. The bridge

A small script the host serves to the app (`dms-bridge.js`), with calls such as:

```js
const me = await dms.user()                       // { id, email, groups } or null
const rows = await dms.rows('character').list()
await dms.rows('character').update(id, { hp: 9 })
dms.rows('character').subscribe(fn)
```

Each call is a `postMessage` to the host page. The host checks the message's origin, refuses any row kind the
app's manifest didn't declare, and makes the request through `apiLoad` / `apiUpdate` with the user's token. The
server judges it as any other request. The app never sees the token.

### 5. The manifest

Declares the app's row kinds: attributes, and rules in the judge's existing language. They become formats for
`{pattern}|{kind}` rows, so grants are edited in the admin as for any pattern. A manifest may declare kinds
under its own pattern only.

### Open questions

- The second origin, and server-side format registration from a manifest: both are owner decisions on the
  initiative.
- Offline: sf2e-aerth is an offline PWA with a service worker. A service worker on the content origin works for
  the app's files; writes made offline need a queue in the bridge. Decide after the first port shows the need.
- File uploads through the bridge (character portraits).
- Whether `sandbox` can drop `allow-same-origin` (an opaque origin is stricter but breaks service workers and
  `localStorage` in the app).

## Decisions (2026-12-14)

Owner, 2026-12-14: build `static_app` together with the MCP server, "because I want the mcp server to be able
to be authed to create documents in a static pattern". So an app's files are **DMS rows**, written through
the normal judged write path, and the MCP server ([dms-mcp-server.md](./dms-mcp-server.md)) writes them as
the signed-in user. Defaults taken here, open to the owner's change:

1. **Files are rows**, `{instance}|file`: `data = { path, content, encoding: 'utf8'|'base64', mime, size,
   sha256 }`. One row per path. No new upload route: the CLI, the MCP server and the admin all write them with
   the ordinary row API, and the judge decides.
2. **App data is rows**, `{instance}|record`: `data = { kind, owner_user_id?, ...fields }`. The bridge only
   reads and writes these, and only kinds the app's manifest lists.
3. **Formats are fixed in the library**, not taken from a manifest: the pattern declares the two row kinds and
   their rules like any built-in, so they reach the server by `register-formats.js` as now (owner rule
   2026-11-06 unchanged). Per-kind rules from a manifest stay an open decision.
   - `file`: read `view-app`; create, update, delete `edit-app`.
   - `record`: read `use-app`; create `use-app`; update, delete the creator, or `{ user: 'owner_user_id' }`,
     or `manage-records`.
   - Starting grants: `public` gets `view-app`; `authenticated` gets `use-app`; the site's admins get
     `edit-app` and `manage-records`.
4. **The manifest** is the file `dms-app.json` in the app: `{ name, entry: 'index.html', kinds: [...] }`.
5. **Content origin:** files are served at `/_app/<app>/<instance>/<path>` on a **separate origin**. Locally a
   second port (`DMS_APP_CONTENT_PORT`) that serves only that route; on a hub, a separate host name (a deploy
   decision, not built here). The content origin reads files as a signed-out visitor, so an app whose files
   aren't public doesn't load (recorded gap).
6. **Sandbox:** `<iframe sandbox="allow-scripts allow-forms allow-same-origin allow-popups">` on the content
   origin. The app never receives the token; every data call is a `postMessage` the host checks.

## Phases

### Phase 1: pattern, file rows, content origin, iframe, hello-world app on SQLite — DONE (2026-12-14)
- [x] `patterns/static_app/` (definition, `static_app.format.js` with `fileFormat` + `recordFormat`, `siteConfig.jsx`,
      `AppView.jsx`, `defaultTheme.js`, `appFiles.js`), registered in `patterns/index.js`; added to
      `scripts/emit-formats.mjs` `BUILT_INS` (declarations.test.js 10/10).
- [x] Content origin: `dms-server/src/app_content/index.js`, mounted from `src/index.js` (two lines). Serves only
      GET/HEAD `/_app/<app>/<instance>/<path>` and `/_app/_dms/bridge.js`; everything else 404. CSP (`default-src
      'self'`, `connect-src 'self'`, `object-src 'none'`, …), `nosniff`, `no-referrer`, ETag = sha256. Files read
      signed out, under `enforce`. Mime from the row if well formed, else by extension, else
      `application/octet-stream`. `GET /_app_content/origin` on the main server tells the client the origin.
- [x] File write check (`registerWriteCheck('file', …)`): path safe, encoding, base64 valid, 10 MB, unique path;
      server computes `size`, `sha256`, `mime`.
- [x] Hello-world: `patterns/static_app/examples/hello/` (notes list with create/edit/delete).
- [x] Launcher: `DMS_APP_CONTENT_PORT` defaults to the port + 1, only when the launcher chose the database
      (a configured deployment opts in; `tests/test-launcher.js` asserts both).

### Phase 2: bridge, origin and kind checks — DONE (2026-12-14)
- [x] `bridge/dms-bridge.js` (served at `/_app/_dms/bridge.js`): `dms.ready`, `dms.user()`,
      `dms.rows(kind).list/get/create/update/delete/subscribe`. Hello/welcome handshake; afterwards it posts only to
      the origin that welcomed it and accepts replies only from `window.parent` on that origin.
- [x] Host side `bridgeHost.js` (pure, unit tested) + `AppView.jsx`: a message counts only when its origin is the
      content origin AND its source is the app's own frame window; kinds checked against `dms-app.json`; ids, data
      shape and 1 MB size checked; reserved keys dropped; get/update/delete verify the stored row's type and kind.
      Every write goes through `apiUpdate`, so the server judges it. `dms.user()` returns `{id,email,groups}` only.
- [x] Records are read fresh: new `filter.fresh` on a list config in `api/index.js dmsDataLoader` invalidates the
      list and its rows and skips the sync mirror (otherwise a user saw another user's stale/forbidden copy).

### Phase 3: `dms app push <dir>` / `pull` / `ls` in the CLI — DONE (2026-12-14); admin file editor — NOT DONE
- [x] `packages/dms-cli/src/commands/app.js` + `bin/dms.js` group `app` (`push <dir> [--prune] [--dry-run]`,
      `pull <dir>`, `ls`, all `--pattern <name|id>`). Push matches by path, skips unchanged sha256.
- [ ] Editing files from the admin (a Files tab) — not built.

### Phase 4: `subscribe`, uploads — PARTIAL
- [x] `subscribe(fn, ms)` polls `list()` (default 5 s). Not wired to the sync layer's live broadcast.
- [ ] Uploads through the bridge; what the sf2e static port needs.

### Phase 5: docs — DONE (2026-12-14); the starter's `--static` option — NOT DONE
- [x] `skills/building-a-static-app.md` (indexed in `skills/README.md`), `extension-points.md` row,
      `pattern-registry.md` section, `dms-server-env.md` rows for `DMS_APP_CONTENT_PORT` / `DMS_APP_CONTENT_ORIGIN`.

## Row contract as built

- Pattern row `site|<instance>:pattern`, `pattern_type: 'static_app'`. Vocabulary: `view-app` (read files),
  `edit-app` (read/create/edit/delete files), `use-app` (read/create records), `manage-records` (all on records).
  `defaultGrants`: `public: ['view-app']`, `authenticated: ['use-app']`. Site admins get everything through the
  site escape.
- `<instance>|file`: `{path, content, encoding: 'utf8'|'base64', mime?, size, sha256}`; one row per path;
  `dms-app.json` = `{name, entry: 'index.html', kinds: ['note', …]}` (kinds `^[a-z][a-z0-9_]{0,63}$`).
- `<instance>|record`: `{kind, owner_user_id?, …}`. Edit/delete: the creator, the user in `owner_user_id`, or
  `manage-records`.

## Deviations and gaps

- The write check is registered for the generic kind `file`, so it applies to any pattern's `…|file` rows (the
  server module names the row kind, not the pattern type). Rename the kind (`app_file`) if that collides.
- All apps on one server share the content origin, and so its `localStorage`. Per-app origins (subdomains) later.
- An app whose files aren't public doesn't load (the content origin reads signed out; no cookies by design).
- `get(id)` is list-by-kind then find; fine for small apps.
- `frame-ancestors` is not set on the content origin.
- The SQLite list filter `filter: {col: [v]}` never matches (the value list reaches `IN (…)` as one JSON string);
  used `gte`+`lte` (`appFiles.js whereDataEquals`). Pre-existing server bug, not fixed here.
- A refused write reaches the browser as an Error reading "[object Object]" (the Falcor client loses the server's
  reason), so the bridge reports `refused` (signed in) / `sign_in_required` (signed out), not the reason.

## Files requiring changes
| File | Change |
|---|---|
| `packages/dms/src/patterns/static_app/` (new) | definition, `siteConfig.jsx`, view with the iframe, host side of the bridge, default theme |
| `packages/dms/src/patterns/index.js` | register it |
| `packages/dms/src/patterns/static_app/bridge/dms-bridge.js` (new) | the script apps load |
| `packages/dms-server/src/…` | serve an app's files by Host on the content origin; manifest validation and format registration (after the decision) |
| `documentation/extension-points.md`, `pattern-registry.md` | the new extension point |

## Testing checklist

Browser checks: headless Chrome against an app made with `create-dms-app` from packed working-tree packages
(scratch, ports 4890/4891): 28/28 + 5/5.

- [x] An app page cannot read `userToken` or the host DOM: in the frame `localStorage.userToken` is null,
      `parent.document` and `parent.localStorage` throw SecurityError, no session cookie visible, `dms.user()` has no token.
- [x] An undeclared kind is refused by the host (`kind_not_declared`); a forged request from another origin gets no
      answer; a non-record id gives `not_found`. Declared kind judged by the server: signed out → `sign_in_required`
      and an empty list; signed in without `use-app` → refused and an empty list; with it → create/update/delete of
      own rows works, another user's row refused.
- [x] The server render of `/hello` (signed in and out) contains no iframe and none of the app's code.
- [x] A fresh agent with only the dms MCP server builds a working static app from the owner's brief
      (2026-12-14 rerun, `dms-mcp-server.md` progress log): browser check 16/16 for admin, an ordinary user and
      signed out.
- [~] Fresh app on SQLite: `npx dms-server` + add the pattern in the admin + `dms app push` (three steps, not one).
- [x] Unit tests: `patterns/static_app/static_app.test.js` (48), `dms-server/tests/test-app-content.js` (20:
      traversal over raw HTTP, mime, CSP, 403 private, write check, record rules).

## Progress log

- 2026-12-14 — Fresh-agent rerun **passed** once the guide shipped as `packages/dms/docs/static-apps.md`
  and `static_app_check` was added: a new starter app, the same brief and conditions, 11 MCP calls, 1 doc
  read. The app works for admin, an ordinary user and signed out (16/16). Its CSS kept `[hidden]` working
  (the guide's gotcha). Details in `dms-mcp-server.md`.

- 2026-12-14 — Fresh-agent check through the dms MCP server only (details in `dms-mcp-server.md`):
  **failed on docs**. A sonnet agent with only `mcp__dms__*` signed in through the browser approval and
  created the pattern, then stopped: nothing it can read describes `dms-app.json`, the bridge script or
  `dms.rows()` (`skills/building-a-static-app.md` is not shipped; `examples/hello/` is shipped but
  unreachable through the tools). Given the guide's text, the same agent built a working Reading list in 12
  calls; browser check 15/16 (the one fail is the app's CSS overriding `[hidden]`). The pattern, bridge,
  sandbox and record rules all behaved as designed for admin, an ordinary user and signed out.

- 2026-12-14 — phases 1–3 built, 4 partial, 5 docs. Browser-verified in a starter app; launcher only defaults the
  content port for its own local setup. Client vitest 20 failed / 1202 passed (the known 20).

- 2026-12-14 — decisions above taken with the owner's go-ahead to build it with the MCP server.

- 2026-12-09 — created from the owner's conversation about agent-built apps; design proposed, nothing built.
