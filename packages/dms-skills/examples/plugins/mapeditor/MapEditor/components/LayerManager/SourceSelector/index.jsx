import React, { useEffect, useContext , useMemo, useRef } from 'react'
import {SymbologyContext} from '../../..'
import { MapEditorContext } from "../../../../context"
import { ThemeContext } from "~/dms/packages/dms/src"
import { readAuthority, isAuthoritative, keyLabel, singleAuthoritativeViewId, sortAuthoritativeFirst } from "~/dms/packages/dms/src";
import { get, set } from 'lodash-es'
import { getLayer } from '../utils'

import { ViewAttributes, getAttributes } from "../../../../attributes"

import SourcesList from './SourceList';
import { sourceKind, KIND_LABELS, GEOMETRY_LABELS } from './sourceKinds';
import { sourceSelectorTheme } from './SourceSelector.theme';

export const DEFAULT_SOURCE = {
  active: false,
  sourceId: null,
  viewId: null,
  add: false
};

function SourceSelector () {
  const { state, setState } = React.useContext(SymbologyContext);
  const { pgEnv, baseUrl, useFalcor } = React.useContext(MapEditorContext);
  const {falcor, falcorCache } = useFalcor();
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Modal, Button, Icon, FieldLabel } = UI || {};
  const t = { ...sourceSelectorTheme, ...(theme?.mapeditor?.sourceSelector || {}) };
  // the heat map swatch's gradient id (an svg id: no colons)
  const heatGradientId = `heat${React.useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const [source, setSource] = React.useState(DEFAULT_SOURCE);

  // ---------------------------------
  // -- sources to list are fetched by <SourcesList/> once the modal opens;
  // -- this just reads the same falcor cache path it populates.
  // ---------------------------------
  const sources = useMemo(() => {
    return Object.values(get(falcorCache, ["uda", pgEnv, "sources", "byIndex"], {}))
      .map(v => getAttributes(get(falcorCache, v.value, {})));
  }, [falcorCache, pgEnv]);

  //----------------------------------
  // -- get selected source views
  // ---------------------------------
  useEffect(() => {
    if (source.sourceId) {
      (async () => {
        //console.time("fetch data");
        const {sourceId} = source
        const lengthPath = ["uda", pgEnv, "sources", "byId", sourceId, "views", "length"];
        const resp = await falcor.get(lengthPath);
        await falcor.get([
          "uda", pgEnv, "sources", "byId", sourceId, "views", "byIndex",
          { from: 0, to: get(resp.json, lengthPath, 0) - 1 },
          Object.values(ViewAttributes)
        ]);
      })();
      // authoritative views (datasets/utils/authority.js) — its own request, so a dms-server that
      // predates the attribute can't fail the views fetch
      falcor.get(["uda", pgEnv, "sources", "byId", source.sourceId, "authority"]).catch(() => {});
    }
  }, [source.sourceId, falcor, pgEnv]);

  const views = useMemo(() => {
    return Object.values(get(falcorCache, ["uda", pgEnv, "sources", "byId", source.sourceId, "views", "byIndex"], {}))
      .map(v => getAttributes(get(falcorCache, v.value, {})))
  }, [falcorCache, source.sourceId, pgEnv]);

  const viewLength = useMemo(() => {
    return parseInt(get(falcorCache, ["uda", pgEnv, "sources", "byId", source.sourceId, "views", "length"], 0))
  }, [falcorCache, source.sourceId, pgEnv]);

  const authority = useMemo(() => {
    // the cache holds the attribute as a falcor atom ({ $type: 'atom', value }); readAuthority wants the value
    const node = get(falcorCache, ["uda", pgEnv, "sources", "byId", source.sourceId, "authority"]);
    return readAuthority(node?.$type ? node.value : node)
  }, [falcorCache, source.sourceId, pgEnv]);

  // the version select's options: authoritative views first, newest first within each group
  const orderedViews = useMemo(() => sortAuthoritativeFirst(
    authority,
    [...views].sort((a, b) => new Date(b?._created_timestamp) - new Date(a?._created_timestamp)),
    v => v.view_id
  ), [authority, views]);

  // Set when the author picks a source with no version chosen. Once its views + authority load, preselect the
  // single authoritative view (the same rule as the section picker), or the only view. Never touches a version
  // the author already chose.
  const pendingPreselect = useRef(null);
  useEffect(() => {
    pendingPreselect.current = source.sourceId && source.viewId == null ? source.sourceId : null;
  }, [source.sourceId]);

  useEffect(() => {
    if (pendingPreselect.current == null || pendingPreselect.current !== source.sourceId || source.viewId != null) return;
    const authViewId = singleAuthoritativeViewId(authority);
    if (authViewId != null && views.some(v => +v.view_id === +authViewId)) {
      pendingPreselect.current = null;
      setSource(s => ({ ...s, viewId: +authViewId }));
    } else if (viewLength === 1 && views.length === 1) {
      pendingPreselect.current = null;
      setSource(s => ({ ...s, viewId: views[0].view_id }));
    }
  }, [authority, views, viewLength, source.sourceId, source.viewId]);

  const selectedView = useMemo(() => {
    return views.find(v => v.view_id == source.viewId) || {};
  }, [pgEnv, source.viewId, views]);

// console.log("selectedView", selectedView);

  const selectedViewLayerType = useMemo(() => {
    return selectedView?.metadata?.tiles?.layers?.[0]?.type;
  }, [selectedView])

  const [layerType, setLayerType] = React.useState(undefined);

  React.useEffect(() => {
    setLayerType(selectedViewLayerType);
  }, [selectedViewLayerType]);

// console.log("SourceSelector::source", source);
// console.log("SourceSelector::view", selectedView);
// console.log("SourceSelector::selectedViewLayerType", selectedViewLayerType);
// console.log("SourceSelector::layerType", layerType);

  const layers = useMemo(() => state.symbology?.layers || [], [state.symbology])

  const addLayer = () => {
    const newSource = sources.filter(d => d.source_id === +source.sourceId)?.[0] || {}
    const view = selectedView;//views.filter(d => d.view_id === +source.viewId)?.[0] || {}
    const layerId = Math.random().toString(36).replace(/[^a-z]+/g, '')
    const viewLayer = view?.metadata?.tiles?.layers?.[0]
    // console.log('newSource', newSource)
    //--------------------------------------------
    // Format for adding a layer
    // -------------------------------------------
    const newLayer = {
      // generated unique Id 
      id: layerId,
      // meta data
      name: `${newSource.display_name || newSource.name} ${view.version || view.view_id}`,
      // isDynamic: true,
      source_id: newSource.source_id,
      view_id: source.viewId,
      "layer-type": layerType === "heatmap" ? "heatmap" : 'simple',
      type: layerType,
      // mapbox sources and layers
      sources: (view?.metadata?.tiles?.sources || []).map(s => {
        const newS = {...s}
        newS.id = `${s.id}_${layerId}`
        return newS;
      }),
      layers: getLayer(layerId, viewLayer, layerType).map(l =>
        // external_map_layer views set their own paint (color, or the features' own colors): keep it.
        view?.metadata?.external && l.id === layerId && l.type === viewLayer?.type
          ? { ...l, paint: { ...l.paint, ...(viewLayer.paint || {}) } }
          : l),
      // external_map_layer views: the URL config. `refreshSeconds` drives the live reload
      // (externalRefresh.js) and the presence of `external` keeps ?cols= off the URL.
      ...(view?.metadata?.external ? { external: view.metadata.external } : {}),
      // state data about the layer on the map
      isVisible: true,
      hover: "hover",
      order: Object.keys(state?.symbology?.layers || {})?.length || 0,
      filterGroupEnabled: false,
      viewGroupEnabled: false,
    }

    if (layerType === "heatmap") {
      newLayer['radius-data-column'] = "default";
      newLayer['weight-data-column'] = "default";
    }

// console.log('SourceSelector::addLayer::newLayer', newLayer)

    setState(draft => {
      if(!draft?.symbology){
        draft.symbology = { }
      }
      if(!draft?.symbology?.layers) {
        draft.symbology.layers = {}
      }
      set(draft, `symbology.layers[${layerId}]`,newLayer);
      if(!draft.symbology.activeLayer || !draft.symbology.layers[draft.symbology.activeLayer]){
        set(draft, `symbology.activeLayer`,newLayer.id)
      }
    })
    setSource({ add: false, sourceId: null, viewId: null})
  }

  const canAddLayer = (source?.sourceId && source?.viewId && selectedViewLayerType);
  const pickedSource = sources.find(d => d.source_id === +source.sourceId);
  const pickedKind = pickedSource ? sourceKind(pickedSource) : null;
  // "internal · points": the kind, and the geometry once a version with tiles is chosen
  const pickedMeta = pickedSource ? [
    KIND_LABELS[pickedKind].toLowerCase(),
    GEOMETRY_LABELS[selectedViewLayerType] ? `${GEOMETRY_LABELS[selectedViewLayerType]}s` : selectedViewLayerType
  ].filter(Boolean).join(' · ') : '';

  return (
    <div className={t.container}>
      <Button
        activeStyle={t.addButtonStyle}
        title={source.add ? 'Close' : 'Add a layer'}
        aria-label={source.add ? 'Close' : 'Add a layer'}
        onClick={() => setSource({ ...source, add: !source.add })}
      >
        <Icon icon={source.add ? t.closeIcon : t.addIcon} className={t.addButtonIconClass} />
      </Button>

      <Modal
        open={source.add}
        setOpen={() => setSource({ ...source, add: !source.add })}
        activeStyle={t.modalStyle}
      >
        <div className={t.dialog}>
          <div className={t.modalHeader}>
            <h3 className={t.modalTitle}>
              Add a layer
            </h3>
            <Button
              activeStyle={t.modalCloseStyle}
              title="Close"
              aria-label="Close"
              onClick={() => setSource({ ...DEFAULT_SOURCE })}
            >
              <Icon icon={t.closeIcon} className={t.modalCloseIconClass} />
            </Button>
          </div>
          <div className={t.panes}>
            <div className={t.listPane}>
              <SourcesList selectedSource={source} setSource={setSource}/>
            </div>

            <div className={t.pickPane}>
              <div>
                <p className={t.fieldLabel}>source</p>
                {pickedSource ? (
                  <>
                    <p className={t.pickedName}>{pickedSource.name}</p>
                    <p className={t.pickedMeta}>{pickedMeta}</p>
                  </>
                ) : (
                  <p className={t.pickedEmpty}>Pick a source from the list.</p>
                )}
              </div>

              <div>
                <FieldLabel htmlFor="mapeditor-add-layer-version" text="version" />
                <div className={t.versionSelectRow}>
                  <select
                    id="mapeditor-add-layer-version"
                    className={t.versionSelect}
                    disabled={!source.sourceId || !orderedViews.length}
                    value={source.viewId ?? ''}
                    onChange={(e) => {
                      const view = orderedViews.find(v => String(v.view_id) === e.target.value);
                      setSource({ ...source, viewId: view ? view.view_id : undefined });
                    }}
                  >
                    <option value="">
                      {!source.sourceId || orderedViews.length ? 'choose a version'
                        : get(falcorCache, ["uda", pgEnv, "sources", "byId", source.sourceId, "views", "length"]) == null ? 'loading versions…'
                        : 'no versions'}
                    </option>
                    {orderedViews.map(view => {
                      const authEntry = isAuthoritative(authority, view.view_id);
                      const created = view._created_timestamp
                        ? new Date(view._created_timestamp).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }).toLowerCase()
                        : null;
                      return (
                        <option key={view.view_id} value={view.view_id} title={authEntry?.note || undefined}>
                          {[
                            view.version ?? view.view_id,
                            created,
                          ].filter(Boolean).join(' · ')}
                          {authEntry ? ` ${t.authoritativeMark}${keyLabel(authEntry.key) ? ` ${keyLabel(authEntry.key)}` : ''}` : ''}
                        </option>
                      );
                    })}
                  </select>
                  <Icon icon={t.versionCaretIcon} className={t.versionCaretIconClass} />
                </div>
                { source?.viewId && !selectedViewLayerType ? (
                  <p className={t.noTileLayersMessage}>
                    <Icon icon={t.noTileLayersIcon} className={t.noTileLayersIconClass} />
                    This view has no tile layers and can&apos;t be added to the map.
                  </p>
                ) : null }
              </div>

              { selectedViewLayerType !== "circle" ? null :
                <div>
                  <p className={t.fieldLabel}>draw as</p>
                  <div className={t.layerTypePicks}>
                    {[
                      { value: 'circle', label: 'Circles', desc: 'One dot per point.' },
                      { value: 'heatmap', label: 'Heat map', desc: 'Density, for many points.' },
                    ].map(kind => (
                      <Button
                        key={kind.value}
                        activeStyle={layerType === kind.value ? t.layerTypePickOnStyle : t.layerTypePickStyle}
                        aria-pressed={layerType === kind.value}
                        onClick={() => setLayerType(kind.value)}
                      >
                        {/* decorative geometry swatch (mapeditor_common.py kind_swatch), not an icon */}
                        <svg viewBox="0 0 20 20" className={t.kindSwatch} aria-hidden="true">
                          {kind.value === 'circle' ? (
                            <>
                              <circle cx="6" cy="13" r="3" className={t.kindSwatchDot} />
                              <circle cx="13" cy="7" r="3" className={t.kindSwatchDot} />
                              <circle cx="15" cy="15" r="2" className={t.kindSwatchDot} />
                            </>
                          ) : (
                            <>
                              <defs>
                                <radialGradient id={heatGradientId}>
                                  <stop offset="0" className={t.kindSwatchHeatCenter} />
                                  <stop offset="1" className={t.kindSwatchHeatEdge} />
                                </radialGradient>
                              </defs>
                              <circle cx="10" cy="10" r="8" fill={`url(#${heatGradientId})`} />
                            </>
                          )}
                        </svg>
                        <span className={t.layerTypePickText}>
                          <span className={t.layerTypePickLabel}>{kind.label}</span>
                          <span className={t.layerTypePickDesc}>{kind.desc}</span>
                        </span>
                      </Button>
                    ))}
                  </div>
                  <p className={t.layerTypeNote}>Polygon sources draw as fills, lines as lines; points choose here.</p>
                </div>
              }

              <span className={t.pickSpacer} />
              <div className={t.pickActions}>
                <Button
                  activeStyle={t.cancelButtonStyle}
                  onClick={() => setSource({ ...DEFAULT_SOURCE })}
                >
                  cancel
                </Button>
                <Button
                  activeStyle={t.addLayerButtonStyle}
                  disabled={!canAddLayer}
                  onClick={ addLayer }
                >
                  <Icon icon={t.addLayerIcon} className={t.addLayerIconClass} />
                  add layer
                </Button>
              </div>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default SourceSelector;
