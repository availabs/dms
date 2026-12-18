// The map editor pattern's default theme — every theme object the pattern's own
// components use. Its registration (patterns/index.js) mounts it at
// `theme.mapeditor`; a site theme styles the pattern under that same key (e.g.
// `mapeditor.damaMap.container`, `mapeditor.layerManager.layerRow`).
//
// The editor (route edit/:id) takes every class from here: its components carry no
// Tailwind of their own (guarded by themeable.test.js). Each component merges its
// default with the site's override inline:
//   const t = { ...xTheme, ...(theme?.mapeditor?.x || {}) }
// Task: planning/shared/tasks/current/mapeditor-editor-themeable-and-v6-default-theme.md
import { damaMapTheme } from './section/map.theme'

// the editor shell, the view route's shell and the map hover card
import { editorTheme } from './MapEditor/Editor.theme'
// LayerManager (left column) and its pickers
import { layerManagerTheme } from './MapEditor/components/LayerManager/LayerManager.theme'
import { legendPanelTheme } from './MapEditor/components/LayerManager/LegendPanel.theme'
import { sourceSelectorTheme } from './MapEditor/components/LayerManager/SourceSelector/SourceSelector.theme'
import { symbologyControlTheme } from './MapEditor/components/LayerManager/SymbologyControl/SymbologyControl.theme'
import { symbologySelectorTheme } from './MapEditor/components/LayerManager/SymbologySelector/SymbologySelector.theme'
import { sourceCategoriesTheme } from './SourceCategories.theme'
import { sourceLayoutTheme } from './SourceLayout.theme'
// LayerEditor (right column) and its controls
import { layerEditorTheme } from './MapEditor/components/LayerEditor/LayerEditor.theme'
import { controlsTheme } from './MapEditor/components/LayerEditor/Controls.theme'
import { categoryControlTheme } from './MapEditor/components/LayerEditor/CategoryControl/CategoryControl.theme'
import { clickFilterControlTheme } from './MapEditor/components/LayerEditor/ClickFilterControl/ClickFilterControl.theme'
import { filterGroupControlTheme } from './MapEditor/components/LayerEditor/FilterGroupControl/FilterGroupControl.theme'
import { viewGroupControlTheme } from './MapEditor/components/LayerEditor/ViewGroupControl/ViewGroupControl.theme'
import { interactiveFilterControlTheme } from './MapEditor/components/LayerEditor/InteractiveFilterControl/InteractiveFilterControl.theme'
import { legendEditorTheme } from './MapEditor/components/LayerEditor/LegendEditor.theme'
import { popoverEditorTheme } from './MapEditor/components/LayerEditor/PopoverEditor/PopoverEditor.theme'
import { filterEditorTheme } from './MapEditor/components/LayerEditor/FilterEditor/FilterEditor.theme'
import { joinEditorTheme } from './MapEditor/components/LayerEditor/LinkedDataControl/JoinEditor.theme'
// plugins
import { pluginPanelsTheme } from './MapEditor/components/PluginPanels.theme'
import { pluginControlsTheme } from './MapEditor/components/PluginControls/PluginControls.theme'
// the Map View page (view/:id) and the Maps List page ("")
import { mapViewTheme } from './MapEditor/components/MapView/MapView.theme'
import { mapsListTheme } from './MapEditor/MapsList/MapsList.theme'

export default {
    // the Map section (map/index.jsx, LayerLibraryPanel)
    damaMap: damaMapTheme,

    editor: editorTheme,
    layerManager: layerManagerTheme,
    legendPanel: legendPanelTheme,
    sourceSelector: sourceSelectorTheme,
    symbologyControl: symbologyControlTheme,
    symbologySelector: symbologySelectorTheme,
    sourceCategories: sourceCategoriesTheme,
    sourceLayout: sourceLayoutTheme,
    layerEditor: layerEditorTheme,
    controls: controlsTheme,
    categoryControl: categoryControlTheme,
    clickFilterControl: clickFilterControlTheme,
    filterGroupControl: filterGroupControlTheme,
    viewGroupControl: viewGroupControlTheme,
    interactiveFilterControl: interactiveFilterControlTheme,
    legendEditor: legendEditorTheme,
    popoverEditor: popoverEditorTheme,
    filterEditor: filterEditorTheme,
    joinEditor: joinEditorTheme,
    pluginPanels: pluginPanelsTheme,
    pluginControls: pluginControlsTheme,
    mapView: mapViewTheme,
    mapsList: mapsListTheme,
}
