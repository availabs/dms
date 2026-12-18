import React, { useContext , useMemo, useEffect, Fragment }from 'react'
import {SymbologyContext} from '../../../'
import { MapEditorContext } from "../../../../context"
import { StyledControl } from '../ControlWrappers'
import {AddColumnSelectControl, controlTypes } from '../Controls'
import { isNumericColumnType } from "../../../../utils"
import { get, set } from 'lodash-es'
import { getJoinOutputKey, getJoinOutputLabel } from "../LinkedDataControl/constants"
import { ThemeContext } from "~/dms/packages/dms/src"
import { filterEditorTheme } from "./FilterEditor.theme"

const {simple: SimpleControl, select: SelectControl} = controlTypes;
function onlyUnique(value, index, array) {
  return array.indexOf(value) === index;
}
const getDiffColumns = (baseArray, subArray) => {
  return baseArray.filter(baseItem => !subArray.includes(baseItem))
}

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
        type: columnConfig?.fn ? "number" : "string",
        _joined: true,
      };
    })
    .filter(Boolean);
};


const FILTER_OPERATORS = {
  string: ["!=", "==" ],
  integer: ["!=", "<", "<=", "==", ">=", ">", "between" ],
  number: ["!=", "<", "<=", "==", ">=", ">", "between" ]
};

/**
 * Source metadata can arrive as normalized UI types (`string` / `number`) or
 * as database-native types (`varchar`, `text`, `bigint`, etc.). Normalize that
 * shape before choosing filter operators so the editor always has a matching
 * operator list.
 */
const STRING_COLUMN_TYPES = new Set([
  "string",
  "text",
  "varchar",
  "character varying",
  "char",
  "character",
  "uuid",
  "date",
  "timestamp",
  "timestamp without time zone",
  "timestamp with time zone",
  "bool",
  "boolean",
]);

/** Maps raw column metadata into the existing filter operator buckets. */
const getFilterColumnType = (type) => {
  if (isNumericColumnType(type)) {
    return "number";
  }
  if (typeof type === "string" && STRING_COLUMN_TYPES.has(type.trim().toLowerCase())) {
    return "string";
  }
  return "string";
};

export const ExistingFilterList = ({removeFilter, activeColumn, setActiveColumn}) => {
  const { state, setState } = React.useContext(SymbologyContext);
  const { theme, UI } = React.useContext(ThemeContext) || {};
  const { Button, Icon } = UI;
  const t = { ...filterEditorTheme, ...(theme?.mapeditor?.filterEditor || {}) };
  const layerType = get(
    state,
    `symbology.layers[${state.symbology.activeLayer}]['layer-type']`
  );

  const selectedInteractiveFilterIndex = get(
    state,
    `symbology.layers[${state.symbology.activeLayer}]['selectedInteractiveFilterIndex']`
  );

  const pathBase =
    layerType === "interactive"
        ? `['interactive-filters'][${selectedInteractiveFilterIndex}]`
        : ``;
  const existingFilter = get(
    state,
    `symbology.layers[${state.symbology.activeLayer}]${pathBase}.filter`,
    {}
  );

  const sourceId = get(
    state,
    `symbology.layers[${state.symbology.activeLayer}].source_id`
  );
  const { pgEnv, useFalcor } = useContext(MapEditorContext);
  const { falcor, falcorCache } = useFalcor();

  useEffect(() => {
    if (sourceId) {
      falcor.get([
        "uda", pgEnv, "sources", "byId", sourceId, "metadata"
    ]);
    }
  }, [sourceId]);

  const attributes = useMemo(() => {
    let columns = get(falcorCache, [
      "uda", pgEnv, "sources", "byId", sourceId, "metadata", "value", "columns"
    ], []);

    if (columns.length === 0) {
      columns = get(falcorCache, [
        "uda", pgEnv, "sources", "byId", sourceId, "metadata", "value"
      ], []);
    }
    const sourceColumns = Array.isArray(columns) ? columns : [];
    const joinedColumns = getJoinedColumnOptions(state, state.symbology.activeLayer);
    const existingNames = new Set(sourceColumns.map((column) => column?.name));
    return [
      ...sourceColumns,
      ...joinedColumns.filter((column) => !existingNames.has(column.name)),
    ];
  }, [sourceId, falcorCache, state]);

  // A value tag's × drops that value from the filter: the same write as unticking it in the value list.
  const removeFilterValue = (columnName, value) => {
    setState((draft) => {
      const filterObj = get(draft, `symbology.layers[${state.symbology.activeLayer}]${pathBase}.filter`);
      const current = filterObj?.[columnName]?.value;
      if (Array.isArray(current)) {
        filterObj[columnName].value = current.filter((filterVal) => filterVal !== value);
      }
    });
  };

  const filterColumns = Object.keys(existingFilter || {});
  if (!filterColumns.length) return null;

  return (
    <div className={t.filterList}>
      {filterColumns.map((selectedCol, i) => {
        const selectedColAttr = attributes?.find(attr => attr.name === selectedCol) || {};
        const filter = existingFilter[selectedCol];
        const isActive = activeColumn === selectedCol;

        const selectedColType = getFilterColumnType(selectedColAttr.type);
        const isEqualityOperator = selectedColType === "string" && ["!=", "=="].includes(filter.operator);
        const isBetweenOperator = filter.operator === "between";

        const display_name = attributes.find(attr => attr.name === selectedCol)?.display_name || selectedCol;
        let displayedValue = filter?.value;

        if(isEqualityOperator){
          if(Array.isArray(filter?.value)){
            displayedValue = filter?.value?.join(", ");
          }
        }
        else if(isBetweenOperator){
          if(Array.isArray(filter?.value)){
            displayedValue = filter?.value?.join(" and ");
          }
        }
        const valueTags = isEqualityOperator && Array.isArray(filter?.value) ? filter.value : null;
        const hasValue = displayedValue !== undefined && displayedValue !== null && displayedValue !== '';
        return (
          <div
            key={i}
            className={`${t.filterRow} ${isActive ? t.filterRowActive : ''}`}
            onClick={() => {setActiveColumn(selectedCol)}}
          >
            <div className={t.filterHead}>
              <span className={t.filterColumn} title={display_name}>{display_name}</span>
              <span className={t.filterOperator}>{filter.operator}</span>
              <Button
                activeStyle='iconInlineDanger'
                title="Remove filter"
                onClick={(e) => {
                  e.stopPropagation();
                  removeFilter(selectedCol)
                }}
              >
                <Icon icon="XMark" className={t.icon} />
              </Button>
            </div>
            <div className={t.filterValues}>
              {valueTags ? valueTags.map((value, vi) => (
                <span key={`${value}_${vi}`} className={t.filterTag}>
                  <span className={t.filterTagText}>{value}</span>
                  <Button
                    activeStyle='iconInline'
                    title="Remove value"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeFilterValue(selectedCol, value);
                    }}
                  >
                    <Icon icon="XMark" className={t.iconSm} />
                  </Button>
                </span>
              )) : hasValue ? (
                <span className={t.filterTag}><span className={t.filterTagText}>{displayedValue}</span></span>
              ) : (
                <span className={t.filterEmptyValue}>no value</span>
              )}
              {valueTags ? (
                <Button
                  activeStyle='small'
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveColumn(selectedCol);
                  }}
                >
                  <Icon icon="Plus" className={t.iconSm} />value
                </Button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
};


export function FilterBuilder({ path, params = {} }) {
  const { state, setState } = React.useContext(SymbologyContext);
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...filterEditorTheme, ...(theme?.mapeditor?.filterEditor || {}) };
  const [filterSearchValue, setFilterSearchValue] = React.useState("");
  const [debouncedFilterSearchValue, setDebouncedFilterSearchValue] = React.useState("");
  const { activeColumn: activeColumnName, setActiveColumn } = params;

  // Debounced deliberately high (600ms) — the debounced value drives a real DB
  // query (server-side `like` filter), so we only re-fetch once the user pauses
  // typing rather than on every keystroke. The raw input stays responsive.
  useEffect(() => {
    const timeoutId = setTimeout(() => {
      setDebouncedFilterSearchValue(filterSearchValue);
    }, 600);
    return () => clearTimeout(timeoutId);
  }, [filterSearchValue]);
  const { sourceId } = useMemo(
    () => ({
      sourceId: get(
        state,
        `symbology.layers[${state.symbology.activeLayer}].source_id`
      ),
    }),
    [state]
  );
  const { pgEnv, falcor, falcorCache } = useContext(MapEditorContext);

  useEffect(() => {
    if (sourceId) {
      falcor.get([
        "uda", pgEnv, "sources", "byId", sourceId, "metadata"
    ]);
    }
  }, [sourceId]);

  const attributes = useMemo(() => {
    let columns = get(falcorCache, [
      "uda", pgEnv, "sources", "byId", sourceId, "metadata", "value", "columns"
    ], []);

    if (columns.length === 0) {
      columns = get(falcorCache, [
        "uda", pgEnv, "sources", "byId", sourceId, "metadata", "value"
      ], []);
    }
    const sourceColumns = Array.isArray(columns) ? columns : [];
    const joinedColumns = getJoinedColumnOptions(state, state.symbology.activeLayer);
    const existingNames = new Set(sourceColumns.map((column) => column?.name));
    return [
      ...sourceColumns,
      ...joinedColumns.filter((column) => !existingNames.has(column.name)),
    ];
  }, [sourceId, falcorCache, state]);

  const activeAttr = useMemo(() => {
    return attributes.find((attr) => attr.name === activeColumnName);
  }, [activeColumnName]);

  const activeAttrType = activeAttr ? getFilterColumnType(activeAttr.type) : null;
  const filterOperators = activeAttrType ? (FILTER_OPERATORS[activeAttrType] || []) : [];
  const existingFilter = get(
    state,
    `symbology.layers[${state.symbology.activeLayer}]${path}`,
    {}
  );

  const valuePath = `${path}.${activeColumnName}.value`;
  const isBetweenOperator = existingFilter?.[activeColumnName]?.operator === "between";
  const isEqualityOperator = activeAttrType === "string" && ["!=", "=="].includes(existingFilter?.[activeColumnName]?.operator);

  const valueInputComponent = isEqualityOperator ? (
    <input
      className={t.searchInput}
      type='text'
      placeholder="Search values"
      value={filterSearchValue}
      onChange={(e) => {setFilterSearchValue(e.target.value)}}
    />
  ) : (
    <StyledControl>
      <SimpleControl path={valuePath + (isBetweenOperator ? "[0]" : "")} params={{default:''}}/>
    </StyledControl>
  );

  const valueLabel = isEqualityOperator ? "Search" : isBetweenOperator ? "Between" : "Value";

  return (
    <>
      {!activeColumnName && (
        <div className={t.addColumnRow}>
          <AddFilterColumn
            path={path}
            params={params}
            setActiveColumn={setActiveColumn}
          />
        </div>
      )}

      {activeColumnName && (
        <>
          <div className={t.builder}>
            <div className={t.builderRow}>
              <span className={t.builderLabel}>Column</span>
              <span className={t.builderValue}>{activeAttr.display_name ?? activeColumnName}</span>
            </div>
            <div className={t.builderRow}>
              <span className={t.builderLabel}>Operator</span>
              <div className={t.builderControl}>
                <StyledControl>
                  <SelectControl
                    path={`${path}.${activeColumnName}.operator`}
                    params={{
                      options: filterOperators.map((operator) => ({
                        value: operator,
                        name: operator,
                      })),
                    }}
                  />
                </StyledControl>
              </div>
            </div>
            <div className={t.builderRow}>
              <span className={t.builderLabel}>{valueLabel}</span>
              <div className={t.builderControl}>{valueInputComponent}</div>
            </div>
            {
              isBetweenOperator &&
                <div className={t.builderRow}>
                  <span className={t.builderLabel}>And</span>
                  <div className={t.builderControl}>
                    <StyledControl>
                      <SimpleControl path={valuePath + "[1]"} params={{default:''}}/>
                    </StyledControl>
                  </div>
                </div>
            }
          </div>
          {
            isEqualityOperator &&
              <EqualityFilterValueList params={params} path={valuePath} filterSearchValue={debouncedFilterSearchValue}/>
          }
        </>
      )}
    </>
  );
}

function AddFilterColumn({ path, params = {}, setActiveColumn }) {
  const { state, setState } = React.useContext(SymbologyContext);
  const existingFilter = get(
    state,
    `symbology.layers[${state.symbology.activeLayer}].${path}`,
    params.default || params?.options?.[0]?.value || {}
  );

  const existingFilterColumns = Object.keys(existingFilter);

  // A column already driven by a Dynamic Filter (Legend panel checkboxes) can't
  // also take a static filter — the two get ANDed server-side and, unless their
  // values happen to match, produce an always-empty result. Keep them mutually
  // exclusive per column by hiding dynamic-filter columns from this dropdown.
  const existingDynamicFilterColumns = get(
    state,
    `symbology.layers[${state.symbology.activeLayer}]['dynamic-filters']`,
    []
  ).map((dynamicFilter) => dynamicFilter.column_name);

  const sourceId = get(
    state,
    `symbology.layers[${state.symbology.activeLayer}].source_id`
  );
  const { pgEnv, falcor, falcorCache } = useContext(MapEditorContext);

  useEffect(() => {
    if (sourceId) {
      falcor.get([
        "uda", pgEnv, "sources", "byId", sourceId, "metadata"
    ]);
    }
  }, [sourceId]);

  const attributes = useMemo(() => {
    let columns = get(falcorCache, [
      "uda", pgEnv, "sources", "byId", sourceId, "metadata", "value", "columns"
    ], []);

    if (columns.length === 0) {
      columns = get(falcorCache, [
        "uda", pgEnv, "sources", "byId", sourceId, "metadata", "value"
      ], []);
    }
    const sourceColumns = Array.isArray(columns) ? columns : [];
    const joinedColumns = getJoinedColumnOptions(state, state.symbology.activeLayer);
    const existingNames = new Set(sourceColumns.map((column) => column?.name));
    return [
      ...sourceColumns,
      ...joinedColumns.filter((column) => !existingNames.has(column.name)),
    ];
  }, [sourceId, falcorCache, state]);

  const attributeNames = useMemo(
    () =>
      attributes
        .filter((d) => !["wkb_geometry"].includes(d))
        .map((attr) => attr.name),
    [attributes]
  );

  const availableFilterColumns = getDiffColumns(
    attributeNames,
    existingFilterColumns.concat(existingDynamicFilterColumns)
  ).map((colName) => {
    const newAttr = attributes.find((attr) => attr.name === colName);
    return { value: colName, label: newAttr?.display_name || colName, _joined: newAttr?._joined };
  }); 
  
  const DEFAULT_STRING_FILTER = {
    operator: "==",
    value: [],
  }

  const DEFAULT_NUM_FILTER = {
    operator: "==",
    value: ""
  }

  return (
    <AddColumnSelectControl
      label="Add column"
      setState={(newColumn) => {
        setState((draft) => {
          if (newColumn !== "") {
            const newAttr = attributes.find(attr => attr.name === newColumn);
            let newValue = {
              ...DEFAULT_STRING_FILTER,
              columnName: newColumn,
            };
            if(getFilterColumnType(newAttr?.type) !== "string") {
              newValue = {
                ...DEFAULT_NUM_FILTER,
                columnName: newColumn,
              }
            }

            set(
              draft,
              `symbology.layers[${state.symbology.activeLayer}].${path}.${newColumn}`,
              newValue
            );
          }
        });
        setActiveColumn(newColumn);
      }}
      availableColumnNames={availableFilterColumns}
    />
  );
}


function EqualityFilterValueList({params, path, filterSearchValue}) {
  const { theme, UI } = React.useContext(ThemeContext) || {};
  const { Icon } = UI;
  const t = { ...filterEditorTheme, ...(theme?.mapeditor?.filterEditor || {}) };
  const { pgEnv, useFalcor } = useContext(MapEditorContext);
  const { falcor, falcorCache } = useFalcor();
  const { state, setState } = React.useContext(SymbologyContext);
  const {activeColumn: activeColumnName, setActiveColumn} = params;
  const { viewId, sourceId, effectiveViewId } = useMemo(
    () => {
      const layerBase = `symbology.layers[${state.symbology.activeLayer}]`;
      const geoViewId = get(state, `${layerBase}.view_id`);
      const joinConfig = get(state, `${layerBase}.join`) ?? get(state, `${layerBase}['linked-data']`, null);
      const joinViewId = joinConfig?.source?.viewId ?? null;
      const joinTileColumns = new Set(Array.isArray(joinConfig?.tileColumns) ? joinConfig.tileColumns : []);
      const colKey = (activeColumnName || '').split('AS ')[0].trim();
      return {
        viewId: geoViewId,
        sourceId: get(state, `${layerBase}.source_id`),
        effectiveViewId: joinViewId && joinTileColumns.has(colKey) ? joinViewId : geoViewId,
      };
    },
    [state, activeColumnName]
  );

  useEffect(() => {
    if (sourceId) {
      falcor.get([
        "uda", pgEnv, "sources", "byId", sourceId, "metadata"
      ]);
    }
  }, [sourceId]);

  const columnKey = (activeColumnName).split('AS ')[0];
  const trimmedSearch = (filterSearchValue || "").trim();
  const options = JSON.stringify({
    groupBy: [columnKey],
    exclude: { [columnKey]: ['null'] },
    // Deterministic ordering so the LIMIT 500 below returns a stable,
    // alphabetical slice instead of an arbitrary set of rows.
    orderBy: { [columnKey]: 'asc' },
    // When the user searches, filter server-side so matches beyond the first
    // 500 distinct values are found — the list no longer post-filters a fixed
    // local batch. The LIMIT 500 stays as the base cap either way.
    ...(trimmedSearch ? { like: { [columnKey]: `%${trimmedSearch}%` } } : {}),
  })

  const [isLoading, setIsLoading] = React.useState(false);
  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    falcor.get([
      "uda",
      pgEnv,
      "viewsById",
      effectiveViewId,
      "options",
      options,
      "dataByIndex",
      { from: 0, to: 500 },
      [activeColumnName, "count(1)::int as count"],
    ]).then(() => {
      if (!cancelled) setIsLoading(false);
    });
    return () => { cancelled = true; };
  }, [falcor, pgEnv, effectiveViewId, activeColumnName, options]);

  const sampleData = useMemo(() => {
    return Object.values(
      get(
        falcorCache,
        ["uda", pgEnv, "viewsById", effectiveViewId, "options", options, "dataByIndex"],
        {}
      )
    );
  }, [pgEnv, falcorCache, effectiveViewId, options]);

  const sampleRows = useMemo(() => {
    return sampleData
      ?.map(row => row[activeColumnName])
      ?.filter((item) => typeof item === 'string' && item !== "null")
      ?.filter(onlyUnique);
  }, [sampleData, activeColumnName]);
  sampleRows.sort();

  const currentFilterValue = get(
    state,
    `symbology.layers[${state.symbology.activeLayer}].${path}`,
    params.default || params?.options?.[0]?.value
  );

  if (isLoading) {
    return (
      <div className={t.valuesLoading}>
        <span className={t.valuesLoadingIcon} />
        Loading…
      </div>
    );
  }

  if (!sampleRows.length) return null;

  // Filtering is done server-side via the `like` option above, so the list
  // renders the fetched rows directly (no client-side substring filter).
  return (
    <div className={t.valuesList}>
      {sampleRows.map((sampleValue, i) => {
        const isValueSelected = currentFilterValue?.includes(sampleValue)
        return (
          <div
            key={i}
            role="checkbox"
            aria-checked={!!isValueSelected}
            className={`${t.valueOption} ${isValueSelected ? t.valueOptionSelected : ''}`}
            onClick={() =>
              setState((draft) => {

                const newValue = isValueSelected
                  ? currentFilterValue.filter(
                      (filterVal) => filterVal !== sampleValue
                    )
                  : [...(Array.isArray(currentFilterValue) ? currentFilterValue : []), sampleValue];
                  // : [...currentFilterValue, sampleValue];
                set(
                  draft,
                  `symbology.layers[${state.symbology.activeLayer}].${path}`,
                  newValue
                );
              })
            }
          >
            <span className={isValueSelected ? t.valueCheckOn : t.valueCheck}>
              {isValueSelected ? <Icon icon="Check" className={t.valueCheckIcon} /> : null}
            </span>
            <span className={t.valueOptionLabel}>
              {sampleValue}
            </span>
          </div>
        );
      })}
    </div>
  );
}
