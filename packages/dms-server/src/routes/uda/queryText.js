'use strict';
/**
 * The pieces of SQL a request supplies itself: the columns it asks for, the columns it filters, groups and orders
 * by, calculated columns, a join's condition. An author writes these, so they are expressions and not just names,
 * and they go into the query as text. This file decides which text may: an expression over the columns of the
 * datasets the request names, and nothing that reads anything else.
 *
 * Allowed: names, literals, operators, CASE, casts, aggregates and window functions, and the functions in
 * ALLOWED_CALLS / ALLOWED_FAMILIES. Refused: everything else (subqueries, block comments, unbalanced brackets, a function
 * not listed). To allow another function, add it there, if it only computes on its arguments.
 *
 * It reads the text the way all three databases do, and refuses text they would read differently. The exception is a
 * backslash before a quote, which only ClickHouse takes as an escape: callers that know the query goes to Postgres or
 * SQLite pass `db: 'pg'` and may have one.
 *
 * DMS_QUERY_TEXT=log runs a query that would be refused and logs it (documentation/dms-server-env.md).
 */

const words = (s) => new Set(s.trim().split(/\s+/));

const ALLOWED_CALLS = words(`
  abs acos asin atan atan2 cbrt ceil ceiling cos cot degrees div exp floor gcd lcm ln log log10 log2 mod modulo pi pow
  power radians random round sign sin sqrt square tan trunc truncate width_bucket intdiv intdivorzero moduloorzero
  negate plus minus multiply divide greatest least coalesce nullif ifnull nvl if iif multiif assumenotnull tonullable
  equals notequals less greater lessorequals greaterorequals and or not xor transform has hasall hasany indexof empty
  notempty

  ascii bpchar btrim char_length character_length chr concat concat_ws concat_with_separator concatwithseparator
  initcap instr left length lengthutf8 lower lowerutf8 lpad ltrim leftpad rightpad leftutf8 rightutf8 md5 octet_length
  overlay position printf quote_ident quote_literal replace reverse right rpad rtrim soundex split_part starts_with startswith
  endswith string_agg string_to_array strpos substr substring substringutf8 translate trim trimboth trimleft trimright
  typeof unaccent upper upperutf8 similarity levenshtein

  age clock_timestamp date date_bin date_diff datediff date_part date_trunc datename datetrunc datesub dateadd
  date_add date_sub extract isfinite julianday make_date make_interval make_time make_timestamp make_timestamptz now
  now64 strftime time timestamp timestamptz timetz timezone to_char to_date to_number to_timestamp today
  yesterday unixepoch unix_timestamp fromunixtimestamp timeslot timediff interval justify_days justify_hours
  justify_interval

  array_agg avg bit_and bit_or bool_and bool_or corr count covar_pop covar_samp every group_concat max min mode
  percentile_cont percentile_disc regr_slope regr_intercept regr_r2 stddev stddev_pop stddev_samp sum total var_pop
  var_samp variance median entropy skewpop skewsamp kurtpop kurtsamp first_value last_value nth_value lag lead
  laginframe leadinframe row_number rank dense_rank percent_rank cume_dist ntile

  array array_append array_cat array_contains array_length array_lower array_ndims array_position array_positions
  array_prepend array_remove array_replace array_to_json array_to_string array_upper cardinality unnest map tuple
  tupleelement row to_json to_jsonb row_to_json json jsonb json_agg jsonb_agg json_object_agg jsonb_object_agg
  json_build_array json_build_object jsonb_build_array jsonb_build_object jsonb_array_elements
  jsonb_array_elements_text json_array_elements json_array_elements_text jsonb_array_length json_array_length
  jsonb_exists jsonb_exists_any jsonb_exists_all jsonb_extract_path jsonb_extract_path_text json_extract_path
  json_extract_path_text jsonb_object_keys json_object_keys jsonb_path_exists jsonb_path_match jsonb_path_query
  jsonb_path_query_array jsonb_path_query_first jsonb_pretty jsonb_set jsonb_strip_nulls jsonb_typeof json_typeof
  json_array json_each json_extract json_group_array json_group_object json_object json_type json_valid json_quote
  pg_input_is_valid pg_typeof regexp_count regexp_instr regexp_like regexp_match regexp_matches regexp_replace
  regexp_split_to_array regexp_substr replaceall replaceone replaceregexpall replaceregexpone splitbychar
  splitbystring splitbyregexp matches match multisearchany arraystringconcat

  st_area st_asewkt st_asgeojson st_astext st_azimuth st_boundary st_buffer st_centroid st_closestpoint st_collect
  st_contains st_covers st_coveredby st_crosses st_difference st_disjoint st_distance st_distancesphere st_dwithin
  st_endpoint st_envelope st_equals st_extent st_exteriorring st_force2d st_geogfromtext st_geometryn st_geometrytype
  st_geomfromgeojson st_geomfromtext st_intersection st_intersects st_isempty st_isvalid st_length st_lineinterpolatepoint
  st_linemerge st_linesubstring st_makeenvelope st_makeline st_makepoint st_makevalid st_multi st_npoints
  st_numgeometries st_overlaps st_perimeter st_point st_pointn st_pointonsurface st_setsrid st_simplify
  st_simplifypreservetopology st_snaptogrid st_srid st_startpoint st_symdifference st_touches st_transform st_union
  st_within st_x st_xmax st_xmin st_y st_ymax st_ymin st_z geodistance greatcircledistance

  numeric decimal varchar char character bit varbit float real double int integer bigint smallint text boolean bool
  nullable lowcardinality fixedstring datetime datetime64 enum8 enum16 uuid geometry geography

  __anchor__
`);

// ClickHouse builds names by family: sumIf, avgMapIf, quantileExactMapIf, toStartOfMonth, arrayElement, addDays.
const ALLOWED_FAMILIES = new RegExp('^(?:' + [
  '(?:sum|avg|min|max|count|any|anylast|uniq|uniqexact|uniqcombined|uniqhll12|median|quantiles?|stddevpop|stddevsamp|varpop|varsamp|argmin|argmax|topk|grouparray|groupuniqarray|corr|entropy)'
    + '(?:exact|exactweighted|exactlow|exacthigh|deterministic|tdigest|tdigestweighted|timing|weighted|distinct|withoverflow|kahan|count|map|array|if|ornull|ordefault|merge|foreach|sample|moving(?:sum|avg)|heavy|last)*',
  'to(?:string|fixedstring|bool|uuid|date|date32|datetime|datetime64|time|u?int(?:8|16|32|64|128|256)|float(?:32|64)|decimal(?:32|64|128|256)|interval[a-z]+)(?:cuttozero|ornull|orzero|ordefault)?',
  'to(?:year|yearweek|quarter|month|week|dayofyear|dayofmonth|dayofweek|day|hour|minute|second|unixtimestamp|timezone|monday|yyyymm|yyyymmdd|yyyymmddhhmmss|isoyear|isoweek|lastdayof(?:week|month)|startof[a-z]+|relative[a-z]+num|nullable|lowcardinality|typename|jsonstring)',
  'parsedatetime[a-z0-9]*', 'formatdatetime[a-z]*', 'formatreadable[a-z]+', 'formatrow[a-z]*',
  '(?:add|subtract)(?:seconds|minutes|hours|days|weeks|months|quarters|years)',
  'array[a-z0-9]+', 'map[a-z0-9]+', 'jsonextract[a-z]*', 'jsonhas', 'jsonlength', 'jsonkey', 'jsontype', 'simplejson[a-z]+',
  'is(?:null|notnull|nan|finite|infinite|zeroornull)', 'extractall[a-z]*', 'extracttextfromhtml',
].join('|') + ')$');

// words that take a bracket without being a function
const BEFORE_BRACKET = words(`
  and or not in when then else case over filter where by any all some between is as on like ilike to similar escape
  distinct from asc desc partition preceding following div mod end for`);
// an operator or keyword: what follows it starts a new operand
const NOT_AN_OPERAND = words(`and or not when then else case where by distinct from between like ilike is as on in`);
const READS_ROWS = words('select table union intersect join into lateral returning');
const TAKES_FROM = words('extract substring substr trim overlay');
const NAME = /[A-Za-z_\p{L}]/u, NAME_REST = /[A-Za-z0-9_\p{L}\p{M}]/u;

// a comparison series' marker (utils.js substituteAnchorMarkers), which finds its closing bracket by counting
const ANCHOR = '__ANCHOR__(';

const ONE_NAME = /^\s*[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)?\s*$/;

/** The text's tokens, or an error naming what can't be in it. `depth` is the number of brackets around a token. */
function tokensOf(s, db) {
  const out = [];
  const open = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/[ \t\r\n]/.test(c)) { i++; continue; }
    if (c === "'" || c === '"') {
      let j = i + 1;
      for (;; j++) {
        if (j >= s.length) throw new Error('a quote is not closed');
        if (s[j] === '\0') throw new Error('an unusable character');
        if (s[j] !== c) continue;
        // a quote after an odd number of backslashes closes the text for one database and not for another
        let b = 0;
        while (s[j - 1 - b] === '\\' && j - 1 - b > i) b++;
        if (b % 2 && db !== 'pg') throw new Error('a backslash before a quote');
        if (s[j + 1] === c) { j++; continue; }
        break;
      }
      const prev = s[i - 1];
      if (prev === '&' && /u/i.test(s[i - 2] || '')) throw new Error('escaped text');
      if (/e/i.test(prev || '') && !NAME_REST.test(s[i - 2] || ' ')) throw new Error('escaped text');
      const v = s.slice(i + 1, j);
      // a name's text is rewritten later (a long alias is shortened, a dot is split on)
      if (c === '"' && /['\\]/.test(v)) throw new Error('a quoted name with a quote in it');
      if (v.includes(ANCHOR)) throw new Error(`${ANCHOR}…) inside quotes`);
      out.push({ kind: c === "'" ? 'text' : 'quoted', v, depth: open.length, in: open[open.length - 1] });
      i = j + 1;
      continue;
    }
    if (/[0-9]/.test(c)) {
      const m = /^(?:\d+(?:\.\d*)?)(?:[eE][+-]?\d+)?/.exec(s.slice(i))[0];
      out.push({ kind: 'number', v: m, depth: open.length, in: open[open.length - 1] });
      i += m.length;
      continue;
    }
    if (NAME.test(c)) {
      let j = i + 1;
      while (j < s.length && NAME_REST.test(s[j])) j++;
      out.push({ kind: 'word', v: s.slice(i, j).toLowerCase(), depth: open.length, in: open[open.length - 1] });
      i = j;
      continue;
    }
    const note = /^--[^'"()\\$?;\r\n]*\n/.exec(s.slice(i, i + 500));   // a plain note, ended by its own line
    if (note) { i += note[0].length; continue; }
    const two = s.slice(i, i + 2);
    if (two === '--' || two === '/*' || two === '*/') throw new Error('a comment');
    if (c === '#' && s[i + 1] !== '>') throw new Error('an unusable character (#)');
    if (!'+-*/%<>=!|&^~@?:.,()[]#'.includes(c)) throw new Error(`an unusable character (${c})`);
    const tok = { kind: 'op', v: c, depth: open.length, in: open[open.length - 1] };
    out.push(tok);
    if (c === '(' || c === '[') { tok.at = out.length - 1; open.push(tok); }
    if (c === ')' || c === ']') {
      const o = open.pop();
      if (!o || o.v !== (c === ')' ? '(' : '[')) throw new Error('brackets that do not match');
      tok.depth = open.length; o.end = out.length - 1;
    }
    i++;
  }
  if (open.length) throw new Error('brackets that do not match');
  return out;
}

const isName = (t) => !!t && (t.kind === 'word' || t.kind === 'quoted');
const is = (t, v) => !!t && t.v === v && (t.kind === 'word' || t.kind === 'op');

/** Why `text` can't be used in a query, or null when it can. */
function whyNot(text, db) {
  if (Number.isFinite(text)) return null;
  if (typeof text !== 'string') return 'a value that is not text';
  if (ONE_NAME.test(text)) return null;
  let ts;
  try { ts = tokensOf(text, db); } catch (e) { return e.message; }
  if (!ts.length) return 'empty';
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i], prev = ts[i - 1], next = ts[i + 1];
    const member = is(prev, '.');                       // `ds.table`: a column, whatever it is called
    if (is(t, ',') && t.depth === 0) return 'a comma outside brackets';

    if (is(t, '(') && isName(prev)) {
      const name = prev.v.toLowerCase();
      const schema = is(ts[i - 2], '.') ? ts[i - 3] : null;
      if (is(ts[i - 2], '.') && !(isName(schema) && ['pg_catalog', 'public'].includes(schema.v.toLowerCase()))) return `the function ${name}`;
      const keyword = prev.kind === 'word' && !schema
        && (BEFORE_BRACKET.has(name) || (name === 'group' && is(ts[i - 2], 'within')));
      if (!keyword && !ALLOWED_CALLS.has(name) && !ALLOWED_FAMILIES.test(name)) return `the function ${name}`;
    }
    if (is(t, '__anchor__') && is(next, '(')
      && ts.slice(i + 2, next.end).some((x) => ['text', 'quoted'].includes(x.kind) && /[()]/.test(x.v))) return 'quoted brackets in an anchor';
    if (t.kind !== 'word' || member) continue;

    if (READS_ROWS.has(t.v)) return `the word ${t.v}`;
    if (t.v === 'with' && !is(next, 'time')) return 'the word with';
    if ((t.v === 'group' || t.v === 'order') && is(next, 'by') && t.depth === 0) return `${t.v} by outside brackets`;
    if (t.v === 'where' && !(is(prev, '(') && is(ts[i - 2], 'filter'))) return 'the word where';
    if (t.v === 'from') {
      const distinct = is(prev, 'distinct') && (is(ts[i - 2], 'is') || is(ts[i - 2], 'not'));
      const caller = t.in && ts[t.in.at - 1];
      const part = isName(caller) && TAKES_FROM.has(caller.v) && !is(prev, '(');
      if (!distinct && !part) return 'the word from';
    }
    if (t.v === 'in') {
      if (t.in && is(ts[t.in.at - 1], 'position') && !is(next, '(')) continue;   // position('a' in b)
      let before = prev, k = i - 1;
      while (before && before.kind === 'word' && (before.v === 'not' || before.v === 'global')) before = ts[--k];
      const operand = !!before && (['text', 'number', 'quoted'].includes(before.kind) || is(before, ')') || is(before, ']')
        || (before.kind === 'word' && !NOT_AN_OPERAND.has(before.v)) );
      if (!operand || !is(next, '(')) return 'an IN without a list';
      // one bare name in the brackets, however many, can be a table's
      const list = ts.slice(i + 2, next.end);
      if (list.every((x) => isName(x) || is(x, '.') || is(x, '(') || is(x, ')'))) return 'an IN without a list';
    }
  }
  return null;
}

const textMode = () => (String(process.env.DMS_QUERY_TEXT || '').toLowerCase() === 'log' ? 'log' : 'refuse');

const _said = new Set();
/** Throws `DMS_QUERY_TEXT` (a refused query) unless `why` is empty; under DMS_QUERY_TEXT=log it only says so, once. */
function refuseText(what, why, text) {
  if (!why) return;
  const line = `${what} can't have ${why}: ${String(text).replace(/\s+/g, ' ').slice(0, 200)}`;
  const log = textMode() === 'log';
  if (!_said.has(line)) {
    if (_said.size > 2000) _said.clear();
    _said.add(line);
    console.warn(`[query text] ${log ? 'would refuse' : 'refused'}: ${line}`);
  }
  if (!log) throw Object.assign(new Error(`Query refused: ${what} can't have ${why}`), { code: 'DMS_QUERY_TEXT' });
}
const checkText = (what, text, db) => refuseText(what, whyNot(text, db), text);
const isRefusedText = (e) => !!e && e.code === 'DMS_QUERY_TEXT';

// ------------------------------------------------ a whole request ------------------------------------------------

const FLAT_FILTERS = ['filter', 'exclude', 'gt', 'gte', 'lt', 'lte', 'like', 'notLike'];
const DIRECTION = /^\s*(?:asc|desc)?\s*(?:nulls\s+(?:first|last))?\s*$/i;
const JOIN_TYPE = /^\s*(?:(?:left|right|full|inner|outer|cross|any|all|asof|semi|anti|global)\s*)+$/i;
const PLAIN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const keysOf = (o) => Object.keys(Object(o ?? {}));
const listOf = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);

function checkTree(node, what, db) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node.groups)) {
    if (node.op != null && !/^(?:and|or)$/i.test(String(node.op))) refuseText(what, 'a group that is neither AND nor OR', node.op);
    node.groups.forEach((n) => checkTree(n, what, db));
    return;
  }
  if (node.col != null && node.col !== '') checkText(what, node.col, db);
  if (node.op === 'time' && node.value?.compareEndAccessor != null) checkText(what, node.value.compareEndAccessor, db);
}

/** Checks every piece of text in a dataset query's options (parsed) and the columns it asks for. */
function checkQuery(options, attributes = [], db = null) {
  const o = options || {};
  listOf(attributes).forEach((a) => checkText('A column', a, db));
  for (const f of FLAT_FILTERS) keysOf(o[f]).forEach((c) => checkText('A filter', c, db));
  if (o.filterRelation != null && !/^(?:and|or)$/i.test(String(o.filterRelation))) refuseText('A filter', 'that relation', o.filterRelation);
  listOf(o.normalFilter).forEach((n) => n && n.column != null && checkText('A filter', n.column, db));
  checkTree(o.filterGroups, 'A filter', db);
  listOf(o.groupBy).forEach((g) => checkText('Group by', g, db));
  keysOf(o.groupByAliasExprs).forEach((g) => checkText('Group by', o.groupByAliasExprs[g], db));
  listOf(o.having).forEach((h) => checkText('Having', h, db));
  keysOf(o.orderBy).forEach((c) => {
    checkText('Order by', c, db);
    if (o.orderBy[c] != null && !DIRECTION.test(String(o.orderBy[c]))) refuseText('Order by', 'that direction', o.orderBy[c]);
  });
  listOf(o.seriesVariants).forEach((v) => checkTree(v && v.filterGroups, 'A series filter', db));
  if (o.seriesKey != null && !PLAIN.test(String(o.seriesKey))) refuseText('A series', 'that key', o.seriesKey);
  checkJoin(o.join, db);
}

function checkJoin(join, db) {
  if (!join || typeof join !== 'object') return;
  if (join.on != null && !Array.isArray(join.on)) refuseText('A join', 'that shape', JSON.stringify(join.on));
  for (const j of listOf(join.on)) {
    if (!j || typeof j !== 'object') continue;
    if (!PLAIN.test(String(j.table))) refuseText('A join', 'that alias', j.table);
    if (['union', 'except'].includes(j.mergeStrategy)) continue;      // no condition, and its type is only compared
    if (!JOIN_TYPE.test(String(j.type))) refuseText('A join', 'that type', j.type);
    if (j.on) checkText('A join condition', j.on, db);
    checkTree(j.filterGroups, 'A join condition', db);
  }
}

/** The columns a query may ask for. One that is refused is left out, and arrives empty. */
function usableColumns(attributes, db) {
  return listOf(attributes).filter((a) => {
    try { checkText('A column', a, db); return true; } catch (e) { if (isRefusedText(e)) return false; throw e; }
  });
}

/** `run()`, or `empty` when the query is refused: one bad query must not fail the others in the same request. */
async function orEmpty(empty, run) {
  try { return await run(); } catch (e) { if (isRefusedText(e)) return empty; throw e; }
}

// a name that goes between quotes in the SQL (a JSON key, a quoted column)
const isKeyName = (n) => typeof n === 'string' && n.trim() !== '' && !/['"\\\0]/.test(n);

module.exports = { whyNot, checkText, checkQuery, refuseText, usableColumns, orEmpty, isKeyName, isRefusedText };
