// Your app's plugins: pattern types, page sections and themes that live in this app.
// Imported by both src/App.jsx (the browser) and src/entry-ssr.jsx (the server), which must register the same set.
import { registerPlugins } from '@availabs/dms'
import notes from './notes/plugin'

registerPlugins([notes])
