import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useLocation, useNavigate } from "react-router";
import { get, set, isEqual } from "lodash-es";
import mapboxgl from "maplibre-gl";

import { CMSContext } from "../../../../dms/packages/dms/src";
import { MapEditorContext } from "../../../../plugins/mapeditor/context";
import { PageContext } from "../../../../dms/packages/dms/src/patterns/page/context";
import { fetchBoundsForFilter } from "../../../../plugins/mapeditor/MapEditor/stateUtils";
import { nameToSlug } from "../../../../dms/packages/dms/src/utils/type-utils";
import { convertToUrlParams } from "../../../../dms/packages/dms/src/patterns/page/pages/_utils";

import {
  srcAttr,
  SHAPEFILE_LAYER_KEY,
  INTERNAL_ROUTES_VIEW_ID,
  INTERNAL_ROUTES_TYPE,
  PAGE_FILTER_KEY,
  INTERNAL_ROUTES_SOURCE_ID,
  CREATION_MODES,
  DEFAULT_CREATION_MODE,
  DEFAULT_ROUTING_YEAR,
} from "./constants";
import { defaultTagsForUser } from "../RouteTagBrowserModal/tagCategories";
import { useMapTmcHandler } from "./hooks/useMapTmcHandler";
import { useMapMarkerHandler } from "./hooks/useMapMarkerHandler";
import { useMapHoverHandler } from "./hooks/useMapHoverHandler";
import { useRouteData } from "./hooks/useRouteData";
import { RouteEditor } from "./components/RouteEditor";
import { SaveRouteModal } from "./components/SaveRouteModal";
import { RouteIdentityPanel } from "./components/RouteIdentityPanel";
import { ModeHintPill } from "./components/ModeHintPill";
import { NewRouteConfirmModal } from "./components/NewRouteConfirmModal";
import RouteTagBrowserModal from "../RouteTagBrowserModal/RouteTagBrowserModal";
import { buildRouteCatalogSource } from "../RouteTagBrowserModal/routeCatalogSource";

const INITIAL_MODAL_STATE = {
  open: false,
  name: "",
  description: "",
  tags: [],
  id: null,
};

// What the editor held at the last load or save — "New route" compares against it to decide whether
// it must ask before discarding (route-creation-start-new-route.md, decision B). `tags: null` marks a
// brand-new route, whose seeded default tags aren't the user's own work.
const EMPTY_SNAPSHOT = { tmc_array: [], name: "", description: "", tags: null };

const Comp = ({ state, setState, map }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [routesSource, setRoutesSource] = useState({});
  const [modalState, setModalState] = useState(INITIAL_MODAL_STATE);
  const [savedSnapshot, setSavedSnapshot] = useState(EMPTY_SNAPSHOT);
  // The action waiting on the unsaved-changes confirm: { kind: "new" } or { kind: "open", id, name }.
  const [confirmAction, setConfirmAction] = useState(null);
  const [routePickerOpen, setRoutePickerOpen] = useState(false);
  // Shown in the identity panel after "Save & start new", so the save is visibly confirmed even
  // though the editor has already moved on to a blank route.
  const [lastSavedName, setLastSavedName] = useState(null);
  const mctx = React.useContext(MapEditorContext);
  const cctx = React.useContext(CMSContext);
  const pContext = React.useContext(PageContext) || {};
  const { apiUpdate, apiLoad, pageState: { app, filters: pageFilters } } = pContext;
  // No ReportRouteList here to borrow a picker source from (route-picker-outside-reports.md).
  const routeCatalogSource = useMemo(() => buildRouteCatalogSource(app), [app]);
  const ctx = mctx?.falcor ? mctx : cctx;
  const { falcor, pgEnv } = ctx;
  // Always from CMSContext directly (not `ctx`, which prefers MapEditorContext when embedded in
  // the map editor and may not carry `user`) — the real, server-verified `{id, groups}` used to
  // default a brand-new route's tags (routes-reports-users-mesh.md, Workstream D).
  const { user } = cctx || {};

  const INTERNAL_DATASETS_KEY = `${app}+datasets`;

  const { pluginDataPath, symbologyLayerPath, symbPath, pathBase } = useMemo(() => {
    if (state.symbologies) {
      const symbName = Object.keys(state.symbologies)[0];
      const pBase = `symbologies['${symbName}']`;
      return {
        pathBase: pBase,
        pluginDataPath: `${pBase}.symbology.pluginData.routecreation`,
        symbologyLayerPath: `${pBase}.symbology.layers`,
        symbPath: `${pBase}.symbology`,
      };
    }
    return {
      pathBase: "",
      pluginDataPath: `symbology.pluginData.routecreation`,
      symbologyLayerPath: `symbology.layers`,
      symbPath: `symbology`,
    };
  }, [state.symbologies]);

  const { tmc_array, view_id, searchInputTmc, hoveredTmc } = useMemo(() => {
    const shapefileLayerId = get(state, `${pluginDataPath}['active-layers'][${SHAPEFILE_LAYER_KEY}]`);
    return {
      tmc_array: get(state, `${pluginDataPath}['tmc_array']`, []),
      view_id: get(state, `${symbologyLayerPath}['${shapefileLayerId}']['view_id']`, null),
      searchInputTmc: get(state, `${pluginDataPath}['search_input_tmc']`, ""),
      hoveredTmc: get(state, `${pluginDataPath}['hovered_tmc']`, null),
    };
  }, [pluginDataPath, symbologyLayerPath, state]);
  const { tmcData } = useRouteData(state, pluginDataPath, view_id, tmc_array, pgEnv);
  // Shared by both RouteEditor's own total and RouteIdentityPanel's meta line - one calc,
  // not two independently-drifting reduces over the same tmcData.
  const totalMiles = useMemo(() => tmcData.reduce((acc, curr) => acc + curr.miles, 0), [tmcData]);

  const [creationMode, setCreationModeState] = useState(DEFAULT_CREATION_MODE);
  const isMarkerMode = creationMode === CREATION_MODES.MARKERS;

  const { markerCount, removeLastMarker, clearAllMarkers, isResolving } = useMapMarkerHandler(
    map, setState, pluginDataPath, isMarkerMode, DEFAULT_ROUTING_YEAR
  );
  const { toggleTmc, removeLastTmc, clearAllTmc } = useMapTmcHandler(
    map, state, setState, pluginDataPath, symbPath, !isMarkerMode
  );
  // "Clear all" resets everything regardless of which mode is active - previously it
  // ran only whichever of clearAllTmc/clearAllMarkers matched the CURRENT mode, so
  // e.g. clicking it in TMC Click mode never touched marker-mode state (2026-09-03
  // user report: "Whenever i click clear all, it should clear them, regardless of
  // mode").
  const clearAll = useCallback(() => {
    clearAllTmc();
    clearAllMarkers();
  }, [clearAllTmc, clearAllMarkers]);
  const { setHoveredTmc } = useMapHoverHandler(map, state, setState, pluginDataPath);

  // Tracks whether the currently-typed 9-char searchInputTmc resolved to a real
  // geometry (see the searchInputTmc effect below) - gates the search box's "Add"
  // action so typos/nonexistent TMCs can't be added the way a map click never could.
  const [searchTmcValid, setSearchTmcValid] = useState(false);

  const setCreationMode = useCallback((mode) => {
    if (mode === creationMode) return;
    // Switching modes clears both in-progress selections, matching the old tool's
    // setCreationMode (RouteCreationLayer.jsx:63-87) - no stale bleed-over between modes.
    // (State updater functions must stay pure - side effects belong here, in the event
    // handler, not nested inside setCreationModeState's callback.)
    clearAllMarkers();
    setState((draft) => set(draft, `${pluginDataPath}['tmc_array']`, []));
    setCreationModeState(mode);
  }, [creationMode, clearAllMarkers, setState, pluginDataPath]);

  const removeTmc = useCallback((tmc) => {
    setState((draft) => {
      const currentTmcArray = get(draft, `${pluginDataPath}['tmc_array']`, []);
      set(draft, `${pluginDataPath}['tmc_array']`, currentTmcArray.filter((d) => d !== tmc));
    });
  }, [pluginDataPath, setState]);

  const setGeoBounds = async (filter) => {
    const newExtent = await fetchBoundsForFilter(
      get(state, pathBase, state),
      falcor,
      pgEnv,
      filter
    );
    const parsedExtent = typeof newExtent === "string" ? JSON.parse(newExtent) : newExtent;
    const coordinates = parsedExtent?.coordinates[0];
    if (coordinates) {
      const mapGeom = coordinates.reduce(
        (bounds, coord) => bounds.extend(coord),
        new mapboxgl.LngLatBounds(coordinates[0], coordinates[0])
      );
      setState((draft) => {
        set(draft, `${symbPath}.zoomToFilterBounds`, [mapGeom["_sw"], mapGeom["_ne"]]);
      });
    }
    return Boolean(coordinates);
  };

  useEffect(() => {
    let cancelled = false;
    if (searchInputTmc?.length === 9) {
      setGeoBounds([{ display_name: "tmc", column_name: "tmc", values: [searchInputTmc], zoomToFilterBounds: true }])
        .then((found) => {
          if (!cancelled) setSearchTmcValid(found);
        });
    } else {
      setSearchTmcValid(false);
      setState((draft) => set(draft, `${symbPath}.zoomToFilterBounds`, []));
    }
    return () => { cancelled = true; };
  }, [searchInputTmc]);

  const addTmcFromSearch = useCallback(() => {
    if (searchInputTmc?.length !== 9 || !searchTmcValid) return;
    toggleTmc(searchInputTmc);
    setState((draft) => set(draft, `${pluginDataPath}['search_input_tmc']`, ""));
  }, [searchInputTmc, searchTmcValid, toggleTmc, setState, pluginDataPath]);

  // "New route" (#2226253): back to an empty, unsaved route without leaving the page. Dropping
  // `route_id` from the URL is enough for the page filter — its stored default is empty, so
  // `routeIdFilterValue` clears — but nothing below re-runs on that, so the editor state is reset
  // here. The map view and creation mode are kept: the next route is usually next to this one.
  const resetToNewRoute = () => {
    clearAll();
    setState((draft) => set(draft, `${pluginDataPath}['search_input_tmc']`, ""));
    // Seeded here rather than by the default-tags effect below, which only re-runs when the route
    // id changes — and "New route" on an unsaved route has no id to clear.
    setModalState({ ...INITIAL_MODAL_STATE, tags: user?.id ? defaultTagsForUser(user) : [] });
    seededDefaultTagsRef.current = Boolean(user?.id);
    setSavedSnapshot(EMPTY_SNAPSHOT);
    setConfirmAction(null);
    if (routeIdFilterValue) navigate(location.pathname);
  };

  // "Open a route…": load a saved route into the editor. Clears the current one first so nothing
  // (markers, the search box, a "saved" note) carries over; the route-load effect below fills the
  // editor once `route_id` changes.
  const openRoute = (id) => {
    setConfirmAction(null);
    if (String(id) === String(routeIdFilterValue)) return;
    clearAll();
    setState((draft) => set(draft, `${pluginDataPath}['search_input_tmc']`, ""));
    setLastSavedName(null);
    navigate(`${location.pathname}?${convertToUrlParams({ [PAGE_FILTER_KEY]: [id] })}`);
  };

  const addItem = async ({ startNew = false } = {}) => {
    const { open, ...rest } = modalState;
    const sourceType = routesSource.type || (routesSource.name ? nameToSlug(routesSource.name) : undefined);

    const now = new Date();
    const formattedTimestamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}.${String(now.getMilliseconds()).padStart(3, '0')} ${now.toString().match(/([+-]\d{4})/)?.[1] || "+0000"}`;

    const payload = {
      ...rest,
      // A route is a geometry, not a time window — the report's route instance
      // owns the dates (see the "route dates are dead weight" gap writeup in
      // client-request-to-report-skill.md). metadata carries no other field, so
      // this always writes "{}", matching route_build.py's CLI equivalent exactly.
      metadata: JSON.stringify({}),
      tmc_array: JSON.stringify(tmc_array || []),
      tags: JSON.stringify(modalState.tags || []),
      updated_at: formattedTimestamp,
      ...(!modalState.id && { created_at: formattedTimestamp }),
    };

    const res = await apiUpdate({
      data: payload,
      config: { format: { ...routesSource, type: `${sourceType}|${INTERNAL_ROUTES_VIEW_ID}:data` } },
    });
    if (res) {
      if (startNew) {
        setLastSavedName(modalState.name || `Route ${res.id}`);
        resetToNewRoute();
        return;
      }
      setSavedSnapshot({ tmc_array: tmc_array || [], name: modalState.name || "", description: modalState.description || "", tags: modalState.tags || [] });
      const routeFilter = { ...pageFilters.find(({ searchKey }) => searchKey === PAGE_FILTER_KEY) };
      routeFilter.values = [res.id];
      const url = `?${convertToUrlParams({ [routeFilter.searchKey]: [res.id] })}`;
      setModalState((prev) => ({ ...prev, open: false }))
      navigate(url);
    } else {
      setModalState((prev) => ({ ...prev, open: false }))
    }
  };

  useEffect(() => {
    const sourcePath = ["uda", INTERNAL_DATASETS_KEY, "sources", "byId", [INTERNAL_ROUTES_SOURCE_ID], srcAttr];
    falcor.get(sourcePath).then((r) => {
      const valueGetter = (attr) => get(r, ["json", "uda", INTERNAL_DATASETS_KEY, "sources", "byId", INTERNAL_ROUTES_SOURCE_ID, attr]);
      const appName = valueGetter("app");
      const name = valueGetter("name");
      const routeSource = {
        ...srcAttr.reduce((acc, attr) => ({ ...acc, [attr]: valueGetter(attr) }), {}),
        env: name ? `${appName}+${nameToSlug(name)}` : INTERNAL_DATASETS_KEY,
        isDms: true,
      };
      setRoutesSource(routeSource);
    });
  }, []);

  const routeIdFilterValue = useMemo(() => {
    return pageFilters?.find((pFilter) => pFilter.searchKey === PAGE_FILTER_KEY)?.values?.[0];
  }, [pageFilters]);

  useEffect(() => {
    // A late response must not refill the editor after "New route" has already cleared it.
    let cancelled = false;
    if (routeIdFilterValue) {
      const NAME_COL = "data->>'name' as name";
      const DESC_COL = "data->>'description' as description";
      const TMC_COL = "data->>'tmc_array' as tmc_array";
      const TAGS_COL = "data->>'tags' as tags";
      const loadRouteDataPath = [
        "uda",
        `${app}+${INTERNAL_ROUTES_TYPE}`,
        "viewsById",
        INTERNAL_ROUTES_VIEW_ID,
        "dataById",
        [routeIdFilterValue],
        [NAME_COL, DESC_COL, TMC_COL, TAGS_COL],
      ];

      falcor.get(loadRouteDataPath).then((res) => {
        const curRouteFromApi = get(res, ["json", ...loadRouteDataPath.slice(0, -1)]);
        if (cancelled || !curRouteFromApi) return;
        const curRouteTmcArray = JSON.parse(curRouteFromApi[TMC_COL]);
        const curRouteTags = curRouteFromApi[TAGS_COL] ? JSON.parse(curRouteFromApi[TAGS_COL]) : [];

        setState((draft) => set(draft, `${pluginDataPath}['tmc_array']`, curRouteTmcArray));
        setModalState((prev) => ({
          ...prev,
          name: curRouteFromApi[NAME_COL],
          description: curRouteFromApi[DESC_COL],
          tags: curRouteTags,
          id: routeIdFilterValue,
        }));
        setSavedSnapshot({
          tmc_array: curRouteTmcArray,
          name: curRouteFromApi[NAME_COL] || "",
          description: curRouteFromApi[DESC_COL] || "",
          tags: curRouteTags,
        });
        const geographyFilter = [{ display_name: "tmc", column_name: "tmc", values: curRouteTmcArray, zoomToFilterBounds: true }];
        setGeoBounds(geographyFilter);
      });
    }
    return () => { cancelled = true; };
  }, [routeIdFilterValue]);

  // Default a brand-new route's tags to the author's own user tag + their real login-group
  // tags (routes-reports-users-mesh.md, Workstream D) — mirrors ReportRouteList/useReportRow.js's
  // report-side auto-tagging. Only fires in "new route" mode (no `routeIdFilterValue` — editing
  // an existing route loads its REAL tags via the effect above instead) and only once per new-route
  // session (`seededDefaultTagsRef`), so removing every default tag afterward sticks rather than
  // snapping back on the next render. Waits for `user` to resolve rather than seeding an empty
  // default; the guard resets whenever `routeIdFilterValue` becomes truthy so a later "start a
  // fresh route" (id clears again) reseeds correctly.
  const seededDefaultTagsRef = useRef(false);
  useEffect(() => {
    if (routeIdFilterValue) {
      seededDefaultTagsRef.current = false;
      return;
    }
    if (seededDefaultTagsRef.current || !user?.id) return;
    seededDefaultTagsRef.current = true;
    setModalState((prev) => (prev.tags?.length ? prev : { ...prev, tags: defaultTagsForUser(user) }));
  }, [routeIdFilterValue, user]);

  const isDirty =
    !isEqual(tmc_array || [], savedSnapshot.tmc_array) ||
    (modalState.name || "") !== savedSnapshot.name ||
    (modalState.description || "") !== savedSnapshot.description ||
    (savedSnapshot.tags !== null && !isEqual(modalState.tags || [], savedSnapshot.tags));
  const requestNewRoute = () => (isDirty ? setConfirmAction({ kind: "new" }) : resetToNewRoute());
  const requestOpenRoute = (route) => {
    setRoutePickerOpen(false);
    if (!route?.id) return;
    if (isDirty) setConfirmAction({ kind: "open", id: route.id, name: route.name });
    else openRoute(route.id);
  };
  const isOpenConfirm = confirmAction?.kind === "open";

  // The "saved" note stays only until the next route has something on it.
  useEffect(() => {
    if (tmc_array?.length) setLastSavedName(null);
  }, [tmc_array?.length]);

  return (
    <>
      <RouteIdentityPanel
        name={modalState.name}
        tags={modalState.tags}
        onTagsChange={(tags) => setModalState((prev) => ({ ...prev, tags }))}
        user={user}
        tmcCount={tmc_array?.length || 0}
        totalMiles={totalMiles}
        routeId={routeIdFilterValue}
        isEditingRoute={Boolean(routeIdFilterValue)}
        networkYear={DEFAULT_ROUTING_YEAR}
        showNewRoute={Boolean(routeIdFilterValue) || (tmc_array?.length || 0) > 0}
        onNewRoute={requestNewRoute}
        onOpenRoute={() => setRoutePickerOpen(true)}
        lastSavedName={lastSavedName}
      />
      <RouteEditor
        tmc_array={tmc_array}
        tmcData={tmcData}
        totalMiles={totalMiles}
        searchInputTmc={searchInputTmc}
        setSearchInput={(val) => setState((draft) => set(draft, `${pluginDataPath}['search_input_tmc']`, val))}
        searchTmcValid={searchTmcValid}
        addTmcFromSearch={addTmcFromSearch}
        removeTmc={removeTmc}
        removeLastTmc={removeLastTmc}
        clearAll={clearAll}
        hoveredTmc={hoveredTmc}
        setHoveredTmc={setHoveredTmc}
        setModalOpen={(val) => setModalState((prev) => ({ ...prev, open: val }))}
        creationMode={creationMode}
        setCreationMode={setCreationMode}
        markerCount={markerCount}
        removeLastMarker={removeLastMarker}
        isResolving={isResolving}
        isEditingRoute={Boolean(routeIdFilterValue)}
      />
      <ModeHintPill creationMode={creationMode} />
      <SaveRouteModal
        open={modalState.open}
        isEditingRoute={Boolean(routeIdFilterValue)}
        setModalOpen={(val) => setModalState((prev) => ({ ...prev, open: val }))}
        modalState={modalState}
        setRouteMeta={(meta) => setModalState({ ...modalState, ...meta })}
        addItem={() => addItem()}
        onSaveAndStartNew={() => addItem({ startNew: true })}
        user={user}
      />
      <NewRouteConfirmModal
        open={Boolean(confirmAction)}
        routeName={modalState.name}
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => (isOpenConfirm ? openRoute(confirmAction.id) : resetToNewRoute())}
        {...(isOpenConfirm ? {
          title: `Open “${confirmAction.name || `Route ${confirmAction.id}`}”?`,
          confirmLabel: "Discard and open",
          consequence: "Opening another route discards them.",
        } : {})}
      />
      {/* Opens on "Mine": the catalog is ~99% imported/auto-generated routes, and someone here is
          looking for one they drew. Clearing the facet searches everything. */}
      <RouteTagBrowserModal
        open={routePickerOpen}
        setOpen={setRoutePickerOpen}
        apiLoad={apiLoad}
        routeSourceInfo={routeCatalogSource}
        selectionMode="exact"
        requiredCount={1}
        title="Open a route"
        confirmLabel="Open route"
        initialFacets={{ mine: true }}
        onConfirm={(routes) => requestOpenRoute(routes?.[0])}
      />
    </>
  );
};

export { Comp };
