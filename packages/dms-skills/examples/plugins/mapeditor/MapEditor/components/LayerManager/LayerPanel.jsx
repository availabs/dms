import React, { useContext , useMemo, useCallback, useRef} from 'react'
import { SymbologyContext } from '../../'
import { ThemeContext } from "~/dms/packages/dms/src"
import { useMapTheme } from "~/dms/packages/dms/src/map"
import SourceSelector from './SourceSelector'
import { useParams, useNavigate, Link } from 'react-router'
import { get } from 'lodash-es'
import { ZoomToFit } from './ZoomToFit'
import { DuplicateLayerItem } from './DuplicateLayerItem'
import { layerManagerTheme } from './LayerManager.theme'

import {
  VisibilityButton,
  useHeatmapRadialGradient,
  GET_PAINT_VALUE
} from "./LegendPanel"

export function LayerMenu({layer, button}) {
  const { state, setState  } = React.useContext(SymbologyContext);
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const t = { ...layerManagerTheme, ...(theme?.mapeditor?.layerManager || {}) };
  const { NavigableMenu, Button, Icon } = UI || {};

  return (
    <NavigableMenu
      showTitle={false}
      config={[
        { name: 'zoom-to-fit', type: () => <ZoomToFit layer={layer}/> },
        { name: 'duplicate', type: () => <DuplicateLayerItem layer={layer}/> },
        {
          name: <span className={t.layerMenuRemove}><Icon icon='Trash' className={t.layerMenuRemoveIcon} />Remove from map</span>,
          onClick: () => {
            setState(draft => {
              delete draft.symbology.layers[layer.id]
              Object.values(draft.symbology.layers)
                .sort((a, b) => a.order - b.order)
                .forEach((l, i) => l.order = i)
            })
          }
        }
      ]}
    >
      <Button activeStyle='iconRow' title='Layer menu'>{button}</Button>
    </NavigableMenu>
  )
}

export function LayerInfo({ layer, button, source, baseUrl }) {
  const { UI } = React.useContext(ThemeContext) || {};
  const { Popup, Button } = UI || {};
  const mapTheme = useMapTheme();
  return (
    <Popup button={<Button activeStyle='bareIcon'>{button}</Button>}>
      <div className={mapTheme.popup.infoPanel}>
        <div><b>Source Name:</b> {source?.name}</div>
        <div><b>Source Id:</b> {source?.source_id}</div>
      </div>
    </Popup>
  );
}

// The first colour in a paint value: a plain colour, or the first colour inside a match / step / interpolate
// expression (categorised and choropleth layers).
const firstColor = paint => {
  if (typeof paint === 'string') return paint;
  if (Array.isArray(paint)) {
    for (const p of paint) {
      const c = firstColor(p);
      if (c && /^(#|rgb|hsl)/.test(c)) return c;
    }
  }
  return null;
};

const HeatMapIcon = ({ layer }) => {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...layerManagerTheme, ...(theme?.mapeditor?.layerManager || {}) };
  const colors = React.useMemo(() => {
    return GET_PAINT_VALUE["heatmap"](layer);
  }, [layer]);

  const gradient = useHeatmapRadialGradient(colors);

  return (
    <div className={t.heatmapIcon}
      style={ {
        background: Array.isArray(colors) ? gradient : null,
        backgroundColor: Array.isArray(colors) ? null : colors
      } }/>
    )
}

// A layer's geometry drawn in its own paint (fill · line · circles · heat), as in the design's layer rows.
// Data-driven art, not a registry icon.
export const LayerSwatch = ({ layer }) => {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...layerManagerTheme, ...(theme?.mapeditor?.layerManager || {}) };
  if (layer?.type === 'heatmap') return <HeatMapIcon layer={layer} />;
  const color = firstColor(GET_PAINT_VALUE[layer?.type]?.(layer)) || 'currentColor';
  return (
    <svg viewBox='0 0 20 20' className={t.swatch} aria-hidden='true'>
      {layer?.type === 'line'
        ? <path d='M2 15 C 7 4, 12 16, 18 5' fill='none' stroke={color} strokeWidth='2.5' strokeLinecap='round' />
        : layer?.type === 'circle'
          ? <><circle cx='6' cy='13' r='3' fill={color} /><circle cx='13' cy='7' r='3' fill={color} /><circle cx='15' cy='15' r='2' fill={color} /></>
          : <rect x='3' y='3' width='14' height='14' rx='2' fill={color} fillOpacity='.7' stroke={color} />}
    </svg>
  );
};

function LayerRow ({index, layer, i}) {
  const { state, setState  } = React.useContext(SymbologyContext);
  const { activeLayer } = state.symbology;
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Icon } = UI || {};
  const t = { ...layerManagerTheme, ...(theme?.mapeditor?.layerManager || {}) };
  const toggleSymbology = () => {
    setState(draft => {
        draft.symbology.activeLayer = activeLayer === layer.id ? '' : layer.id
    })
  }
  const isActive = activeLayer == layer.id;
  const visible = layer.isVisible;
  const meta = [layer.type, layer['layer-type']].filter(Boolean).join(' · ');

  return (
    <div className={`${t.layerRow} ${isActive ? t.layerRowActive : t.layerRowInactive}`} onClick={toggleSymbology}>
      <span className={t.layerGrip} title='Drag to reorder'><Icon icon='GripVertical' className={t.layerGripIcon} /></span>
      <span className={visible === false ? t.layerSwatchHidden : ''}><LayerSwatch layer={layer} /></span>
      <span className={t.layerText}>
        <span className={`${t.layerName} ${isActive ? t.layerNameActive : ''} ${visible === false ? t.layerNameHidden : ''}`}>{layer.name}</span>
        {meta && <span className={t.layerMeta}>{meta}</span>}
      </span>
      <span onClick={e => e.stopPropagation()}>
        <VisibilityButton layer={ layer }/>
      </span>
      <span onClick={e => e.stopPropagation()}>
        <LayerMenu
          layer={layer}
          button={<Icon icon='Ellipsis' className={t.layerMenuIcon} />}
        />
      </span>
    </div>
  )
}

function LayerManager (props) {
  const { state, setState  } = React.useContext(SymbologyContext);
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { DndList, Icon } = UI;
  const t = { ...layerManagerTheme, ...(theme?.mapeditor?.layerManager || {}) };
  const layers = useMemo(() => state.symbology?.layers ||  {}, [state])
  //console.log('layers', layers)
  const droppedSection = React.useCallback((start, end) => {
    setState(draft => {
    const sections = Object.values(draft.symbology.layers)
        
    let listLen = Object.values(draft.symbology.layers).length - 1
    let orderStart =  listLen - start
    let orderEnd = listLen - end 

    const [item] = sections.splice(orderStart, 1);
    sections.splice(orderEnd, 0, item);

    sections.forEach((item, i) => {
        item.order = i
    })
    
    draft.symbology.layers = sections
        .reduce((out,sec) => {
          out[sec.id] = sec;
          return out 
        },{})
    })
  }, [])

  if (!Object.keys(layers).length) {
    return (
      <div className={t.layerListEmpty}>
        <Icon icon='Layers' className={t.layerListEmptyIcon} />
        <span className={t.layerListEmptyTitle}>This map has no layers yet</span>
        <span className={t.layerListEmptyText}>Add a dataset with + above. The first layer sets the starting view.</span>
      </div>
    )
  }

  return (
    <>
      <div className={t.layerList}>
        <DndList onDrop={droppedSection} offset={{x:16, y: 45}}>
        {Object.values(layers)
          .sort((a,b) => b.order - a.order)
          .map((layer,i) => <LayerRow key={layer.id} layer={layer} i={i} />)}
        </DndList>
      </div>
      <p className={t.layerListHint}>Top of the list draws on top. Drag to reorder.</p>
    </>
  )
}

export default LayerManager
