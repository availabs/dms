// The Map View's context and helpers (route view/:id; MapViewer.jsx and the components beside this file). Kept out of
// the .jsx files so they stay Fast Refresh boundaries.
// Task: planning/shared/tasks/current/mapeditor-map-view-and-maps-list-pages.md (Phase 1).
import React from "react"
import { get, cloneDeep } from "lodash-es"
import { mergeAuthPermissions } from "~/dms/packages/dms/src"

// The view route's own map state: { state, setState, params, map, sourceNames, layerErrors, retryLayer, ... }.
// (The editor has its own SymbologyContext in MapEditor/index.jsx; the view never reads it.)
export const MapViewContext = React.createContext(undefined);

// ── who may open the map (the share popover, the no-View notice) ──
const VIEW_VERBS = ['view-page', 'edit-page', '*'];
const parseGrants = v => {
  if (!v) return {};
  if (typeof v === 'string') { try { return JSON.parse(v) || {}; } catch { return {}; } }
  return v;
};
const grantsView = perms => [].concat(perms ?? []).some(p => VIEW_VERBS.includes(p));

// The map's View grants over the pattern's (MapEditor/access.js merges them the same way): whether `public` may
// open it, and otherwise which groups and how many single users may.
export function mapAudience({ patternAuthPermissions, mapAuthPermissions }) {
  const grants = mergeAuthPermissions(parseGrants(patternAuthPermissions), parseGrants(mapAuthPermissions));
  const groups = grants?.groups || {};
  const users = grants?.users || {};
  const nothingGranted = !Object.keys(groups).length && !Object.keys(users).length;
  return {
    isPublic: nothingGranted || grantsView(groups.public),
    groups: Object.entries(groups).filter(([g, p]) => g !== 'public' && grantsView(p)).map(([g]) => g),
    users: Object.values(users).filter(grantsView).length,
  };
}

// "planning and editors", "a, b and c"
export const joinNames = names =>
  names.length < 2 ? (names[0] || '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

// ── "keep this view" (task D3): z, c=lng,lat and hide=<layerId,…> on the URL ──
export function readViewParams(search) {
  const p = new URLSearchParams(search || '');
  const zoom = parseFloat(p.get('z'));
  const center = (p.get('c') || '').split(',').map(parseFloat);
  const hasView = Number.isFinite(zoom) && center.length === 2 && center.every(Number.isFinite);
  return {
    zoom: hasView ? zoom : null,
    center: hasView ? center : null,
    hide: p.has('hide') ? (p.get('hide') || '').split(',').filter(Boolean) : null,
  };
}

// The query for a link that reopens the map as it is now: position from the map, visibility from the state.
// Commas stay literal so the link reads the way the params are documented.
export function viewQuery({ map, layers }) {
  const parts = [];
  if (map) {
    const c = map.getCenter();
    parts.push(`z=${map.getZoom().toFixed(2)}`, `c=${c.lng.toFixed(5)},${c.lat.toFixed(5)}`);
  }
  const hidden = Object.values(layers || {}).filter(l => l && !l.isVisible).map(l => encodeURIComponent(l.id));
  parts.push(`hide=${hidden.join(',')}`);
  return parts.join('&');
}

// A layer on or off: its flag and every maplibre sub-layer's visibility (the editor's VisibilityButton does the same).
export function setLayerVisible(layer, visible) {
  layer.isVisible = visible;
  (layer.layers || []).forEach(sub => {
    sub.layout = { ...(sub.layout || {}), visibility: visible ? 'visible' : 'none' };
  });
}

// The saved map with the URL's view applied: `hide` sets which layers are on; a position drops the saved
// zoom-to-fit so it doesn't move the map away from it.
export function withViewParams(symbology, { hide, center }) {
  if (!symbology?.symbology || (!hide && !center)) return symbology;
  const next = cloneDeep(symbology);
  if (hide) Object.values(next.symbology.layers || {}).forEach(l => l && setLayerVisible(l, !hide.includes(l.id)));
  if (center) {
    next.symbology.zoomToFit = [];
    next.symbology.zoomToFilterBounds = [];
  }
  return next;
}

// ── layers ──
// The layers the panel lists, top first: symbology layers, less those a plugin drives without the default legend
// (MapViewerLegend's rule).
export function panelLayers(symbology) {
  const pluginData = symbology?.pluginData || {};
  return Object.values(symbology?.layers || {})
    .filter(Boolean)
    .sort((a, b) => b.order - a.order)
    .filter(layer => {
      const plugin = Object.keys(pluginData).find(name =>
        Object.values(pluginData[name]?.['active-layers'] || {}).includes(layer.id));
      return plugin ? Boolean(pluginData[plugin]?.['default-legend']) : true;
    });
}

export function isPluginControlled(symbology, layerId) {
  const pluginData = symbology?.pluginData || {};
  return Object.keys(pluginData).some(name => Object.values(pluginData[name]?.['active-layers'] || {}).includes(layerId));
}

const PAINT = {
  fill: l => get(l, "layers[1].paint['fill-opacity']") === 0
    ? get(l, "layers[0].paint['line-color']")
    : get(l, "layers[1].paint['fill-color']"),
  circle: l => get(l, "layers[0].paint['circle-color']"),
  line: l => get(l, "layers[1].paint['line-color']") ?? get(l, "layers[0].paint['line-color']"),
};

// The layer's one colour for its swatch: its paint when that is a plain colour, else its legend's first colour.
export function layerColor(layer) {
  const paint = PAINT[layer?.type]?.(layer);
  if (typeof paint === 'string') return paint;
  const first = layer?.['legend-data']?.[0]?.color;
  return typeof first === 'string' ? first : null;
}

// Which legend a layer draws (MapViewerLegend's LegendRow): an interactive layer's by its chosen filter's type.
export function legendKind(layer) {
  if (!layer || layer['legend-orientation'] === 'none') return null;
  const type = layer['layer-type'];
  const effective = type === 'interactive'
    ? layer['interactive-filters']?.[layer.selectedInteractiveFilterIndex ?? 0]?.['layer-type']
    : type;
  if (!['categories', 'choropleth', 'circles'].includes(effective)) return null;
  if (layer['is-loading-colorbreaks']) return 'loading';
  if (effective === 'circles') return 'circles';
  if (!(layer['legend-data'] || []).length) return null;
  return layer['legend-orientation'] === 'horizontal' ? 'ramp' : 'list';
}

// Choose an interactive layer's filter: the filter's symbology becomes the layer's (the editor's interactive-filter
// effect in MapEditor/index.jsx), keeping the layer's name, order and visibility.
export function withInteractiveFilter(layer, index) {
  const filters = layer?.['interactive-filters'] || [];
  const chosen = filters[index];
  if (!chosen) return null;
  const next = {
    ...cloneDeep(layer),
    ...cloneDeep(chosen),
    id: layer.id,
    name: layer.name,
    order: layer.order,
    filter: chosen.filter ?? {},
    'layer-type': 'interactive',
    'interactive-filters': cloneDeep(filters),
    selectedInteractiveFilterIndex: index,
  };
  setLayerVisible(next, layer.isVisible !== false);
  return next;
}

// The bounding box covering every [sw, ne] given (useZoomToFit's extentBox shape).
export function unionBounds(boxes) {
  const valid = (boxes || []).filter(b => b && b[0] && b[1]);
  if (!valid.length) return null;
  const lng = v => v.lng ?? v[0];
  const lat = v => v.lat ?? v[1];
  return [
    [Math.min(...valid.map(b => lng(b[0]))), Math.min(...valid.map(b => lat(b[0])))],
    [Math.max(...valid.map(b => lng(b[1]))), Math.max(...valid.map(b => lat(b[1])))],
  ];
}

// ── dates: "nov 28" in the bar, "nov 28, 2026" in About ──
export function shortDate(ts) {
  const d = ts ? new Date(ts) : null;
  if (!d || isNaN(d)) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toLowerCase();
}
export function longDate(ts) {
  const d = ts ? new Date(ts) : null;
  if (!d || isNaN(d)) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).toLowerCase();
}

// Copy text to the clipboard, and remember which copy button was pressed for a moment (its "copied" state).
export function useCopied() {
  const [copied, setCopied] = React.useState(null);
  React.useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(null), 1600);
    return () => clearTimeout(id);
  }, [copied]);
  const copy = (key, text) => navigator.clipboard?.writeText(text).then(() => setCopied(key)).catch(() => {});
  return [copied, copy];
}

// A row's author when it reads as one (an email or a name, not a numeric user id).
export function authorOf(row) {
  const who = row?.updated_by ?? row?.created_by;
  if (typeof who !== 'string' || !who.trim() || /^\d+$/.test(who.trim())) return '';
  return who;
}
