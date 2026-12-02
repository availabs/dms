// Loading plugins on the islands path, once each: the plugin that registered the chrome's theme (the server
// names it as `island.themePlugin`; ./entry.browser.jsx loads it before the first render, or the chrome would
// hydrate with an empty theme) and the plugins the live sections need (`islands.plugins`, ./IslandHost.jsx).
// One loader for both, because registering a plugin a second time throws.
//
// A plugin compiled into the app is loaded by its loader (clientConfig `pluginLoaders`); any other is one
// installed at run time, loaded from the API host. A plugin that fails to load is logged: a section it owns
// keeps its server HTML (SectionIslands does not mount a type nothing registered), and a theme it owns falls
// back to the default theme.
import { getIslandsClientConfig } from './clientConfig.js'

const pluginLoads = new Map()   // plugin name -> promise

/** Loads and registers `list` ([{ name, version }]); resolves when each has loaded or failed. */
export function loadIslandPlugins(list = []) {
  const { pluginLoaders, API_HOST } = getIslandsClientConfig()
  return Promise.all(list.map(({ name, version }) => {
    if (!pluginLoads.has(name)) {
      const compiledIn = pluginLoaders?.[name]
      // the plugin host comes with the island code (./islandCode.js re-exports it). Not `import('../../plugins/index.js')`:
      // the build then puts that module's namespace in the shared chunk, where it reads `clientPluginUrl` before
      // plugins/load.js (which imports index.js back) has defined it, and the page dies at load (opdgig, 2026-12-02)
      pluginLoads.set(name, Promise.all([import('./islandCode.js'), compiledIn?.()]).then(([host, entry]) =>
        (entry ? host.registerPlugin(entry.default) : host.loadPlugins([{ name, version, url: host.clientPluginUrl(API_HOST, name, version) }])),
      ).catch((e) => console.error(`[islands] plugin ${name} did not load`, e)))
    }
    return pluginLoads.get(name)
  }))
}
