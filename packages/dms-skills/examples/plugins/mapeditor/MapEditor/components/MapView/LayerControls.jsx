/* eslint-disable react/prop-types -- the plugin declares no PropTypes (props are documented beside each component) */
// A layer's viewer controls on the Map View, as the map's author set them up (ported from MapViewerLegend's
// LegendRow and the editor's LegendPanel DynamicFilter): the interactive filter as a segmented switch, the filter
// group and view group pickers, and the dynamic filters. Choices change only this viewer's copy of the map.
import React from "react"
import { get } from "lodash-es"
import { ThemeContext } from "~/dms/packages/dms/src"
import { MapEditorContext } from "../../../context"
import { SourceAttributes, getAttributes } from "../../../attributes"
import { mapViewTheme } from "./MapView.theme"
import { MapViewContext, withInteractiveFilter } from "./mapView"

// The interactive filter's segments (on the map from md, in the layer's row below it).
export function InteractiveSwitch({ layer }) {
  const { state, setState } = React.useContext(MapViewContext);
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Button } = UI || {};
  const t = { ...mapViewTheme, ...(theme?.mapeditor?.mapView || {}) };
  const filters = layer?.['interactive-filters'] || [];
  const selected = layer?.selectedInteractiveFilterIndex ?? 0;
  const choose = i => {
    const current = state?.symbology?.layers?.[layer.id];
    const next = withInteractiveFilter(current, i);
    if (next) setState(draft => { draft.symbology.layers[layer.id] = next; });
  };
  return (
    <span className={t.segments} role='group' aria-label={layer?.name}>
      {filters.map((f, i) => (
        <Button key={i} activeStyle={i === selected ? 'segmentOn' : 'segment'} aria-pressed={i === selected} onClick={() => choose(i)}>
          {f.label}
        </Button>
      ))}
    </span>
  );
}

// One dynamic filter: its column's values (most common first) as a checklist in a popover.
function DynamicFilter({ layer, filterIndex, filter, viewId }) {
  const { setState } = React.useContext(MapViewContext);
  const { useFalcor, pgEnv } = React.useContext(MapEditorContext);
  const { falcor, falcorCache } = useFalcor();
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Popup, Icon } = UI || {};
  const t = { ...mapViewTheme, ...(theme?.mapeditor?.mapView || {}) };

  const colName = filter.column_name;
  const options = React.useMemo(() => {
    const colKey = colName.split('AS ')[0].trim();
    return JSON.stringify({ groupBy: [colKey], exclude: { [colKey]: ['null'] }, orderBy: { "2": 'desc' } });
  }, [colName]);

  React.useEffect(() => {
    if (!viewId) return;
    falcor.get(['uda', pgEnv, 'viewsById', viewId, 'options', options, 'dataByIndex', { from: 0, to: 200 }, [colName, 'count(1)::int as count']]).catch(() => {});
  }, [falcor, pgEnv, viewId, options, colName]);

  const values = React.useMemo(() => Object.values(
    get(falcorCache, ['uda', pgEnv, 'viewsById', viewId, 'options', options, 'dataByIndex'], {})
  ).map(v => v?.[colName]).filter(v => v !== undefined && v !== null && typeof v !== 'object').sort(),
  [falcorCache, pgEnv, viewId, options, colName]);

  const chosen = filter.values || [];
  const toggle = value => setState(draft => {
    const df = draft.symbology.layers[layer.id]['dynamic-filters'][filterIndex];
    df.values = chosen.includes(value) ? chosen.filter(v => v !== value) : [...chosen, value];
  });

  return (
    <Popup button={
      <button type='button' className={t.dynamicTrigger}>
        <span className={t.dynamicTriggerText}>{filter.display_name || colName}</span>
        {chosen.length > 0 && <span className={t.dynamicTriggerCount}>{chosen.length}</span>}
        <Icon icon='ChevronDown' className={t.dynamicChevron} />
      </button>
    }>
      <div className={t.dynamicMenu}>
        {values.length === 0 && <p className={t.dynamicEmpty}>No values</p>}
        {values.map(value => (
          <label key={String(value)} className={t.dynamicOption}>
            <input type='checkbox' className={t.dynamicCheckbox} checked={chosen.includes(value)} onChange={() => toggle(value)} />
            <span className={t.dynamicOptionText}>{String(value)}</span>
          </label>
        ))}
      </div>
    </Popup>
  );
}

// The controls under a visible layer, for what its author enabled; none for a layer a plugin drives.
export function LayerControls({ layer, pluginControlled }) {
  const { setState } = React.useContext(MapViewContext);
  const { useFalcor, pgEnv } = React.useContext(MapEditorContext);
  const { falcor, falcorCache } = useFalcor();
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...mapViewTheme, ...(theme?.mapeditor?.mapView || {}) };

  const type = layer?.['layer-type'];
  const sourceId = layer?.source_id;
  const viewGroup = layer?.['filter-source-views'] || [];
  const filterGroup = layer?.['filter-group'] || [];
  const dynamicFilters = (layer?.['dynamic-filters'] || [])
    .map((f, i) => ({ f, i }))
    .filter(({ f }) => Boolean(f?.column_name));

  // a view group names its choices by version: the source's views (MapViewerLegend's fetch, only when needed)
  React.useEffect(() => {
    if (!sourceId || !layer?.viewGroupEnabled || pluginControlled) return;
    const lengthPath = ["uda", pgEnv, "sources", "byId", sourceId, "views", "length"];
    falcor.get(lengthPath).then(resp => {
      const n = get(resp, ['json', ...lengthPath], 0);
      if (n > 0) {
        return falcor.get(["uda", pgEnv, "sources", "byId", sourceId, "views", "byIndex", { from: 0, to: n - 1 }, Object.values(SourceAttributes)]);
      }
    }).catch(() => {});
  }, [falcor, pgEnv, sourceId, layer?.viewGroupEnabled, pluginControlled]);

  const views = React.useMemo(() => Object.values(
    get(falcorCache, ["uda", pgEnv, "sources", "byId", sourceId, "views", "byIndex"], {})
  ).map(v => getAttributes(get(falcorCache, v?.value, {}))), [falcorCache, pgEnv, sourceId]);

  if (pluginControlled) return null;

  const hasInteractive = type === 'interactive' && (layer?.['interactive-filters'] || []).length > 1;
  const hasFilterGroup = layer?.filterGroupEnabled && filterGroup.length > 0;
  const hasViewGroup = layer?.viewGroupEnabled && viewGroup.length > 0;
  if (!hasInteractive && !hasFilterGroup && !hasViewGroup && !dynamicFilters.length) return null;

  const selectedFilter = layer?.selectedInteractiveFilterIndex ?? 0;
  const dataColumn = layer?.['data-column'] ?? '';
  const legendColumn = layer?.['filter-group-legend-column'] || '';

  // MapViewerLegend's filter group: the chosen column becomes the layer's (or its interactive filter's) data column
  const chooseColumn = value => setState(draft => {
    const l = draft.symbology.layers[layer.id];
    if (type === 'interactive') {
      const f = l['interactive-filters'][selectedFilter];
      f['data-column'] = value;
      if (f['layer-type'] === 'categories') f.categories = {};
    } else {
      l['data-column'] = value;
      if (type === 'categories') l.categories = {};
    }
  });

  // MapViewerLegend's view group: the layer's sources and sub-layers point at the chosen view
  const chooseView = value => setState(draft => {
    const l = draft.symbology.layers[layer.id];
    const from = String(layer.view_id);
    l.layers = JSON.parse(JSON.stringify(l.layers).replaceAll(from, value));
    l.sources = JSON.parse(JSON.stringify(l.sources).replaceAll(from, value));
    l.view_id = value;
  });

  return (
    <>
      {hasInteractive && (
        <div className={t.controlInRow}>
          <span className={t.controlLabel}>filters</span>
          <InteractiveSwitch layer={layer} />
        </div>
      )}
      {hasFilterGroup && (
        <label className={t.control}>
          <span className={t.controlLabel}>{layer?.['filter-group-name'] || 'filter group'}</span>
          <select className={t.controlSelect} value={dataColumn} onChange={e => chooseColumn(e.target.value)}>
            {filterGroup.map((g, i) => (
              <option key={i} value={g.column_name}>
                {g.display_name}{legendColumn && legendColumn !== g.column_name ? ` (${legendColumn})` : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      {hasViewGroup && (
        <label className={t.control}>
          <span className={t.controlLabel}>{layer?.['view-group-name'] || 'view group'}</span>
          <select className={t.controlSelect} value={layer.view_id} onChange={e => chooseView(e.target.value)}>
            {viewGroup.map((viewId, i) => {
              const v = views.find(x => String(x.view_id) === String(viewId));
              return <option key={i} value={viewId}>{v?.version ?? v?.view_id ?? viewId}</option>;
            })}
          </select>
        </label>
      )}
      {dynamicFilters.length > 0 && (
        <div className={t.control}>
          <span className={t.controlLabel}>filter by</span>
          {dynamicFilters.map(({ f, i }) => {
            // a filter on a joined column reads its values from the join's view (the editor's LegendPanel rule)
            const join = layer?.join ?? layer?.['linked-data'] ?? null;
            const colKey = f.column_name.split('AS ')[0].trim();
            const joined = join?.source?.viewId && Array.isArray(join?.tileColumns) && join.tileColumns.includes(colKey);
            return <DynamicFilter key={`${f.column_name}_${i}`} layer={layer} filterIndex={i} filter={f}
              viewId={joined ? join.source.viewId : layer?.view_id} />;
          })}
        </div>
      )}
    </>
  );
}
