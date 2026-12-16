/**
 * Auth route registration.
 * Loads all route files, wraps handlers to inject db and handle errors,
 * and registers them with Express at a configurable base path.
 */

const authRoutes = require('./routes/auth.routes');
const userRoutes = require('./routes/user.routes');
const groupRoutes = require('./routes/group.routes');
const projectRoutes = require('./routes/project.routes');
const messageRoutes = require('./routes/message.routes');
const preferencesRoutes = require('./routes/preferences.routes');
const pushRoutes = require('./routes/push.routes');
const accessRoutes = require('./routes/access.routes');
const deviceRoutes = require('./routes/device.routes');
const oauthRoutes = require('./routes/oauth.routes');
const { tokenCache } = require('./jwt');
const { createSiteAuth } = require('./utils/permissions');
const { createSiteGrants } = require('./utils/siteGrants');
const { createSiteAccess } = require('../routes/auth/summary');
const { getSubdomain } = require('../utils/subdomain');

const allRoutes = [
  ...authRoutes,
  ...userRoutes,
  ...groupRoutes,
  ...projectRoutes,
  ...messageRoutes,
  ...preferencesRoutes,
  ...pushRoutes,
  ...accessRoutes,
  ...deviceRoutes,
  ...oauthRoutes,
];

// Routes that change what a token resolves to (its password, the user's groups, a group's projects or
// level). The jwt middleware caches the resolved user per token (jwt.js), so a successful call
// empties that cache: otherwise a revoked grant or password kept working for up to TOKEN_TTL.
const IDENTITY_ROUTES = new Set([
  '/password/set', '/password/force', '/password/update', '/password/reset/confirm',
  '/user/password/set',
  '/sessions/revoke', '/sessions/revoke/user',
  '/user/delete', '/user/disable', '/user/project/remove', '/user/group/assign', '/user/group/remove',
  '/group/delete', '/group/project/assign', '/group/project/remove', '/group/project/adjust',
  '/group/create/project/assign', '/project/delete',
  '/signup/accept', '/signup/assign/group', '/invite/accept', '/init/setup',
]);

function afterAuthCall(route, result) {
  if (IDENTITY_ROUTES.has(route) && !(result && result.error)) tokenCache.clear();
}

// The auth row a request names lives in the DMS database. The controller is created on first use, so
// loading this module (tests, scripts) opens no DMS connection.
let dmsController;
const getDmsController = () => {
  if (!dmsController) {
    const { createController } = require('../routes/dms/dms.controller');
    dmsController = createController(process.env.DMS_DB_ENV || 'dms-sqlite');
    // Its writes (Remove from site strips grants) reach sync clients like any edit, as sync.js wires its own.
    dmsController.setNotifyChange((app, msg) => require('../routes/sync/ws').notifyChange(app, msg));
  }
  return dmsController;
};
// The site row's own grants, for the auth handlers' verbs (auth-users, auth-groups, view-as): one walk,
// the same `site` position every rule reads (routes/auth/owners.js).
const loadSiteGrants = async (dmsApp, subdomain) => {
  const { appSnapshot, grantsAt } = require('../routes/auth/owners');
  const snap = await appSnapshot(dmsApp);
  return snap.site ? grantsAt(snap, snap.site, 'site', { subdomain }) : null;
};

// A DAMA pgEnv's db, for listing external-source grants; only configs with the dama role.

/**
 * Register all auth routes with the Express app.
 * Handlers are called as handler(authDb, body, ctx); ctx = { subdomain, siteAuth, siteGrants, siteAccess }
 * (auth/utils/permissions.js, auth/utils/siteGrants.js).
 * @param {Object} app - Express app instance
 * @param {Object} db - Database adapter for auth database
 * @param {string} [basePath=''] - URL prefix for all auth routes (e.g. '/auth')
 * @param {Object} [options]
 * @param {Function} [options.loadSiteGrants] - (app, subdomain) => the site row's grants; tests pass their own
 * @param {Object} [options.siteGrants] - createSiteGrants() result; tests pass their own
 * @param {Object} [options.siteAccess] - createSiteAccess() result (routes/auth/summary.js); tests pass their own
 */
function registerAuthRoutes(app, db, basePath = '', options = {}) {
  const siteAuth = createSiteAuth({ loadSiteGrants: options.loadSiteGrants || loadSiteGrants });
  const siteGrants = options.siteGrants || createSiteGrants({ getController: getDmsController });
  const siteAccess = options.siteAccess || createSiteAccess({ getController: getDmsController });
  for (const { route, method, handler } of allRoutes) {
    const fullRoute = basePath + route;

    app[method](fullRoute, async (req, res) => {

// console.log("dms-server/auth::req.clientIp", req.clientIp);

      try {
        const result = await handler(db, { ...req.body, clientIp: req.clientIp }, { subdomain: getSubdomain(req), siteAuth, siteGrants, siteAccess });
        afterAuthCall(route, result);
        res.json(typeof result === 'string' ? { message: result } : result);
      } catch (e) {
        res.json({ error: e.message || String(e), ...(e?.code ? { code: e.code } : {}) });
      }
    });
  }

  console.log(`Auth: registered ${allRoutes.length} routes${basePath ? ` at ${basePath}` : ''}`);
}

module.exports = { registerAuthRoutes, afterAuthCall };
