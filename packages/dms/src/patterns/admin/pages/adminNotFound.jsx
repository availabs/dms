import React from 'react'
import { Link } from 'react-router'
import { AdminContext } from '../context'
import { ThemeContext } from '../../../ui/useTheme'
import { setResponseStatus } from '../../../utils/requestScope'
import { patternEditorTheme } from './patternEditor/patternEditor.theme'

/** An address under the admin that names no admin page (`/list/access`, a mistyped link). */
export default function AdminNotFound() {
  const { baseUrl } = React.useContext(AdminContext) || {}
  const { theme = {} } = React.useContext(ThemeContext) || {}
  const t = { ...patternEditorTheme, ...(theme.patternEditor || {}) }
  setResponseStatus(404)
  return (
    <div className={t.noAccess}>
      This admin page does not exist. <Link to={baseUrl || '/'} className={t.noAccessLink}>Go to the site's admin</Link>
    </div>
  )
}
