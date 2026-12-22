# Check the SQL text a request supplies

**Initiatives:** [dms_data_safety](../../../../../planning/initiatives/dms_data_safety.md) · **Status:** done · **Created by:** amuro@albany.edu · **Edited by:** —

## Objective

Authors write calculated columns, so a page's query carries pieces of SQL. They should be able to compute on the
datasets the query names and do nothing else, on every route that takes such text. A bulk edit's values should be bound.

**Decision (owner, 2026-12-22):** go ahead, tested on local databases only.

## The rule

`packages/dms-server/src/routes/uda/queryText.js`: each piece is read token by token. Allowed: names, literals,
operators, CASE, casts, aggregates, window functions and a list of functions that only compute. Everything else is
refused. A piece the server rewrites (a shortened alias, a quoted name) is checked again as it is sent.

Enforced from the start. `DMS_QUERY_TEXT=log` runs and logs instead (`documentation/dms-server-env.md`).

## Done

- [x] Dataset queries (`uda.controller.js`), on Postgres, SQLite and ClickHouse: columns, filters, groups, having,
      order, series and joins. A refused query answers empty without failing the others in its request.
- [x] A join's type, alias and shape come from fixed forms. A joined dataset, a display-name lookup and a colour
      range's joined view are read under their own grants (`canRead`, so `DMS_AUTH_MODE` decides).
- [x] A federated join (`pgFederated`) may name only a table that a view of that DAMA config records, or one named
      after a view (`s<source>_v<view>_…`); the view decides who may read it.
- [x] Map tiles (`filter`, `join`) and colour ranges.
- [x] The older page routes (`options`, `opts`, `searchOne`): checked, and an OR filter stays inside the type asked for.
- [x] Reads by id (rows, sources, views): plain columns and data keys only.
- [x] ClickHouse filter values: backslashes and non-text values are escaped; `like` values are escaped.
- [x] Bulk edit: values, app, type and column are bound. Values containing words such as "select" used to be skipped
      without a message; they are saved now.
- [x] Tests: `tests/test-query-text.js` (in `npm test`; Postgres: `npm run test:pg:query-text`).
- [x] Checked against 7,131 distinct pieces from local site exports: all pass but one, an unfinished expression in a
      backup that no database would run. The expressions in the repo's themes, plugins and scripts pass too.

## Not covered

- No ClickHouse was available: that side is tested on the SQL it is sent, not by running it.
- Not tried in a browser or against live content. After a deploy, `[query text] refused` in the log names anything a
  live page uses that the list lacks.
- Tiles still only log a would-deny for a private view (`tiles.rest.js serveTile` says why).
