import React, { useContext, useEffect, useMemo } from "react";
import { get, set } from "lodash-es";
import { SymbologyContext } from "../../../";
import { MapEditorContext } from "../../../../context";
import { normalizeLayerClickFilterConfig } from "../../../stateUtils";
import { formatJoinOptionLabel, getJoinOutputKey, getJoinOutputLabel } from "../LinkedDataControl/constants";
import { ThemeContext } from "~/dms/packages/dms/src";
import { clickFilterControlTheme } from "./ClickFilterControl.theme";

const EMPTY_ARRAY = [];
const FieldShell = ({ children, className = "" }) => {
  const { theme } = useContext(ThemeContext) || {};
  const t = { ...clickFilterControlTheme, ...(theme?.mapeditor?.clickFilterControl || {}) };
  return (
    <div className={`${t.fieldShell} ${className}`}>
      {children}
    </div>
  );
};
const getJoinedColumnOptions = (state, activeLayerId) => {
  const joinConfig =
    get(state, `symbology.layers[${activeLayerId}].join`) ??
    get(state, `symbology.layers[${activeLayerId}]['linked-data']`, {});
  const columnConfigs = Array.isArray(joinConfig?.query?.columnConfigs)
    ? joinConfig.query.columnConfigs
    : [];

  return columnConfigs
    .map((columnConfig) => {
      const name = getJoinOutputKey(columnConfig);
      if (!name) return null;
      return {
        name,
        display_name: getJoinOutputLabel(columnConfig),
        _joined: true,
      };
    })
    .filter(Boolean);
};

function ClickFilterControl() {
  const { state, setState } = useContext(SymbologyContext);
  const mapEditorContext = useContext(MapEditorContext) || {};
  const { pgEnv, useFalcor } = mapEditorContext;
  const { UI, theme } = useContext(ThemeContext) || {};
  const { Button, Icon } = UI || {};
  const t = { ...clickFilterControlTheme, ...(theme?.mapeditor?.clickFilterControl || {}) };
  const falcorApi = typeof useFalcor === "function" ? useFalcor() : mapEditorContext;
  const falcor = falcorApi?.falcor;
  const falcorCache = falcorApi?.falcorCache || falcor?.getCache?.() || {};

  const activeLayerId = state?.symbology?.activeLayer;
  const sourceId = get(state, `symbology.layers[${activeLayerId}].source_id`);
  const clickFilterPath = `symbology.layers[${activeLayerId}]['click-filter']`;

  useEffect(() => {
    if (sourceId && falcor && pgEnv) {
      falcor.get(["uda", pgEnv, "sources", "byId", sourceId, "metadata"]);
    }
  }, [falcor, pgEnv, sourceId]);

  const sourceColumns = useMemo(() => {
    let filteredColumns = EMPTY_ARRAY;

    if (sourceId && pgEnv) {
      let columns = get(falcorCache, [
        "uda",
        pgEnv,
        "sources",
        "byId",
        sourceId,
        "metadata",
        "value",
        "columns",
      ], []);

      if (columns.length === 0) {
        columns = get(falcorCache, [
          "uda",
          pgEnv,
          "sources",
          "byId",
          sourceId,
          "metadata",
          "value",
        ], []);
      }

      filteredColumns = Array.isArray(columns)
        ? columns.filter((col) => col?.name !== "wkb_geometry")
        : EMPTY_ARRAY;
    }

    const joinedColumns = getJoinedColumnOptions(state, activeLayerId);
    const existingNames = new Set(filteredColumns.map((column) => column?.name));

    return [
      ...filteredColumns,
      ...joinedColumns.filter((column) => !existingNames.has(column.name)),
    ];
  }, [falcorCache, pgEnv, sourceId, state, activeLayerId]);

  const currentConfig = useMemo(() => {
    return normalizeLayerClickFilterConfig(get(state, clickFilterPath, {}));
  }, [state, clickFilterPath]);

  const setClickFilterConfig = (updater) => {
    setState((draft) => {
      const nextConfig = normalizeLayerClickFilterConfig(get(draft, clickFilterPath, {}));
      updater(nextConfig);
      set(draft, clickFilterPath, nextConfig);
    });
  };

  const updateMapping = (index, key, value) => {
    setClickFilterConfig((nextConfig) => {
      nextConfig.mappings[index][key] = value;
    });
  };

  const addMapping = () => {
    setClickFilterConfig((nextConfig) => {
      nextConfig.mappings.push({
        variable: "",
        field: "",
        useSearchParams: false,
        redirectOnClick: false,
      });
    });
  };

  const removeMapping = (index) => {
    setClickFilterConfig((nextConfig) => {
      nextConfig.mappings.splice(index, 1);
    });
  };

  const duplicateVariableIndexes = useMemo(() => {
    const seen = new Map();
    const duplicates = new Set();

    currentConfig.mappings.forEach((mapping, index) => {
      const normalized = mapping.variable.trim().toLowerCase();
      if (!normalized) return;

      if (seen.has(normalized)) {
        duplicates.add(index);
        duplicates.add(seen.get(normalized));
      } else {
        seen.set(normalized, index);
      }
    });

    return duplicates;
  }, [currentConfig.mappings]);

  return (
    <div className={t.root}>
      <div className={t.title}>
        Layer Click Filter
      </div>

      <div className={t.toggleRow}>
        <div className={t.toggleLabel}>Enable layer as filter</div>
        <input
          className={t.checkbox}
          type="checkbox"
          checked={currentConfig.enabled}
          onChange={(e) =>
            setClickFilterConfig((nextConfig) => {
              nextConfig.enabled = e.target.checked;
              if (e.target.checked && !nextConfig.mappings.length) {
                nextConfig.mappings.push({ variable: "", field: "" });
              }
            })
          }
        />
      </div>

      {currentConfig.enabled ? (
        <div className={t.mappingList}>
          {currentConfig.mappings.map((mapping, index) => {
            const isDuplicate = duplicateVariableIndexes.has(index);

            return (
              <div key={index} className={t.mappingCard}>
                <div className={t.mappingHeader}>
                  <div className={t.mappingTitle}>Filter mapping {index + 1}</div>
                  <Button
                    activeStyle="linkMetaDanger"
                    onClick={() => removeMapping(index)}
                  >
                    Remove
                  </Button>
                </div>

                <div>
                  <div className={t.fieldLabel}>Filter variable</div>
                  <FieldShell className={t.fieldShellFlush}>
                    <label className={t.fieldInputLabel}>
                      <input
                        className={t.fieldInput}
                        type="text"
                        placeholder="Enter variable name"
                        value={mapping.variable}
                        onChange={(e) => updateMapping(index, "variable", e.target.value)}
                      />
                    </label>
                  </FieldShell>
                  {isDuplicate ? (
                    <div className={t.duplicateWarning}>
                      This variable name is already used in another mapping on this layer.
                    </div>
                  ) : null}
                </div>

                <div className={t.fieldBlock}>
                  <div className={t.fieldLabel}>Use layer field</div>
                  <FieldShell className={t.fieldShellFlush}>
                    <label className={t.fieldInputLabel}>
                      <div className={t.fieldSelectWrapper}>
                        <select
                          className={t.fieldSelect}
                          value={mapping.field}
                          onChange={(e) => updateMapping(index, "field", e.target.value)}
                        >
                          <option value="">Select field</option>
                          {sourceColumns.map((column) => (
                            <option key={column.name} value={column.name}>
                              {formatJoinOptionLabel(column.display_name || column.name, column._joined)}
                            </option>
                          ))}
                        </select>
                        <Icon icon="ChevronDown" className={t.selectCaretIcon}/>
                      </div>
                    </label>
                  </FieldShell>
                </div>

                <div className={t.redirectRow}>
                  <div className={t.redirectLabel}>Redirect on click</div>
                  <input
                    className={t.checkbox}
                    type="checkbox"
                    checked={Boolean(mapping.redirectOnClick)}
                    onChange={(e) => updateMapping(index, "redirectOnClick", e.target.checked)}
                  />
                </div>
              </div>
            );
          })}

          <div>
            <Button
              activeStyle="linkProse"
              onClick={addMapping}
            >
              <Icon icon="Plus" className={t.addIcon}/>
              Add filter variable
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default ClickFilterControl;
