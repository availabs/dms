/* global process */
import { withPluginThemes, pluginDataTypes, activationsOf, isPatternTypeActive } from '../../../plugins/registries'
import React from 'react'
import { cloneDeep, get } from "lodash-es"
import { useFalcor } from "@availabs/avl-falcor"
import { withAuth,  dmsPageFactory } from '../../../'
import { parseIfJSON } from '../../../patterns/page/pages/_utils';
import { resolveSubdomainAuthPermissions, hasAuthGrants } from '../../../dms-manager/auth/permissions';
import { PatternAuthContext } from '../../../utils/patternAuthContext';
import { getInstance } from '../../../utils/type-utils';
import { collectSiteRootPaths } from '../../../utils/mountPath';
import { getPatternMounts, mountsForSubdomain } from '../../../utils/patternMounts';
import { getDefaultUserMenuItems, withUserMenuThemes, withPatternMenuPrecedence, patternOwnMenuItems } from '../../../utils/userMenus';
import { buildRetiredSubdomainMap, applyRetiredSubdomainRedirect } from '../../../utils/retiredSubdomain';
import { resolveHost, legacySplit } from '../../../utils/hostResolver';
import '../../../patterns'
import { getPatternType, listPatternTypes } from '../../../patterns/registry'
import { updateAttributes, updateRegisteredFormats } from "../../../dms-manager/_utils";
import RootErrorBoundary from './RootErrorBoundary'
import PatternTitle from './PatternTitle'
import PatternColorScheme, { getPatternColorScheme } from './PatternColorScheme'


// The host's subdomain label, lowercased, or false: single depth, 2 labels on *.localhost and in
// development, 3 elsewhere, none on a bare IPv4 host (utils/hostResolver.js legacySplit, the one copy).
export const getSubdomain = (host) =>
    legacySplit(host, { anyHostTwoLabels: process.env.NODE_ENV === "development" }).label.toLowerCase() || false

// With a root domain set (utils/hostResolver.js; only the tenant hub sets one) a host
// reads as a tenant plus a pattern subdomain (`albany.mny.<root>` → 'mny' / 'albany').
// Without one both are getSubdomain(host), as before.
export const getTenantSubdomain = (host) => {
    const r = resolveHost(host)
    return r ? (r.tenant || false) : getSubdomain(host)
}
export const getPatternSubdomain = (host) => {
    const r = resolveHost(host)
    return r ? (r.patternSubdomain || false) : getSubdomain(host)
}

function resolveSubdomainFilters(rawFilters, subdomain) {
    const parsed = parseIfJSON(rawFilters, []);
    if (Array.isArray(parsed)) return parsed;               // old format
    return parsed[subdomain] || parsed['*'] || [];          // new format
}

// resolveSubdomainAuthPermissions / hasAuthGrants live in dms-manager/auth/permissions.js (a
// leaf module, so dms-manager/auth/admin.js can use them without an
// import cycle back through this file); re-exported for existing importers.
export { resolveSubdomainAuthPermissions, hasAuthGrants };

// Whether a pattern selects a theme (same selection paths as getPatternTheme)
// or carries admin-only theme overrides.
export function hasThemeSelection(pattern) {
    const theme = parseIfJSON(pattern?.theme, pattern?.theme);
    return Boolean(theme?.selectedTheme || theme?.settings?.theme?.theme || theme?.admin);
}

// The site's saved admin pattern row. A site should have at most one; if two
// admins' first-load backfills raced and both wrote one, every client settles
// on the lowest id so they all agree on which row is live.
export function pickAdminPattern(patterns = []) {
    const admins = (patterns || []).filter(p => p?.pattern_type === 'admin');
    if (admins.length < 2) return admins[0];
    return [...admins].sort((a, b) => (+a.id || Infinity) - (+b.id || Infinity))[0];
}

//console.log('hola', pageConfig)

/**
 * Distinct theme names actually referenced by a site's pattern rows. The
 * admin pages and the auth manage pages need nothing extra: they render the
 * library's own baked-in defaultTheme plus the auth pattern's theme's `admin`
 * key (getAdminTheme), and the auth pattern's theme is already collected
 * here like any other pattern's. Used to resolve only the theme(s) a site needs instead of
 * loading every theme in the registry. See planning/shared/bundle-size-log.md.
 */
export function collectThemeNames(siteData) {
    const patterns = (siteData || []).reduce((acc, row) => [...acc, ...(row?.patterns || [])], []);
    const names = new Set();
    patterns.forEach(p => {
        if (p?.theme?.selectedTheme) names.add(p.theme.selectedTheme);
        // Legacy pre-v0 selection path. getPatternTheme() honours it, so anything
        // that pre-resolves themes by name has to see it too — two dms_avail
        // patterns select their DB theme (`mny-admin-db`) only this way, and
        // missing it silently default-themes them.
        if (p?.theme?.settings?.theme?.theme) names.add(p.theme.settings.theme.theme);
    });
    return [...names];
}

/**
 * DB-authored themes (`data_manager`-free: they're `:theme` DMS rows listed in
 * the site row's `theme_refs`) for the names a site actually selects.
 *
 * The site load asks for `theme_refs` with a name-only projection (see
 * dmsSiteFactory), because a theme row's `data` is 100-300 kB and a site has
 * several: MitigateNY was shipping 832 kB of theme rows per page load and
 * selecting NONE of them (its patterns all name code themes — mnyv1 /
 * mny_admin / default). So fetch the full row only for a name some pattern
 * selects: zero rows on MitigateNY and npmrdsv5, one on dms_asm ("b3 Theme")
 * and dms_avail (`mny-admin-db`).
 *
 * Refs that already carry their `theme` content (SSR hydration, or any caller
 * still loading the site with full expansion) are used as-is, no fetch.
 */
async function resolveDbThemes(siteData, names, { falcor, app } = {}) {
    const refs = (siteData || []).reduce((acc, row) => [...acc, ...(row?.theme_refs || [])], []);
    if (!refs.length) return {};

    const wanted = new Set(names);
    const out = {};
    const toFetch = [];
    for (const ref of refs) {
        if (!ref?.name || !wanted.has(ref.name)) continue;
        const already = parseIfJSON(ref.theme);
        if (already) out[ref.name] = already;
        else if (ref.id != null) toFetch.push(ref);
    }
    if (!toFetch.length || !falcor || !app) return out;

    const res = await falcor.get(['dms', 'data', app, 'byId', toFetch.map(r => r.id), ['data']]);
    for (const ref of toFetch) {
        const data = get(res, ['json', 'dms', 'data', app, 'byId', ref.id, 'data']);
        const theme = parseIfJSON(data?.theme);
        if (theme) out[ref.name] = theme;
    }
    return out;
}

/**
 * Resolves `themesConfig` into a plain { name: themeObject } map ready for
 * pattern2routes. `themesConfig` is either already a plain object (legacy
 * callers, or an already-resolved SSR-hydration value) or the lazy loader
 * function exported by src/themes/index.js, in which case only the theme
 * names collectThemeNames finds in siteData are dynamically imported.
 *
 * `opts.falcor` + `opts.app` additionally resolve DB-authored themes by name
 * (see resolveDbThemes); without them only already-expanded refs are used, so
 * callers that don't pass them behave exactly as before.
 */
export async function resolveThemes(themesConfig, siteData, opts = {}) {
    const names = collectThemeNames(siteData);
    // a loader also finds the themes plugins register (plugins/index.js), behind the app's own
    // A plain map (the starter's src/themes.js) gets the plugin themes it doesn't have too: a theme published from a
    // draft (dms-server plugins/themeRelease.js) is a plugin theme, and a starter app passes a map.
    const codeThemes = typeof themesConfig === 'function'
        ? await withPluginThemes(themesConfig)(names)
        : await withPluginThemes(async (wanted) => Object.fromEntries(wanted.filter(n => themesConfig?.[n]).map(n => [n, themesConfig[n]])))(names)
            .then(found => ({ ...(themesConfig || { default: {} }), ...found }));
    const dbThemes = await resolveDbThemes(siteData, names, opts);
    // DB themes win on a name collision — same precedence pattern2routes has
    // always applied when it merged fully-expanded theme_refs.
    const resolved = Object.keys(dbThemes).length ? { ...codeThemes, ...dbThemes } : codeThemes;
    const preview = await resolveThemePreview(siteData, opts);
    return preview ? { ...resolved, [preview.name]: preview.theme } : resolved;
}

/**
 * The theme preview asked for in the address, or null: `?theme_preview=<draft id>` (and optionally
 * `&theme_preview_pattern=<pattern id>`). Browser only. agent-themes-from-chat.md, P4.
 */
export function themePreviewOf(search = typeof window !== 'undefined' ? window.location.search : '') {
    let params;
    try { params = new URLSearchParams(search || ''); } catch { return null; }
    const draft = Number(params.get('theme_preview'));
    if (!Number.isInteger(draft) || draft <= 0) return null;
    const pattern = params.get('theme_preview_pattern');
    return { draft, pattern: pattern ? String(pattern) : null };
}

/**
 * A theme draft shown in place of the published theme (`{site}|theme_draft` rows, dms-server plugins/themeRelease.js):
 * the draft is read as the signed-in user, so only a holder of `manage-themes` gets one (the row's read rule); anyone
 * else gets the site as it is. The draft's theme replaces the theme of its own name for this page load, and the
 * pattern named by `theme_preview_pattern` selects it. The draft's own files ("./<path>") aren't served until it is
 * published, so its fonts and images don't show in a preview. Returns { name, theme } or null.
 */
async function resolveThemePreview(siteData, { falcor, app } = {}) {
    const ask = themePreviewOf();
    if (!ask || !falcor || !app) return null;
    let data;
    try {
        const res = await falcor.get(['dms', 'data', app, 'byId', ask.draft, ['data']]);
        data = parseIfJSON(get(res, ['json', 'dms', 'data', app, 'byId', ask.draft, 'data']));
    } catch { return null; }
    const theme = parseIfJSON(data?.theme);
    if (!data?.name || !theme || typeof theme !== 'object') return null;
    if (ask.pattern) {
        for (const row of siteData || []) {
            for (const p of row?.patterns || []) {
                if (String(p?.id) !== ask.pattern) continue;
                // the site data this load builds routes from, so the pattern selects the draft for this page load only
                p.theme = { ...(parseIfJSON(p.theme) || {}), selectedTheme: data.name };
            }
        }
    }
    return { name: data.name, theme };
}

// A row whose pattern_type nothing registered (e.g. an app pattern the host
// app didn't register) is skipped — say so once per type in development.
const warnedPatternTypes = new Set()
function warnUnregisteredPatternType(patternType) {
    if (process.env.NODE_ENV === 'production' || warnedPatternTypes.has(patternType)) return
    warnedPatternTypes.add(patternType)
    console.warn(`pattern2routes: no pattern type "${patternType}" is registered; its patterns are not routed`)
}

export function pattern2routes (siteData, props) {
    let {
        dmsConfig,
        adminPath = '/list',
        authPath,
        authWrapper = withAuth,
        themes = { default: {} },
        adminThemesLoader = null,
        pgEnvs = [],
        API_HOST = 'https://graph.availabs.org',
        DAMA_HOST = 'https://graph.availabs.org',
        damaBaseUrl,
        PROJECT_NAME,
        damaDataTypes,
        isMultiTenant = false,
        host = typeof window !== 'undefined' ? window.location.host : 'localhost',
        // SSR only: an array threaded from route building (render/ssr2/handler.jsx)
        // that each pattern's getPatternTheme() call collects its theme's font/CSS
        // HTML into, since document.head isn't available server-side. See
        // ui/useTheme.js's loadThemeFonts and planning/tasks/current/ssr-runtime-theme-css-fouc.md.
        ssrCollect,
    } = props


    let SUBDOMAIN = getPatternSubdomain(host)
    // for weird double subdomain tld
    SUBDOMAIN = ['www', 'hazardmitigation'].includes(SUBDOMAIN) ? '' : SUBDOMAIN;
    // The tenant this host belongs to ('' on the platform root). The same value as
    // SUBDOMAIN unless a root domain is set (utils/hostResolver.js).
    let TENANT_SUBDOMAIN = getTenantSubdomain(host)
    TENANT_SUBDOMAIN = ['www', 'hazardmitigation'].includes(TENANT_SUBDOMAIN) ? '' : TENANT_SUBDOMAIN;

    // Fully-expanded theme refs only. The site load now asks for `theme_refs`
    // with a name-only projection and resolveThemes() fetches the selected
    // theme's content into `themes` — a name-only ref here carries no `theme`,
    // and writing `{[name]: undefined}` into the registry would SHADOW the
    // resolved entry and silently default-theme the pattern that selected it.
    const dbThemes = (siteData?.[0]?.theme_refs || [])
      .reduce((out,theme) => {
          const parsed = parseIfJSON(theme.theme)
          if (parsed) out[theme.name] = parsed
          return out
      }, {})
    //console.log('patterns2routes',dbThemes)

    themes = themes?.default ? { ...themes, ...dbThemes } : { ...themes, ...dbThemes, default: {} }

    // Let each registered pattern type pick up the code the site's themes ship
    // for it under its theme key (registerFromTheme). Every loaded theme, not
    // just one pattern's: those registries are site-wide.
    const themeHooks = listPatternTypes().map(d => d.registerFromTheme).filter(Boolean);
    Object.values(themes).forEach(theme => themeHooks.forEach(hook => hook(theme)));
    // console.log('dmsSiteFactory themes', themes)

    let dmsConfigUpdated = cloneDeep(dmsConfig);
    const siteType = dmsConfig?.format?.type || dmsConfig.type;
    const siteInstance = getInstance(siteType) || siteType;
    dmsConfigUpdated.registerFormats = updateRegisteredFormats(dmsConfigUpdated.registerFormats, dmsConfig.app, siteInstance)
    dmsConfigUpdated.attributes = updateAttributes(dmsConfigUpdated.attributes, dmsConfig.app, siteInstance)

    // console.log('dmsConfigUpdated', dmsConfigUpdated)
    const authPattern = siteData
      .reduce((acc, curr) => [...acc, ...(curr?.patterns || [])], [])
      .find(p => p.pattern_type === 'auth');

    const authBaseUrl = authPath
      || (authPattern?.base_url ? `/${authPattern.base_url.replace(/^\/|\/$/g, '')}` : '/auth');

    // The site's saved admin pattern row (`{instance}|admin:pattern`), if it
    // has one — see planning/tasks/current/admin-pattern-data-row.md. It only
    // overrides what it actually sets; every empty field falls back to what
    // the in-code admin pattern below has always used, so a site with no row
    // (or a freshly backfilled, empty one) routes exactly as before.
    const sitePatterns = siteData.reduce((acc, curr) => [...acc, ...(curr?.patterns || [])], []);
    const savedAdminPattern = pickAdminPattern(sitePatterns);
    // The site's default user menu (the admin row's `user_menus`) becomes every
    // theme's authMenu, so all patterns show it whichever theme they select. No
    // saved menu → `themes` is untouched. See utils/userMenus.js.
    // A pattern's own menu still wins over it (withPatternMenuPrecedence, below).
    const siteUserMenu = getDefaultUserMenuItems(savedAdminPattern);
    themes = withUserMenuThemes(themes, siteUserMenu);
    // Who the Default menu reaches, for the Pattern Editor's User Menu tab.
    const menuPatterns = sitePatterns.filter(p => p?.pattern_type && p.pattern_type !== 'admin' && p.id !== 'no-access');
    const userMenuUsage = {
        total: menuPatterns.length,
        own: menuPatterns.filter(p => patternOwnMenuItems(p)).map(p => ({ id: `${p.id}`, name: p.name || `${p.id}` })),
    };
    if (savedAdminPattern?.base_url) {
        adminPath = `/${`${savedAdminPattern.base_url}`.replace(/^\/+|\/+$/g, '')}`;
    }
    // Site-level access is the SITE ROW's grants (rule 3: a verb is granted on the row that owns its
    // subject). The admin pattern's Access tab edits them (patternEditor/default/permissionsEditor.jsx);
    // nothing falls back to a pattern row any more.
    const siteRow = siteData?.[0] || {};

    let AdminPattern = {
      app: dmsConfigUpdated?.format?.app || dmsConfigUpdated.app,
      type: siteType,
      doc_type: siteInstance,
      siteType: siteInstance,
      base_url: adminPath,
      //format: pattern?.config,
      pattern: {},
      pattern_type: 'admin',
      subdomain: savedAdminPattern?.subdomain || "*",
      authPermissions: siteRow.authPermissions || "{}",
      theme: themes['default'],
      themes,
      // Only an explicit html_title — not `name` — so admin pages keep no tab
      // title of their own unless an author sets one (as before the row existed).
      ...(savedAdminPattern?.html_title ? { html_title: savedAdminPattern.html_title } : {}),
    }
    // Admin chrome (logo, admin.* overrides) — the admin row's theme once it
    // selects one, the auth pattern's until then (getAdminTheme).
    const adminThemeSource = hasThemeSelection(savedAdminPattern) ? savedAdminPattern : authPattern;
    // Resolved site-level grants for the admin chrome of OTHER patterns' pages (the auth manage
    // pages' Sites/Themes/Users/Groups links). See dms-manager/auth/admin.js.
    const adminAuthPermissions = resolveSubdomainAuthPermissions(AdminPattern.authPermissions, SUBDOMAIN || '');
  const patterns = [
    AdminPattern,
    // saved admin rows are folded into AdminPattern above, never routed themselves
    ...sitePatterns.filter(p => p?.pattern_type !== 'admin')
  ];

    // The patterns whose rows are internal datasources (the page source pickers):
    // every registered type that declares `providesDatasources`.
    const datasetPatterns = patterns.filter(p => getPatternType(p.pattern_type)?.providesDatasources);

    // Every pattern mount's first path segment (`/auth`, `/datasources`, `/docs`,
    // `/list`, …), across ALL subdomains — the set a site-absolute authored link is
    // allowed to point at without picking up the current mount's prefix. Derived
    // from the same mount list the router registers, so it can't drift from the
    // live route table. See utils/mountPath.js.
    const siteRootPaths = collectSiteRootPaths(
        patterns
          .filter(p => p?.pattern_type)
          .flatMap(p => getPatternMounts(p).map(m => m.base_url))
    );

    // Retired subdomains — a pattern that has moved to a path on the root domain
    // can list the hosts it used to answer on, and they bounce to the new location
    // instead of 404ing. Hosting-level 301s stay the primary mechanism (faster, and
    // they work without loading the bundle); this is the environment-portable
    // backstop that also covers local development. A subdomain some pattern STILL
    // mounts is never redirected — the live route wins, so a half-applied cutover
    // degrades to "the old URL keeps working". See utils/retiredSubdomain.js.
    const livePatternSubdomains = new Set(
        patterns
          .filter(p => p?.pattern_type)
          .flatMap(p => getPatternMounts(p).map(m => `${m.subdomain || ''}`.toLowerCase()))
          .filter(Boolean)
    );
    const retiredSubdomainMap = buildRetiredSubdomainMap(
        patterns.filter(p => p?.pattern_type),
        (sub) => livePatternSubdomains.has(sub)
    );
    if (applyRetiredSubdomainRedirect({
        retiredMap: retiredSubdomainMap, siteRootPaths, subdomain: getPatternSubdomain(host),
    })) return [];

    const app = dmsConfigUpdated?.format?.app || dmsConfigUpdated.app;

    // Extract dmsEnv rows from site data (loaded via dms-format attribute)
    const dmsEnvs = siteData
      .reduce((acc, curr) => [...acc, ...(curr?.dms_envs || [])], []);

    // Index dmsEnvs by ID for fast lookup
    const dmsEnvById = {};
    for (const env of dmsEnvs) {
      if (env.id) dmsEnvById[env.id] = env;
    }

    // The site's pgEnvs are its env rows that name one, in `dms_envs` order (pgenv-config-on-the-site-row.md,
    // Phase 1): what a hub tenant attached, which the build's list (the `pgEnvs` prop, VITE_DMS_PG_ENVS) can't
    // know. A site that lists none keeps the prop. The first is the `pgEnv` every pattern gets.
    const attachedPgEnvs = [...new Set(dmsEnvs.map(env => env?.pgEnv).filter(Boolean))];
    if (attachedPgEnvs.length) pgEnvs = attachedPgEnvs;

    // Source links (Attribution, "view source") need a mount that serves
    // source/:id and internal_source/:id — only the `datasets` pattern type does.
    const datasetsMount = (p) => {
      const trimmed = (p?.base_url || '').replace(/^\/|\/$/g, '');
      return trimmed ? `/${trimmed}` : '';
    };
    const firstDatasetsPattern = datasetPatterns.find(p => p.pattern_type === 'datasets');

    // Build per-pattern datasources based on dmsEnvId (or fall back to legacy)
    function buildDatasources(pattern) {
      const external = (pgEnvs || []).map(env => ({
        type: 'external',
        env,
        baseUrl: damaBaseUrl || datasetsMount(firstDatasetsPattern),
        label: 'external',
        srcAttributes: ['name', 'metadata'],
        viewAttributes: ['version', '_modified_timestamp'],
      }));

      // If pattern has dmsEnvId, use that dmsEnv's sources to find which
      // dataset patterns own those sources. Otherwise fall back to all datasetPatterns.
      const dmsEnvId = pattern?.dmsEnvId;
      const dmsEnv = dmsEnvId ? dmsEnvById[dmsEnvId] : null;

      // Build one internal datasource per UNIQUE source-set. Sources live on
      // dmsEnv rows; the server resolves env→pattern→pattern.dmsEnvId→sources.
      // If two datasetPatterns share a dmsEnvId, both produce envs that
      // surface the same sources, so the picker would show every source
      // twice. Dedupe by dmsEnvId to make each unique source-set queryable
      // exactly once. Patterns with no dmsEnvId (legacy "sources on pattern"
      // model) each remain unique entry points.
      const internal = [];
      const seenDmsEnvIds = new Set();
      for (const dsPattern of datasetPatterns) {
        const dsDmsEnvId = dsPattern.dmsEnvId;
        if (dsDmsEnvId) {
          if (seenDmsEnvIds.has(dsDmsEnvId)) continue;
          seenDmsEnvIds.add(dsDmsEnvId);
        }
        // Link through the datasets pattern sharing this dmsEnv. The env key itself
        // is left as-is since sections persist it as srcEnv.
        const linkPattern = dsPattern.pattern_type === 'datasets' ? dsPattern
            : datasetPatterns.find(p => p.pattern_type === 'datasets' && dsDmsEnvId && p.dmsEnvId === dsDmsEnvId)
            || firstDatasetsPattern;
        internal.push({
          type: 'internal',
          env: `${app}+${getInstance(dsPattern.type) || dsPattern.doc_type}`,
          baseUrl: datasetsMount(linkPattern),
          label: 'managed',
          isDms: true,
          // `metadata` for the source's Editable flag (dataWrapper/useDataSource.js toSource)
          srcAttributes: ['app', 'name', 'config', 'default_columns', 'metadata'],
          viewAttributes: ['name', 'updated_at'],
          pattern: dsPattern,
        });
      }

      return [...external, ...internal];
    }

    // Build global datasources (used when no per-pattern override)
    const datasources = buildDatasources(null);

    // console.log('dmssite factory, datasources', datasources)

    // the site's plugin activations (plugins/registries.js): a pattern of a plugin the site has switched off (or
    // never switched on, for an opt-in plugin) gets no routes; its data-type pages aren't offered
    const pluginActivations = activationsOf(siteData?.[0]);

    return [
        ...patterns
          .filter(pattern => pattern?.pattern_type)
          .reduce((acc, pattern) => {

            if (!isPatternTypeActive(pattern.pattern_type, pluginActivations)) return acc;
            const c = getPatternType(pattern.pattern_type)?.siteConfig;
            if(!c) {
                warnUnregisteredPatternType(pattern.pattern_type);
                return acc;
            }
            // One route set per matching MOUNT (primary + `locations`), each with its navPrefix
            // (utils/patternMounts.js, shared with the pages that need to know where a pattern lives).
            const mounts = mountsForSubdomain(pattern, SUBDOMAIN);
            for (const mount of mounts)
            acc.push(
              ...c.map(config => {
                  const authPermissions = resolveSubdomainAuthPermissions(pattern?.authPermissions, SUBDOMAIN || '');
                  const resolvedFilters = resolveSubdomainFilters(pattern?.filters, SUBDOMAIN || '');
                // Build per-pattern datasources if pattern has dmsEnvId
                const patternDatasources = buildDatasources(pattern);

                const configObj = config({
                    app: dmsConfigUpdated?.format?.app || dmsConfigUpdated.app,
                    // content identity stays PRIMARY-derived — every mount serves the same pages
                    type: getInstance(pattern.type) || pattern.doc_type || pattern?.base_url?.replace(/\//g, ''),
                    siteType: siteInstance,
                    baseUrl: `/${mount.base_url?.replace(/^\/|\/$/g, '')}`, // only leading slash allowed
                    adminPath,
                    format: pattern?.config,
                    // downstream link-building reads pattern.base_url — give it this mount's
                    // …and its own user menu, if any, wins over the site's Default menu
                    pattern: withPatternMenuPrecedence({ ...pattern, base_url: mount.base_url, navPrefix: mount.navPrefix || '', filters: resolvedFilters }, siteUserMenu),
                    siteRootPaths,
                    pattern_type: pattern?.pattern_type,
                    authPermissions,
                    authBaseUrl,
                    // the site's one auth pattern — admin pages take their logo
                    // from its theme's `admin` key (see getAdminTheme)
                    authPattern,
                    // …unless the saved admin row selects a theme of its own
                    adminThemeSource,
                    adminAuthPermissions,
                    // the saved admin row itself: the Pattern Editor's User Menu tab
                    // is gated on edit access to it (utils/userMenus.js)
                    adminPatternRow: savedAdminPattern,
                    userMenuUsage,
                    datasources: patternDatasources,
                    // the site's pattern rows, for a pattern (or a section it
                    // ships) that needs to find other patterns by type
                    sitePatterns,
                    // the host's normalized subdomain ('' on the root domain), so a section
                    // can tell which of those patterns this site serves (mountsForSubdomain)
                    subdomain: SUBDOMAIN || '',
                    // the tenant this host belongs to ('' on the platform root): the
                    // platform-only screens (Tenants) gate on this, not on `subdomain`
                    tenantSubdomain: TENANT_SUBDOMAIN || '',
                    dmsEnvs,
                    dmsEnvById,
                    // KEEP: Old variables for other patterns (admin, auth, datasets)
                    pgEnv: pgEnvs?.[0] || '',
                    damaBaseUrl,
                    datasetPatterns,
                    themes,
                    // Raw, unresolved theme loader — only the admin pattern-theme-picker
                    // (themeEditor.jsx) needs the full theme registry; everyone else gets
                    // the already-narrowed `themes` above. See resolveThemes/collectThemeNames.
                    themesLoader: pattern?.pattern_type === 'admin' ? withPluginThemes(adminThemesLoader) : undefined,
                    useFalcor,
                    API_HOST,
                    DAMA_HOST,
                    PROJECT_NAME,
                    // the app's data-type pages, and those plugins register (the app's win on a name both have)
                    damaDataTypes: { ...pluginDataTypes(pluginActivations), ...(damaDataTypes || {}) },
                    // the site's plugin activations, for the lists a pattern offers (the section-type picker)
                    pluginActivations,
                    isMultiTenant,
                    ssrCollect,
                });
                // What the pattern's permission checks are judged on (dms-manager/auth/can.js): the grants of the
                // rows its rules name as owners. Every pattern gets its own grants and the site's; one whose
                // rules name another owner (datasets: the env row) returns its own `authOwners`.
                if (configObj && !configObj.authOwners) {
                    configObj.authOwners = { 'ancestor:pattern': authPermissions, site: adminAuthPermissions };
                }
                const route = dmsPageFactory({
                    dmsConfig: configObj,
                    API_HOST,
                      DAMA_HOST,
                    authWrapper,
                    isAuth: pattern.pattern_type === 'auth',
                    ErrorBoundary: RootErrorBoundary
                });
                const InnerComponent = route.Component;
                const titleValue = (typeof pattern?.html_title === 'string' && pattern.html_title.trim())
                    || pattern?.name
                    || '';
                const defaultColorScheme = getPatternColorScheme(themes, pattern);
                const patternAuth = { app: configObj.app || dmsConfigUpdated?.format?.app || dmsConfigUpdated.app, authPermissions };
                return ({
                  ...route,
                  Component: (props) => React.createElement(
                    PatternAuthContext.Provider,
                    { value: patternAuth },
                    React.createElement(PatternTitle, { title: titleValue }),
                    React.createElement(PatternColorScheme, { defaultColorScheme }),
                    React.createElement(InnerComponent, props)
                  )
                })
            }));

            return acc;
        }, []),
    ]
}
