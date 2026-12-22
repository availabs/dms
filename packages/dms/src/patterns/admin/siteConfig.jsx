import React from "react";
import { useLocation, Navigate } from 'react-router'

import { cloneDeep } from "lodash-es";
import { ThemeContext, mergeTheme, getAdminTheme } from "../../ui/useTheme";
import { AdminContext } from "./context";
import { sectionGroupTheme, adminChromeTheme } from './siteConfig.theme';
import UI from "../../ui";
import { initializePatternFormat } from "../../dms-manager/_utils";

import ErrorPage from "./components/errorPage.jsx";
import DefaultMenu from "./components/menu";

import adminFormat, { pattern, themeFormat } from "./admin.format.js";
import { siteCan, patternCan, tabPermission, VIEW_PATTERN_LIST, MANAGE_TENANTS, MANAGE_STORAGE, AUTH_USERS, AUTH_GROUPS, EDIT_PATTERN, siteHoldsNamed, ALL_SITES } from "../../dms-manager/auth/admin";
import { canOpenManagePage } from "../../dms-manager/auth/permissions";
import { adminNavOptions } from "../../utils/userMenus";

import { lazyComponent } from "../../utils/lazyComponent";
import { usePluginHub } from "./usePluginHub";
import { settingsPagesFor, mayInstallPlugins } from "./settingsRegistry";
import { getPatternType } from "../registry";

// Code-split: the admin pattern is mounted on every site (pattern2routes
// always adds it), so its pages must not ride in the eager bundle. See
// planning/tasks/completed/bundle-split-initial-graph.md.
const SiteEdit = lazyComponent('admin/SiteEdit', () => import("./pages/editSite"));
const NewSite = lazyComponent('admin/NewSite', () => import("./pages/createSite"));
const ThemeList = lazyComponent('admin/ThemeList', () => import("./pages/themes/list"));
const TenantsPage = lazyComponent('admin/TenantsPage', () => import("./pages/tenants"));
const TenantOverviewPage = lazyComponent('admin/TenantOverviewPage', () => import("./pages/tenantOverview"));
const OpsPage = lazyComponent('admin/OpsPage', () => import("./pages/ops"));
const SiteSettingsPage = lazyComponent('admin/SiteSettingsPage', () => import("./pages/siteSettings"));
const ThemeEdit = lazyComponent('admin/ThemeEdit', () => import("./pages/themes/editTheme"));
const PatternEditor = lazyComponent('admin/PatternEditor', () => import("./pages/patternEditor"));
import AdminNotFound from './pages/adminNotFound';
//import ThemeManager from './pages/themeManager/index.jsx'

// "admin / <page>" breadcrumb + the ThemeToggle, matching the mockups'
// header band. Not the shared Layout's own TopNav — that's gated by a single
// GLOBAL layout.options.topNav.size, so enabling it here would turn it on
// for every page in the app, not just the admin pattern's own pages.
const PAGE_LABELS = { '': 'overview', create: 'new site', themes: 'themes', theme: 'theme', tenants: 'tenants', settings: 'settings', domains: 'settings', storage: 'storage', plugins: 'plugins' };
const AdminBreadcrumb = ({ theme, baseUrl }) => {
  const location = useLocation();
  const { UI: contextUI } = React.useContext(ThemeContext) || {};
  const { ThemeToggle } = contextUI || {};
  const t = { ...adminChromeTheme, ...(theme?.admin?.chrome || {}) };
  const rest = location.pathname.slice(baseUrl.length).split('/').filter(Boolean);
  // settings/<sub page>: `settings · storage`
  const crumb = (PAGE_LABELS[rest[0] || ''] || rest[0] || 'overview') + (rest[0] === 'settings' && rest[1] ? ` · ${rest[1].replace(/_/g, ' ')}` : '');
  return (
    <div className={t.breadcrumbBar}>
      <span className={t.breadcrumbHome}>admin</span>
      <span className={t.breadcrumbSep}>/</span>
      <span className={t.breadcrumbCurrent}>{crumb}</span>
      <span className='flex-1' />
      <div className={t.breadcrumbActions}>
        <ThemeToggle />
      </div>
    </div>
  );
};

const SectionGroup = ({
  children,
  maxWidth,
  padding,
  card = true,
  ...props
}) => {
  const { theme } = React.useContext(ThemeContext) || {}
  const t = { ...sectionGroupTheme, ...(theme?.admin?.sectionGroup || {}) }
  return (
    <div className={card ? t.outer : t.outerPlain}>
      <div className={`${card ? t.inner : t.innerPlain} ${padding || t.defaultPadding}`}>
        <div className={`${t.content} ${maxWidth || t.defaultMaxWidth}`}>
          {children}
        </div>
      </div>
    </div>
  );
};

const adminConfig = ({
  app = "default-app",
  type = "default-page",
  API_HOST = "https://graph.availabs.org",
  baseUrl = "/",
  authPath = "/auth",
  themes = {},
  themesLoader = null,
  dmsEnvs = [],
  dmsEnvById = {},
  pattern: patternData,
  authPattern,
  adminThemeSource,
  authPermissions = {},
  isMultiTenant = false,
  // the host's normalized subdomain ('' on the root domain; render/spa/utils pattern2routes)
  subdomain = '',
  // the tenant this host belongs to ('' on the platform root); equals `subdomain`
  // unless the tenant hub's root domain is set (utils/hostResolver.js)
  tenantSubdomain = subdomain,
  pgEnv = '',
  // the site's pattern rows and plugin activations (render/spa/utils): which pattern types' and plugins' Settings
  // pages it is offered (settingsRegistry.js)
  sitePatterns = [],
  pluginActivations = {},
  ssrCollect,
}) => {
  const format = cloneDeep(adminFormat);
  format.app = app;
  // Build full site type: instance name + :site kind suffix.
  // After migration, site rows have type '{instance}:site' in the database.
  format.type = type.includes(":") ? type : `${type}:site`;
  // Only update app on registerFormats — admin types stay as-is ('pattern', 'theme')
  // to match how existing records are stored in the database.
  // Unlike page/datasets patterns which prefix child types, the admin format
  // stores patterns and themes with their original type names.
  format.registerFormats?.forEach((rf) => {
    rf.app = app;
  });
  format.attributes?.forEach((attr) => {
    if (attr.format) attr.format = `${app}+${attr.format.split("+")[1]}`;
  });
  baseUrl = baseUrl === "/" ? "" : baseUrl;

  //console.log('defaultTheme', theme)
  // Always the library default (tessera_v6), same for every project; only
  // the auth pattern's theme's `admin` key (its logo) is layered on — see
  // getAdminTheme.
  let theme = getAdminTheme(themes, adminThemeSource || authPattern, ssrCollect);

  // ThemeToggle moved into AdminBreadcrumb next to "view site" (2026-09-22) —
  // the sidenav's own bottomMenu default (Layout.theme.jsx) pairs it with
  // UserMenu, which admin no longer wants; drop it here so only UserMenu
  // remains at the bottom of the sidenav.
  theme.layout.options.sideNav.bottomMenu = [{ type: "UserMenu" }];

  // console.log('admin siteconfig API', API_HOST)
  return {
    app,
    type,
    format: format,
    baseUrl,
    children: [
      {
        type: function AdminLayout(props) {
          const { user, apiUpdate } = props;
          const { Layout, LayoutGroup } = UI;
          const pluginHub = usePluginHub(API_HOST, app, mayInstallPlugins(user, { app, authPermissions, isMultiTenant, tenantSubdomain }));
          const menuItems = getMenuItems(baseUrl, authPath, props.user, { app, authPermissions, isMultiTenant, tenantSubdomain, pluginHub, sitePatterns, pluginActivations });
          return (
            <AdminContext.Provider
              value={{
                baseUrl,
                authPath,
                user,
                apiUpdate,
                app,
                type,
                siteType: format.type,
                API_HOST,
                UI,
                dmsEnvs,
                dmsEnvById,
                authPermissions,
                isMultiTenant,
                subdomain,
                tenantSubdomain,
                pgEnv,
                pluginHub,
                sitePatterns,
                pluginActivations,
              }}
            >
              <ThemeContext.Provider value={{ theme, themes, themesLoader, UI }}>
                <Layout navItems={menuItems} Menu={() => <>{rightMenu}</>} sideNavActiveStyle='admin'>
                  <AdminBreadcrumb theme={theme} baseUrl={baseUrl} />
                  {/* `adminContent` matches Pattern Editor's own content padding (p-5 lg:p-8) —
                      the default `content` style's bigger py-8/pl-12 band padding was stacking
                      with SectionGroup's own padding below, giving Sites/Themes' titles much
                      more inset than Overview's (flagged live, 2026-09-21). */}
                  <LayoutGroup activeStyle="adminContent">{props.children}</LayoutGroup>
                </Layout>
              </ThemeContext.Provider>
            </AdminContext.Provider>
          );
        },
        action: "list",
        path: "/*",
        children: [
          {
            type: (props) => (
              // `card={false}` — SiteEdit's own title (identityWrapper) renders flush on
              // the page background, with the table as its own local card (`tableCard`);
              // the default `card` wraps the WHOLE page in one box, merging the two
              // (flagged live, 2026-09-21 — matches the same fix already applied to the
              // Pattern Editor's own pages). `padding="p-0"` — SectionGroup's own
              // `defaultPadding` (p-4) was stacking on top of the outer LayoutGroup's
              // padding, giving this page far more inset than Overview's; matches
              // `patternConfig`'s own `padding="p-0"` precedent below. `maxWidth="max-w-5xl"` —
              // the same content cap as the Pattern Editor's pages (Overview's own
              // `max-w-5xl`), shared by Themes/Users/Groups/Profile (2026-09-22).
              <SectionGroup card={false} padding="p-0" maxWidth="max-w-5xl">
                <SiteEdit {...props} />
              </SectionGroup>
            ),
            path: "",
            action: "edit",
          },
          {
            type: (props) => (
              // flush header strip + its own form card, like Sites / Themes (2026-10-15, admin-create-site.html)
              <SectionGroup card={false} padding="p-0" maxWidth="max-w-5xl">
                <NewSite {...props} />
              </SectionGroup>
            ),
            path: "create",
            action: "list",
          },
          {
            type: (props) => (
              // `card={false}` — ThemeList's own `header` already renders flush, and its
              // `tableWrapper` already carries its own card; the default `card` was
              // wrapping both in a second, redundant outer box (same fix as SiteEdit above).
              // `padding="p-0"` — same excess-padding fix as SiteEdit above. `maxWidth="max-w-5xl"`
              // — same content cap as SiteEdit above (2026-09-22).
              <SectionGroup card={false} padding="p-0" maxWidth="max-w-5xl">
                <ThemeList {...props} />
              </SectionGroup>
            ),
            path: "themes",
          },
          {
            type: (props) => (
              // Tenants (design_system_v6/pages/admin-tenants.html): own page since 2026-11-09,
              // same flush header + table card layout as Sites / Themes. Loads the site row
              // ("edit", like SiteEdit) for its `tenants` list; pages/tenants.jsx gates it to
              // the multi-tenant root and manage-tenants.
              <SectionGroup card={false} padding="p-0" maxWidth="max-w-5xl">
                <TenantsPage {...props} />
              </SectionGroup>
            ),
            path: "tenants",
            action: "edit",
          },
          {
            type: (props) => (
              // One tenant (design_system_v6/pages/admin-tenant-overview.html): opened from its name on
              // Tenants; the domains card. Same gate as Tenants (pages/tenantOverview.jsx).
              <SectionGroup card={false} padding="p-0" maxWidth="max-w-5xl">
                <TenantOverviewPage {...props} />
              </SectionGroup>
            ),
            path: "tenants/:tenantId/:sub?",
            action: "edit",
          },
          // Ops (plat_observability E6; pages/ops.jsx): the server's telemetry, for a person the site row names for
          // all-sites. Loads nothing through the route: the page reads the telemetry routes, which check again.
          {
            type: (props) => (
              <SectionGroup card={false} padding="p-0" maxWidth="max-w-7xl">
                <OpsPage {...props} />
              </SectionGroup>
            ),
            path: "ops",
          },
          // This app's Settings, on every app: sub pages from settingsRegistry.js (pages/siteSettings.jsx). Loads the
          // site row ("edit"): Storage reads its `patterns`.
          {
            type: (props) => (
              <SectionGroup card={false} padding="p-0" maxWidth="max-w-5xl">
                <SiteSettingsPage {...props} />
              </SectionGroup>
            ),
            path: "settings/:sub?",
            action: "edit",
          },
          // The pages Settings took over keep their old paths (app-settings-pages.md): `domains` (a tenant's settings
          // until 2026-11-13), `storage` and `plugins` (root admin pages until 2026-11-25).
          ...[["domains", "overview"], ["storage", "storage"], ["plugins", "server_plugins"]].map(([path, sub]) => ({
            type: function SettingsRedirect() {
              return <Navigate to={`${baseUrl}/settings/${sub}`} replace />;
            },
            path,
          })),
          {
            type: (props) => (
              <SectionGroup maxWidth="w-full" padding="p-0">
                <ThemeEdit {...props} />
              </SectionGroup>
            ),
            path: "theme/:theme_id/:component?",
            action: "edit",
          },
          // any other address under the admin
          { type: AdminNotFound, path: "*", action: "list" },
          // add a themes list page. a user can send themes object to DMSSite, and new themes from that object need to bbe saved to db.
          // after theme list page, create a components list page.
        ],
      },
    ],
    errorElement: (props) => {
      return (
        <ThemeContext.Provider value={{ theme, UI }}>
          <ErrorPage />
        </ThemeContext.Provider>
      );
    },
  };
};

const patternConfig = ({
  app = "default-app",
  type = "default-page",
  API_HOST = "https://graph.availabs.org",
  baseUrl = "/",
  authPath = "/auth",
  themes = {},
  themesLoader = null,
  rightMenu = <DefaultMenu />,
  dmsEnvs = [],
  dmsEnvById = {},
  authPermissions = {},
  adminPatternRow,
  userMenuUsage = { total: 0, own: [] },
  isMultiTenant = false,
  subdomain = '',
  tenantSubdomain = subdomain,
  pgEnv = '',
  datasources = [],
  authPattern,
  adminThemeSource,
  sitePatterns = [],
  pluginActivations = {},
  ssrCollect,
}) => {
  const format = cloneDeep(pattern);
  format.app = app;
  const parentBaseUrl = baseUrl === "/" ? "" : baseUrl;

  baseUrl = `${parentBaseUrl}/manage_pattern`;

  //console.log('admin PatternConfig', themes)
  // Same base as adminConfig (default theme + the auth theme's `admin.logo`),
  // so the Pattern Editor's logo matches Sites/Themes.
  let theme = mergeTheme(getAdminTheme(themes, adminThemeSource || authPattern, ssrCollect), {
    layout: {
      options: {
        sideNav: {
          size: "compact",
          nav: "main",
          topMenu: [{ type: "Logo" }],
          // ThemeToggle moved into the Pattern Editor's own Breadcrumbs, next
          // to "view site" (2026-09-22) — only UserMenu stays here.
          bottomMenu: [{ type: "UserMenu" }],
        },
      },
    },
  });
  // keeps a saved site user menu, which the admin navOptions would drop
  theme.navOptions = adminNavOptions(theme);
  theme.navOptions.sideNav.dropdown = "top";

  return {
    app,
    type,
    format: format,
    baseUrl,
    children: [
      {
        type: function PatternAdminLayout(props) {
          const { Layout } = UI;
          const { user, apiUpdate, dataItems = [], params = {} } = props;
          const pluginHub = usePluginHub(API_HOST, app, mayInstallPlugins(user, { app, authPermissions, isMultiTenant, tenantSubdomain }));
          const menuItems = getMenuItems(parentBaseUrl, authPath, props.user, { app, authPermissions, isMultiTenant, tenantSubdomain, pluginHub, sitePatterns, pluginActivations });
          // `props` here comes from the SAME EditWrapper every route node goes
          // through (dms-manager/wrapper.jsx) — `dataItems` is always the full,
          // unfiltered loader result for this format (every sibling pattern),
          // regardless of this node's own `action`. This node's own path is
          // the wildcard `/*`, so `params` only carries the raw remainder
          // (`params['*']`, e.g. "12/overview") — the child route's own
          // `:id/:page?` pattern is what names it `id` one level down
          // (patternEditor/index.jsx). Parsing that first segment here avoids
          // a second fetch just to know which pattern is currently open, so
          // its own tab links can join the sidenav (2026-09-20).
          const currentId = (params['*'] || '').split('/')[0];
          const currentPattern = currentId && dataItems.find(d => String(d.id) === currentId);
          if (currentPattern) {
            const can = perm => patternCan(user, app, authPermissions, currentPattern, perm);
            menuItems.push(...buildPatternMenuItems(baseUrl, currentId, currentPattern, can,
              can(EDIT_PATTERN) || patternCan(user, app, authPermissions, adminPatternRow || { pattern_type: 'admin' }, EDIT_PATTERN),
              siteCan(user, app, authPermissions, MANAGE_STORAGE)));
          }

          return (
            <AdminContext.Provider
              value={{
                baseUrl,
                parentBaseUrl,
                themes,
                authPath,
                user,
                apiUpdate,
                app,
                type,
                siteType: type.includes(":") ? type : `${type}:site`,
                API_HOST,
                UI,
                dmsEnvs,
                dmsEnvById,
                authPermissions,
                adminPatternRow,
                userMenuUsage,
                isMultiTenant,
                subdomain,
                tenantSubdomain,
                pgEnv,
                datasources,
              }}
            >
              <ThemeContext.Provider value={{ theme, themes, themesLoader, UI }}>
                <Layout navItems={menuItems} Menu={() => <>{rightMenu}</>} sideNavActiveStyle='admin'>
                  <SectionGroup maxWidth="w-full" padding="p-0" card={false}>{props.children}</SectionGroup>
                </Layout>
              </ThemeContext.Provider>
            </AdminContext.Provider>
          );
        },
        action: "list",
        path: "/*",
        children: [
          {
            type: PatternEditor,
            path: ":id/:page?",
            action: "edit",
          },
        ],
      },
    ],
    errorElement: (props) => {
      return (
        <ThemeContext.Provider value={{ theme, UI }}>
          <ErrorPage />
        </ThemeContext.Provider>
      );
    },
  };
};

export default [adminConfig, patternConfig];

// Only the links this user can use (dms-manager/auth/admin.js). Sites and
// Themes read the site-level grants; Users and Groups read the auth pattern's
// own grants with the rule its routes' reqPermissions declare (any logged-in
// user while the auth pattern grants nothing beyond public). NB: those route
// checks don't actually block today — dms-manager/auth/routeGuard.js getReqAuth drops
// the pattern's authPermissions — so hiding the link is the only gate.
// Server plugins is for the server's hub (usePluginHub asks the server) and a user holding install-plugins on it, never
// a tenant host (settingsRegistry.js mayInstallPlugins): whether to ask the server at all.
const getMenuItems = (baseUrl, authPath, user, { app, authPermissions, isMultiTenant = false, tenantSubdomain = '', pluginHub = false, sitePatterns = [], pluginActivations = {} } = {}) => {
  // this app's Settings sub pages this user can use (settingsRegistry.js): the Settings group below
  const { allowed: settingsPages } = settingsPagesFor({ user, app, authPermissions, isMultiTenant, tenantSubdomain, pluginHub, own: true, sitePatterns, activations: pluginActivations });
  // Icon names are keys in the base registry (ui/icons/icon_defs.jsx) — same
  // set patterns/auth/siteConfig.jsx's manageAuthConfig uses for this same
  // menu when reached via the auth pattern, kept in sync here so the sidenav
  // looks identical regardless of which pattern's wrapper mounted it.
  let menuItems = [
    // Only on the root domain of a multi-tenant site (pages/tenants.jsx); first, above Sites.
    ...(isMultiTenant && !tenantSubdomain && siteCan(user, app, authPermissions, MANAGE_TENANTS) ? [{
      name: "Tenants",
      path: `${baseUrl}/tenants`,
      icon: 'Globe',
    }] : []),
    ...(siteCan(user, app, authPermissions, VIEW_PATTERN_LIST) ? [{
      name: "Sites",
      path: `${baseUrl}`,
      icon: 'Home',
    }] : []),
    // The server's telemetry (pages/ops.jsx), one page whose sections are anchors: all-sites holders only.
    ...(siteHoldsNamed(user, authPermissions, ALL_SITES) ? [{
      name: "Ops",
      path: `${baseUrl}/ops`,
      icon: 'Zap',
      subMenus: [['Objectives', 'objectives'], ['Servers', 'servers'], ['Where time goes', 'time'], ['Errors', 'errors'], ['Background jobs', 'jobs'],
        ['Sign-in security', 'security'], ['Page speed', 'speed'], ['Capacity', 'capacity'], ['People per app', 'users'], ['Telemetry', 'writer']]
        .map(([name, id]) => ({ name, path: `${baseUrl}/ops#${id}` })),
    }] : []),
    // {
    //     name: 'Datasets',
    //     path: `${baseUrl}/datasets`
    // },
    // No Themes entry: the themes list (`${baseUrl}/themes`) is deprecated; its route stays (2026-11-13).
    // This app's Settings (pages/siteSettings.jsx): one entry per sub page. Storage and the
    // server's Plugins page were root entries until 2026-11-25; they are Settings sub pages now.
    ...(settingsPages.length ? [{
      name: "Settings",
      icon: 'Settings',
      defaultOpen: true,
      subMenus: settingsPages.map(p => ({ name: p.name, path: `${baseUrl}/settings/${p.path}`, icon: p.icon || 'Page' })),
    }] : []),
  ];

  if (user?.authed) {
    // auth-users / auth-groups are site verbs (rule 3): the site row's grants decide.
    // One link out to the auth pattern's Access shell (Users / Groups), which has its own
    // tabs; Profile moved to the user menu as "Account" (auth-admin-ui-separation.md).
    // Shown exactly when the page would open (dms-manager/auth/permissions.js canOpenManagePage, the pages' own gate).
    const canAuth = perm => canOpenManagePage(user, app, perm, authPermissions);
    const accessPath = canAuth(AUTH_USERS) || canAuth(AUTH_GROUPS) ? `${authPath}/manage` : null;
    if (accessPath) {
      menuItems.push({
        name: "Access",
        path: accessPath,
        icon: 'Key',
      });
    }
  }
  return menuItems;
};

// The currently-open pattern's own tabs, joined into the SAME sidenav as a
// second flat (non-collapsible) group below the site items — matching
// design_system_v6/pages/admin-pattern-*.html: "the open pattern gets its
// own sidenav group... there is NO separate tab strip — the sidenav IS the
// tab nav". Path segments match patternEditor/index.jsx's own `pages` array
// exactly (this only changes what the LINK is labeled/iconed, never the
// route); "access"/"data" are this group's names for the existing
// Permissions/Data-Sources tabs, per the mockups' own comments identifying
// them as the same features — "Access" also absorbed the old standalone
// "Filters" tab (admin-pattern-access.html's own second section is row
// filters), so there's no separate Filters entry anymore; its content still
// lives at the same `permissions` route (patternEditor/index.jsx's
// PatternAccessEditor renders both) (2026-09-20). Icon names verified
// against ui/icons/icon_defs.jsx — this file doesn't ship "Chevron*" or
// "Clock" (only "ClockIcon"), the exact mistake fixed in SideNav.theme.jsx
// earlier today; don't repeat it.
// `can(perm)`: whether the user holds that pattern-level permission — only
// the tabs they can use are listed (patternEditor/index.jsx filters the same
// way with tabPermission).
// `canEditUserMenu`: edit access to this pattern (its own menu) or to the admin
// row (the Default menu); patternEditor/index.jsx gates it the same way.
const buildPatternMenuItems = (baseUrl, id, pattern, can, canEditUserMenu = false, canStorage = false) => {
  const isPage = pattern.pattern_type === 'page';
  const tabs = [
    ['Overview', 'overview', 'InfoCircle'],
    ...(isPage ? [['Pages', 'pages', 'Pages']] : []),
    // the tabs the pattern's own type adds (admin.editorTabs; patternEditor/index.jsx lists the same)
    ...(getPatternType(pattern.pattern_type)?.admin?.editorTabs || []).map(({ name, path, icon }) => [name, path, icon || 'Page']),
    ['Access', 'permissions', 'Lock'],
    ...(isPage ? [['Data', 'sources', 'Database'], ['Activity', 'activity', 'ClockIcon'], ['Performance', 'performance', 'ClockIcon']] : []),
    // site-level manage-storage, not the pattern's (patternEditor/index.jsx gates it the same way)
    ['Storage', 'storage', 'HardDrive'],
    ['Theme', 'theme', 'AdjustmentsHorizontal'],
    ['Menus', 'user_menu', 'Menu'],
    // Custom, site-specific extra tabs a pattern's own data can define
    // (patternEditor/index.jsx spreads `item.pages` the same way).
    ...(pattern.pages || []).map(p => [p.name, p.path, p.icon || 'Page']),
    ...(isPage ? [
      ['Page Templates', 'page_templates', 'Page'],
      ['Format Manager', 'edit_pattern', 'Settings'],
    ] : []),
  ]
    .filter(([, path]) => path === 'user_menu' ? canEditUserMenu : path === 'storage' ? canStorage : can(tabPermission(path)))
    .map(([name, path, icon]) => ({ name, path: `${baseUrl}/${id}/${path}`, icon }));
  if (!tabs.length) return [];
  return [
    // No path/onClick/subMenus — SideNavItem's "label row" branch, styled via
    // the 'admin' SideNav style's `navLabel` (added alongside this).
    { name: `pattern · ${pattern.name || id}` },
    ...tabs,
  ];
};
