/**
 * getData — fetches data for a dataWrapper component.
 *
 * Builds a UDA config via buildUdaConfig, fetches length + rows via apiLoad,
 * post-processes the response (column name mapping, formula evaluation, total row).
 *
 * This is the main data-fetching function used by useDataLoader, useColumnOptions,
 * triggerDownload, preloadSectionData, and the refresh mechanism.
 */

import {
    buildUdaConfig,
    isCalculatedCol,
    legacyStateToBuildInput,
    attributeAccessorStr,
    isJoinComplete,
    getEffectiveComparisonVariants,
    mergeTableFilters,
} from "./buildUdaConfig";
import { calculateIsJoinPresent } from "./utils/joinUtils";
import { getPivotValues, isMultiValue, pivotColName } from "./pivotUtils";

// ─── Private helpers ────────────────────────────────────────────────────────

// slugForPivot / colKey / pivotColName / getPivotValues live in ./pivotUtils
// (shared with usePivotDistinctValues so column naming matches exactly).

// conditions: [{ ref, value }, ...] — ANDed together (one per pivot column)
const buildPivotCaseExpr = ({ conditions, valueRef, fn, alias, isDms }) => {
    const conditionStr = conditions
        .map(({ ref, value }) => `${ref} = '${String(value).replace(/'/g, "''")}'`)
        .join(' AND ');
    const numericValueRef = isDms ? `(${valueRef})::numeric` : valueRef;
    switch (fn) {
        case 'sum':   return `SUM(CASE WHEN ${conditionStr} THEN ${numericValueRef} ELSE 0 END) AS ${alias}`;
        case 'avg':   return `AVG(CASE WHEN ${conditionStr} THEN ${numericValueRef} ELSE NULL END) AS ${alias}`;
        case 'max':   return `MAX(CASE WHEN ${conditionStr} THEN ${numericValueRef} ELSE NULL END) AS ${alias}`;
        case 'min':   return `MIN(CASE WHEN ${conditionStr} THEN ${numericValueRef} ELSE NULL END) AS ${alias}`;
        default:      return `COUNT(CASE WHEN ${conditionStr} THEN 1 ELSE NULL END) AS ${alias}`;
    }
};

const cartesian = (arrays) =>
    arrays.reduce((acc, arr) => acc.flatMap(combo => arr.map(val => [...combo, val])), [[]]);

const parseIfJson = (value) => {
    try { return JSON.parse(value); } catch { return value; }
};

const cleanValue = (value) => {
    let valueType = typeof value;

    if (valueType === "boolean") return JSON.stringify(value);
    if (Array.isArray(value)) return value;

    if (valueType === "object" && value !== null) {
        if (value?.value && value?.originalValue) return value;
        if (value?.value) return cleanValue(value.value);
        return undefined;
    }

    return parseIfJson(value);
};

const evaluateAST = (node, values) => {
    if (!node) return 0;
    if (node.type === "variable") return values[node.key] ?? 0;
    if (node.type === "constant") return node.value;

    if (node.type === "function") {
        const args = (node.args || []).map(a => evaluateAST(a, values));
        switch (node.fn) {
            case "round": {
                if (args.length > 1) {
                    const factor = 10 ** args[1];
                    return Math.round(args[0] * factor) / factor;
                }
                return Math.round(args[0]);
            }
            case "abs":     return Math.abs(args[0]);
            case "ceil":    return Math.ceil(args[0]);
            case "floor":   return Math.floor(args[0]);
            case "sqrt":    return Math.sqrt(args[0]);
            case "log":     return Math.log(args[0]);
            case "pow":     return Math.pow(args[0], args[1] ?? 2);
            case "clamp":   return Math.min(Math.max(args[0], args[1] ?? -Infinity), args[2] ?? Infinity);
            case "percent": return args[1] !== 0 ? (args[0] / args[1]) * 100 : NaN;
            default: return args[0] ?? 0;
        }
    }

    const left = evaluateAST(node.left, values);
    const right = evaluateAST(node.right, values);

    switch (node.operation) {
        case "+": return left + right;
        case "-": return left - right;
        case "*": return left * right;
        case "/": return right !== 0 ? left / right : NaN;
        default: return undefined;
    }
};

// ─── Create-time column defaults (addItem — both wrappers) ──────────────────
// BC: only engaged when a column sets the attr, and only for fields the author
// left blank. `defaultValue` is a static fill (a new ticket's status "Triage");
// `defaultFn` is a DYNAMIC fill — 'today' (YYYY-MM-DD, the control-room date
// format), 'now' (full ISO timestamp), 'user' (the logged-in user's email, from
// CMSContext — skipped when anonymous so a later heal can still fill it);
// `autoNumber` assigns the next sequential number for the column across the
// WHOLE source (max+1, floored by autoNumberStart-1) — queried through the same
// uda path the section reads, deliberately WITHOUT the section's filters (an
// add-new form Card often carries a never-match filter so only the form
// renders). Non-numeric stored values are ignored by the max rather than fatal.
// On fetch failure the create proceeds without the number — sync-side healing
// (e.g. cr_sync ticket hygiene) remains the backstop. It must never GUESS one:
// see the coalesce()/null handling in applyCreateDefaults for why.
const CREATE_DEFAULT_FNS = {
    today: () => new Date().toISOString().slice(0, 10),
    // "YYYY-MM-DD HH:MM:SS" (UTC) — not raw ISO: cells display the value verbatim, and the
    // space format string-sorts correctly alongside date-only values in the same column.
    now: () => new Date().toISOString().slice(0, 19).replace("T", " "),
    user: ({ user }) => user?.email || undefined,
};

// The values a new record starts from: the add form's (`newItem`), then a patch handed to addItem (a lookup's pick,
// which adds before the form state could update), then, for a Card that reorders by a rank column
// (`display.reorderBy`), the next rank after the records loaded (so it lands at the bottom of this list; the
// rank is per list, which a source-wide autoNumber is not).
export const newItemSeed = ({ newItem, patch, reorderBy, rows }) => {
    const extra = patch && typeof patch === 'object' && !Array.isArray(patch) && !('nativeEvent' in patch) && !('target' in patch)
        ? patch : null;
    const seed = { ...(newItem || {}), ...(extra || {}) };
    if (reorderBy && (seed[reorderBy] == null || seed[reorderBy] === '')) {
        const ranks = (rows || []).map(r => {
            const v = r?.[reorderBy];
            return Number(v && typeof v === 'object' ? (v.originalValue ?? v.value) : v);
        }).filter(Number.isFinite);
        seed[reorderBy] = (ranks.length ? Math.max(...ranks) : 0) + 1;
    }
    return seed;
};

export const applyCreateDefaults = async ({ columns, newItem, apiLoad, externalSource, user }) => {
    const data = { ...newItem };
    // For DMS sources the uda env is `${app}+${instance}` and externalSource.type IS the
    // instance slug. Do NOT trust externalSource.env here: the runtime source-list reconcile
    // (useDataSource getSources) re-derives env from the DISPLAY name's slug, which drifts
    // from the instance whenever they differ ("Site Management — Tickets" →
    // site_management__tickets vs instance sitemgmt_tickets) and the route then resolves no
    // source → aggregate comes back null.
    const src = externalSource || {};
    const format = src.app && src.type ? { ...src, env: `${src.app}+${src.type}` } : src;
    for (const c of (columns || [])) {
        if (data[c.name] != null && data[c.name] !== "") continue;
        if (c.defaultValue != null) { data[c.name] = c.defaultValue; continue; }
        // defaultFrom — derive from another field of the new row (already populated by
        // form fields / usePageParams before defaults run). Optional split+index picks a
        // segment; prefix prepends a literal. Empty source → leave empty (sync backfills).
        if (c.defaultFrom?.column) {
            const srcVal = data[c.defaultFrom.column];
            if (srcVal != null && srcVal !== "") {
                let v = String(srcVal);
                if (c.defaultFrom.split != null) v = v.split(c.defaultFrom.split)[+c.defaultFrom.index || 0];
                if (v != null && v !== "") data[c.name] = (c.defaultFrom.prefix || "") + v;
            }
            continue;
        }
        if (c.defaultFn && CREATE_DEFAULT_FNS[c.defaultFn]) {
            const v = CREATE_DEFAULT_FNS[c.defaultFn]({ user });
            if (v !== undefined) data[c.name] = v;
            continue;
        }
        if (!c.autoNumber) continue;
        // A DMS-internal source keeps its columns inside a `data` JSONB blob; an external
        // (DAMA) source is a real table with real columns, where `data->>'col'` is invalid
        // SQL ("column \"data\" does not exist"). That error arrives INSIDE a 200 response
        // and dmsDataLoader swallows it, so until 2026-09-21 every autoNumber on an external
        // source silently resolved to 1 — which on a PK column means the INSERT dies on a
        // duplicate key (wcdb /admin/administrators "Add a role", source admin_id 1..25).
        const isDmsSource = src.isDms ?? !!(src.app && src.type);
        const colExpr = isDmsSource ? `(data->>'${c.name}')` : `("${c.name}")::text`;
        // coalesce(..., 0) is what separates "the source is empty" (→ 0, start numbering)
        // from "the lookup never landed" (→ nothing at this path). Without it the two are
        // the same absent value, and the absent one is the dangerous one.
        const attr = `coalesce(max(nullif(regexp_replace(${colExpr}, '[^0-9]', '', 'g'), '')::bigint), 0) as _autonum`;
        try {
            const rows = await apiLoad({
                format,
                children: [{
                    type: () => {},
                    action: "uda",
                    path: "/",
                    filter: { fromIndex: 0, toIndex: 0, options: JSON.stringify({}), attributes: [attr], stopFullDataLoad: true },
                }],
            }, "/");
            const raw = rows?.[0]?.[attr];
            const val = raw?.value ?? raw;
            const mx = val === null || val === undefined || val === "" ? NaN : Number(val);
            // No usable max => the query errored or never resolved. Leave the column unset
            // (the documented backstop) rather than inventing a number: a fabricated id
            // collides on a PK column, and a collision reads as a data problem, not as the
            // broken lookup it actually is.
            if (Number.isNaN(mx)) {
                console.error(`autoNumber: no max returned for "${c.name}" — leaving it unset`, { attr, raw });
                continue;
            }
            data[c.name] = String(Math.max(mx, (+c.autoNumberStart || 1) - 1) + 1);
        } catch (e) {
            console.error(`autoNumber fetch failed for "${c.name}" — leaving it unset`, e);
        }
    }
    return data;
};

// ─── getLength ──────────────────────────────────────────────────────────────

export const getLength = async ({ options, state, apiLoad }) => {
    const { orderBy, meta, ...optionsForLen } = options;
    const children = [
        {
            type: () => {},
            action: "udaLength",
            path: "/",
            filter: { options: JSON.stringify(optionsForLen) },
        },
    ];

    const length = await apiLoad({
        format: state.externalSource || state.sourceInfo,
        children,
    });
    return length;
};

// ─── getData ────────────────────────────────────────────────────────────────

export const getData = async ({
    state,
    apiLoad,
    fullDataLoad,
    keepOriginalValues,
    currentPage = 0,
    debugCall,
    debugTime,
    optionsOnly = false,
    refreshToken,
    // Cache-key discriminator only, folded into `options` below — prevents sibling
    // sections with matching filter/groupBy/join from colliding on the same Falcor
    // path. Never read server-side (see falcor-sibling-query-cache-collision.md).
    sectionId,
    // The row count a caller already has for this same query (a later page of it): the count query is a
    // second full run of the query, and it can't differ between pages.
    knownLength,
}) => {
    debugTime && console.time('getData fn')
    const debug = debugCall || false;
    debug && console.log("=======getData called===========");

    const { join = {} } = state;
    const isJoinPresent = calculateIsJoinPresent(join);

    // Resolve source info — v2 uses externalSource, v1 legacy uses sourceInfo
    const sourceInfo = state.externalSource || state.sourceInfo;

    // ─── Build UDA config via the pure builder ────────────────────────────────
    debugTime && console.time('buildUdaConfig')
    let builderInput = state.externalSource ? state : legacyStateToBuildInput(state);
    // Inject ephemeral table-header filters (state.tableFilters) without touching state.filters.
    // See mergeTableFilters in buildUdaConfig.js: wrapped as its own AND group, ANDed with the
    // persisted filter tree as a whole unit — not spliced into the tree's root group — so a
    // section whose root is "Match Any" (OR) still gets narrowed by header filters instead of
    // having them become OR-alternatives.
    if (state.tableFilters?.length) {
        builderInput = {
            ...builderInput,
            filters: mergeTableFilters(builderInput.filters, state.tableFilters),
        };
    }
    const isDms = sourceInfo.isDms;

    // Normalize to array format; support legacy single-column saved configs.
    const pivotColumns = state.pivot?.pivotColumns?.length
        ? state.pivot.pivotColumns
        : state.pivot?.pivotColumn ? [state.pivot.pivotColumn] : [];

    const distinctValuesByColumn = state.pivot?.distinctValuesByColumn
        || (state.pivot?.pivotColumn && state.pivot?.distinctValues?.length
            ? { [state.pivot.pivotColumn]: state.pivot.distinctValues }
            : {});

    const isPivotMode = Boolean(
        state.pivot?.enabled &&
        pivotColumns.length &&
        pivotColumns.every(col => distinctValuesByColumn[col]?.length)
    );

    let options, columnsToFetch, columnsWithSettings, outputSourceInfo, skipFetch;

    if (isPivotMode) {
        const { rowColumn } = state.pivot;
        // One or more value columns to spread. Legacy single `valueColumn` +
        // `aggregateFn` still works via getPivotValues; `valueColumns[]` (each with
        // its own aggregateFn) produces one column per (combo × value).
        const values = getPivotValues(state.pivot);
        const multiValue = isMultiValue(state.pivot);

        // Call buildUdaConfig with the row column (group: true) when set so filters are
        // resolved correctly. Without a row column, pass an empty columns array —
        // the result will be a single aggregate row with no GROUP BY.
        const pivotBuilderColumns = rowColumn
            ? [{ name: rowColumn, group: true, show: true }]
            : [];
        const pivotBuilderInput = { ...builderInput, columns: pivotBuilderColumns };
        ({ options, columnsToFetch, columnsWithSettings, outputSourceInfo, skipFetch } = buildUdaConfig(pivotBuilderInput));

        // Build CASE columns for every (combo × value column). Combos are the outer
        // loop so a period's metrics stay adjacent (period1_speed, period1_tt, …),
        // matching the header grouping in usePivotDistinctValues.
        const combinations = cartesian(pivotColumns.map(col => distinctValuesByColumn[col] || []));
        const caseColumns = combinations.flatMap(combo => values.map(vc => {
            const alias = pivotColName(combo, pivotColumns, vc, multiValue);
            const conditions = combo.map((v, i) => ({
                ref: attributeAccessorStr(pivotColumns[i], isDms, isCalculatedCol({ name: pivotColumns[i] }), false),
                value: v,
            }));
            const valueRef = vc.column ? attributeAccessorStr(vc.column, isDms, false, false) : null;
            const expr = buildPivotCaseExpr({ conditions, valueRef, fn: vc.aggregateFn, alias, isDms });
            return { name: alias, reqName: expr, normalName: alias, isPivotCol: true };
        }));

        if (rowColumn) {
            const rowRef = attributeAccessorStr(rowColumn, isDms, false, false);
            columnsToFetch = [...columnsToFetch, ...caseColumns];
            options.groupBy = [rowRef];
            if (!Object.keys(options.orderBy || {}).length) {
                options.orderBy = { [rowRef]: 'asc' };
            }
        } else {
            columnsToFetch = caseColumns;
            options.groupBy = [];
        }
    } else {
        ({ options, columnsToFetch, columnsWithSettings, outputSourceInfo, skipFetch } = buildUdaConfig(builderInput));
    }

    if (keepOriginalValues) options.keepOriginalValues = keepOriginalValues;
    // data_refresh subscriber token (useDataLoader): a no-op options key that makes the uda
    // paths (length + rows) DISTINCT per published value, because the falcor cache serves
    // repeat paths without a network trip — same-path "refetches" would return the stale
    // pre-write rows. The server destructures known options keys and ignores `_r`.
    if (refreshToken !== undefined) options._r = refreshToken;
    // Cache-key discriminator (see the sectionId param note above) — set here so
    // getLength's `optionsForLen` spread picks it up too.
    if (sectionId) options.sectionId = sectionId;

    debugTime && console.timeEnd('buildUdaConfig')

    debug && console.log("debug getdata: options", options, state);

    // Custom buckets with a dynamic page-filter binding haven't resolved their
    // values yet — firing now would scan the entire unfiltered table (see the
    // skipFetch derivation in buildUdaConfig). Bail with an empty result; the
    // section refetches automatically once usePageFilterSync resolves the config.
    if (skipFetch) {
        debugTime && console.timeEnd('getData fn')
        return { length: 0, data: [], outputSourceInfo };
    }

    // ─── Check indices ────────────────────────────────────────────────────────
    debugTime && console.time('check indices')
    const isRequestingSingleRow =
        !options.groupBy.length &&
        columnsToFetch.filter((col) => col.fn).length === columnsToFetch.length;

    // Option-list loads (Filter controls) only enumerate a column's distinct
    // values — no pagination, nothing displays a total — so the length
    // round-trip (a grouped count over the whole table) is pure waste. Skip it:
    // fetch up to a ceiling and recover the real length from data.length below.
    // Hard-guard on !usePagination so a paginated grouped section never loses
    // its real count even if it opts in.
    const isOptionsLoad =
        optionsOnly && options.groupBy.length > 0 && !state.display?.usePagination;
    const OPTIONS_LIMIT = state.display?.optionsLimit ?? 1000;

    // A pivot cross-tab returns one row per row-group (bounded by `length`) and has no
    // pagination UI — always fetch the full set.
    const loadAllRows = isPivotMode || fullDataLoad;
    const hasKnownLength = Number.isFinite(knownLength) && knownLength >= 0;
    // The count and the rows are two full runs of the same query, and a page of rows doesn't need the count to
    // be asked for: its window comes from the pager. So the two go out together and the rows are cut to the
    // count when both are back. On a table with no index for the section's filters that halves the wait (0.6 s
    // + 0.6 s one after the other on MitigateNY's actions table). Only a load of ALL rows waits for the count,
    // which is its window. `length` is Infinity until `lengthLater` settles.
    const countWithRows = !isRequestingSingleRow && !isOptionsLoad && !hasKnownLength && !loadAllRows;
    let length;
    let lengthLater = null;
    if (countWithRows) {
        lengthLater = getLength({ options, state, apiLoad });
        lengthLater.catch(() => {});      // awaited below; never an unhandled rejection on an early return
        length = Infinity;
    } else {
        try {
            debugTime && console.time('length')
            length = isRequestingSingleRow
                ? 1
                : isOptionsLoad
                    ? OPTIONS_LIMIT
                    : hasKnownLength
                        ? knownLength
                        : await getLength({ options, state, apiLoad });
            debugTime && console.timeEnd('length')
        } catch (e) {
            console.error("Error:", e);
            return { length: 0, data: [], invalidState: "An Error occurred while fetching data." };
        }
    }
    // the count, for a return that comes before the rows are asked for
    const lengthNow = async () => {
        if (!lengthLater) return length;
        try { return await lengthLater; } catch (e) { console.error("Error:", e); return 0; }
    };
    const actionType = "uda";
    // Coerce pageSize to a safe number:
    // a `usePagination:false` section can omit pageSize, and `currentPage * undefined`
    // is NaN, which serializes to a null `dataByIndex` range → the server returns 0 rows
    // and the section hangs on "loading..." (route-comparison pivot page bug).
    const safePageSize = Number(state.display?.pageSize) > 0 ? Number(state.display.pageSize) : 25;
    // `display.rowOffset` — skip the first N rows of the section's OWN result.
    //
    // The window was derived from the pager alone, and `currentPage` is component
    // state (useDataLoader), so an author had no way to start a result at row 1.
    // That blocks the "rank 1 out front, ranks 2-n beside it" composition: a
    // grouped+ordered leader in a focus panel and the remainder in a list scaled
    // to THEIR own top. Filtering the leader out by value isn't a substitute — on
    // a template serving 62 counties the leader differs per county.
    //
    // BC: unset ⇒ 0 ⇒ byte-identical requests. Options loads and full loads that
    // deliberately fetch everything (pivot cross-tabs) ignore it.
    const rowOffset = Math.max(0, Math.floor(Number(state.display?.rowOffset) || 0));
    const offset = isOptionsLoad || loadAllRows ? 0 : rowOffset;
    const fromIndex = isOptionsLoad || loadAllRows ? 0 : offset + currentPage * safePageSize;
    // dataByIndex `to` is INCLUSIVE (a length-N result spans indices 0..N-1), so the
    // full-load end index is length-1. Requesting `length` fetches one extra out-of-range
    // slot that comes back as an empty Falcor atom and renders as a phantom "loading" row.
    const toIndex = isOptionsLoad
        ? OPTIONS_LIMIT - 1
        : loadAllRows
            ? length - 1
            : Math.min(length, offset + currentPage * safePageSize + safePageSize) - 1;
    // What a window that starts at or past the end of the result returns.
    const pastTheEnd = () => {
        // Empty-result fallback. Opt-in via `display.useBlankRowFallback`.
        // When the real query returned 0 rows AND the section has opted in,
        // synthesize a single placeholder row keyed by the same
        // `column.normalName || column.name` shape getData uses for real
        // rows (so Card.jsx's `source[attr.normalName] || source[attr.name]`
        // lookup finds the values without renderer changes). Each cell is
        // populated from `column.blankDefault`, an arbitrary scalar matching
        // the column type's value shape (string for text/calc-text, hue for
        // portrait_banner, URL for image, etc.). Calc columns store their
        // literal final value here — no SQL re-evaluation in fallback mode.
        //
        // Tagged with `_isBlankFallback: true` (underscore-prefixed so it
        // can't collide with a column whose `name` is `isBlankFallback`) so
        // renderers can opt into differentiated styling. Default renderers
        // ignore it and render exactly as they do for a real row with
        // possibly-empty cells. `length` becomes 1 — every consumer of
        // dataWrapper already handles "render N rows," nothing else changes
        // shape.
        //
        // This branch sits in the `fromIndex >= length` guard rather than
        // at the function tail because when `length === 0` we exit here
        // (fromIndex 0 >= length 0 is true) — a tail-positioned synthesis
        // would never run for the case it exists to handle.
        //
        // BC: gated on `display.useBlankRowFallback`; sections that haven't
        // opted in fall through to `{ length: 0, data: [] }` exactly as
        // before.
        if (length === 0 && state.display?.useBlankRowFallback) {
            const blankRow = { _isBlankFallback: true };
            for (const column of state.columns || []) {
                if (column.show === false) continue;
                const key = column.normalName || column.name;
                blankRow[key] = column.blankDefault ?? null;
            }
            return { length: 1, data: [blankRow], outputSourceInfo };
        }
        return { length, data: [] };
    };
    if (fromIndex >= length) return pastTheEnd();
    debugTime && console.timeEnd('check indices')

    // ─── Check columns to fetch ───────────────────────────────────────────────
    debugTime && console.time('check columns')
    const fnColumnsExists = columnsToFetch.some((column) => column.fn);

    if (!columnsToFetch.length) {
        const hasVisibleStaticColumns = (state.columns || []).some(c => c.show && c.origin === 'static');
        if (!hasVisibleStaticColumns) {
            return { length: await lengthNow(), data: [] };
        }
        // Only static columns visible — fall through so the id column gets added below
    }
    // When a join is present, every base-table column reference must be
    // alias-qualified to avoid Postgres "column ambiguous" errors. Use ds.id.
    // isJoinComplete expects a single join-source object (source/view/mergeStrategy/
    // joinColumns), not the {sources:{...}} container — check each alias individually,
    // mirroring the per-alias filtering buildUdaConfig does before it builds the query.
    const joinPresent = isJoinPresent && Object.values(join.sources || {}).some(isJoinComplete);
    // DMS split tables always have a real `id` column. External sources can have a
    // primary key on any column (see set_primary_col_from_meta.md) — for an editable
    // one, request a literal "id" attribute anyway (mirroring the isDms convention
    // below) and let the SERVER resolve it to the real PK column, aliased AS id
    // (uda.controller.js's resolveIdAttribute, the single live-authoritative place
    // this is already resolved for the write path too). This deliberately does NOT
    // have the client track the PK column name itself — an earlier version of this
    // fix did, and broke silently: the persisted metadata.columns[].isPrimaryKey flag
    // is only set when a PK is set *through the metadata UI*, so an auto-detected
    // pre-existing PK (e.g. a GIS source's ogc_fid) never gets it, leaving the
    // client's cached column name null forever even on a genuinely editable source
    // (see external-source-editable-crud.md). Join support for editable-external
    // sources is a follow-on — not handled here, falls through to "no id requested"
    // exactly like the pre-feature external behavior.
    const isEditableExternal = !isDms && Boolean(sourceInfo?.isEditable) && !joinPresent;
    const idRefCol = joinPresent ? "ds.id" : "id";
    const idReq = joinPresent ? "ds.id as id" : "id";
    // A source's own metadata can legitimately contain a column literally named "id"
    // (e.g. carried over from a CSV import) — "All Columns" downloads (dataWrapper's
    // triggerDownload) pull every metadata column in, including that one. Pushing a
    // second synthetic PK attribute on top of it would put two output columns aliased
    // "id" in the same SELECT, making the ORDER BY id below ambiguous — Postgres would
    // throw, and since apiLoad's error is swallowed into an empty result, the whole
    // download would come back as a blank sheet. So instead of adding a second column,
    // repoint the existing one at the real PK: buildUdaConfig already resolved its
    // reqName by the time we get here (to the JSONB accessor data->>'id', since the
    // metadata column carries no systemCol flag), so setting systemCol alone would be a
    // no-op — overwrite reqName directly.
    const alreadyRequestingId = columnsToFetch.some((column) => column.name === "id");
    if ((isDms || isEditableExternal) && !isPivotMode && !options.groupBy.length && !fnColumnsExists) {
        if (!alreadyRequestingId) {
            columnsToFetch.push({ name: "id", reqName: idReq, systemCol: true });
        } else {
            const existingIdCol = columnsToFetch.find((column) => column.name === "id");
            existingIdCol.reqName = idReq;
            existingIdCol.systemCol = true;
        }
        options.orderBy[idRefCol] = Object.values(options.orderBy || {})?.[0] || "asc";
    } else {
        const idx = columnsToFetch.findIndex((column) => column.name === "id");
        if (idx !== -1) columnsToFetch.splice(idx, 1);
        delete options.orderBy[idRefCol];
        delete options.orderBy.id;
    }
    debugTime && console.timeEnd('check columns')

    // ─── Check for invalid state ──────────────────────────────────────────────
    if (!isPivotMode) {
        debugTime && console.time('check invalid')
        let visibleColumnsLength = 0;
        let groupedColumnsLength = 0;
        let fnColumnsLength = 0;
        let nonGroupedColumnsLength = 0;

        for (const col of columnsWithSettings) {
            if (col.show && col.origin !== 'static') visibleColumnsLength++;
            if (col.group) groupedColumnsLength++;
            if (col.fn) fnColumnsLength++;
            if (col.show && !col.group && col.origin !== 'static') nonGroupedColumnsLength++;
        }

        const noGroupSomeFnCondition =
            visibleColumnsLength > 1 &&
            !groupedColumnsLength &&
            fnColumnsLength > 0 &&
            fnColumnsLength !== visibleColumnsLength;

        const groupNoFnCondition =
            groupedColumnsLength && fnColumnsLength !== nonGroupedColumnsLength;
        const isInvalidState = noGroupSomeFnCondition || groupNoFnCondition;

        if (isInvalidState) {
            const invalidStateText = noGroupSomeFnCondition
                ? `All visible columns don't have a function. # Visible columns: ${visibleColumnsLength}, # Function applied: ${fnColumnsLength}`
                : groupNoFnCondition
                    ? `All Non grouped columns must have a function applied. # Non grouped columns: ${nonGroupedColumnsLength}, # Function applied: ${fnColumnsLength}.`
                    : "";
            return { length: await lengthNow(), data: [], invalidState: invalidStateText };
        }
        debugTime && console.timeEnd('check invalid')
    }

    // ─── Fetch data ───────────────────────────────────────────────────────────
    const children = [
        {
            type: () => {},
            action: actionType,
            path: "/",
            filter: {
                fromIndex,
                toIndex,
                options: JSON.stringify(options),
                attributes: columnsToFetch.map((a) => a.reqName).filter((a) => a),
                stopFullDataLoad: true,
            },
        },
    ];
    let data;

    try {
        debugTime && console.time('apiLoad');
        [data, length] = await Promise.all([apiLoad({ format: sourceInfo, children }, "/"), lengthLater ?? length]);
        debugTime && console.timeEnd('apiLoad')
    } catch (e) {
        if (process.env.NODE_ENV === "development") console.error(e);
        return { length: Number.isFinite(length) ? length : 0, data: [], invalidState: "An Error occurred while fetching data." };
    }
    if (lengthLater) {
        // the window was asked for without the count: cut it to the result's end
        if (fromIndex >= length) return pastTheEnd();
        data = data.slice(0, length - fromIndex);
    }

    // Option lists carry no length query, so the true count is whatever came
    // back. Filling the ceiling means the column has more distinct values than a
    // multiselect should enumerate (it wants a search box) — flag it, don't fail.
    if (isOptionsLoad) {
        if (data.length >= OPTIONS_LIMIT && process.env.NODE_ENV === "development") {
            console.warn(
                `getData: option list hit the ${OPTIONS_LIMIT}-row ceiling for groupBy ` +
                `${JSON.stringify(options.groupBy)} — values may be truncated; consider a search filter.`
            );
        }
        length = data.length;
    }

    // ─── Fetch total row ──────────────────────────────────────────────────────
    if (!isPivotMode && (state.display.showTotal || columnsToFetch.some((c) => c.showTotal))) {
        const totalRowChildren = [
            {
                type: () => {},
                action: actionType,
                path: "/",
                filter: {
                    fromIndex: 0,
                    toIndex: 1,
                    options: JSON.stringify({
                        filter: options.filter,
                        exclude: options.exclude,
                        filterGroups: options.filterGroups,
                        normalFilter: options.normalFilter,
                        sectionId: options.sectionId,
                    }),
                    attributes: columnsToFetch
                        .filter((c) => c.showTotal || state.display.showTotal)
                        .map((a) => a.totalName)
                        .filter((a) => a),
                    stopFullDataLoad: true,
                },
            },
        ];

        let totalRowData;
        try {
            totalRowData = await apiLoad({ format: sourceInfo, children: totalRowChildren });
        } catch (e) {
            if (process.env.NODE_ENV === "development") console.error(e);
            return { length, data: [], invalidState: "An Error occurred while fetching data." };
        }

        data.push({ ...totalRowData[0], totalRow: true });
    }

    // ─── Post-process ─────────────────────────────────────────────────────────
    debugTime && console.time('post-processing')
    const formulaColumns = state.columns.filter(({ type }) => type === "formula");
    const dataToReturn = data.map((row) => {
        const isTotalRow = row.totalRow;
        const rowWithData = { totalRow: isTotalRow };

        for (const column of columnsToFetch) {
            const key = isTotalRow ? column.totalName : column.reqName;
            rowWithData[column.normalName || column.name] = cleanValue(row[key]);
        }

        if (formulaColumns.length) {
            for (const { name, formula } of formulaColumns) {
                rowWithData[name] = evaluateAST(formula, rowWithData);
            }
        }

        return rowWithData;
    });

    debugTime && console.timeEnd('post-processing')
    debugTime && console.timeEnd('getData fn')

    //If we have a join, we need to remove the prefixed table alias from the response.
    // Skip the strip for calculated columns: their `name` is a SQL expression that
    // typically contains '.' (e.g. `ds.data->>'col'`), so naively splitting on '.'
    // mangles the key. Use isCalculatedCol so calc columns of any return type
    // (text, timestamp, numeric, …) are recognised — checking only `type === 'calculated'`
    // misses calc columns that declare their return type via `type` and use
    // `display: 'calculated'` to mark origin.
    const formattedData = isJoinPresent ? dataToReturn.map(d => {
        const newD = {};

        Object.keys(d).forEach(dKey => {
            const curCol = state.columns.find(c => c.name === dKey);
            const isQualified = dKey.split(".").length > 1 && !isCalculatedCol(curCol || {});
            if (isQualified) {
                // Strip the join alias so an unqualified display column (rt.route_id → route_id)
                // resolves — the long-standing behavior. ALSO keep the original alias-qualified
                // key so a display column that references the column by its EXACT qualified name
                // resolves too. A pivot row column keeps its qualified `name` (e.g. `rt.route_id`)
                // as its display key and would otherwise render blank (the metric CASE aliases
                // have no dot, so they were never affected). Additive/BC: the stripped key is
                // unchanged; the xlsx download iterates column names, not raw data keys, so the
                // extra qualified key is ignored there.
                newD[dKey.split(".")[1]] = d[dKey];
                newD[dKey] = d[dKey];
            } else {
                newD[dKey] = d[dKey];
            }
        })

        return newD;
    }) : dataToReturn;

    // The `__ANCHOR__(<expr>)` SQL mechanism (query_sets) already treats
    // "whichever comparison-series variant is FIRST" (getEffectiveComparisonVariants[0])
    // as the anchor/base when it builds the query — but the server's cross-arm fan-out
    // union has no ORDER BY (deliberately deferred, see
    // comparison-series-query-fanout.md's "Piece 6"), so the ROWS come back in whatever
    // order the union's sub-queries happen to resolve, not necessarily anchor-first. Any
    // comparisonSeries-driven table/list that assumes "the anchor row renders first"
    // (e.g. Route Compare Component) was silently at the mercy of that resolution order
    // — reported live 2026-08-04 ("the anchor route is not sorted to the top ... has
    // come up a bunch of times"). Stable-partition the anchor's row(s) to the front here,
    // once, using the SAME effective-variant resolution the SQL itself already used, so
    // no second "what counts as anchor" definition can drift from it. No-op for every
    // non-comparison-series section (anchorLabel undefined) or one whose data has no
    // seriesKey column at all.
    const seriesKeyName = state.comparisonSeries?.seriesKey || "__series";
    const anchorLabel = state.comparisonSeries?.enabled
        ? getEffectiveComparisonVariants(state.comparisonSeries)?.[0]?.label
        : undefined;
    const orderedData = anchorLabel != null
        ? [
            ...formattedData.filter((r) => r[seriesKeyName] === anchorLabel),
            ...formattedData.filter((r) => r[seriesKeyName] !== anchorLabel),
        ]
        : formattedData;

    return { length, data: orderedData, outputSourceInfo };
};

export default getData;
