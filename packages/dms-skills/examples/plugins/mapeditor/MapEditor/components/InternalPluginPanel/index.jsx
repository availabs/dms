import React, { useContext, useState } from "react";
import { SymbologyContext, PluginLibrary } from "../..";

import { wrapperTypes } from '../PluginControls/PluginControlWrappers'
import { ThemeContext } from "~/dms/packages/dms/src"
import { pluginPanelsTheme } from "../PluginPanels.theme"

function InternalPluginPanel() {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...pluginPanelsTheme, ...(theme?.mapeditor?.pluginPanels || {}) };
  const { state, setState } = React.useContext(SymbologyContext);
  const [tabIdx, setTabIdx] = useState(0);
  const tabs = Object.keys(state.symbology.plugins)
  const safeIdx = Math.min(tabIdx, tabs.length - 1);
  const activePluginName = tabs[safeIdx];

  const activeControls = (() => {
    if (!activePluginName) return [];
    const internalControls = PluginLibrary[activePluginName]?.internalPanel({state, setState}) || [];
    const displayDefaultLegendControl = {
      label: "Display default legend",
      controls: [
        {
          type: 'toggle',
          path: `['default-legend']`,
          params: { default : true },
        },
      ],
    };
    return [displayDefaultLegendControl, ...internalControls];
  })();

  return (
    <div className={t.outer}>
      <div className={t.internalPanel}>
        {tabs.length > 1 ? (
          <>
            <p className={t.eyebrow}>plugin settings</p>
            <div role="tablist" className={t.tabList}>
              {tabs.map((tabName, i) => (
                <button
                  key={tabName}
                  type="button"
                  role="tab"
                  aria-selected={i === safeIdx}
                  onClick={() => setTabIdx(i)}
                  className={`${t.tab} ${i === safeIdx ? t.tabActive : t.tabInactive}`}
                >
                  {tabName}
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className={t.eyebrow}>{`${String(activePluginName).replace(/_/g, ' ')} · plugin settings`}</p>
        )}
        <div role="tabpanel" className={t.controls}>
          {activeControls?.map((control, i) => {
            let ControlWrapper = wrapperTypes[control.type] || wrapperTypes["inline"];
            return (
              <div className={t.internalControlRow} key={i}>
                <ControlWrapper
                  label={control.label}
                  controls={control?.controls?.map(control => ({
                    ...control,
                    path: `symbology.pluginData['${activePluginName}']${control.path}`
                  }))}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default InternalPluginPanel;
