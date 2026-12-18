// What the add-layer dialog knows about a source without fetching anything: its kind (from the source list's
// `type`), and the geometry of a view whose metadata is already loaded. Shared by SourceList.jsx and index.jsx.

// A source's kind, from its type: a GIS upload, a CSV upload, or an internal table (a data type's own table).
export const sourceKind = (source) => {
  const type = (source?.type || '').toLowerCase();
  return type.includes('gis') ? 'gis' : type.includes('csv') ? 'csv' : 'internal';
};
export const KIND_LABELS = { gis: 'GIS', csv: 'CSV', internal: 'Internal' };

// A view's geometry, from the type of its first tile layer (metadata.tiles.layers[0].type).
export const GEOMETRY_LABELS = { circle: 'point', heatmap: 'point', symbol: 'point', fill: 'polygon', 'fill-extrusion': 'polygon', line: 'line' };
