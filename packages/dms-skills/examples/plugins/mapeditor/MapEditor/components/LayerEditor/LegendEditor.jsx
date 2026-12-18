import React, { useMemo}from 'react'
import {SymbologyContext} from '../../'
import { get, set } from 'lodash-es'
import { ThemeContext } from "~/dms/packages/dms/src"
import { legendEditorTheme } from './LegendEditor.theme'

import { InteractiveFilterControl } from './InteractiveFilterControl'
import typeConfigs from './typeConfigs'


const typeSymbols = {
  'fill': ({layer,color,t=legendEditorTheme}) => {
      //let color = get(layer, `layers[1].paint['fill-color']`, '#ccc')
      return (
        <div className={t.symbolFillWrapper}>
          <div className={t.symbolFill} style={{backgroundColor:color}} />
        </div>
      )
  },
  'circle': ({layer,color,t=legendEditorTheme}) => {
      //let color = get(layer, `layers[0].paint['circle-color']`, '#ccc')
      let borderColor = get(layer, `layers[0].paint['circle-stroke-color']`, '#ccc')
      return (
        <div className={t.symbolCircleWrapper}>
          <div className={t.symbolCircle} style={{backgroundColor:color, borderColor}} />
        </div>
      )
  },
  'line': ({layer, color, t=legendEditorTheme}) => {
      return (
        <div className={t.symbolLineWrapper}>
          <div className={t.symbolLine} style={{backgroundColor:color}} />
        </div>
      )
  }
}



function LegendEditor() {

// console.log("LegendEditor")

  const { state, setState  } = React.useContext(SymbologyContext);
  const { theme, UI } = React.useContext(ThemeContext) || {};
  const { Button } = UI;
  const t = { ...legendEditorTheme, ...(theme?.mapeditor?.legendEditor || {}) };
  const { layerType, selectedInteractiveFilterIndex } = useMemo(() => {
    return {
      selectedInteractiveFilterIndex: get(
        state,
        `symbology.layers[${state.symbology.activeLayer}]['selectedInteractiveFilterIndex']`
      ),
      layerType: get(state, `symbology.layers[${state.symbology.activeLayer}]['layer-type']`, 'fill'),
    }
  },[state]);

  let pathBase = `symbology.layers[${state.symbology.activeLayer}]`;
  if (layerType === "interactive") {
    pathBase = `symbology.layers[${state.symbology.activeLayer}]['interactive-filters'][${selectedInteractiveFilterIndex}]`;
  }
  
  const { type, legenddata, legendOrientation, showOther } = useMemo(() => {
    return {
      legendOrientation: get(state, `${pathBase}['legend-orientation']`, 'vertical'),
      legenddata : get(state, `${pathBase}['legend-data']`, []),
      type : get(state, `${pathBase}['type']`, 'fill'),
      showOther: get(state, `${pathBase}['category-show-other']`, '#ccc'),
    }
  },[state])

  const hideLegendEditor = (type !== "heatmap") && (!legenddata || (legenddata.length === 0));

  const isShowOtherEnabled = showOther === '#ccc';
  
  const Symbol = typeSymbols[type] || typeSymbols['fill'];

// console.log("LegendEditor::Symbol", Symbol);/

  const typeOptions = layerType === 'circles'
    ? [{ value: 'vertical', name: 'Visible' }, { value: 'none', name: 'None' }]
    : [{ value: 'vertical', name: 'Vertical' }, { value: 'horizontal', name: 'Horizontal' }, { value: 'none', name: 'None' }];
  const showLabels = layerType !== 'circles' && (legendOrientation === 'vertical' || legendOrientation === 'horizontal');

  return hideLegendEditor ?
    <div className={t.empty}>No legend data</div> : (
    <div className={t.root}>
      <section className={t.section}>
        <div className={t.sectionHead}><p className={t.eyebrow}>legend entry</p></div>
        <div className={t.row}>
          <span className={t.rowLabel}>Type</span>
          <div className={t.rowControl}>
            <span className={t.segWrap}>
              {typeOptions.map((opt) => (
                <Button
                  key={opt.value}
                  activeStyle={legendOrientation === opt.value ? 'segmentOn' : 'segment'}
                  onClick={() => {
                    setState((draft) => {
                      set(draft, `${pathBase}['legend-orientation']`, opt.value);
                    });
                  }}
                >
                  {opt.name}
                </Button>
              ))}
            </span>
          </div>
        </div>
      </section>
      {showLabels && (
        <section className={t.section}>
          <div className={t.sectionHead}><p className={t.eyebrow}>labels</p></div>
          {legenddata.map((d, i) => (
            <div key={`legend_label_${i}`} className={t.labelRow}>
              <span className={t.labelSwatch} style={{ backgroundColor: d.color }} />
              <input
                type="text"
                className={t.labelInput}
                value={legenddata[i].label}
                onChange={(e) =>
                  setState((draft) => {
                    set(
                      draft,
                      `${pathBase}['legend-data'][${i}].label`,
                      e.target.value
                    );
                  })
                }
              />
            </div>
          ))}
        </section>
      )}
      {showLabels && (
        <section className={t.section}>
          <div className={t.sectionHead}><p className={t.eyebrow}>preview</p></div>
          <div className={t.previewWrap}>
            <div className={t.previewCard}>
              {legendOrientation === 'horizontal' ? (
                <div className={t.previewHorizontal}>
                  {legenddata.map((d, i) => (
                    <div key={`legend_preview_${i}`} className={t.previewHorizontalItem}>
                      <span className={t.previewHorizontalLabel}>{d.label}</span>
                      <span className={t.previewHorizontalSwatch} style={{ backgroundColor: d.color }} />
                    </div>
                  ))}
                </div>
              ) : (
                <div className={t.previewVertical}>
                  {legenddata.map((d, i) => (
                    <div key={`legend_preview_${i}`} className={t.previewVerticalItem}>
                      <span className={t.previewSwatch} style={{ backgroundColor: d.color }} />
                      <span className={t.previewLabel}>{d.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  )
}


function LegendEditorContainer (props) {
  const { state, setState } = React.useContext(SymbologyContext);
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...legendEditorTheme, ...(theme?.mapeditor?.legendEditor || {}) };
  const activeLayer = useMemo(() => state.symbology?.layers?.[state.symbology.activeLayer] || null, [state])
  const config = useMemo(() => typeConfigs[activeLayer.type] || []
    ,[activeLayer.type])
  
  const layerType = activeLayer['layer-type'];

// console.log("LegendEditorContainer")

  return activeLayer && (
    <div>
      <div className={t.containerInner}>
        {layerType === "interactive" && <div className={t.interactiveFilterWrapper}>
          <InteractiveFilterControl path={"['interactive-filters']"} params={{enableBuilder: false}}/>
        </div>}
        <LegendEditor />
      </div>
    </div>
  )
} 

export default LegendEditorContainer