import React from 'react'
import { redirect, data } from 'react-router'
import NotFound from './NotFound.jsx'

/**
 * What an address with no route gets, on the server and in the browser: the same routes from the same
 * function, so the HTML the server sends is the HTML the browser hydrates.
 *
 *   - the site exists: the not-found page (NotFound.jsx), answered with HTTP 404
 *   - no site yet (a new database): a redirect to the setup form, from every address
 */

/** `'exists'` | `'none'` (loaded, and there is no site row) | `'unknown'` (not loaded, or no site resolved). */
export const siteStateOf = (siteData) => (Array.isArray(siteData) ? (siteData.length ? 'exists' : 'none') : 'unknown')

const trimSlash = (p = '') => `/${`${p}`.replace(/^\/+|\/+$/g, '')}`.replace(/^\/$/, '')

/**
 * The routes to put after every other route.
 * @param {object} o
 * @param {string|(() => string)} o.siteState - siteStateOf(...), or a function read when a route is matched
 *   (the browser's routes outlive the moment the site is created)
 * @param {string} [o.adminPath='/list'] - where the admin pattern is mounted
 * @param {boolean} [o.server=false] - also redirect the admin's own index while there is no site (in the
 *   browser the admin page does that itself, patterns/admin/pages/editSite.jsx)
 */
export function fallbackRoutes({ siteState, adminPath = '/list', server = false } = {}) {
  const admin = trimSlash(adminPath)
  const setup = `${admin}/create`
  const state = () => (typeof siteState === 'function' ? siteState() : siteState)
  const routes = []
  if (server && state() === 'none' && admin) {
    routes.push({ path: admin, loader: () => redirect(setup) })
  }
  routes.push({
    path: '/*',
    loader: ({ request }) => {
      const here = trimSlash(new URL(request.url).pathname)
      if (state() === 'none' && here !== setup) return redirect(setup)
      return data({ notFound: true }, { status: 404 })
    },
    Component: () => React.createElement(NotFound, { adminPath: admin || '/' }),
  })
  return routes
}
