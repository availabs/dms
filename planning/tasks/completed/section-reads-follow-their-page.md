# A section's contents should be as private as its page

**Initiatives:** [dms_data_safety](../../../../../planning/initiatives/dms_data_safety.md) · **Status:** done · **Created by:** amuro@albany.edu · **Edited by:** —

## Objective

A section's row has no read rule of its own (`routes/auth/rules.js` `component`), so its page's grants have to decide
who reads it, on every route that answers with rows. Sync has done this since 2026-12-22 (`routes/auth`
`readableItems`); the Falcor and dataset routes now do too.

**Decision (owner, 2026-12-22):** "Build it enforce from the start". No logging-only stage first.

## The rule

In order, readable when any of these is (`readableItems`; author's version in `documentation/admin-permissions.md`,
"Sections follow their pages"):

1. a readable page in the same batch that lists it;
2. its recorded parent (`data.parent_id`);
3. a page of its own pattern that lists it (`sections`, `draft_sections`, `history`, from the site's declared `childRefs`);
4. a page of another pattern that lists it, only when the parent is unknown and no page of its own pattern lists it;
5. nothing on record: its pattern.

A failed lookup is an error, never "no access". A permission rule that can't be used refuses its own rows only.

## Done

- [x] Reads by id (`dms.route.js dataByIdResponse`): sections and page edit history follow their pages.
- [x] Dataset queries over a site's own rows (`uda/utils.js scopeRows`, `fromTable`, `readableRowIds`): the rows of the
      asked `app` + `type` the reader may read, counts, joins, display names and colour ranges included. Split tables
      and external sources are untouched. An unscoped query on the main table throws.
- [x] Replies to an edit, a type change, a bulk edit and `/sync/push`: whoever could read the row before gets it back;
      anyone else gets it without contents. A check that fails after the save doesn't report the save as failed.
- [x] Sync (bootstrap, delta, broadcast, rooms) uses the same rule, so a section shared by an open and a restricted
      page no longer depends on which one saved it last.
- [x] `DMS_AUTH_SECTIONS=log`: serves and records instead of refusing (not sync, which was already enforced).
- [x] Tests: `tests/test-section-reads.js` (29), SQLite and Postgres (`npm run test:pg:section-reads`); in `npm test`.
      `packages/dms/src/api/proecessNewData.test.js`: a page keeps its reference to a section the reader may not have.
- [x] Cost on Postgres, 216,000 sections on 5,400 pages, one page's 40 sections: 3 ms with a recorded parent, 13 ms
      without (4 ms for 40 rows with no sections). 40 sections no page lists: about 290 ms.

## Not covered

- Production data was not counted. The 2026-11-17 audit
  ([shared-sections-copy-apart.md](./shared-sections-copy-apart.md)) left no section shared or borrowed across patterns
  in a live pattern of mitigat-ny-prod or npmrdsv5; sharing since then would show as a would-deny under `log`.
- Not tried in a browser.
- Listing routes (search, the sections list) are unchanged: search in place was left ungated by decision (2026-10-28).
