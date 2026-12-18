
import { useContext, useMemo, useEffect } from "react";
import {SymbologyContext} from '../../../'
import { MapEditorContext } from "../../../../context"
import { get, set } from 'lodash-es'
import {AddColumnSelectControl} from '../Controls'
import { SourceAttributes, ViewAttributes, getAttributes } from "../../../../attributes"
import { ThemeContext } from "~/dms/packages/dms/src"
import { v1 } from "uuid";
import { viewGroupControlTheme } from "./ViewGroupControl.theme";
const getDiffColumns = (baseArray, subArray) => {
  return baseArray.filter(baseItem => !subArray.includes(baseItem))
}
const ViewGroupControl = ({path, datapath, params={}}) => {
  const { state, setState } = useContext(SymbologyContext);
  const { useFalcor, pgEnv } = useContext(MapEditorContext);
  const { falcor, falcorCache } = useFalcor();
  const { UI, theme } = useContext(ThemeContext) || {};
  const { DndList } = UI;
  const t = { ...viewGroupControlTheme, ...(theme?.mapeditor?.viewGroupControl || {}) };
  const pathBase = params?.version === "interactive"
    ? `symbology.layers[${state.symbology.activeLayer}]${params.pathPrefix}`
    : `symbology.layers[${state.symbology.activeLayer}]`;

  const { layerType, viewId, sourceId, viewGroupName, viewGroup, initialViewId, viewGroupId } = useMemo(() => ({
    layerType: get(state,`${pathBase}['layer-type']`),
    viewId: get(state,`symbology.layers[${state.symbology.activeLayer}].view_id`),
    sourceId: get(state,`symbology.layers[${state.symbology.activeLayer}].source_id`),
    viewGroup: get(state,`${pathBase}['filter-source-views']`, []),
    viewGroupName: get(state,`${pathBase}['view-group-name']`, ''),
    initialViewId: get(state,`${pathBase}['initial-view-id']`, ''),
    filterGroupLegendColumn: get(state, `${pathBase}['filter-group-legend-column']`),
    viewGroupId:get(state,`${pathBase}['view-group-id']`),
  }),[state])

  if (layerType === "interactive") {
    layerPath = `['interactive-filters'][${selectedInteractiveFilterIndex}]`;
  }

  useEffect(() => {
    if(!initialViewId){
      setState(draft => {
        set(draft,`${pathBase}['initial-view-id']`, viewId);
      })
    }
  }, [])

  //----------------------------------
  // -- get selected source views
  // ---------------------------------
  useEffect(() => {
    async function fetchData() {
      //console.time("fetch data");
      const lengthPath = ["uda", pgEnv, "sources", "byId", sourceId, "views", "length"];
      const resp = await falcor.get(lengthPath);
      return await falcor.get([
        "uda", pgEnv, "sources", "byId", sourceId, "views", "byIndex",
        { from: 0, to: get(resp.json, lengthPath, 0) - 1 },
        Object.values(ViewAttributes)
      ]);
    }
    if(sourceId) {
      fetchData();
    }
  }, [sourceId, falcor, pgEnv]);

  const views = useMemo(() => {
    return Object.values(get(falcorCache, ["uda", pgEnv, "sources", "byId", sourceId, "views", "byIndex"], {}))
      .map(v => getAttributes(get(falcorCache, v.value, {})));
  }, [falcorCache, sourceId, pgEnv]);

  const viewIds = views.map(v => v.view_id);
  const availableViewIds = getDiffColumns(viewIds, viewGroup);
  const availableViews = views.filter(v => availableViewIds.includes(v.view_id));
  const selectedViews = views.filter(v => viewGroup.includes(v.view_id));

  return (
    <div className={t.root}>
      <div className={t.nameRow}>
        <span className={t.nameLabel}>Name</span>
        <input
          type="text"
          className={t.nameInput}
          value={viewGroupName}
          onChange={(e) => {
            setState(draft => {
              set(draft, `${pathBase}['view-group-name']`, e.target.value)
            })
          }}
        />
      </div>
      <div className={t.addViewWrapper}>
        <AddColumnSelectControl
          label={"Add Data View"}
          setState={(newViewId) => {
            setState((draft) => {
              set(
                draft,
                `${pathBase}.${path}`,
                [...viewGroup, parseInt(newViewId)]
              );
            });
          }}
          availableColumnNames = { 
            availableViews.map(v => {
              return { value: v.view_id, label: v.version ?? v.view_id };
            }) 
          }
        />
      </div>
      <ExistingColumnList
        setViewGroupId={
          (viewId) => {
            setState(draft => {
              set(draft, `${pathBase}['view-group-id']`, viewId)
            })
          }
        }
        viewGroupId={viewGroupId}
        selectedViews={selectedViews.map(v => ({...v, display_name: v.version ?? v.view_id}))}
        reorderAttrs={(start, end) => {
          const sections = [...viewGroup];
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
        removeAttr={(viewId) => {
          //console.log('column_name', viewId, selectedColumns.filter((colObj) => colObj.column_name !== viewId))
          setState((draft) => {
            set(
              draft,
              `${pathBase}.${path}`,
              viewGroup.filter((colObj) => colObj !== viewId)
            );
          })
        }}
      />
    </div>

  )
}

export const ExistingColumnList = ({selectedViews, reorderAttrs, removeAttr, viewGroupId, setViewGroupId}) => {
  const { UI, theme } = useContext(ThemeContext) || {};
  const { DndList, Button, Icon } = UI;
  const t = { ...viewGroupControlTheme, ...(theme?.mapeditor?.viewGroupControl || {}) };
  return (
    <div className={t.viewList}>
    <DndList
      onDrop={reorderAttrs}
    >
      {selectedViews?.map((selectedView, i) => {
        return (
          <div
            key={i}
            className={t.viewRow}
          >
            <span className={t.dragHandle} title="Drag to reorder">
              <Icon icon="GripVertical" className={t.dragHandleIcon}/>
            </span>
            <Button
              activeStyle={viewGroupId === selectedView.view_id ? 'iconInlineOn' : 'iconInline'}
              title="Make this the default view"
              onClick={() => {
                setViewGroupId(selectedView.view_id)
              }}
            >
              <Icon
                icon="Star"
                className={viewGroupId === selectedView.view_id ? t.starIconActive : t.starIcon}
              />
            </Button>
            <div 
            className={t.viewNameCell}
            >
              <div
                
                className={t.viewName}

              >
              {selectedView.display_name}
              </div>
              
            </div>
            {viewGroupId === selectedView.view_id && <span className={t.defaultMarker}>default</span>}
            <Button
              activeStyle="iconInlineDanger"
              title="Remove this view"
              onClick={() => {
                removeAttr(selectedView.view_id)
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


export { ViewGroupControl }
