/**
 * Live layers from the `external_map_layer` data type (data-types/external_map_layer).
 *
 * A layer added from one of those views carries `external` (copied from the view's
 * `metadata.external` by the editor's Add Layer). When `external.refreshSeconds` is set, the map
 * reloads the layer's source on that timer with a cache-buster, so radar and outlooks stay current.
 *
 * Used by the editor's and the page Map section's `SymbologyViewLayer`, and by the data type's
 * preview page.
 */
import { useEffect } from 'react';

export const isExternalLayer = (layerProps) => !!layerProps?.external;

const bust = (url, n) => `${url}${url.includes('?') ? '&' : '?'}_cb=${n}`;

/** Reload one MapLibre source from its spec (the spec as stored, without a cache-buster). */
export function refreshExternalSource(map, id, spec, n = Date.now()) {
  const src = map?.getSource?.(id);
  if (!src || !spec) return;
  if (spec.type === 'raster' && Array.isArray(spec.tiles) && typeof src.setTiles === 'function') {
    src.setTiles(spec.tiles.map((u) => bust(u, n)));
  } else if (spec.type === 'geojson' && typeof spec.data === 'string' && typeof src.setData === 'function') {
    src.setData(bust(spec.data, n));
  } else if (spec.type === 'image' && typeof src.updateImage === 'function') {
    src.updateImage({ url: bust(spec.url, n), coordinates: spec.coordinates });
  }
}

/** Reload every source in `sources` ([{ id, source }]) every `refreshSeconds`. */
export function useExternalRefresh(map, sources, refreshSeconds) {
  const seconds = Number(refreshSeconds) || 0;
  const key = (sources || []).map((s) => s?.id).join(',');
  useEffect(() => {
    if (!map || !seconds || !sources?.length) return undefined;
    const timer = setInterval(() => {
      const n = Math.floor(Date.now() / (seconds * 1000));
      sources.forEach((s) => refreshExternalSource(map, s.id, s.source, n));
    }, seconds * 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, seconds, key]);
}
