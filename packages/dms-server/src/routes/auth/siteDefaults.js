/**
 * What a newly set up site is given, stated once (task auth-all-sites-verbs-and-site-defaults):
 *
 *   groups        `<app> Admin` and `<app> Public`, linked to the site's project; the first user in Admin
 *                 (auth/handlers/auth.js initSetup makes them)
 *   site row      `<app> Admin: *`, `public: []`, nobody else: written here when a site row is created
 *                 with no grants of its own
 *   other groups  none. `/project/create` links no group.
 *   all-sites     nobody. A holder is named by scripts/grant-all-sites.js, never by a default.
 */
const { parseJson, hasGrants, storedGrants, GRANT_KEYS } = require('./grants');

const defaultSiteGroups = (app) => ({ admin: `${app} Admin`, public: `${app} Public` });

const defaultSiteGrants = (app) => ({ groups: { [defaultSiteGroups(app).admin]: ['*'], public: [] }, users: {} });

/** The write check for the `site` kind (routes/dms/write-checks.js): a create that names no one gets the defaults. */
function siteWriteCheck() {
  return {
    keys: GRANT_KEYS,
    check: async ({ op, app, data }) => {
      if (op !== 'create' || !app) return data;
      const d = parseJson(data) || {};
      if (GRANT_KEYS.some(k => hasGrants(storedGrants(d[k])))) return data;
      return { ...d, authPermissions: { ...(storedGrants(d.authPermissions) || {}), ...defaultSiteGrants(app) } };
    },
  };
}

module.exports = { defaultSiteGroups, defaultSiteGrants, siteWriteCheck };
