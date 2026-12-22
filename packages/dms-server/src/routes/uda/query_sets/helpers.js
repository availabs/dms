/**
 * ClickHouse-specific filter and parameter builders for the UDA query set.
 *
 * The Postgres UDA path uses parameterized queries with $N placeholders and
 * the ANY() array operator. ClickHouse speaks a different dialect: named
 * parameters ({name:Type}) and IN (...) lists. These helpers produce that
 * second dialect, kept narrowly scoped to the CH query set.
 *
 * Adapted from references/avail-falcor/routes/uda_query_sets/helpers.js.
 */

const { sanitizeName } = require('../utils');
const { extractTimeFilterValues, buildTimeFilterCH } = require('../time-filter.js');


/** A filter value as ClickHouse SQL. ClickHouse reads a backslash in a string as an escape, so it is doubled too. */
function sqlValueCH(v) {
  if (Array.isArray(v)) return v.map(sqlValueCH).join(', ');
  if (v === null || typeof v === 'boolean' || Number.isFinite(v)) return String(v);
  return `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
}

/**
 * Build a ClickHouse-safe WHERE clause from simple filter/exclude/gt/.../like
 * condition objects. Values are inlined into the SQL (escaped) rather than
 * parameterized — matches avail-falcor behavior. See handleFiltersCH upstream.
 * TODO -- may need special handling for join cases 
*/
function handleFiltersCH({
  filter = {},
  exclude = {},
  gt = {},
  gte = {},
  lt = {},
  lte = {},
  like = {},
  joinPresent = false
}) {
  const isNullToken = (val) => ['null', 'not null'].includes(val);

  const splitValues = (arr) => {
    const nullValues = arr.filter(isNullToken);
    const realValues = arr.filter((v) => !isNullToken(v));
    return { nullValues, realValues };
  };

  const buildClause = (col, val, type) => {
    if (val === undefined) return '';

    const toCondition = (v) => {
      if (v === 'null') return `${col} IS NULL`;
      if (v === 'not null') return `${col} IS NOT NULL`;
      return `${col} = ${sqlValueCH(v)}`;
    };

    const toNotCondition = (v) => {
      if (v === 'null') return `${col} IS NOT NULL`;
      if (v === 'not null') return `${col} IS NULL`;
      return `${col} != ${sqlValueCH(v)}`;
    };

    if (type === 'filter') {
      if (Array.isArray(val)) {
        const { nullValues, realValues } = splitValues(val);
        const conditions = [];
        if (realValues.length === 1) {
          conditions.push(`${col} = ${sqlValueCH(realValues[0])}`);
        } else if (realValues.length > 1) {
          conditions.push(`${col} IN (${realValues.map(sqlValueCH).join(', ')})`);
        }
        if (nullValues.length) conditions.push(...nullValues.map(toCondition));
        return conditions.length > 1 ? `(${conditions.join(' OR ')})` : conditions[0];
      }
      return toCondition(val);
    }

    if (type === 'exclude') {
      if (Array.isArray(val)) {
        const { nullValues, realValues } = splitValues(val);
        const conditions = [];
        if (realValues.length === 1) {
          conditions.push(`${col} != ${sqlValueCH(realValues[0])}`);
        } else if (realValues.length > 1) {
          conditions.push(`${col} NOT IN (${realValues.map(sqlValueCH).join(', ')})`);
        }
        if (nullValues.length) conditions.push(...nullValues.map(toNotCondition));
        return conditions.length > 1 ? `(${conditions.join(' AND ')})` : conditions[0];
      }
      return toNotCondition(val);
    }

    if (type === 'gt') return `${col} > ${sqlValueCH(val)}`;
    if (type === 'gte') return `${col} >= ${sqlValueCH(val)}`;
    if (type === 'lt') return `${col} < ${sqlValueCH(val)}`;
    if (type === 'lte') return `${col} <= ${sqlValueCH(val)}`;
    if (type === 'like') {
      const likeStr = Array.isArray(val)
        ? val.map((v) => `toString(${col}) LIKE ${sqlValueCH(`%${v}%`)}`).join(' OR ')
        : `toString(${col}) LIKE ${sqlValueCH(`%${val}%`)}`;
      return `(${likeStr})`;
    }

    return '';
  };

  const mapConditions = (conditions, type) =>
    Object.keys(conditions)
      .map((col) => buildClause(col, conditions[col], type))
      .filter(Boolean);

  const clauses = [
    ...mapConditions(filter, 'filter'),
    ...mapConditions(exclude, 'exclude'),
    ...mapConditions(gt, 'gt'),
    ...mapConditions(gte, 'gte'),
    ...mapConditions(lt, 'lt'),
    ...mapConditions(lte, 'lte'),
    ...mapConditions(like, 'like'),
  ];

  return clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
}

function handleFilterGroupsCH(node, hasExistingFilters = false, joinPresent = false) {
  if (!node || !node.groups?.length) return '';

  // A bare column (no alias/dot, not a function-call expression) is ambiguous
  // once a join puts a same-named column in scope on another table — comparison-
  // series route filters (tmc/date/epoch) always target the base fact table, so
  // qualify them with its `ds` alias. Already-qualified refs and calculated
  // expressions are left untouched.
  const qualifyCol = (col) =>
    joinPresent && !col.includes('.') && !col.includes('(') ? `ds.${col}` : col;

  const buildLeafSQL = (node) => {
    const { op, value } = node;
    const col = qualifyCol(node.col || '');
    // `empty` / `notempty` are unary (is-null-or-blank and its inverse). They carry
    // no value, so handle them before the `value == null` guard below. `col` is used
    // verbatim, matching the sibling ops.
    if (op === 'empty') return `(${col} IS NULL OR ${col} = '')`;
    if (op === 'notempty') return `(${col} IS NOT NULL AND ${col} <> '')`;
    // `never` matches no row (a join condition whose page variable is empty).
    if (op === 'never') return '1 = 0';

    
    if (value == null) return '';

    if (op === 'time') {
      return buildTimeFilterCH(value, col, false);
    }

    const vals = Array.isArray(value) ? value : [value];
    
    // Simple helpers for leaf ops
    const toCondition = (v) => {
      if (v === 'null') return `${col} IS NULL`;
      if (v === 'not null') return `${col} IS NOT NULL`;
      return `${col} = ${sqlValueCH(v)}`;
    };

    switch (op) {
      case 'filter': {
        const nulls = vals.filter(v => v === 'null' || v === 'not null');
        const reals = vals.filter(v => v !== 'null' && v !== 'not null');
        const conds = [];
        if (reals.length === 1) conds.push(`${col} = ${sqlValueCH(reals[0])}`);
        else if (reals.length > 1) conds.push(`${col} IN (${reals.map(sqlValueCH).join(', ')})`);
        conds.push(...nulls.map(toCondition));
        return conds.length > 1 ? `(${conds.join(' OR ')})` : (conds[0] || '');
      }
      case 'exclude': {
        const nulls = vals.filter(v => v === 'null' || v === 'not null');
        const reals = vals.filter(v => v !== 'null' && v !== 'not null');
        const conds = [];
        if (reals.length === 1) conds.push(`${col} != ${sqlValueCH(reals[0])}`);
        else if (reals.length > 1) conds.push(`${col} NOT IN (${reals.map(sqlValueCH).join(', ')})`);
        const toNotCondition = (v) => {
          if (v === 'null') return `${col} IS NOT NULL`;
          if (v === 'not null') return `${col} IS NULL`;
          return `${col} != ${sqlValueCH(v)}`;
        };
        conds.push(...nulls.map(toNotCondition));
        return conds.length > 1 ? `(${conds.join(' AND ')})` : (conds[0] || '');
      }
      // comparison ops take a SCALAR — use vals[0], not the raw `value` (a filterGroups leaf value is
      // an array, e.g. ['2026-06-01']; passing the array to sqlValueCH stringifies it UNQUOTED →
      // `date >= 2026-06-01` parsed as Int64 arithmetic → type error on Date/String columns).
      case 'gt': return `${col} > ${sqlValueCH(vals[0])}`;
      case 'gte': return `${col} >= ${sqlValueCH(vals[0])}`;
      case 'lt': return `${col} < ${sqlValueCH(vals[0])}`;
      case 'lte': return `${col} <= ${sqlValueCH(vals[0])}`;
      case 'like': {
        const likeStr = Array.isArray(value)
          ? value.map((v) => `toString(${col}) LIKE ${sqlValueCH(`%${v}%`)}`).join(' OR ')
          : `toString(${col}) LIKE ${sqlValueCH(`%${value}%`)}`;
        return `(${likeStr})`;
      }
      case 'time':
        return buildTimeFilterCH(value, col, false);
      case 'array_contains':
        return `has(${col}, ${sqlValueCH(value)})`;
      case 'array_not_contains':
        return `NOT has(${col}, ${sqlValueCH(value)})`;
      default: return '';
    }
  };

  const buildGroupSQL = (node) => {
    const clauses = node.groups
      .map(child => child.groups ? buildGroupSQL(child) : buildLeafSQL(child))
      .filter(Boolean);
    return clauses.length ? `(${clauses.join(` ${node.op.toUpperCase()} `)})` : '';
  };

  const sql = buildGroupSQL(node);
  if (!sql) return '';
  return hasExistingFilters ? `AND ${sql}` : `WHERE ${sql}`;
}

/**
 * Extract non-null, non-sentinel values from condition objects for use as
 * ClickHouse named query parameters. Currently unused by handleFiltersCH
 * (which inlines values) but kept for forward compatibility with parameterized
 * CH queries (e.g., IN {ids:Array(UInt64)}).
 */
function getClickhouseQueryParams(conditions, prefix = '') {
  const params = {};
  Object.entries(conditions).forEach(([column, value]) => {
    const paramName = prefix ? `${prefix}_${column}` : column;
    if (Array.isArray(value)) {
      const filtered = value.filter(
        (v) => v !== null && v !== undefined && !['null', 'not null'].includes(v)
      );
      if (filtered.length > 0) params[paramName] = filtered;
    } else if (
      value !== null &&
      value !== undefined &&
      !['null', 'not null'].includes(value)
    ) {
      params[paramName] = [value];
    }
  });
  return params;
}

/**
 * GROUP BY / HAVING / ORDER BY builders for ClickHouse. Same shape as the
 * Postgres helpers but without type-cast handling (CH infers numeric types
 * natively on native columns).
 */
function handleGroupByCH(groups) {
  const sanitized = sanitizeName(groups).filter((f) => f);
  return sanitized.length ? `GROUP BY ${sanitized.join(', ')}` : '';
}

function handleHavingCH(clauses) {
  const sanitized = sanitizeName(clauses).filter((f) => f);
  return sanitized.length
    ? `HAVING ${sanitized.map((c) => `(${c})`).join(' and ')}`
    : '';
}

function handleOrderByCH(orders) {
  const sanitized = Object.keys(orders).filter(
    (col) => sanitizeName(col) && sanitizeName(orders[col])
  );
  return sanitized.length
    ? `ORDER BY ${sanitized.map((col) => `${col} ${orders[col]}`).join(', ')}`
    : '';
}

module.exports = {
  sqlValueCH,
  handleFiltersCH,
  handleFilterGroupsCH,
  getClickhouseQueryParams,
  handleGroupByCH,
  handleHavingCH,
  handleOrderByCH,
};
