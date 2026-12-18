import React, { useContext, useMemo, useState } from "react";
import { ThemeContext } from "~/dms/packages/dms/src";
import { SymbologyContext } from "../../../";
import { ExistingFilterList, FilterBuilder } from "./FilterControls";
import { DynamicFilterBuilder } from "./DynamicFilterBuilder"
import { InteractiveFilterControl } from "../InteractiveFilterControl";
import ClickFilterControl from "../ClickFilterControl";
import { get, set } from "lodash-es"
import { filterEditorTheme } from "./FilterEditor.theme"

function FilterEditor(props) {
  const { state, setState } = useContext(SymbologyContext);
  const { UI, theme } = useContext(ThemeContext) || {};
  const t = { ...filterEditorTheme, ...(theme?.mapeditor?.filterEditor || {}) };
  const { Button, Icon } = UI;
  const [displayFilterBuilder, setDisplayFilterBuilder] = useState(false);
  const [displayDynamicBuilder, setDisplayDynamicBuilder] = useState(false);
  const [activeFilterColumn, setActiveFilterColumn] = useState();

  const { existingFilter, existingDynamicFilter, layerType, pathBase, filterMode } = useMemo(() => {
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
      pathBase,
      layerType,
      existingFilter: get(
        state,
        `symbology.layers[${state.symbology.activeLayer}]${pathBase}['filter']`,
        {}
      ),
      existingDynamicFilter: get(
        state,
        `symbology.layers[${state.symbology.activeLayer}]${pathBase}['dynamic-filters']`,
        []
      ),
      sourceId: get(
        state,
        `symbology.layers[${state.symbology.activeLayer}].source_id`
      ),
      filterMode: get(
        state,
        `symbology.layers[${state.symbology.activeLayer}]${pathBase}.filterMode`,
        'all'
      )
    }
  }, [state, props])

  const filterModePath = `symbology.layers[${state.symbology.activeLayer}]${pathBase}.filterMode`;

  return (
    <div className={t.outer}>
      {
        layerType === "interactive" && <div className={t.interactiveWrap}>
          <InteractiveFilterControl path={"['interactive-filters']"} params={{enableBuilder: false}}/>
        </div>
      }
      <section className={t.section}>
        <div className={t.sectionHead}><p className={t.eyebrow}>filters</p></div>
        <div className={t.row}>
          <span className={t.rowLabel}>Match</span>
          <div className={t.rowControl}>
            <span className={t.segWrap}>
              {[{ value: 'all', name: 'All' }, { value: 'any', name: 'Any' }].map((opt) => (
                <Button
                  key={opt.value}
                  activeStyle={filterMode === opt.value ? 'segmentOn' : 'segment'}
                  onClick={() => {
                    setState(draft => {
                      set(draft, filterModePath, opt.value);
                    })
                  }}
                >
                  {opt.name}
                </Button>
              ))}
            </span>
          </div>
        </div>
        <div className={t.sectionBody}>
          <div className={t.existingListWrap}>
            <ExistingFilterList
              removeFilter={(columnName) => {
                setActiveFilterColumn(null);
                setDisplayFilterBuilder(false);
                setState((draft) => {
                  if(existingFilter) {
                    const newFilter = Object.keys(existingFilter).reduce((a, c) => {
                      if (c !== columnName) {
                        a[c] = existingFilter[c];
                      }
                      return a;
                    }, {});
                    set(
                      draft,
                      `symbology.layers[${state.symbology.activeLayer}]${pathBase}.filter`,
                      newFilter
                    );
                  }
                  else {
                    set(
                      draft,
                      `symbology.layers[${state.symbology.activeLayer}]${pathBase}.filter`,
                      {}
                    );
                  }

                });
              }}
              activeColumn={activeFilterColumn}
              setActiveColumn={setActiveFilterColumn}
            />
          </div>
          <div className={t.addFilterWrap}>
            <Button
              activeStyle='linkProse'
              onClick={() => {
                setDisplayFilterBuilder(true);
                setDisplayDynamicBuilder(false);
                setActiveFilterColumn(null);
              }}
            >
              <Icon icon="Plus" className={t.icon} />add a filter
            </Button>
          </div>
        </div>
        {(activeFilterColumn || displayFilterBuilder) && (
          <FilterBuilder
            path={`${pathBase}['filter']`}
            params={{ activeColumn: activeFilterColumn, setActiveColumn: setActiveFilterColumn }}
          />
        )}
      </section>
      <div className={t.clickFilterWrap}>
        <ClickFilterControl />
      </div>
      <section className={t.section}>
        <div className={t.sectionHead}><p className={t.eyebrow}>dynamic filters</p></div>
        <DynamicFilterBuilder
          path={`${pathBase}['dynamic-filters']`}
        />
      </section>
    </div>
  );
}

export default FilterEditor;
