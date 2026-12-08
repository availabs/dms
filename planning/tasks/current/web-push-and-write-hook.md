# Web Push and an after-write hook in dms-server

**Initiatives:** [tes_chat_pattern](../../../../../planning/initiatives/tes_chat_pattern.md) · **Status:** built · **Release:** commit, then deploy dms-server (creates `push_subscriptions` in the auth database on start) and the sites' builds; set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` on each server that should push · **Created by:** amuro@albany.edu · **Edited by:** —

**Topic:** dms-server + patterns/auth · **Filed:** 2026-12-08

## Objective

The library half of the chat pattern's Web Push
([chat-web-push.md](../../../../../planning/tessera/tasks/current/chat-web-push.md), Phase 1, which says
"track it in its own task under `src/dms/planning/`"). Two generic pieces, neither knowing about chat:

1. **An after-write hook** an app registers (`DMS_WRITE_HOOK`), so app code can react to a row being
   written (chat: push a mention to the person's phone).
2. **Web Push**: store a device's push subscription per user and per topic, send to it with VAPID keys,
   and show what arrives through the site's existing service worker (`/sw.js`).

## Design (as built)

### The write hook

- `src/writeHook.js`: `setWriteHook(fn, ctx)`, `runWriteHook(app, msg)`.
- Loaded in `src/index.js` from `DMS_WRITE_HOOK`, the same shape as `DMS_PAGE_DELETE_HOOK`: a CJS module
  resolved against cwd whose default export is one function.
- Called from `notifyAll`, the one place both write paths (the Falcor create/edit/delete calls and
  `/sync/push`) broadcast a committed change. So it runs after the commit, for every row write, on both
  paths.
- The event is `{ action: 'I'|'U'|'D', app, type, id, data, revision }`, with `data` the whole row as it
  now stands, or null for a delete. `ctx` is `{ controller, authDb, push }`.
- Not awaited. Errors are logged and never reach the writer.
- Why not a plugin entry: the compiled-in chat plugin has no server-side registration (only installed
  plugins' `server` entries are loaded, as data types). The env-var route matches the page-delete hook,
  and dms-template's Dockerfiles set it.

### Web Push

- **Store**, in the auth database: `push_subscriptions (endpoint, topic, user_email, p256dh, auth, url,
  label, created_at)`, with primary key `(endpoint, topic)`. In the create scripts and both migrate files.
  It is deleted with the user (`deleteUser`).
  - A topic is the caller's string (chat uses `chat:<app>:<instance>`).
  - `url` is the page the device subscribed from, so a sender can link back to the right site.
  - A user keeps at most 20 devices per topic.
  - Not stored in preferences, as the parent task planned: preferences are written whole per key by the
    client, so two devices subscribing could drop each other's subscription. Rows don't.
- **`src/push/index.js`**: `enabled`, `publicKey`, `subscribe`, `unsubscribe`, `devices`, `hasDevices`,
  `emailsByUserId`, `sendToUser`.
  - Sending uses the `web-push` package (3.6.7, added to dms-server's dependencies).
  - A device the push service answers 404/410 for is deleted.
  - Without all three VAPID variables push is off.
- **Auth routes** (`auth/handlers/push.js`, `auth/routes/push.routes.js`):
  - `POST /push/key` (open).
  - `/push/subscribe` (token).
  - `/push/unsubscribe` (`{endpoint, topic?}`, no token: the endpoint is the device's own secret, and a
    device signing out has no token left).
  - `/push/devices` (token).
  - `/push/devices/remove` (token, own devices only).
  - `/push/test` (token).
- **Service worker**: the site's existing `/sw.js` (`routes/appSettings`, from site-app-settings-pwa.md)
  gains `push` (show `{title, body, tag, url, icon}`) and `notificationclick` (focus a tab already on the
  link, else navigate an open tab of the site, else open a window). Links are same-origin only.
  - It does not skip showing when a tab is focused: Chrome requires every push to show something
    (`userVisibleOnly`). Senders hold and recheck instead.
- **Client** (`packages/dms/src/utils/webPush.js`, exported from the package):
  - `pushSupport` ('ok' | 'home-screen' on an iPhone/iPad not added to the Home Screen | 'unsupported').
  - `subscribePush`: registers `/sw.js`, and re-subscribes if the server's key changed.
  - Also `unsubscribePush`, `listPushDevices`, `removePushDevice`, `testPush`, `dropPushOnSignOut`.
- **Sign-out** (`patterns/auth/pages/authLogout.jsx`) drops this device's subscription (every topic), so
  a shared computer stops getting the last person's notifications.

## Files

| File | Change |
|---|---|
| `dms-server/src/writeHook.js` | new |
| `dms-server/src/index.js` | load `DMS_WRITE_HOOK`; call it from `notifyAll` |
| `dms-server/src/push/index.js` | new: store and send |
| `dms-server/src/auth/handlers/push.js`, `auth/routes/push.routes.js`, `auth/index.js` | the `/push/*` routes |
| `dms-server/src/auth/utils/queries.js` | `deleteUser` removes the user's devices |
| `dms-server/src/db/sql/auth/auth_tables{,.sqlite}.sql`, `migrate_auth_core{,.sqlite}.sql` | `push_subscriptions` |
| `dms-server/src/routes/appSettings/index.js` | `/sw.js`: push + notificationclick |
| `dms-server/package.json` (+ lock) | `web-push`; `test:push`, and `test-push.js` in `npm test` |
| `dms-server/tests/test-push.js`, `tests/CLAUDE.md` | new test, listed |
| `dms/src/utils/webPush.js`, `dms/src/index.js` | client helpers, exported |
| `dms/src/patterns/auth/pages/authLogout.jsx` | drop the device's push on sign-out |
| `documentation/dms-server-env.md`, `documentation/extension-points.md`, `dms-server/.env.example` | `DMS_WRITE_HOOK`, `VAPID_*`; the write hook row |

## Testing checklist

- [x] `tests/test-push.js`, 14/14:
  - key null without VAPID keys;
  - subscribe needs a token and valid input;
  - devices per user and topic, 20 kept;
  - send with per-device links;
  - a 410 device removed, a 500 kept;
  - `/push/test`;
  - unsubscribe by endpoint;
  - the hook gets the parsed row, and a throwing hook never reaches the writer.
- [x] `npm test` passes, except `test-config-dirs.js`, which fails under the suite's preload before this
      change as well (run without it: exit 0). `test-schema-drift.js` passes with the new table.
- [x] Live, a throwaway dms-server on :5599 (test SQLite databases, scratch VAPID keys, 2026-12-08):
  - the hook loads;
  - `/push/key` answers the key and `/sw.js` has the push handler;
  - Falcor creates and edits reach the hook with full rows;
  - a subscribed device plus a mention on a membership row led, after the hold, to an encrypted send
    to the device's endpoint. It failed only at DNS, since the endpoint was fake.
- [ ] A real browser: subscribe, receive, tap through (chat-web-push.md's checklist).
- [ ] Postgres: the migration on an existing auth database (`IF NOT EXISTS`, so re-runs are safe).

## Log

- **2026-12-08**: filed and built in one session, at the owner's "implement the chat web push task".
