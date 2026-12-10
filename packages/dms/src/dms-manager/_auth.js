export const defaultCheck = ( checkAuth, {user}, activeConfig, navigate ,path) =>  {
      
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

  checkAuth({user, reqPermissions, authPermissions}, navigate, path)
}

export const defaultCheckAuth = ( props, navigate, path ) => {
  const {user = {}, reqPermissions, authPermissions = {}} = props

  // A stored token seeds a placeholder user (`authed`, groups ['public'], `isAuthenticating`) while the real
  // groups load (auth/providers.jsx). Judging it would send an admin home on a fresh load of a gated route
  // (/admin/edit/<slug> → `/`). Wait: the check re-runs when the user changes (dms-manager/index.jsx).
  if (user?.isAuthenticating) return false

  const userAuthed = user?.authed || false

    const authedGroups = authPermissions.groups || {};
    const authedUsers = authPermissions.users || {};
    
  const userAuthPermissions =
      [
          ...(authedUsers[user?.id] || []),
          // `authenticated`: the built-in grantee every signed-in user carries (routes/auth/grants.js holds)
          ...[...(user.groups || []), ...(userAuthed ? ['authenticated'] : [])]
              .filter(group => authedGroups[group])
              .reduce((acc, group) => {
                  const groupPermissions = Array.isArray(authedGroups[group]) ? authedGroups[group] : [authedGroups[group]];
                  if(groupPermissions?.length){
                      acc.push(...groupPermissions)
                  }
                  return acc;
              }, [])
      ]

  const sendToLogin = !userAuthed && // user is not authed
      reqPermissions?.length && !reqPermissions.every(p => userAuthPermissions.includes(p)) // there are required permissions to access this pattern at siteconfig level
      // Object.keys(authPermissions).length; // pattern defines SOME auth; if not, allow access.
  const sendToHome =
      reqPermissions?.length && // there are requires permissions to access this pattern in siteconfig
      (Object.keys(authedGroups).filter(g => g !== 'public').length || Object.keys(authedUsers).length) && // pattern defines SOME auth; if not, allow access.
      !userAuthPermissions.some(permission => permission === '*' || reqPermissions.includes(permission));
  //----------------------------------------
  // if page requires auth
  // && user isn't logged in
  // send to login 
  //----------------------------------------
  if( sendToLogin ) {
    navigate('/auth/login', {state:{ from: path }})
  }

  //----------------------------------------
  // if page requires auth level
  // && user is below that
  // send to home
  //----------------------------------------
  else if (sendToHome && path !== '/' ) {
     navigate('/')
  }

  return false
}
