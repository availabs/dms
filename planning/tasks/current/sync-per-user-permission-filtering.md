# Sync: bootstrap, delta, push and WebSocket apply no per-user permissions

**Initiatives:** [dms_data_safety](../../../../../planning/initiatives/dms_data_safety.md) · **Status:** doing · **Created by:** shaunak.sangdod@gmail.com · **Edited by:** amuro@albany.edu

**Project:** DMS library (`src/dms` submodule) · **Topics:** dms-server (sync), api (client sync)

> **2026-12-22 — built, waiting on a commit and a deploy.** Sync reads, broadcasts and live-edit rooms now follow the
> same grants as the Falcor reads and the saves.
>
> - **Server reads:** `/sync/bootstrap` and `/sync/delta` judge every row (`routes/auth` `readableItems`), always
>   enforced. A section follows its page. With `stubs=1` a blocked page or pattern goes out as the stand-in Falcor
>   serves (`routes/auth/noAccess.js`, one copy for both). Judging 20,000 rows took about 0.3 s.
> - **Socket:** a client says who it is (`auth` message). A change's contents go only to who may read the row; everyone
>   else gets a notice. Joining a room needs read, changing it needs what a save needs; a refusal is said.
> - **Browser:** the local copy belongs to one identity and is fetched again when someone signs in or out; rows the
>   server keeps back are removed; a grant change brings a full fetch. A page room that was refused, or never
>   answered, is no longer used to save the page's section list.
> - **CLI:** room sync sends its token and app.
> - **Tests:** `tests/test-sync-access.js` (12, on SQLite and Postgres), `packages/dms/tests/syncAccess.test.js` (9).
>
> **Deploy order: sites first or together, then servers.** An older open tab on an updated server keeps working, but
> after signing in without a reload it may miss pages it couldn't see before, until its site is updated.
>
> **Still open:**
> - [ ] `DMS_SYNC_ROOMS=enforce` on each server, once every site runs the new client. It extends the room checks to
>   older clients, whose page editor can't be told no and could save an empty section list. `unidentifiedRoomJoins` in the `[sync-stats]` line should stay at zero first.
> - [x] A section shared by an open and a restricted page follows either one, whichever saved it last (2026-12-22, with
>   [section-reads-follow-their-page.md](../completed/section-reads-follow-their-page.md)).
> - [ ] Not tried in a real browser: signing in and out with a page open, on a sync-enabled site.
> - The same rule for sections on the Falcor side is its own task:
>   [section-reads-follow-their-page.md](../completed/section-reads-follow-their-page.md).
> - Rooms of two apps whose rows share an id: [sync-rooms-cross-app-item-id-collision.md](./sync-rooms-cross-app-item-id-collision.md).

> Found 2026-09-30 while implementing
> [admin-granular-permissions.md](../completed/admin-granular-permissions.md), which widened the Falcor pattern read
> gate and needed to know whether sync applies the same gate. It doesn't apply any.

## Objective

Make the sync path honour the same read rules as Falcor (`dms-server/src/routes/dms/dms.route.js`), so
turning sync on (`VITE_DMS_SYNC=1`) doesn't hand restricted rows to users who can't read them. Close
the matching write, WebSocket and browser-storage gaps, or hand them to the task that owns them.

## Current state (read 2026-09-30)

**Falcor reads are gated.** In `dms.route.js` `dataByIdResponse`, a pattern row (other than auth and
admin) that the user can't read (`view-page`, or since 2026-09-30 any admin pattern permission)
comes back as a `no-access` stub carrying only routing and branding fields. A page row needs `view-page`
on its pattern merged with the page's own grants, and otherwise comes back as the string `'no-access'`.
The `length`, `byIndex` and `options` routes filter pages the same way.

**Sync reads are not.** `dms-server/src/routes/sync/sync.js`:
- `GET /sync/bootstrap?app=…[&skeleton|&pattern|&type]` returns **every row in scope in full**: the site
  skeleton, all pattern rows, and all pages and components of a pattern (drafts included). Scope is
  chosen by the caller. With no scope it returns the whole app's main table.
- `GET /sync/delta?since=N` returns every `change_log` entry after N in scope, with full `data`.
- Their only check is `requireAuth` (`sync.js:175`, `DMS_SYNC_AUTH === '1'`), which requires *any*
  logged-in user. With the env var unset (the default), anonymous callers get everything too.
- No `authPermissions` evaluation, no stubs, no `view-page`.

**Sync writes.** `POST /sync/push` (insert/update/delete) checks the same `requireAuth`, and deletes
always require *some* login. There's no per-row authorization, so this is the sync-side twin of defect B
in [auth-permission-chain-and-unguarded-writes.md](./auth-permission-chain-and-unguarded-writes.md).

**WebSocket.** `dms-server/src/routes/sync/ws.js` has no token or user handling at all:
- `subscribe {app, pattern?}` → every later `change` broadcast for that app or pattern, **with the full
  item**.
- `join-room {itemId}` → the item's full Yjs state (`yjs-sync-step2`), and later `yjs-update`s are relayed
  **from** the client to everyone in the room, so anyone can edit.

**Browser store.** `packages/dms/src/sync/idb-store.js` uses one IndexedDB database named `dms-sync` per
origin, shared by every user of that browser. Logout (`auth/pages/authLogout.jsx`) only removes
`localStorage.userToken`; synced rows stay.

## How this causes problems

1. **Restricted content could be read directly**, on any server, whether or not its site turns sync on. Also exposed:
   - each pattern's `authPermissions` (group names, user ids)
   - its `filters`, `config` (the fields the Falcor stub deliberately withholds) and its `dmsEnvId`
2. **Restricted content persists in the browser.** With sync on, a user whose view is restricted still
   has the full rows in `dms-sync`. The UI hides them (client-side checks such as `view.jsx`
   `isUserAuthed`), but devtools shows them. They also survive logout, so the next person on a shared
   machine inherits the previous user's copy, and they will see it if their own access checks pass
   locally.
3. **Live edits are broadcast to everyone.** Every subscriber of an app gets every change to a restricted
   row as it happens, full item included. Yjs rooms give read *and* write access to any item by id.
4. **Writes bypass authorization** through `/sync/push` and Yjs updates. This is independent of reads,
   and any read filtering is moot while it's open.
5. **Sync-on and sync-off sites behave differently.** Falcor gives a restricted user a `no-access`
   stub. Parts of the client key on that (e.g. `render/spa/utils/index.js` doesn't add the public
   `view-page` default to stubbed patterns). With sync on, that user gets the full row and the client
   decides from the real `authPermissions` instead. That mostly lands on the same answer, but it's two
   code paths for one rule, so bugs can hide in either.

## Why adding filtering isn't a one-line change

Things a naive "filter rows in bootstrap/delta" would break:

1. **Watermark gaps after a grant.** Delta is `revision > since`. If a row is filtered out for a user and
   they're granted access later, no new revision touches that row, so they never receive it. The same
   silent, permanent gap the bootstrap watermark comment in `sync.js` warns about. Any change to what a
   user may see has to force a scoped re-bootstrap. That includes their groups, a pattern's
   `authPermissions`, or a page's.
2. **Revocations.** Rows the user could read yesterday are already in their local store. Filtering new
   deltas doesn't remove them. The server has to send removals ("this id is no longer visible"), or the
   client has to purge and re-bootstrap the scope.
3. **A pattern's grants decide its pages.** An edit to a pattern row's `authPermissions` changes the
   visibility of every page under it, but the delta carries only the pattern row.
4. **Stub or omit.** Pattern rows must stay routable, the same reason Falcor returns a stub. Writing a
   stub into the shared `dms-sync` store could overwrite a full copy cached for another user. Omitting
   pages is simpler, but then the local store can't tell "restricted" from "deleted".
5. **A per-user store is needed first.** Filtering is pointless while all users of a browser share one
   `dms-sync` database. Key the database by user (and anonymous), and wipe or switch it on
   logout/login. Pending offline mutations queued by one user must not flush under another's token.
6. **Cost.** Full-app bootstraps would evaluate permissions per row, and every page row needs its
   pattern's grants. Reuse the per-response cache from `dms.route.js` (`patternAuthCache`). WebSocket
   broadcasts become per-client work. `ws.js` already had allocation problems with shared broadcasts
   (see [sync-ws-broadcast-split-row-payload.md](./sync-ws-broadcast-split-row-payload.md)).
7. **Keep one rule.** Mirror `dms.route.js`'s checks in a shared server helper, so Falcor and sync can't
   drift. The server's `isUserAuthed` has its own "unconfigured → allow" rule, which must stay identical
   in both.
8. **Auth and admin rows** are never stubbed on the Falcor side (they hold routing and branding only).
   Keep that exemption.
9. **Turning on `DMS_SYNC_AUTH=1`** alone would break anonymous visitors on public sync-enabled sites.
   It isn't a fix by itself.

## Proposed changes

### Phase 0 — Measure
- [ ] List which deployments run with `VITE_DMS_SYNC=1` and which servers set `DMS_SYNC_AUTH=1`.
- [x] Reproduced on a scratch server, and kept as a test (2026-12-22).

### Phase 1 — Server read filtering
- [x] Extract the row-visibility logic from `dms.route.js` `dataByIdResponse` into a shared helper, e.g.
  `canReadRow({ user, row, subdomain, patternAuthCache, controller })` → `'full' | 'stub' | 'hidden'`, used
  by both Falcor and sync.
- [x] `/sync/bootstrap` and `/sync/delta`: restricted pattern rows → the same stub fields; restricted
  pages and components → dropped. Resolve `user` from `req.availAuthContext` even when `DMS_SYNC_AUTH` is
  off.
- [x] Decide: does the subdomain come from a query param or the `Host` header? Falcor resolves
  subdomain-keyed grants per subdomain.

### Phase 2 — Client store per user

(Done differently: one store, re-fetched on a change of identity, instead of one database per user.)

- [x] Namespace IndexedDB by user id (and `anon`), e.g. `dms-sync:<userId|anon>`.
- [x] On logout or user switch: close, then switch or delete the store, and clear pending mutations.
- [x] On login: bootstrap into the user's own store.

### Phase 3 — Visibility changes
- [x] When a delta touches a pattern row's `authPermissions` or a page's, or when the user's groups
  change (the token refreshes with different groups), re-bootstrap the affected scope.
- [x] Server-side removals: consider a `hidden` change type in delta, so revoked rows are deleted locally.

### Phase 4 — WebSocket
- [x] Authenticate the WS connection (token on connect or in `subscribe`).
- [x] Filter `change` broadcasts per client with the Phase 1 helper.
- [x] `join-room`: require read access to join, and edit access to relay `yjs-update`.

### Phase 5 — Writes
- [x] `/sync/push` per-row authorization. Do this **together with defect B**
  ([auth-permission-chain-and-unguarded-writes.md](./auth-permission-chain-and-unguarded-writes.md)) so
  Falcor and sync writes use one rule. Don't solve it twice.

## Files likely to change

| File | Change |
|---|---|
| `packages/dms-server/src/routes/dms/dms.route.js` | extract the visibility helper |
| `packages/dms-server/src/routes/sync/sync.js` | filter bootstrap/delta; later push authorization |
| `packages/dms-server/src/routes/sync/ws.js` | connection auth, per-client broadcast filter, room access |
| `packages/dms/src/sync/idb-store.js`, `sync-manager.js`, `index.js` | per-user store, re-bootstrap triggers |
| `packages/dms/src/patterns/auth/pages/authLogout.jsx` | clear or switch the local store |

## Testing checklist

- [ ] Server: anonymous and unprivileged bootstrap of a restricted pattern returns a stub pattern and no
  pages; a `view-page` user gets both in full. Same for delta.
- [ ] Server: WS subscriber without access receives no `change` for restricted rows; `join-room` refused.
- [ ] Grant then re-sync: the newly visible page arrives (no watermark gap).
- [ ] Revoke then re-sync: the page is removed from the local store.
- [ ] Browser: log in as A (restricted content cached), log out, log in as B → B's store holds none of
  A's rows.
- [ ] Public sync-enabled site: anonymous visitors still load public pages.
- [ ] Performance: full-app bootstrap time before and after on a large app.
