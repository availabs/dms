# Setting an object-valued source attribute silently blanks it

**Initiatives:** [mny_county_plan_transcription](../../../../../planning/initiatives/mny_county_plan_transcription.md) · **Status:** doing · **Created by:** amuro@albany.edu · **Edited by:** —

**Created:** 2026-08-13
**Topic:** dama

## Objective

Make `uda[env].sources.byId[id][attr]` either accept an object value or reject
it. Today a plain object is accepted, reports success, and **destroys the
attribute** — the worst of the three possible outcomes.

## Scope

**In scope**
- The `set` handler for `uda[{keys:envs}].sources.byId[{integers:ids}][{keys:attributes}]`
  and the matching `views.byId` handler, which has the same shape.
- Whether the encoding contract (`JSON.stringify` at the call site) belongs at
  the call site at all.

**Out of scope**
- Changing how `updateSource` writes to Postgres.
- ~~The DMS (`isDms`) branch~~: in scope since 2026-12-22. It gets the same check, in the same route handlers.

## Built 2026-12-22

The two `byId` set handlers in `uda.route.js` check every value before they write (`setValue` / `setUpdates`):

| Sent as | Now |
|---|---|
| JSON text, number, boolean, text, `null` | written as before |
| `{ $type: 'atom', value }` | `value` is written, not the envelope |
| plain object or array, bare `{}`, atom with no value | refused, with a message saying what to send |

**Design**
- **Plain objects are refused, not accepted** (this replaces Proposed Change 1). Their contents are gone before the
  route runs, so the route has nothing to store.
- **Every bare `{}` is refused**, because it never carries what the caller sent. `'{}'`, an atom holding `{}`, or
  `null` still clears an attribute on purpose.
- **One refused value stops everything in that route call.** The router makes one call per path: rows sharing a path
  are refused together, but rows sent as separate paths get separate calls, so the others are still written. The
  message's "Nothing was saved" is about its own call.
- **`metadata` is still replaced whole**, not merged.
- **The internal (DMS) branch gets the same check.**
- **`toWireValue` stays as it is.** The contract is now also in the route's comment and `docs/api.md`.

**Found by reading, not reproduced, not changed:** `updateSource` turns source `metadata` sent as broken JSON text, or
as a bare array, into `{}`.

## Current State (before the fix)

The route writes whatever the Falcor router leaves at the leaf, straight
through (`packages/dms-server/src/routes/uda/uda.route.js:135`):

```js
const rows = await updateSource(pgEnv, sourceId, sourcesById[sourceId]);
```

There is no normalization of the incoming value, so the caller's encoding decides
what lands in the column. Three encodings, three different outcomes:

| Sent as | What the router does | What lands in `metadata` |
|---|---|---|
| plain object `{columns: […]}` | descends into it as a **branch**; nothing reaches the leaf | `{}` — **the attribute is destroyed** |
| `{$type:'atom', value:{…}}` | treats it as a leaf, verbatim | `{"$type":"atom","value":{…}}` — real data nested a level down |
| `JSON.stringify({…})` | scalar leaf | correct |

Only the third is right, and nothing in the route says so. The knowledge lives
in the client instead, as a one-line helper
(`packages/dms/src/patterns/datasets/pages/dataTypes/default/utils.js:103`):

```js
const toWireValue = (data) => (data !== null && typeof data === 'object') ? JSON.stringify(data) : data;
```

Every UI path goes through `updateSourceData`/`updateVersionData`, so the UI is
correct today. Any other caller — a migration script, a plugin, a test — has to
rediscover this, and the failure mode for getting it wrong is silent.

### Observed impact

Hit live 2026-08-13 while enabling `isEditable` on the four WCDB sources
(`project-planning/wcdb/tasks/completed/migrate-wcdb-datasets-to-pgenv.md`).
Sending the metadata object plainly returned success and wrote `{}` to
`data_manager.sources.metadata` for source 11, discarding its whole
`columns` array (8 columns of names, types and display names). It had to be
rebuilt from `information_schema`. The atom-wrapped attempt before it wrote the
envelope into the column, which at least preserved the data but left every
consumer reading `metadata.columns` seeing nothing.

Note the client already hedges against exactly this class of failure —
`updateSourceData` resolves to the value the *server* echoes back rather than
the value it sent, with the comment:

> Resolving to this confirmed value (not just "the promise didn't reject") lets
> callers verify the write actually landed instead of trusting a round trip that
> could silently no-op.

That defence is at the wrong layer: it lets a caller *detect* the blanking after
the attribute is already gone, rather than preventing it.

## Proposed Changes (original, 2026-08-13; see Built above for what was done)

1. **Normalize in the route.** Before calling `updateSource`, coerce each
   attribute value: unwrap a `$type: 'atom'` envelope, and accept a plain object
   by treating it as the value. This makes all three encodings do the right
   thing and is backward compatible with the JSON-string path the UI uses.
2. **Reject what cannot be honoured.** If a value arrives as `{}` for an
   attribute whose stored value is a non-empty object, that is far more likely
   to be this bug than an intentional clear. At minimum log it; consider
   requiring an explicit sentinel to clear an attribute.
3. **Move `toWireValue` server-adjacent, or document the contract on the route.**
   The encoding rule should not be discoverable only by reading a client helper.

Do 1 regardless. 2 and 3 are the difference between fixing this instance and
making the next one impossible.

## Files Changed

| File | Change |
|---|---|
| `packages/dms-server/src/routes/uda/uda.route.js` | `setValue` / `setUpdates`, used by the `sources.byId` and `views.byId` set handlers |
| `packages/dms-server/tests/test-uda-set-values.js` | new: each way of sending a value, external and internal, through the real router |
| `packages/dms-server/package.json` | `test:uda-set-values`, `test:pg:uda-set-values`, and a step in `npm test` |
| `packages/dms-server/docs/api.md` | how to set an object or array |
| `packages/dms/src/api/index.js` | comment only, on `udaUpdateSourceMetadata` |

## Testing Checklist

`test-uda-set-values.js`, 2026-12-22: 7 passed and 26 failed before the fix; 33 passed, 0 failed after it, on SQLite and
on Postgres 17 (local Docker).

- [x] A plain object is refused and the stored metadata stays (sources and views, external and internal).
- [x] JSON text stores the whole object, and a get answers it.
- [x] An atom stores its value, not the envelope.
- [x] `metadata` is replaced whole: keys left out are gone.
- [x] `{}` sent as JSON text or in an atom clears the attribute.
- [x] A refused value stops the other attribute and the other row in the same route call.
- [x] `uda.sources.update` / `uda.views.update` still take plain objects.
- [x] The steps of `npm test` pass with the change. They were run one by one in scratch copies holding only the test
  database configs; `test-plugins.js` needs dms-template's `data-types/` and `src/plugins/` beside the library.
- [ ] Editing a source's metadata in the UI: not tried in a browser.

## Notes

Found alongside [[uda-pk-removal-rejects-ingest-pk]] during the same WCDB
migration. This is the more serious of the two: the other fails loudly, this one
succeeds and loses data.
