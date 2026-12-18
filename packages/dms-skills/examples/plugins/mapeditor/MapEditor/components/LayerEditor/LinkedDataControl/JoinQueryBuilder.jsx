import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { get } from "lodash-es";
import { MapEditorContext } from "../../../../context";
import { UI, ThemeContext } from "~/dms/packages/dms/src";
import {
  JOIN_AGG_OPS,
  getJoinOutputKey,
  getJoinOutputLabel,
  getJoinOutputNameFromExpr,
} from "./constants";
import { joinEditorTheme } from "./JoinEditor.theme";

const { DraggableList } = UI;

const EMPTY_ARRAY = [];
// A native select drawn as a v6 field: same value, same onChange, a chevron on top.
const joinSelect = (t, Icon, value, onChange, options) => (
  <span className={t.selectWrap}>
    <select className={t.selectSm} value={value} onChange={onChange}>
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
const quoteAlias = (value) => `"${String(value).replace(/"/g, "")}"`;

const makeFilterRow = () => ({ column: "", operator: "in", valuesText: "" });
const getJoinFilterMode = (filterMode) => (filterMode === "any" ? "any" : "all");

const toSelectExpr = (columnConfig) => {
  if (!columnConfig?.name) return "";
  const outputKey = getJoinOutputKey(columnConfig);
  if (columnConfig.fn === "count") return `count(1)::int as ${quoteAlias(outputKey)}`;
  if (columnConfig.fn) return `${columnConfig.fn}(${columnConfig.name})::numeric as ${quoteAlias(outputKey)}`;
  if (outputKey && outputKey !== columnConfig.name) return `${columnConfig.name} as ${quoteAlias(outputKey)}`;
  return columnConfig.name;
};

const buildJoinQueryFilters = (filterRows) => {
  const filter = {};

  (filterRows || []).forEach((row) => {
    if (!row?.column) return;
    const values = String(row.valuesText || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);

    if (values.length) {
      filter[row.column] = values;
    }
  });

  return Object.keys(filter).length ? { filter } : {};
};

const buildColumnSummary = (columnConfig, index) => {
  if (columnConfig?.name) return getJoinOutputLabel(columnConfig);
  return `Output column ${index + 1}`;
};

const getDefaultExpanded = (columnConfig) => !columnConfig?.name;
const isGroupedColumnConfig = (columnConfig) => !columnConfig?.fn || !!columnConfig.group;
const getAggregateIcon = (fn) => {
  if (fn === "count") return "TallyMark";
  if (fn === "sum") return "Sum";
  if (fn === "avg") return "Avg";
  if (fn === "min" || fn === "max") return "TallyMark";
  return null;
};

// The query the join runs, written out for reading (display only; built from the saved query config).
const describeJoinQuery = (config, filterMode) => {
  const { query, source } = config || {};
  const columns = query?.columns || [];
  if (!columns.length) return "";
  const lines = [`select ${columns.join(",\n       ")}`];
  lines.push(`from ${source?.viewId ? `view ${source.viewId}` : `source ${source?.sourceId ?? "?"}`}`);
  const filter = query?.filters?.filter || {};
  const conditions = Object.keys(filter).map((column) => `${column} in (${filter[column].join(", ")})`);
  if (conditions.length) lines.push(`where ${conditions.join(filterMode === "any" ? "\n   or " : "\n  and ")}`);
  if (query?.groupBy?.length) lines.push(`group by ${query.groupBy.join(", ")}`);
  return lines.join("\n");
};

// What the status chip says: joined once both keys are set and at least one joined column goes into the tiles.
const getJoinStatus = (config) => {
  const tileCount = (config?.tileColumns || []).length;
  return {
    isMatched: !!(config?.featureKeyColumn && config?.joinColumn && tileCount),
    featureKeyColumn: config?.featureKeyColumn,
    joinColumn: config?.joinColumn,
    tileCount,
  };
};

function JoinQueryBuilder({ config, setLinkedDataConfig }) {
  const { theme, UI: themeUI } = React.useContext(ThemeContext) || {};
  const { Button, Icon, Switch } = themeUI;
  const t = { ...joinEditorTheme, ...(theme?.mapeditor?.joinEditor || {}) };
  const mapEditorContext = useContext(MapEditorContext) || {};
  const { pgEnv, useFalcor } = mapEditorContext;
  const falcorApi = typeof useFalcor === "function" ? useFalcor() : mapEditorContext;
  const falcor = falcorApi?.falcor;
  const falcorCache = falcorApi?.falcorCache || falcor?.getCache?.() || {};

  useEffect(() => {
    if (config.source.sourceId && falcor && pgEnv) {
      falcor.get(["uda", pgEnv, "sources", "byId", config.source.sourceId, "metadata"]);
    }
  }, [config.source.sourceId, falcor, pgEnv]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (!pickerRef.current?.contains(event.target)) {
        setIsPickerOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const joinColumns = useMemo(() => {
    let columns = get(falcorCache, [
      "uda", pgEnv, "sources", "byId", config.source.sourceId, "metadata", "value", "columns",
    ], []);
    if (!columns.length) {
      columns = get(falcorCache, [
        "uda", pgEnv, "sources", "byId", config.source.sourceId, "metadata", "value",
      ], []);
    }
    return Array.isArray(columns) ? columns.filter((col) => col?.name !== "wkb_geometry") : EMPTY_ARRAY;
  }, [config.source.sourceId, falcorCache, pgEnv]);

  const outputColumns = useMemo(() => {
    return (config.query.columns || []).map(getJoinOutputNameFromExpr).filter(Boolean);
  }, [config.query.columns]);
  const [expandedColumns, setExpandedColumns] = useState({});
  const [expandedFilters, setExpandedFilters] = useState({});
  const [columnSearch, setColumnSearch] = useState("");
  const [pendingColumnNames, setPendingColumnNames] = useState([]);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const pickerRef = useRef(null);

  const columnConfigs = config.query.columnConfigs || EMPTY_ARRAY;
  const filterRows = config.query.filterRows || EMPTY_ARRAY;
  const filterMode = getJoinFilterMode(config.query.filterMode);

  const syncJoinQuery = (
    nextColumnConfigs,
    nextFilterRows = filterRows,
    nextTileColumns = config.tileColumns,
    nextFilterMode = filterMode
  ) => {
    const cleanColumnConfigs = nextColumnConfigs.filter((columnConfig) => columnConfig?.name);
    const groupBy = cleanColumnConfigs
      .filter((columnConfig) => isGroupedColumnConfig(columnConfig))
      .map((columnConfig) => columnConfig.name);
    const columns = cleanColumnConfigs.map(toSelectExpr).filter(Boolean);
    const availableOutputColumns = columns.map(getJoinOutputNameFromExpr);

    setLinkedDataConfig((nextConfig) => {
      nextConfig.query.columnConfigs = nextColumnConfigs;
      nextConfig.query.filterRows = nextFilterRows;
      nextConfig.query.filterMode = getJoinFilterMode(nextFilterMode);
      nextConfig.query.groupBy = groupBy;
      nextConfig.query.columns = columns;
      nextConfig.query.filters = buildJoinQueryFilters(nextFilterRows);
      nextConfig.tileColumns = nextTileColumns.filter((column) => availableOutputColumns.includes(column));
      if (nextConfig.joinColumn && !availableOutputColumns.includes(nextConfig.joinColumn)) {
        nextConfig.joinColumn = "";
      }
    });
  };

  const updateColumnConfig = (index, key, value) => {
    const nextColumnConfigs = columnConfigs.map((columnConfig, columnIndex) =>
      columnIndex === index ? { ...columnConfig, [key]: value } : columnConfig
    );
    syncJoinQuery(nextColumnConfigs);
  };

  const removeColumnConfig = (index) => {
    const nextColumnConfigs = columnConfigs.filter((_, columnIndex) => columnIndex !== index);
    syncJoinQuery(nextColumnConfigs);
    setExpandedColumns((prev) =>
      Object.keys(prev).reduce((acc, key) => {
        const numericKey = Number(key);
        if (numericKey < index) acc[numericKey] = prev[key];
        if (numericKey > index) acc[numericKey - 1] = prev[key];
        return acc;
      }, {})
    );
  };

  const addSelectedColumn = () => {
    if (!pendingColumnNames.length) return;
    const nextColumnConfigs = [
      ...columnConfigs,
      ...pendingColumnNames
        .filter(Boolean)
        .map((name) => ({ name, alias: "", fn: "", group: false })),
    ];
    syncJoinQuery(nextColumnConfigs);
    setExpandedColumns((prev) =>
      pendingColumnNames.reduce((acc, _, offset) => ({
        ...acc,
        [columnConfigs.length + offset]: true,
      }), prev)
    );
    setPendingColumnNames([]);
    setColumnSearch("");
    setIsPickerOpen(false);
  };

  const expandAllColumns = () => {
    setExpandedColumns(
      columnConfigs.reduce((acc, _, index) => ({
        ...acc,
        [index]: true,
      }), {})
    );
  };

  const collapseAllColumns = () => {
    setExpandedColumns(
      columnConfigs.reduce((acc, _, index) => ({
        ...acc,
        [index]: false,
      }), {})
    );
  };

  const removeAllColumns = () => {
    syncJoinQuery([]);
    setExpandedColumns({});
  };

  const reorderColumnConfigs = (updatedItems) => {
    const nextColumnConfigs = updatedItems.map(({ columnConfig }) => columnConfig);
    syncJoinQuery(nextColumnConfigs);
    setExpandedColumns((prev) =>
      nextColumnConfigs.reduce((acc, _, index) => {
        acc[index] = prev[index] ?? getDefaultExpanded(nextColumnConfigs[index]);
        return acc;
      }, {})
    );
  };

  const addAllColumns = () => {
    const nextColumnConfigs = [
      ...columnConfigs.filter((columnConfig) => columnConfig.name),
      ...joinColumns
        .filter((column) => column?.name)
        .map((column) => ({ name: column.name, alias: "", fn: "", group: false })),
    ];
    syncJoinQuery(nextColumnConfigs);
    setExpandedColumns({});
    setPendingColumnNames([]);
    setColumnSearch("");
    setIsPickerOpen(false);
  };

  const toggleColumnExpanded = (index) => {
    setExpandedColumns((prev) => ({
      ...prev,
      [index]: !(prev[index] ?? getDefaultExpanded(columnConfigs[index])),
    }));
  };

  const togglePicker = useCallback(() => {
    setIsPickerOpen((prev) => !prev);
  }, []);

  const updateFilterRow = (index, key, value) => {
    const nextFilterRows = filterRows.map((row, rowIndex) =>
      rowIndex === index ? { ...row, [key]: value } : row
    );
    syncJoinQuery(columnConfigs, nextFilterRows);
  };

  const updateFilterMode = (nextMode) => {
    syncJoinQuery(columnConfigs, filterRows, config.tileColumns, nextMode);
  };

  const addFilterRow = () => {
    syncJoinQuery(columnConfigs, [...filterRows, makeFilterRow()]);
  };

  const removeFilterRow = (index) => {
    syncJoinQuery(columnConfigs, filterRows.filter((_, rowIndex) => rowIndex !== index));
    setExpandedFilters((prev) =>
      Object.keys(prev).reduce((acc, key) => {
        const numericKey = Number(key);
        if (numericKey < index) acc[numericKey] = prev[key];
        if (numericKey > index) acc[numericKey - 1] = prev[key];
        return acc;
      }, {})
    );
  };

  const toggleFilterExpanded = (index) => {
    setExpandedFilters((prev) => ({
      ...prev,
      [index]: !(prev[index] ?? true),
    }));
  };

  const availableColumns = useMemo(() => joinColumns.filter((column) => {
    const label = toOptionLabel(column.display_name, column.name).toLowerCase();
    const query = columnSearch.trim().toLowerCase();
    return !query || label.includes(query) || String(column.name || "").toLowerCase().includes(query);
  }), [joinColumns, columnSearch]);

  const everyColumnExpanded = columnConfigs.length && columnConfigs.every((columnConfig, index) => expandedColumns[index] ?? getDefaultExpanded(columnConfig));
  const queryText = describeJoinQuery(config, filterMode);
  const joinStatus = getJoinStatus(config);

  return (
    <>
      <section className={t.section}>
        <div className={t.sectionHead}>
          <p className={t.eyebrow}>joined columns</p>
          <span className={t.sectionActions}>
            <Button
              activeStyle='linkMeta'
              onClick={() => {
                if (everyColumnExpanded) {
                  collapseAllColumns();
                } else {
                  expandAllColumns();
                }
              }}
            >
              {everyColumnExpanded ? "collapse all" : "expand all"}
            </Button>
            <Button activeStyle='linkMeta' onClick={addAllColumns}>add all</Button>
            <Button activeStyle='linkMetaDanger' onClick={removeAllColumns}>remove all</Button>
          </span>
        </div>

        <div className={t.sectionBody}>
          <div ref={pickerRef} className={t.picker}>
            <div className={t.pickerSearchWrap}>
              <input
                className={t.pickerSearchInput}
                placeholder="Search columns"
                value={columnSearch}
                onFocus={() => setIsPickerOpen(true)}
                onChange={(e) => {
                  setColumnSearch(e.target.value);
                  if (!isPickerOpen) setIsPickerOpen(true);
                }}
              />
              <span className={t.pickerToggleWrap}>
                <Button activeStyle='iconInline' title={isPickerOpen ? "Close the column list" : "Open the column list"} onClick={togglePicker}>
                  <Icon icon="ChevronDown" className={isPickerOpen ? t.caretOpen : t.icon} />
                </Button>
              </span>
            </div>

            {isPickerOpen ? (
              <div className={t.pickerList}>
                {availableColumns.length ? availableColumns.map((column) => {
                  const label = toOptionLabel(column.display_name, column.name);
                  const isSelected = pendingColumnNames.includes(column.name);
                  return (
                    <button
                      key={column.name}
                      type="button"
                      className={`${t.pickerOption} ${
                        isSelected ? t.pickerOptionSelected : t.pickerOptionIdle
                      }`}
                      onClick={() => {
                        setPendingColumnNames((prev) => [...prev, column.name]);
                      }}
                    >
                      <span>{label}</span>
                    </button>
                  );
                }) : (
                  <div className={t.pickerEmpty}>No matching columns</div>
                )}
              </div>
            ) : null}

            <div className={t.pendingRow}>
              {pendingColumnNames.map((columnName, pendingIndex) => (
                <span key={`${columnName}_${pendingIndex}`} className={t.pendingChip}>
                  <span>{columnName}</span>
                  <Button
                    activeStyle='iconInline'
                    title="Remove"
                    onClick={() => setPendingColumnNames((prev) => prev.filter((_, index) => index !== pendingIndex))}
                  >
                    <Icon icon="XMark" className={t.iconSm} />
                  </Button>
                </span>
              ))}
              <Button activeStyle='small' disabled={!pendingColumnNames.length} onClick={addSelectedColumn}>
                <Icon icon="Plus" className={t.iconSm} />add
              </Button>
            </div>
          </div>
        </div>

        {columnConfigs.length ? (
          <DraggableList
            dataItems={columnConfigs.map((columnConfig, index) => ({ id: `${columnConfig.name || "column"}_${index}`, columnConfig, index }))}
            onChange={reorderColumnConfigs}
            renderItem={({ item }) => {
              const { columnConfig, index } = item;
              const isExpanded = expandedColumns[index] ?? getDefaultExpanded(columnConfig);
              const isGrouped = isGroupedColumnConfig(columnConfig);
              const aggregateIcon = getAggregateIcon(columnConfig.fn);
              const outputName = getJoinOutputNameFromExpr(toSelectExpr(columnConfig));
              const isInTiles = !!(toSelectExpr(columnConfig) && config.tileColumns.includes(outputName));
              return (
                <div>
                  <div className={isExpanded ? t.columnRowOpen : t.columnRow}>
                    <Icon icon="GripVertical" className={t.columnDragIcon} />
                    <span className={t.columnTitle}>{buildColumnSummary(columnConfig, index)}</span>
                    <span className={t.aggregateWrap} title="Aggregate">
                      <span className={t.aggregateFace}>
                        {aggregateIcon ? <Icon icon={aggregateIcon} className={t.aggregateIcon} /> : null}
                        {columnConfig.fn || "none"}
                        <Icon icon="ChevronDown" className={t.aggregateIcon} />
                      </span>
                      <select
                        aria-label="Aggregate"
                        className={t.aggregateSelect}
                        value={columnConfig.fn}
                        onChange={(e) => updateColumnConfig(index, "fn", e.target.value)}
                      >
                        {JOIN_AGG_OPS.map((aggOp) => (
                          <option key={aggOp || "none"} value={aggOp}>
                            {aggOp || "none"}
                          </option>
                        ))}
                      </select>
                    </span>
                    <Button
                      activeStyle={isGrouped ? 'iconInlineOn' : 'iconInline'}
                      onClick={() => {
                        if (!columnConfig.fn) return;
                        updateColumnConfig(index, "group", !columnConfig.group);
                      }}
                      title={!columnConfig.fn ? "Grouped automatically for raw columns" : (isGrouped ? "Grouping By" : "Group By")}
                    >
                      <Icon icon="Group" className={t.icon} />
                    </Button>
                    <Button
                      activeStyle='iconInline'
                      onClick={() => toggleColumnExpanded(index)}
                      title="Settings"
                    >
                      <Icon icon={isExpanded ? "ChevronDown" : "ChevronRight"} className={t.icon} />
                    </Button>
                    <Button
                      activeStyle='iconInlineDanger'
                      onClick={() => removeColumnConfig(index)}
                      title="Remove"
                    >
                      <Icon icon="XMark" className={t.icon} />
                    </Button>
                  </div>

                  {isExpanded ? (
                    <div className={t.columnSettings}>
                      <span className={t.settingLabel}>name</span>
                      <input
                        className={t.settingInput}
                        type="text"
                        placeholder={getJoinOutputLabel(columnConfig) || "Output name"}
                        value={columnConfig.alias || ""}
                        onChange={(e) => updateColumnConfig(index, "alias", e.target.value)}
                      />
                      <span className={t.settingLabel}>group</span>
                      <span className={t.switchRow} title={!columnConfig.fn ? "Grouped automatically for raw columns" : "Group"}>
                        <Switch
                          size="small"
                          label="Group"
                          disabled={!columnConfig.fn}
                          enabled={isGrouped}
                          setEnabled={() => {
                            if (!columnConfig.fn) return;
                            updateColumnConfig(index, "group", !columnConfig.group);
                          }}
                        />
                      </span>
                      <span className={t.settingLabel}>in tiles</span>
                      <span className={t.switchRow}>
                        <Switch
                          size="small"
                          label="Use in tile output"
                          enabled={isInTiles}
                          setEnabled={() => {
                            if (!outputName) return;
                            setLinkedDataConfig((nextConfig) => {
                              const currentTileColumns = new Set(nextConfig.tileColumns);
                              if (currentTileColumns.has(outputName)) {
                                currentTileColumns.delete(outputName);
                              } else {
                                currentTileColumns.add(outputName);
                              }
                              nextConfig.tileColumns = Array.from(currentTileColumns);
                            });
                          }}
                        />
                        <span className={t.switchText}>use in tile output</span>
                      </span>
                    </div>
                  ) : null}
                </div>
              );
            }}
          />
        ) : null}
      </section>

      <section className={t.section}>
        <div className={t.sectionHead}><p className={t.eyebrow}>join filters</p></div>
        <div className={t.row}>
          <span className={t.rowLabel}>Match</span>
          <div className={t.rowControl}>
            <span className={t.switchRow}>
              <span className={t.segWrap}>
                {[{ value: "all", name: "All" }, { value: "any", name: "Any" }].map((opt) => (
                  <Button
                    key={opt.value}
                    activeStyle={filterMode === opt.value ? 'segmentOn' : 'segment'}
                    onClick={() => updateFilterMode(opt.value)}
                  >
                    {opt.name}
                  </Button>
                ))}
              </span>
              <span className={t.matchSuffix}>of the following</span>
            </span>
          </div>
        </div>

        <div className={t.sectionBody}>
          {filterRows.map((row, index) => (
            <div key={index} className={t.conditionCard}>
              <div className={t.conditionHeader}>
                <div className={t.conditionSummary}>
                  <div className={t.conditionTitle}>Condition {index + 1}</div>
                  <div className={t.conditionSubtitle}>
                    {row.column || "No column"} {row.valuesText ? `• ${row.valuesText}` : ""}
                  </div>
                </div>
                <div className={t.conditionActions}>
                  <Button activeStyle='linkMetaDanger' onClick={() => removeFilterRow(index)}>
                    remove
                  </Button>
                  <Button
                    activeStyle='iconInline'
                    onClick={() => toggleFilterExpanded(index)}
                    title="Settings"
                  >
                    <Icon icon={(expandedFilters[index] ?? true) ? "ChevronDown" : "ChevronRight"} className={t.icon} />
                  </Button>
                </div>
              </div>

              {(expandedFilters[index] ?? true) ? (
                <div className={t.conditionBody}>
                  <span className={t.conditionFieldLabel}>column</span>
                  {joinSelect(t, Icon, row.column, (e) => updateFilterRow(index, "column", e.target.value), <>
                    <option value="">Please select a column...</option>
                    {joinColumns.map((column) => (
                      <option key={column.name} value={column.name}>
                        {toOptionLabel(column.display_name, column.name)}
                      </option>
                    ))}
                  </>)}

                  <span className={t.conditionFieldLabel}>operation</span>
                  {joinSelect(t, Icon, row.operator || "in", (e) => updateFilterRow(index, "operator", e.target.value), <>
                    <option value="in">contains</option>
                  </>)}

                  <span className={t.conditionFieldLabel}>value</span>
                  <input
                    className={t.conditionInput}
                    type="text"
                    placeholder="select..."
                    value={row.valuesText}
                    onChange={(e) => updateFilterRow(index, "valuesText", e.target.value)}
                  />
                </div>
              ) : null}
            </div>
          ))}

          <div className={t.addRow}>
            <Button activeStyle='linkProse' onClick={addFilterRow}>
              <Icon icon="Plus" className={t.icon} />add a condition
            </Button>
          </div>
        </div>
      </section>

      {queryText ? (
        <section className={t.section}>
          <div className={t.sectionHead}><p className={t.eyebrow}>query</p></div>
          <div className={t.queryPane}>{queryText}</div>
        </section>
      ) : null}

      <div className={t.statusRow}>
        {joinStatus.isMatched ? (
          <span className={t.statusGo}>
            <Icon icon="Check" className={t.iconSm} />
            joins on {joinStatus.featureKeyColumn} → {joinStatus.joinColumn} · {joinStatus.tileCount} in tiles
          </span>
        ) : (
          <span className={t.statusNeutral}>
            not joined yet: pick both keys and a column for the tiles
          </span>
        )}
      </div>
    </>
  );
}

export default JoinQueryBuilder;
