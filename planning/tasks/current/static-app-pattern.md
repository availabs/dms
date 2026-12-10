# `static_app` pattern: publish plain HTML/JS that uses DMS rows and auth from a sandbox

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) · **Status:** next · **Created by:** amuro@albany.edu · **Edited by:** —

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

## Phases

### Phase 0: Decisions (origin, format registration) — NOT STARTED
### Phase 1: Pattern + iframe + file serving, locally on SQLite, with a hello-world app — NOT STARTED
### Phase 2: Bridge: `user`, `rows().list/get/create/update/delete`, origin and declared-kind checks — NOT STARTED
### Phase 3: Manifest → formats and rules; grants editable in admin — NOT STARTED
### Phase 4: `subscribe`, uploads; what the sf2e port needs — NOT STARTED
### Phase 5: Docs (`documentation/extension-points.md`, `pattern-registry.md`) and a skill for agents — NOT STARTED

## Files requiring changes

| File | Change |
|---|---|
| `packages/dms/src/patterns/static_app/` (new) | definition, `siteConfig.jsx`, view with the iframe, host side of the bridge, default theme |
| `packages/dms/src/patterns/index.js` | register it |
| `packages/dms/src/patterns/static_app/bridge/dms-bridge.js` (new) | the script apps load |
| `packages/dms-server/src/…` | serve an app's files by Host on the content origin; manifest validation and format registration (after the decision) |
| `documentation/extension-points.md`, `pattern-registry.md` | the new extension point |

## Testing checklist

- [ ] An app page cannot read `userToken` or the host DOM (browser check on two origins).
- [ ] A bridge call for an undeclared row kind is refused by the host; a declared one is judged by the server
      (signed out, signed in without the grant, signed in with it).
- [ ] The server render of a `static_app` route executes none of the app's code.
- [ ] A fresh clone on SQLite serves the hello-world app with one command.

## Progress log

- 2026-12-09 — created from the owner's conversation about agent-built apps; design proposed, nothing built.
