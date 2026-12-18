// What the app registers (src/plugins/index.js). `register` runs once, in the browser and on the server.
import definition from './index'

export default {
  name: 'notes',
  version: '1.0.0',
  api: '^1.0',
  activation: 'default-on',
  register(host) {
    host.registerPatternTypes({ notes: definition })
  },
}
