import React, { useMemo, useContext, Fragment } from 'react'
import { SymbologyContext } from '../../'
import { MapEditorContext } from "../../../context"
import { ThemeContext } from "~/dms/packages/dms/src"
import { useMapLegendTheme } from "~/dms/packages/dms/src/map"
import { legendPanelTheme } from "./LegendPanel.theme"
import { useMapTheme } from "~/dms/packages/dms/src/map"
import { get, set } from 'lodash-es'
import { LayerMenu, LayerInfo } from './LayerPanel'
import { SourceAttributes, ViewAttributes, getAttributes } from "../../../attributes"
import { fnumIndex } from '../LayerEditor/datamaps'
import { extractState } from '../../stateUtils'

const STOP_THE_PROP = e => e.stopPropagation();

export function VisibilityButton ({layer}) {
  const { state, setState  } = React.useContext(SymbologyContext);
  const legendTheme = useMapLegendTheme();
  const { theme, UI } = React.useContext(ThemeContext) || {};
  const { Icon, Button } = UI || {};
  const t = { ...legendPanelTheme, ...(theme?.mapeditor?.legendPanel || {}) };
  const { activeLayer } = state.symbology;
  const controlButtonStateClass = activeLayer == layer.id
    ? legendTheme.controlButtonActive
    : legendTheme.controlButtonInactive;
  const visible = layer.isVisible;
  const onClick = React.useCallback(e => {
    e.stopPropagation();
    setState(draft => {
      const isVisible = !visible;
      const visibility = isVisible ? 'visible' : 'none';
      draft.symbology.layers[layer.id].isVisible = isVisible;
      draft.symbology.layers[layer.id].layers.forEach((d, i) => {
        draft.symbology.layers[layer.id].layers[i].layout =  { visibility }
      })
    })
  }, [setState, visible]);
  return (
    // legendTheme's control-button classes stay on the wrapper (they are fill classes, aimed at the old filled
    // glyphs); the button and icon take the v6 look
    <span className={`${controlButtonStateClass} ${legendTheme.controlButton} ${t.visibilitySlot}`}>
      <Button
        activeStyle="iconRow"
        title={visible ? 'Hide layer' : 'Show layer'}
        aria-pressed={!visible}
        onClick={onClick}
      >
        <Icon icon={visible ? 'Eye' : 'EyeOff'} className={t.visibilityIcon}/>
      </Button>
    </span>
  )
}

// const typeSymbols = {
//   'fill': ({layer,color}) => {
//       //let color = get(layer, `layers[1].paint['fill-color']`, '#ccc')
//       return (
//         <div className='pr-2'>
//           <div className={'w-4 h-4 rounded '} style={{backgroundColor:color}} />
//         </div>
//       )
//   },
//   'circle': ({layer,color}) => {
//       //let color = get(layer, `layers[0].paint['circle-color']`, '#ccc')
//       let borderColor = get(layer, `layers[0].paint['circle-stroke-color']`, '#ccc')
//       return (
//         <div className='pl-0.5 pr-2'>
//           <div className={'w-3 h-3 rounded-full '} style={{backgroundColor:color, borderColor}} />
//         </div>
//       )
//   },
//   'line': ({layer, color}) => {
//       return (
//         <div className='pr-2'>
//           <div className={'w-4 h-1'} style={{backgroundColor:color}} />
//         </div>
//       )
//   }
// }

// radial-gradient(circle,
//                 rgba(42, 123, 155, 1) 0%,
//                 rgba(87, 199, 133, 1) 50%,
//                 rgba(237, 221, 83, 1) 100%)
;

export const useHeatmapRadialGradient = colors => {
  const stops = React.useMemo(() => {
    const step = 40.0 / colors.length;
    return [
      `${ colors[0] } 30%`,
      ...colors.slice(1).reduce((a, c, i) => {
        a.push([`${ c } ${ 30.0 + step * (i + 2)  }%`])
        return a;
      }, [])
    ];
  }, [colors]);

  return React.useMemo(() => {
    return `radial-gradient(${ stops })`;
  }, [stops]);
}

const HeatmapLegendSymbol = ({ colors, legendTheme }) => {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...legendPanelTheme, ...(theme?.mapeditor?.legendPanel || {}) };

  const gradient = useHeatmapRadialGradient(colors);

  return (
    <div className={legendTheme.symbolWrapper}>
      <div className={t.heatmapSwatch}
        style={ {
          background: Array.isArray(colors) ? gradient : null,
          backgroundColor: Array.isArray(colors) ? null : colors
        } }
      />
    </div>
  )
}

const LegendSymbol = ({ layer, color, legendTheme }) => {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...legendPanelTheme, ...(theme?.mapeditor?.legendPanel || {}) };

// console.log("LegendSymbol::color", color)

  return layer?.type === "circle" ? (
    <div className={legendTheme.symbolWrapper}>
      <div className={t.circleSwatch}
        style={ {
          backgroundColor: color,
          borderColor: get(layer, `layers[0].paint['circle-stroke-color']`, '#ccc')
        } }
      />
    </div>
  ) : layer?.type === "line" ? (
    <div className={legendTheme.symbolWrapper}>
      <div className={t.lineSwatch}
        style={ {
          backgroundColor: color
        } }
      />
    </div>
  ) : layer?.type === "heatmap" ? (
    <HeatmapLegendSymbol colors={ color } legendTheme={legendTheme}/>
  ) : (
    <div className={legendTheme.symbolWrapper}>
      <div className={t.fillSwatch}
        style={ {
          backgroundColor: color
        } }
      />
    </div>
  )
}

function CategoryLegend({ layer, toggleSymbology }) {
  const legendTheme = useMapLegendTheme();
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...legendPanelTheme, ...(theme?.mapeditor?.legendPanel || {}) };

  // const Symbol = React.useMemo(() => {
  //   return typeSymbols[layer.type] || typeSymbols['fill'];
  // }, [layer.type]);

  const legenddata = React.useMemo(() => {
    const legenddata = layer?.['legend-data'] || [];
    if (!legenddata || (legenddata.length === 0)) {
      return [];
    }
    return legenddata;
  }, [layer]);

  return (
    <div
      className={t.categoryList}
      onClick={toggleSymbology}
    >
      { legenddata.map((d, i) => (
          <div key={ i } className={`${t.legendItem} ${legendTheme.rowHover}`}>
            <LegendSymbol layer={ layer } color={ d.color } legendTheme={legendTheme}/>
            <div className={legendTheme.label}><span className={t.legendItemText}>{d.label}</span></div>
          </div>
        ))
      }
    </div>
  )
}

function InteractiveLegend({ layer, toggleSymbology }) {
  const legendTheme = useMapLegendTheme();
  const { state, setState } = React.useContext(SymbologyContext);

  let { interactiveFilters } = useMemo(() => {
    return {
      interactiveFilters: get(layer, `['interactive-filters']`, []),
    };
  }, [layer]);

  const selectedInteractiveFilterIndex = layer?.selectedInteractiveFilterIndex;
  const activeFilterLayerType = layer?.['interactive-filters']?.[selectedInteractiveFilterIndex]?.['layer-type'];
  return (
    <div
      className={legendTheme.horizontalPanel}
    >
      {activeFilterLayerType === 'categories' && <CategoryLegend layer={layer} toggleSymbology={toggleSymbology}/>}
      {activeFilterLayerType === 'choropleth' && <StepLegend layer={layer} toggleSymbology={toggleSymbology}/>}
      {activeFilterLayerType === 'circles' && (<CircleLegend layer={layer} toggleSymbology={toggleSymbology} />)}
    </div>
  );
}

function CircleLegend({ layer, toggleSymbology }) {
  const legendTheme = useMapLegendTheme();
  const { theme, UI } = React.useContext(ThemeContext) || {};
  const { Icon } = UI || {};
  const t = { ...legendPanelTheme, ...(theme?.mapeditor?.legendPanel || {}) };
 // console.log("CircleLegend", layer);
  let { minRadius, maxRadius, lowerBound, upperBound, isLoadingColorbreaks, dataColumn } = useMemo(() => {
    return {
      isLoadingColorbreaks: get(layer, `['is-loading-colorbreaks']`, false),
      minRadius: get(layer,`['min-radius']`, 8),
      maxRadius: get(layer,`['max-radius']`, 128),
      lowerBound: get(layer,`['lower-bound']`, null),
      upperBound: get(layer,`['upper-bound']`, null),
      dataColumn: get(layer, `['data-column']`, null)
    };
  }, [layer]);
  if (isLoadingColorbreaks) {
    return (
      <div className={t.loadingWrapper}>
        <div className={legendTheme.loading}>
          <span className={t.loadingText}>
            <span className={t.loadingSpinner}/>
            Creating legend...
          </span>
        </div>
      </div>
    );
  }
  return (
    <div
      className={t.circleLegend}
      onClick={toggleSymbology}
    >
      <div className={t.circleLegendScale}>
        <div className={t.circleLegendRow}>
          <div>{minRadius}px</div>
          <div>{maxRadius}px</div>
        </div>
        <div className={t.circleLegendArrowWrap}>
          <span className={t.circleLegendRule}/>
          <Icon icon="ArrowRight" className={t.circleLegendArrow}/>
        </div>
        <div className={t.circleLegendRow}>
          <div>{fnumIndex(lowerBound)}</div>
          <div>{fnumIndex(upperBound)}</div>
        </div>
      </div>
      <div className={t.circleLegendColumn}>{dataColumn}</div>
    </div>
  );
}

function StepLegend({ layer, toggleSymbology }) {
  const legendTheme = useMapLegendTheme();
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...legendPanelTheme, ...(theme?.mapeditor?.legendPanel || {}) };
  //console.log('StepLegend', layer)
  const { state, setState  } = React.useContext(SymbologyContext);
  let { legenddata, isLoadingColorbreaks } = useMemo(() => {
    return {
      legenddata : get(layer, `['legend-data']`, []),
      isLoadingColorbreaks: get(layer, `['is-loading-colorbreaks']`, false)
    }
  },[state]);
  // const Symbol = typeSymbols[layer.type] || typeSymbols['fill']``

  if(isLoadingColorbreaks){
    return (
      <div className={t.loadingWrapper}>
        <div className={legendTheme.loading} >
          <span className={t.loadingText}>
            <span className={t.loadingSpinner}/>
            Creating legend...
          </span>
        </div>
      </div>
    )
  }

  return (
    <div
      className={t.stepList}
      onClick={toggleSymbology}
    >
      {legenddata.map((d,i) => (
        <div key={i} className={`${t.legendItem} ${legendTheme.rowHover}`}>
          <LegendSymbol layer={ layer } color={ d.color } legendTheme={legendTheme}/>
          <div className={legendTheme.label}><span className={t.legendItemText}>{d.label}</span></div>
        </div>
      ))}
    </div>
  )
}

function HorizontalLegend({ layer, toggleSymbology }) {
  const legendTheme = useMapLegendTheme();
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...legendPanelTheme, ...(theme?.mapeditor?.legendPanel || {}) };
  const { state, setState  } = React.useContext(SymbologyContext);
  let { legenddata, isLoadingColorbreaks, showOther } = useMemo(() => {
    return {
      legenddata : get(layer, `['legend-data']`, []),
      isLoadingColorbreaks: get(layer, `['is-loading-colorbreaks']`, false),
      showOther: get(layer, `['category-show-other']`, '#ccc')
    }
  },[state]);
  const isShowOtherEnabled = showOther === '#ccc'

  if(isLoadingColorbreaks){
    return (
      <div className={t.loadingWrapper}>
        <div className={legendTheme.loading} >
          <span className={t.loadingText}>
            <span className={t.loadingSpinner}/>
            Creating legend...
          </span>
        </div>
      </div>
    )
  }

  // the ramp: one thin rounded bar, the class labels under it (legendTheme's panel / track / label classes stay
  // on the wrappers)
  return (
    <div
      className={`${legendTheme.horizontalPanel} ${t.ramp}`}
      onClick={toggleSymbology}
    >
      <div className={legendTheme.horizontalTrack}>
        <div className={t.ramp}>
          <div className={t.rampBar}>
            {legenddata.map((d, i) => (
              <div
                key={`horizontal_legend_item_${i}`}
                className={t.rampSegment}
                style={{ backgroundColor: d.color }}
              />
            ))}
          </div>
          <div className={`${legendTheme.secondaryLabel} ${t.rampLabels}`}>
            {legenddata.map((d, i) => (
              <span key={`horizontal_legend_label_${i}`} className={t.rampLabel}>
                { isShowOtherEnabled && i === legenddata.length-1 ? 'N/A' : legenddata[i].label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

const RGBA_REGEX = /^rgba[(](\d{1,3})[, ]+(\d{1,3})[, ]+(\d{1,3})[, ]+\d{1,3}[)]$/;
const rgbaToRgb = color => {
  if (!RGBA_REGEX.test(color)) return color;
  const [, r, g, b] = RGBA_REGEX.exec(color);
  return `rgb(${ r }, ${ g }, ${ b })`;
}

const useHeatmapLinearGradient = (colors, direction = "to top") => {
  const stops = React.useMemo(() => {
    const step = 40.0 / colors.length;
    return [
      `${ colors[0] } 60%`,
      ...colors.slice(1).reduce((a, c, i) => {
        a.push([`${ c } ${ 60.0 + step * (i + 2)  }%`])
        return a;
      }, [])
    ];
  }, [colors]);

  return React.useMemo(() => {
    return `linear-gradient(${ direction }, ${ stops })`;
  }, [stops]);
}

const HorizontalHeatmapLegend = ({ layer, colors, toggleSymbology }) => {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...legendPanelTheme, ...(theme?.mapeditor?.legendPanel || {}) };

  const gradient = useHeatmapLinearGradient(colors, "to left");

  return (
    <div className={t.hHeatmap}>
      <div className={t.hHeatmapBar}
        style={ {
          background: gradient
        } }/>
      <div className={t.hHeatmapLabels}>
        <span className={t.hHeatmapLabel}>low density</span>
        <span className={t.hHeatmapLabel}>high density</span>
      </div>
    </div>
  )
}

const VerticalHeatmapLegend = ({ layer, colors, toggleSymbology }) => {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...legendPanelTheme, ...(theme?.mapeditor?.legendPanel || {}) };

  const gradient = useHeatmapLinearGradient(colors);

  return (
    <div className={t.vHeatmap}>
      <div className={t.vHeatmapBar}
        style={ {
          background: gradient
        } }/>
      <div className={t.vHeatmapLabels}>
        <div className={t.vHeatmapLabelLow}>
          low density
        </div>
        <div className={t.vHeatmapLabelHigh}>
          high density
        </div>
      </div>
    </div>
  )
}

const HEATMAP_COLOR_REGEX = /^[#]|rgba/;

export const GET_PAINT_VALUE = {
  'fill': (layer) => {
    const opacity = get(layer, `layers[1].paint['fill-opacity']`, '#ccc');
    return opacity === 0 ? get(layer, `layers[0].paint['line-color']`, '#ccc') : get(layer, `layers[1].paint['fill-color']`, '#ccc')
  },
  'circle': (layer) => {
    return  get(layer, `layers[0].paint['circle-color']`, '#ccc');
  },
  'line': (layer) => {
    return get(layer, `layers[1].paint['line-color']`, '#ccc');
  },
  'heatmap': layer => {
    return get(layer, `layers[0].paint['heatmap-color']`, ['#fff', "#000"])
            .filter(p => HEATMAP_COLOR_REGEX.test(p)).reverse();
  }
}

function LegendRow ({ layer, i, numLayers, onRowMove }) {
  const { state, setState  } = React.useContext(SymbologyContext);
  const legendTheme = useMapLegendTheme();
  const { theme, UI } = React.useContext(ThemeContext) || {};
  const { Icon, Button } = UI || {};
  const t = { ...legendPanelTheme, ...(theme?.mapeditor?.legendPanel || {}) };
  const { useFalcor, pgEnv, baseUrl } = useContext(MapEditorContext);
  const { falcor, falcorCache } = useFalcor();
  const { activeLayer } = state.symbology;

  let {
    layerType: type,
    mapboxLayerType,
    legendOrientation, 
    selectedInteractiveFilterIndex,
    interactiveFilters,
    dataColumn,
    filterGroup,
    filterGroupLegendColumn,
    filterGroupName,
    viewGroup,
    viewGroupName,
    sourceId,
    dynamicFilters,
    isLayerControlledByPlugin
  } = useMemo(() => {
    const pluginData = get(state, `symbology.pluginData`, {});
    const isLayerControlledByPlugin = (Object.keys(pluginData) || []).some(pluginName => Object.values(pluginData[pluginName]['active-layers'] || {}).includes(layer.id))

    return {
      isLayerControlledByPlugin,
      mapboxLayerType: get(layer, "type"),
      initialViewId: get(layer,`initial-view-id`),
      sourceId: get(layer,`source_id`),
      legendOrientation: get(layer, `['legend-orientation']`, 'vertical'),
      layerType : get(layer, `['layer-type']`),
      selectedInteractiveFilterIndex: get(layer, `['selectedInteractiveFilterIndex']`),
      interactiveFilters: get(layer, `['interactive-filters']`, []),
      dataColumn: get(layer, `['data-column']`, []),
      filterGroup: get(layer, `['filter-group']`, []),
      filterGroupName: get(layer, `['filter-group-name']`, ''),
      filterGroupLegendColumn: get(layer, `['filter-group-legend-column']`, ''),
      viewGroup: get(layer, `['filter-source-views']`, []),
      viewGroupName: get(layer, `['view-group-name']`, ''),
      dynamicFilters:get(layer, `['dynamic-filters']`, []),
    }
  }, [state, layer]);

// console.log("LegendRow::layer", layer);
// console.log("LegendRow::mapboxLayerType", mapboxLayerType);

  const toggleSymbology = () => {
    setState(draft => {
        draft.symbology.activeLayer = activeLayer === layer.id ? '' : layer.id
    })
  }
  const shouldDisplayColorSquare =
    type === "simple" || type === "heatmap" ||
    (type === "interactive" &&
      interactiveFilters?.[selectedInteractiveFilterIndex]?.["layer-type"] ===
        "simple") ||
    !type;
  // const Symbol = typeSymbols[layer.type] || typeSymbols['fill']
  let paintValue = GET_PAINT_VALUE?.[layer?.type] ? GET_PAINT_VALUE?.[layer?.type](layer) : '#fff'
  const layerTitle = layer.name ?? filterGroupName;
  const layerSource = useMemo(
    () => get(falcorCache, ["uda", pgEnv, "sources", "byId", sourceId], {}),
    [sourceId, falcorCache]
  );

// console.log("LegendRow::layerSource", layerSource);

  const isActiveLayer = activeLayer == layer.id;
  const controlButtonStateClass = isActiveLayer
    ? legendTheme.controlButtonActive
    : legendTheme.controlButtonInactive;

  // The row controls are borderless icon buttons (UI.Button iconRow). legendTheme's control-button classes are
  // fill classes aimed at the old filled glyphs, so they sit on the wrapping slots, where they can't repaint the
  // v6 stroke icons; controlButtonReveal still shows the info button on hover.
  const legendTitle = (
    <div className={t.title} onClick={toggleSymbology} >
      { shouldDisplayColorSquare ? (
          <div className={t.titleSymbol}>
            <LegendSymbol layer={ layer } color={ paintValue } legendTheme={legendTheme}/>
            <span className={t.titleText}>{ layerTitle }</span>
          </div>
        ) : (
          <span className={t.titleText}>{ layerTitle }</span>
        )
      }
      <div className={t.controls}>
        {/* info + reorder show on hover / focus, over the end of the title, so the title keeps the width */}
        <div className={t.controlsHover}>
          <div className={`${t.controlSlot} ${controlButtonStateClass} ${legendTheme.controlButtonReveal} ${legendTheme.controlButton}`}
            onClick={ STOP_THE_PROP }
          >
            <LayerInfo
              source={layerSource}
              layer={layer}
              baseUrl={baseUrl}
              button={<Icon icon="Info" className={t.controlIcon}/>}
            />
          </div>
          {/* no stopPropagation here: as before, a move click also reaches the title's toggle */}
          <div className={`${t.controlSlot} ${controlButtonStateClass} ${legendTheme.controlButton}`}>
            <Button
              activeStyle="iconRow"
              title="Move up"
              disabled={i === 0}
              onClick={() => {
                onRowMove(i, i-1)
              }}
            >
              <Icon icon="ChevronUp" className={t.controlIcon}/>
            </Button>
            <Button
              activeStyle="iconRow"
              title="Move down"
              disabled={i === numLayers-1}
              onClick={ () => {
                onRowMove(i, i+1)
              }}
            >
              <Icon icon="ChevronDown" className={t.controlIcon}/>
            </Button>
          </div>
        </div>
        <div className={`${t.controlSlot} ${controlButtonStateClass} ${legendTheme.controlButton}`}
          onClick={ STOP_THE_PROP }
        >
          <LayerMenu
            layer={layer}
            button={<Icon icon="Ellipsis" className={t.controlIcon}/>}
          />
        </div>
        <VisibilityButton layer={layer}/>
      </div>
    </div>
  );

  //----------------------------------
  // -- get selected source views
  // ---------------------------------
  React.useEffect(() => {
    if (sourceId) {
      (async () => {
        //console.time("fetch data");
        const lengthPath = ["uda", pgEnv, "sources", "byId", sourceId, "views", "length"];
        const resp = await falcor.get(lengthPath);
        falcor.get([
          "uda", pgEnv, "sources", "byId", sourceId, "views", "byIndex",
          { from: 0, to: get(resp.json, lengthPath, 0) - 1 },
          Object.values(ViewAttributes)
        ]);
      })()
    }
  }, [sourceId, falcor, pgEnv]);

  const views = React.useMemo(() => {
    return Object.values(get(falcorCache, ["uda", pgEnv, "sources", "byId", sourceId, "views", "byIndex"], {}))
      .map(v => getAttributes(get(falcorCache, v.value, {})));
  }, [falcorCache, sourceId, pgEnv]);

// console.log("LegendRow::views", views)

  const groupSelectorElements = [];
  if (type === "interactive" && !isLayerControlledByPlugin) {
    groupSelectorElements.push(
      <div
        key={`symbrow_${layer.id}_interactive`}
        className={`${legendTheme.groupLabel} ${t.groupRow}`}
      >
        <div className={legendTheme.groupMetaLabel}><span className={t.groupRowLabel}>Filters</span></div>
        <div className={legendTheme.selectorBox}>
          <select
            className={t.groupSelect}
            value={selectedInteractiveFilterIndex}
            onChange={(e) => {
              setState((draft) => {
                draft.symbology.layers[
                  layer.id
                ].selectedInteractiveFilterIndex = parseInt(e.target.value);
              });
            }}
          >
            {interactiveFilters.map((iFilter, i) => {
              return (
                <option key={i} value={i}>
                  {iFilter.label}
                </option>
              );
            })}
          </select>
        </div>
      </div>
    )
  }
  if(layer.filterGroupEnabled && !isLayerControlledByPlugin) {
    groupSelectorElements.push(
      <div
        key={`symbrow_${layer.id}_filtergroup`}
        className={`${legendTheme.groupLabel} ${t.groupLabelCentered} ${t.groupRow}`}
      >
        <div className={legendTheme.groupMetaLabel}><span className={t.groupRowLabel}>{filterGroupName}</span></div>
        <div className={legendTheme.selectorBox}>
          <select
            className={t.groupSelect}
            value={dataColumn}
            onChange={(e) => {
              setState((draft) => {
                if(type === 'interactive'){
                  draft.symbology.layers[layer.id]['interactive-filters'][selectedInteractiveFilterIndex]["data-column"] = e.target.value

                  if(draft.symbology.layers[layer.id]['interactive-filters'][selectedInteractiveFilterIndex]['layer-type'] === 'categories') {
                    draft.symbology.layers[layer.id]['interactive-filters'][selectedInteractiveFilterIndex]['categories'] = {};
                  }
                } else {
                  draft.symbology.layers[layer.id]["data-column"] = e.target.value

                  if(type === 'categories') {
                    draft.symbology.layers[layer.id]['categories'] = {};
                  }
                }
              });
            }}
          >
            {filterGroup.map((gFilter, i) => {
              const itemSuffix =
                filterGroupLegendColumn === gFilter.column_name
                  ? "**"
                  : !!filterGroupLegendColumn
                  ? ` (${filterGroupLegendColumn})`
                  : "";
              return (
                <option key={i} value={gFilter.column_name}>
                  {gFilter.display_name} {itemSuffix}
                </option>
              );
            })}
          </select>
        </div>
      </div>
    );
  }
  if(layer.viewGroupEnabled && !isLayerControlledByPlugin) {
    groupSelectorElements.push(
      <div
        key={`symbrow_${layer.id}_viewgroup`}
        className={`${legendTheme.groupLabel} ${t.groupLabelCentered} ${t.groupRow}`}
      >
        <div className={legendTheme.groupMetaLabel}><span className={t.groupRowLabel}>{viewGroupName}</span></div>
        <div className={legendTheme.selectorBox}>
          <select
            className={t.groupSelect}
            value={layer.view_id}
            onChange={(e) => {
              setState((draft) => {
                //draft.symbology.layers[layer.id].layers[0].source
                //draft.symbology.layers[layer.id].layers[0].source-layer
                //draft.symbology.layers[layer.id].layers[1].source
                //draft.symbology.layers[layer.id].layers[1].source-layer
                const newLayer = JSON.parse(
                  JSON.stringify(draft.symbology.layers[layer.id].layers).replaceAll(
                    layer.view_id,
                    e.target.value
                  )
                );
                draft.symbology.layers[layer.id].layers = newLayer;

                //sources[0].id
                //sources[0].source.tiles
                const newSources = JSON.parse(
                  JSON.stringify(
                    draft.symbology.layers[layer.id].sources
                  ).replaceAll(layer.view_id, e.target.value)
                );
                draft.symbology.layers[layer.id].sources = newSources;

                draft.symbology.layers[layer.id].view_id = e.target.value
              });
            }}
          >
            {viewGroup.map((view_id, i) => {
              const curView = views.find((v) => v.view_id === view_id);
              return (
                <option key={i} value={view_id}>
                  {curView?.version ?? curView?.view_id}
                </option>
              );
            })}
          </select>
        </div>
      </div>
    );
  }
  if(dynamicFilters.length > 0 && !isLayerControlledByPlugin) {
    groupSelectorElements.push(<DynamicFilter key={`${layer.id}_dynamic_filter`} layer={layer}/>)
  }
  return (
    <div
      className={`${
        activeLayer == layer.id ? legendTheme.rowActive : ""
      } ${legendTheme.row} ${legendTheme.rowHover} ${t.row}`}
    >
     <div className={isActiveLayer ? t.cardActive : t.card}>
      <div
        className={`${t.rowHeader} ${
          type === "interactive" && !shouldDisplayColorSquare ? t.rowHeaderInteractive : ""
        }`}
      >
        <div className={t.rowBody}>
          {legendTitle}
          {groupSelectorElements}
        </div>
      </div>
      {
        legendOrientation !== "none" && (
          legendOrientation === "horizontal" ? 
          type === "heatmap" ? (
            <div className={t.heatmapWrapper}>
              <HorizontalHeatmapLegend
                layer={ layer }
                colors={ paintValue }
                toggleSymbology={ toggleSymbology }/>
            </div>
          ) : (
            <HorizontalLegend layer={layer} toggleSymbology={toggleSymbology} />
          ) : (
            <>
              {type === "categories" && (
                <CategoryLegend layer={layer} toggleSymbology={toggleSymbology} />
              )}
              {type === 'circles' && (
                  <CircleLegend layer={layer} toggleSymbology={toggleSymbology} />
              )}
              {(type === "choropleth") && (
                <StepLegend layer={layer} toggleSymbology={toggleSymbology} />
              )}
              {type === "interactive" && (
                <InteractiveLegend
                  layer={layer}
                  toggleSymbology={toggleSymbology}
                />
              )}
              { type === "heatmap" && (
                  <div className={t.heatmapWrapper}>
                    <VerticalHeatmapLegend
                      layer={ layer }
                      colors={ paintValue }
                      toggleSymbology={ toggleSymbology }/>
                  </div>
                )
              }
            </>
          )
        )
      }
     </div>
    </div>
  );
}

function LegendPanel (props) {
  const { state, setState  } = React.useContext(SymbologyContext);
  const legendTheme = useMapLegendTheme();
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...legendPanelTheme, ...(theme?.mapeditor?.legendPanel || {}) };
  //console.log('layers', layers)
  const { allPluginActiveLayerIds, layers } = useMemo(() => {
    return extractState(state)
  }, [state])
  const droppedSection = React.useCallback((start, end) => {
    setState(draft => {
      const sections = Object.values(draft.symbology.layers);
      sections.sort((a,b) => b.order - a.order)
      const [item] = sections.splice(start, 1);
      sections.splice(end, 0, item);
      sections.reverse().forEach((item, i) => {
        item.order = i
      })
      draft.symbology.layers = sections.reverse()
        .reduce((out,sec) => {
          out[sec.id] = sec;
          return out
        },{})
    });
  }, []);

  const numLayers = useMemo(() => {
    return Object.values(layers).length;
  }, [layers]);
  return (
    <>
      {/* ------ Legend Pane ----------- */}
      <div className={`${legendTheme.panelInner} ${t.panel}`}>
        <p className={t.intro}>{"What viewers see on the Map View, in layer order. Edit a layer's entry on its Legend tab."}</p>
        {Object.values(layers)
          .sort((a,b) => b.order - a.order)
          .filter((layer, i) => {
            const isControlledByPlugin = allPluginActiveLayerIds.includes(layer.id);
            //which plugin controls this layer? And does it want to show the default legend?

            if(isControlledByPlugin) {
              const controllingPlugin = Object.keys(state.symbology.pluginData).find((pluginName) => {
                const pluginData = state.symbology.pluginData[pluginName];
                return Object.values(pluginData?.['active-layers']).includes(layer.id);
              });

              return state.symbology.pluginData[controllingPlugin]['default-legend'];
            } else {
              //always display legend if layer is not controlled by plugin
              return true;
            }
          })
          .map((layer,i) => <LegendRow key={layer.id} layer={layer} i={i} numLayers={numLayers} onRowMove={droppedSection}/>)}
      </div>
    </>
  )
}
export default LegendPanel;

const DynamicFilter = ({layer}) => {
  const { state, setState  } = React.useContext(SymbologyContext);
  const { theme, UI } = React.useContext(ThemeContext) || {};
  const { Icon } = UI || {};
  const t = { ...legendPanelTheme, ...(theme?.mapeditor?.legendPanel || {}) };
  const { useFalcor, pgEnv } = useContext(MapEditorContext);
  const { falcor, falcorCache } = useFalcor();
  let { layerType, dynamicFilters, viewId, joinViewId, joinTileColumnSet } = useMemo(() => {
    const joinConfig = layer?.join ?? layer?.['linked-data'] ?? null;
    return {
      viewId: get(layer, `view_id`),
      layerType: get(layer, `['layer-type']`),
      dynamicFilters: get(layer, `['dynamic-filters']`, [])?.filter(dynamicF => !!dynamicF.column_name),
      joinViewId: joinConfig?.source?.viewId ?? null,
      joinTileColumnSet: new Set(Array.isArray(joinConfig?.tileColumns) ? joinConfig.tileColumns : []),
    };
  }, [state, layer]);

  const selectedColumnNames = dynamicFilters?.map(dynamicF => dynamicF.column_name);

  React.useEffect(() => {
    if (selectedColumnNames.length > 0) {
      selectedColumnNames.forEach(colName => {
        const colKey = (colName).split('AS ')[0].trim();
        const effectiveViewId = joinViewId && joinTileColumnSet.has(colKey) ? joinViewId : viewId;
        const options = JSON.stringify({
          groupBy: [colKey],
          exclude: { [colKey]: ['null'] },
          orderBy: { "2": 'desc' }
        });
        falcor.get([
          'uda', pgEnv, 'viewsById', effectiveViewId, 'options', options, 'dataByIndex', { from: 0, to: 200 }, [colName, 'count(1)::int as count']
        ]);
      });
    }
  }, [selectedColumnNames, viewId, joinViewId]);

  return (
    <div className={t.dynamicFilters}>
      <p className={t.dynamicFiltersTitle}>Dynamic filters</p>
      { dynamicFilters.map((dFilter, i) => {
          const colName  = dFilter.column_name;
          const colKey = (colName).split('AS ')[0].trim();
          const effectiveViewId = joinViewId && joinTileColumnSet.has(colKey) ? joinViewId : viewId;
          const options = JSON.stringify({
            groupBy: [colKey],
            exclude: { [colKey]: ['null'] },
            orderBy: { "2": 'desc' }
          })
          const sampleData =  Object.values(
            get(falcorCache,
              ['uda', pgEnv, 'viewsById', effectiveViewId, 'options', options, 'dataByIndex'],
              []
              )
          ).map(v =>  v?.[colName]).filter(val => typeof val !== "object");

          sampleData.sort();

          return (
            <div key={ `${ colName }_${ i }_legend_filter_option_row` } className={t.dynamicFilterRow}>
              <DynamicFilterControl
                layer={ layer }
                filterIndex={ i }
                sampleData={ sampleData }
                button={
                  <div className={t.dynamicFilterButton}>{dFilter.display_name} <Icon icon="ChevronDown" className={t.dynamicFilterCaret}/> </div>
                }
              />
            </div>
          )
        })
      }
    </div>
  )
}



function DynamicFilterControl({button, layer, sampleData, filterIndex}) {
  const { state, setState  } = React.useContext(SymbologyContext);
  const { UI } = React.useContext(ThemeContext) || {};
  const { Popup } = UI || {};
  const mapTheme = useMapTheme();

  const {filterValues} = useMemo(() => {
    return {
      filterValues:get(layer, `['dynamic-filters'][${filterIndex}].values`, []),
    }
  }, [state, filterIndex])
  return (
    <Popup button={button} preventCloseOnClickOutside={false}>
      <div className={mapTheme.popup.listPanel}>
        {sampleData.map((datum) => (
          <div
            key={`menu_item_${datum}`}
            className={mapTheme.popup.listItem}
          >
            <input
              type="checkbox"
              checked={filterValues.includes(datum)}
              onChange={() => {
                if (filterValues.includes(datum)) {
                  setState((draft) => {
                    draft.symbology.layers[layer.id]["dynamic-filters"][filterIndex].values =
                      filterValues.filter((val) => val !== datum);
                  });
                } else {
                  setState((draft) => {
                    draft.symbology.layers[layer.id]["dynamic-filters"][filterIndex].values =
                      [...filterValues, datum];
                  });
                }
              }}
            />
            <div className={mapTheme.popup.listItemText}>
              {datum}
            </div>
          </div>
        ))}
      </div>
    </Popup>
  );
}
