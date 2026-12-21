// Admin panel permissions (shared by the admin and auth patterns, so it lives in utils/ — patterns
// never import from each other): what a user may do at the SITE level (the admin row's
// `authPermissions`, falling back to the auth pattern's — resolved by pattern2routes into
// AdminContext.authPermissions) and what they may do TO ONE PATTERN (that pattern's own
// `authPermissions`).
//
// THE SAME JUDGE AS THE SERVER. `patternCan` runs dms-server's rule interpreter
// (dms-manager/auth/judge.js, a verified copy of routes/auth/judge.js) over the `pattern` rule the admin
// format declares (admin.format.js `rules.pattern`, read from the registry) and the grants the
// client already holds — so the site `*` escape, the open-pattern clause (a pattern granting nothing
// is open to whoever may see the pattern list, core patterns excepted) and the name-match are the
// server's, not a hand copy of them. The access matrix:
// planning/tasks/completed/admin-granular-permissions.md.
//
// Nothing here has an "unconfigured → allow" rule: a site with
// no admin grants lets in only `${app} Admin`.

import { resolveSubdomainAuthPermissions } from './permissions.js';
import { can } from './can.js';
import { isAppAdmin } from './judge.js';
import { getPatternType } from '../../patterns/registry.js';

// Site level — the admin row (falling back to the auth pattern).
export const VIEW_PATTERN_LIST = 'view-pattern-list';
export const CREATE_PATTERN = 'create-pattern';
export const MANAGE_THEMES = 'manage-themes';
export const MANAGE_TENANTS = 'manage-tenants';
// a tenant's domain aliases (tenant hub): judged again by dms-server's /domains routes
export const MANAGE_DOMAINS = 'manage-domains';
// the Storage pages: usage, and cleaning up rows nothing can reach (judged again by dms-server's /storage routes)
export const MANAGE_STORAGE = 'manage-storage';
// the Plugins page: installing plugin releases on this server (judged again by dms-server's /_dms/plugins routes)
export const INSTALL_PLUGINS = 'install-plugins';
// a site's plugin activations, its Settings → Plugins page (judged again by dms-server's …/plugins routes)
export const ACTIVATE_PLUGINS = 'activate-plugins';

// The server-wide pages: the auth pattern's all-sites pages and the admin's Ops page (telemetry). An explicit verb
// (dms-server routes/auth/grants.js EXPLICIT_VERBS): held only by a person the site row names; `*`, `${app} Admin`
// and groups never pass. Judged again by every route that reads the data.
export const ALL_SITES = 'all-sites';

// Site level, but stay on the auth pattern: they gate auth routes.
export const AUTH_USERS = 'auth-users';
export const AUTH_GROUPS = 'auth-groups';
export const VIEW_AS = 'view-as';

// Pattern level — on each pattern's own authPermissions, next to its content
// permissions (view-page, edit-page, …).
export const EDIT_PATTERN = 'edit-pattern';
export const EDIT_PATTERN_PERMISSIONS = 'edit-pattern-permissions';
export const DELETE_PATTERN = 'delete-pattern';

// Any one of these opens the Pattern Editor (the tabs are filtered further).
export const PATTERN_EDITOR_PERMISSIONS = [EDIT_PATTERN, EDIT_PATTERN_PERMISSIONS];
// Any one of these means the list row isn't fully locked.
// `DELETE_PATTERN` is NOT here: deleting a pattern is a site operation (owner, 2026-10-30), so it
// is not one of the pattern-row verbs that decide whether a row is shown locked.
export const PATTERN_ADMIN_PERMISSIONS = [EDIT_PATTERN, EDIT_PATTERN_PERMISSIONS];

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

// the interpreter's own (./judge.js), kept identical to the server's
export { isAppAdmin };

// The `pattern` rule, as the admin format declares it and the server reads it. Without a registry
// (a test that never registered the built-ins) the site `*` escape alone applies.
const patternRule = () =>
    getPatternType('admin')?.authRules?.pattern
    || { owner: 'self', escape: { owner: 'site', perms: ['*'] }, ops: {} };

// A site-level verb is asked of the site row's grants alone.
const SITE_RULE = { owner: 'site', ops: {} };

// Whether `user` holds site-level `perm` (or `*`). `siteAuthPermissions` is
// AdminContext.authPermissions — flat or subdomain-keyed, string or object.
// `${app} Admin` always passes; logged-out users never do.
export function siteCan(user, app, siteAuthPermissions, perm) {
    if (!user?.authed) return false;
    return can({ user, app, rule: SITE_RULE, owners: { site: siteAuthPermissions }, op: perm }).allow;
}

// Whether the site row names `user` for the explicit verb `perm` (ALL_SITES), as dms-server's siteHoldsNamed does:
// the site's grants for the request's subdomain ('' → the `*` entry), `users.<id>` only.
export function siteHoldsNamed(user, siteAuthPermissions, perm, subdomain = '') {
    if (!user?.authed || user.id == null) return false;
    const grants = resolveSubdomainAuthPermissions(siteAuthPermissions, subdomain) || {};
    return [].concat(grants.users?.[user.id] || []).includes(perm);
}

// Whether `user` holds pattern-level `perm` on `pattern`, judged by the pattern rule:
// - site `*` (or `${app} Admin`) → everything on every pattern (the rule's `escape`)
// - a pattern with no grants (ignoring the `public` group, which the Access editor seeds into
//   everything it saves) is open to whoever may see the pattern list (`ifOwnerBlank`) — except the
//   auth and admin rows, which hold the site's own grants (`unless`)
// - otherwise the pattern's own grants decide; `*` covers every perm
export function patternCan(user, app, siteAuthPermissions, pattern, perm) {
    if (!user?.authed) return false;
    // the pattern's grants are read for its own subdomain, the site's for none
    const row = { ...(pattern || {}), authPermissions: resolveSubdomainAuthPermissions(pattern?.authPermissions, pattern?.subdomain || '') };
    return can({ user, app, rule: patternRule(), owners: { site: resolveSubdomainAuthPermissions(siteAuthPermissions, '') }, op: perm, row }).allow;
}

// The row actions on the admin list (and the Overview's danger zone) for one
// pattern. Auth and admin rows are never duplicated or deleted from the list.
// `typeAdmin`: the row's registered type's `admin` metadata (patterns/registry.js,
// passed in so this file stays free of pattern imports); a type registered with
// `duplicable: false` is never duplicated either.
export function patternActions(user, app, siteAuthPermissions, pattern, typeAdmin) {
    const can = perm => patternCan(user, app, siteAuthPermissions, pattern, perm);
    const isCore = ['auth', 'admin'].includes(pattern?.pattern_type);
    const duplicable = typeAdmin?.duplicable !== false;
    const edit = can(EDIT_PATTERN);
    const editPermissions = can(EDIT_PATTERN_PERMISSIONS);
    return {
        open: edit || editPermissions,
        edit,
        editPermissions,
        // a site grant, symmetric with `duplicate` below and with the server's site rule
        delete: !isCore && siteCan(user, app, siteAuthPermissions, DELETE_PATTERN),
        duplicate: !isCore && duplicable && edit && siteCan(user, app, siteAuthPermissions, CREATE_PATTERN),
        // nothing at all: shown locked and counted in the no-access banner
        locked: !PATTERN_ADMIN_PERMISSIONS.some(can),
    };
}

// The permission a Pattern Editor tab needs. Access (`permissions`) is the
// only tab behind edit-pattern-permissions; every other tab, including a
// pattern's own custom `pages`, needs edit-pattern.
export function tabPermission(path) {
    return path === 'permissions' ? EDIT_PATTERN_PERMISSIONS : EDIT_PATTERN;
}
