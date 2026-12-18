/* eslint-disable react/prop-types -- the plugin declares no PropTypes (props are documented beside each component) */
// What the Map View floats on the map (design: mapeditor-view.html): zoom in / out / fit, the interactive filters
// as segmented switches, the loading skeleton, and the embed's link back to the full Map View. MapHandle hands the
// view the maplibre map through AvlMap's mapActions (a component AvlMap renders with `maplibreMap`).
import React from "react"
import { Link } from "react-router"
import { ThemeContext } from "~/dms/packages/dms/src"
import { mapViewTheme } from "./MapView.theme"
import { MapViewContext, panelLayers, isPluginControlled, unionBounds } from "./mapView"
import { InteractiveSwitch } from "./LayerControls"
import useZoomToFit from "../LayerManager/ZoomToFit/useZoomToFit"

// Rendered by AvlMap as a map action: reports the map once it has loaded; draws nothing.
export function MapHandle({ maplibreMap, onMap }) {
  React.useEffect(() => {
    if (maplibreMap) onMap?.(maplibreMap);
  }, [maplibreMap, onMap]);
  return null;
}

// One layer's extent (its view's metadata, useZoomToFit), reported up for "zoom to fit"; draws nothing.
function LayerExtent({ layer, state, onExtent }) {
  const { extentBox } = useZoomToFit(layer, state, false);
  React.useEffect(() => { onExtent(layer.id, extentBox); }, [layer.id, extentBox, onExtent]);
  return null;
}

export function ZoomControls() {
  const { state, map } = React.useContext(MapViewContext);
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Icon } = UI || {};
  const t = { ...mapViewTheme, ...(theme?.mapeditor?.mapView || {}) };
  // Extents are looked up only once someone asks to fit (a view without a stored extent is measured on the server,
  // which is slow on big tables), for the layers that are on; the fit waits for them, up to a few seconds.
  const extents = React.useRef({});
  const [reported, setReported] = React.useState(0);
  const onExtent = React.useCallback((id, box) => { extents.current[id] = box; setReported(n => n + 1); }, []);
  const [fitting, setFitting] = React.useState(false);
  const layers = Object.values(state?.symbology?.layers || {}).filter(l => l?.view_id && l.isVisible !== false);
  const [measured, setMeasured] = React.useState([]);
  const fit = () => {
    setMeasured(prev => [...new Set([...prev, ...layers.map(l => l.id)])]);
    setFitting(true);
  };
  const layerKey = layers.map(l => l.id).join(',');
  React.useEffect(() => {
    if (!fitting || !map) return;
    const ids = layerKey ? layerKey.split(',') : [];
    const run = () => {
      const bounds = unionBounds(ids.map(id => extents.current[id]));
      if (bounds) map.fitBounds(bounds, { padding: 48 });
      setFitting(false);
    };
    if (ids.every(id => extents.current[id])) { run(); return; }
    const wait = setTimeout(run, 4000);
    return () => clearTimeout(wait);
  }, [fitting, map, layerKey, reported]);

  return (
    <div className={t.zoom}>
      {Object.values(state?.symbology?.layers || {}).filter(l => l?.view_id && measured.includes(l.id))
        .map(l => <LayerExtent key={l.id} layer={l} state={state} onExtent={onExtent} />)}
      <button type='button' title='Zoom in' className={t.zoomButton} onClick={() => map?.zoomIn()}>
        <Icon icon='Plus' className={t.zoomIcon} />
      </button>
      <button type='button' title='Zoom out' className={t.zoomButtonRule} onClick={() => map?.zoomOut()}>
        <Icon icon='Minus' className={t.zoomIcon} />
      </button>
      <button type='button' title='Zoom to fit all layers' className={t.zoomButtonRule} onClick={fit}>
        <Icon icon='Maximize' className={t.zoomIcon} />
      </button>
    </div>
  );
}

// The visible interactive layers' filters across the top of the map (from md; below it they sit in the layer rows).
export function InteractiveFilters() {
  const { state } = React.useContext(MapViewContext);
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...mapViewTheme, ...(theme?.mapeditor?.mapView || {}) };
  const layers = panelLayers(state?.symbology).filter(l =>
    l['layer-type'] === 'interactive' && l.isVisible !== false &&
    (l['interactive-filters'] || []).length > 1 && !isPluginControlled(state?.symbology, l.id));
  if (!layers.length) return null;
  return (
    <div className={t.filters}>
      {layers.map(l => (
        <div key={l.id} className={t.filter}>
          <span className={t.filterLabel} title={l.name}>{l.name}</span>
          <InteractiveSwitch layer={l} />
        </div>
      ))}
    </div>
  );
}

// Until the map has drawn: a skeleton where the panel goes, and a note in the corner.
export function LoadingSkeleton({ showPanel }) {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...mapViewTheme, ...(theme?.mapeditor?.mapView || {}) };
  return (
    <>
      {showPanel && (
        <div className={t.skeleton} aria-hidden='true'>
          <span className={t.skeletonLine} /><span className={t.skeletonLine} /><span className={t.skeletonLine} />
        </div>
      )}
      <p className={t.loadingNote}>loading map…</p>
    </>
  );
}

// Embedded (?embed=1): the map's name in the corner, opening the full Map View in a new tab.
export function EmbedLink({ to, name }) {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Icon } = UI || {};
  const t = { ...mapViewTheme, ...(theme?.mapeditor?.mapView || {}) };
  return (
    <Link to={to} target='_blank' rel='noopener' className={t.embedLink} title='Open the full map'>
      <Icon icon='Tile' className={t.embedLinkIcon} />{name}<Icon icon='ArrowUpRight' className={t.embedLinkArrow} />
    </Link>
  );
}
