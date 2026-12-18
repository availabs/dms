import React, { useMemo, useEffect }from 'react'
import { ThemeContext } from "~/dms/packages/dms/src";
import {SymbologyContext} from '../../../'
import { get, set } from 'lodash-es'
import StyleEditor from '../StyleEditor';
import { generateDefaultName } from '../../LayerManager/SymbologyControl/useSymbologySave';
import { interactiveFilterControlTheme } from './InteractiveFilterControl.theme';

function InteractiveFilterControl({ path, params = {enableBuilder: true} }) {
  const { enableBuilder } = params;
  const { state, setState } = React.useContext(SymbologyContext);
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Button, Icon } = UI;
  const t = { ...interactiveFilterControlTheme, ...(theme?.mapeditor?.interactiveFilterControl || {}) };
  const { value: interactiveFilters, selectedInteractiveFilterIndex, layerName, activeLayer } = useMemo(() => {
    return {
      value: get(
        state,
        `symbology.layers[${state.symbology.activeLayer}].${path}`,
        []
      ),
      selectedInteractiveFilterIndex: get(
        state,
        `symbology.layers[${state.symbology.activeLayer}]['selectedInteractiveFilterIndex']`
      ),
      layerName: get(
        state,
        `symbology.layers[${state.symbology.activeLayer}]['name']`,
        ''
      ),
      activeLayer: get(state,`symbology.layers[${state?.symbology?.activeLayer}]`, {})
    };
  }, [state]);

  useEffect(() => {
    if(selectedInteractiveFilterIndex !== undefined && !interactiveFilters[selectedInteractiveFilterIndex]){
      setState(draft => {
        set(draft, `symbology.layers[${state.symbology.activeLayer}]['selectedInteractiveFilterIndex']`, undefined)
      })
    }
  }, [interactiveFilters]);

  const shouldDisplayInteractiveBuilder = enableBuilder && selectedInteractiveFilterIndex !== undefined && selectedInteractiveFilterIndex !== null;
  return (
    <div className={t.root}>
      <div className={t.header}>
        Interactive Filters
        {enableBuilder && <div className={t.actions}>
          <div className={t.removeButtonWrapper}><Button
            activeStyle='iconRowDanger'
            title="Remove the selected filter"
            onClick={() => {
              setState(draft => {
                const oldInteractiveFilters = get(
                  draft,
                  `symbology.layers[${state.symbology.activeLayer}].${path}`,
                  []
                )
                oldInteractiveFilters.splice(selectedInteractiveFilterIndex,1);
                set(draft,`symbology.layers[${state.symbology.activeLayer}].${path}`, oldInteractiveFilters )
              })
            }}
          >
            <Icon icon="XMark" className={t.removeIcon}/>
          </Button></div>
          <div className={t.addButtonWrapper}><Button
            activeStyle='iconRow'
            title="Add a filter"
            onClick={() => {
              setState(draft => {
                const baseFilterName = interactiveFilters[interactiveFilters.length-1]?.label || layerName;
                const newFilterName = generateDefaultName(baseFilterName);
                const newInteractiveFilter = {
                  ...activeLayer,
                  "layer-type": 'simple',
                  "label": newFilterName,
                  selectedInteractiveFilterIndex: undefined,
                  filterGroupEnabled: false,
                  viewGroupEnabled: false,
                  'filter-group': [],
                  'filter-group-name': '',
                  'view-group-name': '',
                  'filter-source-views': [],
                  'interactive-filters': null
                }
                const newInteractiveFilters = [...interactiveFilters, newInteractiveFilter];
                set(draft,`symbology.layers[${state.symbology.activeLayer}].${path}`, newInteractiveFilters )
                set(draft,`symbology.layers[${state.symbology.activeLayer}]['selectedInteractiveFilterIndex']`, newInteractiveFilters.length-1 )
              })
            }}
          >
            <Icon icon="Plus" className={t.addIcon}/>
          </Button></div>
        </div>
      }
      </div>
      <div 
        className={t.selectWrapper}>
        <select
          className={t.select}
          value={selectedInteractiveFilterIndex}
          onChange={(e) => {
            setState(draft => {
              set(draft, `symbology.layers[${state.symbology.activeLayer}]['selectedInteractiveFilterIndex']`, e.target.value)
            })
          }}
        >
          {(interactiveFilters || [])
            .map((iFilter, i) => {
              return (
                <option key={i} value={i}>{iFilter.label}</option>
              )
          })}
        </select>
        <Icon icon="ChevronDown" className={t.selectCaretIcon}/>
      </div>

      {
        shouldDisplayInteractiveBuilder && <InteractiveFilterbuilder />
      }
    </div>
  );
}

export const InteractiveFilterbuilder = () => {
  const { state, setState } = React.useContext(SymbologyContext);
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...interactiveFilterControlTheme, ...(theme?.mapeditor?.interactiveFilterControl || {}) };
  const { interactiveFilters, selectedInteractiveFilterIndex } = useMemo(() => {
    return {
      interactiveFilters: get(
        state,
        `symbology.layers[${state.symbology.activeLayer}]['interactive-filters']`,
        []
      ),
      selectedInteractiveFilterIndex: get(
        state,
        `symbology.layers[${state.symbology.activeLayer}]['selectedInteractiveFilterIndex']`,
        []
      ),
    };
  }, [state]);
  return (
    <>
      
      <div className={t.builderNameRow}>
        <span className={t.builderNameLabel}>Editing</span>
        <input
          type="text"
          className={t.builderNameInput}
          value={interactiveFilters[selectedInteractiveFilterIndex]?.label}
          onChange={(e) => {
            setState(draft => {
              set(draft,`symbology.layers[${state.symbology.activeLayer}]['interactive-filters'][${selectedInteractiveFilterIndex}].label`, e.target.value )
            })
          }}
        />
      </div>
      <StyleEditor
        type={"interactive"}
        pathPrefix={`['interactive-filters'][${selectedInteractiveFilterIndex}]`}
      />
    </>
  );
};


export {InteractiveFilterControl}