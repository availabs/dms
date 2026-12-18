import React, { useMemo, useEffect }from 'react'
import { SymbologyContext } from '../../../'
import { MapEditorContext } from "../../../../context"
import { ThemeContext } from "~/dms/packages/dms/src"
import { rgb2hex, toHex, categoricalColors } from '../../LayerManager/utils'
import { StyledControl } from '../ControlWrappers'
import { get, set } from 'lodash-es'
import { categoryControlTheme } from './CategoryControl.theme'

const getDiffColumns = (baseArray, subArray) => {
  return baseArray.filter(baseItem => !subArray.includes(baseItem))
}
function CategoryControl({path, params={}}) {
  const { state, setState } = React.useContext(SymbologyContext);
  const { useFalcor, pgEnv } = React.useContext(MapEditorContext);
  const { falcor, falcorCache } = useFalcor();
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { DndList, Switch, Button, Icon } = UI;
  const t = { ...categoryControlTheme, ...(theme?.mapeditor?.categoryControl || {}) };

  const pathBase =
    params?.version === "interactive"
      ? `symbology.layers[${state.symbology.activeLayer}]${params.pathPrefix}`
      : `symbology.layers[${state.symbology.activeLayer}]`;

  let { value: mapPaint, column, categorydata, colors, sourceId, categories, showOther, legenddata } = useMemo(() => {
    return {
      sourceId: get(state,`symbology.layers[${state.symbology.activeLayer}].source_id`),
      value: get(state, `${pathBase}.${path}`, {}),
      column: get(state, `${pathBase}['data-column']`, ''),
      categorydata: get(state, `${pathBase}['category-data']`, {}),
      colors: get(state, `${pathBase}['color-set']`, categoricalColors['cat1']),
      categories: get(state, `${pathBase}['categories']`, {}),
      showOther: get(state, `${pathBase}['category-show-other']`, '#ccc'),
      legenddata : get(state, `${pathBase}['legend-data']`, []),
    }
  },[state])

  const [activeCatIndex, setActiveCatIndex] = React.useState();
  useEffect(() => {
    if(sourceId) {
      falcor.get([
          "uda", pgEnv, "sources", "byId", sourceId, "metadata"
      ])
    }
  },[sourceId])

  const metadataLookup = useMemo(() => {
      let out = get(falcorCache, [
          "uda", pgEnv, "sources", "byId", sourceId, "metadata", "value", "columns"
      ], [])
      if(out.length === 0) {
        out = get(falcorCache, [
          "uda", pgEnv, "sources", "byId", sourceId, "metadata", "value"
        ], [])
      }
      return JSON.parse((out.filter(d => d.name === column)?.[0] || {})?.meta_lookup || "{}")
  }, [sourceId,falcorCache])

  //Number of total distinct values, not counting `null`
  const numCategories = useMemo(() => {
      return Object.values(categorydata)
        .reduce((out,cat) => {
          if(typeof cat[column] !== 'object') {
            out++
          }
          return out
        },0)
   }, [categorydata])

  const currentCategories = categories?.legend?.filter(row => row.label !== "Other") ?? [];
  const availableCategories = getDiffColumns(
    Object.values(categorydata)
      .filter((cat) => typeof cat[column] !== "object")
      .map((catData) => catData[column]),
    currentCategories.map((cat) => cat.label)
  ).map((cat) => ({ label: cat, value: cat }));

  const isShowOtherEnabled = showOther === '#ccc'
  const numCatOptions = [10,20,30,50,100];
  return (
   
      <div className={t.root}>
        {
          activeCatIndex !== undefined  && 
          <>
            <label className={t.customColorLabel}>
              <div className={t.customColorInputWrapper}>
                <input
                  className={t.customColorInput}
                  type='color'
                  value={toHex(get(state, `${pathBase}['categories'].legend[${activeCatIndex}].color`, colors[(activeCatIndex % colors.length)]))}
                  onChange={(e) => {
                    const updatedCategoryPaint = [...mapPaint];
                    const indexOfLabel = updatedCategoryPaint.indexOf(currentCategories[activeCatIndex].label);
                    updatedCategoryPaint.splice(indexOfLabel+1, 1, e.target.value);

                    setState(draft => {
                      const newLegend = currentCategories.map((d, i) => {
                        if (i === activeCatIndex) {
                          return { color: e.target.value, label: get(metadataLookup, d.label, d.label) }
                        }
                        else {
                          return { color: d.color, label: get(metadataLookup, d.label, d.label) }
                        }
                      })

                      set(draft, `${pathBase}['legend-data']`, newLegend)
                      set(draft, `${pathBase}['categories']`,{
                        paint: updatedCategoryPaint, legend: newLegend
                      });
                    })
                  }}
                />
              </div>
              <div className={t.customColorText}>Custom color for {currentCategories[activeCatIndex]?.label} </div>
            </label>
          </>
        }
        <div className={t.optionRow}>
          <div className={t.optionLabel}>Showing</div>
          <div className={t.numCategoriesSelectWrapper}>
            <select
              className={t.numCategoriesSelect}
              value={currentCategories.length}
              onChange={(e) => {
                if(e.target.value <= activeCatIndex){
                  setActiveCatIndex(undefined);
                }
                setState(draft => {
                  set(draft, `${pathBase}['categories']`,{});
                  set(draft, `${pathBase}.['num-categories']`, e.target.value);
                })
              }}
            >
              <option key={'def'} value={currentCategories.length}>{currentCategories.length} Categories</option>
              {numCatOptions
                .filter((d, i) => {
                  return d !== currentCategories.length && 
                    (d < numCategories || 
                      (numCatOptions[i-1] < numCategories)
                    )  
                })
                .map((val,i) => (
                  <option key={i} value={val}>{val} Categories</option>
                ))}
            </select>
            <Icon icon="ChevronDown" className={t.selectCaretIcon}/>
          </div>
        </div>
        <div className={t.optionRow}>
          <div className={t.optionLabel}>Show Other</div>
          <div className={t.showOtherSwitchWrapper}>
            <Switch
              enabled={!!isShowOtherEnabled}
              setEnabled={() => {
                setState(draft => {
                  const update = isShowOtherEnabled ? 'rgba(0,0,0,0)' : '#ccc';
                  set(draft, `${pathBase}['category-show-other']`, update);
                });
              }}
              size={'small'}
            />
          </div>
        </div>
        <div className={t.categoryList}>
          <DndList
            onDrop={(start, end) => {
              setState((draft) => {
                const newCategoryLegend = [...currentCategories];
                const [catItem] = newCategoryLegend.splice(start, 1);
                newCategoryLegend.splice(end, 0, catItem);
                set(
                  draft,
                  `${pathBase}['categories']['legend']`,
                  newCategoryLegend
                );

                const newLegendData = [...legenddata];
                const [legendItem] = newLegendData.splice(start, 1);
                newLegendData.splice(end, 0, legendItem);
                set(
                  draft,
                  `${pathBase}['legend-data']`,
                  newLegendData
                );                
              });
            }}
          >
            {currentCategories.map((d,i) => (
              <div key={i} className={t.categoryRow}>
                <span className={t.dragHandle} title="Drag to reorder">
                  <Icon icon="GripVertical" className={t.dragHandleIcon}/>
                </span>
                <button
                  type="button"
                  title="Pick a colour"
                  className={activeCatIndex === i ? t.swatchCellOn : t.swatchCell}
                  onClick={() => {
                    if (activeCatIndex !== i) {
                      setActiveCatIndex(i);
                    } else {
                      setActiveCatIndex(undefined);
                    }
                  }}
                >
                  <span className={t.swatch} style={{backgroundColor:d.color}}/>
                </button>
                <div className={t.categoryLabel}>{d.label}</div>
                <Button
                  activeStyle="iconInlineDanger"
                  title="Remove this category"
                  onClick={() => {
                    const updatedCategoryPaint = [...mapPaint];
                    const updatedCategoryLegend = currentCategories.filter(cat => cat.label !== d.label);
                    const indexOfLabel = updatedCategoryPaint.indexOf(d.label);

                    //In filter array, the `label` preceeds its paint `value`
                    updatedCategoryPaint.splice(indexOfLabel, 2);
                    setState(draft=> {
                      set(draft, `${pathBase}['legend-data']`, updatedCategoryLegend)
                      set(draft, `${pathBase}.['num-categories']`, updatedCategoryLegend.length);
                      set(draft, `${pathBase}['categories']`,{
                        paint: updatedCategoryPaint, legend: updatedCategoryLegend.map(d => {
                          return {color: d.color, label: get(metadataLookup, d.label, d.label )}
                        })
                      });
                    });
                  }}
                >
                  <Icon icon="XMark" className={t.removeIcon}/>
                </Button>
              </div> 
            ))}
          </DndList>
          {isShowOtherEnabled && <div className={t.otherRow}>
              <span className={t.dragHandleSpacer}/>
              <div className={t.otherSwatchCell}>
                <span className={t.swatch} style={{backgroundColor: showOther }}/>
              </div>
              <div className={t.otherLabel}>Other</div>
            </div>
          }
        </div>
          <div className={t.addColumnRow}>
            <div className={t.addColumnTitle}>
                Add Column
            </div>
            <div className={t.addColumnControlWrapper}>
              <StyledControl>
                <label className={t.addColumnLabel}>
                  <div className={t.addColumnSelectWrapper}>
                    <select
                      className={t.addColumnSelect}
                      value={''}
                      onChange={(e) =>
                        {
                          const updatedCategoryPaint = [...mapPaint];
                          const updatedCategoryLegend = [...currentCategories];

                          const lastColorUsed = updatedCategoryPaint[updatedCategoryPaint.length-2];
                          const lastColorIndex = colors.map(color => rgb2hex(color)).indexOf(lastColorUsed);
                          const nextColor = lastColorIndex < colors.length-1 ? colors[lastColorIndex+1] : colors[0];

                          updatedCategoryLegend.push({ color: nextColor, label: e.target.value })
                          updatedCategoryPaint.splice(mapPaint.length-1, 0, e.target.value, rgb2hex(nextColor));
                          
                          setState(draft=> {
                            set(draft, `${pathBase}['categories']`,{
                              paint: updatedCategoryPaint, legend: updatedCategoryLegend.map(d => {
                                return {color: d.color, label: get(metadataLookup, d.label, d.label )}
                              })
                            });
                            set(draft, `${pathBase}.['num-categories']`, updatedCategoryLegend.length);
                            set(draft, `${pathBase}['legend-data']`, updatedCategoryLegend) 
                          });
                        }
                      }
                    >
                      <option key={-1} value={""}></option>
                      {(availableCategories || []).sort((a,b) => a.label - b.label).map((opt, i) => (
                        <option key={i} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <Icon icon="ChevronDown" className={t.selectCaretIcon}/>
                  </div>
                </label>
              </StyledControl>
            </div>
          </div>
      </div>
    )
}

export {CategoryControl}