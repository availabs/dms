import React, { useContext , useMemo, Fragment}from 'react'
import {SymbologyContext} from '../../'
import { ThemeContext } from "~/dms/packages/dms/src"
import { toHex } from '../LayerManager/utils'
import { get, set } from 'lodash-es'

import { LayerMenu } from '../LayerManager/LayerPanel'
import typeConfigs from './typeConfigs'
import { wrapperTypes } from './ControlWrappers'
import { controlTypes } from './Controls'
import { layerEditorTheme } from './LayerEditor.theme'


const layerTypeNames = {
  'fill': 'Polygons',
  'line': 'Lines',
  'circle': 'Points',
  'heatmap': "Heat Map",
  'raster': 'Raster'
}

function StyleEditor (props) {
  const { state, setState } = React.useContext(SymbologyContext);
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...layerEditorTheme, ...(theme?.mapeditor?.layerEditor || {}) };
  const activeLayer = useMemo(() => state.symbology?.layers?.[state.symbology.activeLayer] || null, [state])
  let config = useMemo(() => typeConfigs[activeLayer.type] || []
    ,[activeLayer.type]);

// console.log("StyleEditor::props", props);

  if(props.type === 'interactive') {
    config = config.filter(c => c.label !== 'Interactive Filters').map(c => {
      let newControls = [...c.controls];
      let newConditonal;

      newControls = newControls.map(ic => ({...ic, params:{...ic.params, pathPrefix: props.pathPrefix, version: 'interactive'}}))
      if(c.conditional){
        if(Array.isArray(c.conditional)){
          newConditonal = c.conditional.map(cond => ({...cond, path: props.pathPrefix + cond.path}))
        }
        else {
          newConditonal = {...c.conditional, path: props.pathPrefix + c.conditional['path']} ;
        }

      }

      return {...c, controls: newControls, conditional: newConditonal}
    })
  }

  return activeLayer && (
    <div>
      <div className={props.type === 'interactive' ? t.styleEditorInteractive : t.styleEditor}>
      <div className={t.styleEditorTitle}>{layerTypeNames[activeLayer.type]}</div>
      {config
        .filter(c => {
          if(!c.conditional) {
            return true
          } else {
            if(Array.isArray(c.conditional)){
              return c.conditional.every(cond => {
                const condValue = get(state, `symbology.layers[${state.symbology.activeLayer}].${cond.path}`, '-999')
                return cond.conditions.includes(condValue)
              });
            }
            else {
              // console.log('has conditional')
              const condValue = get(state, `symbology.layers[${state.symbology.activeLayer}].${c.conditional.path}`, '-999')
              // console.log('has conditional',c.conditional, condValue)
              return c.conditional.conditions.includes(condValue)
            }
          }
        })
        .map((control,i) => {
          let ControlWrapper = wrapperTypes[control.type] || wrapperTypes['inline'];
          return (
            <div className={t.styleEditorRow} key={i}>
                <ControlWrapper
                  label={control.label}
                  controls={control.controls}
                />
            </div>
        )
      })}

    </div>
    </div>
  )
} 

export default StyleEditor