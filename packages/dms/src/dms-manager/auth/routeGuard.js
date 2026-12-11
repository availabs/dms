import { can } from './can.js'

export const defaultCheck = ( checkAuth, {user, config = {}}, activeConfig, navigate ,path) =>  {
      
  // `configs` is the matched chain, [pattern route, ...children]. The requirements add up down the chain; the
  // grants are the nearest route's that has any, so a child that doesn't repeat them keeps its pattern's. A
  // child's `{}` used to replace them: no grants, so a signed-out visitor was sent to login on every datasets
  // page whatever the pattern granted `public` (defect A, auth-permission-chain-and-unguarded-writes.md).
  const getReqAuth = (configs) => {
    return configs.reduce((out,config) => {
      let reqPermissions = config.reqPermissions || [];
      const own = config.authPermissions;
      const hasOwn = own && typeof own === 'object' && Object.keys(own).length > 0;
      return {
        reqPermissions: [...new Set([...reqPermissions, ...out.reqPermissions])],
        authPermissions: hasOwn ? own : out.authPermissions
      }
    }, {reqPermissions: [], authPermissions: {}})
  }
  let {reqPermissions, authPermissions} = getReqAuth(activeConfig)

  // the site's grants (a site admin's `*`) and the app (`<app> Admin`), from the pattern's config
  // each route's own list is "any one of these"; every route on the chain that names a list must pass
  const reqGroups = activeConfig.map(c => c.reqPermissions || []).filter(g => g.length)
  checkAuth({user, reqPermissions, reqGroups, authPermissions, siteAuthPermissions: config.authOwners?.site, app: config.format?.app}, navigate, path)
}

// A route that names permissions (`reqPermissions`) is open to a user the
// pattern's grants give one, to a holder of site `*`, and to `<app> Admin`: the same check as everywhere
// else (./can.js). Anyone else is sent to sign in, or home when already signed in. Nothing here lets a
// signed-in user through because the pattern has granted nothing.
const ROUTE_RULE = { owner: 'ancestor:pattern', escape: { owner: 'site', perms: ['*'] }, ops: {} }

export const defaultCheckAuth = ( props, navigate, path ) => {
  const {user = {}, reqPermissions, reqGroups = reqPermissions?.length ? [reqPermissions] : [], authPermissions = {}, siteAuthPermissions, app} = props

  // A stored token seeds a placeholder user (`authed`, groups ['public'], `isAuthenticating`) while the real
  // groups load (auth/providers.jsx). Judging it would send an admin home on a fresh load of a gated route
  // (/admin/edit/<slug> → `/`). Wait: the check re-runs when the user changes (dms-manager/index.jsx).
  if (user?.isAuthenticating) return false
  if (!reqGroups.length) return false

  const owners = { 'ancestor:pattern': authPermissions, site: siteAuthPermissions }
  const holdsOneOf = (op) => can({ user, app, rule: ROUTE_RULE, owners, op }).allow
  // Signed out: every route on the chain that names a list must pass (a child's own requirement sends a
  // visitor to sign in even when the pattern's is public). Signed in: one permission from anywhere on the
  // chain opens the route, and the page's own gate decides the rest.
  const allowed = user?.authed ? holdsOneOf(reqGroups.flat()) : reqGroups.every(holdsOneOf)
  if (allowed) return false

  if (!user?.authed) navigate('/auth/login', {state:{ from: path }})
  else if (path !== '/') navigate('/')
  return false
}
