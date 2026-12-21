

// ---------------------------------------------------------------------------------------------------------
// Session renewal (dms planning: auth-sessions-renew-on-use.md)
//
// POST /auth checks the stored token and answers with a freshly signed one (JWT_EXPIRY from now, 30 days by
// default). Keeping it is what makes a session last while it is used, instead of ending JWT_EXPIRY after the
// password was typed. It is kept only once the stored token is RENEW_AFTER_S old: every reader of the token
// (falcor, sync, authedFetch, dmsPageFactory's sign-in retry) reads localStorage per request, and
// dmsPageFactory treats a changed token as a sign-in, so renewing on every page load would cost a refetch each.
// ---------------------------------------------------------------------------------------------------------

const RENEW_AFTER_S = 60 * 60;

// The page tracker's session id (public/analytics.js), sent with a sign-in and each token check: the server links
// it to the user it verified, so the site's pageviews can be read per signed-in user (plat_observability E5).
// Undefined without the tracker, or with analytics off for the page.
export const analyticsSession = () => {
    try { return window.dmsAnalytics?.config?.disabled ? undefined : window.dmsAnalytics?.session?.(); } catch { return undefined; }
};

const storedToken = () => {
    try { return window.localStorage.getItem('userToken'); } catch { return null; }
};

// seconds since the token was issued (its `iat`); Infinity if it can't be read
const tokenAge = (token) => {
    try {
        const b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        const { iat } = JSON.parse(atob(b64));
        return iat ? Date.now() / 1000 - iat : Infinity;
    } catch { return Infinity; }
};

// Keep the renewed token, unless another tab already replaced the one we checked (a sign-in, or its own renewal).
const keepRenewedToken = (checked, renewed) => {
    if (!renewed || renewed === checked || storedToken() !== checked) return checked;
    if (tokenAge(checked) < RENEW_AFTER_S) return checked;
    try { window.localStorage.setItem('userToken', renewed); } catch { return checked; }
    syncSessionCookie(renewed);
    return renewed;
};

// The server refused the token itself (expired, signed out everywhere, password changed): forget it, so the
// site stops presenting a dead session. Only on that answer: a network failure or a server error leaves the
// token alone (an offline phone, a restarting server).
const forgetRefusedToken = (checked) => {
    if (storedToken() !== checked) return;
    try { window.localStorage.removeItem('userToken'); } catch { /* private window */ }
    syncSessionCookie(null);
};

/**
 * Check the stored token with the auth server and keep its renewal.
 * @returns {Promise<{ state: 'user', user } | { state: 'refused' } | { state: 'none' } | { state: 'error' }>}
 *   'refused': the server refused the token (now forgotten); 'error': unreachable, or an error that is not
 *   about the token (keep the session as it is).
 */
export const renewSession = ({ AUTH_HOST, PROJECT_NAME }) => {
    const token = storedToken();
    if (!token) return Promise.resolve({ state: 'none' });
    return callAuthServer(`${AUTH_HOST}/auth`, { token, project: PROJECT_NAME, analytics_session: analyticsSession() })
        .then(res => {
            if (res.error) {
                console.log('Auth Error:', res.error);
                if (res.code === 'invalid_token') { forgetRefusedToken(token); return { state: 'refused' }; }
                return { state: 'error' };
            }
            const kept = keepRenewedToken(token, res.user?.token);
            return { state: 'user', user: { ...res.user, token: kept } };
        })
        .catch(() => {
            console.error('Cannot contact authentication server.');
            return { state: 'error' };
        });
};

export const getUser = ({AUTH_HOST, PROJECT_NAME}) => {
    if (!storedToken()) return;
    return renewSession({ AUTH_HOST, PROJECT_NAME })
        .then(r => r.state === 'user' ? { ...r.user, authed: true, isAuthenticating: false } : undefined);
}

// The session cookie (rsc-view-pages.md phase 1): the page's own host keeps an HttpOnly copy of the token so
// its server render knows who is asking. Called on sign-in and sign-out, and on load when the server's state
// differs from the stored token (providers.jsx). Only where pages come from dms-server (window.__dmsSSRData is
// set, or window.__dmsIslandsPage on an islands page); a static host has no /_session. The cookie is read only to render pages: API calls keep the header.
export const syncSessionCookie = (token) => {
    if (typeof window === 'undefined' || !(window.__dmsSSRData || window.__dmsIslandsPage)) return Promise.resolve();
    return fetch('/_session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(token ? { token } : {}),
    }).catch(() => {});
};

// The auth row that governs this site's auth calls: the server reads its grants (auth-users,
// auth-groups, view-as) on the SITE ROW of the `app` a call names (dms-server auth/utils/permissions.js).
// Set by the auth pattern's route config once the site's patterns are known (auth/siteConfig.jsx);
// one site per page load, so module state is enough. A body that names its own keeps them.
let authRequestScope = {};
export const setAuthRequestScope = ({ app } = {}) => {
    authRequestScope = app ? { app } : {};
};
const withAuthScope = (body) => ({ ...authRequestScope, ...body });

// The auth routes answer a refusal with HTTP 200 and `{ error }` today. A refusal answered 401 / 403 with a JSON
// `{ error }` (as the data routes do, starter-first-hour-fixes.md § C) is read the same way, so moving the auth
// routes to those statuses later does not turn a wrong password into "There was a network problem." on a client
// built now. Any other failure (no answer, a 404 from an older server, a body that isn't JSON) still throws.
const refusalOrJson = async (r) => {
    if (r.ok) return r.json();
    if (r.status === 401 || r.status === 403) {
        const body = await r.json().catch(() => null);
        if (body && typeof body.error === 'string') return { ...body, status: r.status };
    }
    throw new Error("There was a network problem.");
};

export const callAuthServer = (url, body, options = {}) =>
    fetch(url, {
        method: "POST",
        headers: {
            Accept: 'application/json, text/plain',
            "Content-type": "application/json"
        },
        body: JSON.stringify(withAuthScope(body)),
        ...options
    })
        .then(refusalOrJson);

export const getGroups = async ({user={}, AUTH_HOST, PROJECT_NAME}) => {
    return callAuthServer(`${AUTH_HOST}/groups/byproject`, {
        token: user.token,
        project: PROJECT_NAME
    })
}

export const getUsers = async ({user, AUTH_HOST, PROJECT_NAME}) => {
    return callAuthServer(`${AUTH_HOST}/users/byProject`, {
        token: user.token,
        project: PROJECT_NAME
    })
}


export const getAPI = ({AUTH_HOST, PROJECT_NAME}) => {
  return {
    getUser: () => {
      if (!storedToken()) return;
      return renewSession({ AUTH_HOST, PROJECT_NAME })
        .then(r => r.state === 'user'
          ? { ...r.user, groups: [...(r.user.groups || []), 'public'], authed: true, isAuthenticating: false }
          : undefined);
    },
    renewSession: () => renewSession({ AUTH_HOST, PROJECT_NAME }),
    // "Sign out of all devices": every token this user holds stops working; this device gets a fresh one
    signOutEverywhere: async () => {
      const token = storedToken();
      const res = await callAuthServer(`${AUTH_HOST}/sessions/revoke`, { token });
      if (res.error) throw new Error(res.error);
      try { window.localStorage.setItem('userToken', res.token); } catch { /* private window */ }
      syncSessionCookie(res.token);
      return res;
    },
    // a platform admin signs another user out everywhere
    signUserOutEverywhere: async ({ user = {}, userEmail }) => {
      const res = await callAuthServer(`${AUTH_HOST}/sessions/revoke/user`, { token: user?.token || storedToken(), userEmail });
      if (res.error) throw new Error(res.error);
      return res;
    },
    callAuthServer: (path, body, options = {}) => {
      return fetch(`${AUTH_HOST}${path}`, {
        method: "POST",
        headers: {
          Accept: 'application/json, text/plain',
          "Content-type": "application/json"
        },
        body: JSON.stringify(withAuthScope(body)),
        ...options
      })
        .then(refusalOrJson);
    },
    getGroups: async ({ user = {} }) => {
      const groups = await callAuthServer(`${AUTH_HOST}/groups/byproject`, {
        token: user?.token,
        project: PROJECT_NAME
      })
        // the built-in grantees (an older server lists neither or only `public`): everyone, every signed-in user
        if(!groups.groups.some(g => g.name === 'authenticated')){
            groups.groups = [{name: 'authenticated'}, ...groups.groups];
        }
        if(!groups.groups.some(g => g.name === 'public')){
            groups.groups = [{name: 'public'}, ...groups.groups];
        }
        return groups;
    },
    getUsers: async ({ user = {} }) => {
      return callAuthServer(`${AUTH_HOST}/users/byProject`, {
        token: user?.token,
        project: PROJECT_NAME
      })
    }
  }
}
