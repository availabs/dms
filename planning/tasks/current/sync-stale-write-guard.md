# Stale-write guard: no client write may silently overwrite a newer row

**Initiatives:** [plat_tenant_hub](../../../../../planning/initiatives/plat_tenant_hub.md) · **Status:** doing · **Created by:** amuro@albany.edu · **Edited by:** amuro@albany.edu

**Topic:** local-first / dms-server · **Started:** 2026-11-29

## Objective

A write from a client that hasn't seen the row's current state must not replace that state. Today every update,
through `/sync/push` and through `dms.data.edit`, is last-writer-wins with no check of what the writer last saw, so a
queued, replayed or stale edit overwrites newer data with no error. Add a guard in DMS itself (owner, 2026-11-29:
"We need a guard in the dms system for this"): the server refuses an update based on an out-of-date row, and the
client stops producing such updates and recovers when one is refused.

Linked to `plat_tenant_hub` (owner's choice, 2026-11-29): it surfaced on a hosted hub (hub.wcdb.fm), and hubs are
where external tooling (copy scripts, migrations, `register-formats`, plugin installs) writes rows that open
browsers don't know about. The broader page-editing race is in
[concurrent-page-editing-data-loss.md](./concurrent-page-editing-data-loss.md) (`dms_data_safety`, stopped), which
names the same gap ("`setDataById`'s shallow `jsonMerge`-based `UPDATE` (no optimistic concurrency check …)") but
treats it as background; this task is the fix.

## The incident (2026-11-29, hub.wcdb.fm, app `wcdb`)

Task that hit it: `dms-template/planning/wcdb/tasks/current/hub-wcdb-plugin-and-site-copy.md`.

1. A script copied the WCDB site's patterns into the hub's database directly, then set the site row's (id 1, type
   `hub:site`) `patterns` from `[2, 3]` to `[2, 3, 1471744, 1685618, 1964303]`. It wrote no `dms.change_log`
   entries at first.
2. The container was restarted (19:02:57 UTC). Within ~2 s one browser (10.16.0.206, Chrome 149, Linux, **not
   signed in**: the pushes carry no user) pushed the site row **three times** through `/sync/push` (change_log
   revisions 46–48, `auth_state = 'sync'`), with `patterns: [2, 3]`. `jsonMerge` replaced the array; the three
   new patterns vanished from the site.
3. The copy script was fixed to write change_log as the server does (an `I` per copied row, a `U` for the site
   row); revision 48 → 934, and `/sync/delta?since=48` returned the 886 changes. The site row was restored.
4. Restart #2 (19:30:34) and restart #3 (19:42:49, after the user cleared the browser cache): **the same three
   pushes each time** (revisions 936–938, 940–942), byte-identical to 46–48 (`md5(data::text)` =
   `fb7ac2d0a1670dac9e002e3522900033`), reverting `patterns` again. Each was logged by the server as
   `[auth] would-deny edit site 1 hub:site user=anon …` and **allowed**, because `DMS_AUTH_MODE` is `log`.
5. The SSR route cache was built from the reverted row right after each boot, so `/`, `/admin`, `/datasets`
   rendered `404 - Not Found` (the cache is dropped only by `noteChange` from the server's own writes; an external
   write never reaches it).

## The second incident (2026-11-30, the same browser, signed in)

The hub had been switched to `DMS_AUTH_MODE=enforce` after the first incident, and the owner had closed the tabs
on that PC (10.16.0.206, the on-air computer). Its IndexedDB was never cleared.

1. 2026-11-30 13:40–13:44 EST: the PC kept pushing the same site row: **42 × 401** from `/sync/push` (signed out,
   refused under `enforce`).
2. The owner signed in on that PC (as `amuro@albany.edu`, user 307). From 18:44:14 to 18:47:38 UTC the queued
   push went through **12 times** (change_log revisions 951–963, `created_by` 307, `auth_state 'authenticated'`,
   ip 10.16.0.206), each with `patterns: [2, 3]`. Its delta reads asked `since=949`.
3. The public site (hub.wcdb.fm and the just-moved www.wcdb.fm) rendered on the server and then 404'd in every
   browser once the client loaded the site row: `wcdb_main`, `data` and `station_admin` were gone from it. Only the
   site row was touched; the pattern rows were intact.
4. Restored through `dms.data.edit` from revision 950 (the last row with five patterns; revision 959, an app-icon
   upload, had landed on top of the bad row, so only `patterns` was put back), revision 964.

What this adds:

- **`enforce` only postponed it.** A refused push stays queued: `sync-manager.js` keeps 401/403 retryable on
  purpose ("because a login may follow", `PERMANENT_PUSH_STATUSES`). So a mutation queued a day earlier, by a
  signed-out tab, was replayed **under the identity of whoever signed in next**. The judge saw an authorized
  admin; nothing could tell it the edit was a day stale (F1).
- **F3 is partly explained**: the queue doesn't need to be re-created; it is simply never drained while pushes are
  refused, and nothing ages it out. Whether the mutation was re-queued by a component on load (yesterday's
  identical pushes after each restart) is still open (Phase 0).
- **A new gap, F4: a queued mutation has no owner.** It is pushed as whoever is signed in at flush time, not as
  whoever made it.

So the failures combined (F4 added 2026-11-30):

| # | Failure | Where |
|---|---|---|
| F1 | An update is applied whatever the writer last saw: no version check | `dms-server routes/sync/sync.js` push `U` (`UPDATE … SET data = jsonMerge(data, $1)`), `dms.controller.js setDataById` (`dms.data.edit`) |
| F2 | A queued update carries the **whole merged document** (`localUpdate`: `applyLocal(id, data)` → `JSON.stringify(merged)`), so it reverts keys the user never touched | `packages/dms/src/sync/sync-manager.js localUpdate`, `pushMutation`, `flushPending` |
| F3 | A queued mutation is never drained while its push is refused (401/403 retry forever, by design) and never ages out; replayed on every reconnect. Whether it is also re-created on load is **not yet root-caused** | `sync-manager.js PERMANENT_PUSH_STATUSES`, `flushPending`, `removePending` / `idb-store.js findFirstPendingMutation` (`IDBKeyRange.only(itemId)`), or a component re-writing the site row on reconnect |
| F4 | A queued mutation carries no record of who made it; it is pushed as whoever is signed in when the queue flushes | `sync-manager.js localUpdate` / `pushMutation` (`pending_mutations` rows) |

Ruled out: server-side Yjs state (`dms.yjs_states` is empty on the hub); a script or this machine (the pushes come
from 10.16.0.206's Chrome). Not caused but allowed by: `DMS_AUTH_MODE=log` (anonymous writes pass, logged); under
`enforce` the same push lands as soon as anyone signs in on that browser (second incident).

**Only F1 is on the server, and it alone would have stopped both incidents**: each push was based on a row the
browser last saw before the copy, and a base check refuses it whoever sends it. F2–F4 are the client's.

Existing guard that does **not** cover this: `controller.assertRowUnchanged(tx, table, id, expect)` checks that the
row didn't change between the server's own authorization read and its write (a TOCTOU guard). `expect` comes from
the server's read, not from the client, so a stale client passes it.

## Scope

**In:**
- Server: optimistic concurrency on every update path (`/sync/push` `U`, `dms.data.edit`, the edit in
  `dms.data.massedit` if it takes per-row data), a defined conflict response, and a mode switch so old clients
  aren't broken on day one.
- Client: send the base version with every update, queued or direct; push **patches** (changed keys) not the
  merged document; handle a conflict (drop the queued mutation, take the server row); drop or rebase queued
  mutations a delta has overtaken.
- F3's root cause, found with a reproduction, and fixed.
- An external writer's contract: what a script that writes rows directly must do (change_log entry, version bump)
  so browsers and the SSR cache see it, written into `dms-server/src/scripts/README.md`.

**Out:**
- Merging concurrent edits of the same key (CRDT or per-array-element merge): conflict detection only. Page
  sections' array merging stays with `concurrent-page-editing-data-loss.md`.
- `DMS_AUTH_MODE` defaults: a per-deployment decision. (Under `enforce` the anonymous pushes above are refused,
  but a signed-in stale tab would still overwrite: the guard is needed either way.)
- Split-table (`…:data`) rows: dataset rows have their own write paths and history; revisit after.

## Current state (read 2026-11-29, dms `e9346d48`)

- **`/sync/push`** (`routes/sync/sync.js` ~600–780): body `{ action, item: { id, app, type, data } }`. `U`:
  `assertRowUnchanged` (server's own read), then `UPDATE … SET data = jsonMerge(data, $1), updated_at = now()`
  `RETURNING *`, `sweepDeclaredChildren`, change_log `INSERT`, broadcast. Answers `{ item, revision }`. Postgres
  returns `bigint` ids as strings (no `setTypeParser` in `db/adapters/postgres.js`).
- **`dms.data.edit`** (`dms.route.js:497` → `dms.controller.js setDataById(id, data, user, app, type, reqMeta,
  { changeHistory, expect })`): the same shallow merge; `expect` is again the server's own read.
- **Client** (`packages/dms/src/sync/`): `localUpdate(id, data)` merges `data` into the item's Yjs doc
  (`applyLocal`) and queues `{ item_id, action: 'U', app, type, data: <whole merged doc> }` in IndexedDB
  `pending_mutations`, then `pushMutation`. On success `removePending(serverItem.id || item.id, action)` deletes the
  lowest matching queued row (`findFirstPendingMutation`: `IDBKeyRange.only(itemId)`, so `"1"` ≠ `1`). Statuses 400,
  404, 409, 410, 422 discard the mutation (`PERMANENT_PUSH_STATUSES`); others retry with backoff. `flushPending`
  runs at startup and reconnect and pushes **every app's** queued rows (`sync-discard-local-data.md` Phase 4).
- **Rows carry `updated_at`** (timestamptz; bootstrap and delta items include it; JSON carries milliseconds, the
  column microseconds). change_log revisions are per server, compacted after 30 days.

## Proposed design

### 1. The version a client writes against

Options (decision D1 below):

| Option | How | For | Against |
|---|---|---|---|
| **A. `updated_at`** | client sends `base_updated_at` (the value it last received); server compares `date_trunc('milliseconds', updated_at)` | no schema change; every write path already bumps it; an external script that sets `updated_at` is caught | a script that doesn't touch `updated_at` isn't; ms truncation |
| **B. content tag** | server sends `etag = md5(data::text)` with every item (bootstrap, delta, Falcor byId); client sends it back | catches **any** change, even a raw SQL write that touches nothing else | one hash per row read; Falcor responses grow by a field |
| **C. row `version` column** | integer bumped on every write (trigger or code) | exact, cheap | migration on every app table; a raw write without the trigger isn't caught unless it's a trigger |

*Recommended: B* (it's the only one that also catches today's case: a script writing the row directly), with A as
the fallback if hashing every read is too costly on large apps (measure on `mitigat-ny-prod`).

### 2. Server: refuse an update on a stale base

- `/sync/push` `U` and `D`, `dms.data.edit`: if the request carries a base and the row's current tag differs,
  refuse with **409** `{ error: 'stale', current: <row> }` (the current row lets the client heal without another
  round trip). Checked inside the write transaction (`SELECT … FOR UPDATE`, beside `assertRowUnchanged`).
- **No base sent** (old clients, scripts): one setting, `DMS_STALE_WRITES` = `log` (default first: allow, log
  `[sync] update without base …` and count it in the access log) → `enforce` (refuse 428 Precondition Required).
  Same rollout as `DMS_AUTH_MODE`: `log` until the access log shows no un-based writes from current clients.
- `I` with a client id that already exists (`ON CONFLICT … DO UPDATE`): treat as an update and apply the same
  check, so a replayed create can't overwrite either.

### 3. Client: write against a base, push patches, heal on 409

- Every item in IndexedDB keeps the base it was last synced at (`etag`/`updated_at` from bootstrap, delta, push
  response). `localUpdate` records `{ item_id, action, app, type, patch: <only the keys passed in>, base }` in
  `pending_mutations`; `pushMutation` sends `patch` and `base`. The server's `jsonMerge` already merges a partial
  object, so a patch is a drop-in.
- Several queued patches for one row: send in order; each successful push returns the new base for the next.
- On **409 stale**: write the returned row into IndexedDB and the Yjs doc (`applyRemote`), drop the mutation,
  and surface it ("This was changed elsewhere; your edit to <keys> wasn't saved") through the sync status the
  editors already show, instead of a silent discard.
- Each queued mutation records **who queued it** (user id, or anonymous). `flushPending` pushes only the current
  user's mutations; others are kept untouched until that user signs in again, or dropped after a set age, with a
  notice (F4). A mutation older than a set age (proposed 24 h) is dropped with a notice rather than pushed (F3).
- On a **delta** that carries a newer version of a row with queued mutations: drop those whose keys the delta
  changed (and tell the user, as above); rebase the rest onto the new base.
- Normalize ids to one type before any IndexedDB key lookup (store and look up `Number(id)` for main-table rows),
  covering the `"1"` vs `1` hazard in `findFirstPendingMutation`.

### 4. External writers

`dms-server/src/scripts/README.md` gains "Writing rows from a script": write through the server (Falcor or
`/sync/push` as a signed-in user), or, when writing SQL directly, also bump the version (B: nothing to do; A:
`updated_at = now()`), append a `dms.change_log` entry per row (`I`/`U`, data snapshot as `changeLogData`), and
restart or notify the server so the SSR route cache drops (`noteChange`). Worked example:
`dms-template/src/plugins/wcdb/theme/scripts/copy-site-from-mercury.mjs`.

## Phases

### Phase 0: Reproduce F3 — PARTLY (root cause found by reading; no live reproduction)

**Finding (2026-12-01):** Postgres serves bigint ids as strings (the hub's `/sync/bootstrap` answers `"id": "1"`),
the editor calls `localUpdate` with whichever spelling it holds, and IndexedDB keys are type-strict. A `U` queued
under `1` was pushed, accepted, and then `removePending(serverItem.id = "1")` found nothing
(`findFirstPendingMutation`: `IDBKeyRange.only("1")`), so the mutation stayed queued and `flushPending` (run at the
end of every skeleton bootstrap, i.e. every page load) pushed it again: the identical payload (md5
`f9e9d3db…`) on every load, 2026-11-29 to 2026-12-01. Fixed in Phase 3 (pushes remove their queue row by its own
id; every by-id lookup tries both spellings). What queued the stale full-row copy of the site row in the first
place (which editor wrote the site row on 11-29 with `patterns: [2, 3]`) is not identified; with patches, bases
and the server check it can no longer overwrite anything.

- [ ] Local dms-server + Vite with `VITE_DMS_SYNC=1`, a site whose site row a browser has loaded; change the row
      outside the server (SQL); restart the server; watch `/sync/push` from the browser (DevTools network +
      `[sync]` logs with `_DEV`). Record what pushes, from which code path (`flushPending` vs a component calling
      `localUpdate` on reconnect), with which `item_id` type, and whether `removePending` finds the queued row.
- [ ] Same with the hub's conditions: per-app Postgres, signed out, admin `/list` open.
- [ ] Write the root cause here; if it's the id type, the fix is part of Phase 3.

### Phase 1: Decide D1 (version) and D2 (rollout) — DONE (B; enforce on the hub; R1 added)

### Phase 2: Server guard — DONE (2026-12-01; env docs pending)

- [x] `src/routes/sync/rowTag.js` (new): `rowTag(data)` = sha1 (base64url, 22 chars) of the parsed data with keys
      sorted, so Postgres jsonb and SQLite text give the same tag; `withTag(item)`; `staleWritesMode()`.
- [x] Tags on every row the sync routes serve: bootstrap items, delta changes (`changes.map(withTag)`, after the
      reach filter), the push response and its broadcast, and the controller's `appendChangeLog` broadcast. The
      WebSocket strips `tag` wherever it strips `data` (split rows, reach-limited rows).
- [x] `/sync/push`: on a stored row (`U`, `D`, and `I` onto an existing id), after the permission guard (so only an
      editor is shown the row): `item.base` ≠ the stored row's tag → **409** `{ code: 'DMS_STALE_BASE', current }`;
      no base → logged under `log`, **428** `{ code: 'DMS_BASE_REQUIRED', current }` under `enforce`. `current` is
      the stored row with its tag. The stored-row read is now `SELECT *` (the 409 needs the whole row). A retry after
      `DMS_STALE_ROW` re-reads, so a concurrent write turns into a 409, never an overwrite.
- [x] `dms.data.edit` takes an optional 5th argument `{ base }`: a stale base throws (`status 409`, `stale: …`).
      **Design note:** only `/sync/push` enforces a missing base. Falcor edits are direct and not queued, and the
      browser's Falcor reads carry no tags yet, so requiring a base there would refuse every non-sync edit, the CLI
      and scripts. Follow-up: tags on Falcor `byId` reads and `dmsDataEditor` sending them.
- [ ] `DMS_STALE_WRITES` in `documentation/dms-server-env.md` and dms-template's `.env.example`.
- [x] Tests (`tests/test-sync.js`): `testServedRowsCarryTags`, `testStaleBaseIsRefused` (U, D, replayed I; the row
      is not overwritten; 409 carries the current row), `testNoBaseModes` (log allows; enforce 428 with the current
      row; a create needs no base; a based update passes), `testFalcorEditTakesABase`. SQLite and Postgres
      (`postgres-docker.js`, port 5499): 135 passed, 2 failed — the 2 are pre-existing (same on `master` without
      these changes: `testServerNotifyWiringReachesTheRouteController`, "src/index.js sets notifyChange on
      dms.route.js's exported controller").

### Phase 3: Client — DONE (2026-12-01)

- [x] `idb-store.js`: records keep `tag` (`upsertItemNow`, `upsertItemsFromServer`, `applyChangeBatch`); `altId`
      and both-spellings lookups (`getItem`, `updateItemData`, `findFirstPendingMutation`,
      `getPendingMutationsForItem`); `addPendingMutation` returns the queue id; new `getPendingMutation`,
      `deletePendingMutationsForItem`, `rebasePendingMutations`, `setItemTag`, `clearRevisionWatermarks`.
- [x] `sync-manager.js`: tags carried in from bootstrap / delta / broadcast / push answers; `localUpdate` queues
      and pushes the **patch** (keys passed) with `base` = the record's tag and `user`; `localDelete` too;
      `pushSerialized` (one push per row at a time); `pushMutation(action, item, mutationId)` reads the base at
      send time and removes its queue row by id; on success `setItemTag` + `rebasePendingMutations`.
- [x] R1: `healStale` on 409/428 with `current`: server row into the mirror (one copy, the server's id spelling)
      and the Yjs doc (`applyRemote`), every queued edit of the row dropped, invalidation, `reportConflict`.
      `getConflicts` / `onConflict` / `dismissConflicts` (exported from `sync/index.js` too). 428 added to
      `PERMANENT_PUSH_STATUSES` (a 428 without `current` is discarded, not retried).
- [x] User menu (`userMenu.jsx`, theme keys `syncConflictWrapper/Icon/Label`, in the defaults spread under site
      themes): "N edits were not saved: changed elsewhere first, so the latest version is shown. Dismiss", and the
      ring turns red (`syncRingStale`) while any are listed.
- [x] F3/F4 in `flushPending`: edits older than 24 h dropped (`expired`); another user's held (`user` ≠ the token's
      email; `'anon'` signed out); legacy rows (no `user`, no `base`) pushed once, which an `enforce` server answers
      with 428 → healed. Status stops showing "syncing" for held edits.
- [x] `ensureTaggedMirror()` (run by `initSync` before the skeleton): once per profile, clears the revision
      watermarks so every scope re-bootstraps in full and every row gets a tag.
- [ ] `flushPending` limited to `_app` (`sync-discard-local-data.md` Phase 4) — not done here.
- [ ] Delta overtaking queued edits: not rebased; a queued edit whose row changed remotely is refused at push and
      healed (conservative: the edit is reported, not merged).
- [x] Tests `packages/dms/tests/syncStaleWriteGuard.test.js` (vitest, 9/9): patch + base; a second queued edit
      rebased, not refused; 409 and 428 heal (server row in mirror and Yjs, queue emptied, one push, conflict
      reported, dismiss); another user's edit held; a day-old edit dropped and reported; a legacy edit pushed once
      and healed on 428; a broadcast sets the tag; the one-time re-fetch. Existing sync tests unchanged
      (`syncDeltaConvergence` 2 and `userMenus` 2 failures are pre-existing: same on `master`).

### Phase 4: External writers + rollout — IN PROGRESS

- [x] `dms-server/src/scripts/README.md` "Writing rows from a script (the stale-write guard)";
      `documentation/dms-server-env.md` and dms-template `.env.example`: `DMS_STALE_WRITES`. Module docs:
      `dms-server/src/routes/sync/CLAUDE.md`, `dms/src/sync/CLAUDE.md`.
- [x] Deployed to hub.wcdb.fm 2026-12-01 10:16 EST with `DMS_STALE_WRITES=enforce` (D2): image
      `wcdb-hub-ssr:t4b63a41a-d5565026a-c1f018f` (dms `5565026a`, local branch `stale-write-guard`, not pushed).
      Live check, signed in as an admin: bootstrap rows carry `tag`; the incident's push (site row, `patterns: [2, 3]`,
      no base) → 428 `DMS_BASE_REQUIRED`, and with an old base → 409 `DMS_STALE_BASE`, both with the current row;
      the site row kept its 5 patterns.
- [ ] Watch the on-air PC's next load (its legacy queued push should get 428 and be dropped), and a real browser
      edit through the new client (no "not saved" notice; the edit lands).
- [ ] Push `stale-write-guard` and merge (owner's call), then `enforce` on other hubs once their clients are updated.

## Decisions (owner)

- **D1 (2026-11-30): B, the content tag.** The server sends a hash of each row's `data` with every row it serves;
  the client sends it back as the base of an update.
- **D2 (2026-11-30): enforce on the hub now.** `DMS_STALE_WRITES` defaults to `log` (other servers keep working
  with old clients); hub.wcdb.fm is deployed with `enforce`, so an update with no base is refused there at once.
  A stale base is refused under both.
- **R1 (owner, 2026-11-30): the client corrects itself.** "If the client gets out of sync in this way and the
  server tells it, it corrects itself": on a stale refusal (409) or a no-base refusal (428) the client takes the
  server's current row into its mirror and its Yjs doc, drops the refused mutation (and any other queued mutation
  of that row), refreshes the row's dependants (invalidation), and tells the user. No retry loop, no manual reset.

## Files requiring changes

| File | Change |
|---|---|
| `packages/dms-server/src/routes/sync/sync.js` | base check on push; version in bootstrap/delta/push responses |
| `packages/dms-server/src/routes/dms/dms.controller.js` | `setDataById` (and `massedit` if per-row) base check; version in `byId` reads |
| `packages/dms-server/src/routes/dms/dms.route.js` | `dms.data.edit` takes the base |
| `packages/dms-server/tests/test-sync.js`, graph-harness tests | Phase 2 tests |
| `packages/dms/src/sync/sync-manager.js` | patches + base, 409 handling, delta rebase, `flushPending` per app |
| `packages/dms/src/sync/idb-store.js` | base on items; `pending_mutations` shape; id normalization |
| `packages/dms/src/api/index.js` | `dmsDataEditor`'s Falcor path sends the base |
| `documentation/dms-server-env.md`, dms-template `.env.example` | `DMS_STALE_WRITES` |
| `packages/dms-server/src/scripts/README.md` | "Writing rows from a script" |

## Testing checklist

- [ ] Server tests above pass (`npm test` in dms-server).
- [ ] Client: the incident reproduced (Phase 0) no longer reverts the row; the user sees the notice.
- [ ] Two tabs editing different keys of one row: both saved (patches). Same key: the second refused and told.
- [ ] Offline edit, then the row changes on the server, then reconnect: refused and healed, not overwritten.
- [ ] An old client (no base) under `log`: works, logged; under `enforce`: refused with 428, and the client discards
      it (add 428 to `PERMANENT_PUSH_STATUSES`).

## Progress log

- 2026-11-29 — created from the hub.wcdb.fm incident (above). Linked to `plat_tenant_hub` (owner's choice).
- 2026-11-30 — the second incident (above): the same browser's day-old queued push landed when the owner signed in
  there, under `enforce`, and took the public site down; restored from change_log revision 950. F3 partly explained
  (401/403 retried until a sign-in), F4 added (queued mutations have no owner). Owner asked for the gaps to be
  patched; decided D1 = B (content tag), D2 = enforce on the hub now, and added R1 (the client corrects itself
  when the server says it's stale). Status → doing.
- 2026-12-01 — overnight the same browser (now seen as 169.226.167.184) pushed the stale row again at 14:47 UTC;
  restored, and a background job restores the site row's patterns within 15 s until the guard is live (the
  nginx stopgap for the old IP was dropped: its config failed `nginx -t` and the browser had moved address).
  Built Phase 2 (server) and Phase 3 (client), F3 root cause found (Phase 0). Server tests SQLite + Postgres,
  client tests 9/9.
