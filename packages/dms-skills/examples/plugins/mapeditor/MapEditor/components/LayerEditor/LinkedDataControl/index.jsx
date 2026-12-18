import React, { useContext, useMemo } from "react";
import { get, set, unset } from "lodash-es";
import { SymbologyContext } from "../../../";
import { normalizeLayerJoinConfig } from "../../../stateUtils";
import JoinSetup from "./JoinSetup";
import JoinQueryBuilder from "./JoinQueryBuilder";
import { ThemeContext } from "~/dms/packages/dms/src";
import { joinEditorTheme } from "./JoinEditor.theme";

function LinkedDataControl() {
  const { state, setState } = useContext(SymbologyContext);
  const { theme, UI } = React.useContext(ThemeContext) || {};
  const { Switch } = UI;
  const t = { ...joinEditorTheme, ...(theme?.mapeditor?.joinEditor || {}) };

  const activeLayerId = state?.symbology?.activeLayer;
  const joinPath = `symbology.layers[${activeLayerId}].join`;
  const legacyJoinPath = `symbology.layers[${activeLayerId}]['linked-data']`;

  const currentConfig = useMemo(
    () => normalizeLayerJoinConfig(get(state, joinPath, {}), get(state, legacyJoinPath, {})),
    [joinPath, legacyJoinPath, state]
  );

  const setLinkedDataConfig = (updater) => {
    setState((draft) => {
      const nextConfig = normalizeLayerJoinConfig(get(draft, joinPath, {}), get(draft, legacyJoinPath, {}));
      updater(nextConfig);
      set(draft, joinPath, nextConfig);
      unset(draft, legacyJoinPath);
    });
  };

  return (
    <div className={t.outer}>
      <section className={t.section}>
        <div className={t.sectionHead}><p className={t.eyebrow}>linked data</p></div>
        <div className={t.row}>
          <span className={t.rowLabel}>Tile join</span>
          <div className={t.rowControl}>
            <span className={t.switchRow}>
              <Switch
                size="small"
                label="Enable tile join"
                enabled={!!currentConfig.enabled}
                setEnabled={(enabled) =>
                  setLinkedDataConfig((nextConfig) => {
                    nextConfig.enabled = enabled;
                  })
                }
              />
              <span className={t.switchText}>{currentConfig.enabled ? "on" : "off"}</span>
            </span>
          </div>
        </div>
        {currentConfig.enabled ? (
          <JoinSetup config={currentConfig} setLinkedDataConfig={setLinkedDataConfig} />
        ) : null}
      </section>

      {currentConfig.enabled ? (
        <JoinQueryBuilder config={currentConfig} setLinkedDataConfig={setLinkedDataConfig} />
      ) : null}
    </div>
  );
}

export default LinkedDataControl;
