/**
 * Dataset commands.
 *
 * Sources are owned by a dmsEnv (the pattern's `data.dmsEnvId`
 * references a dmsEnv row whose `data.sources` list is authoritative).
 * Source rows are typed `{dmsEnvInstance}|{slug}:source`. Views are
 * `{sourceInstance}|{slug}:view`. Data rows live in split tables under
 * `{sourceInstance}|{viewId}:data` — the `:data` suffix is what
 * triggers split-table routing on the server.
 */

import {
  makeClient, fetchAll, fetchById, fetchByIds, resolvePattern, findPatternByKind,
  parseData, readFileOrJson, parseSetPairs,
} from '../utils/data.js';
import { sourceInstance, viewDataTypeFor } from '../utils/types.js';
import { output, outputError } from '../utils/output.js';

/**
 * Resolve the datasets pattern (defaults to the first one if no flag).
 */
async function resolveDatasetPattern(falcor, config, patternFlag) {
  if (patternFlag) {
    return await resolvePattern(falcor, config, patternFlag);
  }
  return await findPatternByKind(falcor, config, ['datasets']);
}

/**
 * Read the dmsEnv referenced by the pattern's `dmsEnvId` and return
 * its source rows.
 */
async function loadSourcesViaDmsEnv(falcor, config, pattern) {
  const d = parseData(pattern.data);
  const dmsEnvId = d.dmsEnvId;
  if (!dmsEnvId) {
    throw new Error(
      `Pattern '${d.name || pattern.id}' has no dmsEnvId — sources cannot be resolved.`
    );
  }

  const [envRow] = await fetchByIds(falcor, config.app, [dmsEnvId], [
    'id', 'app', 'type', 'data',
  ]);
  if (!envRow) throw new Error(`dmsEnv row ${dmsEnvId} not found`);

  const envData = parseData(envRow.data);
  const sourceIds = (envData.sources || [])
    .map((s) => (typeof s === 'object' ? s.id : s))
    .filter(Boolean);

  if (sourceIds.length === 0) {
    return { dmsEnv: envRow, sources: [] };
  }

  const sources = await fetchByIds(falcor, config.app, sourceIds, [
    'id', 'app', 'type', 'data',
  ]);
  return { dmsEnv: envRow, sources };
}

/**
 * Resolve a source by id or by data.name within the configured dmsEnv.
 */
async function resolveSource(falcor, config, sources, idOrName) {
  if (/^\d+$/.test(String(idOrName))) {
    const numId = parseInt(idOrName, 10);
    const match = sources.find((s) => parseInt(s.id, 10) === numId);
    if (!match) {
      // Fall back to a direct fetch in case the source isn't registered
      // on the dmsEnv we picked but the user knows the id.
      const fetched = await fetchById(falcor, config.app, numId, [
        'id', 'app', 'type', 'data',
      ]);
      if (!fetched) throw new Error(`Source not found: ${idOrName}`);
      return fetched;
    }
    return match;
  }

  const name = String(idOrName);
  const match = sources.find((s) => parseData(s.data).name === name);
  if (!match) throw new Error(`No dataset source found with name: ${name}`);
  return match;
}

/**
 * List dataset sources.
 */
export async function list(config, options = {}) {
  try {
    const falcor = makeClient(config);
    const pattern = await resolveDatasetPattern(falcor, config, options.pattern);
    const { dmsEnv, sources } = await loadSourcesViaDmsEnv(falcor, config, pattern);

    const result = sources.map((s) => {
      const d = parseData(s.data);
      return {
        id: s.id,
        type: s.type,
        data: {
          name: d.name || sourceInstance(s) || '(unnamed)',
          instance: sourceInstance(s),
          categories: d.categories || [],
          views_count: (d.views || []).length,
        },
      };
    });

    if (options.format === 'summary') {
      output(result, { ...options, mode: 'list' });
    } else {
      output({
        items: result,
        total: result.length,
        dmsEnv: { id: dmsEnv.id, type: dmsEnv.type },
      }, options);
    }
  } catch (error) {
    outputError(error);
  }
}

/**
 * Show source details.
 */
export async function show(idOrName, config, options = {}) {
  try {
    const falcor = makeClient(config);
    const pattern = await resolveDatasetPattern(falcor, config, options.pattern);
    const { sources } = await loadSourcesViaDmsEnv(falcor, config, pattern);
    const source = await resolveSource(falcor, config, sources, idOrName);

    const d = parseData(source.data);

    output({
      id: source.id,
      name: d.name || sourceInstance(source) || '(unnamed)',
      type: source.type,
      instance: sourceInstance(source),
      categories: d.categories || [],
      views: (d.views || []).length,
      metadata: d.metadata || {},
      created_at: source.created_at,
      updated_at: source.updated_at,
    }, options);
  } catch (error) {
    outputError(error);
  }
}

/**
 * List views for a dataset source.
 */
export async function views(idOrName, config, options = {}) {
  try {
    const falcor = makeClient(config);
    const pattern = await resolveDatasetPattern(falcor, config, options.pattern);
    const { sources } = await loadSourcesViaDmsEnv(falcor, config, pattern);
    const source = await resolveSource(falcor, config, sources, idOrName);

    const d = parseData(source.data);
    const viewRefs = d.views || [];

    if (viewRefs.length === 0) {
      output([], { ...options, mode: 'list' });
      return;
    }

    const viewIds = viewRefs
      .map((v) => (typeof v === 'object' ? v.id : v))
      .filter(Boolean);

    const viewItems = await fetchByIds(falcor, config.app, viewIds, [
      'id', 'app', 'type', 'data',
    ]);

    const result = viewItems.map((v) => {
      const vd = parseData(v.data);
      return {
        id: v.id,
        type: v.type,
        data: {
          name: vd.name || '(unnamed)',
          view_type: vd.view_type || vd.type || '?',
        },
      };
    });

    if (options.format === 'summary') {
      output(result, { ...options, mode: 'list' });
    } else {
      output(result, options);
    }
  } catch (error) {
    outputError(error);
  }
}

/**
 * Pick the view ID to dump/query.
 *
 * Precedence: --view <id> > latest in source.data.views > first.
 * Returns null if the source has no views.
 */
function pickViewId(sourceRow, viewFlag) {
  if (viewFlag) return parseInt(viewFlag, 10);
  const sd = parseData(sourceRow.data);
  const refs = (sd.views || []).map((v) => (typeof v === 'object' ? v.id : v)).filter(Boolean);
  if (refs.length === 0) return null;
  // Most recent first — refs are usually appended in chronological order.
  return parseInt(refs[refs.length - 1], 10);
}

// `data_items` physical columns. Everything else is a key inside the `data`
// JSONB blob and needs the `data->>` accessor.
//
// `id` in particular is a top-level column, NOT a key in `data` — `data->>'id'`
// is NULL on every row, so a predicate built on it silently matches nothing and
// `--filter id=<n>` could never return a result. Same footgun already fixed
// twice server-side (see the `uda-sql-building-landmines` notes: the
// custom-buckets `aliasGroups` path and the `id as id` calc-name case).
const PHYSICAL_COLUMNS = new Set(['id', 'app', 'type', 'created_at', 'updated_at']);
const columnAccessor = (col) => (PHYSICAL_COLUMNS.has(col) ? col : `data->>'${col}'`);

/**
 * Read dataset rows through the **UDA** routes.
 *
 * Dataset rows are split-table (`:data`) rows living in per-type tables
 * (`data_items__{sanitized_type}`). The `dms.data.*` route family cannot read
 * them: its `byIndex` returns a `$ref` into `dms.data.{app}.byId.{id}`, which is
 * app-namespaced and therefore has no way to know which split table the row is
 * in — `byId` on a `:data` row returns `{id: null, data: null}` (verified
 * against a non-split row, which returns real values). That is the same root
 * cause as `dms raw get <split-row-id>` returning all nulls.
 *
 * UDA is the route family that actually owns view rows — it carries the env +
 * view_id, pushes filter/order/limit down to the view, and returns values
 * INLINE (no refs to follow). This is also the path the browser uses for
 * dataset sections (`api/createRequest.js`'s `case 'uda'`), so the CLI now reads
 * the same way the app does.
 */
async function fetchRowsViaUda(falcor, env, viewId, optionsObj, opts) {
  const limit = opts.limit ?? 100;
  const offset = opts.offset ?? 0;
  const attrs = opts.attrs || ['id', 'data'];
  const optionsKey = JSON.stringify(optionsObj);
  const base = ['uda', env, 'viewsById', viewId, 'options', [optionsKey]];
  const nodeAt = () => falcor.getCache()?.uda?.[env]?.viewsById?.[viewId]?.options?.[optionsKey];

  await falcor.get([...base, 'length']);
  const lengthVal = nodeAt()?.length;
  const total = (lengthVal && lengthVal.$type === 'atom') ? lengthVal.value : (lengthVal || 0);
  if (!total) return { items: [], total, optionsObj };

  const from = offset;
  const to = Math.min(offset + limit - 1, total - 1);
  if (from > to) return { items: [], total, optionsObj };

  await falcor.get([...base, 'dataByIndex', { from, to }, attrs]);
  const byIndex = nodeAt()?.dataByIndex || {};

  const items = [];
  for (let i = from; i <= to; i++) {
    const entry = byIndex[i];
    if (!entry) continue;
    const row = {};
    let anyValue = false;
    for (const attr of attrs) {
      const val = entry[attr];
      const unwrapped = (val && val.$type === 'atom') ? val.value : val;
      row[attr] = unwrapped;
      if (unwrapped !== undefined && unwrapped !== null) anyValue = true;
    }
    // UDA pads empty index slots with bare `{$type:'atom'}` objects (no
    // `value`), which unwrap to `undefined` — those are placeholders, not rows.
    // Skipping on "no attr had a value" rather than on `entry != null`, since
    // the placeholder object is itself truthy.
    if (!anyValue) continue;
    if ('data' in row) row.data = parseData(row.data);
    items.push(row);
  }

  return { items, total, optionsObj };
}

/**
 * Dump data rows for a source view.
 */
export async function dump(sourceIdOrName, config, options = {}) {
  try {
    const falcor = makeClient(config);
    const pattern = await resolveDatasetPattern(falcor, config, options.pattern);
    const { sources } = await loadSourcesViaDmsEnv(falcor, config, pattern);
    const source = await resolveSource(falcor, config, sources, sourceIdOrName);

    const viewId = pickViewId(source, options.view);
    if (!viewId) {
      outputError(`Source ${source.id} has no views — nothing to dump.`);
      return;
    }

    const dataType = viewDataTypeFor(source, viewId);
    const dataAppType = `${config.app}+${dataType}`;
    // UDA env for a DMS-internal source: `<app>+<sourceInstance>`, where the
    // instance is the parent segment of the data type
    // (`routes_data|2107427:data` -> `routes_data`). Matches the `env` value
    // real sections carry in their `externalSource`.
    const udaEnv = `${config.app}+${String(dataType).split('|')[0]}`;

    const limit = parseInt(options.limit, 10) || 100;
    const offset = parseInt(options.offset, 10) || 0;

    const { items, total } = await fetchRowsViaUda(
      falcor, udaEnv, viewId, {}, { limit, offset, attrs: ['id', 'data'] }
    );

    output({
      items,
      total,
      source_id: source.id,
      view_id: viewId,
      type: dataType,
    }, options);
  } catch (error) {
    outputError(error);
  }
}

/**
 * Query data rows with filters and ordering.
 */
export async function query(sourceIdOrName, config, options = {}) {
  try {
    const falcor = makeClient(config);
    const pattern = await resolveDatasetPattern(falcor, config, options.pattern);
    const { sources } = await loadSourcesViaDmsEnv(falcor, config, pattern);
    const source = await resolveSource(falcor, config, sources, sourceIdOrName);

    const viewId = pickViewId(source, options.view);
    if (!viewId) {
      outputError(`Source ${source.id} has no views — nothing to query.`);
      return;
    }

    const dataType = viewDataTypeFor(source, viewId);
    const dataAppType = `${config.app}+${dataType}`;
    // UDA env for a DMS-internal source: `<app>+<sourceInstance>`, where the
    // instance is the parent segment of the data type
    // (`routes_data|2107427:data` -> `routes_data`). Matches the `env` value
    // real sections carry in their `externalSource`.
    const udaEnv = `${config.app}+${String(dataType).split('|')[0]}`;

    const limit = parseInt(options.limit, 10) || 100;
    const offset = parseInt(options.offset, 10) || 0;

    const filterObj = {};
    if (options.filter) {
      const filters = Array.isArray(options.filter) ? options.filter : [options.filter];
      for (const f of filters) {
        const eqIndex = f.indexOf('=');
        if (eqIndex === -1) {
          outputError(`Invalid --filter format: ${f}. Use col=val`);
          return;
        }
        const col = f.slice(0, eqIndex);
        const val = f.slice(eqIndex + 1);
        const key = columnAccessor(col);
        if (!filterObj[key]) filterObj[key] = [];
        filterObj[key].push(val);
      }
    }

    const orderBy = {};
    if (options.order) {
      const parts = options.order.split(':');
      const col = parts[0];
      const dir = (parts[1] || 'asc').toLowerCase();
      orderBy[columnAccessor(col)] = dir;
    }

    const optionsObj = {};
    if (Object.keys(filterObj).length > 0) optionsObj.filter = filterObj;
    if (Object.keys(orderBy).length > 0) optionsObj.orderBy = orderBy;

    const { items, total } = await fetchRowsViaUda(
      falcor, udaEnv, viewId, optionsObj, { limit, offset, attrs: ['id', 'data'] }
    );

    output({
      items,
      total,
      source_id: source.id,
      view_id: viewId,
      filter: optionsObj,
    }, options);
  } catch (error) {
    outputError(error);
  }
}

/**
 * Update a single data row in a source's view (split-table write).
 *
 * Writes go through the DMS `edit` call, which routes to the split table only
 * when it receives the data-row type as its 4th argument (`[app, id, data, type]`).
 * `raw update` omits that type and silently no-ops against split-table dataset
 * rows, so this is the write path for internal datasets. `data`/`set` are
 * shallow-merged into the row's `data` JSONB server-side — pass only the columns
 * you want to change and the rest are preserved. Pass `--data` as a file path for
 * large values (lexical columns blow the shell arg-length limit inline).
 */
export async function update(sourceIdOrName, rowId, config, options = {}) {
  try {
    if (!config.app) {
      outputError('dataset update requires --app (or DMS_APP / .dmsrc)');
      return;
    }
    const falcor = makeClient(config);
    const pattern = await resolveDatasetPattern(falcor, config, options.pattern);
    const { sources } = await loadSourcesViaDmsEnv(falcor, config, pattern);
    const source = await resolveSource(falcor, config, sources, sourceIdOrName);

    const viewId = pickViewId(source, options.view);
    if (!viewId) {
      outputError(`Source ${source.id} has no views — nothing to update.`);
      return;
    }
    const dataType = viewDataTypeFor(source, viewId);
    const numId = parseInt(rowId, 10);

    let data = {};
    if (options.data) {
      try {
        data = await readFileOrJson(options.data);
      } catch (e) {
        outputError(`Invalid JSON data: ${e.message}`);
        return;
      }
    }
    if (options.set) {
      data = { ...data, ...parseSetPairs(options.set) };
    }
    if (Object.keys(data).length === 0) {
      outputError('No data to update. Use --data or --set');
      return;
    }

    // 4th arg (dataType) triggers split-table routing on the server.
    const res = await falcor.call(['dms', 'data', 'edit'], [config.app, numId, data, dataType]);
    const row = res?.json?.dms?.data?.[config.app]?.byId?.[String(numId)];
    output({
      id: numId,
      type: dataType,
      view_id: viewId,
      columns: Object.keys(data),
      ok: !!row,
      message: 'Dataset row updated',
    }, options);
  } catch (error) {
    outputError(error);
  }
}

/**
 * A source's grants: one group's or user's permissions on it, read-modify-write of `auth_permissions` through
 * the `uda.sources.update` call (what the datasets Access page writes). A pgEnv source names its pgEnv
 * (`--pg-env`) and is addressed by its id there; an internal source resolves like the other commands. The
 * server asks `edit-source-permissions` of the caller. `--perms` is the grantee's whole list afterwards;
 * `--remove` drops the grantee.
 */
export async function grant(sourceIdOrName, config, options = {}) {
  try {
    if (!config.app) {
      outputError('dataset grant requires --app (or DMS_APP / .dmsrc)');
      return;
    }
    const who = options.group != null ? ['groups', String(options.group)]
      : options.user != null ? ['users', String(options.user)] : null;
    if (!who || (options.group != null && options.user != null)) {
      outputError('Name one grantee: --group <name> or --user <id>');
      return;
    }
    if (!options.remove && options.perms == null) {
      outputError('Give --perms <a,b> (the grantee\'s list afterwards) or --remove');
      return;
    }
    const falcor = makeClient(config);
    let env, sourceId;
    if (options.pgEnv) {
      if (!/^\d+$/.test(String(sourceIdOrName))) {
        outputError('A pgEnv source is named by its id');
        return;
      }
      env = options.pgEnv;
      sourceId = parseInt(sourceIdOrName, 10);
    } else {
      const pattern = await resolveDatasetPattern(falcor, config, options.pattern);
      const { sources } = await loadSourcesViaDmsEnv(falcor, config, pattern);
      const source = await resolveSource(falcor, config, sources, sourceIdOrName);
      env = `${config.app}+${source.type}`;
      sourceId = parseInt(source.id, 10);
    }

    const path = ['uda', env, 'sources', 'byId', sourceId, 'auth_permissions'];
    const read = async () => {
      falcor.invalidate();
      await falcor.get(path);
      const raw = falcor.getCache()?.uda?.[env]?.sources?.byId?.[sourceId]?.auth_permissions;
      const v = parseData(raw?.$type === 'atom' ? raw.value : raw);
      return v && typeof v === 'object' ? v : {};
    };
    const stored = await read();
    // A reader without the editor verbs gets a trimmed list (sourceRedaction.js): writing it back would drop
    // everyone else's grants.
    if (stored.groups && Object.prototype.hasOwnProperty.call(stored.groups, '(hidden)')) {
      outputError(`You can't see every grant on source ${sourceId} (it needs edit-source-permissions), so the CLI won't rewrite them.`);
      return;
    }
    const before = { groups: { ...(stored.groups || {}) }, users: { ...(stored.users || {}) } };
    const next = { ...stored, groups: { ...before.groups }, users: { ...before.users } };
    const [kind, name] = who;
    if (options.remove) delete next[kind][name];
    else next[kind][name] = String(options.perms).split(',').map((p) => p.trim()).filter(Boolean);

    await falcor.call(['uda', 'sources', 'update'], [env, sourceId, { auth_permissions: JSON.stringify(next) }]);
    const now = await read();   // what the server holds now, not what was sent
    output({
      env,
      source_id: sourceId,
      [kind === 'groups' ? 'group' : 'user']: name,
      before: before[kind][name] || null,
      after: options.remove ? null : next[kind][name],
      auth_permissions: now,
      message: 'Source grants updated',
    }, options);
  } catch (error) {
    outputError(error);
  }
}

export default { list, show, views, dump, query, update, grant };
