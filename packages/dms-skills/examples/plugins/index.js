// This app's plugins (dms-plugin-system.md): one folder each, with a plugin.js (`register(host)`) and a package.json
// whose `dms` key is the manifest. One repo holds many plugins (owner, 2026-11-23); this folder is that repo's
// first home. They are compiled in and on by default; the plugin host registers what each contributes (pattern
// types, data-type pages) and records it, so activation can be checked per tenant.
//
// Imported for its side effect by BOTH entries — App.jsx (client) and entry-ssr.jsx (SSR) — ahead of DmsSite /
// createSSRHandler, so both builds route the same pattern types. The islands browser entry loads single plugins as a
// page needs them (./loaders.js). Theme plugins register separately (./themes.js, imported by src/themes/index.js), so everything that
// loads themes has them without pulling in the pattern plugins.
//
// Map plugins a project wants on every site register with the map editor's registerMapPlugins({ name: plugin });
// plugins a site theme ships go under that theme's `mapeditor.mapPlugins` instead (e.g. src/themes/transportny/theme.js).
import { registerPlugins } from '~/dms/packages/dms/src'
import mapeditor from './mapeditor/plugin'
import qa from './qa/plugin'
import chat from './chat/plugin'
import deploys from './deploys/plugin'

registerPlugins([mapeditor, qa, chat, deploys])
// The wcdb plugin (./wcdb: its theme and the now_playing data type) is not compiled in: it is installed at run
// time, or registered from source by ./dev.js under `npm run dev` with VITE_DMS_DEV_PLUGINS=wcdb.
