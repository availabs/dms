# External source rows: owners may edit their own rows

**Initiatives:** [dms_data_safety](../../../../../planning/initiatives/dms_data_safety.md) · **Status:** built · **Release:** review — live on hub.wcdb.fm since 2026-12-04 16:55 (image `t4bd47605-d6bef5f1e`); a DJ's own-row edit through the My profile page still to check · **Created by:** amuro@albany.edu · **Edited by:** —

**Topic:** dms-server / auth · **Started:** 2026-12-04 · **Merged:** dms `master`, 2026-12-04 (by the owner)
· **Client task:** [dj-self-service-profiles.md](../../../../../planning/wcdb/tasks/current/dj-self-service-profiles.md)

## Objective

Two changes to the external (DAMA) row writes `uda.data.create/edit/delete`:

1. **Close the gap.** Today these writes only need a sign-in (`routes/uda/uda.route.js`, the three `if (!this.user)`
   checks). After this change they need **`edit-source-data` on the source**. That is the owner's 2026-10-29 direction
   in [row-auth-uda.md](../completed/row-auth-uda.md) ("`metadata.isEditable` becomes a permission"). `${app} Admin` passes as
   everywhere else. The refusal goes through `applyMode`, so a `DMS_AUTH_MODE=log` server only logs it.
2. **Row ownership, a new base feature.** A source may declare which column names a row's owner. A signed-in user
   without `edit-source-data` may then **edit** a row whose owner column holds their auth `users.id`, changing only
   the declared columns. They can't create or delete rows, and they can't change the owner column.

The first user is WCDB. A DJ edits their own DJ profile and shows (sources 8 and 9 on `wcdb-dama`). The client task
above loads the accounts and sets the owner columns.

## Why a new feature and not an existing rule

- **The `creator: true` rule ([auth-rule-creator.md](./auth-rule-creator.md)) doesn't fit:**
  - it covers internal split rows only;
  - it keys on `created_by`, which an importer can't hand to a DJ;
  - it never reaches `uda.data.*`.
- **The section edit right ([section-row-write-auth.md](./section-row-write-auth.md), decided, not built) doesn't fit
  either.** It decides whether a viewer may write through a section, not which row. A DJ allowed to edit the "My
  profile" section could edit anyone's row with a raw call naming that section.
- **Ownership is a fact about the row**, so the data says it. The core never names a source, app or column.

## Design

**The declaration** lives in `data_manager.sources.metadata` (and in `data.metadata` on an internal source, for later):

```json
"rowOwnership": {
  "column": "owner_user_id",
  "columns": ["bio", "on_air_name", "photo"]
}
```

| Key | Meaning |
|---|---|
| `column` | The row's owner. The value is compared with the caller's auth `users.id`, as text. |
| `columns` | What an owner may change. When absent, every declared column except `column` and the PK. |

**Who may change it.** `rowOwnership` is a permission setting:
- it is a **server-owned metadata key**, kept on generic metadata writes like `rules` / `authority` / `indexes`
  (`uda.controller.js` `SERVER_OWNED_METADATA_KEYS`);
- it is written only by the new call route `uda.sources.rowOwnership.set [env, sourceId, value|null]`, which needs
  **`edit-source-permissions`** on the source;
- the value is validated: `column` must be a declared column and a safe identifier, and `columns` must be declared
  columns.

**The decision**, in `routes/uda/rowWriteAuth.js` (new), in this order:
1. No user: `Sign in to do this` (as now).
2. `authorize({ env, sourceId, verb: 'edit-source-data', user, app, subdomain, fresh: true })` allows it:
   write as now.
3. `op === 'edit'` and the source declares `rowOwnership`:
   - read the stored row by PK;
   - its `column` must equal `user.id`;
   - work out the **changed** keys: incoming values that, once coerced, differ from the stored ones. The DataWrapper
     sends every editable column on each edit, not just the changed one
     (`dataWrapper/index.jsx` `updateItem`);
   - every changed key must be in `columns`, and none may be `column`;
   - **write only the changed allowed keys.**
4. Otherwise refuse through `applyMode`:
   - the reason names the source, and the ownership miss when there is one;
   - the access log gets `guard: 'data'`, `kind: '<op> row'`, `target: '<env>/<view>/<id>'`;
   - `enforce` throws `Not authorized: …`.

**Reads are not touched.** External rows are as readable as their view. A page filters "my rows" with the built-in
`user_id` page variable (`patterns/page/siteConfig.jsx:215`); that is display only.

**Client.** Nothing is needed for the write path, because the Card already shows edit controls from its flags. The
refusal comes back as a Falcor error, and the Card's error handling shows it.

## Files — BUILT 2026-12-04 (merged to `master` by the owner)

- [x] `packages/dms-server/src/routes/uda/rowWriteAuth.js` (new): `authorizeExternalRowWrite(router, { env, viewId, op, id, row })`
  returns `{ only: [...] | null }`.
- [x] `packages/dms-server/src/routes/uda/uda.controller.js`:
  - `resolveEditableTable` also returns `source_id` and `metadata`;
  - `updateExternalRow` takes `{ only }`;
  - `readExternalRow(env, viewId, id)`;
  - `rowOwnership` joins `SERVER_OWNED_METADATA_KEYS`;
  - `setRowOwnership(env, sourceId, value)` with validation (CAS through `mutateSourceMetadata`).
- [x] `packages/dms-server/src/routes/uda/uda.route.js`: the three write routes call the guard, and add
  `uda.sources.rowOwnership.set`.
- [x] Tests: `packages/dms-server/tests/test-external-row-ownership.js`. Postgres only: external writes need a
  Postgres DAMA DB, so the test skips when none is configured, the same as the other external-write tests.
- [x] Docs: `dama/CLAUDE.md`'s `data_manager.sources.metadata` row. (No separate external-editable page found to update.)

## Testing checklist

- [x] Signed in with no grant: edit / create / delete are refused under `enforce` and logged under `log`.
- [x] `edit-source-data` holder and `${app} Admin`: all three allowed (no regression for wcdb admin pages).
- [x] Owner: editing an own row's allowed column works; editing another's row is refused; changing a non-allowed
  column is refused; changing the owner column is refused; a whole-row payload with unchanged non-allowed columns
  passes and writes only the changed allowed ones.
- [x] Owner: create and delete are refused.
- [x] A generic metadata write keeps `rowOwnership`; `rowOwnership.set` needs `edit-source-permissions` and refuses
  an undeclared column.

### Verified 2026-12-04

The tests ran against a throwaway Postgres 17 on :5499 (embedded-postgres in the session scratchpad, since Docker
needs sudo on wcdbserver), with a `dama-postgres-test` config supplied through `DMS_DB_CONFIG_DIRS`.
- `tests/test-external-row-ownership.js`: **18/18**, covering every checklist item below.
- `npm test`, minus `test-config-dirs.js`: exit 0. That test fails the same way on the base branch
  (`No configuration file found for environment "only-b-…"`), so the failure is pre-existing.
- On PG: `test-source-editable` 32/0, `test-uda-feature-id` 8/0, `test-source-indexes` 36/0, `test-data-auth` 67/0,
  `test-source-auth` 27/0.
- `test-uda.js` is 127/2 both **with and without** this change (the same pre-existing assertions: "source without
  an update-source grant: expected the call to be refused").
- Registered: `npm run test:pg:external-row-ownership`, and in `postgres-docker.js run`'s list beside `test-source-indexes.js`.

**Design note:** an owner's edit that changes nothing answers with the stored row and writes nothing. Without that,
`updateExternalRow` would throw "No editable columns".

## Follow-ups (not in this task)

- A datasets-UI control to set `rowOwnership` (author empowerment). Until then, use the route (or the CLI once it
  has a command).
- Internal (`dms.data.*`) rows: the same declaration could feed the `data` rule in `judge.js` as an `ownerColumn`
  alternative to `creator`.
- Read-side redaction of private columns (`email`, `phone` on WCDB DJs are public today).
