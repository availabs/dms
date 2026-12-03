# Auth: source redaction judged fresh, so a site-named catalog reloads the app snapshot once per source

**Initiatives:** [dms_page_load_performance](../../../../../planning/initiatives/dms_page_load_performance.md) (primary), [plat_mapeditor_v6](../../../../../planning/initiatives/plat_mapeditor_v6.md) · **Status:** built (2026-12-02; not committed, not deployed) · **Created by:** amuro@albany.edu · **Edited by:** —

**Topic:** dms-server / auth · **Filed:** 2026-12-02. Found from the map editor's add-layer dialog, which said
"loading sources…" forever on the hub dev server (`mny.localhost:5555`). A follow-up to
[auth-snapshot-reload-on-miss.md](../completed/auth-snapshot-reload-on-miss.md), which fixed the same class of bug
for misses.

## Objective

A listing of a pgEnv's sources, asked by a site (`dms_app`), should cost one snapshot load, not one per source.

## Symptom (hub, 2026-12-02)

- `uda.hazmit_dama.sources.byIndex[0..392][…, statistics, …]` with `&dms_app=mny`: **106 s**.
- The same request without `dms_app`: 0.1 s. It is refused early ("no site named"), so it never loads anything.
- `pg_stat_activity` on the hub showed `SELECT id, type, data FROM dms_mny.data_items WHERE … type LIKE '%:%'`
  (the mny snapshot, 322 rows, ≈ 0.3–0.4 s) running back to back for the whole request.
- Concurrent retries from the browser queued behind it, so the dialog never finished.

## Root cause

- The `sources.byId[ids][attributes]` route calls `redactSourceRow` for each readable source.
- `redactSourceRow` asks `authorize` about editor verbs (`SECRET_EDITORS` when the row has `statistics`, and
  `GRANT_EDITORS` under enforce) to decide what the READ shows.
- `authorize` set `fresh = fresh || op !== 'read'`, so any verb other than `read` (here an array) was judged as a
  write: `appSnapshot(app, { fresh: true })`, a full reload of the site's snapshot, once per source.

## Fix

- `routes/auth/index.js` `authorize`: `fresh` now has no default, and `fresh = fresh ?? op !== 'read'`. Callers
  that pass nothing behave as before (any non-read verb is fresh). A caller may now say `fresh: false`. No caller
  passed an explicit `false` before (checked by grep), so nothing else changes.
- `routes/uda/sourceRedaction.js`: both `authorize` calls pass `fresh: false`. They shape a read, so they're
  judged on the snapshot, as the read itself was.

## Files

- `packages/dms-server/src/routes/auth/index.js`
- `packages/dms-server/src/routes/uda/sourceRedaction.js`
- `packages/dms-server/tests/test-read-auth.js` (regression test)

## Testing checklist

- [x] New test in `test-read-auth.js`: ten redactions after a warm snapshot load nothing, and an editor verb with
      no `fresh` still loads. It fails with the fix undone (checked), and passes with it.
- [x] `test-read-auth` 31/31; `test-auth-vocabulary` 11/11; `test-field-read-auth` 6/6; `test-auth-reach` 31/31;
      `test-auth-creator` 18/18; `test-grantees` 6/6; `test-formats` 13/13.
- [x] Real data, in-process against the hub (read only): the full 393-source listing with `requestApp: 'mny'`
      takes 515 ms cold (2 snapshot loads) and 100 ms warm (0 loads). It was 106 s.
- [ ] Restart the hub dev server; the map editor's add-layer list loads.
- [ ] Commit and deploy dms-server (owner).
