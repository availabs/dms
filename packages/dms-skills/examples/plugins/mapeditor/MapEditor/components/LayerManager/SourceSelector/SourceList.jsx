import React, { useEffect, useMemo, useState } from "react";
import { get } from "lodash-es";
import { MapEditorContext } from "../../../../context"
import { SourceAttributes, getAttributes } from "../../../../attributes";
import { DEFAULT_SOURCE } from "../SourceSelector";
import { ThemeContext } from "~/dms/packages/dms/src";
import { sourceSelectorTheme } from "./SourceSelector.theme";
import { catColor } from "~/dms/packages/dms/src/patterns/datasets/utils/categoryColors";
import { SymbologyContext } from "../../..";
import { sourceKind, KIND_LABELS, GEOMETRY_LABELS } from "./sourceKinds";

// A geometry column in the source's column list (metadata.columns). GIS uploads always carry one, and every CSV
// upload carries an empty `wkb_geometry`, so this only decides for internal tables.
const GEOMETRY_COLUMN = /^(wkb_geometry|geom|geometry|the_geom)$|_geom$/i;

// Sources in this category are kept out of the picker (as before).
const SOURCE_DATA_CATEGORY = 'Unknown';

const SORTS = [
  { key: 'name', label: 'Name' },
  { key: 'uploaded', label: 'Uploaded' },
  { key: 'modified', label: 'Modified' },
];

const SourcesList = ({ selectedSource, setSource }) => {
  const [layerSearch, setLayerSearch] = useState("");
  const { pgEnv, useFalcor } = React.useContext(MapEditorContext);
  const { falcor, falcorCache } = useFalcor();
  const { state } = React.useContext(SymbologyContext) || {};
  const [sort, setSort] = useState('name');
  const [loaded, setLoaded] = useState(false);
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Button, Icon, Input } = UI;
  const t = { ...sourceSelectorTheme, ...(theme?.mapeditor?.sourceSelector || {}) };

  useEffect(() => {
    async function fetchData() {
      const lengthPath = ["uda", pgEnv, "sources", "length"];
      const resp = await falcor.get(lengthPath);
      const range = { from: 0, to: get(resp.json, lengthPath, 0) - 1 };
      await falcor.get(["uda", pgEnv, "sources", "byIndex", range, Object.values(SourceAttributes)]);
      // The rows' dates (uploaded / modified), in one more request for the whole list and on its own, so an env
      // without these columns can't fail the list. A DAMA source row has _created_timestamp / _modified_timestamp;
      // a DMS one (an `app+instance` env) has created_at / updated_at, and the DAMA table has no such columns.
      falcor.get(["uda", pgEnv, "sources", "byIndex", range,
        pgEnv?.includes('+') ? ["created_at", "updated_at"] : ["_created_timestamp", "_modified_timestamp"]
      ]).catch(() => {});
    }

    fetchData().finally(() => setLoaded(true));
  }, [falcor, pgEnv]);

  // sources already drawn by a layer of this map ("on map" marker)
  const onMapSourceIds = useMemo(() => new Set(
    Object.values(state?.symbology?.layers || {}).map(l => +l?.source_id)
  ), [state?.symbology?.layers]);

  const sources = useMemo(() => {
    return Object.values(get(falcorCache, ["uda", pgEnv, "sources", "byIndex"], []))
      .map(ref => getAttributes(get(falcorCache, ref.value, {})))
  }, [falcorCache, pgEnv]);

  // Map-ready: GIS sources, and internal tables whose column list has a geometry column. Whether a version has
  // tile layers is only known once its views load (the right pane says so); fetching every source's views to
  // filter on it would be one request per source.
  const mapReadySources = useMemo(() => {
    return sources
      .filter(source => !source.categories?.find(cat => cat.includes(SOURCE_DATA_CATEGORY)))
      .filter(source => {
        const kind = sourceKind(source);
        if (kind === 'gis') return true;
        if (kind === 'csv') return false;
        const columns = source.metadata?.columns;
        return Array.isArray(columns) && columns.some(c => GEOMETRY_COLUMN.test(c?.name || '') || /geometry/i.test(c?.type || ''));
      });
  }, [sources]);

  const filteredSources = useMemo(() => {
    const dateOf = (source, key) => {
      const value = key === 'uploaded' ? (source._created_timestamp ?? source.created_at) : (source._modified_timestamp ?? source.updated_at);
      return typeof value === 'string' ? new Date(value).getTime() || 0 : 0;
    };
    return mapReadySources
      .filter(source => {
        const searchTerm = (source.name + " " + (source?.categories || [])
          .reduce((out, cat) => {
            out += Array.isArray(cat) ? cat.join(' ') : typeof cat === 'string' ? cat : '';
            return out
          }, ''));
        return searchTerm.toLowerCase().includes(layerSearch.toLowerCase());
      })
      .sort((a, b) => {
        if (sort === 'name') return (a.name || '').localeCompare(b.name || '');
        // newest first; equal dates by name
        return (dateOf(b, sort) - dateOf(a, sort)) || (a.name || '').localeCompare(b.name || '');
      })
  }, [mapReadySources, layerSearch, sort]);

  return (
    <>
      <div className={t.searchBar}>
        <label className={t.searchField}>
          <Icon icon={t.searchIcon} className={t.searchIconClass}/>
          <Input
            activeStyle={t.searchInputStyle}
            placeholder="search sources"
            value={layerSearch}
            onChange={(e) => setLayerSearch(e.target.value)}
          />
        </label>
        <span className={t.sortSegments} role="group" aria-label="Sort sources">
          {SORTS.map(s => (
            <Button
              key={s.key}
              activeStyle={sort === s.key ? t.sortSegmentOnStyle : t.sortSegmentStyle}
              aria-pressed={sort === s.key}
              onClick={() => setSort(s.key)}
            >
              {s.label}
            </Button>
          ))}
        </span>
      </div>
      {loaded || sources.length ? (
        <p className={t.countLine}>
          {filteredSources.length} map-ready {filteredSources.length === 1 ? 'source' : 'sources'} · GIS and internal tables with geometry
        </p>
      ) : null}
      <div className={t.sourcesColumn}>
        {!loaded && !sources.length ? (
          <div className={t.loadingRows}>
            {[0, 1, 2].map(i => (
              <div key={i} className={t.loadingRow}>
                <span className={t.loadingBarWide}/>
                <span className={t.loadingBarNarrow}/>
              </div>
            ))}
            <p className={t.loadingText}>loading sources…</p>
          </div>
        ) : !filteredSources.length ? (
          <div className={t.emptyState}>
            <Icon icon={t.emptyIcon} className={t.emptyIconClass}/>
            <p className={t.emptyTitle}>No sources match</p>
            <p className={t.emptyText}>Try another search.</p>
          </div>
        ) : null}
        {filteredSources.map((source, i) => {
          const isActive = selectedSource?.sourceId === source.source_id;
          const kind = sourceKind(source);
          // the geometry, from views already in the cache (a source picked before); nothing is fetched for it
          const viewRefs = Object.values(get(falcorCache, ["uda", pgEnv, "sources", "byId", source.source_id, "views", "byIndex"], {}));
          const layerType = viewRefs
            .map(ref => getAttributes(get(falcorCache, ref?.value, {}))?.metadata?.tiles?.layers?.[0]?.type)
            .find(Boolean);
          const geometry = GEOMETRY_LABELS[layerType] || layerType;
          const date = sort === 'uploaded' ? (source._created_timestamp ?? source.created_at) : (source._modified_timestamp ?? source.updated_at);
          return (
            <button
              key={source.source_id ?? i}
              type="button"
              aria-pressed={isActive}
              className={`${t.sourceCard} ${isActive ? t.sourceCardActive : t.sourceCardInactive}`}
              onClick={() => setSource(isActive
                ? { ...DEFAULT_SOURCE, add: true }
                : { ...DEFAULT_SOURCE, add: true, sourceId: source.source_id })}
            >
              <span className={t.sourceMain}>
                <span className={isActive ? t.sourceNameActive : t.sourceName}>{source.name}</span>
                <span className={t.sourceMeta}>
                  <span className={t.typeBadge}>
                    <Icon icon={kind === 'gis' ? t.typeIconGis : kind === 'csv' ? t.typeIconCsv : t.typeIconOther} className={t.typeBadgeIconClass}/>
                    {KIND_LABELS[kind]}
                  </span>
                  {geometry ? <span className={t.geometry}>{geometry}</span> : null}
                  {(get(source, 'categories', []) || [])
                    .map(cat => (typeof cat === 'string' ? [cat] : cat).map((s, j) => (
                      <span key={`${s}_${j}`} className={j === 0 ? t.categoryChip : t.subCategoryChip}>
                        {j === 0 && <span className={t.categoryChipDot} style={{ backgroundColor: catColor(s, t.categorySwatches) }}/>}
                        {s}
                      </span>
                    )))
                  }
                </span>
              </span>
              <span className={t.sourceAside}>
                {typeof date === 'string' ? (
                  <span className={t.sourceDate}>
                    {new Date(date).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }).toLowerCase()}
                  </span>
                ) : null}
                {onMapSourceIds.has(+source.source_id) && (
                  <span className={t.onMapMarker} title="Already on this map">
                    <Icon icon={t.onMapIcon} className={t.onMapIconClass}/>
                    {t.onMapLabel}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
};


export default SourcesList;
