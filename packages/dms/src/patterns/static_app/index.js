// The `static_app` pattern type: a folder of plain HTML, JS and CSS, stored as rows and served from another
// origin into a sandboxed frame, that reads and writes DMS rows as the signed-in user through a bridge,
// without ever holding the user's token. Task: planning/tasks/current/static-app-pattern.md.
//
//   static_app.format.js   the row kinds (`file`, `record`, `blob`, `release`), the pattern row's
//                          `live_release` (appInstance.format.js), and their rules
//   appFiles.js            the row contract, the manifest, file paths and types (shared with the CLI)
//   AppView.jsx            the frame and the host side of the bridge (bridgeHost.js)
//   bridge/dms-bridge.js   the script an app loads (served by dms-server at /_app/_dms/bridge.js)
import siteConfig from './siteConfig'
import defaultTheme from './defaultTheme'
import fileFormat from './static_app.format'
import appInstanceFormat from './appInstance.format'

export default {
  siteConfig,
  label: 'Static app',
  description: 'An app made of HTML, JavaScript and CSS files, shown in a sandbox',
  admin: { addable: true, order: 50, defaultName: 'App' },
  defaultTheme,
  formats: [fileFormat],
  // the pattern row's own field: `live_release`, claimed for edit-app (releases, publish-to-the-hub.md D4)
  instanceFormat: appInstanceFormat,
  // everyone may open a new app; anyone signed in may use it. The site's admins hold edit-app and
  // manage-records through the site `*` escape and the `<app> Admin` group.
  defaultGrants: { public: ['view-app'], authenticated: ['use-app'] },
}
