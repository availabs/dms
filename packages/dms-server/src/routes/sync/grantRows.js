'use strict';
/**
 * What the read judge needs of stored rows (routes/auth readableItems), without their content: type, creator, grants
 * and parent (`loadGrantRows`), and which rows list a section (`loadListers`). In chunks, for either dialect's
 * parameter limit. Nothing here is cached: an answer about access is read when it is asked for.
 */
const { jsonExtract } = require('#db/query-utils.js');
const { getParent } = require('#db/type-utils.js');
const { parseJson } = require('../auth/grants');
const { AUTH_DATA_KEYS } = require('../auth/owners');

const CHUNK = 500;

/** `[{ id, app, type, created_by, data }]` matching `where`; `data` holds only the keys grants are read from. */
async function grantRowsWhere(db, table, where, params) {
  const rows = await db.promise(
    `SELECT id, app, type, created_by, ${AUTH_DATA_KEYS.map((k, n) => `${jsonExtract('data', k, db.type, false)} AS k${n}`).join(', ')}
     FROM ${table} WHERE ${where}`,
    params
  );
  return rows.map((r) => {
    const data = {};
    AUTH_DATA_KEYS.forEach((k, n) => { if (r[`k${n}`] != null) data[k] = parseJson(r[`k${n}`]) ?? r[`k${n}`]; });
    return { id: r.id, app: r.app, type: r.type, created_by: r.created_by, data };
  });
}

async function loadGrantRows(db, table, ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    out.push(...await grantRowsWhere(db, table, `id IN (${part.map((_, n) => `$${n + 1}`).join(',')})`, part));
  }
  return out;
}

/** Every row of one `app` + `type`, as `loadGrantRows` gives them. */
const loadGrantRowsOfType = (db, table, app, type) => grantRowsWhere(db, table, 'app = $1 AND type = $2', [app, type]);

const SAFE_NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/** Past this many ids the lists are read whole, in one pass, instead of once per chunk. */
const WHOLE_LISTS = 1000;

/**
 * `Map(id → [{ id, within }])`: the rows that list each of `ids`, and the container each is in, through `listers`
 * (`[{ kind, attribute }]`, the declared `childRefs` turned round). `within`: only rows of that container
 * (`<within>|<kind>`, an indexed match on type); without it, every container of the app.
 */
async function loadListers(db, table, app, listers, ids, within = null) {
  const out = new Map();
  const whole = ids.length > WHOLE_LISTS;
  const want = new Set(ids.map(String));
  const pg = db.type === 'postgres';
  for (const { kind, attribute } of listers) {
    if (!SAFE_NAME.test(kind) || !SAFE_NAME.test(attribute)) continue;
    // the attribute holds a list of refs, or one ref (a page's `history`); a ref is `{ id }` or a bare id
    const refs = pg
      ? `CROSS JOIN LATERAL jsonb_array_elements(CASE jsonb_typeof(o.data->'${attribute}')
           WHEN 'array' THEN o.data->'${attribute}'
           WHEN 'object' THEN jsonb_build_array(o.data->'${attribute}')
           ELSE '[]'::jsonb END) e`
      : `, json_each(CASE json_type(o.data, '$.${attribute}')
           WHEN 'array' THEN json_extract(o.data, '$.${attribute}')
           WHEN 'object' THEN json_array(json(json_extract(o.data, '$.${attribute}')))
           ELSE '[]' END) e`;
    const refId = pg
      ? `CASE WHEN jsonb_typeof(e) = 'object' THEN e->>'id' ELSE e #>> '{}' END`
      : `CAST(CASE WHEN e.type = 'object' THEN json_extract(e.value, '$.id') ELSE e.value END AS TEXT)`;
    for (let i = 0; i < (whole ? 1 : ids.length); i += CHUNK) {
      const part = whole ? [] : ids.slice(i, i + CHUNK).map(String);
      const rows = await db.promise(
        `SELECT x.ref, x.id, x.type FROM (
           SELECT o.id AS id, o.type AS type, ${refId} AS ref FROM ${table} o ${refs}
           WHERE o.app = $1 AND ${within ? 'o.type = $2' : 'o.type LIKE $2'}
         ) x ${whole ? '' : `WHERE x.ref IN (${part.map((_, n) => `$${n + 3}`).join(',')})`}`,
        [app, `${within || '%'}|${kind}`, ...part]
      );
      for (const r of rows) {
        const ref = String(r.ref);
        if (whole && !want.has(ref)) continue;
        if (!out.has(ref)) out.set(ref, []);
        out.get(ref).push({ id: String(r.id), within: getParent(r.type) });
      }
    }
  }
  return out;
}

/** The lookups `readableItems` takes, bound to one app's main table. */
const rowLookups = (db, table, app) => ({
  loadRows: (ids) => loadGrantRows(db, table, ids),
  loadListers: (listers, ids, within) => loadListers(db, table, app, listers, ids, within),
});

module.exports = { loadGrantRows, loadGrantRowsOfType, loadListers, rowLookups };
