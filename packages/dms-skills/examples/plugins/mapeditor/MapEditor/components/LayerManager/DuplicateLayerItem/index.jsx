import { useContext } from 'react'
import { SymbologyContext } from '../../../'
import { set } from 'lodash-es'
import { ThemeContext } from "~/dms/packages/dms/src"
import { generateDefaultName } from '../SymbologyControl/useSymbologySave'
import { layerManagerTheme } from '../LayerManager.theme'
export const DuplicateLayerItem = ({ layer }) => {
  const { state, setState  } = useContext(SymbologyContext);
  const { UI, theme } = useContext(ThemeContext) || {};
  const t = { ...layerManagerTheme, ...(theme?.mapeditor?.layerManager || {}) };
  const { Icon } = UI || {};

  const duplicateLayer = () => { 
    let newLayer = JSON.stringify({
      ...layer,
      name: generateDefaultName(layer.name),
      order: Object.values(state.symbology.layers).length
    });

    const newLayerId = Math.random().toString(36).replace(/[^a-z]+/g, '');
    newLayer = newLayer.replaceAll(layer.id, newLayerId)

    setState(draft => {
      set(draft, `symbology.layers[${newLayerId}]`,JSON.parse(newLayer))
    })
  }

  return (
  <div 
    onClick={duplicateLayer}
    className={t.duplicateItem}
  >
    <Icon icon='Copy' className={t.menuItemIcon} />Duplicate layer
  </div>
)}