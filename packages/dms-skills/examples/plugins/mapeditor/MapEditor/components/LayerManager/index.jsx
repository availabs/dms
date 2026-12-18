import React, { useState } from 'react'
import { SymbologyContext } from '../../'
import LegendPanel from './LegendPanel'
import LayerPanel from './LayerPanel'
import PluginPanel from './PluginPanel'
import SourceSelector from './SourceSelector'
import ExternalPluginPanel from '../ExternalPluginPanel'
import { ThemeContext } from "~/dms/packages/dms/src"
import { layerManagerTheme } from './LayerManager.theme'

// Layers first, as in the design (mapeditor-editor.html): it's where an editor starts.
const TABS = [
  { name: 'Layers', Component: LayerPanel },
  { name: 'Legend', Component: LegendPanel },
  { name: 'Plugins', Component: PluginPanel },
];

// The left pane. The open map's name and actions live in the editor bar (SymbologyControl), not here.
// Inline tab implementation rather than UI.Tabs because SourceSelector (the add-layer button) lives
// in the same row as the tab triggers — UI.Tabs owns its tablist <div> and can't accept sibling content there.
function LayerManager () {
  const { state } = React.useContext(SymbologyContext);
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...layerManagerTheme, ...(theme?.mapeditor?.layerManager || {}) };
  const [tabIdx, setTabIdx] = useState(0);
  const ActivePanel = TABS[tabIdx].Component;
  const hasPlugins = Object.keys(state?.symbology?.plugins || {}).length > 0;

  if (!state?.id) return null;

  return (
    <div className={t.panel}>
      <div className={t.tabBar}>
        <div role="tablist" className={t.tabList}>
          {TABS.map(({name}, i) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={i === tabIdx}
              onClick={() => setTabIdx(i)}
              className={`${t.tab} ${i === tabIdx ? t.tabActive : t.tabInactive}`}
            >
              {name}
            </button>
          ))}
        </div>
        <span className={t.tabBarSpacer} />
        <div className={t.addLayer}>
          <SourceSelector />
        </div>
      </div>
      <div className={t.tabPanel} role="tabpanel">
        <ActivePanel />
      </div>
      {hasPlugins && (
        <div className={t.pluginFoot}>
          <ExternalPluginPanel />
        </div>
      )}
    </div>
  )
}

export default LayerManager
