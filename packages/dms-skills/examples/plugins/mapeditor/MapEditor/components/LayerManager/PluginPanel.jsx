import React, {
  useContext,
  useMemo,
  useCallback,
  Fragment,
  useRef,
} from "react";
import { PluginSelector } from "./PluginSelector";
import { SymbologyContext, PluginLibrary } from "../../";
import { get, omit } from "lodash-es"
import { ThemeContext } from "~/dms/packages/dms/src"
import { layerManagerTheme } from "./LayerManager.theme"
function PluginPanel(props) {
  const { state, setState } = React.useContext(SymbologyContext);
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const t = { ...layerManagerTheme, ...(theme?.mapeditor?.layerManager || {}) };
  const layers = useMemo(() => state.symbology?.layers || {}, [state]);
  //console.log('layers', layers)
  //console.log("PluginPanel (enable/disable plugins) state", state);
  const { Button, Icon } = UI || {};
  const active = Object.keys(state?.symbology?.plugins || {});
  return (
    <div className={t.pluginPanel}>
      <p className={t.pluginIntro}>Plugins add their own controls: the plugin&rsquo;s panel sits at the foot of this pane, its settings at the foot of the layer editor.</p>
      {active.map((d) => (
        <div key={`plugin_${d}`} className={t.pluginRow}>
          <Icon icon='Zap' className={t.pluginIcon} />
          <span className={t.pluginName}>{d}</span>
          <Button
            activeStyle='iconRowDanger'
            title='Remove plugin'
            onClick={() => {
              setState((draft) => {
                draft.symbology.plugins = omit(draft.symbology.plugins, d);
                draft.symbology.pluginData = omit(draft.symbology.pluginData, d);
              });
            }}
          >
            <Icon icon='Trash' className={t.layerMenuIcon} />
          </Button>
        </div>
      ))}
      <PluginSelector state={state} setState={setState} />
    </div>
  );
}

export default PluginPanel;
