import React, { useMemo, useEffect, useState }from 'react'
import {SymbologyContext} from '../../'
import { MapEditorContext } from "../../../context"
import { ThemeContext } from "~/dms/packages/dms/src"
import { isEqual, get, set, cloneDeep } from 'lodash-es'
import { rgb2hex, toHex, categoricalColors, rangeColors } from '../LayerManager/utils'
import {categoryPaint, isValidCategoryPaint ,choroplethPaint} from './datamaps'
import colorbrewer from '../LayerManager/colors'//"colorbrewer"
import { StyledControl } from './ControlWrappers'
import { controlsTheme } from './Controls.theme'
import { CategoryControl } from './CategoryControl';
import { isNumericColumnType } from '../../../utils';
import { InteractiveFilterControl } from './InteractiveFilterControl';
import { FilterGroupControl } from './FilterGroupControl';
import { ViewGroupControl } from './ViewGroupControl';
import {
  defaultHeatmapColorKey,
  defaultHeatmapNumbins,
  generateHeatmapPaintColor
} from "../LayerManager/utils"
import { formatJoinOptionLabel, getJoinOutputKey, getJoinOutputLabel } from "./LinkedDataControl/constants";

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

function ControlMenu({ button, children}) {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Popup } = UI || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };

  return (
    <Popup button={button}>
      <div className={t.menuPanel}>
        {children}
      </div>
    </Popup>
  )
}

export function SelectTypeControl({path, datapath, params={}}) {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Icon } = UI || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };
  const { state, setState } = React.useContext(SymbologyContext);
  const { useFalcor, pgEnv } = React.useContext(MapEditorContext);
  const { falcor, falcorCache } = useFalcor();
  //console.log('select control', {path, datapath, params})

  const pathBase =
    params?.version === "interactive"
      ? `symbology.layers[${state.symbology.activeLayer}]${params.pathPrefix}`
      : `symbology.layers[${state.symbology.activeLayer}]`;

  let { sourceId, column, } = useMemo(() => {
    return {

      sourceId: get(state,`symbology.layers[${state.symbology.activeLayer}].source_id`),
      column: get(state, `${pathBase}['data-column']`, ''),

    }
  },[state])

  useEffect(() => {
    //console.log('getmetadat', sourceId)
    if(sourceId) {
      falcor.get([
        "uda", pgEnv, "sources", "byId", sourceId, "metadata"
      ])//.then(d => console.log('source metadata sourceId', sourceId, d));
    }
  },[sourceId])

  const metadata = useMemo(() => {
    //console.log('getmetadata', falcorCache)
      let out = get(falcorCache, [
          "uda", pgEnv, "sources", "byId", sourceId, "metadata", "value", "columns"
      ], [])
      if(out.length === 0) {
        out = get(falcorCache, [
          "uda", pgEnv, "sources", "byId", sourceId, "metadata", "value"
        ], [])
      }
      // a source whose metadata is an object without `columns` (e.g. hazmit_dama 885) has no column list
      return Array.isArray(out) ? out : [];
  }, [sourceId,falcorCache])


  return (
    <label className={t.selectLabel}>
      <div className={t.selectRow}>
        <select
          className={t.select}
          value={get(state, `${pathBase}.${path}`, params.default || params?.options?.[0]?.value ) || ""}
          onChange={(e) => setState(draft => {
            if(!column && e.target.value === 'categories') {
              const defaultColorColumn = metadata?.filter(col => !isNumericColumnType(col.type))[0]?.name ?? metadata[0]?.name;
              set(draft, `${pathBase}['data-column']`, defaultColorColumn)
            } else if (e.target.value === 'choropleth') {
              const currentColumn = metadata?.find(col => col.name === column);
              if(!isNumericColumnType(currentColumn?.type)) {
                const defaultColorColumn = metadata.filter(col => isNumericColumnType(col.type))[0]?.name ?? metadata[0]?.name;
                set(draft, `${pathBase}['data-column']`, defaultColorColumn)
              }
            }
            set(draft, `${pathBase}.${path}`, e.target.value)
          })}
        >
          {(params.options || []).map((opt,i) => {
            return (
              <option key={i} value={opt.value}>{opt.name}</option>
            )
          })}
        </select>
        <Icon icon="ChevronDown" className={t.selectCaretIcon}/>
      </div>
    </label>
  )
} 

function ColorControl({ path, params = {} }) {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };
  const { state, setState } = React.useContext(SymbologyContext);

  const pathBase =
    params?.version === "interactive"
      ? `symbology.layers[${state.symbology.activeLayer}]${params.pathPrefix}`
      : `symbology.layers[${state.symbology.activeLayer}]`;

  return (
        <input
          className={t.colorInput}
          type='color'
          value={toHex(get(state, `${pathBase}.${path}`, '#ccc'))}
          onChange={(e) => setState(draft => {
            set(draft, `${pathBase}.${path}`, e.target.value)
          })}
        />
  );
}

function HexColor({ path, params = {} }) {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };
  const { state, setState } = React.useContext(SymbologyContext);

  const pathBase =
    params?.version === "interactive"
      ? `symbology.layers[${state.symbology.activeLayer}]${params.pathPrefix}`
      : `symbology.layers[${state.symbology.activeLayer}]`;

  return (
    <input
      className={t.hexInput}
      type="text"
      value={get(state, `${pathBase}.${path}`)}
      onChange={(e) =>
        setState((draft) => {
          set(draft, `${pathBase}.${path}`, e.target.value);
        })
      }
    />
  );
}

function RangeControl({path,params={}}) {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };
  const { state, setState } = React.useContext(SymbologyContext);
  const identity = (d) => d
  const f = params?.format || identity  
  
  const pathBase =
    params?.version === "interactive"
      ? `symbology.layers[${state.symbology.activeLayer}]${params.pathPrefix}`
      : `symbology.layers[${state.symbology.activeLayer}]`;

  const rangeValue = get(state, `${pathBase}].${path}`, params.default || "1");
  const rangeMin = +(params.min || 0);
  const rangeMax = +(params.max || 1);
  // how much of the track is filled (the slider's graphite part), as a CSS custom property
  const rangeFill = rangeMax > rangeMin
    ? Math.min(100, Math.max(0, ((+rangeValue - rangeMin) / (rangeMax - rangeMin)) * 100))
    : 0;

  return (
    <div className={t.rangeRow}>
      <div className={t.rangeSliderWrapper}>
        <input
          className={t.rangeSlider}
          style={{ '--range-fill': `${rangeFill}%` }}
          type='range'
          min={params.min || "0"}
          max={params.max || "1"}
          step={params.step || "0.01"}
          value={get(state, `${pathBase}].${path}`, params.default || "1")}
          onChange={(e) => setState(draft => {
            set(draft, `${pathBase}].${path}`, +e.target.value)
          })}
        />
      </div>
      <div className={t.rangeValueWrapper}>
        <input 
          className={t.rangeValueInput}
          value={`${f(get(state, `${pathBase}].${path}`, params.default || "1"))}${params.units ? params.units : ''}`} 
          onChange={() => {}}
        />
      </div>
    </div>
  )
}

function SimpleControl({path, params={}}) {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };
  const { state, setState } = React.useContext(SymbologyContext);

  const pathBase =
    params?.version === "interactive"
      ? `symbology.layers[${state.symbology.activeLayer}]${params.pathPrefix}`
      : `symbology.layers[${state.symbology.activeLayer}]`;

  return (
    <label className={t.simpleLabel}>
      <div className={t.simpleRow}>
        <input
          className={t.simpleInput}
          type='text' 
          value={get(state, `${pathBase}.${path}`, params?.default ?? '#ccc')}
          onChange={(e) => setState(draft => {
            set(draft, `${pathBase}.${path}`, e.target.value)
          })}
        />
      </div>
    </label>
  )
}

function ToggleControl({path, params={title:"", default: false}}) {
  const { state, setState } = React.useContext(SymbologyContext);

  const pathBase =
    params?.version === "interactive"
      ? `symbology.layers[${state.symbology.activeLayer}]${params.pathPrefix}`
      : `symbology.layers[${state.symbology.activeLayer}]`;

  const { value } = useMemo(() => {
    return {
      value: get(state, `${pathBase}.${path}`, params.default),
    }
  },[state]);
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Switch } = UI || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };

  return (
    <div className={t.toggleRow}>
      <Switch
        enabled={!!value}
        setEnabled={() => {
          setState(draft => {
            set(draft, `${pathBase}${path}`, !value)
          })
        }}
        size={'small'}
      />
    </div>
  )
}

export function SelectControl({path, params={}}) {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Icon } = UI || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };
  //console.log("select control path::", path)
  const { state, setState } = React.useContext(SymbologyContext);
  //console.log('select control', params)
  const pathBase =
    params?.version === "interactive"
      ? `symbology.layers[${state.symbology.activeLayer}]${params.pathPrefix}`
      : `symbology.layers[${state.symbology.activeLayer}]`;

  return (
    <label className={t.selectLabel}>
      <div className={t.selectRow}>
        <select
          className={t.selectCompact}
          value={get(state, `${pathBase}.${path}`, params.default || params?.options?.[0]?.value )}
          onChange={(e) => setState(draft => {
            set(draft, `${pathBase}.${path}`, e.target.value)
          })}
        >
          {(params?.options || []).map((opt,i) => {
            return (
              <option key={i} value={opt.value}>{opt.name}</option>
            )
          })}
        </select>
        <Icon icon="ChevronDown" className={t.selectCaretIcon}/>
      </div>
    </label>
  )
}



function SelectViewColumnControl({path, datapath, params={}}) {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Icon } = UI || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };
  const { state, setState } = React.useContext(SymbologyContext);
  const { useFalcor, pgEnv } = React.useContext(MapEditorContext);
  const { falcor, falcorCache } = useFalcor();
  const activeLayerId = state.symbology.activeLayer;

  const pathBase =
    params?.version === "interactive"
      ? `symbology.layers[${activeLayerId}]${params.pathPrefix}`
      : `symbology.layers[${activeLayerId}]`;

  const { layerType, viewId, sourceId, method } = useMemo(() => ({
    layerType: get(state,`${pathBase}['layer-type']`),
    viewId: get(state,`symbology.layers[${activeLayerId}].view_id`),
    sourceId: get(state,`symbology.layers[${activeLayerId}].source_id`),
    method: get(state, `${pathBase}['bin-method']`, 'ckmeans'),
  }),[state, activeLayerId, pathBase])

  const column = useMemo(() => {
    return get(state, `${pathBase}.${path}`, null )
  },[state, path])

  useEffect(() => {
    if(sourceId) {
      falcor.get([
          "uda", pgEnv, "sources", "byId", sourceId, "metadata"
      ]);
    }
  },[pgEnv, sourceId])

  const metadata = useMemo(() => {
    let out = get(falcorCache, [
          "uda", pgEnv, "sources", "byId", sourceId, "metadata", "value", "columns"
      ], [])
    if(out.length === 0) {
        out = get(falcorCache, [
          "uda", pgEnv, "sources", "byId", sourceId, "metadata", "value"
        ], [])
      }
    // a source whose metadata is an object without `columns` (e.g. hazmit_dama 885) has no column list
    if (!Array.isArray(out)) out = [];
    const joinedColumns = getJoinedColumnOptions(state, activeLayerId);
    const existingNames = new Set(out.map((column) => column?.name));
    return [...out, ...joinedColumns.filter((column) => !existingNames.has(column.name))]
  }, [pgEnv, sourceId, falcorCache, state, activeLayerId]);

  return (
    <label className={t.selectLabel}>
      <div className={t.selectRow}>
        <select
          className={t.select}
          value={column}
          onChange={(e) => setState(draft => {
            if(layerType === 'circles') {
              set(draft, `${pathBase}['lower-bound']`, null);
              set(draft, `${pathBase}['upper-bound']`, null);
              set(draft, `${pathBase}['min-radius']`, 8);
              set(draft, `${pathBase}['max-radius']`, 128);
            }

            // Custom color scale relies on a premade scale
            // So, when we change data columns, we need to reset the color scale first
            if(method === 'custom') {
              set(draft, `${pathBase}['bin-method']`, 'ckmeans');
            }
            set(draft, `${pathBase}['choroplethdata']`, {});
            set(draft, `${pathBase}['categories']`, {});
            set(draft, `${pathBase}.${path}`, e.target.value)
          })}
        >
          {(metadata && metadata.length ? metadata : [])
            .filter(d => {
              if(layerType === 'choropleth' && !isNumericColumnType(d.type)){
                return false
              }
              return true
            })
            .filter(d => !['wkb_geometry'].includes(d.name))
            .sort((a,b) => {
              const aLabel = a.display_name || a.name;
              const bLabel = b.display_name || b.name;
              if(aLabel < bLabel) {
                return -1
              } else {
                return 1
              }
            })
            .map((col,i) => {
            return (
              <option key={i} value={col.name}>{formatJoinOptionLabel(col.display_name || col.name, col._joined)}</option>
            )
          })}
        </select>
        <Icon icon="ChevronDown" className={t.selectCaretIcon}/>
      </div>
    </label>
  )
}

function ColorRangeControl({ path, params={}}) {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Icon } = UI || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };
  const { state, setState } = React.useContext(SymbologyContext);
  
  const pathBase =
    params?.version === "interactive"
      ? `symbology.layers[${state.symbology.activeLayer}]${params.pathPrefix}`
      : `symbology.layers[${state.symbology.activeLayer}]`;

  let rangeColorKey = get(state, `${pathBase}['range-key']`,colorbrewer.schemeGroups.sequential[0])
  let numbins = get(state, `${ pathBase }['num-bins']`, 9);
  // console.log('select control', colorbrewer,rangeColorKey, numbins)

  const value = React.useMemo(() => {
    return get(state, `${pathBase}.${path}`, colorbrewer[rangeColorKey][numbins])
  }, [state, pathBase, path, rangeColorKey, numbins]);
  
  // console.log('value', value, path, colorbrewer)

  const handleOnChange = React.useCallback(colorKey => {
    setState(draft => {
      set(draft, `${ pathBase }.${ path }`, colorbrewer[colorKey][numbins]);
      set(draft, `${ pathBase }['range-key']`, colorKey);
    })
  }, [setState, pathBase, path, numbins]);

  return (
      <div className={t.paletteControl}>
        <ControlMenu 
          button={<div className={t.paletteButton}>
            <div className={t.paletteButtonSwatches}>
              {(value.map ? value : []).map((d,i) => <div key={i} className={t.paletteRampSwatch} style={{backgroundColor: d}} />)}
            </div>
            <div className={t.paletteCaretWrapper}> 
              <Icon icon="ChevronDown" className={t.paletteCaretIcon}/> 
            </div>
          </div>
          }
        >
          <div className={t.paletteGroupHeader}>
            <div className={t.paletteGroupHeaderLabel}>SEQUENTIAL</div>
          </div>
          { colorbrewer.schemeGroups.sequential.map(colorKey => (
              <ColorMenuItem key={ colorKey }
                colorKey={ colorKey }
                numbins={ numbins }
                active={ colorKey === rangeColorKey }
                onChange={ handleOnChange }/>
            ))
          }
          <div className={t.paletteGroupHeader}>
            <div className={t.paletteGroupHeaderLabel}>Diverging</div>
          </div>
          { colorbrewer.schemeGroups.diverging.map(colorKey => (
              <ColorMenuItem key={ colorKey }
                colorKey={ colorKey }
                numbins={ numbins }
                active={ colorKey === rangeColorKey }
                onChange={ handleOnChange }/>
            ))
          }
        </ControlMenu>
      </div>
    )
}

function CategoricalColorControl({path, params={}}) {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Icon } = UI || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };
  const { state, setState } = React.useContext(SymbologyContext);
  // console.log('select control', params)
  let colors = categoricalColors;

  const pathBase =
    params?.version === "interactive"
      ? `symbology.layers[${state.symbology.activeLayer}]${params.pathPrefix}`
      : `symbology.layers[${state.symbology.activeLayer}]`;

  let { value, categories } = useMemo(() => {
    return {
      value: get(state, `${pathBase}.${path}`, colors['cat1']),
      categories: get(state, `${pathBase}['categories']`, {}),
    }
  }, [state]);

  const replaceCategoryPaint = (oldCategories, newColors) => {
    const newLegend = oldCategories.legend.map((row, i) => {
      return { ...row, color: toHex(newColors[i]) };
    });

    const newPaint = oldCategories.paint.map((row, i) => {
      if (i < 3 || i === oldCategories.paint.length - 1) {
        return row;
      } else if (i % 2 === 1) {
        return toHex(newColors[((i + 1) / 2 - 2) % newColors.length]);
      } else {
        return row;
      }
    });
    return { paint: newPaint, legend: newLegend };
  };

  // console.log('value', value, path)
  return (
      <div className={t.paletteControl}>
        <ControlMenu 
          button={<div className={t.paletteButton}>
            <div className={t.paletteButtonSwatches}>
              {(value.map ? value : []).map((d,i) => <div key={i} className={t.paletteCategoricalSwatch} style={{backgroundColor: d}} />)}
            </div>
            <div className={t.paletteCaretWrapper}> 
              <Icon icon="ChevronDown" className={t.paletteCaretIcon}/> 
            </div>
          </div>
          }
        >
          {Object.keys(colors).map(colorKey => {
            const isActive = isEqual(value, colors[colorKey]);
            return (
              <div className={isActive ? t.paletteMenuItemOn : t.paletteMenuItem} key={colorKey}>
                <div className={t.paletteMenuItemSpacer} />
                <div
                  className={isActive ? t.paletteMenuItemSwatchesOn : t.paletteMenuItemSwatches}
                  onClick={() => {
                    setState(draft => {
                      const newCategories = replaceCategoryPaint(categories, colors[colorKey]);
                      set(draft, `${pathBase}.${path}`, colors[colorKey]);
                      set(draft, `${pathBase}['categories']`, newCategories);
                    });
                  }}
                >
                  {colors[colorKey].map((d,i) => <div key={i} className={t.paletteCategoricalSwatch} style={{backgroundColor: d}} />)}
                </div>
              </div>
            )
          })}
        </ControlMenu>
      </div>
    )
}

function CircleControl({path, params={}}) {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Icon } = UI || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };
  const { state, setState } = React.useContext(SymbologyContext);
  // const { useFalcor, pgEnv } = React.useContext(MapEditorContext);
  // const { falcor, falcorCache } = useFalcor();
  // console.log('CircleControl', params)

  const pathBase =
    params?.version === "interactive"
      ? `symbology.layers[${state.symbology.activeLayer}]${params.pathPrefix}`
      : `symbology.layers[${state.symbology.activeLayer}]`;

  let { lowerBound, upperBound, minRadius, maxRadius, radiusCurve, curveFactor } = useMemo(() => {
    return {
      lowerBound: get(state, `${pathBase}.layers[0].paint['circle-radius'][3]`),
      minRadius: get(state, `${pathBase}.layers[0].paint['circle-radius'][4]`),
      upperBound: get(state, `${pathBase}.layers[0].paint['circle-radius'][5]`),
      maxRadius: get(state, `${pathBase}.layers[0].paint['circle-radius'][6]`),
      radiusCurve: get(state, `${pathBase}.layers[0].paint['circle-radius'][1][0]`, 'linear'),
      curveFactor: get(state, `${pathBase}.layers[0].paint['circle-radius'][1][1]`, 1),
    }
  },[state]);

  //layerPaintPath = "layers[0].paint['circle-radius']"
  //"layers[0].paint['circle-radius'][1][0]" is the curve function
  //"layers[0].paint['circle-radius'][1][1]" is the `base` 
      //Controls the rate at which the output increases: higher values make the output 
      //increase more towards the high end of the range. 
      //With values close to 1 the output increases linearly.
  //"layers[0].paint['circle-radius'][3]" is the lower bound for interpolation function
  //"layers[0].paint['circle-radius'][4]" is the min radius of the circle
  //"layers[0].paint['circle-radius'][5]" is the upper bound for the interpolation function
  //"layers[0].paint['circle-radius'][6]" is the max radius of the circle
  return (
    <div className={t.circleControl}>
      <div className={t.fieldRow}>
        <div className={t.circleCurveLabel}>Radius curve:</div>
        <div className={t.circleCurveSelectWrapper}>
          <select
            className={t.circleCurveSelect}
            value={radiusCurve}
            onChange={(e) => {
              setState((draft) => {
                set(
                  draft,
                  `${pathBase}['radius-curve']`,
                  e.target.value
                );
              });
            }}
          >
            <option value='linear'>Linear</option>
            <option value='exponential'>Exponential</option>
          </select>
          <Icon icon="ChevronDown" className={t.selectCaretIcon}/>
        </div>
      </div>
      {radiusCurve === 'exponential' && <div className={t.fieldRow}>
        <div className={t.fieldLabel}>Curve Factor:</div>
        <div className={t.fieldInputWrapper}>
          <input
            className={t.textInput}
            type="number"
            value={curveFactor}
            step=".1"
            onChange={(e) => {
              setState((draft) => {
                set(
                  draft,
                  `${pathBase}['curve-factor']`,
                  parseFloat(e.target.value)
                );
              });
            }}
          />
        </div>
      </div>}
      <div className={t.fieldRow}>
        <div className={t.fieldLabel}>Min Radius:</div>
        <div className={t.fieldInputWrapper}>
          <input
            className={t.textInput}
            type="number"
            value={minRadius}
            onChange={(e) => {
              setState((draft) => {
                set(
                  draft,
                  `${pathBase}['min-radius']`,
                  parseInt(e.target.value)
                );
              });
            }}
          />
        </div>
      </div>
      <div className={t.fieldRow}>
        <div className={t.fieldLabel}>Max Radius:</div>
        <div className={t.fieldInputWrapper}>
          <input
            className={t.textInput}
            type="number"
            value={maxRadius}
            onChange={(e) => {
              setState((draft) => {
                set(
                  draft,
                  `${pathBase}['max-radius']`,
                  parseInt(e.target.value)
                );
              });
            }}
          />
        </div>
      </div>
      <div className={t.fieldRow}>
        <div className={t.fieldLabel}>Lower Bound:</div>
        <div className={t.fieldInputWrapper}>
          <input
            className={t.textInput}
            type="number"
            value={lowerBound}
            onChange={(e) => {
              setState((draft) => {
                set(
                  draft,
                  `${pathBase}['lower-bound']`,
                  parseInt(e.target.value)
                );
              });
            }}
          />
        </div>
      </div>
      <div className={t.fieldRow}>
        <div className={t.fieldLabel}>Upper Bound:</div>
        <div className={t.fieldInputWrapper}>
          <input
            className={t.textInput}
            type="number"
            value={upperBound}
            onChange={(e) => {
              setState((draft) => {
                set(
                  draft,
                  `${pathBase}['upper-bound']`,
                  parseInt(e.target.value)
                );
              });
            }}
          />
        </div>
      </div>
    </div>
  );
}

function roundToNearestTen(v) {
  return Math.pow(10, Math.round(Math.log10(v)));
}

function ChoroplethControl({path, params={}}) {
  const { state, setState } = React.useContext(SymbologyContext);
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Switch, Button, Icon } = UI || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };
  // const { useFalcor, pgEnv } = React.useContext(MapEditorContext);
  // const { falcor, falcorCache } = useFalcor();
  // console.log('select control', params)
  //let colors = categoricalColors
  const pathBase =
    params?.version === "interactive"
      ? `symbology.layers[${state.symbology.activeLayer}]${params.pathPrefix}`
      : `symbology.layers[${state.symbology.activeLayer}]`;

  let { numbins, method, colorKey, legenddata, showOther, choroplethdata, isLoadingColorbreaks } = useMemo(() => {
    return {
      numbins: get(state, `${pathBase}['num-bins']`, 9),
      colorKey: get(state, `${pathBase}['range-key']`, 'seq1'),
      method: get(state, `${pathBase}['bin-method']`, 'ckmeans'),
      legenddata: get(state, `${pathBase}['legend-data']`),
      choroplethdata: get(state, `${pathBase}['choroplethdata']`, { breaks: [] }),
      showOther: get(state, `${pathBase}['category-show-other']`, '#ccc'),
      isLoadingColorbreaks: get(state, `${pathBase}['is-loading-colorbreaks']`, false)
    }
  },[state])

  const { breaks, max } = choroplethdata;

  const categories = breaks?.map((d,i) => {
    return {color: legenddata[i]?.color, label: `${breaks[i]?.toLocaleString('en-US')} - ${breaks[i+1]?.toLocaleString('en-US') || max}`}
  })
  .filter(d => d.color && d.label);

  const isShowOtherEnabled = showOther === '#ccc'
  const breakInputs = breaks?.map((breakValue, breakIndex) => {
    const displayedValue = breakIndex === 0 ? `Minimum: ${breakValue}`: breakValue
    return (
      <input
        key={`custom_breaks_${breakIndex}`}
        className={t.breakInput}
        type='text' 
        value={displayedValue}
        disabled={breakIndex === 0}
        onChange={(e) => {
          setState(draft => {
            const newBreaks = [...breaks];
            let parsedVal = e.target.value;

            //If last element is a decimal, and the new string is longer than the previous string
            if(parsedVal.slice(-1) === '.' && parsedVal.length > breaks[breakIndex].toString().length) {
              //User is attempting to input a decimal place
              //Add a `1` to the end so that is parses correctly
              //Adding a `0` will not allow the user to continue to add digits after the decimal
              parsedVal = parsedVal + "1"
            }

            newBreaks[breakIndex] = parseFloat(parsedVal)

            if(Number.isNaN(newBreaks[breakIndex])){
              newBreaks[breakIndex] = 0;
            }
            set(draft, `${pathBase}['choroplethdata']['breaks']`, newBreaks)
          })
        }}
      />
    )
  });
  if(breakInputs){
    breakInputs.push(
      <input
        key={`${max}`}
        className={t.breakInput}
        type="text"
        value={`Maximum: ${max}`}
        disabled={true}
      />
    );
  }

  /**
   * categories[0] is breaks[0] to breaks[1]
   * categories[n-1] (last element) is breaks[n-1] to max
   * minimum value of non-first break, is the value of the prior break + 1
   * max value of non-last break, is the value of the next break - 1
   */
    // console.log("inside choropleth, categories::", categories)
  const rangeInputs = categories?.map((category, catIndex) => {
    return (
      <div key={`range_input_${catIndex}`}>
        <div
          key={catIndex}
          className={t.legendRow}
        >
          <div className={t.legendSwatchCell}>
            <div
              className={t.legendSwatch}
              style={{ backgroundColor: category.color }}
            />
          </div>
          <div className={t.legendRangeCell}>
            <div className={t.legendArrowCell}>
              {
                catIndex !== 0 &&
                  <Button
                    activeStyle="iconInline"
                    title="Lower the bound"
                    onClick={() => {
                      // console.log("move lower bound for range::", category.label);
                      setState((draft) => {
                        const minBreakValue = breaks[catIndex-1] + 1;
                        const newBreaks = [...breaks];
                        newBreaks[catIndex] = catIndex !== 0 ? Math.max(newBreaks[catIndex] - roundToNearestTen(newBreaks[catIndex]/10), minBreakValue) : newBreaks[catIndex] - roundToNearestTen(newBreaks[catIndex]/10);
                        set(draft, `${pathBase}['choroplethdata']['breaks']`, newBreaks)
                      })
                    }}
                  >
                    <Icon icon="ChevronLeft" className={t.legendArrowIcon}/>
                  </Button>
              }
            </div>
            <span className={t.legendRangeText}>{category.label}</span>
            <div className={t.legendArrowCell}>
              {
                catIndex !== categories.length-1 &&
                  <Button
                    activeStyle="iconInline"
                    title="Raise the bound"
                    onClick={() => {
                      // console.log("move upper bound for range::", category.label);
                      setState((draft) => {
                        const newBreaks = [...breaks];
                        if(catIndex !== categories.length-1){
                          const maxBreakValue = catIndex === categories.length-2 ? max - 1 : breaks[catIndex+2] - 1;
                          newBreaks[catIndex+1] = Math.min(newBreaks[catIndex+1] + roundToNearestTen(newBreaks[catIndex+1]/10), maxBreakValue);
                          set(draft, `${pathBase}['choroplethdata']['breaks']`, newBreaks)
                        }
                        else {
                          //adjust max
                          const newMax = max + roundToNearestTen(max/10);
                          set(draft, `${pathBase}['choroplethdata']['max']`, newMax)
                        }
                      })
                    }}
                  >
                    <Icon icon="ChevronRight" className={t.legendArrowIcon}/>
                  </Button>
              }
            </div>
          </div>
        </div>
      </div>
    );
  });

  return (
      <div className={t.choroplethControl}>
        <div className={t.fieldRow}>
          <div className={t.fieldLabel}>Showing</div>
          <div className={t.fieldInputWrapper}>
            <select
              className={t.fieldSelect}
              value={numbins}
              onChange={(e) => setState(draft => {
                set(draft, `${pathBase}.['num-bins']`, e.target.value)
                if(method === 'custom'){
                  const diffBins = numbins - e.target.value;
                  if(diffBins > 0) {
                    const newBreaks = [...breaks].slice(0,-diffBins);
                    set(draft, `${pathBase}['choroplethdata']['breaks']`, newBreaks)
                  } else {
                    const numBinsToAdd = diffBins * -1;
                    //Add empty positions
                    const newBreaks = [...breaks];
                    for(let i=0; i<numBinsToAdd; i++) {
                      newBreaks.push(max)
                    }
                    set(draft, `${pathBase}['choroplethdata']['breaks']`, newBreaks);
                  }
                }
                else {
                  set(draft, `${pathBase}.['choroplethdata']`, {});
                }
                set(draft, `${pathBase}.['color-range']`, colorbrewer[colorKey][e.target.value])
              })}
            >
              {(Object.keys(colorbrewer[colorKey]) || [])
                .map((val,i) => {
                  return (
                    <option key={i} value={val}>{val}</option>
                  )
              })}
            </select>
            <Icon icon="ChevronDown" className={t.selectCaretIcon}/>
          </div>
        </div>
        <div className={t.fieldRow}>
          <div className={t.fieldLabel}>Method</div>
          <div className={t.fieldInputWrapper}>
            <select
              className={t.fieldSelect}
              value={method}
              onChange={(e) => setState(draft => {
                if(e.target.value !== "custom") {
                  set(draft, `${pathBase}.['choroplethdata']`, {});
                }
                set(draft, `${pathBase}['bin-method']`, e.target.value)
              })}
            >
              <option  value={'ckmeans'}>ck-means</option>
              <option  value={'quantile'}>Quantile</option>
              <option  value={'equalInterval'}>Equal Interval</option>
              <option  value={'standardDeviation'}>Standard Deviation</option>
              <option  value={'custom'}>Custom</option>

            </select>
            <Icon icon="ChevronDown" className={t.selectCaretIcon}/>
          </div>
        </div>
        <div className={t.fieldRowLast}>
          <div className={t.fieldLabel}>Show missing data</div>
          <div className={t.switchWrapper}>
            <Switch
              enabled={!!isShowOtherEnabled}
              setEnabled={() => {
                setState(draft => {
                  const update = isShowOtherEnabled ? 'rgba(0,0,0,0)' : '#ccc';
                  set(draft, `${pathBase}['category-show-other']`, update)
                })
              }}
              size={'small'}
            />

          </div>

        </div>
        {
          method === 'custom' && <div className={t.breaksList}>
            <div className={t.breaksLabel}>Breaks</div>{breakInputs}
          </div>
        }
        <div className={t.legendList}>
          {
            isLoadingColorbreaks ?  (
                <div className={t.loadingRow} >
                  Creating scale...
                  <span className={ t.loadingSpinner }/> 
                </div>
              ) : method === 'custom' ? <><div className={t.rangesLabel}>Ranges</div>{rangeInputs}</> : rangeInputs
          }
          {isShowOtherEnabled && <div className={t.legendRowNoData}>
            <div className={t.legendSwatchCell}>
              <div className={t.legendSwatch} style={{backgroundColor: showOther }}/>
            </div>
            <div className={t.legendNoDataLabel}>No data</div>
            </div>
          }
        </div>
      </div>
    )
}

export const AddColumnSelectControl = ({setState, availableColumnNames, selectedColumns, label="Add Column"}) => {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Icon } = UI || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };
  const sortedColumnOptions = [...availableColumnNames]
    .map((option) => ({
      ...option,
      formattedLabel: formatJoinOptionLabel(option.label, option._joined),
    }))
    .sort((a, b) => a.formattedLabel.localeCompare(b.formattedLabel));
  return (
    <>
      <div className={t.addColumnLabel}>
          {label}
      </div>
      <div className={t.addColumnField}>
        <StyledControl>
          <label className={t.selectLabel}>
            <div className={t.selectRow}>
              <select
                className={t.selectCompact}
                value={''}
                onChange={(e) =>
                  setState(e.target.value)
                }
              >
                <option key={-1} value={""}></option>
                {(sortedColumnOptions || []).map((opt, i) => (
                  <option key={i} value={opt.value}>
                    {opt.formattedLabel}
                  </option>
                ))}
              </select>
              <Icon icon="ChevronDown" className={t.selectCaretIcon}/>
            </div>
          </label>
        </StyledControl>
      </div>
    </>
  )
}
const SOURCE_COLUMNS_REGEX = /.+[?](.+?)/;

const appendSourceColumns = (draft, value, pathBase, sourcePath, selfValuePath, allValuePaths) => {
  const path = `${ sourcePath }.sources[0].source.tiles[0]`;
  const source = get(draft, path, "");
  const [url, ...columns] = source.split("?");

// console.log("appendSourceColumns::url", url);
// console.log("appendSourceColumns::columns", columns);

  const selfCurrentValue = get(draft, `${ pathBase }.${ selfValuePath }`, null);
// console.log("appendSourceColumns::selfCurrentValue", selfCurrentValue);

  const allCurrentValues = allValuePaths.map(valuePath => {
    return get(draft, `${ pathBase }.${ valuePath }`, null);
  });
// console.log("appendSourceColumns::allCurrentValues", allCurrentValues);

  const selfIndex = allCurrentValues.findIndex(v => v === selfCurrentValue);

  allCurrentValues.splice(selfIndex, 1);
// console.log("appendSourceColumns::otherCurrentValues", allCurrentValues);

  const requiredColumns = [
    ...allCurrentValues.filter(v => v !== value),
    value
  ].filter(Boolean).filter(v => v !== "default");
// console.log("appendSourceColumns::requiredColumns", requiredColumns);

  if (requiredColumns.length) {
    set(draft, path, `${ url }?cols=${ requiredColumns }`);
  }
  else {
    set(draft, path, url);
  }
}

const HeatmapColumnControl = ({ valuePath, paintPath, defaultValue, columnValues, params = {} }) => {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Icon } = UI || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };
  const { useFalcor, pgEnv } = React.useContext(MapEditorContext);
  const { falcor, falcorCache } = useFalcor();
  const { state, setState } = React.useContext(SymbologyContext);

// console.log("HeatmapColumnControl::valuePath, paintPath", valuePath, paintPath);

  const { viewId, sourceId } = useMemo(() => {
    return {
      viewId: get(state,`symbology.layers[${ state.symbology.activeLayer }].view_id`),
      sourceId: get(state,`symbology.layers[${ state.symbology.activeLayer }].source_id`)
    }
  }, [state]);

  const pathBase = params?.version === "interactive"
    ? `symbology.layers[${ state.symbology.activeLayer }]${ params.pathPrefix }`
    : `symbology.layers[${ state.symbology.activeLayer }]`;

  const sourcePath = `symbology.layers[${ state.symbology.activeLayer }]`;

  const column = useMemo(() => {
    return get(state, `${ pathBase }.${ valuePath }`, "default");
  }, [state, pathBase, valuePath]);

  useEffect(() => {
    if (sourceId) {
      falcor.get([
        "uda", pgEnv, "sources", "byId", sourceId, "metadata"
      ]);
    }
  }, [pgEnv, sourceId]);

  const columns = useMemo(() => {
    let columns = get(falcorCache, [
      "uda", pgEnv, "sources", "byId", sourceId, "metadata", "value", "columns"
    ], []);
    if (columns.length === 0) {
      columns = get(falcorCache, [
        "uda", pgEnv, "sources", "byId", sourceId,  "metadata", "value"
      ], []);
    }
    if (Array.isArray(columns)) {
      return columns.filter(col => isNumericColumnType(col.type));
    }
    return [];
  }, [pgEnv, sourceId, falcorCache]);
// console.log("HeatmapColumnControl::columns", columns);

  const handleOnChange = React.useCallback(e => {
    const value = e.target.value;

// console.log("HeatmapColumnControl::handleOnChange::value", value);
// console.log("HeatmapColumnControl::handleOnChange::paintPath", paintPath);

    setState(draft => {
      appendSourceColumns(draft, value, pathBase, sourcePath, valuePath, columnValues);

      if (value === "default") {
        set(draft, `${ pathBase }.${ paintPath }`, defaultValue);
      }
      else {
        set(draft, `${ pathBase }.${ paintPath }`, ["get", value]);
      }

      set(draft, `${ pathBase }.${ valuePath }`, value);
    });
  }, [setState, pathBase, sourcePath, valuePath, paintPath, defaultValue, columnValues]);

  return (
    <div className={t.selectRow}>
      <select
        className={t.select}
        value={ column }
        onChange={ handleOnChange }
      >
        <option value="default">Default</option>
        { columns.map(col => (
            <option key={ col.name }
              value={ col.name }
            >
              { col.display_name || col.name }
            </option>
          ))
        }
      </select>
      <Icon icon="ChevronDown" className={t.selectCaretIcon}/>
    </div>
  )
}

const HeatmapBins = [
  { value: 2, label: "2 Bins" },
  { value: 3, label: "3 Bins" },
  { value: 4, label: "4 Bins" },
  { value: 5, label: "5 Bins" },
  { value: 6, label: "6 Bins" },
  { value: 7, label: "7 Bins" },
  { value: 8, label: "8 Bins" },
  { value: 9, label: "9 Bins" },
]

const HeatmapBinsControl = ({ keyPath, paintPath, binsPath, params = {} }) => {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Icon } = UI || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };

  const { state, setState } = React.useContext(SymbologyContext);

  const pathBase = params?.version === "interactive"
    ? `symbology.layers[${ state.symbology.activeLayer }]${ params.pathPrefix }`
    : `symbology.layers[${ state.symbology.activeLayer }]`;

  const colorKey = get(state, `${ pathBase }${ keyPath }`, defaultHeatmapColorKey);
  const numbins = get(state, `${ pathBase }${ binsPath }`, defaultHeatmapNumbins);

  const handleOnChange = React.useCallback(e => {
    const numbins = e.target.value;
    setState(draft => {
      set(draft, `${ pathBase }${ binsPath }`, numbins);
      set(draft, `${ pathBase }${ paintPath }`, generateHeatmapPaintColor(colorbrewer[colorKey][numbins]))
    });
  }, [setState, pathBase, binsPath, paintPath, colorKey]);

  return (
    <div className={t.selectRow}>
      <select
        className={t.select}
        value={ numbins }
        onChange={ handleOnChange }
      >
        { HeatmapBins.map(bin => (
            <option key={ bin.value }
              value={ bin.value }
            >
              { bin.label }
            </option>
          ))
        }
      </select>
      <Icon icon="ChevronDown" className={t.selectCaretIcon}/>
    </div>
  )
}

const HeatmapColorControl = ({ keyPath, paintPath, binsPath, params = {} }) => {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Icon } = UI || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };

  const { state, setState } = React.useContext(SymbologyContext);

  const pathBase = params?.version === "interactive"
    ? `symbology.layers[${ state.symbology.activeLayer }]${ params.pathPrefix }`
    : `symbology.layers[${ state.symbology.activeLayer }]`;

  const colorKey = get(state, `${ pathBase }${ keyPath }`, defaultHeatmapColorKey);
  const numbins = get(state, `${ pathBase }${ binsPath }`, defaultHeatmapNumbins);

  const currentColors = colorbrewer[colorKey][numbins];

  const handleOnChange = React.useCallback(colorKey => {
    setState(draft => {
      set(draft, `${ pathBase }${ keyPath }`, colorKey);
      set(draft, `${ pathBase }${ paintPath }`, generateHeatmapPaintColor(colorbrewer[colorKey][numbins]))
    })
  }, [setState, pathBase, paintPath, keyPath, numbins]);

  return (
    <div className={t.paletteControl}>
      <ControlMenu 
        button={
          <div className={t.paletteButton}>
            <div className={t.paletteButtonSwatches}>
              { currentColors.map((d, i) =>
                  <div key={ d }
                    className={t.paletteRampSwatch}
                    style={ { backgroundColor: d } }/>
                )
              }
            </div>
            <div className={t.paletteCaretWrapper}> 
              <Icon icon="ChevronDown" className={t.paletteCaretIcon}/> 
            </div>
          </div>
        }
      >
        <div className={t.paletteGroupHeader}>
          <div className={t.paletteGroupHeaderLabel}>SEQUENTIAL</div>
        </div>
        { colorbrewer.schemeGroups.sequential.map(key => (
            <ColorMenuItem key={ key }
              colorKey={ key }
              numbins={ numbins }
              active={ key === colorKey }
              onChange={ handleOnChange }/>
          ))
        }
        <div className={t.paletteGroupHeader}>
          <div className={t.paletteGroupHeaderLabel}>Diverging</div>
        </div>
        { colorbrewer.schemeGroups.diverging.map(key => (
            <ColorMenuItem key={ key }
              colorKey={ key }
              numbins={ numbins }
              active={ key === colorKey }
              onChange={ handleOnChange }/>
          ))
        }
      </ControlMenu>
    </div>
  )
}

const ColorMenuItem = ({ colorKey, numbins, active, onChange }) => {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };

  const handleOnChange = React.useCallback(e => {
    onChange(colorKey);
  }, [onChange, colorKey]);

  return (
    <div className={active ? t.paletteMenuItemOn : t.paletteMenuItem}>
      <div className={t.paletteMenuItemSpacer}/>
      <div className={active ? t.paletteMenuItemSwatchesOn : t.paletteMenuItemSwatches}
        onClick={ handleOnChange }
      >
        { colorbrewer[colorKey][numbins].map((d, i) =>
            <div key={ i }
              className={t.paletteRampSwatch}
              style={ { backgroundColor: d } }/>
          )
        }
      </div>
    </div>
  )
}

export const controlTypes = {
  'color': ColorControl,
  'hexColor': HexColor,
  'categoricalColor': CategoricalColorControl,
  'rangeColor': ColorRangeControl,
  'categoryControl': CategoryControl,
  'choroplethControl':ChoroplethControl,
  'circleControl': CircleControl,
  'interactiveFilterControl': InteractiveFilterControl,
  'range': RangeControl,
  'simple': SimpleControl,
  'select': SelectControl,
  'selectType': SelectTypeControl,

  'selectViewColumn': SelectViewColumnControl,

  'filterGroupControl': FilterGroupControl,
  'viewGroupControl': ViewGroupControl,
  'toggleControl': ToggleControl,

  'heatmapColorControl': HeatmapColorControl,
  'heatmapBinsControl': HeatmapBinsControl,
  'heatmapColumnControl': HeatmapColumnControl
}
