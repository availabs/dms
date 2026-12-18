// The map editor pattern — an app pattern type registered with the DMS library
// through registerPatternTypes (src/plugins/index.js). It ships:
//   - the editor routes (siteConfig) for authoring map symbologies
//     (`{instance}|symbology` rows);
//   - the page pattern's Map section type, which renders those symbologies on
//     report pages (section/);
//   - its default theme (`theme.mapeditor`: damaMap, …) and map plugins, which a
//     host app registers with registerMapPlugins and a site theme can ship under
//     `mapeditor.mapPlugins`.
// See src/dms/planning/tasks/current/pluggable-patterns-mapeditor-extraction.md.
import mapeditorConfig from './siteConfig'
import MapSection from './section/config'
import mapeditorTheme from './defaultTheme'
import { registerMapPlugins } from './MapEditor/pluginRegistry'
import mapeditorFormat from './mapeditor.format'

export { registerMapPlugins }

export default {
  siteConfig: mapeditorConfig,
  label: 'Map Editor',
  description: 'Build map symbologies for page Map sections',
  admin: { addable: true, order: 60, defaultName: 'Map Editor', usesDmsEnv: true },
  // the page pattern's Map section type ships with this pattern
  pageComponents: {
    Map: MapSection,
    // kept for sections saved under the legacy element-type, but hidden from
    // the "Type" picker so it doesn't show as a duplicate "Map" entry; those
    // sections upgrade at render time (section/Map.migrate.js)
    'Map: Dama Map': { ...MapSection, name: 'Map: Dama', hideInSelector: true },
  },
  defaultTheme: mapeditorTheme,
  formats: [mapeditorFormat],
  // map plugins a site theme ships for its Map sections and the editor
  registerFromTheme: theme => registerMapPlugins(theme?.mapeditor?.mapPlugins),
}
