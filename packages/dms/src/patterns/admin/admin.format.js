import { lazyComponent } from '../../utils/lazyComponent'

import { TenantList } from './components/tenantList'
import { listPatternTypes } from '../registry'
import { PATTERN_ROW_DOMAIN } from '../patternRow.domain'
// The env owns sources and views — see ../dmsEnv.format.js for why they live there.
import { source } from '../dmsEnv.format'

// Code-split: the pattern list renders only on admin pages, but this format is
// imported eagerly (adminConfig builds every site's root dmsConfig). Same
// { EditComp, ViewComp } shape the module default-exports.
// See planning/tasks/completed/bundle-split-initial-graph.md.
const loadPatternList = () => import('./components/patternList')
const PatternList = {
  EditComp: lazyComponent('admin/PatternList.Edit', () => loadPatternList().then(m => ({ default: m.default.EditComp }))),
  ViewComp: lazyComponent('admin/PatternList.View', () => loadPatternList().then(m => ({ default: m.default.ViewComp }))),
}

export const themeFormat = {
  app: 'admin',
  type: 'theme',
  // Auth rules for this row kind (`rules`, keyed by row kind): which permission each write needs,
  // and what earns a read. Collected at registration (deriveAuthRules.js) and stamped onto the
  // pattern / site row; read by dms-server's routes/auth (owners.js, judge.js). Built-in copy for
  // unstamped rows: dms-server/src/routes/auth/rules.js — kept identical by authRules.sync.test.js.
  // Owners are positions on the row's ancestry: `self`, `parent`, `ancestor:<kind>`, `site`, or a
  // list spread in order (rule 2: a rule never names a pattern type). `{ blank: owner }` in a `read`
  // clause says the row is readable when that owner grants nothing.
  rules: { theme: { owner: 'site', ops: { '*': ['manage-themes'] } } },
  attributes: [
    {
      key: "name",
      type: "text"
    },
    {
      key: "theme_id",
      type: "text"
    },
    {
      key: "theme",
      type: "json",
      default: {}
    },
    {
      key: "authPermissions",
      type: "json",
      required: false,
      default: [],
      permissionDomain: [
        { label: 'Manage Themes', value: 'manage-themes', implies: ['read', 'edit'] },
      ],
    }
  ]
}

// A theme draft (agent-themes-from-chat.md, D4): a theme being written over the API, before it is published as a
// plugin release (dms-server plugins/themeRelease.js). `{site}|theme_draft`, one row per draft, judged like a theme
// row (rule 3: themes are the site row's verb), but its reads need the verb too: a draft is work in progress.
export const themeDraftFormat = {
  app: 'admin',
  type: 'theme_draft',
  rules: { theme_draft: { owner: 'site', ops: { read: ['manage-themes'], '*': ['manage-themes'] } } },
  attributes: [
    // the theme's name, and the plugin's when published: lowercase letters, digits and underscores
    { key: 'name', type: 'text' },
    { key: 'theme', type: 'json', default: {} },
    // { "<path>": { content (base64), mime, size, sha256 } }: fonts and raster images the theme names as "./<path>"
    { key: 'files', type: 'json', default: {} },
    {
      key: 'authPermissions', type: 'json', required: false, default: [],
      permissionDomain: [
        { label: 'Manage Themes', value: 'manage-themes', implies: ['read', 'edit'] },
      ],
    },
  ],
}

// Plugins (planning/tasks/current/dms-plugin-system.md, P1). Two row kinds, both under the site row, judged by
// site verbs (rule 3: a site-level verb goes on the site row):
//   plugin             the install record of a plugin, in the root site's app (`<site>|<name>:plugin`): where it
//                      came from and what is installed. Written by the server's installer (P2).
//   plugin_activation  a tenant's choice about one plugin (`<site>|<name>:plugin_activation`): on or off, the
//                      pinned version, its settings. Read by every page of the tenant (what it may use), so its
//                      reads stay open, like a theme's.
export const pluginFormat = {
  app: 'admin',
  type: 'plugin',
  // serverOnly: written by the installer only; the server refuses it on the general write path, to everyone,
  // under every DMS_AUTH_MODE (dms-server routes/auth/index.js)
  rules: { plugin: { owner: 'site', serverOnly: true, ops: { '*': ['install-plugins'] } } },
  attributes: [
    { key: 'name', type: 'text' },
    { key: 'source_url', type: 'text' },
    // [{ version, digest, signer, installed_at, status, error }]
    { key: 'versions', type: 'json', default: [] },
    { key: 'status', type: 'text' },
    {
      key: 'authPermissions', type: 'json', required: false, default: [],
      permissionDomain: [
        { label: 'Install Plugins', value: 'install-plugins', implies: ['read', 'edit'] },
      ],
    },
  ],
}

export const pluginActivationFormat = {
  app: 'admin',
  type: 'plugin_activation',
  rules: { plugin_activation: { owner: 'site', ops: { '*': ['activate-plugins'] } } },
  attributes: [
    { key: 'plugin', type: 'text' },
    { key: 'enabled', type: 'boolean', default: true },
    // the installed version this tenant runs; written empty, the server stores its current version (a version not
    // installed is refused: dms-server plugins/store.js activationWriteCheck); stays empty for a compiled-in plugin
    { key: 'version', type: 'text' },
    // checked against the plugin's settings schema by the server (P1 step 4)
    { key: 'config', type: 'json', default: {} },
    {
      key: 'authPermissions', type: 'json', required: false, default: [],
      permissionDomain: [
        { label: 'Activate Plugins', value: 'activate-plugins', implies: ['read', 'edit'] },
      ],
    },
  ],
}

/**
 * The dmsEnv — the row a SOURCE actually descends from (`{env}|{name}:source`), and therefore the
 * row kind that declares what may be done to sources and views.
 *
 * ⚠ `permissionDomain.self` IS EMPTY ON PURPOSE, AND THAT IS THE DECLARATION. An env grants nothing
 * about itself; it exists to name a place sources live and to carry the vocabulary they are judged
 * against. Nothing in the server knows an env is special — it resolves this level like any other,
 * finds no `self` verbs and no grants, and contributes nothing. Change that decision here, in data,
 * not with a branch in the decider.
 *
 * `create-source` is NOT an exception to that: a verb governing what may be made UNDER the env is a
 * descendants verb by definition, so it sits in the list below and `self` stays empty.
 *
 * `pgEnv` names an EXTERNAL env (`hazmit_dama`, `npmrds2`) when this row represents one. External
 * sources have no DMS row of their own and never will — but their env does, which is what lets both
 * populations share one vocabulary reached the same way.
 *
 * See planning/tasks/current/row-auth-uda-unify-api.md, Phase 1 and Phase 2.
 */
export const dmsEnvFormat = {
  app: 'admin',
  type: 'dmsenv',
  // Auth rules for this row kind (`rules`, keyed by row kind): which permission each write needs,
  // and what earns a read. Collected at registration (deriveAuthRules.js) and stamped onto the
  // pattern / site row; read by dms-server's routes/auth (owners.js, judge.js). Built-in copy for
  // unstamped rows: dms-server/src/routes/auth/rules.js — kept identical by authRules.sync.test.js.
  // Owners are positions on the row's ancestry: `self`, `parent`, `ancestor:<kind>`, `site`, or a
  // list spread in order (rule 2: a rule never names a pattern type). `{ blank: owner }` in a `read`
  // clause says the row is readable when that owner grants nothing.
  // The env holds the grants over its sources (rule 3: a verb is granted on the row that owns its
  // subject). Its managers are whoever may make or remove a source in it; its grants are edited by
  // `edit-source-permissions` held on the env, or site `*`.
  rules: {
    dmsenv: {
      owner: ['site', 'self'],
      ops: {
        create: { owner: 'site', perms: ['create-pattern'] },
        delete: { owner: 'site', perms: ['*'] },
        edit: { byKey: { authPermissions: ['edit-source-permissions'] }, default: ['create-source', 'delete-source'] },
      },
    },
  },
  // Sources (and through them, views) are this env's children — a real child declaration, not the
  // json blob this used to be. `deriveDmsEnvVocabulary` walks this tree for the descendants scope.
  // It also carries their `rules` up to the SITE row, which is where a source's ancestor walk ends
  // now that the datasets pattern is not above it.
  registerFormats: [source],
  attributes: [
    {
      key: "name",
      type: "text",
      required: true
    },
    {
      key: "pgEnv",
      type: "text",
      required: false
    },
    {
      key: "sources",
      type: 'dms-format',
      isArray: true,
      format: 'datasets+source',
    },
    // The env's OWN grants. The domain is empty: see the note above.
    {
      key: "authPermissions",
      type: "json",
      required: false,
      default: {},
      permissionDomain: [],
    }
  ]
}

export const tenant = {
  app: "admin",
  type: "tenant",
  // Auth rules for this row kind (`rules`, keyed by row kind): which permission each write needs,
  // and what earns a read. Collected at registration (deriveAuthRules.js) and stamped onto the
  // pattern / site row; read by dms-server's routes/auth (owners.js, judge.js). Built-in copy for
  // unstamped rows: dms-server/src/routes/auth/rules.js — kept identical by authRules.sync.test.js.
  // Owners are positions on the row's ancestry: `self`, `parent`, `ancestor:<kind>`, `site`, or a
  // list spread in order (rule 2: a rule never names a pattern type). `{ blank: owner }` in a `read`
  // clause says the row is readable when that owner grants nothing.
  rules: { tenant: { owner: 'site', ops: { '*': ['manage-tenants'] } } },
  registerFormats: [],
  attributes: [
    { key: "name", type: "text", required: true },
    { key: "subdomain", type: "text", required: true },
    { key: "app", type: "text", required: true },
    // The tenant's own site type (`dev2` or `dev2:site`), when its site row's instance isn't the hub's.
    // Absent = the hub's instance, as every tenant Admin → Tenants → Add makes. Written by a hub that
    // serves production's sites unchanged (MitigateNY `prod:site`, TransportNY `dev2:site`); read by the
    // tenant load (render/spa/utils/tenantScopedConfig.js).
    { key: "site_type", type: "text", required: false },
    // Domain aliases (tenant-external-domains.md, Phase B): [{ domain, status, added_at, checked_at,
    // verified_at, problem }] and the primary domain ('' = the default <subdomain>.<root>). Written
    // only by dms-server's /domains routes (verification is the server's), read by every host
    // lookup (utils/hostResolver.js setDomainAliases).
    { key: "aliases", type: "json", required: false, default: [] },
    { key: "primary", type: "text", required: false },
    // Root-domain signup (tenant-signup-production-readiness.md, "Welcome email"): the signup page writes
    // email_verified: false; dms-server's /tenants/welcome stamps welcome_sent_at and /tenants/verify sets
    // email_verified: true + email_verified_at (routes/tenants/welcome.js). Absent = made before this: not flagged.
    { key: "email_verified", type: "boolean", required: false },
    { key: "email_verified_at", type: "text", required: false },
    { key: "welcome_sent_at", type: "text", required: false },
    {
      key: "authPermissions",
      type: "json",
      required: false,
      default: [],
      permissionDomain: [
        { label: 'Manage Tenants', value: 'manage-tenants', implies: ['read', 'edit'] },
      ],
    }
  ]
}

export const pattern = {
  app: "admin",
  type: "pattern",
  // Auth rules for this row kind (`rules`, keyed by row kind): which permission each write needs,
  // and what earns a read. Collected at registration (deriveAuthRules.js) and stamped onto the
  // pattern / site row; read by dms-server's routes/auth (owners.js, judge.js). Built-in copy for
  // unstamped rows: dms-server/src/routes/auth/rules.js — kept identical by authRules.sync.test.js.
  // Owners are positions on the row's ancestry: `self`, `parent`, `ancestor:<kind>`, `site`, or a
  // list spread in order (rule 2: a rule never names a pattern type). `{ blank: owner }` in a `read`
  // clause says the row is readable when that owner grants nothing.
  rules: {
    pattern: {
      owner: 'self',
      // `reach.override: false` is refused on a pattern row: it would lock the site's admins out
      adminAlways: true,
      escape: { owner: 'site', perms: ['*'] },   // site * may do anything to any pattern
      // a pattern with no grants is open to whoever may see the pattern list (the site's own admin and
      // auth rows included: their site-level grants live on the site row, so they are blank)
      ifOwnerBlank: { owner: 'site', perms: ['view-pattern-list'] },
      ops: {
        // `view-page` is accepted beside `view-pattern` while stored grants are backfilled: flat
        // grants on page patterns hold `view-page`, and that is what earns the pattern-row read today.
        read: { anyOf: [{ blank: true }, { perms: ['view-pattern', 'view-page', 'edit-pattern', 'edit-pattern-permissions'] }] },
        create: { owner: 'site', perms: ['create-pattern'] },
        delete: ['delete-pattern'],
        // `authPermissions` is declared on `edit-pattern-permissions` itself
        // (patternRow.domain.js `fields`) — see the site row's note above.
        edit: {
          default: ['edit-pattern'],
        },
      },
      noChange: ['edit-pattern', 'edit-pattern-permissions'],
    },
  },
  registerFormats: [],
  attributes: [
      // we need a type for this?
    { key: "pattern_type",
      type: "select",
      required: true,
      default: "page",
      // the registered pattern types (patterns/registry.js), read when the
      // format is used — a host app's types register after this module loads
      get options() {
        return listPatternTypes()
          .filter(d => d.admin?.addable)
          .map(d => ({ value: d.name, label: d.label || d.name }))
      },
    },
    // doc_type: uuid string to identify pattern entries in db
    { key: "name",
      placeholder: 'Name',
      type: "text",
      required: true
    },
    { key: "base_url",
      placeholder: 'Base URL',
      type: "text",
      required: true
    },
    { key: "subdomain",
      placeholder: 'Subdomain',
      type: "text",
      required: true
    },
    // Additional {subdomain, base_url} mounts beyond the primary pair above —
    // the same pattern served at more than one location (see
    // planning/tasks/current/pattern-multi-location-mounts.md). Optional and
    // additive: absent/empty keeps single-mount behavior.
    { key: "locations",
      type: "json",
      required: false,
      default: [],
    },
    // Subdomains this pattern USED to answer on and no longer mounts. They
    // redirect to the pattern's primary base_url on the root domain instead of
    // 404ing, so old bookmarks survive a move onto a path
    // (utils/retiredSubdomain.js). Optional; absent/empty = no redirects.
    { key: "retired_subdomains",
      type: "json",
      required: false,
      default: [],
    },
    { key: "html_title",
      placeholder: 'Browser tab title (defaults to pattern name)',
      type: "text",
      required: false
    },
    { key: "preload_data",
      type: "boolean",
      required: false,
      default: false,
    },
    {
      key: "filters",
      type: "json",
      required: false,
      default: [],
    },
    {
      key: "authPermissions",
      type: "json",
      required: false,
      default: [],
      // THE SHARED PATTERN-ROW DOMAIN. Every pattern row of every type is an
      // `admin+pattern` row, so this one list is the `self` scope for all seven
      // pattern types — which is why five of the seven hand-written
      // *.authVocabulary.js files carried an identical `self` bucket. A type
      // adds to it only through its own pattern-instance format (datasets'
      // `form-manager`). See deriveAuthVocabulary.js and
      // planning/tasks/current/permission-domain-single-source.md.
      //
      // `view-pattern` replaces `view-page` here. One string used to mean "view
      // a page" on page patterns and "read the pattern row" everywhere else;
      // kindReadAuth.js accepts BOTH while stored grants are backfilled.
      // `delete-pattern` is NOT here — deleting a pattern is a site operation
      // and lives on the site format below (owner, 2026-10-30).
      permissionDomain: PATTERN_ROW_DOMAIN,
    },
    { key: 'config',
      placeholder: 'please select a type',
      type: 'config'
    },
    { key: "description",
      placeholder: 'Description',
      type: "lexical",
      required: true
    },
    { key: "categories",
      placeholder: 'Categories',
      type: "text",
      required: true
    },
    { key: 'theme',
      placeholder: '',
      type: 'config'
    }
  ]
}

const patternAdminFormat = {
  app: "admin",
  type: "site",
  // Auth rules for this row kind (`rules`, keyed by row kind): which permission each write needs,
  // and what earns a read. Collected at registration (deriveAuthRules.js) and stamped onto the
  // pattern / site row; read by dms-server's routes/auth (owners.js, judge.js). Built-in copy for
  // unstamped rows: dms-server/src/routes/auth/rules.js — kept identical by authRules.sync.test.js.
  // Owners are positions on the row's ancestry: `self`, `parent`, `ancestor:<kind>`, `site`, or a
  // list spread in order (rule 2: a rule never names a pattern type). `{ blank: owner }` in a `read`
  // clause says the row is readable when that owner grants nothing.
  rules: {
    site: {
      owner: 'site',
      // `reach.override: false` is refused on the site row: it would lock the site's admins out
      adminAlways: true,
      ops: {
        create: ['*'],
        delete: ['*'],
        edit: {
          byKey: {
            // `patterns`, `theme_refs` and `tenants` are DECLARED ON THE VERBS (the `fields` on
            // this format's permissionDomain entries), read through `verbsForFields` by both
            // implementations. An env is made where a pattern is made: whoever may create a
            // pattern may add one to the site's list.
            dms_envs: ['create-pattern'],
          },
          default: ['*'],
        },
      },
    },
  },
  registerFormats: [pattern, tenant, themeFormat, themeDraftFormat, dmsEnvFormat, pluginFormat, pluginActivationFormat],
  attributes: [

    // if is generated by template or is template -99
    {
      key: 'site_name',
      placeholder: 'Site Name',
      type: "text",
      hidden: true
    },
    // The site's icon, app name and colours: { name, short_name, theme_color, background_color,
    // icon: { version } }. Written only by dms-server's app-settings routes, which also draw the icon
    // set; edited on the tenant settings page (components/appSettingsCard.jsx; site-app-settings-pwa.md).
    {
      key: 'app_settings',
      type: 'json',
      hidden: true
    },
    //content
    {
      key: 'patterns',
      type: 'dms-format',
      isArray: true,
      format: 'admin+pattern',
      DisplayComp: PatternList
    },
    {
      key: 'tenants',
      type: 'dms-format',
      isArray: true,
      format: 'admin+tenant',
      DisplayComp: TenantList
    },
    // NOTE: there is no `themes` attribute. Site rows created before the
    // ref-based theme model still carry a `data.themes` array holding every
    // theme's full JSON inline (470 kB on mitigat-ny-prod, 444 kB on avail),
    // but nothing reads it — `theme_refs` below is the live model, and both the
    // renderer (render/spa/utils.js) and the admin theme pages resolve themes
    // through that. Declaring it here only round-tripped half a megabyte of
    // dead weight through every site save. See
    // planning/tasks/current/site-bootstrap-payload-and-pattern-lookup.md.
    {
      key: 'theme_refs',
      type: 'dms-format',
      isArray: true,
      format: 'admin+theme'
    },
    // The site's plugin activations (plugin_activation rows, dms-plugin-system.md): which plugins this site
    // has switched on or off. The site load fetches only `plugin` and `enabled` of each (dmsSiteFactory), in the
    // same request as the other refs; a site with none fetches nothing.
    {
      key: 'plugin_activations',
      type: 'dms-format',
      isArray: true,
      format: 'admin+plugin_activation'
    },
    {
      key: 'dms_envs',
      type: 'dms-format',
      isArray: true,
      format: 'admin+dmsenv'
    },
    // THE SITE-LEVEL DOMAIN. These verbs govern rows registered UNDER the site —
    // patterns, themes, tenants, dmsEnvs — so they derive as the admin pattern's
    // `descendants` with no special case. `manage-themes` and `manage-tenants`
    // live on the formats they describe (themeFormat, tenant); what is left here
    // is what governs pattern rows collectively.
    //
    // `delete-pattern` sits here rather than on the pattern row (owner,
    // 2026-10-30: deleting a pattern is a site operation, offered by admin and
    // no other type). dataAuth.js's site `SITE_KEYS.patterns` already pairs it
    // with `create-pattern`; its pattern-row branch is corrected to match.
    {
      key: "authPermissions",
      type: "json",
      required: false,
      default: [],
      permissionDomain: [
        // `fields`: which attributes each verb governs — see page.format.js for the full note.
        // `manage-themes` and `manage-tenants` are declared on the theme and tenant formats too,
        // where they govern those ROWS. Here they claim the SITE's own attributes: the list of
        // themes a site uses and the list of tenants it has. Same verb, two scopes, one meaning.
        { label: '*',                 value: '*' },
        { label: 'View Pattern List', value: 'view-pattern-list', implies: ['read'] },
        { label: 'Create Pattern',    value: 'create-pattern',    implies: ['read', 'create'], fields: ['patterns'] },
        { label: 'Delete Pattern',    value: 'delete-pattern',    implies: ['read', 'delete'], fields: ['patterns'] },
        { label: 'Manage Themes',     value: 'manage-themes',     implies: ['read', 'edit'], fields: ['theme_refs'] },
        { label: 'Manage Tenants',    value: 'manage-tenants',    implies: ['read', 'edit'], fields: ['tenants'] },
        // Plugins (dms-plugin-system.md, D7): installing one server-wide (on the root site's row), and switching
        // one on or off for this site (each tenant's row). Grantable to anyone, held mostly by hub staff.
        // `install-plugins` governs plugin rows only; `activate-plugins` also the site's list of activations.
        { label: 'Install Plugins',   value: 'install-plugins',   implies: [] },
        { label: 'Activate Plugins',  value: 'activate-plugins',  implies: ['read', 'edit'], fields: ['plugin_activations'] },
        // A tenant's domain aliases (tenant hub). They live on the hub's tenant row, which a tenant
        // admin can't write, so dms-server's /domains routes check this verb on the TENANT's site
        // row and write the hub row themselves. No fields: nothing on this site row changes.
        { label: 'Manage Domains',    value: 'manage-domains',    implies: [] },
        // The Storage pages: see what the site's rows take up and delete the ones nothing can reach
        // (dms-server routes/dms/storageHttp.js). The rows are unreachable, so no field changes here.
        { label: 'Manage Storage',    value: 'manage-storage',    implies: [] },
        // The auth verbs. Users and groups are not DMS rows, so the verbs over them are SITE verbs
        // (rule 3), judged on the site row by dms-server's auth handlers (auth/utils/permissions.js).
        // They were on the auth pattern row until 2026-11-05 (scripts/sweep-site-grants.js moves them).
        { label: 'Manage Users',      value: 'auth-users',        implies: [], bucket: 'manage' },
        { label: 'Manage Groups',     value: 'auth-groups',       implies: [], bucket: 'manage' },
        { label: 'View As User',      value: 'view-as',           implies: [] },
        // An account with a password someone else knows. Each its own verb, and `auth-users` implies
        // neither: widening it would widen every grant already made. Judged with no blank-row pass
        // (dms-server auth/utils/permissions.js holdsOnSite).
        { label: 'Create Users',      value: 'create-user',       implies: [], bucket: 'manage' },
        { label: 'Set Passwords',     value: 'set-user-password', implies: [], bucket: 'manage' },
        // The auth pattern's all-sites pages and the routes over every site's accounts. `explicit`: held
        // only by a person the grants name (never `*`, `<app> Admin` or a group), and given only by
        // someone who holds it; the first holder is named on the server (dms-server
        // scripts/grant-all-sites.js, routes/auth/grants.js EXPLICIT_VERBS).
        { label: 'All Sites',         value: 'all-sites',         implies: [], bucket: 'manage', explicit: true },
      ],
    }
  ]
}



export default patternAdminFormat
