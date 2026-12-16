// The static_app pattern's route: the site's Layout around one sandboxed frame (AppView.jsx).
//
// The route loads one row: the app's manifest (`dms-app.json`, a `{instance}|file` row). The app's other
// files are never loaded here; the content origin serves them to the frame (dms-server src/app_content).
import React from 'react'
import { ThemeContext, getPatternTheme } from '../../ui/useTheme'
import { initializePatternFormat } from '../../dms-manager/_utils'
import { getInstance } from '../../utils/type-utils'
import UI from '../../ui'
import fileFormat from './static_app.format'
import { MANIFEST_PATH, whereDataEquals } from './appFiles'
import { StaticAppContext } from './context'
import AppView from './AppView'

const manifestOnly = { options: whereDataEquals('path', MANIFEST_PATH) }

const staticAppConfig = ({ app, type, siteType, baseUrl, pattern, authPermissions, API_HOST, themes = {}, ssrCollect }) => {
  // `<instance>|file`, with the record format bound beside it in registerFormats (`<instance>|record`)
  const format = initializePatternFormat(fileFormat, app, getInstance(type) || type)
  const theme = getPatternTheme(themes, pattern, ssrCollect)
  const context = { API_HOST: API_HOST || '' }

  return {
    siteType,
    format,
    baseUrl: baseUrl === '/' ? '' : baseUrl,
    API_HOST,
    children: [
      {
        action: 'list',
        path: '/*',
        authPermissions,
        filter: manifestOnly,
        type: function StaticAppShell({ children }) {
          return (
            <ThemeContext.Provider value={{ theme, UI }}>
              <StaticAppContext.Provider value={context}>
                <UI.Layout navItems={[]}>{children}</UI.Layout>
              </StaticAppContext.Provider>
            </ThemeContext.Provider>
          )
        },
        children: [
          { action: 'list', path: '', filter: manifestOnly, type: AppView },
        ],
      },
    ],
  }
}

export default [staticAppConfig]
