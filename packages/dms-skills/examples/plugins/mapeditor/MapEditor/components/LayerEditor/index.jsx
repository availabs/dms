import React, { useContext , useMemo}from 'react'
import {SymbologyContext} from '../../'
import { ThemeContext } from "~/dms/packages/dms/src"
import { LayerMenu, LayerSwatch } from '../LayerManager/LayerPanel'
import InternalPluginPanel from '../InternalPluginPanel'
import { layerEditorTheme } from './LayerEditor.theme'

import { extractState } from '../../stateUtils';

import StyleEditor from './StyleEditor'
import PopoverEditor from './PopoverEditor'
import LegendEditor from './LegendEditor'
import FilterEditor from './FilterEditor'
import LinkedDataControl from './LinkedDataControl'

const LAYER_EDITOR_TABS = [
  { name: 'Style', Component: StyleEditor },
  { name: 'Legend', Component: LegendEditor },
  { name: 'Popup', Component: PopoverEditor },
  { name: 'Filter', Component: FilterEditor },
  { name: 'Join', Component: LinkedDataControl },
];

function LayerManager (props) {
  const { state, setState } = React.useContext(SymbologyContext);
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Tabs } = UI || {};
  const t = { ...layerEditorTheme, ...(theme?.mapeditor?.layerEditor || {}) };
  const { activeLayer, isActiveLayerPlugin, controllingPluginName } = useMemo(() => {
    return extractState(state);
  }, [state]);

  const { Button, Icon } = UI || {};
  const hasPlugins = Object.keys(state?.symbology?.plugins || {}).length > 0;
  const sourceLine = [activeLayer?.source_id && `source ${activeLayer.source_id}`, activeLayer?.view_id && `view ${activeLayer.view_id}`].filter(Boolean).join(' · ');

  return activeLayer && (
    <div className={t.panel}>
      <div className={t.header}>
        <span className={t.headerSwatch}><LayerSwatch layer={activeLayer} /></span>
        <div className={t.nameWrapper}>
          <input
            type="text"
            className={t.nameInput}
            placeholder={'Layer name'}
            value={state?.symbology?.layers?.[state?.symbology?.activeLayer]?.name}
            onChange={(e) => setState(draft => {
              if(draft.symbology.activeLayer){
                draft.symbology.layers[draft.symbology.activeLayer].name = e.target.value
              }
            })}
          />
          {sourceLine && <span className={t.sourceLine}>{sourceLine}</span>}
        </div>
        <LayerMenu
          layer={activeLayer}
          button={<Icon icon='Ellipsis' className={t.menuIcon}/>}
        />
        <Button activeStyle='iconRow' title='Close the layer editor' onClick={() => setState(draft => {  draft.symbology.activeLayer = null})}>
          <Icon icon='XMark' className={t.closeIcon} />
        </Button>
      </div>
      {
        isActiveLayerPlugin ?
          <div className={t.pluginNotice}>
            <div className={t.pluginNoticeTitle}>
              Layer is controlled by Plugin
            </div>
            <div className={t.pluginNoticeBody}>
              To enable this panel, remove the <b>"{controllingPluginName}" plugin</b>, or link it to a different layer
              </div>
          </div> :
          <div className={t.tabsWrapper}>
            <Tabs tabs={LAYER_EDITOR_TABS} activeStyle="panel" />
          </div>
      }
      {hasPlugins && (
        <div className={t.pluginFoot}>
          <InternalPluginPanel />
        </div>
      )}
    </div>
  )
} 

export default LayerManager
