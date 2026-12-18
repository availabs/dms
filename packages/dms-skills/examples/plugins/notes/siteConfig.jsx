// The pattern's routes. Each config function gets the pattern row's settings and returns what the
// library needs to route it: the format (which rows to load) and the components that render them.
import React from 'react'
import { UI, ThemeContext, getPatternTheme, initializePatternFormat, getInstance } from '@availabs/dms'
import notesFormat from './notes.format'
import NotesList from './NotesList'

const notesConfig = ({ app, type, siteType, baseUrl, pattern, authPermissions, API_HOST, themes = {}, ssrCollect }) => {
  // binds the format to this app and this pattern: type becomes `<pattern name>|note`
  const format = initializePatternFormat(notesFormat, app, getInstance(type) || type)
  const theme = getPatternTheme(themes, pattern, ssrCollect)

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
        // UI.Layout draws the site's navigation and user menu around the pattern
        type: function NotesShell({ children }) {
          return (
            <ThemeContext.Provider value={{ theme, UI }}>
              <UI.Layout navItems={[]}>{children}</UI.Layout>
            </ThemeContext.Provider>
          )
        },
        children: [
          // `list` loads every row of the format and passes them as `dataItems`
          { action: 'list', path: '', type: NotesList },
        ],
      },
    ],
  }
}

export default [notesConfig]
