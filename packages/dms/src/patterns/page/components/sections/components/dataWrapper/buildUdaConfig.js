/**
 * buildUdaConfig — Pure function that produces a complete UDA options object + attributes list
 * from persisted data source state (externalSource, columns, filters).
 *
 * This replaces the scattered logic previously split across:
 * - useSetDataRequest effect in dataWrapper/index.jsx (derives groupBy/orderBy/fn/meta from columns)
 * - getData() steps in utils.jsx (builds UDA options, resolves column refs, compiles filters)
 *
 * The builder is testable in isolation — given inputs, it deterministically produces the UDA config.
 * It does NOT make API calls or use React hooks.
 *
 * NOTE: Multiselect filter value resolution requires async API calls and is NOT handled here.
 * The caller (getData or the data loader) must resolve multiselect values before or after calling this.
 */

// ─── Column name helpers ────────────────────────────────────────────────────

const columnRenameRegex = /\s+as\s+/i;
const splitColNameOnAS = (name) => name.split(columnRenameRegex);
import { EXTERNAL_SOURCE_KEY } from "./schema";
import { calculateIsJoinPresent } from "../dataWrapper/utils/joinUtils";
import { parseTimeFilterURL, mergeUrlOntoExposedAxes } from "./utils/timeFilter";
export const isCalculatedCol = ({ display, type, origin, name }) =>
  display === "calculated" ||
  type === "calculated" ||
  origin === "calculated-column" ||
  (name && name.toLowerCase().includes(" as "));

/**
 * Column reference string — the SQL accessor used in WHERE/GROUP BY/ORDER BY.
 * DMS columns use data->>'col', DAMA columns use col directly.
 *
 * When joins are present, buildUdaConfig prefixes each column name with its
 * table alias (e.g., "djs.on_air_name"). DMS sources store column values inside
 * a single `data` JSONB column on the split table, so the SQL must read
 * `<alias>.data->>'<rawName>'` rather than `data->>'<alias>.<rawName>'` (which
 * would look up a JSON property literally named "alias.rawName" — never exists).
 */
export const attributeAccessorStr = (col, isDms, isCalculated, isSystemCol) => {
  if (
    isCalculated ||
    isSystemCol ||
    splitColNameOnAS(col)[0]?.includes("data->>")
  ) {
    return splitColNameOnAS(col)[0];
  }
  if (!isDms) return col;
  const dotIdx = col.indexOf(".");
  if (dotIdx > 0 && /^[a-zA-Z_]\w*\.\w+$/.test(col)) {
    const alias = col.slice(0, dotIdx);
    const name = col.slice(dotIdx + 1);
    return `${alias}.data->>'${name}'`;
  }
  return `data->>'${col}'`;
};

/**
 * Ref name — column reference for use in SQL expressions (WHERE, GROUP BY).
 * No 'AS' alias, just the accessor.
 */
export const refName = (column, isDms) =>
  attributeAccessorStr(
    column.name,
    isDms,
    isCalculatedCol(column),
    column.systemCol,
  );

/**
 * Apply aggregate function to a column accessor, returning the full "expr AS alias" string.
 * This is what goes into the SELECT clause.
 */
export const applyFn = (col = {}, isDms = false) => {
  const isCalculated = isCalculatedCol(col);

  const colNameWithAccessor = attributeAccessorStr(
    col.name,
    isDms,
    isCalculated,
    col.systemCol,
  );
  const colNameAfterAS = (
    (isCalculated ? splitColNameOnAS(col.name)[1] : col.name) || ""
  ).toLowerCase().replace(".", "_");

  const functions = {
    [undefined]:
      !isDms && !isCalculated
        ? colNameWithAccessor
        : `${colNameWithAccessor} as ${colNameAfterAS}`,
    "":
      !isDms && !isCalculated
        ? colNameWithAccessor
        : `${colNameWithAccessor} as ${colNameAfterAS}`,
    "exempt":
      !isDms && !isCalculated
        ? colNameWithAccessor
        : `${colNameWithAccessor} as ${colNameAfterAS}`,
    list: `array_to_string(array_agg(distinct ${colNameWithAccessor}), ', ') as ${colNameAfterAS}_list`,
    sum: isDms
      ? `sum((${colNameWithAccessor})::integer) as ${colNameAfterAS}_sum`
      : `sum(${colNameWithAccessor}) as ${colNameAfterAS}_sum`,
    avg: isDms
      ? `avg((${colNameWithAccessor})::integer) as ${colNameAfterAS}_avg`
      : `avg(${colNameWithAccessor}) as ${colNameAfterAS}_avg`,
    count: `count(${colNameWithAccessor}) as ${colNameAfterAS}_count`,
    max: `max(${colNameWithAccessor}) as ${colNameAfterAS}_max`,
  };

  return functions[col.fn];
};

/**
 * Req name — the full SELECT expression including 'AS' alias.
 * This is what the server returns the column as.
 */
export const reqName = (col, isDms) => (!col ? null : applyFn(col, isDms));

/**
 * Total name — SUM(CASE WHEN numeric THEN value END) expression for total row.
 */
export const totalName = (column, isDms) => {
  const ref = refName(column, isDms);
  const [colNameBeforeAS, colNameAfterAS] = splitColNameOnAS(column.name);
  const totalAlias = colNameAfterAS || colNameBeforeAS;
  return `SUM(CASE WHEN (${ref})::text ~ '^-?\\d+(\\.\\d+)?$' THEN (${ref})::numeric ELSE NULL END ) as ${totalAlias}_total`;
};

// ─── Filter tree processing ─────────────────────────────────────────────────

const operationToExpressionMap = {
  filter: "IN",
  exclude: "NOT IN",
  gt: ">",
  gte: ">=",
  lt: "<",
  lte: "<=",
};

const fnToTextMap = {
  list: (colNameBeforeAs, colNameAfterAS) =>
    `array_to_string(array_agg(distinct ${colNameBeforeAs}), ', ') as ${colNameAfterAS}`,
  default: (colNameBeforeAs, colNameAfterAS, fn = "max") =>
    `${fn}(${colNameBeforeAs}) as ${colNameAfterAS}`,
};

const TEXT_TYPES = new Set([
  "text",
  "string",
  "varchar",
  "char",
  "character varying",
]);
const isTextColumn = (col) =>
  TEXT_TYPES.has((col?.dataType || col?.type || "").toLowerCase());

/**
 * Map filter tree column names to server-side ref names.
 * This is the SYNCHRONOUS version — it does NOT resolve multiselect values.
 * Multiselect resolution requires API calls and must happen separately.
 */
export const mapFilterGroupCols = (node, getColumn, isDms) => {
  if (!node || !Object.keys(node).length) return node;

  if (node.groups && Array.isArray(node.groups)) {
    return {
      ...node,
      groups: node.groups
        .map((child) => mapFilterGroupCols(child, getColumn, isDms))
        .filter(Boolean),
    };
  }

  // A leaf flagged `disabled` is suppressed — emit nothing. This is how the
  // viewer-facing "needs-value" TOGGLE (ExternalFilters) turns a unary
  // `empty`/`notempty` leaf OFF: the leaf stays in the tree (so the toggle keeps
  // rendering) but is dropped from the emitted query, so servers without the op
  // — and normal queries — are unaffected. Additive/BC: no pre-existing leaf
  // carries `disabled`.
  if (node.disabled) return null;

  // `never` matches no row (server: `1 = 0`). A join condition whose page variable
  // is empty becomes one (resolveJoinFilterGroups) — it carries no column or value.
  if (node.op === "never") return { op: "never" };

  // ── Blank-value drop-outs ───────────────────────────────────────────────
  // These guards are value-based and col-INDEPENDENT, so they run BEFORE the
  // `if (!col) return node` pass-through below. They must also cover leaves
  // whose `col` is not a section column — e.g. "option A" leaves where the col
  // is a raw SQL CASE expression sent to the server verbatim (region controls
  // on the tsmo2 reliability/congestion pages). Before this, such a leaf with
  // an all-empty value ([""], from an unset page variable) sailed past the
  // guard and compiled to `(CASE …) IN ('')` — silently blanking EVERY
  // reacting section on the page (ticket 2191484's "empty and stays empty").

  // For like ops, skip the node entirely when value is empty (all-empty-string array
  // or empty array). This matches the guard in extractLegacyColumnFilters and prevents
  // `LIKE '%%'` from being sent — which would silently exclude NULL rows.
  if (node.op === "like") {
    const vals = Array.isArray(node.value) ? node.value : (node.value != null ? [node.value] : []);
    if (!vals.length || !vals.every((v) => String(v).length)) return null;
  }

  // For filter/exclude ops, skip the node entirely when no real value remains
  // (empty array, or all-empty-string/null). An empty IN-list compiles to either
  // `col IN ()` — a Postgres syntax error that fails the whole query — or
  // `col IN ('')`, which silently matches nothing. Neither is ever the author's
  // intent: an unset page-filter leaf (e.g. a `usePageFilters` region control with
  // no selection) should WIDEN the query to "no constraint", not blank it. This
  // mirrors the `like` guard above and the multiselect empty-strip below; null
  // sentinels ('null'/'not null') survive (String length > 0) for IS NULL handling.
  if (node.op === "filter" || node.op === "exclude") {
    const vals = (Array.isArray(node.value) ? node.value : (node.value != null ? [node.value] : []))
      .filter((v) => v != null && String(v).length);
    if (!vals.length) return null;
  }

  // Same guard for the scalar comparison ops. A `usePageFilters` range leaf
  // (`received_at gte {from}`) is fed "" by usePageFilterSync until the control
  // that owns the variable has written it; `col >= ''` is a Postgres type error
  // on a timestamptz ("invalid input syntax…"), which the loader swallows into
  // "Error getting length" and an empty section. An unset bound is no bound.
  if (["gt", "gte", "lt", "lte"].includes(node.op)) {
    const vals = (Array.isArray(node.value) ? node.value : (node.value != null ? [node.value] : []))
      .filter((v) => v != null && String(v).length);
    if (!vals.length) return null;
  }

  // Leaf condition: map col name to refName
  const col = getColumn(node.col);
  if (!col) return node;

  const ref = attributeAccessorStr(
    col.name,
    isDms,
    isCalculatedCol(col),
    col.systemCol,
  );

  // `empty` / `notempty` are UNARY ops (col IS NULL OR col = '' / its negation).
  // They carry NO value, so the blank-value drop-outs above (like/filter/exclude)
  // must never discard them — those guards are op-scoped and already skip this op,
  // but we short-circuit here explicitly so the leaf is always emitted with just
  // the mapped col ref. `value` is irrelevant and dropped, so the server never
  // mints a bind placeholder for it (see getValuesFromGroup / buildLeafSQL in
  // dms-server uda/utils.js).
  if (node.op === "empty" || node.op === "notempty") {
    return { ...node, col: ref || node.col, value: undefined };
  }

  const mapped = {
    ...node,
    value: node.op === "like" ? `%${node.value}%` : node.value,
    col: ref || node.col,
  };

  // Time-filter instant mode: resolve `compareEnd` (a column name or alias)
  // to its full SQL accessor and stash on the value. The server's instant
  // predicate prefers `compareEndAccessor` when present, falling back to its
  // built-in `data->>'<name>'` derivation (which only works for stored
  // columns). Without this, calc columns referenced as compareEnd would
  // resolve server-side to `data->>'<calc_alias>'` — a non-existent JSON key.
  if (node.op === "time" && node.value?.compareEnd) {
    const endCol = getColumn(node.value.compareEnd);
    if (endCol) {
      const endRef = attributeAccessorStr(
        endCol.name,
        isDms,
        isCalculatedCol(endCol),
        endCol.systemCol,
      );
      if (endRef) {
        mapped.value = { ...mapped.value, compareEndAccessor: endRef };
      }
    }
  }

  // For multiselect columns with filter/exclude ops, use array_contains/array_not_contains
  // so the server does JSON array membership check instead of the old client-side fetch-and-match.
  // Null sentinels ('null'/'not null') are kept as-is for IS NULL / IS NOT NULL handling.
  if (col.type === "multiselect" && (node.op === "filter" || node.op === "exclude")) {
    const normalized = (Array.isArray(node.value) ? node.value : [node.value])
      .map((v) => v?.value ?? v)
      .filter((v) => v != null && v !== "");

    const hasNullSentinel = normalized.includes("null") || normalized.includes("not null");
    const realValues = normalized.filter((v) => v !== "null" && v !== "not null");

    if (realValues.length && !hasNullSentinel) {
      mapped.op = node.op === "exclude" ? "array_not_contains" : "array_contains";
      mapped.value = realValues;
    }
  }

  // Map is_null / is_not_null ops to null sentinels (and blank strings for text columns)
  if (node.op === "is_not_null" || node.op === "is_null") {
    const sentinels = isTextColumn(col) ? ["null", ""] : ["null"];
    mapped.op = node.op === "is_not_null" ? "exclude" : "filter";
    mapped.value = sentinels;
  }

  // If condition has an aggregate fn, compute the HAVING expression
  if (node.fn) {
    const fnExpr = splitColNameOnAS(
      applyFn({ ...col, fn: node.fn }, isDms),
    )[0];
    const opExpr = operationToExpressionMap[node.op];
    const val = Array.isArray(mapped.value) ? mapped.value[0] : mapped.value;
    if (fnExpr && opExpr && val != null) {
      mapped.havingExpr = `${fnExpr} ${opExpr} ${val}`;
    }
  }

  return mapped;
};

/**
 * Extract conditions with havingExpr from a mapped filter tree.
 * Returns { filterGroups: cleaned tree, having: string[] }
 */
export const extractHavingFromFilterGroups = (node) => {
  if (!node || !Object.keys(node).length)
    return { filterGroups: node, having: [] };

  if (!node.groups) {
    if (node.havingExpr) return { filterGroups: null, having: [node.havingExpr] };
    return { filterGroups: node, having: [] };
  }

  const having = [];
  const keptGroups = [];
  for (const child of node.groups) {
    const result = extractHavingFromFilterGroups(child);
    having.push(...result.having);
    if (result.filterGroups) keptGroups.push(result.filterGroups);
  }
  return { filterGroups: { ...node, groups: keptGroups }, having };
};

/**
 * Extract conditions with isNormalFilter from a filter tree.
 * Returns { cleaned: tree without normal filters, normalFilters: array }
 */
export const extractNormalFiltersFromGroups = (node) => {
  if (!node || !Object.keys(node).length)
    return { cleaned: node, normalFilters: [] };

  if (!node.groups) {
    if (node.isNormalFilter) {
      return {
        cleaned: null,
        normalFilters: [
          {
            column: node.col,
            values: Array.isArray(node.value) ? node.value : [node.value],
            operation: node.op,
            fn: node.fn,
            valueCol: node.valueCol,
          },
        ],
      };
    }
    return { cleaned: node, normalFilters: [] };
  }

  const normalFilters = [];
  const keptGroups = [];
  for (const child of node.groups) {
    const result = extractNormalFiltersFromGroups(child);
    normalFilters.push(...result.normalFilters);
    if (result.cleaned) keptGroups.push(result.cleaned);
  }
  return { cleaned: { ...node, groups: keptGroups }, normalFilters };
};

// ─── Custom bucket filtering ────────────────────────────────────────────────


// ─── Page filter application ────────────────────────────────────────────────

const isGroup = (node) => node?.groups && Array.isArray(node.groups);

export const hasAnyFilterLeaf = (node) => {
  if (!node) return false;
  if (isGroup(node)) return node.groups.some(hasAnyFilterLeaf);
  return true;
};

// Merges ephemeral table-header filters (state.tableFilters) with the persisted filter
// tree as two SIBLING groups under one AND — never spliced into the tree's own root
// group — so the tree's own op (AND or OR) keeps its original meaning and header
// filters always narrow rather than risk becoming OR-alternatives. The persisted tree
// is only included as a sibling when it actually has a leaf; an empty tree would
// otherwise AND in an empty group, which the SQL builder can't render safely.
export const mergeTableFilters = (filters, tableFilters) => {
  if (!tableFilters?.length) return filters;
  const tableFilterGroup = { op: "AND", groups: tableFilters };
  return hasAnyFilterLeaf(filters)
    ? { op: "AND", groups: [filters, tableFilterGroup] }
    : tableFilterGroup;
};

const sameSource = (a, b) => (a ?? null) === (b ?? null);

// Removes the leaf(s) for one column (matched by name + source) from a filter tree —
// e.g. so a column's own condition doesn't narrow its own dropdown options — collapsing
// any group left empty by the removal, at any depth, so a stripped nested group can't
// reach the SQL builder as an empty `()`.
export const pruneColumnFromFilterTree = (node, col, sourceId) => {
  if (!node) return null;
  if (isGroup(node)) {
    const groups = node.groups
      .map((child) => pruneColumnFromFilterTree(child, col, sourceId))
      .filter(Boolean);
    return groups.length ? { ...node, groups } : null;
  }
  return node.col === col && sameSource(node.source_id, sourceId) ? null : node;
};

// Drops leaves whose source doesn't match `sourceId`. A cross-join leaf needs
// applyTableAliasToJoin's table-alias prefixing to resolve to the right table — an
// unaliased reference under a join can be ambiguous or silently read the wrong table.
// That resolution isn't reused here (yet — see filter-options-reuse-builduda-pipeline.md),
// so cross-source leaves are dropped rather than risk a wrong/invalid reference. Same
// empty-group collapse as pruneColumnFromFilterTree.
export const restrictFilterTreeToSource = (node, sourceId) => {
  if (!node) return null;
  if (isGroup(node)) {
    const groups = node.groups
      .map((child) => restrictFilterTreeToSource(child, sourceId))
      .filter(Boolean);
    return groups.length ? { ...node, groups } : null;
  }
  return sameSource(node.source_id, sourceId) ? node : null;
};

// Runs a filter tree through the same normalFilter/HAVING-extraction + column-name
// mapping passes buildUdaConfig uses for the main query (extractNormalFiltersFromGroups
// -> mapFilterGroupCols -> extractHavingFromFilterGroups), keeping only the resulting
// WHERE-clause tree. This is what lets an options/distinct-values query reuse the exact
// leaf-shape handling the main query already gets right — unary empty/is_null, time,
// multiselect array_contains, and isNormalFilter/fn (HAVING) leaves are excluded or
// resolved correctly instead of being misrepresented by a second hand-rolled reducer.
export const resolveFilterGroupsForQuery = (tree, getColumn, isDms) => {
  // A bare `{}` (e.g. an unconfigured legacy filters value) is truthy but has neither
  // `.groups` nor `.col` — hasAnyFilterLeaf would otherwise treat it as a real leaf and
  // send it straight into mapFilterGroupCols/buildGroupSQL, which assume every non-group
  // node is a proper `{col, op, value}` leaf.
  const normalized = tree && !isGroup(tree) && !tree.col ? null : tree;
  if (!hasAnyFilterLeaf(normalized)) return null;
  const { cleaned } = extractNormalFiltersFromGroups(normalized);
  const mapped = mapFilterGroupCols(cleaned, getColumn, isDms);
  const { filterGroups } = extractHavingFromFilterGroups(mapped);
  return hasAnyFilterLeaf(filterGroups) ? filterGroups : null;
};

export const applyTableAliasToJoin = (filterTree, sourceIdToAlias, baseSourceId) => {
    if (!filterTree) return filterTree;
  
  const applyToNode = (node) => {
    if (isGroup(node)) {
      return { ...node, groups: node.groups.map(applyToNode) };
    }

    let newNode = { ...node };

    const prefix = sourceIdToAlias[node.source_id] || (node.source_id === baseSourceId ? 'ds' : "");
    // Always alias 'col' if it exists
    if (newNode.col && prefix) {
      newNode.col = `${prefix}.${newNode.col.split('.').pop()}`;
    }

    // Alias 'searchParamKey' if it exists to allow PageFilter application to find it
    if (newNode.searchParamKey && prefix) {
      //TODO JOIN TESTING -- need to test page filters / search params
      const paramKey = newNode.searchParamKey.split('.').pop();
      newNode.searchParamKey = `${prefix}.${paramKey}`;
    }

    return newNode;
  };

  return applyToNode(filterTree, sourceIdToAlias);
};

/**
 * Apply page-level filter values to conditions with usePageFilters=true.
 * Returns a new filter tree with values updated from pageFilters.
 */
export const applyPageFilters = (filterTree, pageFilters) => {
  if (
    !filterTree ||
    !pageFilters ||
    !Object.keys(pageFilters).length
  )
    return filterTree;

  const applyToNode = (node) => {
    if (isGroup(node)) {
      return { ...node, groups: node.groups.map(applyToNode) };
    }
    if (!node?.usePageFilters) return node;

    const key = node.searchParamKey || node.col;
    const pageValues = pageFilters[key];

    // Unary `empty`/`notempty` leaves carry no value — the page filter's mere
    // PRESENCE toggles inclusion. Absent → `disabled` (mapFilterGroupCols drops
    // it → no clause); present → enabled. This is what lets the ExternalFilters
    // needs-value toggle round-trip through pageState/URL and drive OTHER
    // reacting sections that hold the same `empty` leaf. Additive/BC: only
    // `empty`/`notempty` + usePageFilters leaves are affected (both brand new).
    if (node.op === 'empty' || node.op === 'notempty') {
      const active = Array.isArray(pageValues)
        ? pageValues.some((v) => v != null && String(v).length)
        : pageValues != null && pageValues !== '';
      return { ...node, disabled: !active };
    }

    if (!pageValues) return node;

    // Time filters carry a structured value object — pageState stores a
    // compact URL token like 'last:7d' as a single-element string array.
    // Parse the token into a TimeFilterValue so the leaf flows correctly into
    // the SQL builder. Bad tokens leave the saved value untouched so a typo'd
    // URL doesn't blow away an admin's configured filter.
    if (node.op === 'time') {
      const token = Array.isArray(pageValues) ? pageValues[0] : pageValues;
      const parsed = typeof token === 'string' ? parseTimeFilterURL(token) : null;
      // mergeUrlOntoExposedAxes preserves author-locked axes when the leaf has
      // `exposedAxes` set; a Phase 2-4 leaf without `exposedAxes` continues to
      // wholesale-replace as before (back-compat).
      return parsed ? { ...node, value: mergeUrlOntoExposedAxes(node.value, parsed) } : node;
    }

    // An UNSET page filter must behave like an absent one. pageState delivers
    // unset variables as "" (registered default; caught by the falsy check
    // above) or [""] (the same "" after a split(",")): both must keep the
    // leaf's saved value, NOT substitute. Substituting [""] compiled to
    // `col IN ('')` → 0 rows on every reacting section (ticket 2191484's
    // "empty and stays empty"). A true [] is different — a deliberately
    // cleared control — and keeps its long-standing meaning: substitute [],
    // which the downstream empty-IN guard drops → the query WIDENS.
    const arr = Array.isArray(pageValues) ? pageValues : [pageValues];
    const normalized = arr.filter((v) => v != null && String(v).length);
    if (arr.length && !normalized.length) return node;
    return { ...node, value: normalized };
  };

  return applyToNode(filterTree);
};

/**
 * A filter leaf can opt into `requireResolved: true` — its value must be supplied
 * by a page/action param (resolved via usePageFilterSync) before the section is
 * allowed to query. Until then the leaf value is empty, and firing the query would
 * (after the empty-IN strip in mapFilterGroupCols) drop the only intended constraint
 * and scan the whole table — exactly the unfiltered scan this guard prevents. It
 * also avoids the "flash": a section that resolves its scope from a published action
 * param (e.g. a load_publish driver) would otherwise paint its saved default first,
 * then re-query once the param lands. Returns true while ANY requireResolved leaf is
 * still unresolved (empty value); callers defer the fetch. usePageFilterSync writes
 * the value once the param publishes → fetchKey changes → the section fetches once.
 */
export const hasUnresolvedRequiredLeaf = (node) => {
  if (!node) return false;
  if (isGroup(node)) return node.groups.some(hasUnresolvedRequiredLeaf);
  if (!node.requireResolved) return false;
  const vals = Array.isArray(node.value) ? node.value : node.value == null ? [] : [node.value];
  return !vals.some((v) => v != null && String(v).length);
};

/**
 * "Include prior period" expansion. For any leaf flagged
 * `includePriorPeriod`, expand each NUMERIC value `v` to also include
 * `v - step`, `v - 2*step`, … (`priorPeriodCount` steps) so the prior
 * period(s) land in scope alongside the selected one. This lets a card
 * compute "vs prior period" deltas (GROUP BY period + lag() + a formula
 * column) from a SINGLE period control.
 *
 * Runs as its own pass over the RESOLVED filter tree — AFTER applyPageFilters —
 * so it catches the value whether it arrived via a live page filter or sits on
 * the section's saved leaf. Non-numeric values pass through untouched; leaf op
 * stays `filter` (IN). Leaves without the flag are returned unchanged, so
 * existing rows are byte-identical.
 */
export const applyPriorPeriodExpansion = (filterTree) => {
  if (!filterTree) return filterTree;

  const applyToNode = (node) => {
    if (isGroup(node)) {
      return { ...node, groups: node.groups.map(applyToNode) };
    }
    if (!node?.includePriorPeriod) return node;
    if (!Array.isArray(node.value) || !node.value.length) return node;

    const step = Number(node.priorPeriodStep) || 1;
    const count = Number(node.priorPeriodCount) || 1;
    const expanded = [];
    for (const raw of node.value) {
      expanded.push(raw);
      const v = Number(raw);
      if (raw !== '' && raw !== null && Number.isFinite(v)) {
        const isStr = typeof raw === 'string';
        for (let i = 1; i <= count; i++) {
          const prior = v - i * step;
          expanded.push(isStr ? String(prior) : prior);
        }
      }
    }
    return { ...node, value: [...new Set(expanded)] };
  };

  return applyToNode(filterTree);
};

export const flattenFilterValues = filterTree => {
  if (!filterTree) return filterTree;

  const applyToNode = (node) => {
    if (isGroup(node)) {
      return { ...node, groups: node.groups.map(applyToNode) };
    }

    if (!Array.isArray(node.value) || !node.value.length) return node;

    return { ...node, value: node.value.flat() };
  };

  return applyToNode(filterTree);
}

/**
 * Comparison-series filter patch: merge a variant's filter tree over the base.
 *
 * A variant is a *patch*, not a blind AND. On any column the patch constrains it
 * **replaces** the base's leaf for that column; columns the patch doesn't touch are
 * inherited; the patch's own leaves are AND-appended. This one rule covers every
 * combination an author needs:
 *   • base `tmc IN(route)` + patch `date BETWEEN …` → AND (period appended)
 *   • base `date …`        + patch `tmc IN(route)`  → base date kept, route replaces
 *   • base (metric/axis only) + patch `tmc + date`  → patch is the whole tree
 *
 * Both trees are the standard `{ op, groups:[…leaf{col,op,value}] }` shape (raw
 * column names, pre-resolution). Returns a new tree; never mutates the inputs.
 */
export const mergeVariantFilters = (baseTree, patchTree) => {
  const patch = patchTree && patchTree.groups?.length ? patchTree : null;

  // Columns the patch constrains (any depth) → these base leaves get pruned.
  const touched = new Set();
  const collect = (node) => {
    if (!node) return;
    if (node.groups) { node.groups.forEach(collect); return; }
    if (node.col) touched.add(node.col);
  };
  if (patch) collect(patch);

  const prune = (node) => {
    if (!node) return null;
    if (node.groups) {
      const groups = node.groups.map(prune).filter(Boolean);
      return groups.length ? { ...node, groups } : null;
    }
    return touched.has(node.col) ? null : node;
  };
  const prunedBase = baseTree && baseTree.groups?.length ? prune(baseTree) : null;

  const groups = [];
  if (prunedBase) groups.push(prunedBase);
  if (patch) groups.push(patch);

  if (!groups.length) return { op: 'AND', groups: [] };
  if (groups.length === 1) return groups[0];
  return { op: 'AND', groups };
};

/**
 * Comparison-series dynamic binding: resolve a published page-state list into the
 * engine's `[{ label, filters }]` variant shape (Piece 3).
 *
 * This is the dynamic counterpart of the static `comparisonSeries.variants` JSON.
 * The list comes from a `pageState.filters` action param (a "comparison_series"
 * componentFunctions subscriber publishes/binds it); `subArgs` carries the keys the
 * subscriber was configured with. Pure + exported so it unit-tests without React.
 *
 * @param {Object} subArgs - { labelKey, valueKey, column } from the subscriber config.
 * @param {Array}  rawList - the action param's `values` array (one entry per variant).
 * @returns {Array<{label, filters}>} resolved variants (entries missing label/filters dropped).
 *
 * Each entry becomes one variant:
 *   • `label`   = entry[labelKey]  (or the bare entry when it's a string and no labelKey).
 *   • `filters` = entry[valueKey] when that is already a filter tree (`op`/`col`/`groups`);
 *                 otherwise, when `column` is set, a leaf `{ col, op:'filter', value:[…] }`
 *                 built from the value(s). Mirrors the base/variant filter-tree shape so
 *                 `mergeVariantFilters` + `resolveArmTree` consume it unchanged.
 *
 * Composite `{ id, value }` payloads (spreadsheet click_publish per-row identity) are
 * unwrapped to `.value` first — the same `{id,value}` unwrap usePageFilterSync applies.
 */
export const resolveComparisonVariants = (subArgs, rawList) => {
  const { labelKey, valueKey, column } = subArgs || {};
  return (rawList || [])
    .map((entry) => {
      const entryVal =
        entry && typeof entry === 'object' &&
        labelKey && entry[labelKey] === undefined && entry.value !== undefined
          ? entry.value
          : entry;

      const label = labelKey
        ? entryVal?.[labelKey]
        : typeof entryVal === 'string'
          ? entryVal
          : undefined;

      const rawVal = valueKey ? entryVal?.[valueKey] : entryVal;

      let filters;
      if (rawVal && typeof rawVal === 'object' && (rawVal.op || rawVal.col || rawVal.groups)) {
        filters = rawVal; // already a filter tree
      } else if (column && rawVal !== undefined && rawVal !== null && rawVal !== '') {
        filters = {
          op: 'AND',
          groups: [{ col: column, op: 'filter', value: Array.isArray(rawVal) ? rawVal : [rawVal] }],
        };
      }

      // `color` rides along verbatim when the entry carries one (e.g. a
      // ReportRouteList route's identity color) — a pure client-rendering hint,
      // consumed by the chart's colorsByKey resolution (see
      // ui/components/graph_new/index.jsx). Never validated/transformed here;
      // an entry without one simply omits the key (BC for every existing
      // dynamic subscriber, none of which carry `color` today).
      return label && filters
        ? { label, filters, ...(entryVal?.color ? { color: entryVal.color } : {}) }
        : null;
    })
    .filter(Boolean);
};

/**
 * Effective comparison-series variant list — the single precedence rule both
 * `buildUdaConfig` (server-bound query fan-out) and the chart render path
 * (client-side colorsByKey resolution, see ui/components/graph_new/index.jsx)
 * must apply identically: a dynamic subscriber's resolved `config` (even `[]`)
 * always wins over the static author-authored `variants` JSON.
 */
export const getEffectiveComparisonVariants = (comparisonSeries) =>
  comparisonSeries?.config !== undefined
    ? comparisonSeries.config
    : comparisonSeries?.variants || [];

/**
 * Reserved `paramKey` sentinel a `comparison_series` subscriber can carry instead of an
 * author-typed literal. A subscriber configured with this sentinel resolves its own,
 * private action-param key from its own section id via `selfParamKey` (see
 * `usePageFilterSync.js`) rather than a page-wide key someone has to type/copy. Lets a
 * component template ship pre-wired to "give me my own slot" with no per-instance
 * authoring step — any future subscriber-driven feature can reuse the same sentinel.
 */
export const SELF_PARAM_KEY_SENTINEL = '$self';

/**
 * Derives a section's private action-param key from its own section id. Pure + exported
 * so both the resolver (`usePageFilterSync.js`, reading the published value) and a
 * publisher (e.g. `ReportRouteList`, writing it via `setActionParam`) compute the
 * identical key from the same id with no coordination needed.
 *
 * @param {string} sectionId
 * @returns {string|undefined} the derived key, or `undefined` when `sectionId` isn't known yet.
 */
export const selfParamKey = (sectionId) =>
  sectionId ? `__self__${sectionId}` : undefined;

// ─── Legacy column filter extraction ────────────────────────────────────────

/**
 * Extract filter/exclude/gt/gte/lt/lte/like from deprecated columns[].filters arrays.
 * This handles the old filter format that hasn't been migrated to filterGroups yet.
 */
const extractLegacyColumnFilters = (columns) => {
  const result = {};

  for (const column of columns) {
    const isNormalisedColumn =
      columns.filter(
        (col) => col.name === column.name && col.filters?.length,
      ).length > 1;

    for (const f of column.filters || []) {
      if (
        !Array.isArray(f.values) ||
        !f.values.every((v) => typeof v !== "object") ||
        !f.values.length
      )
        continue;

      const { operation, fn } = f;
      let { values } = f;

      // For filter/exclude, drop empty-string/null values before they reach the
      // server. An unset page-filter leaf (e.g. a blank `?system=` driving an
      // `is_interstate` control, or a blank `?region=`) resolves to [""], which
      // compiles to `col IN ('')` and errors on numeric columns ("Error getting
      // length"). Null sentinels ('null'/'not null') survive (String length > 0)
      // for IS NULL handling. Mirrors the filterGroups guard in mapColumnFilters.
      // Skip the leaf entirely when no real value remains.
      if (operation === "filter" || operation === "exclude") {
        values = values.filter((v) => v != null && String(v).length);
        if (!values.length) continue;
      }

      if (
        operation === "like" &&
        !(values.length && values.every((v) => v.length))
      ) {
        result[operation] = {};
      } else if (isNormalisedColumn) {
        (result.normalFilter ??= []).push({
          column: column.name,
          values,
          operation,
          fn,
        });
      } else {
        result[operation] = {
          ...(result[operation] || {}),
          [column.name]: values,
        };
      }
    }

    if (column.excludeNA) {
      result.exclude =
        result.exclude && result.exclude[column.name]
          ? {
              ...result.exclude,
              [column.name]: [...result.exclude[column.name], "null"],
            }
          : { ...(result.exclude || {}), [column.name]: ["null"] };
    }
  }

  return result;
};

// ─── Column settings computation ────────────────────────────────────────────

/**
 * Build columnsWithSettings — enriches user columns with server-side ref/req/total names.
 * This is the core column metadata computation previously inline in getData().
 */
export const buildColumnsWithSettings = (columns, sourceColumns, isDms) => {
  const sourceColumnsByName = new Map([
    ...(columns || [])
      .filter((c) => c.systemCol)
      .map((col) => [col.name, col]),
    ...sourceColumns.map((col) => [col.name, col]),
  ]);

  const duplicatedColumnNames = new Set(
    columns.filter((col) => col.isDuplicate).map((col) => col.name),
  );

  return columns
    .filter(({ actionType, type }) => !actionType && type !== "formula")
    .map((column) => {
      const originalColumn = sourceColumnsByName.get(column.name);
      const fullColumn = { ...(originalColumn ?? {}), ...column };

      const isCalculated = isCalculatedCol(column);
      const isCopiedColumn =
        !column.isDuplicate && duplicatedColumnNames.has(column.name);
      // The comparison-series discriminator is a synthetic server-side alias, not a
      // real column: its ref/req must stay the bare alias (verbatim). If it went
      // through attributeAccessorStr it'd become `data->>'<alias>'` for DMS sources
      // — a phantom JSON key. The discriminator is provided by the fan-out's
      // `'<label>' as <seriesKey>` literal, so the attribute must round-trip by the
      // bare seriesKey. (DAMA returns the bare name anyway, so this only changes the
      // DMS path.)
      const isSyntheticAlias = column.origin === "comparison-series";
      const colReqName = isSyntheticAlias ? column.name : reqName(fullColumn, isDms);
      const colRefName = isSyntheticAlias
        ? column.name
        : attributeAccessorStr(column.name, isDms, isCalculated, column.systemCol);
      const [colNameBeforeAS, colNameAfterAS] = splitColNameOnAS(column.name);
      const totalAlias = (colNameAfterAS || colNameBeforeAS).replace(".", "_");
      const colTotalName = `SUM(CASE WHEN (${colRefName})::text ~ '^-?\\d+(\\.\\d+)?$' THEN (${colRefName})::numeric ELSE NULL END ) as ${totalAlias}_total`;

      return {
        ...fullColumn,
        isCalculatedColumn: isCalculated,
        isCopiedColumn,
        reqName: colReqName,
        refName: colRefName,
        totalName: colTotalName,
      };
    });
};

/**
 * Get columns to fetch — visible, non-formula, non-static columns + formula variable columns.
 * (`filter_control` columns never reach here — buildUdaConfig drops them at intake.)
 */
export const getColumnsToFetch = (columnsWithSettings, allColumns) => {
  const columnsToFetch = columnsWithSettings.filter(
    (column) =>
      column.show && column.type !== "formula" && column.origin !== "static",
  );

  // Collect variables used in formula columns and add them to fetch list
  const formulaVariableColumns = columnsWithSettings
    .filter((column) => column.type === "formula")
    .reduce((acc, curr) => {
      const variablesYetToBeFetched = (curr.variables || []).filter(
        (variable) =>
          !columnsToFetch.find(
            (ctf) =>
              ctf.name === variable.name &&
              ctf.isDuplicate === variable.isDuplicate &&
              ctf.copyNum === variable.copyNum,
          ),
      );
      acc.push(...variablesYetToBeFetched);
      return acc;
    }, []);

  if (formulaVariableColumns.length) {
    columnsToFetch.push(...formulaVariableColumns);
  }

  return columnsToFetch;
};

// ─── Normal filter column generation ────────────────────────────────────────

/**
 * Build normal filter columns (CASE WHEN expressions) from normalFilter array.
 * These are added to the columnsToFetch list.
 */
const buildNormalFilterColumns = (
  allNormalFilters,
  columns,
  columnsWithSettingsByName,
  isDms,
) => {
  // Build a map of isDuplicate columns by name for matching
  const duplicateColumnsByName = {};
  columns.forEach((col) => {
    if (col.normalName) {
      (duplicateColumnsByName[col.name] ??= []).push(col);
    }
  });
  const usedDuplicateIndices = {};

  const normalColumns = [];

  allNormalFilters.forEach(
    ({ column, values, operation, fn, valueCol: explicitValueCol }, i) => {
      const valueColumnName =
        explicitValueCol ||
        columns.find((col) => col.valueColumn)?.name ||
        "value";
      const fullValueColumn = columnsWithSettingsByName.get(valueColumnName);
      const valueColumn =
        fullValueColumn?.refName ||
        attributeAccessorStr(valueColumnName, isDms, false, false);

      let fullColumn;
      if (explicitValueCol) {
        const dupes = duplicateColumnsByName[column] || [];
        const idx = usedDuplicateIndices[column] || 0;
        fullColumn = dupes[idx] || { normalName: `${column}_nf_${i}` };
        usedDuplicateIndices[column] = idx + 1;
      } else {
        fullColumn = columns.find(
          (col) =>
            col?.name === column &&
            JSON.stringify(values) ===
              JSON.stringify(col?.filters?.[0]?.values),
        );
      }

      const filterColRef = explicitValueCol
        ? columnsWithSettingsByName.get(column)?.refName ||
          attributeAccessorStr(column, isDms, false, false)
        : column;

      if (column && fullColumn?.normalName && values?.length) {
        const name = fullColumn.normalName;
        const filterValues =
          ["gt", "gte", "lt", "lte"].includes(operation) &&
          Array.isArray(values)
            ? values[0]
            : Array.isArray(values)
              ? values.map((v) => `'${v}'`)
              : values;
        const nameBeforeAS = `CASE WHEN ${filterColRef} ${operationToExpressionMap[operation] || "IN"} (${filterValues}) THEN ${valueColumn} END`;
        const colReqName = fnToTextMap[fn]
          ? fnToTextMap[fn](nameBeforeAS, name)
          : fnToTextMap.default(nameBeforeAS, name, fn);
        normalColumns.push({ name, reqName: colReqName });
      }
    },
  );

  return normalColumns;
};

// ─── Joins ────────────────────────────────────────

/**
 * Join conditions — `join.sources[alias].filters`, a filter tree of the same shape as a
 * section's `filters`, written against the JOINED source's own columns (bare names).
 * The server ANDs it into that join's ON clause and binds its values, so a page
 * variable reaches a join the only way it reaches anything: as a leaf's value.
 * See planning/tessera/tasks/current/dms-compare-join-filter-groups-bar-tooltips.md (dms-template).
 */
export const joinFilterTrees = (join) =>
  Object.keys(join?.sources || {})
    .filter((alias) => alias !== "ds" && hasAnyFilterLeaf(join.sources[alias]?.filters))
    .map((alias) => ({ alias, tree: join.sources[alias].filters }));

/**
 * Every filter tree of a section that can hold a `usePageFilters` leaf: its own
 * `filters` and each join's conditions. Whatever follows page variables
 * (usePageFilterSync, preloadSectionData) walks this list, so a new tree is
 * followed by adding it here.
 */
export const sectionFilterTrees = (state) =>
  [state?.filters, ...joinFilterTrees(state?.join).map((t) => t.tree)].filter(Boolean);

// A page-variable leaf with no value. In a section filter it is dropped (the query
// widens). In a join it must match nothing, so the joined columns come back null
// when the variable is empty — an unconstrained join would fan the base rows out.
// A saved value on the leaf is its default, as for a section filter.
const neverIfUnset = (node) => {
  if (isGroup(node)) return { ...node, groups: node.groups.map(neverIfUnset) };
  if (!node?.usePageFilters || ["empty", "notempty", "time"].includes(node.op)) return node;
  const vals = (Array.isArray(node.value) ? node.value : node.value != null ? [node.value] : [])
    .filter((v) => v != null && String(v).length);
  return vals.length ? node : { op: "never" };
};

/**
 * One join's conditions, resolved for the query: page values applied, an empty
 * page-variable leaf turned into `never`, columns mapped to `<alias>.<col>` (or
 * `<alias>.data->>'<col>'` for a DMS source). Returns null when nothing remains.
 */
export const resolveJoinFilterGroups = ({ joinSource, alias, pageFilters }) => {
  let tree = joinSource?.filters;
  if (!hasAnyFilterLeaf(tree)) return null;
  if (pageFilters && Object.keys(pageFilters).length) tree = applyPageFilters(tree, pageFilters);
  tree = flattenFilterValues(applyPriorPeriodExpansion(neverIfUnset(tree)));

  const joinedCols = joinSource.sourceInfo?.columns || [];
  const getColumn = (name) => {
    const bare = String(name).startsWith(`${alias}.`) ? String(name).slice(alias.length + 1) : name;
    const col = joinedCols.find((c) => c.name === bare);
    if (!col) return undefined;
    return isCalculatedCol(col) ? col : { ...col, name: `${alias}.${col.name}` };
  };
  const mapped = mapFilterGroupCols(tree, getColumn, !!joinSource.sourceInfo?.isDms);
  return isGroup(mapped) && mapped.groups.length ? mapped : null;
};

export const buildJoin = ({ join, externalSource, pageFilters }) => {
  return {
    sources: buildJoinSources({ join, externalSource }),
    on: buildJoinOnClause({ join, externalSource, pageFilters }),
  };
};

/**
 * OUTPUT:
 * key is the "alias" given to each source.
 * value is either { view_id: 1648, env: "dama" }, or an udaConfig
 */
export const buildJoinSources = ({ join, externalSource }) => {
  const { sources } = join;
  return Object.keys(sources).reduce((acc, curKey) => {
    // If curKey is 'ds', this is our primary/base source.
    if (curKey === 'ds') return acc;

    // A pgFederated source has no DAMA view_id/env to resolve — it's passed
    // through as-is, resolved server-side (see buildJoin in dms-server).
    if (sources[curKey].pgFederated) {
      acc[curKey] = { pgFederated: sources[curKey].pgFederated };
      return acc;
    }

    const curSource = sources[curKey].source ? sources[curKey] : externalSource;
    acc[curKey] = {
      view_id: curSource.view || curSource.view_id,
      env: curSource?.env || curSource?.sourceInfo?.env,
    };

    return acc;
  }, {});
};

/**
 * Builds the join 'on' clauses.
 * Returns an array of join conditions, one for each extra source.
 *
 * Each side is JSONB-unwrapped when its source is DMS-internal (`alias.data->>'col'`)
 * vs accessed directly when DAMA-backed (`alias.col`). Without this, joining two
 * DMS sources produces SQL referencing physical columns that don't exist.
 *
 * A join column may also be a calculated expression (same " as <alias>" convention
 * used elsewhere for calculated columns, e.g. an externalSource column's own `name`)
 * rather than a plain column name — detected via the same `isCalculatedCol` heuristic
 * `refName`/`attributeAccessorStr` already use. In that case the raw expression is
 * used as-is (no `${alias}.` prefix, which would corrupt it), letting a calculated
 * join key reference already-joined aliases directly in its own expression body
 * (e.g. `if(table1.f_system < 3, ...) as dist_key`) — this is how a computed join
 * key against a value that only exists on a previously-joined table becomes
 * possible without the join engine itself supporting multi-hop joins.
 */
export const buildJoinOnClause = ({ join, externalSource, pageFilters }) => {
  const { sources, operator = "=" } = join;
  const baseIsDms = !!externalSource?.isDms;
  const accessor = (alias, col, isDmsSide) => {
    if (isCalculatedCol({ name: col })) return splitColNameOnAS(col)[0];
    return isDmsSide ? `${alias}.data->>'${col}'` : `${alias}.${col}`;
  };

  // The 'ds' is our base table. We join every other source onto it.
  return Object.keys(sources)
    .filter((alias) => alias !== "ds")
    .map((sourceAlias) => {
      // Find the joinColumns for this specific source
      const sourceJoinColumns = sources[sourceAlias].joinColumns || [];
      // Use the user-selected join type, defaulting to 'left'
      const type = sources[sourceAlias].type || "left";
      // Use the user-selected merge strategy, defaulting to 'join'
      const mergeStrategy = sources[sourceAlias].mergeStrategy || "join";
      const joinedIsDms = !!sources[sourceAlias].sourceInfo?.isDms;

      // Each sourceAlias should have a corresponding join condition string
      const conditions = sourceJoinColumns.map(
        (col) =>
          `${accessor("ds", col.dsColumn, baseIsDms)} ${operator} ${accessor(
            sourceAlias,
            col.joinSourceColumn,
            joinedIsDms,
          )}`,
      );

      // The join's own conditions ("Only rows where…"): a mapped filter tree the
      // server ANDs into this ON clause with bound values. Joins only — a union /
      // except merge has no ON.
      const filterGroups = mergeStrategy === "join"
        ? resolveJoinFilterGroups({ joinSource: sources[sourceAlias], alias: sourceAlias, pageFilters })
        : null;

      return {
        type,
        mergeStrategy,
        table: sourceAlias,
        on: conditions.join(" AND "),
        // isDms: the server casts a DMS source's text-stored numbers for gt/gte/lt/lte
        ...(filterGroups && { filterGroups, ...(joinedIsDms && { isDms: true }) }),
      };
    });
};

export const isJoinComplete = (joinSource) => {
  const strategy = joinSource.mergeStrategy || 'join';

  if (joinSource.pgFederated) {
    const { pgEnv, table, schema } = joinSource.pgFederated;
    if (!pgEnv || !table || !schema) {
      console.log("pgFederated join is missing pgEnv/table/schema::", joinSource);
      return false;
    }
  } else if (!joinSource.source || !joinSource.view) {
    console.log("join is missing source or view::", joinSource);
    return false
  }

  if (strategy === "union" || strategy === "except") {
    return true;
  } else if (strategy === "join") {
    if (!joinSource.type) {
      console.log("join is missing TYPE")
      return false
    };
    if (!joinSource.joinColumns || joinSource.joinColumns.length === 0) {
      console.log("join is missing 'on columns'::", joinSource);
      return false
    };

    if(!joinSource.joinColumns.every(col => col.dsColumn && col.joinSourceColumn)){
      console.log("join is missing a portion of join column pair")
    }

    return joinSource.joinColumns.every(col => col.dsColumn && col.joinSourceColumn);
  } else {
    console.log("unknown join strategy::", strategy);
    return false;
  }
}

// ─── Output source info (Phase 4: chainability) ────────────────────────────
/**
 * Compute outputSourceInfo — describes what this dataWrapper produces after
 * all transforms (column selection, renaming, aggregation, meta lookups, formulas).
 *
 * Used by:
 * - Phase 5: page-level data sources panel shows output schema
 * - Phase 6: downstream joins reference this to know available columns
 *            and compile asUdaConfig into WITH clauses
 */
export const computeOutputSourceInfo = ({
  columnsToFetch,
  columnsWithSettings,
  externalSource,
  options,
  attributes,
  columns,
}) => {
  const outputColumns = columnsToFetch
    .map((col) => {
      const source = col.formula
        ? "formula"
        : col.origin === "calculated-column"
          ? "calculated"
          : col.fn
            ? "aggregation"
            : col.meta_lookup
              ? "meta_lookup"
              : col.serverFn
                ? "serverFn"
                : "passthrough";

      // Aggregations always produce numbers; meta lookups produce text
      const type =
        source === "aggregation"
          ? "number"
          : source === "meta_lookup"
            ? "text"
            : col.type || "text";

      const display =
        source === "aggregation"
          ? "number"
          : source === "meta_lookup"
            ? "text"
            : col.display || "text";

      return {
        name: col.normalName || col.name,
        originalName: col.name,
        type,
        display,
        source,
        fn: col.fn || null,
        meta_lookup: col.meta_lookup || null,
      };
    });

  // Also include formula columns (client-side only, not in columnsToFetch
  // unless their variables are). Formula columns have type === 'formula'.
  const formulaColumns = (columns || [])
    .filter((c) => c.type === "formula" && c.show && c.name && c.formula)
    .map((col) => ({
      name: col.normalName || col.name,
      originalName: col.name,
      type: "number",
      display: "number",
      source: "formula",
      fn: null,
      meta_lookup: null,
    }));

  const allOutputColumns = [...outputColumns, ...formulaColumns];

  const isGrouped = (columnsWithSettings || []).some((c) => c.group);

  // Only set asUdaConfig if there are transforms beyond raw passthrough
  const hasTransforms =
    isGrouped ||
    (columnsWithSettings || []).some(
      (c) => c.fn || c.meta_lookup || c.serverFn,
    ) ||
    Object.keys(options.filter || {}).length > 0 ||
    (options.filterGroups?.groups?.length > 0);

  const asUdaConfig = hasTransforms
    ? { options, attributes, sourceInfo: externalSource }
    : null;

  return { columns: allOutputColumns, isGrouped, asUdaConfig };
};

// ─── Main builder ───────────────────────────────────────────────────────────

/**
 * buildUdaConfig — the main entry point.
 *
 * Takes the data source config and returns a complete UDA options object + attributes list.
 *
 * @param {Object} input
 * @param {Object} input.externalSource - Source identity and column metadata (isDms, view_id, source_id, columns)
 * @param {Array}  input.columns - User column config (show, group, sort, fn, meta_lookup, etc.)
 * @param {Object} input.filters - Top-level filter tree {op, groups} (promoted from dataRequest.filterGroups)
 * @param {Object} [input.join] - Optional join config (Phase 6)
 * @param {Object} [input.pageFilters] - Runtime URL search params for usePageFilters conditions
 * @param {Object} [input.comparisonSeries] - Comparison-series fan-out config (variants/seriesKey)
 * @returns {{ options: Object, attributes: string[], columnsToFetch: Array, columnsWithSettings: Array, outputSourceInfo: Object }}
 */
export const buildUdaConfig = ({
  externalSource,
  columns: rawUserColumnsInput,
  filters,
  join: rawJoin,
  pageFilters,
  comparisonSeries,
}) => {
  // Effective variants — the single list buildUdaConfig fans out over. Two binding
  // modes feed it (Piece 2 static, Piece 3 dynamic):
  //   • dynamic: a "comparison_series" subscriber resolves a page-state list into
  //     `comparisonSeries.config` (usePageFilterSync). Its *presence* (even `[]`)
  //     marks dynamic mode, so `config` wins over static `variants` and an unresolved
  //     dynamic binding (`config: []`) correctly reads as inactive instead of falling
  //     back to the static list.
  //   • static (Piece 2): no `config` → the author-authored `variants` JSON.
  const effectiveVariants = getEffectiveComparisonVariants(comparisonSeries);

  // Comparison series is "active" only when enabled AND at least one labeled
  // variant exists. Inactive → drop the synthetic discriminator column so we never
  // fetch a phantom alias the fan-out isn't producing; the config stays on state for
  // clean re-enable.
  const activeComparisonSeries =
    comparisonSeries?.enabled === true &&
    Array.isArray(effectiveVariants) &&
    effectiveVariants.some((v) => v && v.label);

  // `filter_control` columns are chrome, not data: their `name` only names the
  // source column whose options the control fetches (useColumnOptions does that
  // separately). Drop them from the WHOLE query config at intake — leaving them
  // in `columns` while excluding them from the fetch recreates the known
  // present-but-unfetched poison (length succeeds, the data request dies).
  const rawUserColumns = rawUserColumnsInput.filter(
    (c) =>
      (activeComparisonSeries || c.origin !== "comparison-series") &&
      c.type !== "filter_control",
  );

  // Guard against the "unfiltered full-table scan" trap.
  // A leaf flagged requireResolved hasn't received its page/action-param value yet —
  // firing now would scan the whole table (see hasUnresolvedRequiredLeaf).
  //
  // Same trap, comparison-series shape: a section can turn comparisonSeries.enabled
  // on and rely on it as its ONLY scoping (no base filter leaves at all — e.g. a
  // "compare selected routes" Graph whose data comes entirely from the fan-out
  // variants). Whenever activeComparisonSeries reads false — whether because a
  // dynamic subscriber's config hasn't resolved yet post-mount, or because it HAS
  // resolved and there's genuinely no variant selected right now (config: [], or a
  // stale persisted static/dynamic list that this render's live page state no longer
  // backs) — the query that would fire has no comparison-series constraint AND no
  // base filter to fall back on: a fully unscoped scan. If a base filter tree exists
  // (any real leaf), skip this guard — that's a legitimate "comparison overlay just
  // isn't active, fetch the base-filtered data" case, not a hazard.
  const hasUnscopedComparisonSeries =
    comparisonSeries?.enabled === true &&
    !activeComparisonSeries &&
    !hasAnyFilterLeaf(filters);

  const skipFetch =
    hasUnresolvedRequiredLeaf(filters) || hasUnscopedComparisonSeries;

  const join = { sources:{} };

  //filter out keys from join that are incomplete configs
  Object.keys(rawJoin?.sources || {}).forEach((alias) => {
    if(isJoinComplete(rawJoin.sources[alias])) {
      join.sources[alias] = rawJoin.sources[alias];
    }
  });

  const isJoinPresent = calculateIsJoinPresent(join);
  join.sources.ds = {};
  const isDms = externalSource?.isDms;

  const sourceIdToTableAlias = isJoinPresent ? Object.keys(join.sources).reduce((acc, alias) => {
    const curJoinSource = join.sources[alias];
    // A pgFederated source has no DAMA source_id — give it a synthetic key so
    // it can't collide with (and be silently overwritten by) the base 'ds'
    // mapping set below.
    const source_id = curJoinSource.pgFederated
      ? `pgFederated:${alias}`
      : curJoinSource.source || externalSource.source_id;
    acc[source_id] = alias;
    return acc;
  },{}) : {};
  sourceIdToTableAlias[externalSource.source_id] = 'ds';

  const joinColumns = isJoinPresent
    ? Object.values(join.sources)
        .filter((jSource) => Object.keys(jSource.sourceInfo || {}).length)
        .map((jSource) => jSource.sourceInfo.columns)
        .flat()
    : [];
  
  const allCols = [...(externalSource?.columns || []), ...joinColumns];

  /**
   * Source columns are ALL columns from ALL sources in the section
   *
   */
  const sourceColumns = allCols.map((col) => {
    const colSourceId = col.source_id || externalSource.source_id;
    const alias = sourceIdToTableAlias[colSourceId];
    const isJoin = isJoinPresent && alias && alias !== 'ds';

    //If column is part of a join, and it isn't a calc column, prefix with table alias.
    // Skip names that are ALREADY alias-qualified (contain a `.`, e.g. `rt.route_id`,
    // `ds.travel_time`) — the documented contract (live-cross-view-joined-section) is to
    // write joined columns alias-prefixed, and re-prefixing them yields `ds.rt.route_id`.
    return {
      ...col,
      name: isJoin && !isCalculatedCol(col) && !col.name.includes('.') ? `${alias}.${col.name}` : col.name,
    };
  });

  /**
   * Columns represent the user input
   * AKA the columns they want to display
   *
   * For non-calc columns: prefix the bare column name with `${alias}.` so
   * the JSON accessor builder produces `${alias}.data->>'col'`.
   *
   * For calc columns: the `name` field already carries the SQL accessor
   * (`<sql expr> as <alias>`). When a join is present we have to rewrite any
   * bare `data->>` references inside the SQL to `${alias}.data->>` —
   * otherwise PG raises "column reference 'data' is ambiguous" because both
   * the schedule and the joined DJ tables have a `data` JSONB column. The
   * negative-lookbehind keeps already-aliased `<x>.data->>` references
   * intact (and avoids matching e.g. `mydata->>` if such a thing existed).
   */
  const aliasCalcSql = (sql, alias) =>
    typeof sql === "string" && sql.includes("data->>")
      ? sql.replace(/(?<![\w.])data->>/g, `${alias}.data->>`)
      : sql;

  const columns = rawUserColumns.map((col) => {
    const colSourceId = col.source_id || externalSource.source_id;
    const alias = sourceIdToTableAlias[colSourceId];
    const isJoin = isJoinPresent && alias;

    if (isCalculatedCol(col)) {
      return isJoin
        ? { ...col, name: aliasCalcSql(col.name, alias) }
        : col;
    }
    return {
      ...col,
      // The comparison-series `__series` discriminator is a literal SELECT alias,
      // not a real base-table column — never table-prefix it. Prefixing `__series`
      // → `ds.__series` would make it both a phantom GROUP BY column AND break the
      // server fan-out's `g !== seriesKey` drop (seriesKey is the bare name),
      // yielding "Identifier 'ds.__series' cannot be resolved".
      // Skip already alias-qualified names (contain a `.`) — see sourceColumns note above;
      // re-prefixing `rt.route_id` → `ds.rt.route_id` (the pivot rowColumn/valueColumn case).
      name:
        isJoin && col.origin !== 'comparison-series' && !col.name.includes('.')
          ? `${alias}.${col.name}`
          : col.name,
    };
  });

  // 1. Build enriched columns with server-side names
  const columnsWithSettings = buildColumnsWithSettings(
    columns,
    sourceColumns,
    isDms,
  );
  const columnsWithSettingsByName = new Map(
    columnsWithSettings.map((col) => [col.name, col]),
  );
  // For calc columns whose `name` is `<sql> as <alias>`, also index by the
  // bare alias so callers (notably the time-filter compareEnd resolver) can
  // look them up by the alias the user picked in the UI.
  const aliasOf = (name) => {
    if (!name) return "";
    const parts = name.split(columnRenameRegex);
    return (parts[1] || parts[0] || "").trim();
  };
  const columnsByAlias = new Map(
    columnsWithSettings
      .map((col) => [aliasOf(col.name), col])
      .filter(([alias]) => alias),
  );
  const getColumn = (name) =>
    columnsWithSettingsByName.get(name) || columnsByAlias.get(name);

  // 2. Determine columns to fetch
  const columnsToFetch = getColumnsToFetch(columnsWithSettings, columns);

  // 3. Derive groupBy, orderBy, fn, serverFn, meta from columns
  const groupBy = columns
    .filter((column) => column.group)
    .map((column) => column.name);

  const orderBy = columns
    .filter((column) => column.sort)
    .reduce((acc, column) => ({ ...acc, [column.name]: column.sort }), {});

  const fn = columns
    .filter((column) => column.show && column.fn)
    .reduce((acc, column) => ({ ...acc, [column.name]: column.fn }), {});

  // Whether this query has no real groupBy dimension (besides the comparison-series
  // discriminator, which is a constant per arm, not a real column) AND every shown
  // column is a real SQL aggregate (fn: avg/sum/count/max/list, or "exempt" — a
  // calculated column whose expression is already self-aggregating server-side,
  // e.g. `sum(...)/count(...)`; it collapses to one row exactly like the wrapped
  // fns do). Threaded to the server so simpleFilterLength's arm/row count matches
  // simpleFilter's actual output: an ungrouped aggregate query always yields
  // exactly one row — even over zero matching source rows — never a raw per-row
  // count. Without "exempt" here, an exempt-only column set (e.g. the Bar Graph
  // Summary template: one exempt yAxis, groupBy __series only) falls back to the
  // raw count(*) length, and the resulting dataByIndex over-fetch can blow
  // falcor-router's MAX_PATHS cap — same failure shape as the round-33
  // unfiltered-scan crash.
  const AGGREGATE_FNS = new Set(["sum", "avg", "count", "max", "list", "exempt"]);
  const seriesKeyName = comparisonSeries?.seriesKey || "__series";
  const ungroupedAggregate =
    groupBy.filter((name) => name !== seriesKeyName).length === 0 &&
    Object.values(fn).some((f) => AGGREGATE_FNS.has(f));

  const serverFn = columns
    .filter((column) => column.show && column.serverFn)
    .reduce(
      (acc, { keepOriginal, name, joinKey, valueKey, joinWithChar, serverFn: sfn }) => ({
        ...acc,
        [name]: { keepOriginal, joinKey, valueKey, joinWithChar, serverFn: sfn },
      }),
      {},
    );

  // Send a column's meta_lookup unless it's explicitly a data column. The
  // metadata editor's behaviour types are data | meta | calculated, and a
  // calculated column can carry a lookup too (its display stays "calculated").
  // Legacy external sources still store data-variable / meta-variable / geoid-variable.
  const meta = columns
    .filter(
      (column) =>
        column.show &&
        column.meta_lookup &&
        !["data", "data-variable"].includes(column.display),
    )
    .reduce(
      (acc, column) => ({
        ...acc,
        // The server applies a lookup to the row key matching the trailing alias of
        // the meta key. list/max rename that alias (`x as x_list`), so key those by
        // the actual SELECT expression or the lookup silently misses. sum/avg/count
        // produce numbers, not codes, so they stay unmapped.
        [["list", "max"].includes(column.fn)
          ? reqName({ ...(getColumn(column.name) || {}), ...column }, isDms)
          : column.name]: column.meta_lookup,
      }),
      {},
    );

  // 4. Extract legacy column-based filters (deprecated path)
  const legacyFilters = extractLegacyColumnFilters(columns);
  const legacyNormalFilter = legacyFilters.normalFilter || [];
  delete legacyFilters.normalFilter;

  // 5. Process top-level filter tree
  let filterTree = filters || {};
  
  // If join is present, append table alias to filter columns
  if (isJoinPresent) {    
    filterTree = applyTableAliasToJoin(filterTree, sourceIdToTableAlias, externalSource.source_id);
  }
  if (pageFilters && Object.keys(pageFilters).length) {
    filterTree = applyPageFilters(filterTree, pageFilters);
  }
  // Expand `includePriorPeriod` leaves on the resolved tree — runs whether the
  // value arrived via a page filter or sits on the saved leaf (e.g. year_record
  // → IN(Y, Y-1)). No-op for leaves without the flag.
  filterTree = applyPriorPeriodExpansion(filterTree);

  filterTree = flattenFilterValues(filterTree);
  // Extract normal filters before mapping (they need raw column names)
  const { cleaned: nonNormalFilterGroups, normalFilters: filterGroupNormalFilters } =
    extractNormalFiltersFromGroups(filterTree);
  // Map column names to server refs (synchronous — no multiselect resolution)
  // Use columnsWithSettingsByName first (has merged user+source info including type: 'multiselect'),
  // then fall back to sourceColumnsByName (covers columns not in user config)
  const sourceColumnsByName = new Map([
    ...(columns || [])
      .filter((c) => c.systemCol)
      .map((col) => [col.name, col]),
    ...sourceColumns.map((col) => [col.name, col]),
  ]);
  // Resolve a filter leaf's column name to its source ref. Calc columns: their
  // `name` field is `<sql> as <alias>`, but filter leaves reference them by alias
  // (the user-visible name). Fall through to the alias index so getColumn finds
  // them. Without this, time-filter compareEnd resolution silently no-ops for calc
  // columns. Reused by the comparison-series arm resolution below.
  const getFilterColumn = (name) =>
    columnsWithSettingsByName.get(name) ||
    sourceColumnsByName.get(name) ||
    columnsByAlias.get(name);
  const mappedFilterGroups = mapFilterGroupCols(
    nonNormalFilterGroups,
    getFilterColumn,
    isDms,
  );

  // Extract HAVING conditions from mapped tree
  const { filterGroups: finalFilterGroups, having: filterGroupHaving } =
    extractHavingFromFilterGroups(mappedFilterGroups);

  // Combine normal filters from both legacy columns and filterGroups
  const allNormalFilters = [...legacyNormalFilter, ...filterGroupNormalFilters];

  // 6. Build normal filter columns (CASE WHEN expressions)
  if (allNormalFilters.length) {
    const normalColumns = buildNormalFilterColumns(
      allNormalFilters,
      columns,
      columnsWithSettingsByName,
      isDms,
    );
    if (normalColumns.length) columnsToFetch.push(...normalColumns);
  }

  // 7. Build the options object — maps column names to server refs
  //
  // Comparison-series fan-out wraps each arm as `SELECT * FROM (<arm>) AS
  // fanout` and applies GROUP BY on that OUTER query — only the arm's
  // SELECT-level alias is addressable there, not any table alias (ds/table1/
  // ...) a calculated column's expression references internally. Using
  // `refName` (the raw pre-AS expression, e.g. "intDiv(ds.epoch, 3)") fails
  // with "Unknown expression or function identifier 'ds.epoch'" outside the
  // arm subquery — the exact same hazard `mappedOrderBy` below already
  // special-cases for ORDER BY; GROUP BY needs the identical fix, using the
  // bare alias (afterAS) instead of the raw expression.
  // ...and `groupByAliasExprs` carries the OTHER form for the consumers that need it.
  // The alias above is right for the data query (addressable on the fanout
  // wrapper) but wrong for the LENGTH query, which is a bare count over the
  // base table with nothing projected — there the alias is undefined and
  // ClickHouse/Postgres raise "Unknown expression identifier 'quarter_hour'".
  // So send an alias → expression map alongside `groupBy`; `simpleFilterLength`
  // substitutes it, `simpleFilter` ignores it. Absent/empty (older client, or
  // no calculated group-by) → servers behave exactly as before.
  // Both forms are derived in ONE pass so a key can never drift from the alias
  // actually sent. See src/dms/planning/tasks/current/length-query-calculated-groupby-alias.md
  const groupByAliasExprs = {};
  const mappedGroupBy = groupBy.map((columnName) => {
    const col = getColumn(columnName);
    if (activeComparisonSeries && isCalculatedCol(col)) {
      const [beforeAS, afterAS] = splitColNameOnAS(col?.reqName || columnName);
      const alias = (afterAS || beforeAS).trim();
      // refName is the raw pre-AS expression, table-alias-prefixed exactly when
      // a join is present — which matches the length query's own FROM (it
      // aliases the base table `ds` only when joining), so it resolves there.
      const expr = String(col?.refName || beforeAS || '').trim();
      if (alias && expr && alias !== expr) groupByAliasExprs[alias] = expr;
      return alias;
    }
    return col?.refName;
  });

  const mappedOrderBy = Object.keys(orderBy)
    .filter((columnName) =>
      columnsToFetch.find((ctf) => ctf.name === columnName),
    )
    .reduce((acc, columnName) => {
      const col = getColumn(columnName);
      const [beforeAS, afterAS] = splitColNameOnAS(col?.reqName || columnName);
      let reqNameWithoutAS = beforeAS;

      if (activeComparisonSeries) {
        if (isCalculatedCol(col)) {
          // The fan-out wraps each arm as `SELECT * FROM (<arm>) AS fanout`
          // and applies ORDER BY on that outer query — only the arm's
          // SELECT-level alias is addressable there, not any table alias
          // (ds/table1/...) the calculated expression references internally.
          // Using the raw expression (e.g. "toDayOfWeek(ds.date, 1)") fails
          // with "Unknown expression or function identifier 'ds.date'" since
          // `ds` is out of scope outside the arm subquery.
          reqNameWithoutAS = (afterAS || beforeAS).trim();
        } else if (reqNameWithoutAS.includes('.')) {
          // Strip a bare column's table-alias prefix (e.g. "ds.tmc" -> "tmc")
          // — its arm SELECT has no explicit "AS", so the bare name already
          // equals the arm's natural output column name.
          reqNameWithoutAS = reqNameWithoutAS.split('.').slice(1).join('.');
        }
      }

      acc[reqNameWithoutAS] = orderBy[columnName];
      return acc;
    }, {});

  // Map legacy flat filters to server refs. A MULTISELECT column's values can be JSON arrays
  // (e.g. a calculated `to_jsonb(array[…])::text as category` column, or a DMS multiselect
  // field), where the flat `col = ANY(values)` never matches a single picked value — so, like
  // mapFilterGroupCols does for filterGroups leaves, its filter/exclude values go out as
  // array_contains / array_not_contains leaves instead (server: JSON-array membership, and a
  // non-array value is treated as a one-element array, so scalar columns match as before).
  // Null sentinels keep the flat path for IS NULL handling.
  // See src/dms/planning/tasks/current/uda-filter-expr-alias-where.md
  const legacyArrayLeaves = [];
  const mapLegacyFlat = (legacyOp, arrayOp) =>
    Object.keys(legacyFilters[legacyOp] || {}).reduce((acc, columnName) => {
      const col = getColumn(columnName);
      if (!col) return acc;
      const values = legacyFilters[legacyOp][columnName];
      const realValues = (Array.isArray(values) ? values : [values])
        .map((v) => v?.value ?? v)
        .filter((v) => v != null && v !== "");
      const hasNullSentinel = realValues.includes("null") || realValues.includes("not null");
      if (col.type === "multiselect" && realValues.length && !hasNullSentinel) {
        legacyArrayLeaves.push({ op: arrayOp, col: col.refName, value: realValues });
      } else {
        acc[col.refName] = values;
      }
      return acc;
    }, {});
  const mappedFilter = mapLegacyFlat("filter", "array_contains");
  const mappedExclude = mapLegacyFlat("exclude", "array_not_contains");

  // Map legacy comparison filters (gt, gte, lt, lte, like) to server refs
  const comparisonFilters = {};
  const comparisonHaving = [];
  for (const filterOp of ["gt", "gte", "lt", "lte", "like"]) {
    const opValues = legacyFilters[filterOp];
    if (!opValues || !Object.keys(opValues).length) continue;

    for (const columnName of Object.keys(opValues)) {
      const col = getColumn(columnName);
      if (!col) continue;

      const { refName: colRef, reqName: colReq, fn: colFn, filters: colFilters } = col;
      const reqNameWithoutAS = splitColNameOnAS(colReq)[0];
      const currValue =
        filterOp === "like"
          ? `%${opValues[columnName]}%`
          : opValues[columnName];
      const valueToFilterBy = Array.isArray(currValue) ? currValue[0] : currValue;

      if (valueToFilterBy == null) continue;

      const fullFilter = colFilters?.[0];
      const filterFn = fullFilter?.fn;
      const isAggregated = !!filterFn;

      if (isAggregated) {
        const filterExpr = splitColNameOnAS(
          colFn
            ? reqNameWithoutAS
            : applyFn({ ...col, fn: filterFn }, isDms),
        )[0];
        comparisonHaving.push(
          `${filterExpr} ${operationToExpressionMap[filterOp]} ${valueToFilterBy}`,
        );
      } else {
        if (!comparisonFilters[filterOp]) comparisonFilters[filterOp] = {};
        comparisonFilters[filterOp][colRef] = valueToFilterBy;
      }
    }
  }

  const allHaving = [...comparisonHaving, ...filterGroupHaving];
  // 8. Assemble final options
  const options = {
    join: isJoinPresent ? buildJoin({join, externalSource, pageFilters}) : null,
    filterGroups: legacyArrayLeaves.length
      ? {
          op: "AND",
          groups: [
            ...(finalFilterGroups?.groups?.length ? [finalFilterGroups] : []),
            ...legacyArrayLeaves,
          ],
        }
      : finalFilterGroups,
    groupBy: mappedGroupBy,
    ...(Object.keys(groupByAliasExprs).length > 0 && { groupByAliasExprs }),
    orderBy: mappedOrderBy,
    filter: mappedFilter,
    exclude: mappedExclude,
    normalFilter: allNormalFilters,
    meta,
    serverFn,
    ...(Object.keys(comparisonFilters).length > 0 && comparisonFilters),
    ...(allHaving.length > 0 && { having: allHaving }),
    ...(ungroupedAggregate && { ungroupedAggregate: true }),
  };

  // 8b. Comparison series — fan out the base query into one arm per variant.
  // Each arm's filterGroups = the base filter tree patched with the variant's delta
  // (mergeVariantFilters: replace-on-column, else append), then run through the same
  // resolution the base tree gets (join alias → page filters → prior-period expand →
  // flatten → col-ref mapping → strip HAVING). The server unions the arms and stamps
  // `'<label>' as <seriesKey>`. The synthetic discriminator column (origin
  // 'comparison-series', kept in rawUserColumns above) lands in `attributes` so the
  // route projects it. Variant normal-filters/having are not extracted (v1: variants
  // are simple value/range/time leaves).
  if (activeComparisonSeries) {
    const resolveArmTree = (rawTree) => {
      let tree = rawTree || {};
      if (isJoinPresent) {
        tree = applyTableAliasToJoin(tree, sourceIdToTableAlias, externalSource.source_id);
      }
      if (pageFilters && Object.keys(pageFilters).length) {
        tree = applyPageFilters(tree, pageFilters);
      }
      tree = applyPriorPeriodExpansion(tree);
      tree = flattenFilterValues(tree);
      const mapped = mapFilterGroupCols(tree, getFilterColumn, isDms);
      return extractHavingFromFilterGroups(mapped).filterGroups;
    };

    // Each arm's WHERE is built solely from that arm's own filterGroups; the server
    // fan-out ignores the single-arm `options.filterGroups`. So each variant patches
    // over the section's base filter tree, and resolveArmTree maps/aliases the result
    // exactly as the single-arm path does.
    const baseForArms = filters || {};

    options.seriesKey = comparisonSeries.seriesKey || "__series";
    const activeVariants = effectiveVariants.filter((v) => v && v.label);
    options.seriesVariants = activeVariants.map((v) => {
        const armTree = resolveArmTree(mergeVariantFilters(baseForArms, v.filters || {}));
        // Legacy multiselect column filters became filterGroups leaves above; the fan-out only
        // reads each arm's own filterGroups, so every arm carries them too (the flat legacy
        // filter/exclude objects already apply to all arms server-side).
        return {
            label: v.label,
            filterGroups: legacyArrayLeaves.length
                ? { op: "AND", groups: [...(armTree?.groups?.length ? [armTree] : []), ...legacyArrayLeaves] }
                : armTree,
        };
    });
    // Combine mode — { mode: 'difference', invert?: true } asks the server to
    // join each non-anchor arm to the first (anchor/"Main") arm on the group-by
    // columns and return `anchor - variant` value columns instead of the
    // side-by-side UNION ALL. ClickHouse-backed sources only for now (the PG
    // fan-out refuses loudly). Forwarded verbatim; the server validates mode.
    if (comparisonSeries.combine && typeof comparisonSeries.combine === "object") {
      options.seriesCombine = comparisonSeries.combine;
    }
  }

  // No ORDER BY across the union in v1 — see "No ORDER BY across the union (v1)" in
  // comparison-series-query-fanout.md and the matching comment in
  // query_sets/postgres.js. An earlier attempt at deterministic per-series ordering
  // here (a client-built `CASE seriesKey WHEN '<label>' THEN <n> …` in `options.orderBy`)
  // was removed: the label wasn't single-quote-escaped (breaks on labels like
  // `O'Brien`) and the alias-less CASE expression got mangled by the server's
  // `handleOrderBy` → `getResponseColumnName` column-name extraction for any label
  // containing a `.` (route/TMC names, decimals — the feature's own motivating case).
  // Deterministic series ordering is deferred to v1.1 — see
  // comparison-series-query-fanout.md's "Deferred phases" for what a real
  // implementation needs (escaped label, parenthesized+aliased expression that
  // survives `handleOrderBy`, and a server round-trip test).

  // 9. Build attributes list
  const attributes = columnsToFetch.map((a) => a.reqName).filter((a) => a);

  // 10. Compute output source info (Phase 4: chainability)
  //When a join is present, the output columns come from multiple sources. The outputSourceInfo.columns should indicate which source table each column came from.
  const outputSourceInfo = computeOutputSourceInfo({
    columnsToFetch,
    columnsWithSettings,
    externalSource,
    options,
    attributes,
    columns,
  });

  return {
    options,
    attributes,
    columnsToFetch,
    columnsWithSettings,
    outputSourceInfo,
    skipFetch,
  };
};

// ─── Legacy adapter ─────────────────────────────────────────────────────────

/**
 * Bridge old state shape → buildUdaConfig input.
 * Temporary adapter used during the transition period.
 *
 * Maps:
 * - state.sourceInfo → externalSource
 * - state.columns → columns
 * - state.dataRequest.filterGroups → filters (promoted)
 * - state.display.filterRelation → filters.op (if no existing filterGroups op)
 *
 * @param {Object} state - The current dataWrapper state (old shape)
 * @param {Object} [pageFilters] - Runtime page filter values from PageContext
 * @returns {Object} Input for buildUdaConfig()
 */
export const legacyStateToBuildInput = (state, pageFilters) => {
  const filterGroups = state.dataRequest?.filterGroups;
  const filterRelation = state.display?.filterRelation;

  // If filterGroups exists, use it as the top-level filters.
  // If it has no op but we have a filterRelation, inject it.
  let filters = filterGroups || {};
  if (
    filters.groups &&
    !filters.op &&
    filterRelation
  ) {
    filters = { ...filters, op: filterRelation };
  }

  return {
    externalSource: state.sourceInfo,
    columns: state.columns || [],
    filters,
    join: null,
    pageFilters: pageFilters || {},
  };
};

export default buildUdaConfig;
