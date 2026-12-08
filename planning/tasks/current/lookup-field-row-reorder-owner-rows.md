# Lookup field, Card row reordering, and rows an owner creates

**Initiatives:** [dms_author_primitives](../../../../../planning/initiatives/dms_author_primitives.md) · **Status:** built · **Created by:** amuro@albany.edu · **Edited by:** —

First user: WCDB year-end lists, [dj-year-end-lists.md](../../../../../planning/wcdb/tasks/current/dj-year-end-lists.md).
Each part is general; none names WCDB, Deezer or albums in the core.

## Objective

Three author-level capabilities, so a page author can build "a ranked list a signed-in person keeps of things picked
from an outside catalogue" with sections and settings, not a custom component:

- **A. Owners create and delete rows.** Row ownership ([external-source-row-ownership.md](./external-source-row-ownership.md))
  lets an owner edit only. A source can now also let an owner create rows, stamped as theirs, and delete their own rows.
- **B. A `lookup` column type.** A search-as-you-type field over an outside JSON API, described as data in the
  column's settings. Picking a result fills several columns of the row. The calls go through a server route with an
  allowlist of hosts, a cache and a sign-in check.
- **C. Card: reorder records by a rank column.** Drag handle plus up/down buttons; the dropped order is written as
  1..n to the rank column.

## A. Row ownership: create and delete

Declaration (`data_manager.sources.metadata.rowOwnership`), two new optional keys:

```json
"rowOwnership": { "column": "owner_user_id", "columns": ["rank", "genre", "note"], "create": true, "delete": true }
```

- **create:** a signed-in user without `edit-source-data` may create a row. The server **sets the owner column to the
  caller's `users.id`**, overwriting any value sent. Only `columns` plus the columns named in `createColumns` (optional;
  e.g. `["list_id", "album", …]`) are kept; anything else is dropped. Whether the row may point where it points
  (e.g. at someone else's parent row) is the data's rule, not the library's: the app checks it with a constraint or a
  trigger, which can see the stamped owner. (WCDB does this with triggers.)
- **delete:** the user may delete a row whose owner column holds their id.
- Absent keys keep today's behaviour (edit only). `applyMode` handles refusals as now (`log` only logs them).
- Files: `dms-server/src/routes/uda/uda.route.js` (create/delete checks), the row-ownership helper beside the edit
  check, tests next to the existing row-ownership tests.

## B. `lookup` column type

**Column settings** (authored in the column's menu; stored on the column like other type options):

```json
{ "type": "lookup",
  "lookup": {
    "search":  { "url": "https://api.deezer.com/search/album?q={q}&limit=8", "items": "data" },
    "show":    { "title": "title", "subtitle": "artist.name", "image": "cover_medium" },
    "fill":    { "album": "title", "artist": "artist.name", "cover_url": "cover_xl", "deezer_id": "id" },
    "detail":  { "url": "https://api.deezer.com/album/{id}",
                 "fill": { "genre": "genres.data.0.name", "release_date": "release_date", "label": "label" } },
    "minChars": 2, "debounceMs": 300 } }
```

- Paths are dotted (`artist.name`, `genres.data.0.name`); `{q}` is the typed text, URL-encoded; `{field}` in
  `detail.url` is a field of the picked item.
- **Edit:** a text box; after `minChars`, debounced searches show a dropdown (image, title, subtitle), arrow keys
  and Enter work; picking runs `detail` if set, then writes every `fill` column in one row update.
- **View:** the cell's own value, like `text`. The other filled columns show through their own cells.
- **In a Card's add form** (`allowAdddNew`): picking fills the new record; with `addOnPick: true` the record is
  added at once (the "Add an album" box).
- **Server route** `GET /lookup?url=…` in dms-server:
  - signed-in users only;
  - the URL's host must be in `DMS_LOOKUP_HOSTS` (comma list, env), **https only**, GET only, no redirects to other
    hosts, response capped (1 MB), JSON only;
  - an in-memory LRU cache (key: URL; 1 hour; 2,000 entries) and a per-user limit (e.g. 30 requests / 10 s);
  - nothing is stored; the response is passed through.
  The client never calls the outside host directly (most catalogues send no CORS header).
- Files: `ui/columnTypes/lookup.jsx` (+ `lookup.theme.js`), registration in `ui/columnTypes/index.jsx`, the column
  menu settings, `dms-server/src/routes/lookup/` (+ wire-up in `src/index.js`), `documentation/extension-points.md`
  if it adds a row, docs for authors.

## C. Card: reorder by a rank column

- `display.reorderBy: "<column>"` (Card settings: "Reorder by" picks a numeric column). Records sort by it ascending.
- Each record gets a **drag handle** (pointer events, so it works with touch as well as a mouse) and **up/down
  buttons** (keyboard and phones). On drop, the list is renumbered 1..n and each record whose rank changed is written
  through the existing `updateItem` (so row ownership applies: an owner can reorder only their own rows).
- A record added through the add form gets `max + 1`.
- Only in edit mode or `allowEditInView`; the view shows plain order.
- Files: `ui/components/Card.jsx` (+ `Card.theme.jsx` keys: `reorderHandle`, `reorderButtons`, `reorderDropTarget`),
  `Card.config.jsx` (the setting). The existing `DndList` (HTML5 drag, no touch) is not reused.

## Testing checklist
- [ ] A: owner create stamps the owner column whatever was sent; non-declared columns dropped; delete own row OK,
      other's row refused; no `create`/`delete` keys → refused as today; `log` mode logs only.
- [ ] B: host not on the allowlist → 403; http → refused; >1 MB → refused; cache hit makes no outside request;
      the per-user limit answers 429; unsigned → 401.
- [ ] B: the dropdown works with keyboard; picking writes all fill columns in one update; `detail` failure still fills
      the search fields.
- [ ] C: drag (mouse and touch) and up/down renumber without gaps; only changed rows are written; an unowned row
      refused by the server snaps back.

## Progress log
- 2026-12-05: planned for the WCDB year-end lists.
- 2026-12-05: **built, uncommitted, live on hub.wcdb.fm** (working-tree image `…-w91f745`, 10:58 UTC).
  - A: `routes/uda/rowWriteAuth.js` (`ownerEdit` handles create/delete; returns `stamp`), `uda.controller.js`
    (`createExternalRow(…, { only, stamp })`, `normalizeRowOwnership` accepts `createColumns`/`create`/`delete`),
    `uda.route.js`. `tests/test-external-row-ownership.js`: 23/23 on Postgres (6 new).
  - B: `dms-server/src/routes/lookup/index.js` (`GET /_dms/lookup`), wired in `src/index.js`;
    `tests/test-lookup.js` 11/11 (in `npm test`); `DMS_LOOKUP_HOSTS` in `documentation/dms-server-env.md` and
    dms-template `.env.example`. Client: `ui/columnTypes/lookup.{jsx,theme.js,utils.js}`, registered as `lookup`
    (`fillsRow: true`), theme key `lookup`; column setting "Lookup (JSON)".
  - Card (`ui/components/Card.jsx`): `onChangeRow(patch)` and the add form's `addItem` handed to a `fillsRow`
    column type; `display.reorderBy` (rank order, up/down + pointer drag, `updateItem` per changed row; theme keys
    `reorderRow/Item/Controls/Handle/Dragging/DropTarget` in `card.theme.jsx`); column `addForm` ('only'|'hide');
    `display.hideAddButton`. Settings in `Card.config.jsx`: Add form, Lookup (JSON), Hide add button, Reorder by.
  - dataWrapper: `addItem(patch)`; `newItemSeed` (getData.js) merges the patch and gives `reorderBy` the next rank.
  - Also fixed: the `switch` column type compared a boolean `trueValue` with the cell's text value (`"true"`),
    so a switch on a DAMA boolean column always showed off (`ui/columnTypes/index.jsx` `switchIsOn`). Live 11:18 UTC.
  - Not yet: a column-type unit test for lookup.utils (checked by hand against Deezer); keyboard reordering beyond
    the buttons.
