import React, { useContext , useMemo, useEffect, useState }from 'react'
import { SymbologyContext } from "../../../";
import { MapEditorContext } from "../../../../context"
import { ThemeContext } from "~/dms/packages/dms/src"
import { getComponentTheme } from "~/dms/packages/dms/src"

import {AddColumnSelectControl} from "../Controls"
import { get, set } from 'lodash-es'
import { isNumericColumnType } from '../../../../utils'
import { getJoinOutputKey, getJoinOutputLabel } from "../LinkedDataControl/constants"
import { popoverEditorTheme } from "./PopoverEditor.theme"

const HOVER_FORMAT_OPTIONS = [
  { label: 'No Format Applied', value: ' ' },
  { label: 'Comma Separated', value: 'comma' },
  { label: 'Comma Separated ($)', value: 'comma_dollar' },
  { label: 'Percent (append %)', value: 'percent' },
  { label: 'Abbreviated', value: 'abbreviate' },
  { label: 'Abbreviated ($)', value: 'abbreviate_dollar' },
  { label: 'Date', value: 'date' },
  { label: 'Time (HH:MM am/pm)', value: 'time' },
  { label: 'Date + Time', value: 'datetime' },
  { label: 'Title', value: 'title' },
  { label: '0 = N/A', value: 'zero_to_na' },
];

const JUSTIFY_OPTIONS = [
  { label: 'Left (default)', value: '' },
  { label: 'Center', value: 'center' },
  { label: 'Right', value: 'right' },
];

const HEADER_CASE_OPTIONS = [
  { label: 'As authored', value: '' },
  { label: 'Capitalize', value: 'capitalize' },
  { label: 'UPPERCASE', value: 'uppercase' },
  { label: 'lowercase', value: 'lowercase' },
];

const buildFontStyleOptions = (theme) => {
  const ts = getComponentTheme(theme || {}, 'textSettings') || {};
  const keys = Object.keys(ts).filter((k) => k !== 'name' && k !== 'options');
  return [
    { label: 'Default', value: '' },
    ...keys.map((k) => ({ label: k, value: k })),
  ];
};

const normalizeHoverColumn = (column) => {
  if (typeof column === "string") {
    return {
      column_name: column,
      display_name: column,
      customName: "",
      formatFn: " ",
      justify: "right",
      headerJustify: "",
      headerCase: "",
      headerFontStyle: "",
      valueFontStyle: "",
      cellPadding: "",
      cellPaddingTop: "",
      cellPaddingRight: "",
      cellPaddingBottom: "",
      cellPaddingLeft: "",
      cellSpan: "",
      cellRowSpan: "",
      cellWidth: "",
    };
  }

  return {
    ...column,
    column_name: column?.column_name || column?.name || "",
    display_name: column?.display_name || column?.column_name || column?.name || "",
    customName: column?.customName || "",
    formatFn: column?.formatFn || " ",
    justify: column?.justify || "right",
    headerJustify: column?.headerJustify || "",
    headerCase: column?.headerCase || "",
    headerFontStyle: column?.headerFontStyle || "",
    valueFontStyle: column?.valueFontStyle || "",
    cellPadding: column?.cellPadding ?? "",
    cellPaddingTop: column?.cellPaddingTop ?? "",
    cellPaddingRight: column?.cellPaddingRight ?? "",
    cellPaddingBottom: column?.cellPaddingBottom ?? "",
    cellPaddingLeft: column?.cellPaddingLeft ?? "",
    cellSpan: column?.cellSpan ?? "",
    cellRowSpan: column?.cellRowSpan ?? "",
    cellWidth: column?.cellWidth ?? "",
  };
};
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
  const tileColumns = Array.isArray(joinConfig?.tileColumns) ? joinConfig.tileColumns : [];
  const columnConfigs = Array.isArray(joinConfig?.query?.columnConfigs) ? joinConfig.query.columnConfigs : [];
  const displayNameByKey = columnConfigs.reduce((acc, columnConfig) => {
    const key = getJoinOutputKey(columnConfig);
    if (key) acc[key] = getJoinOutputLabel(columnConfig);
    return acc;
  }, {});

  return tileColumns
    .filter(Boolean)
    .map((columnName) => ({
      name: columnName,
      display_name: displayNameByKey[columnName] || columnName,
      type: "number",
      _joined: true,
    }));
};

export function ColumnSelectControl({path, params={}}) {
  const { state, setState } = React.useContext(SymbologyContext);
  const { UI, theme } = useContext(ThemeContext) || {};
  const { DndList, Button } = UI;
  const t = { ...popoverEditorTheme, ...(theme?.mapeditor?.popoverEditor || {}) };
  const activeLayerId = state.symbology.activeLayer;

  const pathBase =
    params?.version === "interactive"
      ? `symbology.layers[${activeLayerId}]${params.pathPrefix}`
      : `symbology.layers[${activeLayerId}]`;

  const { selectedColumns, layerType } = useMemo(() => {
    return {
      selectedColumns: get(state, `${pathBase}.${path}`),
      layerType: get(state, `${pathBase}['layer-type']`),
    };
  }, [state, path, params]);

  const viewId = get(state,`symbology.layers[${activeLayerId}].view_id`)
  const sourceId = get(state,`symbology.layers[${activeLayerId}].source_id`);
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
// console.log("falcorCache:", falcorCache);

// console.log("COLUMNS:", columns);

    if(params.onlyTypedAttributes) {
      columns = columns.filter(d => {
        if(layerType === 'choropleth' && !isNumericColumnType(d.type)){
          return false
        }
        return true
      })
    }
    const joinedColumns = getJoinedColumnOptions(state, activeLayerId);
    const existingNames = new Set((columns || []).map((column) => column?.name));
    const mergedColumns = [...columns, ...joinedColumns.filter((column) => !existingNames.has(column.name))];

    return Array.isArray(mergedColumns) ? mergedColumns : [];
  }, [sourceId, falcorCache, state, activeLayerId, layerType, params.onlyTypedAttributes]);

// console.log("ColumnSelectControl::attributes", attributes)

  const attributeNames = useMemo(
    () => {
      // console.log('what are attributes', attributes)
      return (attributes || []).map((attr) => attr.name)
    },[attributes]);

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

  useEffect(() => {
    if (!Array.isArray(selectedColumns) || !selectedColumns.length) return;

    const normalizedColumns = selectedColumns.map(normalizeHoverColumn);
    const isAlreadyNormalized = selectedColumns.every((column, index) => {
      const normalized = normalizedColumns[index];
      return JSON.stringify(column) === JSON.stringify(normalized);
    });

    if (!isAlreadyNormalized) {
      setState((draft) => {
        set(draft, `${pathBase}.${path}`, normalizedColumns);
      });
    }
  }, [selectedColumns, pathBase, path, setState]);

  const selectedColumnNames = useMemo(() => {
    return selectedColumns ? selectedColumns.map((column) => normalizeHoverColumn(column).column_name) : undefined;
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

  const sampleData = useMemo(() => {
    return Object.values(
      get(falcorCache, ["uda", pgEnv, "viewsById", viewId, "dataByIndex"], [])
    ).map((v) =>  {
      // console.log('what', v)

      return v?.value ? get(falcorCache, v.value, "") : ""
    });
  }, [pgEnv, falcorCache]);

  return (
    <section className={t.section}>
      <div className={t.sectionHead}>
        <p className={t.eyebrow}>columns</p>
        <span className={t.bulkActions}>
          <Button
            activeStyle='linkMeta'
            disabled={availableColumnNames?.length === 0}
            onClick={() => {
              setState(draft => {
                set(
                  draft,
                  `${pathBase}.${path}`,
                  attributes
                    .filter((d) => !["wkb_geometry"].includes(d.name))
                    .map((attr) => normalizeHoverColumn({
                      column_name: attr.name,
                      display_name: attr?.display_name || attr.name,
                    }))
                );
              })

            }}
          >
            add all
          </Button>
          <Button
            activeStyle='linkMetaDanger'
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
            remove all
          </Button>
        </span>
      </div>
      <div className={t.addColumnWrapper}>
        <AddColumnSelectControl
          label="Add column"
          setState={(newColumn) => {
            setState((draft) => {
              if (newColumn !== "") {
                const newAttr = attributes.find(attr => attr.name === newColumn);
                set(
                  draft,
                  `${pathBase}.${path}`,
                  selectedColumns
                    ? [...selectedColumns.map(normalizeHoverColumn), normalizeHoverColumn({ column_name: newColumn, display_name: newAttr?.display_name || newColumn })]
                    : [normalizeHoverColumn({ column_name: newColumn, display_name: newAttr?.display_name || newColumn })]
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
      <ExistingColumnList
        selectedColumns={selectedColumns}
        sampleData={sampleData}
        reorderAttrs={(start, end) => {
          const sections = selectedColumns.map(normalizeHoverColumn);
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
          const newColumns = selectedColumns.map(normalizeHoverColumn);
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
              selectedColumns
                .map(normalizeHoverColumn)
                .filter((colObj) => colObj.column_name !== columnName)
            );
          })
        }}
        setFieldConfig={({ columnName, ...fieldUpdates }) => {
          const newColumns = selectedColumns.map(normalizeHoverColumn);
          const columnIndex = newColumns.findIndex((colObj) => colObj.column_name === columnName);
          if (columnIndex < 0) return;
          newColumns[columnIndex] = {
            ...newColumns[columnIndex],
            ...fieldUpdates,
          };
          setState((draft) => {
            set(
              draft,
              `${pathBase}.${path}`,
              newColumns
            );
          });
        }}
      />
    </section>
  );
}

// A select drawn as a v6 field: the native control (same values, same onChange) under a chevron.
const settingsSelect = (t, Icon, value, options, onChange) => (
  <span className={t.selectWrap}>
    <select className={t.select} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>{option.label}</option>
      ))}
    </select>
    <Icon icon="ChevronDown" className={t.selectIcon} />
  </span>
);

// A short choice drawn as a segmented control (UI.Button segment / segmentOn).
const settingsSegment = (t, Button, value, options, onChange) => (
  <span className={t.segWrap}>
    {options.map((option) => (
      <Button
        key={option.value || 'default'}
        title={option.title || option.label}
        activeStyle={value === option.value ? 'segmentOn' : 'segment'}
        onClick={() => onChange(option.value)}
      >
        {option.label}
      </Button>
    ))}
  </span>
);

const HEADER_CASE_SEGMENTS = HEADER_CASE_OPTIONS.map((option) => ({
  value: option.value,
  title: option.label,
  label: { '': 'As is', capitalize: 'Aa', uppercase: 'AA', lowercase: 'aa' }[option.value] ?? option.label,
}));
const JUSTIFY_SEGMENTS = JUSTIFY_OPTIONS.map((option) => ({
  value: option.value,
  title: option.label,
  label: { '': 'Left', center: 'Center', right: 'Right' }[option.value] ?? option.label,
}));

const ExistingColumnList = ({selectedColumns, sampleData, path, reorderAttrs, removeAttr, renameAttr, setFieldConfig}) => {

// console.log("ExistingColumnList::selectedColumns", selectedColumns)

  const { UI, theme } = useContext(ThemeContext) || {};
  const { DndList, Button, Icon } = UI;
  const fontStyleOptions = useMemo(() => buildFontStyleOptions(theme), [theme]);
  const t = { ...popoverEditorTheme, ...(theme?.mapeditor?.popoverEditor || {}) };
  const [openColumn, setOpenColumn] = useState(null);
  return (
    <DndList
      onDrop={reorderAttrs}
    >
      {selectedColumns?.map((rawSelectedCol, i) => {
        const selectedCol = normalizeHoverColumn(rawSelectedCol);
        const updateField = (key, value) => setFieldConfig({ columnName: selectedCol.column_name, [key]: value });
        const isOpen = openColumn === selectedCol.column_name;
        const sampleText = sampleData
          .map((row) => row[selectedCol.column_name])
          .filter(item => item !== 'null')
          .filter(onlyUnique)
          .slice(0,2)
          .join(", ");
        const hasSampleText = Boolean(sampleText);
        const numberInput = (key, title) => (
          <input
            type="number"
            title={title}
            className={t.compactInput}
            value={selectedCol[key] ?? ''}
            onChange={(e) => updateField(key, e?.target?.value ?? e)}
          />
        );
        return (
          <div key={i}>
            <div className={isOpen ? t.columnRowOpen : t.columnRow}>
              <Icon icon="GripVertical" className={t.gripIcon} />
              <span className={t.columnName} title={selectedCol.column_name}>{selectedCol.column_name}</span>
              {selectedCol.display_name && selectedCol.display_name !== selectedCol.column_name ? (
                <span className={t.columnLabel} title={selectedCol.display_name}>{selectedCol.display_name}</span>
              ) : null}
              <Button
                activeStyle='iconInline'
                title="Column settings"
                aria-expanded={isOpen}
                onClick={() => setOpenColumn(isOpen ? null : selectedCol.column_name)}
              >
                <Icon icon={isOpen ? 'ChevronDown' : 'ChevronRight'} className={t.rowIcon} />
              </Button>
              <Button
                activeStyle='iconInlineDanger'
                title="Remove column"
                onClick={() => {
                  removeAttr(selectedCol.column_name)
                }}
              >
                <Icon icon="XMark" className={t.rowIcon} />
              </Button>
            </div>
            {isOpen ? (
              <div className={t.settingsCard}>
                <p className={t.settingsTitle}>{selectedCol.column_name} · column settings</p>
                <div className={t.settingsGrid}>
                  {hasSampleText ? (
                    <>
                      <span className={t.settingsLabel}>sample</span>
                      <span className={t.settingsSample} title={sampleText}>{sampleText}</span>
                    </>
                  ) : null}
                  <span className={t.settingsLabel}>display name</span>
                  <input
                    type="text"
                    className={t.settingsInput}
                    value={selectedCol.display_name}
                    onChange={(e) => {
                      renameAttr({columnName:selectedCol.column_name , displayName:e.target.value})
                    }}
                  />
                  <span className={t.settingsLabel}>header</span>
                  <input
                    type="text"
                    className={t.settingsInput}
                    placeholder={selectedCol.display_name}
                    value={selectedCol.customName ?? ''}
                    onChange={(e) => updateField('customName', e?.target?.value ?? e)}
                  />
                  <span className={t.settingsLabel}>header style</span>
                  {settingsSelect(t, Icon, selectedCol.headerFontStyle, fontStyleOptions, (v) => updateField('headerFontStyle', v))}
                  <span className={t.settingsLabel}>header case</span>
                  {settingsSegment(t, Button, selectedCol.headerCase, HEADER_CASE_SEGMENTS, (v) => updateField('headerCase', v))}
                  <span className={t.settingsLabel}>header justify</span>
                  {settingsSegment(t, Button, selectedCol.headerJustify, JUSTIFY_SEGMENTS, (v) => updateField('headerJustify', v))}
                  <span className={t.settingsLabel}>format</span>
                  {settingsSelect(t, Icon, selectedCol.formatFn, HOVER_FORMAT_OPTIONS, (v) => updateField('formatFn', v))}
                  <span className={t.settingsLabel}>value style</span>
                  {settingsSelect(t, Icon, selectedCol.valueFontStyle, fontStyleOptions, (v) => updateField('valueFontStyle', v))}
                  <span className={t.settingsLabel}>justify</span>
                  {settingsSegment(t, Button, selectedCol.justify, JUSTIFY_SEGMENTS, (v) => updateField('justify', v))}
                  <span className={t.settingsLabel}>padding</span>
                  <span className={t.compactGrid4}>{numberInput('cellPadding', 'Padding (all sides)')}</span>
                  <span className={t.settingsLabel}>sides</span>
                  <span className={t.compactGrid4}>
                    {numberInput('cellPaddingTop', 'Padding top')}
                    {numberInput('cellPaddingRight', 'Padding right')}
                    {numberInput('cellPaddingBottom', 'Padding below')}
                    {numberInput('cellPaddingLeft', 'Padding left')}
                  </span>
                  <span className={t.settingsLabel}>span</span>
                  <span className={t.compactGrid2}>
                    {numberInput('cellSpan', 'Col span')}
                    {numberInput('cellRowSpan', 'Row span')}
                  </span>
                </div>
              </div>
            ) : null}
          </div>
        );
      })}
    </DndList>
  );
};
