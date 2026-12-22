// import { falcor } from '~/index'
//import getActiveConfig  from '../dms-manager/getActiveConfig.js'
import { get } from "lodash-es"
import {createRequest, getIdPath} from './createRequest.js'
import { udaRowsFromCache } from './udaRows.js'
import processNewData from "./proecessNewData.js";
import updateDMSAttrs from "./updateDMSAttrs.js";
import { isSplitType } from "../utils/type-utils.js";
import { authedFetch } from "../utils/authedFetch.js";
import { getServerCapabilities, setServerCapabilities } from "../utils/serverCapabilities.js";
// import * as DmsManagerUtils from '../dms-manager/_utils.js'
// const { getActiveConfig } = DmsManagerUtils
//console.log('hola')

// const {createRequest, getIdPath} = cr

// --- Sync API (lazy reference, set by dmsSiteFactory after initSync) ---
// Use globalThis to avoid Vite module instance duplication issues —
// dynamic imports and barrel re-exports can resolve to separate module
// instances in dev mode, each with their own module-level `let` variables.
const _DEV = false && typeof import.meta !== 'undefined' && import.meta.env?.DEV;
export function _setSyncAPI(api) {
  if (!api) return; // Guard: React Strict Mode double-invokes effects
  globalThis.__dmsSyncAPI = api;
  if (_DEV) console.log('[dms:api] sync API wired in');
}
function _getSyncAPI() { return globalThis.__dmsSyncAPI || null; }

/**
 * Load items from local SQLite for synced types.
 * Mirrors the output shape of processNewData: flattened data + metadata fields.
 * Also resolves dms-format child items from local SQLite.
 */
async function loadFromLocalDB(sync, app, type, format, dmsAttrsConfigs, activeConfigs, path) {
  const t0 = _DEV ? performance.now() : 0;
  const rows = await sync.getItemsByAppType(app, type);

  if (rows.length === 0) {
    if (_DEV) console.log(`[sync:load] ${app}+${type} — no local data, falling through to Falcor`);
    return null;
  }

  const items = rows.map(row => {
    const parsed = typeof row.data === 'string' ? JSON.parse(row.data) : (row.data || {});
    // the server's stand-in for a row this user can't see, in the shape the Falcor path gives it: every
    // attribute reads 'no-access' (the pages key on `id`)
    if (parsed.id === 'no-access') {
      return {
        ...Object.fromEntries(Object.values(format?.attributes || {}).map(a => [a.key, 'no-access'])),
        ...parsed, app: row.app, type: row.type,
      };
    }
    return {
      ...parsed,
      id: String(row.id),
      app: row.app,
      type: row.type,
      created_at: row.created_at,
      created_by: row.created_by,
      updated_at: row.updated_at,
      updated_by: row.updated_by,
    };
  });

  // Determine which items need ref resolution (match Falcor behavior:
  // only resolve for active/viewed items, not every item in a list)
  const activeViewEdit = activeConfigs?.find(c => ['view', 'edit'].includes(c.action));
  const activeId = activeViewEdit?.params?.id;
  // Page pattern uses wildcard matching: path "/*" captures url_slug in params['*'].
  //
  // The ACTIVE view/edit child config's own splat param is ALREADY the clean slug and
  // must be used verbatim. The edit route is declared as `edit/*` (siteConfig.jsx), so
  // React Router has itself consumed the `edit/` segment; the view route is plain `/*`,
  // so its splat is the raw url_slug with no prefix at all. Only the FALLBACKS — the
  // parent `/*` config's param (e.g. "edit/know_the_environment") and the raw request
  // `path` — can still carry a mode prefix, so the strip belongs on those alone.
  //
  // Stripping the child's param too destroyed any page whose url_slug IS literally
  // "view" or "edit" (MitigateNY's `/actions/view?id=…` action-detail page): activeSlug
  // collapsed to '', so needsRefResolution() never matched that page, its section refs
  // were left as bare {id, ref} stubs, and SectionView's `!element` guard rendered every
  // section as nothing — a permanently blank page, but ONLY on client-side navigation
  // (a hard reload runs before the pattern is in sync scope and so goes to Falcor).
  // Found live 2026-09-15. A trailing strip used to run here as well and truncated any
  // slug whose LAST segment was "edit"/"view" (e.g. "forms/participation/edit") the same
  // way; that half was removed 2026-09-09 diagnosing the same class of blank render.
  const stripModePrefix = (slug) => (slug || '').replace(/^(edit|view)(\/|$)/, '');
  const childWildcard = activeViewEdit?.params?.['*'] || '';
  const parentWildcard = activeConfigs?.reduce((slug, c) => slug || c.params?.['*'], null) || '';
  const activeSlug = childWildcard
    || stripModePrefix(parentWildcard)
    || stripModePrefix((path || '').replace(/^\//, ''))
    || '';
  const isActiveItem = (item) => {
    if (activeId && String(item.id) === String(activeId)) return true;
    if (activeSlug && item.url_slug === activeSlug) return true;
    // Home page: no slug/id specified, resolve for the default page (!parent && index==0)
    if (!activeSlug && !activeId && !item.parent && (item.index == 0 || item.index === '0')) return true;
    return false;
  };
  // match processNewData: the first item only when nothing is active (the route's fallback)
  const noneActive = !items.some(isActiveItem);
  const needsRefResolution = (item, idx) => {
    if (!Object.keys(dmsAttrsConfigs).length) return false;
    return isActiveItem(item) || (idx === 0 && noneActive);
  };

  // Resolve dms-format children from local SQLite (only for active items)
  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx];
    if (!needsRefResolution(item, idx)) continue;
    for (const [key, attrConfig] of Object.entries(dmsAttrsConfigs)) {
      // Parse JSON string refs if needed
      if (item[key] === 'no-access') { item[key] = null; continue; }
      if (typeof item[key] === 'string') {
        try { item[key] = JSON.parse(item[key]); } catch { /* leave as-is */ }
      }

      if (item[key] && typeof item[key]?.[Symbol.iterator] === 'function') {
        // Array of refs. `ref` is normally either a resolved-ref object
        // ({id, ref, ...}) or, for legacy data, a bare id primitive — hence
        // extracting `.id` with a fallback to `ref` itself. But `ref.id || ref`
        // breaks when `ref` is an object whose `id` is explicitly null/missing
        // (a malformed/incomplete ref): `null || ref` falls through to the
        // whole REF OBJECT, not a primitive, which IndexedDB's `s.get()`
        // rejects outright ("not a valid key") — a real crash, not a no-op.
        // Only fall back to treating `ref` as a bare id when it's actually a
        // primitive; an object with no usable id has nothing to resolve.
        // Coerce to String: IndexedDB keys are strictly typed and every
        // server-synced row is keyed by a string id (see note below), but
        // some refs (e.g. a site's `patterns` array) are written with `id`
        // as a JS Number (`+newId` at creation time). Without this,
        // `getItemsByIds` silently misses those rows and the ref is left
        // unresolved — the exact cause of the admin /list page rendering
        // blank pattern names on client-side navigation.
        const childIds = Array.from(item[key])
          .map(ref => (ref && typeof ref === 'object') ? ref.id : ref)
          .filter(Boolean)
          .map(String);
        if (childIds.length > 0) {
          // IndexedDB keys are strictly typed. Every server-synced row (the
          // vast majority — bootstrap/delta/WS-applied items, and localCreate's
          // server-assigned id) is written keyed by whatever type its `id` field
          // has in the server's JSON response, which is a STRING (confirmed live:
          // getItem('54035') finds the row, getItem(54035) does not). Only the
          // rare offline-create fallback (createItemOffline's autoIncrement) ever
          // produces a genuinely numeric key. Coercing to Number here — as this
          // used to do — made every ref lookup miss for any row sourced from the
          // server, silently leaving refs unresolved (a bare {id, ref} stub with
          // no content), which is what rendered as a permanently blank page after
          // the first edit of a session. Pass childIds through as-is.
          const childRows = await sync.getItemsByIds(childIds);
          const childMap = new Map(childRows.map(r => [String(r.id), r]));
          if (_DEV) {
            const missing = childIds.filter(id => !childMap.has(String(id)));
            if (missing.length > 0) {
              console.warn(`[sync:ref] item ${item.id} attr=${key}: ${missing.length}/${childIds.length} children NOT found in local SQLite:`, missing);
            }
          }
          item[key] = Array.from(item[key]).map(ref => {
            const refId = String(ref.id || ref);
            const child = childMap.get(refId);
            if (!child) return ref;
            const parsed = typeof child.data === 'string'
              ? JSON.parse(child.data) : (child.data || {});
            // the row's own columns over its data, as the Falcor path's ref fetch returns them
            // (proecessNewData.js: data, type and the four stamps). Without `type`, a ref's instance
            // is lost to anything that reads it, e.g. a pattern's `getInstance(type)`.
            return {
              ...(typeof ref === 'object' ? ref : { id: ref }),
              ...parsed,
              id: parsed.id === 'no-access' ? parsed.id : String(child.id),
              type: child.type,
              created_at: child.created_at,
              updated_at: child.updated_at,
              created_by: child.created_by,
              updated_by: child.updated_by,
            };
          });
        }
      } else if (item[key]?.id) {
        // Single ref — see the array-ref case above for why this must
        // coerce to String, not Number.
        const child = await sync.getItem(String(item[key].id));
        if (child) {
          const parsed = typeof child.data === 'string'
            ? JSON.parse(child.data) : (child.data || {});
          item[key] = {
            ...item[key],
            ...parsed,
            id: String(child.id),
            type: child.type,
            created_at: child.created_at,
            updated_at: child.updated_at,
            created_by: child.created_by,
            updated_by: child.updated_by,
          };
        }
      }
    }
  }

  const out = format?.defaultSort ? format.defaultSort(items) : items;
  if (_DEV) console.log(`[sync:load] ${app}+${type} — ${out.length} items from local SQLite (${(performance.now() - t0).toFixed(1)}ms)`);
  return out;
}

let fullDataLoad = {}
// let runCount = 0

export async function dmsDataLoader (falcor, config, path='/') {
	// console.log('hola utils', utils)
	//---- Testing stuff to delete ----------
	// runCount += 1
	// const runId = runCount
	//-------------------------------------------
// console.log('dmsDataLoader', config, path)
	//-------------------------------------------
	if(!config || !falcor?.get) {
		return [{ message: "dmsDataLoader no config or falcor."}]
	}
	//console.log ('api', config)
	if(config?.formatFn){
		config.format = await config.formatFn();
	}

	 //console.log('api - dmsDataLoader - app, type', config?.format?.app, config?.format?.type)

	//---------------------------------------------------------
	// Pages can have many configs active at one time
	// Because any config can have children
	//---------------------------------------------------------
	const { format = {} } = config || {}
	//console.log('2 - ', config, config.dmsConfig.format)
	const { app , type, view_id, env, /*defaultSearch,*/ attributes = {} } = format


	const { getActiveConfig } = await import('../dms-manager/_utils-core.js')
	const activeConfigs = getActiveConfig(config.children, path)
	// console.log('------------dmsDataLoader-------------')
	const dmsAttrsConfigs = (Object.values(attributes))
		//.filter(d => !Array.isArray(filter?.attributes) || filter.attributes.includes(d.key))
		.filter(d => d.type === 'dms-format')
		.reduce((out,curr) => {
			out[curr.key] = curr
			return out
		},{})

	// `filter.fresh` on an active config: ask the server, not a cache. The list's paths are invalidated
	// here and the rows it names after the read (below); the sync layer's local copy is skipped. For a
	// reader whose rows other people change while it is open (a static app's records, through its bridge).
	const fresh = activeConfigs.some(ac => ac?.filter?.fresh)
	if (fresh && app && type) await falcor.invalidate(['dms', 'data', `${ app }+${ type }`])

	// --- Sync intercept: serve synced types from local SQLite ---
	const sync = fresh ? null : _getSyncAPI();
	const mainAction = activeConfigs[0]?.action;
	if (sync && ['list', 'view', 'edit'].includes(mainAction)) {
		// If pattern isn't loaded yet, kick off bootstrap in the background
		// and fall through to Falcor for this request. Next navigation will
		// hit local SQLite once the bootstrap completes.
		if (!sync.isLocal(app, type) && sync.bootstrapPattern && type) {
			if (_DEV) console.log(`[dms:api] ${app}+${type} action=${mainAction} — not in sync scope, bootstrapping in background`);
			sync.bootstrapPattern(type); // fire and forget
		}
		if (sync.isLocal(app, type)) {
			const localResult = await loadFromLocalDB(sync, app, type, format, dmsAttrsConfigs, activeConfigs, path);
			if (localResult !== null) {
				if (_DEV) console.log(`[dms:api] ${app}+${type} action=${mainAction} → LOCAL (${localResult.length} items)`);
				return localResult;
			}
			if (_DEV) console.log(`[dms:api] ${app}+${type} action=${mainAction} → LOCAL empty, falling through to Falcor`);
		} else {
			if (_DEV) console.log(`[dms:api] ${app}+${type} action=${mainAction} → FALCOR (not in sync scope after bootstrap)`);
		}
	} else if (_DEV && mainAction) {
		if (!sync) {
			console.log(`[dms:api] ${app}+${type} action=${mainAction} → FALCOR (sync not ready)`);
		} else {
			console.log(`[dms:api] ${app}+${type} action=${mainAction} → FALCOR (action not intercepted)`);
		}
	}
	// --- End sync intercept ---

// console.log("dmsDataLoader::activeConfigs", activeConfigs);

	// -- Always want to know how many data items of a type we have
	let lengthReq = ['dms', 'data', `${ app }+${ type }`, 'length' ]

	if(activeConfigs.find(ac => ['list','filteredLength'].includes(ac.action))){
		const options = activeConfigs.find(ac => ['list','filteredLength'].includes(ac.action))?.filter?.options;
		if(options) lengthReq = ['dms', 'data', `${ app }+${ type }`, 'options', options, 'length' ];
	}

	// UDA length requires invalidation first — must stay sequential
	const hasUdaLength = activeConfigs.find(ac => ['udaLength'].includes(ac.action));
	if(hasUdaLength){
		const options = hasUdaLength?.filter?.options;
		if(options) lengthReq = ['uda', env, 'viewsById', view_id, 'options', options, 'length' ];
        await falcor.invalidate(lengthReq)
    }

	// Length-only actions: fetch length alone and return immediately
	if(activeConfigs.find(ac => ['length', 'filteredLength', 'udaLength', 'udaLength'].includes(ac.action))){
		let length;
		try {
			length = get(await falcor.get(lengthReq), ['json',...lengthReq], 0)
		} catch (e) {
			console.error('Error getting length')
			length = 0;
		}
		return length;
	}

	let options = activeConfigs[0]?.filter?.options || '{}';
	const itemReqByIndex = ['dms', 'data', `${ app }+${ type }`, options !== '{}' ? 'opts' : false,
									options !== '{}' ? options : false, 'byIndex'].filter(i => i)

	// -- --------------------------------------------------------
	// -- Create the requests based on all active configs
	// -- Use null length so createRequest uses a ceiling value for
	// -- toIndex, allowing length + data in a single falcor.get()
	// -----------------------------------------------------------
	const newRequests = activeConfigs
		.map(config => createRequest(config, format, path, null))
		.filter(routes => routes?.length)

    //--------- Route Data Loading ------------------------
	// Combine length + data requests into a single falcor.get() to
	// eliminate one HTTP round-trip. The length is fetched alongside
	// the data instead of sequentially before it.
	// lengthReq defaults to a 'dms','data',`${app}+${type}` path (set above), which is
	// meaningless for a pure 'uda' fetch — external/DAMA sources have no app, so it
	// serializes to a bogus "undefined+<type>" Falcor request. Only fold it into the
	// combined get when some request in this batch is itself dms-prefixed; a udaLength
	// action already pointed lengthReq at the correct uda path and returns earlier above.
	const needsDmsLength = newRequests.some(r => r[0] === 'dms');
	if (newRequests.length > 0 ) {
        try{
            const udaReqsToInvalidate = newRequests.filter(r => r.includes('uda'));
            if(udaReqsToInvalidate.length){
                await falcor.invalidate(...udaReqsToInvalidate)
            }
            if (needsDmsLength) {
                await falcor.get(lengthReq, ...newRequests)
            } else {
                await falcor.get(...newRequests)
            }
            if (fresh && needsDmsLength) {
                // the rows the list names, read again: their cached copies may be another user's old edit
                const refs = get(falcor.getCache(), itemReqByIndex, {})
                const ids = Object.values(refs || {}).map(r => r?.value?.[r.value.length - 1]).filter(id => id != null)
                for (const id of ids) await falcor.invalidate(['dms', 'data', app, 'byId', id])
                if (ids.length) await falcor.get(...newRequests)
            }
        }catch (e){
            console.error('Error fetching data', e)
        }
	} else {
		try {
			await falcor.get(lengthReq)
		} catch (e) {
			console.error('Error getting length')
		}
	}
	// a dataset request reads its own rows back, not a copy of the whole cache (api/udaRows.js)
	if(activeConfigs.find(ac => ac.action === 'uda')){
		return udaRowsFromCache(falcor, newRequests[0]);
	}
	// get api response
	let newReqFalcor = falcor.getCache()

	//console.log('data response', newReqFalcor, dataresp)

	if(activeConfigs.find(ac => ac.action === 'search')){
		const searchType = activeConfigs.find(ac => ac.action === 'search')?.filter?.searchType || 'byTag';
		const path =  newRequests[0].filter((r, i) => i <= newRequests[0].indexOf(searchType));
		return get(newReqFalcor, path, {});
	}
	if(activeConfigs.find(ac => ac.action === 'searchTags')){
		const path =  newRequests[0].filter((r, i) => i <= newRequests[0].indexOf('tags'));

		return get(newReqFalcor, path, {});
	}

	if(activeConfigs.find(ac => ac.action === 'searchPageTitles')){
		const path =  newRequests[0].filter((r, i) => i <= newRequests[0].indexOf('pageTitles'));

		return get(newReqFalcor, path, {});
	}


	// get active ids
	const activeIds =  activeConfigs
		.map(config => getIdPath(config, format))
		.filter(routes => routes?.length)
		.map(path => {
			let v = get(newReqFalcor, path.slice(0, -1), false)
			if(v?.$type === 'ref') {
				// $ref value is ["dms", "data", app, "byId", id] — id is last element
				return +v.value[v.value.length - 1]
			}
			return +(v?.id)
		})
		.filter(d => d)

	// if from and to index are passed, filter ids based on them to avoid returning wrong number of rows
	let id = activeConfigs[0]?.params?.id;

	// console.log('loading data id', id,activeIds)

	let fromIndex =
		typeof activeConfigs?.[0]?.filter?.fromIndex === 'function' ?
			activeConfigs?.[0]?.filter?.fromIndex(path) :
			(+activeConfigs?.[0]?.params?.[activeConfigs?.[0]?.filter?.fromIndex]);

	let toIndex =
		typeof activeConfigs?.[0]?.filter?.toIndex === "function" ?
			activeConfigs?.[0]?.filter?.toIndex(path) :
			(+activeConfigs?.[0]?.params?.[activeConfigs?.[0]?.filter?.toIndex]);


	const filteredIds = !id && fromIndex !== undefined && toIndex !== undefined ?
		Object.keys(get(newReqFalcor, [...itemReqByIndex], {}))
			.filter(index => +index >= +fromIndex && +index <= +toIndex - 1)
			.map(index => {
				const ref = get(newReqFalcor, [...itemReqByIndex, index]);
				return ref?.value ? +ref.value[ref.value.length - 1] : null;
			})
			.filter(d => d) : [];

	activeIds.push(...(filteredIds || []))
	// ---------------------------------------------------------------------------------------------------

	const out = await processNewData(
	  	newReqFalcor,
	  	activeIds,
		activeConfigs?.[0]?.filter?.stopFullDataLoad,
	  	filteredIds?.length,
	  	app, type,
	  	dmsAttrsConfigs,
	  	format,
	  	falcor
	)

	if( activeConfigs?.[0]?.lazyLoad && !fullDataLoad[`${ app }+${ type }`]) {
		// console.log('lazy loading')
		// loadFullData(fullDataLoad, app, type, itemReqByIndex, runId, length, dmsAttrsConfigs, format, falcor)
	}

	return out
}

export async function dmsDataEditor (falcor, config, data={}, requestType, /*path='/'*/ ) {
	if (globalThis.__dmsViewAsActive) {
		console.warn('[dms] dmsDataEditor blocked — view-as mode is active');
		window.dispatchEvent(new CustomEvent('dms-view-as-blocked', { detail: { requestType } }));
		return { data: [] };
	}
	// console.log('API - dmsDataEditor', config,data)
	const { app , type } = config.format
	//const activeConfig = getActiveConfig(config.children, path)

	const updateRow = async (row) => {
		const { id } = row

		// External (DAMA) sources with metadata.isEditable: true write directly to the
		// source's real Postgres table via the uda.data.* routes instead of dms.data.*
		// (see external-source-editable-crud.md). This bypasses the dms-format/offline-sync
		// machinery below entirely — both are DMS-internal concepts that don't apply to a
		// plain typed-column external table.
		if (!config?.format?.isDms && config?.format?.isEditable) {
			const { srcEnv: env, view_id } = config.format;

			if (requestType === 'delete' && id) {
				await falcor.call(["uda", "data", "delete"], [env, view_id, id]);
				await falcor.invalidate(['uda', env, 'viewsById', view_id]);
				return { response: `Deleted item ${id}` };
			}
			if (id) {
				console.log('editing', id, row);
				await falcor.call(["uda", "data", "edit"], [env, view_id, id, row]);
				await falcor.invalidate(['uda', env, 'viewsById', view_id]);
				return { message: `Update successful: id ${id}.` };
			}
			const res = await falcor.call(["uda", "data", "create"], [env, view_id, row]);
			await falcor.invalidate(['uda', env, 'viewsById', view_id]);
			const newId = Object.keys(res?.json?.uda?.[env]?.viewsById?.[view_id]?.dataById || {})[0];
			return { response: 'Item created.', id: newId };
		}

		// A delete that takes other rows of the same type with it (`delete_with`: a page's descendant pages,
		// listed by the caller, who showed them in its warning; `[]` for none, which still asks for this
		// server-judged path instead of sync's optimistic local delete). ONE `dms.data.delete` call: the server judges
		// every id before deleting any, and deletes them in one transaction, so a single refused row refuses
		// the whole delete and nothing is left half done. Never through sync, whose deletes go one row at a
		// time and are judged only after the local copy is gone; a synced tab drops the rows when the
		// server's `D` changes arrive (safe-delete-removes-rows.md, F3).
		if (requestType === 'delete' && id && Array.isArray(row.delete_with)) {
			const ids = [...new Set([id, ...row.delete_with].filter(i => i !== undefined && i !== null && i !== '').map(String))];
			await falcor.call(["dms", "data", "delete"], [app, type, ...ids]);
			await falcor.invalidate(['dms', 'data', `${ app }+${ type }`, 'length' ]);
			return { response: `Deleted ${ids.length} items`, ids };
		}

		const attributeKeys = Object.keys(row)
			.filter(k => !['id', 'updated_at', 'created_at'].includes(k))

		// console.log('dms editor', data, app, type)
		// console.log('dmsDataEditor',config)

		// --------------------------------------------------------------
		// ----- Code for Saving Dms Format in separate rows
		// ---------------------------------------------------------------
		const dmsAttrsConfigs = Object.values(config?.format?.attributes || {})
			.filter(d => d.type === 'dms-format')
			.reduce((out,curr) => {
				out[curr.key] = curr
				return out
			},{})

		const dmsAttrsToUpdate = attributeKeys.filter(d => {
			return Object.keys(dmsAttrsConfigs).includes(d)
		})

		const dmsAttrsData = dmsAttrsToUpdate.reduce((out,curr) => {
			out[curr] = row[curr]
			delete row[curr]
			return out
		},{})

		// --- Sync intercept: write locally first ---
		const sync = _getSyncAPI();

		// An update to an EXISTING item is only sync-eligible once its type is
		// locally scoped (isLocal). On a page's first structural edit in a
		// session, isLocal is still false — it only flips true once the
		// reactive bootstrapPattern() fired by the read side (dmsDataLoader,
		// above) finishes, tens to hundreds of ms later. Without waiting here,
		// this write (and any dms-format children it carries, e.g. `history`)
		// falls through to plain Falcor: it persists correctly server-side but
		// never touches local IndexedDB and never echoes back over WebSocket
		// the way a sync.localUpdate/push does. The concurrent bootstrap then
		// completes, flips isLocal permanently true, and every subsequent read
		// switches to the local-first path — which never received this write —
		// so the page renders as if the edit vanished until a hard reload
		// forces a fresh bootstrap/delta. Awaiting bootstrapPattern (idempotent
		// — a no-op if already loaded or already in flight) closes that race by
		// making sure isLocal reflects reality before the write path is chosen.
		if (sync && id && requestType !== 'updateType' && !sync.isLocal(app, type) && sync.bootstrapPattern && type) {
			await sync.bootstrapPattern(type);
		}

		// Use sync for: updates/deletes of known types, AND creates (type may not be in scope yet).
		// Never for dataset rows (split `:data` types): /sync/push writes the app's main table, not
		// the dataset's split table, and skips the controller's change history, so a synced
		// dataset-row create was invisible and an update matched nothing. Sync never mirrors
		// these rows anyway (bootstrap/delta exclude them, startup purges local copies), so they
		// take the Falcor path below. The bootstrapPattern await above stays: it is what
		// subscribes this tab to the dataset's WebSocket channel.
		const isSyncEligible = sync && requestType !== 'updateType' && !isSplitType(type) && (sync.isLocal(app, type) || (!id && attributeKeys.length > 0));
		if (_DEV) {
			console.log(`[dms:api] EDIT ${app}+${type} req=${requestType || 'save'} id=${id || 'new'} → ${isSyncEligible ? 'LOCAL SYNC' : sync ? 'FALCOR' : 'FALCOR (sync not ready)'}`);
		}
		if (isSyncEligible) {
			// Suppress invalidation during the batch — one invalidation at the end
			sync.beginBatch();
			try {
				// Handle dms-format children through sync (replaces updateDMSAttrs)
				for (const attr of Object.keys(dmsAttrsData)) {
					const [childApp, childType] = dmsAttrsConfigs[attr].format.split('+');
					const toUpdate = Array.isArray(dmsAttrsData[attr]) ? dmsAttrsData[attr] : [dmsAttrsData[attr]];
					const refs = [];
					for (const dU of toUpdate) {
						const d = { ...dU };
						const childId = d.id || false;
						const dirty = d._dirty || false;
						// `parent_id` comes back with the row's data (the server keeps it there); the claim below is
						// the only one sent, so a section moved or copied to another parent never carries its old one
						for (const key of ['id', 'ref', 'created_at', 'updated_at', 'created_by', 'updated_by', '_dirty', 'parent_id']) {
							delete d[key];
						}
						// The row being saved OWNS these children — that is what `dms-format` declares.
						// Say so on the way in: the server cannot derive it, because the type system
						// does not model the page → component edge (pages carry no instance name, so
						// nothing can name one as a parent). We have the id right here; it is only
						// ever rediscovered later at greater cost. Generic — no pattern or kind
						// appears in this loop, so every type that declares a dms-format attribute
						// gets correct parentage for free. Dropped by the server if it fails
						// validation, so an absent `id` (a brand-new parent, back-filled below) is
						// harmless rather than an error.
						if (id) d.parent_id = id;
						if (childId) {
							if (dirty) {
								await sync.localUpdate(childId, d);
							}
							refs.push({ ref: `${childApp}+${childType}`, id: childId });
						} else {
							const newId = await sync.localCreate(childApp, childType, d);
							refs.push({ ref: `${childApp}+${childType}`, id: newId });
						}
					}
					row[attr] = Array.isArray(dmsAttrsData[attr]) ? refs : refs?.[0] || '';
				}

				// Handle the parent item
				if (requestType === 'delete' && id) {
					await sync.localDelete(id);
					return { response: `Deleted item ${id}` };
				} else if (id && attributeKeys.length > 0) {
					await sync.localUpdate(id, row);
					return { message: `Update successful: id ${id}.` };
				} else if (attributeKeys.length > 0) {
					const newId = await sync.localCreate(app, type, row);
					return { response: 'Item created.', id: newId };
				}
			} finally {
				// Single invalidation after all writes complete
				sync.endBatch();
			}
		}
		// --- End sync intercept ---

		// console.log('gonna updateDMSAttrs', dmsAttrsData, dmsAttrsConfigs, falcor)
		let updates = await updateDMSAttrs(dmsAttrsData, dmsAttrsConfigs, falcor, id)
		row = {...row, ...updates}


		//--------------------------------------------------
		// Delete
		//--------------------------------------------------
		if(requestType === 'delete' && id) {
			await falcor.call(
				["dms", "data", "delete"],
				[app, type, id]
			)
			await falcor.invalidate(['dms', 'data', `${ app }+${ type }`, 'length' ])
			return {response: `Deleted item ${id}`}
		}
		//--------------------------------------------------
		// Update Type ???
		//--------------------------------------------------
		else if(requestType === 'updateType' && id) {
			// update type column
			// console.log('falcor update type', requestType, id, data)
			if(!row.type) 	return {message: "No type found."}

			await falcor.call(["dms", "type", "edit"], [app, id, row.type]);
      await falcor.invalidate(['dms', 'data', app, 'byId', id])
			await falcor.invalidate(['dms', 'data', 'byId', id])
			return {message: "Update successful."}
		}
		//--------------------------------------------------
		// Update Data
		//--------------------------------------------------
		else if(id && attributeKeys.length > 0) {
			/*  if there is an id and data
			    do update
			*/
			// console.log('falcor update data', requestType, data, JSON.stringify(data).length)
			// todo - data verification
			// console.time(`falcor update data ${id}`)
			// console.log('update', id, data, row)
			await falcor.call(["dms", "data", "edit"], [app, id, row, type]);
      await falcor.invalidate(['dms', 'data', app, 'byId', id])
			await falcor.invalidate(['dms', 'data','byId', id])
			await falcor.invalidate(['dms', 'data', `${ app }+${ type }`])
			// console.timeEnd(`falcor update data ${id}`)
			return {message: `Update successful: id ${id}.`,  }
		}
		//--------------------------------------------------
		// Create New
		//--------------------------------------------------
		else if ( attributeKeys.length > 0 ) {
			/*  if there is only data
			    create new
			*/
	      	// to do - data verification
	      	const res = await falcor.call(
	      		["dms", "data", "create"],
	      		[app, type, row]
	      	);
	      	await falcor.invalidate(['dms', 'data', `${ app }+${ type }`])
	      	const newId = Object.keys(res?.json?.dms?.data?.byId || {}).filter(d => d !== '$__path')?.[0]
	      	return {response: 'Item created.', id: newId} // activeConfig.redirect ? redirect(activeConfig.redirect) :
		}

		return { message: "Not sure how I got here."}
	}

	let output = { messages: []}

	if( Array.isArray(data) ) {
		output.messages = await Promise.all(data.map(d => updateRow(d)))
	} else {
		output = await updateRow(data)
	}

	return output
}

/**
 * List the versions (DAMA views) of an external source, newest first.
 *
 * Falcor's `sources.byId[id].views` collection is a ref list, so the length has to
 * be fetched before the members — the same two-step `useDataSource#getViews` does.
 * Kept here rather than in a component because falcor belongs to the api layer.
 *
 * @returns {Array} [{ view_id, version, table_name, _created_timestamp }]
 */
export async function udaListViews(falcor, { env, source_id }) {
	if (!falcor || !env || !source_id) return [];
	const base = ["uda", env, "sources", "byId", +source_id, "views"];
	const lenRes = await falcor.get([...base, "length"]);
	const len = get(lenRes, ["json", ...base, "length"], 0);
	if (!len) return [];

	const attrs = ["view_id", "version", "table_name", "_created_timestamp"];
	const res = await falcor.get([...base, "byIndex", { from: 0, to: len - 1 }, attrs]);
	const rows = [];
	for (let i = 0; i < len; i++) {
		const at = ["json", ...base, "byIndex", i];
		// The ref's own path segment is the authoritative view_id; the attribute is a
		// fallback for servers that don't populate $__path on the client.
		const view_id = get(res, [...at, "$__path", 4]) ?? +get(res, [...at, "view_id"], NaN);
		if (!Number.isInteger(view_id)) continue;
		rows.push({
			view_id,
			version: get(res, [...at, "version"], null),
			table_name: get(res, [...at, "table_name"], null),
			created_at: get(res, [...at, "_created_timestamp"], null),
		});
	}
	return rows.sort((a, b) => b.view_id - a.view_id);
}

/**
 * Create a new version of an external source — blank, or a row-for-row duplicate of
 * an existing version (`copy_from_view_id`).
 *
 * Invalidates the source's view list so the next `udaListViews` sees the new version;
 * the server marks the same path invalidated, but the client cache is only cleared
 * when we ask it to.
 *
 * @returns {number|null} the new view_id
 */
export async function udaCreateView(falcor, { env, source_id, version, copy_from_view_id = null }) {
	if (!falcor) throw new Error("No falcor client");
	if (!env || !source_id) throw new Error("A source env and source_id are required");

	const res = await falcor.call(
		["uda", "views", "create"],
		[env, +source_id, version ?? null, copy_from_view_id ? +copy_from_view_id : null]
	);
	await falcor.invalidate(["uda", env, "sources", "byId", +source_id, "views"]);

	const byId = get(res, ["json", "uda", env, "views", "byId"], {});
	const created = Object.keys(byId).map(Number).filter(Number.isInteger);
	return created.length ? Math.max(...created) : null;
}

/**
 * Read a DAMA source's `metadata`, apply `mutate` to it, write it back.
 *
 * READ-MODIFY-WRITE, not a patch: `metadata` is one jsonb blob carrying `columns`
 * (which DataWrapper, the Table page and every column picker read), `isEditable`, and
 * whatever else a dataType put there. Writing a fresh object would silently drop all
 * of it.
 *
 * The value is `JSON.stringify`d so it is safe on either write path. The `sources.byId[id][attr]`
 * SET route can't receive a plain object (the Falcor router hands it over as `{}`): it refuses
 * one, and a server from before that check writes the `{}` over the column — see the
 * uda-source-attribute-set-blanks-objects task. Postgres casts the text back to jsonb on assignment.
 *
 * @param {Function} mutate - (metadata) => metadata, applied to a fresh read
 * @returns {Object} the metadata that was written
 */
export async function udaUpdateSourceMetadata(falcor, { env, source_id, mutate, pattern }) {
	if (!falcor) throw new Error("No falcor client");
	if (!env || !source_id) throw new Error("A source env and source_id are required");
	if (typeof mutate !== "function") throw new Error("mutate must be a function");

	const path = ["uda", env, "sources", "byId", +source_id, "metadata"];
	const res = await falcor.get(path);
	const raw = get(res, ["json", ...path]);
	const current = typeof raw === "string" ? JSON.parse(raw || "{}") : (raw || {});

	const next = mutate({ ...current }) || current;
	await falcor.call(["uda", "sources", "update"], [env, +source_id, { metadata: JSON.stringify(next) }, pattern]);
	await falcor.invalidate(path);
	return next;
}

/**
 * Mark `view_id` as a source's authoritative view — the one pages should bind — with the reason.
 * Without `key` it is the single authoritative view; with `key` (e.g. { year: '2024' }) it is the
 * authoritative view for that key value. Replaces the entry with the same key. The server
 * validates (view belongs to the source, note present, key shape), stamps who/when, and gates on
 * `update-source`. Returns the new authority record `{views}`.
 * See patterns/datasets/utils/authority.js for the shape.
 */
export async function udaSetAuthoritativeView(falcor, { env, source_id, view_id, key, note, pattern }) {
	if (!falcor) throw new Error("No falcor client");
	if (!env || !source_id || view_id == null) throw new Error("env, source_id and view_id are required");
	const entry = { view_id: +view_id, note, ...(key && Object.keys(key).length ? { key } : {}) };
	const res = await falcor.call(["uda", "sources", "setAuthoritativeView"], [env, +source_id, entry, pattern]);
	await falcor.invalidate(["uda", env, "sources", "byId", +source_id, "metadata"]);
	return get(res, ["json", "uda", env, "sources", "byId", +source_id, "authority"]) ?? null;
}

/** Clear a source's authoritative view for `key` (no key = the single one). Returns the new record or null. */
export async function udaClearAuthoritativeView(falcor, { env, source_id, key, pattern }) {
	if (!falcor) throw new Error("No falcor client");
	if (!env || !source_id) throw new Error("env and source_id are required");
	const res = await falcor.call(["uda", "sources", "clearAuthoritativeView"],
		[env, +source_id, key && Object.keys(key).length ? { key } : {}, pattern]);
	await falcor.invalidate(["uda", env, "sources", "byId", +source_id, "metadata"]);
	return get(res, ["json", "uda", env, "sources", "byId", +source_id, "authority"]) ?? null;
}

/**
 * Lineage of DaMa views (dama-parent-child-etl-support.md G1): per view `{inputs, produced_by,
 * outputs}` (see dms-server dama/lineage.js). Lineage lives on views; it is derived on the server and
 * never stored on a source. Read in its own request, invalidated first because runs and deletes
 * change it, and fault-tolerant: an older server reads `lineage` as a column and fails the request.
 * Returns {[view_id]: lineage|null}.
 */
export async function udaGetViewsLineage(falcor, { env, view_ids }) {
	const ids = [...new Set((view_ids || []).map(Number).filter(Boolean))];
	if (!falcor || !env || !ids.length) return {};
	try {
		await falcor.invalidate(["uda", env, "views", "byId", ids, "lineage"]);
		const res = await falcor.get(["uda", env, "views", "byId", ids, "lineage"]);
		const byId = get(res, ["json", "uda", env, "views", "byId"], {});
		return Object.fromEntries(ids.map(id => [id, byId?.[id]?.lineage ?? null]));
	} catch {
		return {};
	}
}

/** A source's lineage roll-up (per-view input sources, `inputs_changed`, unions); null when unavailable. */
export async function udaGetSourceLineage(falcor, { env, source_id }) {
	if (!falcor || !env || !source_id) return null;
	const path = ["uda", env, "sources", "byId", +source_id, "lineage"];
	try {
		await falcor.invalidate(path);
		const res = await falcor.get(path);
		return get(res, ["json", ...path], null) ?? null;
	} catch {
		return null;
	}
}

/** Authority records for several sources ({[source_id]: {views}|null}). Fault-tolerant, own request. */
export async function udaGetSourceAuthorities(falcor, { env, source_ids }) {
	const ids = [...new Set((source_ids || []).map(Number).filter(Boolean))];
	if (!falcor || !env || !ids.length) return {};
	try {
		const res = await falcor.get(["uda", env, "sources", "byId", ids, "authority"]);
		const byId = get(res, ["json", "uda", env, "sources", "byId"], {});
		return Object.fromEntries(ids.map(id => [id, byId?.[id]?.authority ?? null]));
	} catch {
		return {};
	}
}

/**
 * `metadata.superseded_by` for several sources ({[source_id]: successor source_id|null}), read through
 * the derived attribute. Fault-tolerant and in its own request: a server without the attribute reads
 * it as a column and fails the whole batch.
 */
export async function udaGetSourcesSupersededBy(falcor, { env, source_ids }) {
	const ids = [...new Set((source_ids || []).map(Number).filter(Boolean))];
	if (!falcor || !env || !ids.length) return {};
	try {
		const res = await falcor.get(["uda", env, "sources", "byId", ids, "superseded_by"]);
		const byId = get(res, ["json", "uda", env, "sources", "byId"], {});
		return Object.fromEntries(ids.map(id => {
			const v = byId?.[id]?.superseded_by;
			return [id, Number.isInteger(+v) && v !== null && v !== "" ? +v : null];
		}));
	} catch {
		return {};
	}
}

/** Display labels for several views ({[view_id]: label}): DaMa `version`, DMS `name`. Fault-tolerant. */
export async function udaGetViewLabels(falcor, { env, view_ids, isDms = false }) {
	const ids = [...new Set((view_ids || []).map(Number).filter(Boolean))];
	if (!falcor || !env || !ids.length) return {};
	const attr = isDms ? "name" : "version";
	try {
		const res = await falcor.get(["uda", env, "views", "byId", ids, attr]);
		const byId = get(res, ["json", "uda", env, "views", "byId"], {});
		return Object.fromEntries(ids
			.map(id => [id, byId?.[id]?.[attr]])
			.filter(([, label]) => typeof label === "string" && label.trim()));
	} catch {
		return {};
	}
}

/**
 * Delete a DaMa view and drop its table. The server refuses (result `{error, reason}`) while another
 * view was built from it (`has_dependents`), while it is authoritative (`authoritative`), or while it
 * is a run view whose outputs would be orphaned (`has_outputs`, unless `cascade`). Needs a signed-in
 * user with `delete-source`. Returns the server's result atom.
 */
export async function udaDeleteView(falcor, { env, view_id, cascade = false, pattern }) {
	if (!falcor) throw new Error("No falcor client");
	if (!env || view_id == null) throw new Error("env and view_id are required");
	const res = await falcor.call(["uda", "views", "delete"], [env, +view_id, { cascade: !!cascade, pattern }]);
	return get(res, ["json", "uda", env, "views", "delete"]) ?? null;
}

/**
 * Delete a DaMa source: every view and its table, its files, tasks and the row (one Delete since
 * 2026-10-02; Archive is the recoverable path). Same refusals as udaDeleteView, for views outside the
 * source. Returns the server's result atom.
 */
export async function udaDeleteSource(falcor, { env, source_id, cascade = false, pattern }) {
	if (!falcor) throw new Error("No falcor client");
	if (!env || !source_id) throw new Error("env and source_id are required");
	const res = await falcor.call(["uda", "sources", "delete"], [env, +source_id, { cascade: !!cascade, pattern }]);
	return get(res, ["json", "uda", env, "sources", "delete"]) ?? null;
}

// Batched existence check — given an app and a list of ids, returns the Set of ids (as strings)
// that currently exist as data_items rows for that app, regardless of kind/type. Bypasses
// dmsDataLoader/createRequest's 'edit'/'view' action path (which derives exactly one id-ref per
// active config — not reusable for a bulk check) and calls the generic
// `dms.data[{app}].byId[{ids}][{attrs}]` Falcor route directly; the server already batches an
// array of ids into a single SQL `WHERE id IN (...)` query, and a missing id simply comes back
// with `id: null` rather than an error. Useful for e.g. dropping stale references to since-deleted
// pages from a UI list.
export async function checkIdsExist(falcor, app, ids) {
  const uniqueIds = [...new Set((ids || []).map((id) => String(id)))].filter(Boolean);
  if (!falcor?.get || !app || !uniqueIds.length) return new Set();
  const res = await falcor.get(['dms', 'data', app, 'byId', uniqueIds, ['id']]);
  const byId = get(res, ['json', 'dms', 'data', app, 'byId'], {});
  return new Set(
    Object.entries(byId)
      .filter(([, v]) => v?.id != null)
      .map(([id]) => id)
  );
}

// Fetch one item's CURRENT server row, bypassing every client-side cache: the Falcor
// cache (invalidated first, both the app-namespaced and legacy byId paths) and, since it
// calls the Falcor route directly rather than going through dmsDataLoader, the sync
// layer's local IndexedDB mirror too — which can lag the server indefinitely for writes
// that aren't live-broadcast (e.g. CLI/Falcor writes; see concurrent-page-editing-data-
// loss.md, Bug 20). Used by sync/room-health.js to compare a page's live-edit room
// against what is actually saved. Returns `{ id, type, data }` (data parsed) or null.
export async function loadItemFresh(falcor, app, id, attrs = ['id', 'type', 'data']) {
  if (!falcor?.get || !app || id == null) return null;
  await falcor.invalidate(['dms', 'data', app, 'byId', id]);
  await falcor.invalidate(['dms', 'data', 'byId', id]);
  const res = await falcor.get(['dms', 'data', app, 'byId', id, attrs]);
  const row = get(res, ['json', 'dms', 'data', app, 'byId', id]);
  if (!row?.type) return null;
  const data = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
  return { ...row, data };
}

/**
 * Read what the server supports (`dms.capabilities`, dms-server dms.route.js) into the store
 * components read (utils/serverCapabilities.js). Once per falcor model; an older server answers
 * nothing, and a failed read leaves every flag absent — the safe reading.
 */
const capabilityLoads = new WeakMap();
export function loadServerCapabilities(falcor) {
  if (!falcor?.get) return Promise.resolve(getServerCapabilities());
  if (capabilityLoads.has(falcor)) return capabilityLoads.get(falcor);
  const load = falcor.get(['dms', 'capabilities'])
    .then((res) => {
      const value = get(res, ['json', 'dms', 'capabilities']);
      setServerCapabilities(value && typeof value === 'object' ? value : {});
      return getServerCapabilities();
    })
    .catch(() => getServerCapabilities());
  capabilityLoads.set(falcor, load);
  return load;
}

const api = {
  dmsDataLoader,
  dmsDataEditor,
  udaListViews,
  udaCreateView,
  udaUpdateSourceMetadata,
  checkIdsExist,
  loadItemFresh,
}

export default api

/**
 * Deleting a pattern or a theme with what it owns (dms-server routes/dms/ownerDeleteHttp.js;
 * safe-delete-removes-rows.md F4 / F5). `kind` is 'patterns' or 'themes'.
 *
 * dmsOwnerDeletePlan: the read-only plan (what goes, what is kept, what blocks it). Throws with the
 * server's message; a server without the route answers 404 and the caller shows "can't preview".
 */
export async function dmsOwnerDeletePlan({ API_HOST = '', user, app, kind, id }) {
	const res = await authedFetch(`${API_HOST}/dms/${encodeURIComponent(app)}/${kind}/${encodeURIComponent(id)}/delete/plan`,
		{ user, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
	const body = await res.json().catch(() => ({}));
	if (res.status === 404 && !body.error) throw new Error("Server can't preview deletes yet. Nothing was deleted.");
	if (!res.ok) throw new Error(body.error || `Can't preview this delete (${res.status})`);
	return body;
}

/**
 * Apply it: the server backs up, re-checks the plan's `expect` inside its transaction and refuses when it
 * changed. `rows` (`{ id, type }`: the deleted row and the site rows that listed it) leave Falcor's cache, by id
 * and by their type's lists, as an edit's do.
 */
export async function dmsOwnerDelete(falcor, { API_HOST = '', user, app, kind, id, expect = {}, rows = [] }) {
	const res = await authedFetch(`${API_HOST}/dms/${encodeURIComponent(app)}/${kind}/${encodeURIComponent(id)}/delete`,
		{ user, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expect }) });
	const body = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(body.error || `Delete failed (${res.status})`);
	if (falcor) {
		for (const r of rows) {
			await falcor.invalidate(['dms', 'data', app, 'byId', String(r.id)]);
			await falcor.invalidate(['dms', 'data', 'byId', String(r.id)]);
		}
		for (const type of new Set(rows.map(r => r.type).filter(Boolean))) {
			await falcor.invalidate(['dms', 'data', `${app}+${type}`]);
		}
	}
	return body;
}

/**
 * The Storage pages (dms-server routes/dms/storageHttp.js; orphan-sweeper.md Phase 2). A plan or a clean up
 * runs as a job on the server (minutes on a big site); these wait for it, polling every 3 s.
 *
 * dmsStoragePlan: read-only. `{ parents?, kinds?, only? }` narrow it; `quick` skips the slow search for
 * page and pattern rows (they come back as `unchecked`). Resolves to the plan: usage by type,
 * the clean-up groups with sizes, held and blocked rows, and `expect` for the clean up.
 */
async function storageJob(API_HOST, user, app, res) {
	let body = await res.json().catch(() => ({}));
	while (res.status === 202 && body.job) {
		await new Promise(r => setTimeout(r, 3000));
		res = await authedFetch(`${API_HOST}/dms/${encodeURIComponent(app)}/storage/jobs/${encodeURIComponent(body.job)}`, { user });
		body = await res.json().catch(() => ({}));
	}
	if (res.status === 404 && !body.error) throw Object.assign(new Error("This server can't show storage yet."), { status: 404 });
	if (!res.ok) throw Object.assign(new Error(body.error || `Storage request failed (${res.status})`), { status: res.status });
	return body.result;
}

/**
 * The server's telemetry reads (dms-server src/telemetry/routes.js; the admin's Ops page), for holders of `all-sites`
 * on `app`, the site the request names. `path`: `health`, `usage`, `usage/apps`, `alerts`, `status`; `query`: its
 * parameters. Resolves to the route's JSON; throws its `error` (a PermissionError on 401 / 403).
 */
export async function dmsTelemetry({ API_HOST = '', user, app, path, query = {} }) {
	const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();
	const res = await authedFetch(`${API_HOST}/dms-admin/_telemetry/${path}${qs ? `?${qs}` : ''}`, { user, app });
	const body = await res.json().catch(() => ({}));
	if (!res.ok || body.error) throw Object.assign(new Error(body.error || `Telemetry request failed (${res.status})`), { status: res.status });
	return body;
}

/** One test email to the server's alert list (POST /dms-admin/_telemetry/alerts/test). Resolves to `{ sent, recipients, error }`. */
export async function dmsTelemetryTestAlert({ API_HOST = '', user, app }) {
	const res = await authedFetch(`${API_HOST}/dms-admin/_telemetry/alerts/test`, { user, app, method: 'POST' });
	const body = await res.json().catch(() => ({}));
	if (!res.ok) throw Object.assign(new Error(body.error || `Telemetry request failed (${res.status})`), { status: res.status });
	return body;
}

/**
 * A telemetry write (plat_observability E9): `path` `slo` ({ app, target, latency_ms }), `slo/remove` ({ app }),
 * `alerts/ack` ({ key }), `alerts/silence` ({ key, minutes }). Resolves to the route's JSON; throws its `error`.
 */
export async function dmsTelemetryWrite({ API_HOST = '', user, app, path, body = {} }) {
	const res = await authedFetch(`${API_HOST}/dms-admin/_telemetry/${path}`,
		{ user, app, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	const out = await res.json().catch(() => ({}));
	if (!res.ok || out.error) throw Object.assign(new Error(out.error || `Telemetry request failed (${res.status})`), { status: res.status });
	return out;
}

export async function dmsStoragePlan({ API_HOST = '', user, app, parents = [], kinds = [], only, quick = false }) {
	const res = await authedFetch(`${API_HOST}/dms/${encodeURIComponent(app)}/storage/plan`,
		{ user, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ parents, kinds, ...(only ? { only } : {}), ...(quick ? { quick } : {}) }) });
	return storageJob(API_HOST, user, app, res);
}

/**
 * Clean up: the server re-plans with the same scope, refuses with 409 when the counts differ from `expect`
 * (the plan's), backs up, then deletes. Resolves to `{ deleted, keptSincePlan, backup }`.
 */
export async function dmsStorageClean({ API_HOST = '', user, app, parents = [], kinds = [], only, expect }) {
	const res = await authedFetch(`${API_HOST}/dms/${encodeURIComponent(app)}/storage/clean`,
		{ user, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ parents, kinds, ...(only ? { only } : {}), expect }) });
	return storageJob(API_HOST, user, app, res);
}
