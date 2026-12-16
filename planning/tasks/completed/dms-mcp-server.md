# `@availabs/dms-mcp`: an MCP server that lets an agent build and edit a DMS app as a signed-in user

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) · **Status:** done · **Created by:** amuro@albany.edu · **Edited by:** amuro@albany.edu

**Topic:** packages / auth · **Started:** 2026-12-14

## Objective

A local MCP server (stdio) an agent configures once. It gives the agent the DMS guides, reads of a site, and
writes as the user who approved it, starting with the files of a `static_app` pattern
([static-app-pattern.md](../current/static-app-pattern.md)). Owner, 2026-12-14: build it at the same time as
`static_app`, "because I want the mcp server to be able to be authed to create documents in a static pattern".

This is Stage 7 of the master plan (`dms-template/planning/shared/agent-built-apps-master-plan.md`), started
early and narrow; hub publishing tools wait for Stage 6.

## Decisions (2026-12-14, defaults open to the owner's change)

1. **The agent never handles a password.** Sign-in is a browser approval:
   - `POST /auth/device/start { project }` → `{ device_code, user_code, verification_url, interval,
     expires_in }` (10 minutes).
   - The user opens `verification_url` (the auth pattern's `/auth/device?code=<user_code>`), signed in, and
     approves. That page calls `POST /auth/device/approve { user_code }` with the user's own session.
   - The MCP server polls `POST /auth/device/token { device_code }` → `pending`, `denied`, `expired`, or a
     session token for that user (the same kind of token as a sign-in, so it is revoked the same way).
   - Codes are single-use, stored hashed, and can't be approved by a different project.
2. **Where the token lives:** `.dms/agent-session.json` in the app folder (already git-ignored with `.dms/`),
   mode 0600, or `DMS_MCP_SESSION` to choose a path. `dms login` in the CLI uses the same flow and file.
3. **Writes are ordinary judged writes**, marked `via: agent` in change history. The server decides.
4. **Package:** `packages/dms-mcp`, MIT, on `@modelcontextprotocol/sdk`, reusing `@availabs/dms-cli`'s
   client and config (`DMS_HOST`, `DMS_APP`, `DMS_TYPE`, `.dmsrc`).

## Tools (first set)

| Tool | What |
|---|---|
| `dms_login`, `dms_login_status`, `dms_logout`, `dms_whoami` | the browser-approval sign-in |
| `docs_list`, `docs_read` | the guides shipped in the packages (`dms docs`) |
| `site_tree`, `pattern_list` | reads of the site |
| `static_app_create` | add a `static_app` pattern to the site (needs the admin's rights) |
| `static_app_list_files`, `static_app_read_file`, `static_app_write_file`, `static_app_delete_file` | one file row |
| `static_app_push_dir` | sync a local folder to the app's file rows (adds, changes, removes) |
| `static_app_url` | where to open the app |
| `rows_list`, `rows_get` | an app's `record` rows, as the user sees them |

## Phases

### Phase 1: device sign-in on the server and the auth pattern's approval page; `dms login` in the CLI — DONE (2026-12-14)

- [x] `dms-server/src/auth/handlers/device.js` + `routes/device.routes.js`, registered with the other auth
      routes (`auth/index.js`). Routes, on the auth host like `/login` (root-mounted, see Deviations):
  | Route | Body | Answer |
  |---|---|---|
  | `POST /device/start` | `{ project, client_name?, verification_base? }` | `{ device_code, user_code, verification_url?, verification_path, interval: 5, expires_in: 600 }` |
  | `POST /device/show` | `{ token, user_code }` | `{ client_name, project, user_code, state, expires_in }` |
  | `POST /device/approve` | `{ token, user_code }` | `{ message }` |
  | `POST /device/deny` | `{ token, user_code }` | `{ message }` |
  | `POST /device/token` | `{ device_code }` | `{ state: pending \| slow_down (+interval) \| denied \| expired }` or `{ state: 'approved', token, user }` |
- [x] Table `device_codes` in the auth database: `auth_tables.sql` / `.sqlite.sql` for new databases and
      `migrate_auth_core.sql` / `.sqlite.sql` for existing ones (schema-drift guard passes, 23/23).
- [x] Approval page `/auth/device?code=XXXX-XXXX` (`patterns/auth/pages/authDevice.jsx`, route in
      `auth/siteConfig.jsx`): signed out → sign-in page and back; shows the program, the user, the site and
      the code; Approve / Deny. Copy in the tool register ("Approve sign-in", "Approve", "Deny").
- [x] CLI: `dms login` / `dms logout [--everywhere]` / `dms whoami` (`dms-cli/src/session.js`, `bin/dms.js`);
      `config.js` uses the session token when no `--auth-token` / `DMS_AUTH_TOKEN` is given and the session
      was made for the same host and app. Session file `.dms/agent-session.json` (0600), `DMS_MCP_SESSION`.

**Why the database, not memory.** The server keeps only rate counters in memory (password reset), and a
reset code is not stored at all (a keyed hash). A device code has state that two different requests must
share (the approval and the poll), and the server can run more than one process (the hub, preview stacks);
an approval recorded in one process's memory would never reach a poll answered by another, and a restart
would drop every pending sign-in. So pending codes are rows in `device_codes` (auth DB), deleted when used,
denied-and-reported, or past `expires_at`. The per-user wrong-code and per-IP start limits stay in memory,
like the reset limits: losing them on restart only loosens them for a moment.

Security properties: only `sha256(device_code)` is stored; user codes are 8 characters from a 30-letter
alphabet without look-alikes (shown `XXXX-XXXX`), unique among live codes; 10-minute expiry; a token is
handed out once (the poll that deletes the approved row gets it); approve/show/deny need the user's own
session token whose `project` equals the code's and the user's access to that project; a poll faster than
`interval` gets `slow_down` and the interval grows by 5 s; 10 wrong codes per user per 10 minutes, 30 starts
per IP per 10 minutes; the session_version at approval is recorded, so signing out everywhere between the
approval and the poll gives `denied`, not a token. The token is `createUserToken` (the same as `/login`),
so it lasts `JWT_EXPIRY` and dies with sign-out-everywhere.

### Phase 2: the package, stdio server, sign-in and read tools — DONE (2026-12-14)

- [x] `packages/dms-mcp` (MIT, bin `dms-mcp`, `@modelcontextprotocol/sdk` ^1.32.2, zod 4), depends on
      `@availabs/dms-cli` (session, client, config, data helpers) with `@availabs/dms` as a peer.
- [x] Config (`src/config.js`): the CLI's resolution, then the app's `.env` (`VITE_DMS_APP`, `VITE_DMS_TYPE`,
      `PORT`), host default `http://127.0.0.1:<PORT|3001>`; read per call; every write sends `X-DMS-Via: agent`.
- [x] Tools `dms_login` (returns URL + code; polls in the background), `dms_login_status` (`wait_seconds`),
      `dms_whoami`, `dms_logout` (`everywhere`), `docs_list` / `docs_read` (READMEs and `docs/` of the
      installed `@availabs/*` packages, plus the app's `AGENTS.md`/`README.md`), `site_tree`, `pattern_list`.
- [x] `bin/dms-mcp.js` sends `console.log` to stderr so nothing corrupts the protocol on stdout.

### Phase 3: static_app tools — DONE (2026-12-14), end to end against the parallel static_app build

- [x] `static_app_create` (pattern row stamped like the admin's Add pattern: vocabulary and rules derived
      from `static_app.format.js`, starting grants `public: view-app`, `authenticated: use-app`; site ref
      added, pattern row removed again if the site edit is refused), `static_app_list_files`,
      `static_app_read_file`, `static_app_write_file` (utf8 / base64; unchanged content is not written),
      `static_app_delete_file`, `static_app_push_dir` (adds, changes, removes unless `keep_missing`;
      `dry_run`), `static_app_url` (the page, and the content origin from the server's
      `GET /_app_content/origin`), `rows_list`, `rows_get`. File rules come from
      `@availabs/dms/src/patterns/static_app/appFiles.js` (shared with the CLI), with a copy as a fallback
      for an older `@availabs/dms`.
- [x] The static_app pattern was registered by the time of testing, so the tests ran end to end (content
      origin on 4893 served the pushed `index.html`).

### Phase 4: listed in the starter's `AGENTS.md` and `.mcp.json`; a fresh agent builds a static app with only the MCP server — DONE (2026-12-14)

- [x] `create-dms-app/template/.mcp.json`, `@availabs/dms-mcp` in the template's devDependencies, an AGENTS.md
      section ("The dms MCP server") and `npx dms login` in "Reading and changing the site's data".
- [x] `create-dms-app` maps `@availabs/dms-cli` and `@availabs/dms-mcp` to tarballs when
      `DMS_PACKAGE_SOURCE` has them (its `test.js` checks it); `scripts/npm-release.mjs` packs `dms-mcp`.
- [x] A fresh agent session with only the MCP server configured builds a static app (2026-12-14, second
      run, after the static-app guide shipped as `dms/docs/static-apps.md` and `static_app_check` was added;
      progress log).

## Testing checklist

- [x] Device codes: single use, expire, wrong project refused, denial reported, no token before approval.
      `dms-server/tests/test-device-login.js`, 13/13 (in `npm test`).
- [x] A token from the device flow is revoked by sign-out-everywhere like any other. Unit test, and end to
      end: after `dms_logout { everywhere: true }`, `POST /auth` with the old token → `invalid_token`,
      a `/graph` write with it → 401.
- [x] A write by a user without `edit-app` is refused through the MCP tool: "Refused by the server: Not
      authorized: missing edit-app" (write and delete); `static_app_create` → "missing create-pattern".
- [x] A fresh agent, with only the MCP server configured, creates and edits a static app: sonnet, only
      `mcp__dms__*`, the owner's brief word for word, 11 calls, browser check 16/16 (progress log).
- [x] `static_app_check`: on the agent's app `ok: true`, no problems; on a copy with the bridge tag removed
      and `dms.rows('secret_kind')` added, `ok: false` naming both; `form { display:flex }` + `<form hidden>`
      gives the display-beats-hidden warning.

Evidence, 2026-12-14, clean starter app from `npm pack` tarballs (`create-dms-app` with
`DMS_PACKAGE_SOURCE`) on port 4892, MCP server driven over stdio by the SDK's `Client`, approvals in headless
Chrome (playwright-core): **42/42** checks (scratch script `mcp_test/scripts/e2e.mjs`): 17 tools listed;
docs_list (11 guides) / docs_read; login → approval page shows program, user, site and code → approved →
session file 0600 → whoami; `npx dms whoami` uses the same file; static_app_create; write (create, update,
unchanged, `../` refused, base64 png), list, read, delete; push_dir dry run and apply; static_app_url and a
signed-out fetch of the content URL (200, pushed content); rows_list; a viewer (own `DMS_MCP_SESSION`)
lists files but is refused write/delete/create; a denied sign-in is reported and writes no file; logout;
logout everywhere revokes the token. `npm run build` of the starter passes (the approval page is its own
chunk). dms-server `npm test`: every file passes except `test-launcher.js`, which fails on the uncommitted
launcher change of the parallel static_app/stage-4 work (`role: ['dms','auth','dama']` vs the test's
`['dms','auth']`), not this task's code; the rest of the chain was run without it: all pass. dms-cli
`npm test`: 42/42. create-dms-app `node test.js`: ok.

## Deviations

- **Routes are `/device/*`, not `/auth/device/*`.** The auth routes are mounted at the server root (`/login`,
  `/auth`, `/password/reset`); `/auth` is itself the token-check route. The approval *page* is the auth
  pattern's `/auth/device`.
- **The poll answers `{ state }`**, never an HTTP error, so a client tells `pending`, `slow_down`, `denied` and
  `expired` apart without parsing errors.
- **`verification_url`** is built from `verification_base`, which the program sends: it knows the site's
  address and finds the auth pattern's `base_url` (`dms-cli/src/session.js authBaseFor`). Without one the
  answer has `verification_path` only. The program shows the URL to its own user, so letting it choose
  costs nothing.
- **Logout forgets the file; it cannot end only this token.** Tokens carry a stamp of the password hash and
  `session_version`, so there is no per-token revocation; `everywhere` ends every session of the user,
  their browser included (the tool says so). A per-token revocation would need a token id and a deny list.
- **`via: agent`** is sent on every write (`X-DMS-Via`), but change history records it only for dataset
  rows (`routes/dms/changeHistory.js`); static_app file and record rows have no change history yet.
- **`static_app_create`** stamps the row itself (the definition's `index.js` loads JSX, so Node can't import
  it): the derivations are imported from `@availabs/dms`, the starting grants are copied from the
  definition's `defaultGrants`. If those change, this copy must follow.
- **The starter template now depends on `@availabs/dms-mcp`** (devDependencies, `next`): `npm create
  dms-app` needs it published along with the others.

## Open gaps

- No per-token revocation (above); no list of a user's agent sessions in "Your account".
- The MCP server's host default is port 3001 (the launcher's default); an app run on another port needs
  `DMS_HOST` in `.mcp.json`'s `env` or `PORT` in `.env`.
- `rows_list` / `rows_get` are reads only; record writes go through the app's bridge.

## Progress log

- 2026-12-14 — created; decisions above.
- 2026-12-14 — Phases 1 to 3 built and tested; Phase 4 starter files done, the fresh-agent run open. Device
  codes kept in the auth database (reasons under Phase 1). Evidence under Testing checklist.
- 2026-12-14 — **Fresh-agent run: FAILED as specified (checklist item stays open).** Clean starter from
  working-tree tarballs (`create-dms-app`, `DMS_PACKAGE_SOURCE`), app 4895 / content 4896 (`PORT` added to
  `.env`, which dms-mcp picked up). `claude -p --model sonnet --strict-mcp-config --tools ""
  --allowedTools "mcp__dms__*"` with the owner's brief; a scripted approver (headless Chrome, signed in as
  the site admin) approved the code from the agent's output. Sign-in worked first time both runs (code shown
  to the user, `dms_login_status wait_seconds:120` → approved in ~8 s; the page showed "dms-mcp (agent) asks
  to act as admin@example.org on app. Code XXXX-XXXX"). **Run 1** (15 calls, 6 `docs_read`, ~25 s):
  `static_app_create` worked, then it stopped and asked, correctly: "Nothing says what a page inside the
  sandboxed frame can call to load, create or delete them." `docs_list` offers 11 guides and none covers
  `dms-app.json`, `/_app/_dms/bridge.js` or `dms.rows()`; `skills/building-a-static-app.md` is not in any
  package, and `examples/hello/` is shipped but no tool reads it. Without the record rules it also guessed
  wrong about permissions ("needs create and delete granted to authenticated ... and a rule limiting
  deletes to the creator"). **Run 2** (diagnostic, NOT the pass condition: same brief + the guide's text
  appended, as if `docs_read` had returned it; 12 calls, ~25 s): recovered from `static_app_create` → "The
  site already has a pattern "reading_list"." via `static_app_list_files`, wrote `dms-app.json`,
  `index.html`, `style.css`, `app.js`, answered http://127.0.0.1:4895/reading but "I haven't opened it in a
  browser, so it is untested" (no tool can check it). Browser check of run 2's app: 15/16 (sandboxed frame
  on 4896, no token reachable; admin add/mark read/remove; a second ordinary user sees all, server refuses
  update/delete of the admin's book through the bridge (`refused`), adds and marks own; signed out:
  create → `sign_in_required`, delete → `not_found`). The one fail is the app's own: signed out the add
  form still shows (`form { display:flex }` beats `[hidden]`). Fixes, ranked: (1) ship the static-app
  guide where `docs_list` finds it (e.g. `packages/dms/docs/`), with the hello example; (2) point at it
  from the `static_app_*` tool descriptions and the dms-mcp README; (3) a check tool (manifest, bridge
  script tag, kinds, signed-out fetch of the entry); (4) a `[hidden]` gotcha in the guide. Scratch:
  `fresh_mcp/` (scripts/approver.mjs, verify.mjs, agent.jsonl, agent2.jsonl).
- 2026-12-14 — **Fresh-agent rerun: PASSED.** After the lead shipped the guide (`packages/dms/docs/static-apps.md`,
  in `docs_list` as `dms/docs/static-apps.md`), pointed the tool descriptions, AGENTS.md and the dms-mcp README
  at it, and added `static_app_check`. All five packages repacked from the current tree; new app
  `fresh_mcp2` from `create-dms-app` (`DMS_PACKAGE_SOURCE`), app 4897 / content 4898. Same conditions as
  run 1: `claude -p --model sonnet --strict-mcp-config --tools "" --allowedTools "mcp__dms__*"`, the brief
  word for word, nothing appended. 11 calls, no errors, 1 `docs_read`, about 18 s of agent time, $0.08:
  `dms_login` (link and code shown, approved by the scripted approver in about 1 s: "dms-mcp (agent) asks to
  act as admin@example.org on app. Code QGMT-HN6F." → "Approved") → `docs_list` → `dms_login_status`
  (wait 120) → `docs_read dms/docs/static-apps.md` → `static_app_create` → 4 × `static_app_write_file`
  (`dms-app.json` kind `book`, `index.html` with the bridge, `style.css` with `[hidden]{display:none
  !important}`, `app.js`) → `static_app_check` (ok) → `static_app_url`. Answer: http://127.0.0.1:4897/reading,
  noting that it hadn't opened the app in a browser. Browser check **16/16**: sandboxed frame on 4898, no
  token reachable; admin adds, marks read and removes; a second ordinary user sees the whole list, the
  server refuses its update/delete of the admin's book through the bridge (`refused`), it adds and marks
  its own book; signed out: no form, "Sign in to see and add books.", create → `sign_in_required`,
  delete → `not_found`. `static_app_check` unit check 5/5, plus the hidden warning. Scratch: `fresh_mcp2/`
  (agent.jsonl, verify.log, check_tool.log, scripts/).
