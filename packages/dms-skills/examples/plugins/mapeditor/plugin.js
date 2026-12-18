// The mapeditor plugin: the map editor pattern (symbologies) and the page pattern's Map section. Compiled into the app and on for every tenant by default
// (src/dms/planning/tasks/current/dms-plugin-system.md, P1: "the contract, still built in"). Registered through the
// plugin host by src/plugins/index.js; the definition itself is unchanged (./index.js).
import definition from './index'

export default {
  name: 'mapeditor',
  version: '1.0.0',
  api: '^1.0',
  activation: 'default-on',
  register(host) {
    host.registerPatternTypes({ mapeditor: definition })
  },
}
