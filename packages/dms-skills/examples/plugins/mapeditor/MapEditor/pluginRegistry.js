// The map plugin registry — pluggable map/symbology tools activated on a
// MapEditor or on a page Map section. Kept in its own module (re-exported
// from ./index.jsx for existing importers) so callers that only REGISTER
// plugins — patterns/page/siteConfig.jsx, plugins/mapeditor/siteConfig.jsx —
// don't statically pull the whole map editor into the eager bundle. See
// planning/tasks/completed/bundle-split-initial-graph.md.

export const PLUGIN_TYPE = 'plugin'

export const PluginLibrary = {};

export const RegisterPlugin = (name, plugin) => {
  PluginLibrary[name] = plugin
}

// The map editor pattern's plugin-registration API — plugins are to this
// pattern what section components are to the page pattern. A host app
// registers its plugins (name → plugin, matching each plugin's own `id`) at
// module scope; a site theme can also ship them under `mapeditor.mapPlugins`,
// which the Map section and the editor register from the theme they render with.
export const registerMapPlugins = (plugins = {}) => {
  Object.entries(plugins || {}).forEach(([name, plugin]) => RegisterPlugin(name, plugin))
}
