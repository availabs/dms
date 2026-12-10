// Same as patterns/page/pages/_utils parseIfJSON; kept local so this module
// stays import-free (see resolveSubdomainAuthPermissions below).
function parseIfJSON(text, fallback = {}) {
    try {
        if (text && typeof text === 'object') return text;
        if (typeof text !== 'string' || !text) return fallback;
        return JSON.parse(text);
    } catch {
        return fallback;
    }
}

// Keys of a grants value that are not principals and not subdomains: `reach` (what reaches the row
// without naming anyone, dms-server routes/auth/grants.js reachOf) and `view` (its older spelling of
// `reach.inherit: false`). A loop over a grants value's keys skips them.
export const GRANT_META_KEYS = ['reach', 'view'];

// Used by route building (render/spa/utils/index.js pattern2routes) and the
// admin panel's access checks (utils/adminPermissions.js). A raw
// `pattern.authPermissions` is either the "old" flat `{groups,users}` shape, or the "new" subdomain-keyed shape
// (PatternPermissionsEditor writes this: `{"<subdomain-or-*>": {groups,users}}`,
// each value independently JSON-stringified) — reading it as a flat object
// without unwrapping the subdomain/`*` layer first (as those two admin call
// sites used to) finds no top-level `.groups`/`.users` on ANY pattern that's
// ever been edited through the current Permissions UI, so `isUserAuthed`
// silently denies everyone but a site admin regardless of what's actually
// granted underneath (found 2026-09-20 — mitigat-ny-prod pattern 1006405).
export function resolveSubdomainAuthPermissions(rawAuth, subdomain) {
    const parsed = parseIfJSON(rawAuth || '{}', {});
    if (parsed['*'] !== undefined)                          // new format
        return parseIfJSON(parsed[subdomain] || parsed['*'] || {});
    return parseIfJSON(parsed);                                          // old format
}

// Whether a raw `authPermissions` value (flat or subdomain-keyed, string or
// object) grants anything to a user or a non-public group. An admin row that
// doesn't falls back to the auth pattern's permissions — see pattern2routes.
// `public` is ignored because the Access editor (permissionsEditor.jsx) seeds
// `public: ['view-page']` into every value it saves: without this, merely
// saving the admin row's Access tab would cut it off from the auth pattern.
export function hasAuthGrants(rawAuth, subdomain = '') {
    if (!rawAuth) return false;
    const resolved = resolveSubdomainAuthPermissions(rawAuth, subdomain);
    const nonEmpty = ([, perms]) => (Array.isArray(perms) ? perms.length > 0 : Boolean(perms));
    return Object.entries(resolved?.users || {}).some(nonEmpty)
        || Object.entries(resolved?.groups || {}).filter(([g]) => g !== 'public').some(nonEmpty);
}

// Merge an `override` authPermissions onto a `base` (inheritance: pattern ⊕ page, or pattern ⊕
// source). For each group/user key in the override: `[]` DISABLES the inherited grant, a non-empty
// array REPLACES it. Returns a new object; with no override returns the base unchanged.
// NOTE: the server (avail-falcor / dms-server) reimplements this identically for source-data
// enforcement — keep the two in sync.
export function mergeAuthPermissions (base = {}, override) {
    if (!override) return base || {};
    const groups = { ...(base?.groups || {}) };
    const users = { ...(base?.users || {}) };
    for (const [id, perms] of Object.entries(override.users || {})) {
        if (Array.isArray(perms) && perms.length === 0) delete users[id];
        else users[id] = perms;
    }
    for (const [name, perms] of Object.entries(override.groups || {})) {
        if (Array.isArray(perms) && perms.length === 0) delete groups[name];
        else groups[name] = perms;
    }
    return { groups, users };
}

// Whether `user` may open one of the auth pattern's manage pages (Users, Groups, Access log) —
// the gate those pages run (patterns/auth/pages/useManagePageGate.js), here so links to them (the
// Access tabs, the admin menu's Access link) show exactly when the page would open.
// Same rule as the server's permission path (dms-server auth/utils/permissions.js authority): the
// user belongs to this project (a group of it besides `public`), and is `${app} Admin` or holds the
// permission on the site's grants via isUserAuthed, which allows any member while those grants
// give nothing beyond `public`. `reqPermission` null: admins only (`${app} Admin`, or AVAIL).
export function canOpenManagePage (user, app, reqPermission, authPermissions = {}) {
    const groups = (user?.groups || []).filter(g => g !== 'public');
    return Boolean(user?.authed) && groups.length > 0
        && (groups.includes(`${app} Admin`) || (reqPermission == null
            ? groups.includes('AVAIL')
            : isUserAuthed({ user, reqPermissions: [reqPermission], authPermissions })));
}

export function isUserAuthed ({user={}, reqPermissions=[], authPermissions={}}) {
    if(!reqPermissions?.length) return true;
    const authedGroups = authPermissions.groups || {};
    const authedUsers = authPermissions.users || {};

    // if user is logged in and auth has not been set up (beyond public group) → allow
    if(user.authed && !Object.keys(authedGroups).filter(g => g !== 'public').length && !Object.keys(authedUsers).length) return true;

    if(!Object.keys(authedGroups).length && !Object.keys(authedUsers).length) return true;

    const userAuthPermissions = [
      ...(authedUsers[user?.id] || []),
      // `authenticated`: the built-in grantee every signed-in user carries (utils/authJudge.js holds)
      ...[...(user.groups || []), ...(user.authed ? ['authenticated'] : [])]
        .filter(group => authedGroups[group])
        .reduce((acc, group) => {
            const groupPermissions = Array.isArray(authedGroups[group]) ? authedGroups[group] : [authedGroups[group]];
            if(groupPermissions?.length) acc.push(...groupPermissions);
            return acc;
        }, [])
    ];

    return userAuthPermissions.some(permission => permission === '*' || reqPermissions.includes(permission));
}

// The user's project groups in the order a user menu shows them: first the groups granted something on
// this pattern (`authPermissions` is already resolved for the subdomain, so a group granted only on
// `songs` leads only there), ranked by a `*` grant, then how many permissions, then `${app} Admin`,
// then name; then the rest by name. `public` is never listed. [0] is the group the menu shows.
// Server order (getUserGroups) is not relied on.
//
// `authLevel` was a tiebreak here until 2026-11-03. Auth levels are DEPRECATED and no code reads
// them any more (owner: "the new code should never reference them"), so the ordering falls back to
// the name — which is stable, and does not imply an authority the level no longer carries.
export function rankUserGroups ({ user = {}, authPermissions = {}, app } = {}) {
    const groups = [...new Set(user?.groups || [])].filter(g => g && g !== 'public');
    const granted = authPermissions?.groups || {};
    const perms = g => [].concat(granted[g] ?? []).filter(Boolean);
    const rest = (a, b) => a.localeCompare(b);
    const isAdmin = g => g === `${app} Admin`;
    const granting = groups.filter(g => perms(g).length).sort((a, b) =>
        (perms(b).includes('*') - perms(a).includes('*'))
        || perms(b).length - perms(a).length
        || (isAdmin(b) - isAdmin(a))
        || rest(a, b));
    return [...granting, ...groups.filter(g => !perms(g).length).sort(rest)];
}
