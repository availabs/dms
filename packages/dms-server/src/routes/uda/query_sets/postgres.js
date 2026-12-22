/**
 * PostgreSQL (and SQLite) UDA query set.
 *
 * This is the existing UDA data-query logic, extracted from uda.controller.js
 * so the controller can dispatch to either the pg or ch query set based on
 * the ctx.dbType field produced by getEssentials().
 *
 * All three functions take a ctx object from getEssentials plus the
 * query-specific args. They return rows (or a numeric count for *Length).
 */

const {
  sanitizeName,
  getResponseColumnName,
  quoteAlias,
  getValuesExceptNulls,
  getValuesFromGroup,
  handleHaving,
  handleGroupBy,
  handleOrderBy,
  buildCombinedWhere,
  buildJoin,
  offsetPlaceholders,
  restoreLongColumnNames
} = require('../utils');
const { typeCast } = require('#db/query-utils.js');
const { resultCache } = require('../resultCache.js');
const { getEssentials } = require('../utils');

/**
 * Translate PostgreSQL-specific SQL expressions to SQLite equivalents.
 * Handles client-sent "calculated columns" and groupBy expressions.
 * (Copied as-is from the original controller.)
 */
function translatePgToSqlite(expr) {
  expr = expr.replace(
    /array_to_string\s*\(\s*array_agg\s*\(\s*(?:distinct\s+)?([^)]+)\)\s*,\s*('[^']*')\s*\)/gi,
    'group_concat($1, $2)'
  );
  expr = expr.replace(/array_agg\s*\(/gi, 'json_group_array(');
  expr = expr.replace(
    /to_jsonb\s*\(\s*array_remove\s*\(\s*array\s*\[([^\]]*)\]\s*,\s*null\s*\)\s*\)/gi,
    'json_array($1)'
  );
  expr = expr.replace(/\barray\s*\[([^\]]*)\]/gi, 'json_array($1)');
  expr = expr.replace(/to_jsonb\s*\(/gi, 'json(');
  return expr;
}



/**
 * What the result cache (../resultCache.js) needs to know about a query: every table it reads, when all of
 * them belong to external sources that are not editable. `{ tables: null, why }` otherwise, and the answer
 * is then never kept:
 *   - an internal (DMS) dataset: not handled here (its tables and its flag live in the DMS database);
 *   - an editable source, the queried one or a joined one;
 *   - a join this can't follow to a table in the same database (a federated source, another env).
 * Skipped entirely while the cache is off.
 */
async function cacheScope(ctx, join) {
  if (resultCache().mode() === 'off') return {};
  if (ctx.isDms || ctx.db.type !== 'postgres') return { tables: null, why: 'noTables' };
  if (ctx.isEditable) return { tables: null, why: 'editable' };
  const tables = [{ table_schema: ctx.table_schema, table_name: ctx.table_name }];
  const joined = Object.keys(join?.sources || {}).filter(alias => alias !== 'ds');
  for (const alias of joined) {
    const source = join.sources[alias];
    if (!source || source.pgFederated || !source.view_id) return { tables: null, why: 'noTables' };
    const ess = await getEssentials({ view_id: source.view_id, env: source.env });
    if (ess.isDms || ess.db !== ctx.db || !ess.table_name) return { tables: null, why: 'noTables' };
    if (ess.isEditable) return { tables: null, why: 'editable' };
    tables.push({ table_schema: ess.table_schema, table_name: ess.table_name });
  }
  return { tables };
}

async function simpleFilterLength(ctx, options) {
  const { isDms, db, app, type, table_schema, table_name } = ctx;

  let {
    filter = {}, exclude = {},
    gt = {}, gte = {}, lt = {}, lte = {}, like = {},
    filterGroups = {},
    groupBy = [], having = [],
    // Alias -> defining expression for group-by columns the client sends as a
    // bare SELECT alias (calculated columns under comparison series -- see
    // buildUdaConfig.js's mappedGroupBy). The data query can use the alias
    // because the fanout wrapper projects it; this length query cannot -- it
    // projects nothing, so an alias here is an unknown column. Substitute the
    // expression wherever the map has one. Empty -> previous behavior.
    groupByAliasExprs = {},
    normalFilter = [],
    join = {},
    // Comparison series: total length is the sum of each variant arm's count
    // (each arm has a distinct series label, so the grouped counts don't overlap).
    seriesVariants = [], seriesKey = '__series',
    // Set by buildUdaConfig.js when every shown column is a real aggregate
    // (fn: avg/sum/...) and there's no real groupBy dimension besides the
    // series discriminator — see the matching comment in query_sets/clickhouse.js.
    ungroupedAggregate = false,
  } = JSON.parse(options);

  // Translate PG-specific SQL in groupBy expressions for SQLite
  if (db.type === 'sqlite' && groupBy.length) {
    groupBy = groupBy.map(translatePgToSqlite);
  }

  if (normalFilter.length) {
    normalFilter.forEach(({ column, values }) => {
      (filter[column] ??= []).push(...values);
    });
  }

  const oldValues = [
    ...(isDms ? [[app], [type]] : []),
    ...getValuesExceptNulls(filter), ...getValuesExceptNulls(exclude),
    ...getValuesExceptNulls(gt), ...getValuesExceptNulls(gte),
    ...getValuesExceptNulls(lt), ...getValuesExceptNulls(lte),
    ...getValuesExceptNulls(like),
  ];
  // A join's own conditions bind their values right after the flat filters', so
  // everything numbered after `oldValues` (the filter tree, each fan-out arm) follows.
  const { joins, merges, values: joinValues } = await buildJoin({ join, startIndex: oldValues.length, dbType: db.type });
  oldValues.push(...joinValues);
  const newValues = getValuesFromGroup(filterGroups);
  const values = [...oldValues, ...newValues];

  // Detect whether the request includes a real join (server-side mirror of
  // calculateIsJoinPresent) so the WHERE builder can disambiguate base-table
  // columns like app/type with a `ds.` prefix.
  const joinPresent = !!join &&
    (Object.keys(join.sources || {}).length > 1 ||
      (Object.keys(join.sources || {}).length === 1 && Object.keys(join.sources || {})[0] !== 'ds'));

  const combinedWhere = buildCombinedWhere({
    filter, exclude, gt, gte, lt, lte, like,
    filterGroups, isDms, app, type, oldValues, dbType: db.type, joinPresent,
  });

  // Check for jsonb_array_elements_text (PG) or json_each (SQLite) in groupBy
  const hasArrayElements = groupBy?.[0]?.includes('jsonb_array_elements_text')
    || groupBy?.[0]?.includes('json_each');

  const hasMerge = merges.length > 0;
  const hasJoin = joins.length > 0;

  let fromClause;
  if (hasMerge) {
    fromClause = `(SELECT * FROM ${table_schema}.${table_name} ${merges}) AS ds`;
    if (hasJoin) {
      fromClause += ` ${joins}`;
    }
  } else {
    //default case for no merge
    //could have 1 or more joins
    fromClause = `${table_schema}.${table_name} ${hasJoin ? ' as ds ' : ''} ${joins}`;
  }

  // GroupBy entries.
  const groupByExprs = groupBy.map((g) => sanitizeName(g)).filter(Boolean);

  // Grouped length = number of GROUP BY buckets. Count rows of a subquery that
  // groups by the same keys, rather than count(DISTINCT keyA || '-' || keyB):
  // the concatenation collides on ambiguous '-' boundaries (('x-','y') vs
  // ('x','-y') both → 'x--y') and the per-row CASE/::TEXT + distinct-sort is far
  // slower than letting the index drive the GROUP BY (15 s → ~0.5 s on the 4.87 M
  // -row congestion ED table). GROUP BY already folds NULLs into one bucket, so
  // the '__NULL__VAL__' guard is no longer needed.
  // ── Comparison-series fan-out length ────────────────────────────────────────
  // Sum each arm's count as a scalar subquery. The count expression mirrors the
  // single-arm DISTINCT-groupBy / count(1) below; only each arm's WHERE differs.
  // Placeholders are renumbered per arm against one shared values array.
  if (seriesVariants.length) {
    // The series discriminator is constant within an arm, so it can't add distinct
    // groups — and it isn't a real column in the count subquery (no literal alias
    // there). Drop it from the count's groupBy; the per-arm counts still sum to the
    // total fan-out row count.
    const countGroupBy = groupBy.filter((g) => g !== seriesKey);
    // No real per-arm groupBy dimension. The matching simpleFilter arm SELECT
    // (armGroupByExprs also empty there) has no GROUP BY either — for an
    // ungrouped-aggregate arm (every shown column wrapped in fn: avg/sum/...)
    // SQL always collapses that to exactly one row, even over zero matching
    // source rows, so the count is always 1, not a raw row count (count(1)
    // below). A plain passthrough arm (no aggregate fn) still needs count(1).
    const countExpr = countGroupBy.length
      ? `count(DISTINCT ${countGroupBy.map((g) => sanitizeName(groupByAliasExprs?.[g] || g)).filter((g) => g)
          .map((c) => `CASE WHEN ${c} IS NULL THEN '__NULL__VAL__' ELSE ${typeCast(c, 'TEXT', db.type)} END`)
          .join(`|| '-' ||`)})`
      : ungroupedAggregate ? null : `count(1)`;
    const armCountSqls = [];
    const fanoutValues = [];
    for (const variant of seriesVariants) {
      if (countExpr === null) {
        armCountSqls.push('1');
        continue;
      }
      const armFilterGroups = variant.filterGroups || {};
      const armValues = [...oldValues, ...getValuesFromGroup(armFilterGroups)];
      const armWhere = buildCombinedWhere({
        filter, exclude, gt, gte, lt, lte, like,
        filterGroups: armFilterGroups, isDms, app, type, oldValues, dbType: db.type, joinPresent,
      });
      const armCount = `SELECT ${countExpr} AS c FROM ${fromClause} ${armWhere} ${handleHaving(having)}`;
      armCountSqls.push(`(${offsetPlaceholders(armCount, fanoutValues.length)})`);
      fanoutValues.push(...armValues);
    }
    const sql = `SELECT ${armCountSqls.join(' + ')} AS numrows`;
    const { rows } = await resultCache().cachedQuery(db, sql, fanoutValues, await cacheScope(ctx, join));
    return rows?.[0]?.numrows ?? 0;
  }

  // No groupBy at all (and not the jsonb_array_elements_text special case below),
  // and every shown column is a real aggregate (fn: avg/sum/...) — simpleFilter's
  // matching query has no GROUP BY either, so it's an ungrouped aggregate: always
  // exactly one output row, even over zero matching rows. Same reasoning as the
  // seriesVariants branch above.
  if (!hasArrayElements && !groupByExprs.length && ungroupedAggregate) return 1;

  const sql =
    hasArrayElements && sanitizeName(groupBy?.[0])
      ? `WITH t AS (
           SELECT DISTINCT ${groupBy[0]}
           FROM ${fromClause}
           ${combinedWhere}
           GROUP BY 1
           ${handleHaving(having)}
         )
         SELECT count(*) numrows FROM t`
      : groupByExprs.length
        ? `SELECT count(*) numrows FROM (
             SELECT 1
             FROM ${fromClause}
             ${combinedWhere}
             GROUP BY ${groupByExprs.join(', ')}
             ${handleHaving(having)}
           ) t`
        : `SELECT count(1) numrows
           FROM ${fromClause}
           ${combinedWhere}
           ${handleHaving(having)}`;

  const { rows } = await resultCache().cachedQuery(db, sql, values, await cacheScope(ctx, join));
  return rows?.[0]?.numrows ?? 0;
}

async function buildSimpleFilterSql(ctx, options, attributes, indices = null) {
  // `indices` is optional. Omit it (or pass null) to fetch the full result with
  // NO LIMIT/OFFSET. Callers that build a join subquery to filter/aggregate
  // against (colorDomain, tiles) need every matching row — a LIMIT here would
  // truncate the CTE *before* the outer WHERE/aggregate runs against it. The
  // paginated client-facing callers (simpleFilter / simpleFilterLength) always
  // pass indices and keep their LIMIT; this only changes behavior when it's
  // absent.
  const hasLimit = indices && Number.isFinite(indices.from) && Number.isFinite(indices.to);
  const num = hasLimit ? indices.to - indices.from + 1 : null;
  const { isDms, db, app, type, table_schema, table_name, dmsAttributes } = ctx;

  let sanitizedAttrs = sanitizeName(attributes).filter((f) => f);
  if (!sanitizedAttrs.length) {
    return {
      sql: null,
      values: [],
      columnNameMap: {},
    };
  }

  // Translate PG-specific SQL to SQLite equivalents
  if (db.type === 'sqlite') {
    sanitizedAttrs = sanitizedAttrs.map(translatePgToSqlite);
  }

  // Map long column names to short aliases
  const columnNameMap = sanitizedAttrs.reduce((acc, attr, i) => {
    const responseName = getResponseColumnName(attr);
    if (attr.toLowerCase().includes(' as ') && responseName.length > 60) {
      acc[attr] = attr.replace(` ${responseName}`, ` col_${i}`);
    }
    return acc;
  }, {});

  const {
    filter = {}, exclude = {},
    gt = {}, gte = {}, lt = {}, lte = {}, like = {},
    filterRelation = 'and',
    filterGroups = {},
    groupBy = [], having = [], orderBy = {},
    normalFilter = [], meta = {},
    join = {}
  } = JSON.parse(options);

  if (normalFilter.length) {
    normalFilter.forEach(({ column, values }) => {
      (filter[column] ??= []).push(...values);
    });
  }

  const oldValues = [
    ...(isDms ? [[app], [type]] : []),
    ...getValuesExceptNulls(filter), ...getValuesExceptNulls(exclude),
    ...getValuesExceptNulls(gt), ...getValuesExceptNulls(gte),
    ...getValuesExceptNulls(lt), ...getValuesExceptNulls(lte),
    ...getValuesExceptNulls(like),
  ];
  // A join's own conditions bind their values right after the flat filters', so
  // everything numbered after `oldValues` (the filter tree, each fan-out arm) follows.
  const { joins, merges, values: joinValues } = await buildJoin({ join, startIndex: oldValues.length, dbType: db.type });
  oldValues.push(...joinValues);
  const newValues = getValuesFromGroup(filterGroups);
  const values = [...oldValues, ...newValues];

  // Detect whether the request includes a real join (server-side mirror of
  // calculateIsJoinPresent) so the WHERE builder can disambiguate base-table
  // columns like app/type with a `ds.` prefix.
  const joinPresent = !!join &&
    (Object.keys(join.sources || {}).length > 1 ||
      (Object.keys(join.sources || {}).length === 1 && Object.keys(join.sources || {})[0] !== 'ds'));

  const combinedWhere = buildCombinedWhere({
    filter, exclude, gt, gte, lt, lte, like,
    filterGroups, isDms, app, type, oldValues, dbType: db.type, joinPresent,
  });

  const hasMerge = merges.length > 0;
  const hasJoin = joins.length > 0;

  let fromClause;
  if (hasMerge) {
    fromClause = `(SELECT * FROM ${table_schema}.${table_name} ${merges}) AS ds`;
    if (hasJoin) {
      fromClause += ` ${joins}`;
    }
  } else {
    //default case for no merge
    //could have 1 or more joins
    fromClause = `${table_schema}.${table_name} ${hasJoin ? ' as ds ' : ''} ${joins}`;
  }

  const sql = `
    SELECT ${sanitizedAttrs.map((c) => quoteAlias(columnNameMap[c] || c)).join(', ')}
    FROM ${fromClause}
    ${combinedWhere}
    ${handleGroupBy(groupBy)}
    ${handleHaving(having)}
    ${handleOrderBy(orderBy, dmsAttributes)}
    ${hasLimit ? `LIMIT ${+num} OFFSET ${indices.from}` : ''}
  `;
  return {
    sql,
    values,
    columnNameMap,
  };
}

async function simpleFilter(ctx, options, attributes, indices) {
  const num = indices.to - indices.from + 1;
  const { isDms, db, app, type, table_schema, table_name, dmsAttributes } = ctx;

  const {
    filter = {}, exclude = {},
    gt = {}, gte = {}, lt = {}, lte = {}, like = {},
    filterRelation = 'and',
    filterGroups = {},
    groupBy = [], having = [], orderBy = {},
    normalFilter = [], meta = {},
    join = {},
    // Comparison series (query fan-out): each variant is one UNION ALL arm = the
    // base query with `filterGroups` swapped for the variant's resolved tree, plus
    // a constant `'<label>' as <seriesKey>` column the chart categorizes on. Empty
    // → single-arm path below, byte-identical to before.
    seriesVariants = [], seriesKey = '__series',
    // Difference combine mode — ClickHouse only for now (see the refusal below).
    seriesCombine = null
  } = JSON.parse(options);

  let sanitizedAttrs = sanitizeName(attributes).filter((f) => f);
  if (!sanitizedAttrs.length) return [];

  // Translate PG-specific SQL to SQLite equivalents
  if (db.type === 'sqlite') {
    sanitizedAttrs = sanitizedAttrs.map(translatePgToSqlite);
  }

  // Map long column names to short aliases
  const columnNameMap = sanitizedAttrs.reduce((acc, attr, i) => {
    const responseName = getResponseColumnName(attr);
    if (attr.toLowerCase().includes(' as ') && responseName.length > 60) {
      acc[attr] = attr.replace(` ${responseName}`, ` col_${i}`);
    }
    return acc;
  }, {});

  if (normalFilter.length) {
    normalFilter.forEach(({ column, values }) => {
      (filter[column] ??= []).push(...values);
    });
  }

  const oldValues = [
    ...(isDms ? [[app], [type]] : []),
    ...getValuesExceptNulls(filter), ...getValuesExceptNulls(exclude),
    ...getValuesExceptNulls(gt), ...getValuesExceptNulls(gte),
    ...getValuesExceptNulls(lt), ...getValuesExceptNulls(lte),
    ...getValuesExceptNulls(like),
  ];
  // A join's own conditions bind their values right after the flat filters', so
  // everything numbered after `oldValues` (the filter tree, each fan-out arm) follows.
  const { joins, merges, values: joinValues } = await buildJoin({ join, startIndex: oldValues.length, dbType: db.type });
  oldValues.push(...joinValues);
  const newValues = getValuesFromGroup(filterGroups);
  const values = [...oldValues, ...newValues];

  // Detect whether the request includes a real join (server-side mirror of
  // calculateIsJoinPresent) so the WHERE builder can disambiguate base-table
  // columns like app/type with a `ds.` prefix.
  const joinPresent = !!join &&
    (Object.keys(join.sources || {}).length > 1 ||
      (Object.keys(join.sources || {}).length === 1 && Object.keys(join.sources || {})[0] !== 'ds'));

  const combinedWhere = buildCombinedWhere({
    filter, exclude, gt, gte, lt, lte, like,
    filterGroups, isDms, app, type, oldValues, dbType: db.type, joinPresent,
  });

  const hasMerge = merges.length > 0;
  const hasJoin = joins.length > 0;

  let fromClause;
  if (hasMerge) {
    fromClause = `(SELECT * FROM ${table_schema}.${table_name} ${merges}) AS ds`;
    if (hasJoin) {
      fromClause += ` ${joins}`;
    }
  } else {
    //default case for no merge
    //could have 1 or more joins
    fromClause = `${table_schema}.${table_name} ${hasJoin ? ' as ds ' : ''} ${joins}`;
  }

  // Sanitize each groupBy entry individually (mirrors simpleFilterLength).
  const groupByExprs = groupBy.map(g => sanitizeName(g)).filter(Boolean);

  // ── Comparison-series fan-out ───────────────────────────────────────────────
  // One UNION ALL arm per variant: the shared SELECT/FROM/GROUP BY built above,
  // but with each arm's own WHERE (from the variant's resolved filterGroups) and a
  // constant `'<label>' as "<seriesKey>"` discriminator column. The label is a
  // single-quote-escaped string literal rather than a bind param so it needs no
  // placeholder slot; it is constant per arm, so it never
  // needs to appear in GROUP BY. Placeholders are renumbered per arm by the running
  // param count and all arms share one flat `values` array. ORDER BY is intentionally
  // omitted across the union for v1 (charts sort client-side); LIMIT/OFFSET page the
  // combined set. Empty seriesVariants → falls through to the single-arm path.
  if (seriesVariants.length) {
    // __ANCHOR__(<expr>) (see substituteAnchorMarkers in ../utils, and its
    // ClickHouse-side use in query_sets/clickhouse.js) is NOT implemented for
    // Postgres/SQLite yet — CH inlines filter values directly, so splicing an
    // anchor subquery into an arm's SQL is a plain string substitution; here
    // every arm's WHERE uses $N placeholders renumbered per arm via
    // offsetPlaceholders, so the anchor subquery's own placeholders would need
    // renumbering relative to THAT arm's value count (not just spliced in as
    // text) — real, unbuilt work, not a one-line port. Fail loudly rather than
    // silently emit a query with a literal, unresolved "__ANCHOR__(...)" in it.
    if (sanitizedAttrs.some((c) => c.includes('__ANCHOR__('))) {
      throw new Error(
        '__ANCHOR__(...) calculated columns are not yet supported against a ' +
        'Postgres/SQLite-backed comparison-series fan-out (ClickHouse only).');
    }
    // Same policy for the difference combine mode (see query_sets/clickhouse.js):
    // every measure the mode currently serves is ClickHouse-backed, so the PG/
    // SQLite port (arm-join + per-arm placeholder renumbering) is real, unbuilt
    // work. Fail loudly rather than silently UNION ALL the arms as if the mode
    // wasn't requested — a difference chart rendering two stacked raw series
    // looks plausible enough to ship unnoticed.
    if (seriesCombine) {
      throw new Error(
        'comparisonSeries.combine (difference mode) is not yet supported against ' +
        'a Postgres/SQLite-backed comparison-series fan-out (ClickHouse only).');
    }
    // The series discriminator is a constant literal per arm — always valid in the
    // SELECT without a GROUP BY entry — so drop it from the arm GROUP BY (it carries
    // no `data->>`/alias the base table actually has).
    const armGroupByExprs = groupByExprs.filter((g) => g !== seriesKey);
    const armSqls = [];
    const fanoutValues = [];
    for (const variant of seriesVariants) {
      const armFilterGroups = variant.filterGroups || {};
      const armValues = [...oldValues, ...getValuesFromGroup(armFilterGroups)];
      const armWhere = buildCombinedWhere({
        filter, exclude, gt, gte, lt, lte, like,
        filterGroups: armFilterGroups, isDms, app, type, oldValues, dbType: db.type, joinPresent,
      });
      const safeLabel = `'${String(variant.label ?? '').replace(/'/g, "''")}'`;
      // The discriminator column is provided solely by the constant literal below.
      // The client requests `seriesKey` as an attribute (so the route projects it),
      // which would otherwise land in sanitizedAttrs as a bare — non-existent —
      // base column; drop it and let the literal be its single source.
      const armSelect = [
        ...sanitizedAttrs
          .filter((c) => getResponseColumnName(c) !== seriesKey)
          .map((c) => quoteAlias(columnNameMap[c] || c)),
        `${safeLabel} as "${seriesKey}"`,
      ].join(', ');
      const armSql = `
        SELECT ${armSelect}
        FROM ${fromClause}
        ${armWhere}
        ${armGroupByExprs.length ? `GROUP BY ${armGroupByExprs.join(', ')}` : ''}
        ${handleHaving(having)}`;
      armSqls.push(offsetPlaceholders(armSql, fanoutValues.length));
      fanoutValues.push(...armValues);
    }

    const fanoutSql = `
      SELECT * FROM (
        ${armSqls.join('\n        UNION ALL\n')}
      ) AS fanout
      ${handleOrderBy(orderBy, dmsAttributes)}
      LIMIT ${+num}
      OFFSET ${indices.from}
    `;
    const fanoutRes = await resultCache().cachedQuery(db, fanoutSql, fanoutValues, await cacheScope(ctx, join));
    return restoreLongColumnNames(fanoutRes.rows, columnNameMap);
  }

  const sql = `
    SELECT ${sanitizedAttrs.map((c) => quoteAlias(columnNameMap[c] || c)).join(', ')}
    FROM ${fromClause}
    ${combinedWhere}
    ${groupByExprs.length ? `GROUP BY ${groupByExprs.join(', ')}` : ''}
    ${handleHaving(having)}
    ${handleOrderBy(orderBy, dmsAttributes)}
    LIMIT ${+num}
    OFFSET ${indices.from}
  `;
  const res = await resultCache().cachedQuery(db, sql, values, await cacheScope(ctx, join));

  // Restore long column names from short aliases
  let rows = restoreLongColumnNames(res.rows, columnNameMap);

  // // Apply meta lookups

  // if (Object.keys(meta).length) {
  //   return applyMeta(rows, meta, env, ctx.isDms, options);
  // }
  return rows;
}

// Two different "which column identifies a row" answers, cached separately. They used to share
// one cache, and dataById's stored index column overwrote the primary key that
// resolveIdAttribute (uda.controller.js) reads — see uda-feature-id-vs-row-key.md.
//   resolvePrimaryKey       the ROW KEY: the declared PRIMARY KEY ('id' when there is none).
//                           A requested `id` attribute and every uda.data.* write key on it.
//   resolveFeatureIdColumn  the column a vector tile's feature id refers to, for dataById.
// Entries expire after KEY_CACHE_TTL_MS, so a table whose PK changes is picked up without a
// server restart.
const KEY_CACHE_TTL_MS = Number(process.env.DMS_UDA_KEY_CACHE_TTL_MS ?? 60000);
const _pkCache = new Map();
const _featureIdCache = new Map();

function fromCache(cache, key) {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at >= KEY_CACHE_TTL_MS) { cache.delete(key); return undefined; }
  return hit.value;
}

async function resolvePrimaryKey(db, schema, table) {
  const key = `${schema}.${table}`;
  const hit = fromCache(_pkCache, key);
  if (hit !== undefined) return hit;

  let pk = 'id';
  if (db.type === 'postgres') {
    try {
      const { rows } = await db.query(
        `SELECT a.attname AS pk
         FROM pg_index i
         JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
         WHERE i.indrelid = $1::regclass AND i.indisprimary
         LIMIT 1`,
        [`${schema}.${table}`]
      );
      if (rows[0]?.pk) pk = rows[0].pk;
    } catch (e) {
      // Table may not exist or pg_index lookup may fail — fall back to 'id'.
    }
  }
  _pkCache.set(key, { value: pk, at: Date.now() });
  return pk;
}

// A map popup (or the datasets map page) holds the id a vector tile gave the feature, and
// tiles.rest.js always emits ogc_fid as that id (ST_AsMVT(…, 'ogc_fid')). So dataById looks rows
// up by: an explicit metadata `isFeatureId` column when the source declares one, else ogc_fid when
// the table has it, else the row key. (Until 2026-11-17 the explicit column was the first `isIndex`
// one; an index flag no longer moves the feature id. The only sources that had one, npmrds2 2135 and
// 2356, flagged ogc_fid, which the fallback gives anyway.) For almost every DAMA table ogc_fid IS the primary key and
// nothing changes; it matters when the PK was moved to another column (Actions Cleaned 12453 →
// action_id, 2026-09-29).
async function resolveFeatureIdColumn(db, schema, table, storedIdx = null) {
  if (storedIdx) return storedIdx;
  const key = `${schema}.${table}`;
  const hit = fromCache(_featureIdCache, key);
  if (hit !== undefined) return hit;

  let col = null;
  if (db.type === 'postgres') {
    try {
      const { rows } = await db.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_schema = $1 AND table_name = $2 AND column_name = 'ogc_fid'`,
        [schema, table]
      );
      if (rows.length) col = 'ogc_fid';
    } catch (e) {
      // fall through to the row key
    }
  }
  if (!col) col = await resolvePrimaryKey(db, schema, table);
  _featureIdCache.set(key, { value: col, at: Date.now() });
  return col;
}

// Unlike resolvePrimaryKey(), this never guesses 'id' — it returns the real
// declared PRIMARY KEY column name, or null if the table has none. Used to
// gate PK creation/detection on the metadata page, where a wrong guess would
// be unsafe (it must never look like a PK exists when it doesn't).
async function detectRealPrimaryKey(db, schema, table) {
  if (db.type !== 'postgres') return null;
  try {
    const { rows } = await db.query(
      `SELECT a.attname AS pk
       FROM pg_index i
       JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
       WHERE i.indrelid = $1::regclass AND i.indisprimary
       LIMIT 1`,
      [`${schema}.${table}`]
    );
    return rows[0]?.pk || null;
  } catch (e) {
    return null;
  }
}

async function dataById(ctx, ids, attributes) {
  const { db, table_schema, table_name, isDms, featureIdColumn } = ctx;

  const sanitizedAttrs = sanitizeName(attributes).filter((f) => f);
  if (!sanitizedAttrs.length) return [];

  // For DMS, the split table's SQL PK is always 'id'; the stored primaryKeyColumn
  // is a data field name (inside the JSONB 'data' column) and should not override it.
  const idxCol = isDms
    ? await resolvePrimaryKey(db, table_schema, table_name)
    : await resolveFeatureIdColumn(db, table_schema, table_name, featureIdColumn);
  const sql = `SELECT ${idxCol} AS id, ${sanitizedAttrs.map((c) => quoteAlias(c)).join(', ')} FROM ${table_schema}.${table_name} WHERE ${idxCol} = ANY($1)`;
  const { rows } = await db.query(sql, [ids.map((id) => +id)]);
  return rows;
}

module.exports = {
  simpleFilterLength,
  simpleFilter,
  dataById,
  buildSimpleFilterSql,
  detectRealPrimaryKey,
  resolvePrimaryKey,
  resolveFeatureIdColumn,
  // Exported for testing
  translatePgToSqlite,
};
