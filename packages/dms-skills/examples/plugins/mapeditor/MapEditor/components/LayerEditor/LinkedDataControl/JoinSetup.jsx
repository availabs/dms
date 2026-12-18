import React, { useContext, useEffect, useMemo } from "react";
import { get } from "lodash-es";
import { SymbologyContext } from "../../../";
import { MapEditorContext } from "../../../../context";
import { getAttributes } from "../../../../attributes";
import { getJoinOutputKey, getJoinOutputLabel } from "./constants";
import { ThemeContext } from "~/dms/packages/dms/src";
import { joinEditorTheme } from "./JoinEditor.theme";
const EMPTY_ARRAY = [];
// A native select drawn as a v6 field: same value, same onChange, a chevron on top.
const joinSelect = (t, Icon, value, onChange, options, mono = false) => (
  <span className={t.selectWrap}>
    <select className={mono ? t.selectMono : t.select} value={value} onChange={onChange}>
      {options}
    </select>
    <Icon icon="ChevronDown" className={t.selectIcon} />
  </span>
);
const toOptionLabel = (...values) => {
  for (const value of values) {
    if (typeof value === "string" || typeof value === "number") return String(value);
    if (value && typeof value === "object" && "value" in value) {
      const nestedValue = value.value;
      if (typeof nestedValue === "string" || typeof nestedValue === "number") {
        return String(nestedValue);
      }
    }
  }
  return "";
};

function JoinSetup({ config, setLinkedDataConfig }) {
  const { state } = useContext(SymbologyContext);
  const { theme, UI } = React.useContext(ThemeContext) || {};
  const { Icon } = UI;
  const t = { ...joinEditorTheme, ...(theme?.mapeditor?.joinEditor || {}) };
  const mapEditorContext = useContext(MapEditorContext) || {};
  const { pgEnv, useFalcor } = mapEditorContext;
  const falcorApi = typeof useFalcor === "function" ? useFalcor() : mapEditorContext;
  const falcor = falcorApi?.falcor;
  const falcorCache = falcorApi?.falcorCache || falcor?.getCache?.() || {};

  const activeLayerId = state?.symbology?.activeLayer;
  const sourceId = get(state, `symbology.layers[${activeLayerId}].source_id`);

  useEffect(() => {
    async function fetchSources() {
      const lengthPath = ["uda", pgEnv, "sources", "length"];
      const resp = await falcor.get(lengthPath);
      await falcor.get([
        "uda", pgEnv, "sources", "byIndex",
        { from: 0, to: get(resp.json, lengthPath, 0) - 1 },
        ["source_id", "name", "display_name"],
      ]);
    }

    if (falcor && pgEnv) {
      fetchSources();
    }
  }, [falcor, pgEnv]);

  useEffect(() => {
    if (sourceId && falcor && pgEnv) {
      falcor.get(["uda", pgEnv, "sources", "byId", sourceId, "metadata"]);
    }
  }, [falcor, pgEnv, sourceId]);

  useEffect(() => {
    async function fetchViews() {
      const lengthPath = ["uda", pgEnv, "sources", "byId", config.source.sourceId, "views", "length"];
      const resp = await falcor.get(lengthPath);
      await falcor.get([
        "uda", pgEnv, "sources", "byId", config.source.sourceId, "views", "byIndex",
        { from: 0, to: get(resp.json, lengthPath, 0) - 1 },
        ["view_id", "version", "_created_timestamp", "_modified_timestamp"],
      ]);
    }

    if (config.source.sourceId && falcor && pgEnv) {
      fetchViews();
      falcor.get(["uda", pgEnv, "sources", "byId", config.source.sourceId, "metadata"]);
    }
  }, [config.source.sourceId, falcor, pgEnv]);

  const featureColumns = useMemo(() => {
    let columns = get(falcorCache, [
      "uda", pgEnv, "sources", "byId", sourceId, "metadata", "value", "columns",
    ], []);
    if (!columns.length) {
      columns = get(falcorCache, [
        "uda", pgEnv, "sources", "byId", sourceId, "metadata", "value",
      ], []);
    }
    return Array.isArray(columns) ? columns.filter((col) => col?.name !== "wkb_geometry") : EMPTY_ARRAY;
  }, [falcorCache, pgEnv, sourceId]);

  const sources = useMemo(() => {
    return Object.values(get(falcorCache, ["uda", pgEnv, "sources", "byIndex"], {}))
      .map((ref) => getAttributes(get(falcorCache, ref.value, {})))
      .filter((source) => source?.source_id);
  }, [falcorCache, pgEnv]);

  const joinViews = useMemo(() => {
    return Object.values(get(falcorCache, ["uda", pgEnv, "sources", "byId", config.source.sourceId, "views", "byIndex"], {}))
      .map((ref) => getAttributes(get(falcorCache, ref.value, {})))
      .filter((view) => view?.view_id);
  }, [config.source.sourceId, falcorCache, pgEnv]);

  const joinOutputColumns = useMemo(() => {
    return (config.query.columnConfigs || [])
      .map((columnConfig) => {
        const value = getJoinOutputKey(columnConfig);
        if (!value) return null;
        return {
          value,
          label: getJoinOutputLabel(columnConfig),
        };
      })
      .filter(Boolean);
  }, [config.query.columnConfigs]);

  return (
    <>
      <div className={t.row}>
        <span className={t.rowLabel}>Source</span>
        <div className={t.rowControl}>
          {joinSelect(t, Icon, config.source.sourceId ?? "", (e) =>
              setLinkedDataConfig((nextConfig) => {
                nextConfig.source.sourceId = e.target.value ? +e.target.value : null;
                nextConfig.source.viewId = null;
                nextConfig.source.env = pgEnv || null;
                nextConfig.joinColumn = "";
                nextConfig.query.columns = [];
                nextConfig.query.groupBy = [];
                nextConfig.query.columnConfigs = [];
                nextConfig.query.filterRows = [];
                nextConfig.query.filterMode = "all";
                nextConfig.query.filters = {};
                nextConfig.tileColumns = [];
              }), <>
            <option value="">Select join source</option>
            {sources.map((source) => (
              <option key={source.source_id} value={source.source_id}>
                {toOptionLabel(source.display_name, source.name, source.source_id)}
              </option>
            ))}
          </>)}
        </div>
      </div>

      <div className={t.row}>
        <span className={t.rowLabel}>Version</span>
        <div className={t.rowControl}>
          {joinSelect(t, Icon, config.source.viewId ?? "", (e) =>
              setLinkedDataConfig((nextConfig) => {
                nextConfig.source.viewId = e.target.value ? +e.target.value : null;
              }), <>
            <option value="">Select join view</option>
            {joinViews.map((view) => (
              <option key={view.view_id} value={view.view_id}>
                {toOptionLabel(view.version, view.view_id)}
              </option>
            ))}
          </>)}
        </div>
      </div>

      <div className={t.row}>
        <span className={t.rowLabel}>Keys</span>
        <div className={t.rowControl}>
          <div className={t.keysGrid}>
            {joinSelect(t, Icon, config.featureKeyColumn, (e) =>
                setLinkedDataConfig((nextConfig) => {
                  nextConfig.featureKeyColumn = e.target.value;
                }), <>
              <option value="">geometry key</option>
              {featureColumns.map((column) => (
                <option key={column.name} value={column.name}>
                  {toOptionLabel(column.display_name, column.name)}
                </option>
              ))}
            </>, true)}
            <Icon icon="ArrowRight" className={t.keysArrow} />
            {joinSelect(t, Icon, config.joinColumn, (e) =>
                setLinkedDataConfig((nextConfig) => {
                  nextConfig.joinColumn = e.target.value;
                }), <>
              <option value="">join output</option>
              {joinOutputColumns.map((column) => (
                <option key={column.value} value={column.value}>
                  {column.label}
                </option>
              ))}
            </>, true)}
          </div>
          <p className={t.rowHint}>The layer’s key column, then the joined output it matches.</p>
        </div>
      </div>
    </>
  );
}

export default JoinSetup;
