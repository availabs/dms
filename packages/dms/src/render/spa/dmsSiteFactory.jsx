import React, {useState, useEffect, useRef} from 'react'
import { createBrowserRouter, isRouteErrorResponse, useRouteError } from "react-router";
// The DOM RouterProvider (react-dom's flushSync). React Router 8 exports it only from here; 7 has it in both.
import { RouterProvider } from "react-router/dom";
import { falcorGraph } from "@availabs/avl-falcor"
import { readRefusals } from "../../utils/falcorRefusals"
import { cloneDeep } from "lodash-es"
import { dmsDataLoader, withAuth, authProvider, dmsPageFactory, _setSyncAPI } from '../../'
import { parseIfJSON } from '../../patterns/page/pages/_utils';
import { loadServerCapabilities } from '../../api/index.js';
import { getInstance } from '../../utils/type-utils';
import { updateAttributes, updateRegisteredFormats } from "../../dms-manager/_utils";
import { pattern2routes, getTenantSubdomain, resolveThemes, themePreviewOf } from './utils'
import { setRootDomain, getRootDomain, setDomainAliases, isAliasCandidate, resolveHost } from '../../utils/hostResolver'
import { applyPrimaryDomainRedirect } from '../../utils/primaryDomain'
import { persistSiteSnapshot } from './utils/snapshot.js'
import { signInProject } from './utils/signInProject.js'
import { tenantScopedConfig, tenantSiteType } from './utils/tenantScopedConfig.js'
import { loadSitePlugins, clientPluginUrl } from '../../plugins/load.js'
import RootErrorBoundary from './utils/RootErrorBoundary.jsx';
import { fallbackRoutes, siteStateOf } from '../fallbackRoutes.js';
import { SiteReloadContext } from '../../utils/siteReloadContext';
import { applySavedColorScheme } from '../../ui/components/ThemeToggle';
import { SiteUserMenuContext } from '../../utils/userMenuContext';
import { getDefaultUserMenuItems, patternOwnMenuItems, sanitizeMenuItems } from '../../utils/userMenus';

// Apply the saved dark/light choice before the first render. Otherwise every
// load paints light until a ThemeToggle mounts and its effect runs. Skipped
// when hydrating server HTML: the server rendered light, and the toggle's first
// client render must match it, so there its mount effect applies it as before.
if (typeof window !== 'undefined' && !window.__dmsSSRData) applySavedColorScheme()

// Stable reference for the default empty routes array — avoids re-creating the
// router on every DmsSite render when no extra routes are passed as a prop.
const EMPTY_ROUTES = [];

const DMS_SYNC_ENABLED = typeof import.meta !== 'undefined'
  && import.meta.env?.VITE_DMS_SYNC === '1';

export function DmsSite (config) {
    const {
        dmsConfig,
        defaultData,
        hydrationData,
        adminPath = '/list',
        authPath,
        authWrapper = withAuth,
        themes = { default: {} },
        falcor,
        pgEnvs=[],
        API_HOST = 'https://graph.availabs.org',
        AUTH_HOST= 'https://graph.availabs.org',
        DAMA_HOST= 'https://graph.availabs.org',
        damaBaseUrl,
        PROJECT_NAME,
        routes = EMPTY_ROUTES,
        damaDataTypes = {},
        isMultiTenant = false,
        // the tenant hub's root domain (VITE_DMS_ROOT_DOMAIN): hosts under it read as
        // <pattern subdomain>.<tenant>.<root> (utils/hostResolver.js). Unset everywhere else.
        rootDomain = '',
        host = typeof window !== 'undefined' ? window.location.host : 'localhost'
    } = config
    setRootDomain(isMultiTenant ? rootDomain : '')
    const onAliasHost = isMultiTenant && isAliasCandidate(host);
    const tenantSubdomain = isMultiTenant && !onAliasHost ? getTenantSubdomain(host) : false;
    // In multi-tenant+subdomain mode the master-app cache belongs to a different
    // site; skip it to avoid briefly rendering the platform admin routes.
    const isTenantSubdomain = isMultiTenant && (onAliasHost || Boolean(getTenantSubdomain(host)));
    // The routes of the first render are built from `defaultData` (the server's render of THIS
    // host), so on a tenant host they must carry the tenant's app, as the load below gives them.
    // With the master's, the admin judged `<app> Admin` against the hub's name until that load
    // landed, and sent a tenant admin whose site row grants nothing by group away from /list.
    const firstRenderApp = isTenantSubdomain ? defaultData?.[0]?.app : null;
    // ...and the tenant's own site type, which may differ from the master's (utils/tenantScopedConfig.js)
    const firstRenderType = isTenantSubdomain && `${defaultData?.[0]?.type || ''}`.endsWith(':site') ? defaultData[0].type : null;
    // The auth project (utils/signInProject.js): on a tenant's host, the tenant's app once known (set
    // when dmsSiteFactory resolves the tenant, or the server render's app). Without it authProvider
    // would use the master app, and every login/token-check call on a tenant host would hit the
    // wrong auth project.
    const [resolvedTenantApp, setResolvedTenantApp] = useState(null);
    let CurrentProjectName = signInProject({
        isMultiTenant, onAliasHost, tenantSubdomain, tenantApp: resolvedTenantApp || firstRenderApp,
        PROJECT_NAME, app: dmsConfig.app,
    })
    const firstRenderConfig = React.useMemo(
        () => (firstRenderApp && firstRenderApp !== dmsConfig.app ? tenantScopedConfig(dmsConfig, firstRenderApp, firstRenderType) : dmsConfig),
        [dmsConfig, firstRenderApp, firstRenderType]
    );
    const routeProps = {
        dmsConfig: firstRenderConfig, adminPath, authPath, themes, falcor, API_HOST, DAMA_HOST,
        authWrapper, pgEnvs, damaBaseUrl, PROJECT_NAME: CurrentProjectName,
        damaDataTypes, host, isMultiTenant
    }
    const localStorePatterns = isTenantSubdomain
        ? null
        : parseIfJSON(localStorage.getItem(dmsConfig.app+'-'+dmsConfig.type), null)
    // What the first routes are built from. The server's site data (`defaultData`, present only when this
    // page was server-rendered) comes before this browser's snapshot: the HTML being hydrated was rendered
    // from it, and a snapshot saved before the site changed (a pattern added a moment ago) builds different
    // routes, fails hydration and leaves the page's content in the document twice.
    const firstSiteData = defaultData?.length ? defaultData : localStorePatterns?.length ? localStorePatterns : null
    // The server rendered this page and found no site (a new database): an empty list, which is still the
    // data to build the first routes from. Treated as "nothing yet", the first render was a blank loading
    // screen over the server's setup form, and hydration failed on every page of a new app.
    const serverFoundNoSite = Array.isArray(defaultData) && defaultData.length === 0;
    // Whether a site exists, for the routes that catch an address with no route (render/fallbackRoutes.js).
    // A ref: those routes are built once and read it when matched.
    const siteStateRef = useRef(null);
    if (siteStateRef.current === null) {
        siteStateRef.current = serverFoundNoSite ? 'none' : firstSiteData ? 'exists' : 'unknown';
    }
    // `themes` is a function when it's the lazy loader from src/themes/index.js
    // (the normal cold-SPA case — App.jsx passes it straight through) — dynamic
    // import() can never be synchronous, so this fast path can't resolve routes
    // in its useState initializer for that case; the effect below handles it
    // instead. When `themes` is already a plain object (SSR hydration, where
    // main.jsx resolves the theme(s) before calling hydrateRoot, or any legacy
    // caller), this synchronous branch is unchanged from before.
    const isLazyThemes = typeof themes === 'function';
    const [loading, setLoading] = useState(() => {
        return !(firstSiteData || serverFoundNoSite) || isLazyThemes;
    });
    const [dynamicRoutes, setDynamicRoutes] = useState(() => {
        if (isLazyThemes) return EMPTY_ROUTES;
        if (firstSiteData || serverFoundNoSite) return pattern2routes(firstSiteData || [], routeProps)
        return EMPTY_ROUTES
    });
    // Bumped by reloadSite (SiteReloadContext): load the site again and rebuild the routes from it.
    const [reloadKey, setReloadKey] = useState(0);

    // Guards the fast path below from clobbering the full fetch's result.
    // Both paths resolve their own theme(s) independently and asynchronously —
    // if the cached data's theme differs from the live data's (e.g. an admin
    // changed the site's theme since this browser's last visit), they race on
    // two unrelated dynamic import()s with no ordering guarantee. Without this
    // guard, a slow-to-resolve stale (cached-data) theme can commit AFTER the
    // fresh (live-data) theme already did, permanently overwriting it with
    // outdated content — reproduced and confirmed via Playwright before this
    // fix existed. The full fetch is always authoritative once it lands.
    const routesFinalizedRef = useRef(false);

    // The site data the currently-mounted routes were built from, as JSON.
    // The fast path below builds routes from the localStorage snapshot; when the
    // full fetch then lands with BYTE-IDENTICAL data, replacing the routes array
    // rebuilds the router and REMOUNTS the whole tree — which refetches every
    // page's data and renders it twice. On MitigateNY /cenrep that was ~300 ms
    // and 191 kB of duplicate source fetching on every warm load (i.e. every
    // visit after the first). Comparing the full site data — not just route
    // paths — keeps a genuinely stale snapshot (an edited pattern, a new theme
    // selection) replacing the routes as before; only an exact match is skipped.
    // Seeded with the data the first routes were built from (just above, when the themes are already
    // resolved: always so on an SSR hydration, main.jsx). Unseeded, a server-rendered page's full fetch
    // never matched (`hydrationData` is not sent: the static router embeds its own), so every SSR load
    // rebuilt the router once the fetch landed and remounted the whole page, running its effects and data
    // loads twice (rsc-view-pages.md, phase 1 measurements).
    const appliedSiteDataRef = useRef(undefined);
    if (appliedSiteDataRef.current === undefined) {
        const initialData = isLazyThemes ? null : (firstSiteData || (serverFoundNoSite ? [] : null));
        try { appliedSiteDataRef.current = initialData ? JSON.stringify(initialData) : null; }
        catch { appliedSiteDataRef.current = null; }
    }

    // Fast-path theme resolution for the lazy-themes case: compute routes from
    // already-available cached/default data as soon as the needed theme(s)
    // resolve, without waiting for the full network fetch below.
    useEffect(() => {
        if (!isLazyThemes) return;
        const cached = firstSiteData;
        if (!cached?.length) return;
        let isStale = false;
        (async () => {
            // plugins first: one may register a theme a pattern selects (buildRoutes says why)
            await loadSitePlugins(cached[0], (name, version) => clientPluginUrl(API_HOST, name, version));
            const resolvedThemes = await resolveThemes(themes, cached, { falcor, app: firstRenderConfig?.app });
            if (isStale || routesFinalizedRef.current) return;
            // `themes` (still the raw lazy loader here) doubles as adminThemesLoader
            // so the admin pattern-theme-picker (themeEditor.jsx) can fetch the full
            // theme registry even if opened before the full fetch below completes.
            setDynamicRoutes(pattern2routes(cached, { ...routeProps, themes: resolvedThemes, adminThemesLoader: themes }));
            try { appliedSiteDataRef.current = JSON.stringify(cached); } catch { appliedSiteDataRef.current = null; }
            setLoading(false);
        })();
        return () => { isStale = true };
    }, []);

    useEffect(() => {
        let isStale = false;
        async function load () {

            if (localStorePatterns ||defaultData) setLoading(true)
            // Always do the full API fetch — defaultData may only contain a
            // subset of routes (e.g., SSR pre-rendered one pattern but the
            // site has others). The fetch fills in any missing routes.
            // console.time('dmsSite - loading Dynamic Routes', )
            // dmsSiteFactory returns ROUTES; the site data it loaded comes back
            // through this callback (the SSR handler uses the same hook), and is
            // what the snapshot comparison below needs.
            let fetchedSiteData = null;
            const routes = await dmsSiteFactory({
                ...routeProps,
                // the MASTER config: the load finds the tenant from the master site's rows
                dmsConfig,
                onResolvedSiteData: (resolvedApp, resolvedType, resolvedData) => {
                    fetchedSiteData = resolvedData;
                    // Web analytics: tell the page's tracker (public/analytics.js) which site this is, now that
                    // the tenant is known, and whether the site's analytics are on (Settings → Analytics). Also
                    // left in window.__DMS_ANALYTICS__ for a tracker that loads after this runs.
                    // platform-web-analytics.md §3.
                    if (resolvedApp && resolvedType) {
                        const settings = parseIfJSON(resolvedData?.[0]?.analytics_settings, {}) || {};
                        // the site's instance ('prod'), not its row type ('prod:site'): the collector keys rows by it
                        const analytics = { app: resolvedApp, type: getInstance(resolvedType) || resolvedType, apiHost: API_HOST, disabled: settings.enabled === false, doNotTrack: Boolean(settings.do_not_track) };
                        window.__DMS_ANALYTICS__ = { ...(window.__DMS_ANALYTICS__ || {}), ...analytics };
                        window.dmsAnalytics?.configure(analytics);
                    }
                    routeProps.onResolvedSiteData?.(resolvedApp, resolvedType, resolvedData);
                },
                // Single-tenant: fires with the same value resolvedSyncApp already
                // had (no-op re-render). Multi-tenant: this is the first time the
                // correct (tenant) app is known — see resolvedSyncApp's init below.
                onResolvedSyncApp: (resolvedApp, resolvedType) => {
                    if (isTenantSubdomain) setResolvedTenantApp(resolvedApp || null);
                    // set before the app: the sync effect runs on the app, and starts once
                    setResolvedSyncType(resolvedType || null);
                    setResolvedSyncApp(resolvedApp);
                },
            });
            if (!isStale) {
                routesFinalizedRef.current = true;
                siteStateRef.current = siteStateOf(fetchedSiteData);
                // SSR mode only: `dynamicRoutes`'s initial value already hydrated a
                // real `createBrowserRouter` from `hydrationData` (see `router` memo
                // below), matching the server-rendered HTML. Swapping in a new
                // `routes` array here — even one describing the same routes — makes
                // that memo recreate the router from scratch, discarding the SSR
                // hydration and forcing route loaders to re-run, which flashes a
                // loading state before settling back to identical content. Only
                // replace it when the refetch actually found routes the SSR payload
                // didn't have. Off SSR, `dynamicRoutes` starts empty and this is the
                // real initial population, so always apply it there.
                const isRedundantSSRRefetch = hydrationData
                    && routes.length === dynamicRoutes.length
                    && routes.every((r, i) => r.path === dynamicRoutes[i]?.path);
                // Same reasoning for the snapshot fast path (see
                // appliedSiteDataRef): if it already mounted routes built from
                // identical site data, swapping in an equivalent array only buys
                // a remount.
                let siteDataJson = null;
                try { siteDataJson = fetchedSiteData ? JSON.stringify(fetchedSiteData) : null; }
                catch { /* keep null → always apply */ }
                const isRedundantSnapshotRefetch = siteDataJson != null
                    && appliedSiteDataRef.current != null
                    && appliedSiteDataRef.current === siteDataJson;
                // a theme preview (?theme_preview=<draft id>) is applied by this load only: always take its routes
                if (themePreviewOf() || (!isRedundantSSRRefetch && !isRedundantSnapshotRefetch)) {
                    setDynamicRoutes(routes);
                    appliedSiteDataRef.current = siteDataJson;
                }
                setLoading(false);
                // console.timeEnd('dmsSite - loading Dynamic Routes')
            }
        }
        load()
        return () => { isStale = true }
    }, [reloadKey]);


    // --- Sync state (effects run after router is defined below) ---
    const [syncAPI, setSyncAPIState] = useState(null);
    // The app to sync against. Single-tenant deployments know this synchronously
    // (dmsConfig never changes) so sync can start immediately, in parallel with
    // route loading. Multi-tenant deployments don't know the real app — the
    // master app vs. the subdomain-resolved tenant app — until dmsSiteFactory's
    // async subdomain→tenant lookup resolves above, so this starts null and is
    // filled in by the load() effect. Previously this used dmsConfig.app
    // unconditionally and fired on mount regardless of isMultiTenant, which
    // meant sync always initialized against the *master* app on a tenant
    // subdomain — sync.isLocal() checks against the tenant's app would then
    // always miss the (wrongly-scoped) local registry and silently fall
    // through to Falcor. See sync-bring-up-to-date.md Phase 2.
    const [resolvedSyncApp, setResolvedSyncApp] = useState(
        () => isMultiTenant ? null : (dmsConfig?.format?.app || dmsConfig?.app)
    );
    // A tenant's own site type when its row names one; sync's skeleton bootstrap reads the site row by it
    const [resolvedSyncType, setResolvedSyncType] = useState(null);


    const routesWithErrorBoundary = React.useMemo(() => routes.filter(c => !c.isLink).map(c => {
        if (!c.errorElement) {
            c.errorElement = <RootErrorBoundary />
        }
        return c
    }), [routes]);


    // What an address with no route gets: the same routes the server appends (render/ssr2/handler.jsx).
    const notFoundRoutes = React.useMemo(
        () => fallbackRoutes({ siteState: () => siteStateRef.current, adminPath }),
        [adminPath]
    );
    // The site changed under the routes built at boot (the setup form created it): load it again. The
    // server's loader data for this document describes the site as it was, so the rebuilt router must not
    // hydrate from it.
    const reloadSite = React.useCallback(() => {
        if (typeof window !== 'undefined') delete window.__staticRouterHydrationData;
        siteStateRef.current = 'exists';
        setReloadKey(k => k + 1);
    }, []);

    const AuthedRouteProvider = React.useMemo(
      () => authProvider(RouterProvider, {
          AUTH_HOST,
          PROJECT_NAME: CurrentProjectName,
          isMultiTenant,
          siteType: dmsConfig.type,
      }),
      [AUTH_HOST, CurrentProjectName, isMultiTenant, dmsConfig.type]
    );

    const router = React.useMemo(
      () => createBrowserRouter(
          [
              ...dynamicRoutes,
              ...routesWithErrorBoundary,
              ...notFoundRoutes
          ],
          // v8_middleware: React Router 8's default (rsc-view-pages.md phase 0); no loader reads `context`.
          // Ignored by 8, kept while TransportNY's vendored copy still runs on 7.
          { future: { v8_middleware: true }, ...(hydrationData && !reloadKey ? { hydrationData } : {}) }
      ),
      [dynamicRoutes, routesWithErrorBoundary, notFoundRoutes, hydrationData, reloadKey]
    );

    // --- Sync initialization (after router is defined) ---
    useEffect(() => {
        if (!DMS_SYNC_ENABLED) return;
        // Null on mount in multi-tenant mode until the load() effect resolves
        // the subdomain → tenant app mapping (see resolvedSyncApp above) — this
        // effect re-runs once that lands. Single-tenant: resolvedSyncApp is
        // already correct on the first run.
        if (!resolvedSyncApp) return;
        const app = resolvedSyncApp;

        const siteType = resolvedSyncType || dmsConfig?.format?.type || dmsConfig?.type;
        const t0 = performance.now();
        import('../../sync/index.js').then(async ({ initSync }) => {
            const tImport = performance.now();
            // console.log(`[sync] module imported (${(tImport - t0).toFixed(0)}ms)`);
            const api = await initSync(app, API_HOST, siteType);
            _setSyncAPI(api);
            setSyncAPIState(api);
            // console.log(`[sync] fully wired into DMS (${(performance.now() - t0).toFixed(0)}ms total)`);
        }).catch(err =>
            console.warn('[dms] sync init failed:', err.message)
        );
    }, [resolvedSyncApp]);

    // Revalidate routes when sync receives remote changes (debounced to avoid storm)
    useEffect(() => {
        if (!syncAPI) return;
        let timer = null;
        const unsub = syncAPI.onInvalidate(() => {
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => {
                timer = null;
                if (router) router.revalidate();
            }, 150);
        });
        return () => { unsub(); if (timer) clearTimeout(timer); };
    }, [syncAPI, router]);

    // User menus kept live after boot (utils/userMenuContext.js): the routes'
    // themes carry the boot-time menus, and rebuilding routes would remount the
    // whole site. Sync fires a type-scoped invalidation for every write to a
    // pattern row (the admin row holds the Default menu, other rows their own
    // menus), this tab's own included, so read the row back from the local
    // mirror. Sync off: only this tab's own saves update them (the User Menu tab
    // publishes); other tabs need their next page load.
    const [liveUserMenu, setLiveUserMenu] = useState(undefined);
    const [livePatternMenus, setLivePatternMenus] = useState({});
    useEffect(() => {
        if (!syncAPI) return;
        const timers = new Map();
        const unsub = syncAPI.onInvalidate((scope) => {
            if (typeof scope !== 'string' || !scope.startsWith('data_items:') || !/[:|]pattern$/.test(scope)) return;
            const key = scope.slice('data_items:'.length);
            const plus = key.indexOf('+');
            const app = key.slice(0, plus), type = key.slice(plus + 1);
            clearTimeout(timers.get(key));
            timers.set(key, setTimeout(async () => {
                timers.delete(key);
                try {
                    const rows = (await syncAPI.getItemsByAppType(app, type)) || [];
                    const parsed = rows.map(row => ({ id: `${row.id}`, data: typeof row.data === 'string' ? JSON.parse(row.data) : (row.data || {}) }));
                    if (type.endsWith('|admin:pattern')) {
                        // same rule as pickAdminPattern: duplicates settle on the lowest id
                        const row = parsed.sort((a, b) => (+a.id || Infinity) - (+b.id || Infinity))[0];
                        if (row) setLiveUserMenu(getDefaultUserMenuItems(row.data));
                        return;
                    }
                    setLivePatternMenus(prev => {
                        const next = { ...prev };
                        for (const row of parsed) next[row.id] = patternOwnMenuItems(row.data);
                        return next;
                    });
                } catch (err) {
                    console.warn('[dms] user menu refresh failed:', err?.message);
                }
            }, 150));
        });
        return () => { unsub(); for (const t of timers.values()) clearTimeout(t); };
    }, [syncAPI]);
    const userMenuValue = React.useMemo(() => ({
        items: liveUserMenu === undefined || liveUserMenu === null ? liveUserMenu : sanitizeMenuItems(liveUserMenu),
        patternMenus: Object.fromEntries(Object.entries(livePatternMenus)
            .map(([id, items]) => [id, Array.isArray(items) ? sanitizeMenuItems(items) : null])),
        publish: (items) => setLiveUserMenu(Array.isArray(items) ? items : null),
        publishPattern: (id, items) => setLivePatternMenus(prev => ({ ...prev, [`${id}`]: Array.isArray(items) ? items : null })),
    }), [liveUserMenu, livePatternMenus]);
    // --- End sync ---

    if (loading && !dynamicRoutes.length) {
        return <div className="w-screen h-screen flex items-center justify-center"></div>;
    }

    return (
      <SiteReloadContext.Provider value={reloadSite}>
        <SiteUserMenuContext.Provider value={userMenuValue}>
          <AuthedRouteProvider
            router={router}
            onError={reportRouterError}
          />
        </SiteUserMenuContext.Provider>
      </SiteReloadContext.Provider>
    )
}

// The router's render, loader and action errors, each once (React Router's onError), to the page tracker
// (public/analytics.js), which sends them with its pageviews (plat_observability E4). The routes' error elements
// still show them as before. A response a loader throws on purpose (a 404) isn't an error to fix.
const reportRouterError = (error, info) => {
    if (isRouteErrorResponse(error) && error.status < 500) return;
    try { window.dmsAnalytics?.error?.(error, { kind: info?.errorInfo ? 'render' : 'route', route: info?.pattern || undefined }); }
    catch { /* never breaks the page */ }
};

export default async function dmsSiteFactory(config) {
    // onResolvedSyncApp (optional): reports the app the caller should scope
    // client-side sync to — the master app normally, or the subdomain-resolved
    // tenant app in multi-tenant mode. Purely additive: dmsSiteFactory is a
    // documented public export (see CLAUDE.md "Key Exports") and its return
    // value (the routes array) is unchanged for any existing caller that
    // doesn't pass this. See sync-bring-up-to-date.md Phase 2 for why this
    // exists — sync used to always initialize against the master app, even on
    // a tenant subdomain.
    //
    // onResolvedSiteData (optional): reports the {app, type, data} actually
    // used to build the returned routes — the master site normally, or the
    // subdomain-resolved tenant's own site in multi-tenant mode. Added so SSR
    // (render/ssr2/handler.jsx) can get correctly tenant-scoped `siteData` for
    // `__dmsSSRData` from this same call instead of a redundant, always-master
    // standalone fetch. Same additive pattern as onResolvedSyncApp.
    let { dmsConfig, falcor, API_HOST, isMultiTenant, host, onResolvedSyncApp, onResolvedSiteData } = config
    if (config.rootDomain !== undefined) setRootDomain(isMultiTenant ? config.rootDomain : '')

    // Step 1 — always load the master site
    let dmsConfigUpdated = cloneDeep(dmsConfig);
    const siteType = dmsConfig?.format?.type || dmsConfig.type;
    const siteInstance = getInstance(siteType) || siteType;
    dmsConfigUpdated.registerFormats = updateRegisteredFormats(dmsConfigUpdated.registerFormats, dmsConfig.app, siteInstance)
    dmsConfigUpdated.attributes = updateAttributes(dmsConfigUpdated.attributes, dmsConfig.app, siteInstance)

    // Routing only needs to know WHICH theme each `theme_refs` entry is, not its
    // content: resolveThemes() below fetches the full row for the name a pattern
    // actually selects. Without this the site load expands every theme row —
    // 832 kB per page load on MitigateNY, which selects none of them. Set on
    // this function's own deep clone, so the admin theme editor (which loads the
    // site row through the admin pattern's route config) still gets the full
    // expansion it edits against.
    const siteAttributes = Object.values(dmsConfigUpdated.format?.attributes || {});
    const themeRefsAttr = siteAttributes.find(a => a?.key === 'theme_refs');
    if (themeRefsAttr) themeRefsAttr.refAttributes = ["data ->> 'name'"];
    // plugin activations: only which plugin and whether it is on (plugins/registries.js activationsOf)
    const activationsAttr = siteAttributes.find(a => a?.key === 'plugin_activations');
    if (activationsAttr) activationsAttr.refAttributes = ["data ->> 'plugin'", "data ->> 'enabled'", "data ->> 'version'"];

    // a refused write reaches the component with the server's message, not "[object Object]" (utils/falcorRefusals.js)
    falcor = readRefusals(falcor || falcorGraph(API_HOST))
    // what the server supports (utils/serverCapabilities.js): read once, never awaited
    loadServerCapabilities(falcor)
    let data = await dmsDataLoader(falcor, dmsConfigUpdated, `/`);
    // Skipped when patterns came back as no-access stubs (auth hiccup) —
    // a poisoned snapshot would default-theme the next boot. See snapshot.js.
    persistSiteSnapshot(
      typeof localStorage !== 'undefined' ? localStorage : null,
      dmsConfigUpdated.app + '-' + dmsConfigUpdated.type,
      data
    )

    // `config.themes` may be the lazy loader exported by src/themes/index.js —
    // resolve only the theme names this site's patterns actually reference
    // before building routes. adminThemesLoader carries the raw, unresolved
    // loader through for the one consumer (themeEditor.jsx) that needs every
    // theme name. See planning/shared/bundle-size-log.md.
    //
    // plugins installed at run time that a site turns on are registered before its routes are built
    // (plugins/load.js): from the API host in the browser, from their version folder on the server (SSR).
    // They load BEFORE the themes resolve: a plugin may register the very theme a pattern selects
    // (seen live 2026-11-29: the wcdb plugin's `wcdb` theme, resolved first, fell back to
    // the default theme).
    const resolvePluginUrl = config.resolvePluginUrl || ((name, version) => clientPluginUrl(API_HOST, name, version));
    const baseConfig = { ...config, adminThemesLoader: config.themes };

    if (!isMultiTenant) {
        await loadSitePlugins(data?.[0], resolvePluginUrl);
        const resolvedConfig = { ...baseConfig, themes: await resolveThemes(config.themes, data, { falcor, app: dmsConfigUpdated.app }) };
        onResolvedSyncApp?.(dmsConfig.app);
        onResolvedSiteData?.(dmsConfig.app, siteType, data);
        return pattern2routes(data, resolvedConfig)
    }

    // Step 2 — multi-tenant: detect subdomain and route accordingly
    const currentHost = host || (typeof window !== 'undefined' ? window.location.host : '');
    // Domain aliases (Phase B): the root site's tenant rows name each tenant's verified domains;
    // register them before the host is read (utils/hostResolver.js). Only with a root domain.
    if (getRootDomain()) setDomainAliases(data[0]?.tenants || []);
    if (isAliasCandidate(currentHost) && !resolveHost(currentHost)) {
        // a host that is none of the hub's and no tenant's verified domain
        onResolvedSyncApp?.(null);
        onResolvedSiteData?.(null, null, null);
        return [{
            path: '/*',
            Component: () => React.createElement(
                'div',
                { className: 'w-screen h-screen flex items-center justify-center' },
                `Domain "${currentHost.split(':')[0]}" is not set up on this hub`
            )
        }];
    }
    const subdomain = getTenantSubdomain(currentHost);

    if (!subdomain) {
        // Platform admin (root domain) — serve master site routes.
        // Phase 3 will render TenantList inside editSite when !subdomain && isMultiTenant.
        await loadSitePlugins(data?.[0], resolvePluginUrl);
        const resolvedConfig = { ...baseConfig, themes: await resolveThemes(config.themes, data, { falcor, app: dmsConfigUpdated.app }) };
        onResolvedSyncApp?.(dmsConfig.app);
        onResolvedSiteData?.(dmsConfig.app, siteType, data);
        return pattern2routes(data, resolvedConfig)
    }

    // Find the tenant row whose subdomain matches
    const tenants = data[0]?.tenants || [];
    const matchedTenant = tenants.find(t => t.subdomain === subdomain);

    if (!matchedTenant) {
        // No resolved app — sync-init in DmsSite skips entirely when app is falsy,
        // which is correct here: there's no tenant data to sync against.
        onResolvedSyncApp?.(null);
        onResolvedSiteData?.(null, null, null);
        return [{
            path: '/*',
            Component: () => React.createElement(
                'div',
                { className: 'w-screen h-screen flex items-center justify-center' },
                `Tenant "${subdomain}" not found`
            )
        }];
    }

    // A tenant with a primary domain is served there (utils/primaryDomain.js). The server
    // redirects first; this covers SPA-only builds. The document is leaving: build nothing.
    if (applyPrimaryDomainRedirect({ adminPath: config.adminPath })) return [];

    // Step 3 — build a tenant-scoped config: swap every app reference to tenant.app
    const tenantApp = matchedTenant.app;
    // The tenant's site type: its row's `site_type` when named (a hub serving production's sites
    // unchanged), else the master's instance (utils/tenantScopedConfig.js)
    const tenantDmsConfig = tenantScopedConfig(dmsConfig, tenantApp, tenantSiteType(matchedTenant));
    const tenantType = tenantDmsConfig.format?.type || tenantDmsConfig.type;
    const tenantInstance = getInstance(tenantType) || tenantType;

    let tenantDmsConfigUpdated = cloneDeep(tenantDmsConfig);
    tenantDmsConfigUpdated.registerFormats = updateRegisteredFormats(tenantDmsConfigUpdated.registerFormats, tenantApp, tenantInstance)
    tenantDmsConfigUpdated.attributes = updateAttributes(tenantDmsConfigUpdated.attributes, tenantApp, tenantInstance)

    // Same name-only `theme_refs` projection as the master load above.
    const tenantThemeRefsAttr = Object.values(tenantDmsConfigUpdated.format?.attributes || {})
        .find(a => a?.key === 'theme_refs');
    if (tenantThemeRefsAttr) tenantThemeRefsAttr.refAttributes = ["data ->> 'name'"];
    const tenantActivationsAttr = Object.values(tenantDmsConfigUpdated.format?.attributes || {})
        .find(a => a?.key === 'plugin_activations');
    if (tenantActivationsAttr) tenantActivationsAttr.refAttributes = ["data ->> 'plugin'", "data ->> 'enabled'", "data ->> 'version'"];

    // Step 4 — load the tenant's own site (lives in dms_<tenantApp> schema)
    const tenantData = await dmsDataLoader(falcor, tenantDmsConfigUpdated, '/');
    persistSiteSnapshot(
        typeof localStorage !== 'undefined' ? localStorage : null,
        tenantDmsConfigUpdated.app + '-' + tenantDmsConfigUpdated.type,
        tenantData
    )

    // Step 5 — build routes scoped to the tenant
    await loadSitePlugins(tenantData?.[0], resolvePluginUrl);
    const tenantResolvedThemes = await resolveThemes(config.themes, tenantData, { falcor, app: tenantDmsConfigUpdated.app });
    onResolvedSyncApp?.(tenantApp, tenantType);
    onResolvedSiteData?.(tenantApp, tenantType, tenantData);
    // The login project is the tenant's app, on an alias domain and on <tenant>.<root> alike
    // (utils/signInProject.js): a tenant's app may be named apart from its subdomain.
    const PROJECT_NAME = tenantApp;
    return pattern2routes(tenantData, { ...baseConfig, PROJECT_NAME, dmsConfig: tenantDmsConfig, themes: tenantResolvedThemes })
}
