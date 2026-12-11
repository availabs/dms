import React from 'react'
import { Link, useLocation } from 'react-router'
import { AuthContext } from '../patterns/auth/context'
import { ThemeContext } from '../ui/themeContext'
import { notFoundTheme } from './NotFound.theme'

// a 4 × 3 plan of the page with one cell empty: the tile that belongs there is set down beside it
const CELLS = Array.from({ length: 12 }, (_, i) => i)
const GAP = 6

/** The page an address with no route gets (fallbackRoutes.js), the same on the server and in the browser. */
export default function NotFound({ adminPath = '/list' }) {
  const { pathname } = useLocation()
  const { user } = React.useContext(AuthContext) || {}
  const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
  // ui/useTheme's getComponentTheme would pull the whole default theme into every site's first bundle
  const t = { ...notFoundTheme, ...(themeFromContext.notFound || {}) }
  const atHome = pathname === '/' || pathname === ''
  // the home link leads nowhere from the home address; the admin link is for people who can sign in
  const showAdmin = atHome || Boolean(user?.authed)
  return (
    <main className={t.wrapper}>
      <style>{t.css}</style>
      <div className={t.sheet} aria-hidden="true" />
      <div className={t.body}>
        <div className={t.plan} aria-hidden="true">
          {CELLS.map(i => <div key={i} className={t.cell} data-gap={i === GAP ? '' : undefined} />)}
          <div className={t.tile} />
        </div>
        <p className={t.meta}>404 · <b>{pathname}</b></p>
        <h1 className={t.title}>This page does not exist</h1>
        <p className={t.text}>It may have been deleted or renamed.</p>
        <div className={t.actions}>
          {!atHome && <Link className={t.button} data-primary="" to="/">Go to home</Link>}
          {showAdmin && <Link className={t.button} data-primary={atHome ? '' : undefined} to={adminPath}>Open admin</Link>}
        </div>
      </div>
    </main>
  )
}
