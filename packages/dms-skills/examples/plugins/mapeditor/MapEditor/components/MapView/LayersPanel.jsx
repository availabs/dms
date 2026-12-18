/* eslint-disable react/prop-types -- the plugin declares no PropTypes (props are documented beside each component) */
// The Map View's layers panel (design: mapeditor-view.html): from md it floats over the map at content height,
// collapsible to a "layers · N" button; below md it's a bottom sheet opened from the same button in the map's corner.
// Each row: the layer's swatch, name over its source, and a switch; a visible layer shows its legend and controls.
import React from "react"
import { ThemeContext } from "~/dms/packages/dms/src"
import { mapViewTheme } from "./MapView.theme"
import { MapViewContext, panelLayers, isPluginControlled, layerColor, setLayerVisible } from "./mapView"
import { LayerSwatch, LayerLegend } from "./LayerLegend"
import { LayerControls } from "./LayerControls"

export function LayerRow({ layer }) {
  const { state, setState, sourceNames, layerErrors, retryLayer } = React.useContext(MapViewContext);
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Switch, Button, Icon } = UI || {};
  const t = { ...mapViewTheme, ...(theme?.mapeditor?.mapView || {}) };
  const visible = layer.isVisible !== false;
  const source = sourceNames?.[layer.source_id] || '';
  const failed = Boolean(layerErrors?.[layer.id]);

  const toggle = on => setState(draft => {
    const l = draft.symbology.layers[layer.id];
    if (l) setLayerVisible(l, on);
  });

  return (
    <div className={t.layer}>
      <div className={t.layerHead}>
        <LayerSwatch type={layer.type} color={layerColor(layer)} />
        <span className={t.layerText}>
          <span className={visible ? t.layerName : t.layerNameOff} title={layer.name}>{layer.name}</span>
          {failed
            ? <span className={t.layerError}>couldn&rsquo;t load</span>
            : source && <span className={t.layerSource} title={source}>{source}</span>}
        </span>
        {failed
          ? <Button activeStyle='iconRow' title='Retry' onClick={() => retryLayer(layer.id)}><Icon icon='Refresh' className={t.layerRetryIcon} /></Button>
          : <Switch size='small' enabled={visible} setEnabled={toggle} label={visible ? `Hide ${layer.name}` : `Show ${layer.name}`} />}
      </div>
      {failed && <p className={t.layerErrorNote}>You may not have View on its source{source ? `, ${source}` : ''}.</p>}
      {visible && !failed && (
        <div className={t.layerBody}>
          <LayerControls layer={layer} pluginControlled={isPluginControlled(state?.symbology, layer.id)} />
          <LayerLegend layer={layer} />
        </div>
      )}
    </div>
  );
}

export function LayersPanel({ collapsed, setCollapsed }) {
  const { state } = React.useContext(MapViewContext);
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Button, Icon } = UI || {};
  const t = { ...mapViewTheme, ...(theme?.mapeditor?.mapView || {}) };
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const layers = React.useMemo(() => panelLayers(state?.symbology), [state?.symbology]);
  const rows = layers.length
    ? layers.map(layer => <LayerRow key={layer.id} layer={layer} />)
    : <p className={t.panelEmpty}>This map has no layers.</p>;

  return (
    <>
      {collapsed ? (
        <button type='button' className={t.collapsed} onClick={() => setCollapsed(false)} aria-expanded={false}>
          <Icon icon='Layers' className={t.collapsedIcon} />layers · {layers.length}
          <Icon icon='ChevronDown' className={t.collapsedChevron} />
        </button>
      ) : (
        <div className={t.panel}>
          <div className={t.panelHeader}>
            <Icon icon='Layers' className={t.panelHeaderIcon} />
            <span className={t.panelTitle}>Layers</span>
            <span className={t.panelCount}>{layers.length}</span>
            <Button activeStyle='iconRow' title='Collapse' aria-expanded={true} onClick={() => setCollapsed(true)}>
              <Icon icon='ChevronUp' className={t.panelChevron} />
            </Button>
          </div>
          <div className={t.panelList}>{rows}</div>
        </div>
      )}

      {/* below md: a bottom sheet */}
      {sheetOpen ? (
        <div className={t.sheet} role='dialog' aria-label='Layers'>
          <button type='button' className={t.sheetHandle} title='Close' onClick={() => setSheetOpen(false)}>
            <span className={t.sheetHandleBar} />
          </button>
          <div className={t.sheetHeader}>
            <span className={t.sheetTitle}>Layers</span>
            <span className={t.panelCount}>{layers.length}</span>
          </div>
          <div className={t.sheetList}>{rows}</div>
        </div>
      ) : (
        <button type='button' className={t.sheetButton} onClick={() => setSheetOpen(true)}>
          <Icon icon='Layers' className={t.collapsedIcon} />layers · {layers.length}
        </button>
      )}
    </>
  );
}
