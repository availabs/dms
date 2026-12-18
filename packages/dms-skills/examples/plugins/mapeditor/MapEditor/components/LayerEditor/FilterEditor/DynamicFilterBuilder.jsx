import React, { useContext , useMemo, useEffect, Fragment }from 'react'
import {SymbologyContext} from '../../../'
import { MapEditorContext } from "../../../../context"
import { ThemeContext } from "~/dms/packages/dms/src"
import {AddColumnSelectControl, controlTypes } from '../Controls'
import { get, set } from 'lodash-es'
import { getJoinOutputKey, getJoinOutputLabel } from "../LinkedDataControl/constants";
import { filterEditorTheme } from "./FilterEditor.theme"
const DEFAULT_STRING_FILTER = {
  operator: "==",
  value: [],
}

const DEFAULT_NUM_FILTER = {
  operator: "==",
  value: ""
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
}

export const DynamicFilterBuilder = ({path, params={}}) => {
  const { pgEnv, useFalcor } = useContext(MapEditorContext);
  const { falcor, falcorCache } = useFalcor();
  const { UI, theme } = useContext(ThemeContext) || {};
  const t = { ...filterEditorTheme, ...(theme?.mapeditor?.filterEditor || {}) };
  const { DndList } = UI;
  const { state, setState } = React.useContext(SymbologyContext);

  const { existingFilter, existingDynamicFilter, sourceId } = useMemo(() => {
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

    return {
      existingFilter: get(
        state,
        `symbology.layers[${state.symbology.activeLayer}]${pathBase}['filter']`,
        params.default || params?.options?.[0]?.value || {}
      ),
      existingDynamicFilter: get(
        state,
        `symbology.layers[${state.symbology.activeLayer}]${path}`,
        []
      ),
      sourceId: get(
        state,
        `symbology.layers[${state.symbology.activeLayer}].source_id`
      )
    }
  }, [state, path, params])

  const existingFilterColumns = Object.keys(existingFilter);
  const existingDynamicColumns = existingDynamicFilter.map(filterCol => filterCol.column_name);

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
    existingFilterColumns.concat(existingDynamicColumns)
  ).map((colName) => {
    const newAttr = attributes.find((attr) => attr.name === colName);
    return { value: colName, label: newAttr?.display_name || colName, _joined: newAttr?._joined };
  }); 

  return (
    <div className={t.dynamicOuter}>
        <div className={t.addColumnRow}>
          <AddColumnSelectControl
            label="Add column"
            setState={(newColumn) => {
              setState((draft) => {
                if (newColumn !== "") {
                  const newAttr = attributes.find(attr => attr.name === newColumn);
                  set(
                    draft,
                    `symbology.layers[${state.symbology.activeLayer}]${path}`,
                    existingDynamicFilter
                      ? [...existingDynamicFilter, { column_name: newColumn, display_name: newAttr?.display_name || newColumn }]
                      : [{ column_name: newColumn, display_name: newAttr?.display_name || newColumn }]
                  );
                }
              });
            }}
            availableColumnNames={availableFilterColumns}
          />
        </div>
        {existingDynamicFilter.length > 0 && <div className={t.dynamicList}>
          <ExistingColumnList 
            DndList={DndList}
            selectedColumns={existingDynamicFilter}  
            reorderAttrs={(start, end) => {
              const sections = [...existingDynamicFilter];
              const [item] = sections.splice(start, 1);
              sections.splice(end, 0, item);
              setState((draft) => {
                set(
                  draft,
                  `symbology.layers[${state.symbology.activeLayer}]${path}`,
                  sections
                );
              });
            }}
            removeAttr={(columnName) => {
              setState((draft) => {
                set(
                  draft,
                  `symbology.layers[${state.symbology.activeLayer}]${path}`,
                  existingDynamicFilter.filter((colObj) => colObj.column_name !== columnName)
                );
              })
            }}
            renameAttr={({columnName, displayName}) => {
              const newColumns = [...existingDynamicFilter];
              const columnIndex = newColumns.findIndex(colObj => colObj.column_name === columnName);
              const [item] = newColumns.splice(columnIndex, 1);
              const newItem = {...item};
              newItem.display_name = displayName;
              newColumns.splice(columnIndex, 0, newItem);
              setState((draft) => {
                set(
                  draft,
                  `symbology.layers[${state.symbology.activeLayer}]${path}`,
                  newColumns
                );
              })
            }}
            setZoomToFilterBounds={(columnName, zoomToFilterBounds) => {
              const newColumns = [...existingDynamicFilter];
              const columnIndex = newColumns.findIndex(colObj => colObj.column_name === columnName);
              const [item] = newColumns.splice(columnIndex, 1);
              const newItem = {...item};
              newItem.zoomToFilterBounds = zoomToFilterBounds;
              newColumns.splice(columnIndex, 0, newItem);
              setState((draft) => {
                set(
                  draft,
                  `symbology.layers[${state.symbology.activeLayer}]${path}`,
                  newColumns
                );
                if(!zoomToFilterBounds) {
                  set(
                    draft,
                    `symbology.layers.zoomToFilterBounds`,
                    []
                  );
                }
              })
            }}
          />
        </div>}
    </div>

  )
}

export const ExistingColumnList = ({
  DndList,
  selectedColumns,
  reorderAttrs,
  removeAttr,
  renameAttr,
  setZoomToFilterBounds,
}) => {
  const { theme, UI } = React.useContext(ThemeContext) || {};
  const { Button, Icon, Switch } = UI;
  const t = { ...filterEditorTheme, ...(theme?.mapeditor?.filterEditor || {}) };
  return (
    <DndList onDrop={reorderAttrs}>
      {selectedColumns?.map((selectedColumn, i) => {
        return (
          <div
            key={i}
            className={t.dynamicCard}
          >
            <div className={t.dynamicHead}>
              <Icon icon="GripVertical" className={t.dynamicGrip} />
              <span className={t.dynamicColumn} title={selectedColumn.column_name}>
                {selectedColumn.column_name}
              </span>
              <Button
                activeStyle='iconInlineDanger'
                title="Remove dynamic filter"
                onClick={() => {
                  removeAttr(selectedColumn.column_name);
                }}
              >
                <Icon icon="XMark" className={t.icon} />
              </Button>
            </div>
            <div className={t.dynamicRow}>
              <span className={t.dynamicLabel}>display name</span>
              <input
                type="text"
                className={t.dynamicInput}
                value={selectedColumn.display_name}
                onChange={(e) => {
                  renameAttr({
                    columnName: selectedColumn.column_name,
                    displayName: e.target.value,
                  });
                }}
              />
            </div>
            <div className={t.dynamicRow}>
              <span className={t.dynamicLabel}>zoom to</span>
              <span className={t.dynamicSwitchRow}>
                <Switch
                  size="small"
                  label="Zoom to the filtered features"
                  enabled={!!selectedColumn.zoomToFilterBounds}
                  setEnabled={() => {
                    setZoomToFilterBounds(selectedColumn.column_name, !selectedColumn.zoomToFilterBounds)
                  }}
                />
              </span>
            </div>
          </div>
        );
      })}
    </DndList>
  );
};
