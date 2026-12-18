import React, { useContext , useMemo, useEffect }from 'react'
import { SymbologyContext } from "../../../";
import { MapEditorContext } from "../../../../context"
import { ThemeContext } from "~/dms/packages/dms/src";


import {AddColumnSelectControl} from "../Controls"
import { get, set } from 'lodash-es'
import { isNumericColumnType } from '../../../../utils'
import { getJoinOutputKey, getJoinOutputLabel } from "../LinkedDataControl/constants";
import { filterGroupControlTheme } from "./FilterGroupControl.theme";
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
}

export function ColumnSelectControl({path, params={}, setFilterGroupLegendColumn}) {
  const { state, setState } = React.useContext(SymbologyContext);
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { DndList, Button } = UI;
  const t = { ...filterGroupControlTheme, ...(theme?.mapeditor?.filterGroupControl || {}) };

  const pathBase =
    params?.version === "interactive"
      ? `symbology.layers[${state.symbology.activeLayer}]${params.pathPrefix}`
      : `symbology.layers[${state.symbology.activeLayer}]`;

  const { selectedColumns, layerType,filterGroupLegendColumn } = useMemo(() => {
    return {
      selectedColumns: get(state, `${pathBase}.${path}`),
      layerType: get(state, `${pathBase}['layer-type']`),
      filterGroupLegendColumn: get(state, `${pathBase}['filter-group-legend-column']`)
    };
  }, [state, path, params]);

  const viewId = get(state,`symbology.layers[${state.symbology.activeLayer}].view_id`)
  const sourceId = get(state,`symbology.layers[${state.symbology.activeLayer}].source_id`);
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

    if(params.onlyTypedAttributes) {
      columns = columns.filter(d => {
        if(layerType === 'choropleth' && !isNumericColumnType(d.type)){
          return false
        }
        return true
      })
    }

    const sourceColumns = Array.isArray(columns) ? columns : [];
    const joinedColumns = getJoinedColumnOptions(state, state.symbology.activeLayer).filter((column) => {
      if(layerType === 'choropleth' && params.onlyTypedAttributes && !isNumericColumnType(column.type)){
        return false;
      }
      return true;
    });
    const existingNames = new Set(sourceColumns.map((column) => column?.name));

    return [
      ...sourceColumns,
      ...joinedColumns.filter((column) => !existingNames.has(column.name)),
    ];
  }, [sourceId, falcorCache, state, layerType, params.onlyTypedAttributes]);
  
  const attributeNames = useMemo(
    () =>
      attributes
        .map((attr) => attr.name),
    [attributes]
  );

  useEffect(() => {
    if(selectedColumns === undefined) {
      if(!params.default){
        setState((draft) => {
          set(
            draft,
            `${pathBase}.${path}`,
            attributes
              .filter((d) => !["wkb_geometry"].includes(d.name))
              .map((attr) => ({
                column_name: attr.name,
                display_name: attr?.display_name || attr.name,
              }))
          );
        });
      } else {
        setState((draft) => {
          set(
            draft,
            `${pathBase}.${path}`,
            attributes
              .filter(attr => attr.name === params.default)
              .map((attr) => ({
                column_name: attr.name,
                display_name: attr?.display_name || attr.name,
              }))
          );
        });
      }
    }
  }, [attributes]);

  const selectedColumnNames = useMemo(() => {
    return selectedColumns ? (typeof selectedColumns[0] === "string"
      ? selectedColumns
      : selectedColumns.map((columnObj) => columnObj?.column_name)) : undefined;
  }, [selectedColumns]);
  const availableColumnNames = useMemo(() => {
    return (
      selectedColumnNames
        ? getDiffColumns(attributeNames, selectedColumnNames)
        : attributeNames
    ).filter((d) => !["wkb_geometry"].includes(d));
  }, [selectedColumnNames, attributeNames]); 

  React.useEffect(() => {
    falcor.get([
      "uda",
      pgEnv,
      "viewsById",
      viewId,
      "dataByIndex",
      {"from":0, "to": 100},
      selectedColumnNames
    ])
  }, [falcor, pgEnv, viewId, selectedColumnNames]);


  return (
    <div className={t.columnSelect}>
      <div className={t.addColumnWrapper}>
        <AddColumnSelectControl
          setState={(newColumn) => {
            setState((draft) => {
              if (newColumn !== "") {
                const newAttr = attributes.find(attr => attr.name === newColumn);
                set(
                  draft,
                  `${pathBase}.${path}`,
                  selectedColumns
                    ? [...selectedColumns, { column_name: newColumn, display_name: newAttr?.display_name || newColumn }]
                    : [{ column_name: newColumn, display_name: newAttr?.display_name || newColumn }]
                );
              }
            });
          }}
          availableColumnNames = { 
            availableColumnNames.map(colName => {
              const newAttr = attributes.find(attr => attr.name === colName);
              return { value: colName, label: newAttr?.display_name || colName, _joined: newAttr?._joined };
            }) 
          }
        />
      </div>
      <div className={t.bulkActions}>
        <Button
          activeStyle='small'
          disabled={availableColumnNames?.length === 0}
          onClick={() => {
            setState(draft => {
              set(
                draft,
                `${pathBase}.${path}`,
                attributes
                  .filter((d) => !["wkb_geometry"].includes(d.name))
                  .map((attr) => ({
                    column_name: attr.name,
                    display_name: attr?.display_name || attr.name,
                  }))
              );
            })

          }}
        >
          Add All Columns
        </Button>
        <Button
          activeStyle='smallDanger'
          disabled={selectedColumnNames?.length === 0}
          onClick={() => {
            setState(draft => {
              set(
                draft,
                `${pathBase}.${path}`,
                []
              );
            })

          }}
        >
          Remove All Columns
        </Button>
      </div>
      <ExistingColumnList
      filterGroupLegendColumn={filterGroupLegendColumn}
        setFilterGroupLegendColumn={setFilterGroupLegendColumn}
        selectedColumns={selectedColumns}
        reorderAttrs={(start, end) => {
          const sections = [...selectedColumns];
          const [item] = sections.splice(start, 1);
          sections.splice(end, 0, item);
          
          setState((draft) => {
            set(
              draft,
              `${pathBase}.${path}`,
              sections
            );
          });
        }}
        renameAttr={({columnName, displayName}) => {
          const newColumns = [...selectedColumns];
          const columnIndex = newColumns.findIndex(colObj => colObj.column_name === columnName);
          const [item] = newColumns.splice(columnIndex, 1);
          const newItem = {...item};
          newItem.display_name = displayName;
          newColumns.splice(columnIndex, 0, newItem);
          setState((draft) => {
            set(
              draft,
              `${pathBase}.${path}`,
              newColumns
            );
          })
        }}
        removeAttr={(columnName) => {
          //console.log('column_name', columnName, selectedColumns.filter((colObj) => colObj.column_name !== columnName))
          setState((draft) => {
            set(
              draft,
              `${pathBase}.${path}`,
              selectedColumns.filter((colObj) => colObj.column_name !== columnName)
            );
          })
        }}
      />
    </div>
  );
}

const ExistingColumnList = ({selectedColumns, sampleData, path, reorderAttrs, removeAttr, renameAttr, filterGroupLegendColumn, setFilterGroupLegendColumn}) => {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { DndList, Button, Icon } = UI;
  const t = { ...filterGroupControlTheme, ...(theme?.mapeditor?.filterGroupControl || {}) };
  return (
    <div className={t.columnList}>
    <DndList
      onDrop={reorderAttrs}
    >
      {selectedColumns?.map((selectedCol, i) => {
        return (
          <div
            key={i}
            className={t.columnRow}
          >
            <span className={t.dragHandle} title="Drag to reorder">
              <Icon icon="GripVertical" className={t.dragHandleIcon}/>
            </span>
            <Button
              activeStyle={filterGroupLegendColumn === selectedCol.column_name ? 'iconInlineOn' : 'iconInline'}
              title="Make this the default column"
              onClick={() => {
                setFilterGroupLegendColumn(selectedCol.column_name)
              }}
            >
              <Icon
                icon="Star"
                className={filterGroupLegendColumn === selectedCol.column_name ? t.legendStarIconActive : t.legendStarIcon}
              />
            </Button>
            <div className={t.columnNameCell}>
              <input 
                  type="text"
                  className={t.columnNameInput}
                  value={selectedCol.display_name}
                  onChange={(e) => {
                    renameAttr({columnName:selectedCol.column_name , displayName:e.target.value})
                  }}
                />
            </div>
            {filterGroupLegendColumn === selectedCol.column_name && <span className={t.defaultMarker}>default</span>}
            <Button
              activeStyle="iconInlineDanger"
              title="Remove this column"
              onClick={() => {
                removeAttr(selectedCol.column_name)
              }}
            >
              <Icon icon="XMark" className={t.removeIcon}/>
            </Button>
          </div>
        );
      })}
    </DndList>
    </div>
  );
};
