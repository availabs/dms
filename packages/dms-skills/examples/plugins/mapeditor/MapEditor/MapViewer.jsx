/* eslint-disable react/prop-types -- the plugin declares no PropTypes (props are documented beside each component) */
// The Map View (route view/:id): a saved map, read-only, full page, for sharing (design:
// src/themes/tessera/design_system_v6/pages/mapeditor-view.html). The 32px bar, the layers panel, the map's
// interactive filters and zoom float over the map; ?embed=1 drops the bar (the outer route drops the site Layout)
// and starts with the panel collapsed. The URL's z / c / hide reopen a shared view (task D3).
// Task: planning/shared/tasks/current/mapeditor-map-view-and-maps-list-pages.md (Phase 1).
import React from "react"
import { useLocation } from "react-router"
import { get } from "lodash-es"
import { useImmer } from 'use-immer';
import { AvlMap as AvlMap2 } from "~/dms/packages/dms/src/map"
import { ThemeContext } from "~/dms/packages/dms/src"
import SymbologyViewLayer from './components/SymbologyViewLayer'
import PluginLayer from './components/PluginLayer'
import { PLUGIN_TYPE, MAP_STYLES } from "./"
import { MapEditorContext } from "../context"
import { mapAccess } from "./access"
import { mapViewTheme } from "./components/MapView/MapView.theme"
import { MapViewContext, readViewParams, withViewParams, panelLayers } from "./components/MapView/mapView"
import { MapViewBar } from "./components/MapView/MapViewBar"
import { LayersPanel } from "./components/MapView/LayersPanel"
import { MapHandle, ZoomControls, InteractiveFilters, LoadingSkeleton, EmbedLink } from "./components/MapView/MapOverlays"
import { MapNotFound, MapNoAccess } from "./components/MapView/MapViewStates"

const DEFAULT_BLANK_SYMBOLOGY = {
  name: '',
  description: '',
  symbology: {
    dmsSymbology: true,
    layers: {},
    plugins: {},
    pluginData: {}
  },
};
const DEFAULT_CENTER = [-76, 43.3];
const DEFAULT_ZOOM = 6;
// a tile request refused or failed on the server marks its layer "couldn't load" (a missing tile, 404, doesn't)
const FAILED_STATUS = s => s === 401 || s === 403 || s >= 500;
// an attribute from the falcor cache, atom or plain
const atomValue = v => (v && typeof v === 'object' && 'value' in v) ? v.value : v;

export function MapViewer(props) {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...mapViewTheme, ...(theme?.mapeditor?.mapView || {}) };
  const mounted = React.useRef(false);

  const { app, baseUrl, useFalcor, pgEnv, user, authPermissions: patternAuthPermissions, siteAuthPermissions } = React.useContext(MapEditorContext);
  const { falcor, falcorCache } = useFalcor();
  const { id: symbologyId } = props.params;
  const { search } = useLocation();

  // read once, on load: the shared view (D3) and embed mode (D2)
  const [viewParams] = React.useState(() => readViewParams(search));
  const [embed] = React.useState(() => new URLSearchParams(search).get('embed') === '1');
  const [collapsed, setCollapsed] = React.useState(embed);

  const row = React.useMemo(
    () => (props.dataItems || []).find(s => s.id == symbologyId),
    [symbologyId, props.dataItems]
  );
  const initialSymbology = React.useMemo(() => withViewParams(row, viewParams), [row, viewParams]);

  const [state, setState] = useImmer(initialSymbology || DEFAULT_BLANK_SYMBOLOGY);
  React.useEffect(() => {
    if (initialSymbology && (initialSymbology.id !== state.id)) {
      setState(initialSymbology);
    }
  }, [initialSymbology, state.id, setState]);
  const stateRef = React.useRef(state);
  stateRef.current = state;

  // ── the map's layers (unchanged from the previous viewer) ──
  const [mapLayers, setMapLayers] = React.useState([]);
  React.useEffect(() => {
    if (mounted.current) {
      setMapLayers(draftMapLayers => {
        let currentLayerIds = draftMapLayers.map(d => d.id).filter(d => !!d);
        let newLayers = [
          ...Object.values(state?.symbology?.layers || {}),
          ...Object.values(state?.symbology?.plugins || {})
        ].filter(Boolean)
          .filter(d => !currentLayerIds.includes(d.id))
          .sort((a, b) => b.order - a.order)
          .map(l => l.type === PLUGIN_TYPE ? new PluginLayer(l) : new SymbologyViewLayer(l));
        let oldLayers = draftMapLayers.filter(
          d =>
            Object.keys(state?.symbology?.layers || {}).includes(d.id) ||
            Object.keys(state?.symbology?.plugins || {}).includes(d.id)
        );
        return [...oldLayers, ...newLayers]
          .sort((a, b) => state.symbology.layers[b?.id]?.order - state.symbology.layers[a?.id]?.order);
      })
    }
  }, [mounted.current, state?.symbology?.layers, state?.symbology?.plugins]);

  const layerProps = React.useMemo(() =>
    ({ ...state?.symbology?.layers,
      ...state?.symbology?.plugins,
      zoomToFit: state?.symbology?.zoomToFit,
      zoomToFilterBounds: state?.symbology?.zoomToFilterBounds }),
    [state?.symbology?.layers, state?.symbology?.plugins, state?.symbology?.zoomToFit, state?.symbology?.zoomToFilterBounds]
  );

  // ── the maplibre map, handed over by MapHandle (AvlMap renders map actions with the map) ──
  const [map, setMap] = React.useState(null);
  const mapActions = React.useMemo(() => [{ Component: MapHandle, onMap: setMap }], []);
  const [mapOptions] = React.useState(() => ({
    center: viewParams.center || DEFAULT_CENTER,
    zoom: viewParams.zoom ?? DEFAULT_ZOOM,
    maxPitch: 60,
    styles: MAP_STYLES
  }));

  // loading: until the map first goes idle (capped, so a slow tile never keeps the note up)
  const [drawn, setDrawn] = React.useState(false);
  React.useEffect(() => {
    if (!map) return;
    const done = () => setDrawn(true);
    map.once('idle', done);
    const cap = setTimeout(done, 20000);
    return () => { map.off('idle', done); clearTimeout(cap); };
  }, [map]);

  // a layer that can't load: its tiles refused (no View on its source) or failing
  const [layerErrors, setLayerErrors] = React.useState({});
  React.useEffect(() => {
    if (!map) return;
    const onError = e => {
      const sourceId = e?.sourceId;
      if (!sourceId || !FAILED_STATUS(e?.error?.status)) return;
      const layer = Object.values(stateRef.current?.symbology?.layers || {})
        .find(l => (l?.sources || []).some(s => s?.id === sourceId));
      if (layer) setLayerErrors(prev => prev[layer.id] ? prev : { ...prev, [layer.id]: true });
    };
    map.on('error', onError);
    return () => map.off('error', onError);
  }, [map]);
  const retryLayer = React.useCallback(layerId => {
    setLayerErrors(prev => { const next = { ...prev }; delete next[layerId]; return next; });
    (stateRef.current?.symbology?.layers?.[layerId]?.sources || []).forEach(s => {
      const source = map?.getSource(s.id);
      if (source?.setTiles && source.tiles) source.setTiles([...source.tiles]);
    });
  }, [map]);

  // the layers' source names (each row's second line, About's sources)
  const sourceKey = React.useMemo(() => [...new Set(
    Object.values(state?.symbology?.layers || {}).map(l => l?.source_id).filter(Boolean)
  )].join(','), [state?.symbology?.layers]);
  React.useEffect(() => {
    // a source the viewer may not read comes back as an error: its row just shows no source name
    if (sourceKey) falcor.get(["uda", pgEnv, "sources", "byId", sourceKey.split(','), ["name", "display_name"]]).catch(() => {});
  }, [falcor, pgEnv, sourceKey]);
  const sourceNames = React.useMemo(() => Object.fromEntries((sourceKey ? sourceKey.split(',') : []).map(id => {
    const src = get(falcorCache, ["uda", pgEnv, "sources", "byId", id], {});
    const name = atomValue(src?.display_name) || atomValue(src?.name);
    return [id, typeof name === 'string' ? name : ''];
  })), [falcorCache, pgEnv, sourceKey]);
  const sources = React.useMemo(() => [...new Set(
    panelLayers(state?.symbology).map(l => sourceNames[l.source_id]).filter(Boolean)
  )], [state?.symbology, sourceNames]);

  const contextValue = React.useMemo(
    () => ({ state, setState, params: props.params, map, sourceNames, layerErrors, retryLayer }),
    [state, setState, props.params, map, sourceNames, layerErrors, retryLayer]
  );

  // per-map access: View on the map (its grants over the pattern's) opens it (mapeditor.format.js `rules.symbology`)
  const { canView, canEdit } = mapAccess({ user, app, patternAuthPermissions, siteAuthPermissions, mapAuthPermissions: state?.authPermissions });
  const signedIn = Boolean(user?.authed || user?.token || user?.id);

  // no row: the map doesn't exist, or the server kept it from someone signed out without View
  if (!row) return signedIn ? <MapNotFound /> : <MapNoAccess signedIn={false} />;
  if (state?.id && !canView) return <MapNoAccess signedIn={signedIn} mapAuthPermissions={state?.authPermissions} />;

  return (
    <MapViewContext.Provider value={contextValue}>
      <div className={embed ? t.surfaceEmbed : t.surface} ref={mounted}>
        {!embed && <MapViewBar row={row} sources={sources} canEdit={canEdit} />}
        <div className={t.canvas}>
          <AvlMap2
            layers={mapLayers}
            layerProps={layerProps}
            hideLoading={true}
            mapActions={mapActions}
            floatMapActions={true}
            mapOptions={mapOptions}
            leftSidebar={false}
            rightSidebar={false}
          />
          {map
            ? <LayersPanel collapsed={collapsed} setCollapsed={setCollapsed} />
            : <LoadingSkeleton showPanel={!collapsed} />}
          {map && !drawn && <LoadingSkeleton showPanel={false} />}
          <InteractiveFilters />
          <ZoomControls />
          {embed && <EmbedLink to={`${baseUrl}/view/${symbologyId}`} name={state?.name || 'Untitled map'} />}
          <span className={t.attribution}>© OpenStreetMap · MapLibre</span>
        </div>
      </div>
    </MapViewContext.Provider>
  )
}

export default MapViewer;
