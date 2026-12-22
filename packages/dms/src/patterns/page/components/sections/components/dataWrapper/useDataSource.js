import { useContext, useEffect, useMemo, useRef, useState, useCallback } from "react";
import { get, isEqual, set } from "lodash-es";
import { nameToSlug, getInstance } from "../../../../../../utils/type-utils";
import { CMSContext, PageContext } from "../../../../context";
import { EXTERNAL_SOURCE_KEY, sourceIsEditable } from "./schema";
import { DEFAULT_SOURCE_JOIN } from "./utils/utils";
import { SchemaManager } from "./SchemaManager";
import { calculateIsJoinPresent } from "./utils/joinUtils"
import { singleAuthoritativeViewId, sortAuthoritativeFirst, authorityMarker } from "../../../../../datasets/utils/authority";
import { resolveHiddenForPattern, hiddenLifecycleOf } from "../../../../../datasets/utils/lifecycle";

const range = (start, end) => Array.from({ length: end + 1 - start }, (_, k) => k + start);

const EMPTY_JOIN_SOURCES = {};

// Category values arrive as JSON text (DMS `data->>'categories'`) or as the parsed array (DaMa jsonb).
const parseCategories = (value) => {
    if (Array.isArray(value)) return value;
    if (typeof value !== "string" || !value.trim()) return [];
    try { const v = JSON.parse(value); return Array.isArray(v) ? v : []; } catch { return []; }
};

// One source as a section stores it in `externalSource`, from its catalogue attributes (`valueGetter(attr)`).
// Shared by the catalogue (getSources) and the view-mode fetch by id (getBoundSources), so the column
// reconciliation merges the same object either way.
const toSource = ({ envs, e, source_id, valueGetter }) => {
    const app = valueGetter("app");
    const name = valueGetter("name");
    // instance from the row type when available (needs a server with the
    // row_type attribute); display-name slug as the legacy fallback
    const instance = envs[e].isDms ? getInstance(valueGetter("row_type") || "") : null;
    const sourceSlug = instance || (name ? nameToSlug(name) : null);
    const env = sourceSlug && app ? `${app}+${sourceSlug}` : e;

    return {
        // externalSource.type for internal tables = the instance slug (addItem
        // composes the split data type from it; applyCreateDefaults rebuilds env)
        ...(instance ? { type: instance } : {}),
        ...envs[e].srcAttributes.reduce((acc, attr) => {
            let value = valueGetter(attr);

            if (attr === "metadata" && envs[e].isDms) {
                // An internal source's columns come from `config`; its metadata carries the Editable flag
                // (text here: the DMS branch of uda sources serves `data->>'metadata'`). The source has been
                // read, so the section now knows: editable only when the flag is true, as for an external one.
                let meta = value;
                if (typeof meta === "string") { try { meta = JSON.parse(meta); } catch { meta = null; } }
                return { ...acc, isEditable: meta?.isEditable === true };
            }
            if (attr === "metadata") {
                // Row-identity (real PK column, which can be any name) is resolved
                // server-side per-request (uda.controller.js's resolveIdAttribute),
                // not tracked here — the persisted metadata.columns[].isPrimaryKey
                // flag is only set when a PK is set *through the metadata UI*, so
                // an auto-detected pre-existing PK (e.g. a GIS source's ogc_fid)
                // would leave a client-cached column name null forever even on a
                // genuinely editable source (see external-source-editable-crud.md).
                return { ...acc, columns: value?.columns || [], isEditable: !!value?.isEditable };
            }
            if (attr === "config") {
                return {
                    ...acc,
                    columns: JSON.parse(value || "{}")?.attributes || [],
                };
            }
            return { ...acc, [attr]: value };
        }, {}),
        source_id,
        env,
        srcEnv: e,
        isDms: envs[e].isDms,
    };
};

// For DMS sources also fetch `row_type` (the row's type string; the plain `type`
// attribute serves data->>'type', the source KIND) — its instance segment is the
// canonical env/type slug. The display name is NOT reliable: nameToSlug(name)
// drifts from the instance whenever they differ ("Site Management — Tickets" →
// site_management__tickets vs instance sitemgmt_tickets), and a drifted env
// resolves NO source server-side (silent nulls on every later fetch).
const sourceAttributes = (envs, e) => [...envs[e].srcAttributes, ...(envs[e].isDms ? ["row_type"] : [])];

// Returns the source objects plus `categoriesById` (source_id → categories), which drives the
// lifecycle filter. Categories ride the same request (like `row_type`) but stay OUT of the source
// objects, because those are merged into the section's persisted externalSource.
const getSources = async ({ envs, falcor }) => {
    if (!envs || !Object.keys(envs).length) return { sources: [], categoriesById: {} };
    const categoriesById = {};

    const lenRes = await falcor.get(["uda", Object.keys(envs), "sources", "length"]);

    const sources = await Promise.all(
        Object.keys(envs).map(async (e) => {
            const len = get(lenRes, ["json", "uda", e, "sources", "length"]);
            if (!len) return [];

            const fetchAttributes = [...new Set([...sourceAttributes(envs, e), "categories"])];
            const r = await falcor.get(["uda", e, "sources", "byIndex", { from: 0, to: len - 1 }, fetchAttributes]);

            return range(0, len - 1).map((i) => {
                const valueGetter = (attr) => get(r, ["json", "uda", e, "sources", "byIndex", i, attr]);
                const source_id = get(r, ["json", "uda", e, "sources", "byIndex", i, "$__path", 4]);
                if (source_id != null) categoriesById[source_id] = parseCategories(valueGetter("categories"));
                return toSource({ envs, e, source_id, valueGetter });
            });
        })
    );

    return { sources: sources.flat(), categoriesById };
};

const isSourceId = (id) => id != null && id !== "" && !Number.isNaN(+id);

// The sources a section binds (its own and its joins) as [{id, envs}] for view mode, `envs` being where to look
// it up by id, in order. Normally its saved `srcEnv`. When that isn't one of this page's envs (a DMS source saved
// under a datasets pattern this page dedupes by dmsEnvId, or a since-renamed env), every page env of the same
// kind: the catalogue matched the source by id across all envs, and a DMS source's id lookup is by row id within
// the app, so it is found through any of the app's DMS envs. null when there is no env of that kind: the caller
// then loads the catalogue as edit mode does.
const boundSourcesOf = ({ externalSource, joinSources, envs }) => {
    const candidates = (src) => {
        if (envs[src?.srcEnv]) return [src.srcEnv];
        const isDms = src?.isDms ?? String(src?.srcEnv || src?.env || "").includes("+");
        return Object.keys(envs).filter((e) => !!envs[e].isDms === !!isDms);
    };
    const bound = [];
    if (isSourceId(externalSource?.source_id)) {
        const where = candidates(externalSource);
        if (!where.length) return null;
        bound.push({ id: externalSource.source_id, envs: where });
    }
    for (const j of Object.values(joinSources || {})) {
        // a join with nowhere to look is only left unnamed in the menu; nothing else reads it from `sources`
        const where = isSourceId(j?.source) ? candidates(j?.sourceInfo) : [];
        if (where.length) bound.push({ id: j.source, envs: where });
    }
    return bound;
};

// View mode: only the bound sources, by id, one request per env. The server's sources.byIndex is a $ref to
// sources.byId, so the attributes and the per-source read check are the ones the catalogue gets. Each source
// is taken from the first of its envs that returns it; one that comes back empty everywhere (deleted, or not
// readable) is left out, as the catalogue would leave it out. `source_id` keeps the section's own value (and
// type), so the menu's `key === activeSource` still matches.
const getBoundSources = async ({ envs, bound, falcor }) => {
    const idsByEnv = {};
    for (const b of bound) for (const e of b.envs) (idsByEnv[e] ??= new Set()).add(+b.id);
    const found = {}; // env → numeric id → valueGetter
    await Promise.all(Object.entries(idsByEnv).map(async ([e, ids]) => {
        const attrs = [...new Set(sourceAttributes(envs, e))];
        try {
            const r = await falcor.get(["uda", e, "sources", "byId", [...ids], attrs]);
            for (const id of ids) {
                const valueGetter = (attr) => get(r, ["json", "uda", e, "sources", "byId", id, attr]);
                if (attrs.some((a) => valueGetter(a) != null)) (found[e] ??= {})[id] = valueGetter;
            }
        } catch {
            // this env answers nothing; another candidate may
        }
    }));
    const out = [];
    const seen = new Set();
    for (const b of bound) {
        if (seen.has(+b.id)) continue;
        const e = b.envs.find((env) => found[env]?.[+b.id]);
        if (!e) continue;
        seen.add(+b.id);
        out.push(toSource({ envs, e, source_id: b.id, valueGetter: found[e][+b.id] }));
    }
    return out;
};

// The hidden-lifecycle set per env (patterns/datasets/utils/lifecycle.js): the library defaults
// plus the env's own `hidden_categories` delta. The per-pattern layer belongs to a datasets
// catalog and isn't reachable from the page editor. A DMS env has no settings of its own, so it
// takes the first external env's set, as its catalog does. Unreadable settings → the defaults.
const getHiddenSets = async ({ envs, falcor }) => {
    const external = Object.keys(envs).filter((e) => !envs[e].isDms);
    const byEnv = {};
    await Promise.all(external.map(async (e) => {
        try {
            const res = await falcor.get(["uda", e, "settings"]);
            const raw = get(res, ["json", "uda", e, "settings"]);
            byEnv[e] = resolveHiddenForPattern(typeof raw === "string" ? JSON.parse(raw || "{}") : (raw || {}), null);
        } catch {
            // keep the defaults below
        }
    }));
    const fallback = byEnv[external[0]] || resolveHiddenForPattern({}, null);
    return Object.fromEntries(Object.keys(envs).map((e) => [e, byEnv[e] || fallback]));
};

// Authoritative views per source (patterns/datasets/utils/authority.js), fetched in a separate
// request per env so a dms-server that predates the attribute can't fail the source list. Kept OUT
// of the source objects: those get merged into the section's persisted externalSource.
const getSourceAuthorities = async ({ sources, falcor }) => {
    const byEnv = {};
    for (const s of sources) {
        if (s?.srcEnv && s?.source_id != null) (byEnv[s.srcEnv] ??= []).push(+s.source_id);
    }
    const out = {};
    await Promise.all(Object.entries(byEnv).map(async ([env, ids]) => {
        try {
            const res = await falcor.get(["uda", env, "sources", "byId", ids, "authority"]);
            for (const id of ids) {
                const a = get(res, ["json", "uda", env, "sources", "byId", id, "authority"]);
                if (a) out[id] = a;
            }
        } catch {
            // older server or no permission: every source reads as undecided
        }
    }));
    return out;
};

const getViews = async ({ envs, sourceId, srcEnv, falcor }) => {
    if (!srcEnv || !sourceId) return [];

    const lenRes = await falcor.get(["uda", srcEnv, "sources", "byId", sourceId, "views", "length"]);

    const len = get(lenRes, ["json", "uda", srcEnv, "sources", "byId", sourceId, "views", "length"]);

    if (!len) return [];

    // For DMS sources also request `id` and `view_id` so we have a numeric ID
    // fallback when $__path isn't populated by the Falcor client.
    const isDms = envs[srcEnv]?.isDms;
    const viewAttrs = isDms
        ? [...new Set([...envs[srcEnv].viewAttributes, 'id', 'view_id'])]
        : envs[srcEnv].viewAttributes;

    const byIndexRes = await falcor.get(["uda", srcEnv, "sources", "byId", sourceId, "views", "byIndex", { from: 0, to: len - 1 }, viewAttrs]);

    const base = ["json", "uda", srcEnv, "sources", "byId", sourceId, "views", "byIndex"];
    return range(0, len - 1).map((i) => {
        const refId = get(byIndexRes, [...base, i, "$__path", 4]);
        const fetchedViewId = get(byIndexRes, [...base, i, "view_id"]);
        const fetchedId = get(byIndexRes, [...base, i, "id"]);
        const view_id = refId ?? (fetchedViewId != null ? +fetchedViewId : null) ?? (fetchedId != null ? +fetchedId : null);
        return {
            view_id,
            ...envs[srcEnv].viewAttributes.reduce(
                (acc, attr) => ({
                    ...acc,
                    [attr]: get(byIndexRes, [...base, i, attr]),
                }),
                {}
            ),
        };
    });
};

const DEFAULT_SOURCE_TYPES = ["external", "internal"];

// `loadCatalogue: false` (dataWrapper's View): fetch only the bound sources, for the column reconciliation and
// the view-mode menu's names; no catalogue, settings, authorities or version lists, which only the edit-mode
// pickers read (datawrapper-view-bound-source-only.md).
export function useDataSource({ state, setState, sourceTypes = DEFAULT_SOURCE_TYPES, loadCatalogue = true }) {
    const { app, type, falcor, datasources } = useContext(CMSContext) || {};
    const { format } = useContext(PageContext) || {};

    const { join } = state;
    const isJoinPresent = calculateIsJoinPresent(join);
    const [sources, setSources] = useState([]);
    const [views, setViews] = useState([]);
    // source_id → authority record ({views}); see getSourceAuthorities
    const [authorityBySource, setAuthorityBySource] = useState({});
    // source_id → the hidden lifecycle it sits in ('Archive', …); absent = shown in the picker
    const [hiddenLifecycleBySource, setHiddenLifecycleBySource] = useState({});
    // The author's explicit "show hidden datasets" switch (Dataset › Source)
    const [includeHiddenSources, setIncludeHiddenSources] = useState(false);
    // Set when the AUTHOR picks a source, consumed once that source's views load: preselect its
    // single authoritative view. Never fires on load, so existing bindings are left alone.
    const pendingAuthorityPreselect = useRef(null);
    const [joinViewsByAlias, setJoinViewsByAlias] = useState({});
    const sourceId = (state?.externalSource?.source_id);
    const viewId = (state?.externalSource?.view_id);
    const joinSources = join?.sources ?? EMPTY_JOIN_SOURCES;

    const sectionColumns = useMemo(
        () =>
            (
                (format?.registerFormats || []).find((f) =>
                    f.type.includes("component") || f.type.includes("cms-section")
                )?.attributes || []
            ).map((a) => ({ ...a, name: a.name || a.key })),
        [format]
    );

    const pageColumns = useMemo(
        () => (format?.attributes || []).map((a) => ({ ...a, name: a.name || a.key })),
        [format]
    );

    const envs = useMemo(
        () => {
            if (!datasources?.length) return {};

            return datasources
                .filter(ds => sourceTypes.includes(ds.type))
                .reduce((acc, ds) => {
                    acc[ds.env] = {
                        label: ds.label,
                        isDms: ds.isDms || false,
                        baseUrl: ds.baseUrl,
                        srcAttributes: ds.srcAttributes,
                        viewAttributes: ds.viewAttributes,
                    };
                    return acc;
                }, {});
        },
        [datasources, sourceTypes]
    );

    // =================================================================================================================
    // ================================================ load sources ===================================================
    // =================================================================================================================

    const envsKeyCount = Object.keys(envs).length;
    // view mode: what to fetch (null = fall back to the catalogue); a change refetches
    const bound = useMemo(
        () => loadCatalogue ? null : boundSourcesOf({ externalSource: state?.externalSource, joinSources, envs }),
        [loadCatalogue, state?.externalSource?.source_id, state?.externalSource?.srcEnv, state?.externalSource?.isDms, joinSources, envs]
    );
    const boundKey = loadCatalogue ? "" : JSON.stringify(bound);
    useEffect(() => {
        if (!envsKeyCount) return;
        const timeoutId = setTimeout(() => {
            // Refresh the bound source's fields (columns, isEditable, env, …) in the section's state
            const reconcile = (data) => {
                const existing = data.find((d) => +d.source_id === +sourceId);

                // Editable was switched on or off since the section was saved: only the flag moves, so nothing
                // that keys a fetch changes with it
                if (existing && sourceIsEditable(existing) !== sourceIsEditable(state?.externalSource)
                    && isEqual(existing.columns, state?.externalSource?.columns) && !isJoinPresent) {
                    setState((draft) => {
                        if (draft?.externalSource) draft.externalSource.isEditable = existing.isEditable;
                    });
                }
                if (existing && (!isEqual(existing.columns, state?.externalSource?.columns) || isJoinPresent) ) {
                    // Include baseUrl from envs when updating externalSource
                    const baseUrl = envs[existing.srcEnv]?.baseUrl || '';
                    setState((draft) => {
                        if (!draft) return;
                        //If we have a join, we want to append all the columns from the joined source into
                        //externalSource.columns. So they show up in the "ColumnManager"
                        //We make sure there are no duplicates, and we add `source_id` to all of them

                        if(isJoinPresent){
                            //Gather all the columns from all our joined sources
                            const joinColumns = Object.values(draft.join.sources)
                              .filter((jSource) => !!jSource.sourceInfo)
                              .map((jSource) =>
                                jSource?.sourceInfo?.columns?.map((jSourceCol) => ({
                                  ...jSourceCol,
                                  source_id: jSource.source,
                                })),
                              )
                              .flat();

                            //Filter out columns that have a source_id that differs from the main source_id
                            //Those get added back in via `joinColumns`
                            const sourceCols = draft?.[EXTERNAL_SOURCE_KEY]?.columns
                              .filter((sCol) => !sCol.source_id || sCol.source_id === draft[EXTERNAL_SOURCE_KEY].source_id)
                              .map((sCol) => ({
                                ...sCol,
                                source_id: draft?.[EXTERNAL_SOURCE_KEY]?.source_id,
                              }));
                            const allCols = [...sourceCols, ...joinColumns];
                            draft[EXTERNAL_SOURCE_KEY] = { ...draft[EXTERNAL_SOURCE_KEY], ...existing, baseUrl, columns: allCols };
                        } else {
                            //Default behavior with no Joins/Unions
                            draft.externalSource = { ...draft?.externalSource, ...existing, baseUrl };
                        }
                    });
                }
            };

            if (bound) {
                if (!bound.length) return setSources([]);
                getBoundSources({ envs, bound, falcor }).then((data) => {
                    setSources(data);
                    reconcile(data);
                });
                return;
            }

            Promise.all([getSources({ envs, falcor }), getHiddenSets({ envs, falcor })]).then(([{ sources: data, categoriesById }, hiddenSets]) => {
                setSources(data);
                getSourceAuthorities({ sources: data, falcor }).then(setAuthorityBySource);
                const lifecycles = {};
                for (const s of data) {
                    const lc = hiddenLifecycleOf({ categories: categoriesById[s.source_id] }, hiddenSets[s.srcEnv]);
                    if (lc) lifecycles[s.source_id] = lc;
                }
                setHiddenLifecycleBySource(lifecycles);
                reconcile(data);
            })
        }, 300);

        return () => clearTimeout(timeoutId);
    }, [envsKeyCount, boundKey]);

    // =================================================================================================================
    // ================================================ load views =====================================================
    // =================================================================================================================

    useEffect(() => {
        if (!loadCatalogue) return; // versions are for the edit-mode Version picker only
        const timeoutId = setTimeout(() => {
            // some old component have deprecated srcEnv (app+siteType), so always send updated value.
            const srcEnv = sources.find((d) => +d.source_id === +sourceId)?.srcEnv;
            getViews({envs, sourceId, srcEnv, falcor})
                .then((data) => {
                    setViews(data);
                    // The author just chose this source: preselect its single authoritative view.
                    if (pendingAuthorityPreselect.current != null && +pendingAuthorityPreselect.current === +sourceId) {
                        pendingAuthorityPreselect.current = null;
                        const authViewId = singleAuthoritativeViewId(authorityBySource[+sourceId]);
                        const view = authViewId != null && data.find((v) => +v.view_id === +authViewId);
                        if (view) {
                            setState((draft) => {
                                if (!draft?.[EXTERNAL_SOURCE_KEY] || draft[EXTERNAL_SOURCE_KEY].view_id) return;
                                draft[EXTERNAL_SOURCE_KEY] = {
                                    ...draft[EXTERNAL_SOURCE_KEY],
                                    view_id: view.view_id,
                                    view_name: view.version || view.name,
                                    updated_at: view._modified_timestamp || view.updated_at,
                                };
                            });
                        }
                    }
                })
        }, 300);

        return () => clearTimeout(timeoutId);
    }, [sourceId, sources]);

    useEffect(() => {
        if (!loadCatalogue) return;
        const timeoutId = setTimeout(() => {
            Object.keys(joinSources).forEach(alias => {
                if (alias === 'ds') return;
                const joinSourceId = joinSources[alias].source;
                const srcEnv = sources.find((d) => +d.source_id === +joinSourceId)?.srcEnv;
                if (!srcEnv) return;
                
                getViews({envs, sourceId: joinSourceId, srcEnv, falcor})
                    .then((data) => {
                        setJoinViewsByAlias(prev => ({ ...prev, [alias]: data }));
                    });
            });
        }, 300);

        return () => clearTimeout(timeoutId);
    }, [joinSources, sources]);

    // =================================================================================================================
    // ================================================ handlers =======================================================
    // =================================================================================================================

    const onSourceChange = useCallback(
        (sourceId) => {
            const match = sources.find((s) => +s.source_id === +sourceId);
            setState((draft) => {
                if (!match && typeof sourceId === "string" && sourceId.includes("+")) {
                    draft.columns = [];
                    const sourceType = sourceId.endsWith("|component")
                        ? "sections"
                        : "pages";

                    // Get baseUrl for internal sources
                    const internalBaseUrl = datasources?.find(ds => ds.type === 'internal')?.baseUrl || '/cenrep';

                    draft.externalSource = {
                        isDms: true,
                        app,
                        type: sourceType === "pages"
                            ? `${type}|page`
                            : `${type}|component`,
                        name: sourceType,
                        columns:
                            sourceType === "pages" ? pageColumns : sectionColumns,
                        env: sourceId,
                        view_id: "",
                        source_id: sourceId,
                        baseUrl: internalBaseUrl,
                    };
                } else if (match) {
                    // Get baseUrl from the matched source's environment
                    const newColumns = match.columns;
                    const newColumnsNames = newColumns.map(c => c.name);
                    // Keep only columns that exist in the new source.
                    draft.columns = (draft.columns || [])
                        .filter(c => newColumnsNames.includes(c.name))
                        .map(c => ({...c, ...newColumns.find(newC => newC.name === c.name)}));
                    const baseUrl = envs[match.srcEnv]?.baseUrl || '';
                    // isDms match.type is already the instance slug (getSources); the
                    // display-name slug is a drift-prone legacy fallback only
                    const sourceType = (match.isDms && match.type) ? match.type
                        : match.name ? nameToSlug(match.name) : draft[EXTERNAL_SOURCE_KEY]?.type;
                    draft[EXTERNAL_SOURCE_KEY] = { ...match, baseUrl, type: sourceType };
                }
            });
            if (match) pendingAuthorityPreselect.current = match.source_id;
        },
        [sources, app, type, pageColumns, sectionColumns, setState, datasources, envs]
    );

    const onViewChange = useCallback(
        (viewId) => {
            const view = views.find((v) => +v.view_id === +viewId);
            if (!view) return;

            const { view_id, name, version, updated_at, _modified_timestamp } = view;

            setState((draft) => {
                draft[EXTERNAL_SOURCE_KEY] = {
                    ...draft[EXTERNAL_SOURCE_KEY],
                    view_id,
                    view_name: version || name,
                    updated_at: _modified_timestamp || updated_at,
                };
            });
        },
        [views, setState]
    );
    const addJoinSource = useCallback(() => {
        setState(draft => {
            if (!draft.join) draft.join = { sources: {} };

            const existingAliases = Object.keys(draft.join.sources);
            let nextNum = 1;
            while (existingAliases.includes(`table${nextNum}`)) {
                nextNum++;
            }
            const nextAlias = `table${nextNum}`;
            draft.join.sources[nextAlias] = {...DEFAULT_SOURCE_JOIN};
        });
    }, [setState]);

    const onJoinSourceChange = useCallback(
        (alias, newJoinSourceId) => {
            const newJoinMatch = sources.find((s) => +s.source_id === +newJoinSourceId);
            const previousJoinSourceId = join?.sources[alias]?.source;
            if (newJoinMatch) {
                setState((draft) => {
                    const baseUrl = envs[newJoinMatch.srcEnv]?.baseUrl || "";
                    const sourceType = (newJoinMatch.isDms && newJoinMatch.type) ? newJoinMatch.type
                        : newJoinMatch.name ? nameToSlug(newJoinMatch.name) : draft.join.sources[alias].sourceInfo?.type;

                    draft.join.sources[alias].sourceInfo = { ...newJoinMatch, baseUrl, type: sourceType };
                    draft.join.sources[alias].source = newJoinSourceId;
                    draft.join.sources[alias].view = null;

                    draft[EXTERNAL_SOURCE_KEY].columns = SchemaManager.updateColumnsForJoinSource(
                        draft[EXTERNAL_SOURCE_KEY].columns,
                        newJoinMatch,
                        newJoinSourceId,
                        previousJoinSourceId
                    );
                });
            }
        },
        [sources, setState, envs]
    );

    const onJoinViewChange = useCallback(
        (alias, viewId) => {
            const selectedView = joinViewsByAlias[alias].find(jView => jView.view_id === viewId);
            setState((draft) => {
                draft.join.sources[alias].view = viewId;
                draft.join.sources[alias].sourceInfo.view_id = viewId;
            });
        },
        [joinViewsByAlias, setState]
    );

    const onMergeStrategyChange = useCallback(
      (alias, mergeStrategy) => {
        setState((draft) => {
          set(draft.join.sources[alias], "mergeStrategy", mergeStrategy);
          if (mergeStrategy !== "join") {
            draft.join.sources[alias].joinColumns = [];
            draft.join.sources[alias].type = null;
          }
        });
      },
      [setState],
    );

    const onJoinColumnsChange = useCallback((alias, joinVal) => {
        setState(draft => {
            if (!draft.join) draft.join = { sources: {} };
            if (!draft.join.sources[alias]) {
                draft.join.sources[alias] = {
                    source: null,
                    view: null,
                    sourceInfo: {},
                    joinColumns: []
                };
            } else if (!draft.join.sources[alias].joinColumns) {
                draft.join.sources[alias].joinColumns = [];
            }
            draft.join.sources[alias].joinColumns = joinVal;
        });
    }, [setState])

    const onJoinChange = useCallback(
        (alias, path, joinVal) => {
            console.log("join change callback, alias::", alias, "path::", path, "val::", joinVal);
            if(path === "source"){
                onJoinSourceChange(alias, joinVal);
            } else if (path === "view"){
                onJoinViewChange(alias, joinVal);
            } else if (path === "type" || path === "filters") {
                // "filters": the join's own conditions ("Only rows where…", sectionMenu)
                setState(draft => {
                    set(draft.join.sources[alias], path, joinVal);
                })
            } else if (path === "mergeStrategy") {
                onMergeStrategyChange(alias, joinVal);
            } else if (path === "joinColumns") {
                onJoinColumnsChange(alias, joinVal);
            }
        },
        [onJoinSourceChange, onJoinViewChange, onMergeStrategyChange, onJoinColumnsChange, setState]
    );

    // Sources in a hidden lifecycle (Archive, Sandbox, …) are left out unless the author asks for
    // them. One the section already binds, as its source or a join, stays listed (marked with its
    // lifecycle) so the menu still shows the current value.
    const boundSourceIds = useMemo(
        () => new Set([sourceId, ...Object.values(joinSources).map((j) => j?.source)]
            .filter((id) => id != null && id !== "").map(String)),
        [sourceId, joinSources]
    );
    const hiddenSourceCount = useMemo(
        () => sources.filter((s) => hiddenLifecycleBySource[s.source_id]).length,
        [sources, hiddenLifecycleBySource]
    );

    const sourceOptions = useMemo(() => [
        {key: `${app}+${type}|page`, label: `${type} (pages)`},
        {key: `${app}+${type}|component`, label: `${type} (sections)`},
        ...sources
            .filter(({source_id}) => includeHiddenSources || !hiddenLifecycleBySource[source_id] || boundSourceIds.has(String(source_id)))
            .map(({source_id, name, srcEnv}) => {
                const envLabel = srcEnv?.includes('+')
                    ? srcEnv.split('+')[1]
                    : envs[srcEnv]?.label;
                const lifecycle = hiddenLifecycleBySource[source_id];
                return {key: source_id, label: `${name}${envLabel ? ` [${envLabel}]` : ''}${lifecycle ? ` · ${lifecycle}` : ''}`};
            })
    ], [sources, app, type, envs, includeHiddenSources, hiddenLifecycleBySource, boundSourceIds]);

    // Authoritative views sort first and carry a ★ marker; everything stays selectable.
    const viewOptions = useMemo(
        () => {
            const authority = authorityBySource[+sourceId];
            return sortAuthoritativeFirst(authority, views, (v) => v.view_id)
                .map(({view_id, name, version}) => ({
                    key: view_id,
                    label: `${name || version || view_id}${authorityMarker(authority, view_id)}`,
                }));
        },
        [views, authorityBySource, sourceId]
    );

    const joinViewOptionsByAlias = useMemo(() => {
        const result = {};
        Object.keys(joinViewsByAlias).forEach(alias => {
            const authority = authorityBySource[+joinSources[alias]?.source];
            result[alias] = sortAuthoritativeFirst(authority, joinViewsByAlias[alias], (v) => v.view_id)
                .map(({view_id, name, version}) => ({key: view_id, label: `${name || version || view_id}${authorityMarker(authority, view_id)}`}));
        });
        return result;
    }, [joinViewsByAlias, authorityBySource, joinSources]);
    const removeJoinSource = useCallback(
        (alias) => {
            setState((draft) => {
                if (!draft.join || !draft.join.sources[alias]) return;

                const sourceIdToRemove = draft.join.sources[alias].source;
                delete draft.join.sources[alias];

                // Cleanup associated columns
                if (draft[EXTERNAL_SOURCE_KEY] && draft[EXTERNAL_SOURCE_KEY].columns) {
                    draft[EXTERNAL_SOURCE_KEY].columns = draft[EXTERNAL_SOURCE_KEY].columns.filter(
                        (col) => !col.source_id || col.source_id !== sourceIdToRemove
                    );
                }
            });
        },
        [setState]
    );
 
    return useMemo(() => ({
        activeSource: sourceId,
        activeView: viewId,
        sources: sourceOptions,
        hiddenSourceCount,
        includeHiddenSources,
        setIncludeHiddenSources,
        views: viewOptions,
        isJoinPresent,
        activeJoinViewsByAlias: joinViewOptionsByAlias,
        onSourceChange,
        onViewChange,
        onJoinChange,
        addJoinSource,
        removeJoinSource
    }), [sourceId, viewId, sourceOptions, hiddenSourceCount, includeHiddenSources, viewOptions, joinViewOptionsByAlias, onSourceChange, onViewChange, onJoinChange, addJoinSource, removeJoinSource]);
}
