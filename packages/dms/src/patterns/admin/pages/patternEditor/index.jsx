import React from 'react';
import {Link, useLocation, useNavigate} from 'react-router'
import {AdminContext} from "../../context";
import { ThemeContext } from '../../../../ui/useTheme';
import { patternEditorTheme } from './patternEditor.theme'
import { setResponseStatus } from '../../../../utils/requestScope';
import { siteCan, patternCan, tabPermission, PATTERN_EDITOR_PERMISSIONS, VIEW_PATTERN_LIST, EDIT_PATTERN, MANAGE_STORAGE } from '../../../../dms-manager/auth/admin';

import { PatternSettingsEditor } from "./default/settings";
import { PatternThemeEditor } from "./default/themeEditor";
import { PatternAccessEditor } from "./default/accessEditor";
import { PatternPagesEditor } from "./pages/pagesEditor";
import { SourcesTab } from "./pages/sourcesTab";
import { ActivityTab } from "./pages/activityTab";
import { StorageTab } from "./pages/storageTab";
import { PerfTab } from "./pages/perfTab";
import FormatManager from './formatManager';
import PageTemplateManagerPane from './pageTemplateManagerPane';
import MenusTab from './menusTab';
import { getPatternType } from '../../../registry';

const Alert = () => <div>A</div>

const navPages = [
  {
    name: 'Overview',
    path: 'overview',
    component: PatternSettingsEditor
  },
  {
    name: 'Theme',
    path: `theme`,
    component: PatternThemeEditor
  },
  {
    // Access = permissions (who can manage this pattern) + row filters
    // (which data rows its sections can see), merged onto one page per
    // design_system_v6/pages/admin-pattern-access.html (2026-09-20).
    name: 'Access',
    path: `permissions`,
    component: PatternAccessEditor
  }
]

const pagesTab = {
  name: 'Pages',
  path: 'pages',
  component: PatternPagesEditor
}

const sourcesTab = {
  name: 'Data Sources',
  path: 'sources',
  component: SourcesTab
}

// Menus: this pattern's user menu (the avatar menu's links) and, for page and
// datasets patterns, its side nav (menusTab.jsx). The user menu is either the site's Default
// menu (on the admin row) or its own (in its theme). Open to anyone who can edit
// either one; the tab gates each kind of save itself. siteConfig.jsx's sidenav
// list gates it the same way.
const userMenuTab = {
  name: 'Menus',
  path: 'user_menu',
  component: MenusTab
}

const activityTab = {
  name: 'Activity',
  path: 'activity',
  component: ActivityTab
}

// Performance runs of this pattern's pages, on the server, and their reports (pattern-perf-report-tab.md).
// edit-pattern, like the other tabs (tabPermission); the server's /_dms/perf routes judge it again.
const perfTab = {
  name: 'Performance',
  path: 'performance',
  component: PerfTab
}

// What this pattern's rows take up, and cleaning up its unused ones (orphan-sweeper.md, Phase 2). A
// site-level permission, manage-storage, not the pattern's: siteConfig.jsx's sidenav gates it the same way.
const storageTab = {
  name: 'Storage',
  path: 'storage',
  component: StorageTab
}

const PatternEditor = ({params, dataItems, item, format, attributes, apiUpdate, apiLoad, falcor, ...rest}) => {
  const { baseUrl, parentBaseUrl, app, user, authPath, authPermissions, adminPatternRow } = React.useContext(AdminContext);
  const { theme } = React.useContext(ThemeContext);
  const t = { ...patternEditorTheme, ...(theme?.admin?.patternEditor || {}) }
  const [tmpItem, setTmpItem] = React.useState(item);
  const {id, page} = params;
  const navigate = useNavigate();
  const location = useLocation();

  // Same site-level gate as the pattern list (editSite.jsx's SiteEdit):
  // logged-out users go to login, users without site admin access go home.
  // The per-pattern check below alone let anonymous users in, since a pattern
  // with no grants is treated as unrestricted.
  const hasSiteAccess = siteCan(user, app, authPermissions, VIEW_PATTERN_LIST);

  React.useEffect(() => {
    if (!user?.authed) {
      navigate(`${authPath}/login`, { state: { from: location.pathname } })
      return
    }

    // user is optimistically seeded from localStorage on refresh with a
    // placeholder groups:['public'] while the real groups load async
    // (see auth/providers.jsx) — don't judge access on that stale state.
    if (user?.isAuthenticating) return

    if (!hasSiteAccess) {
      navigate('/')
    }
  }, [user?.authed, user?.isAuthenticating, JSON.stringify(user?.groups)])

  if (!user?.authed || user?.isAuthenticating || !hasSiteAccess) {
    return null
  }

  // A pattern's id is a number: any other address here (`/list/access`, a mistyped link) names no pattern.
  // Checked before `item`, which is the first row when the address names none.
  if (!/^\d+$/.test(String(id ?? ''))) {
    setResponseStatus(404);
    return <div className={t.noAccess}>This admin page does not exist. <Link to={baseUrl || '/'} className={t.noAccessLink}>Go to the site's admin</Link></div>;
  }
  // Pattern gate: THIS pattern's own grants (plus site `*`), never the
  // site-level value alone. edit-pattern opens every tab but Access;
  // edit-pattern-permissions opens Access. See dms-manager/auth/admin.js.
  // The server returns a pattern row only to users it lets read it (view-page
  // or a pattern-level admin permission). Anyone else gets a stub the loader
  // drops, so `item` arrives empty — no id, no grants. Checking grants on that
  // would read as an "open" pattern, and a save from the blank form creates a
  // stray row instead of editing this one (found 2026-09-30), so stop here.
  // This also covers `${app} Admin` / site-`*` users whom the client lets in
  // but the pattern itself doesn't grant.
  if (!item?.id) {
    return <div className={t.noAccess}>This pattern could not be loaded for your account. It needs a grant on the pattern itself (View Page, Edit Pattern, Edit Pattern Permissions or Delete Pattern).</div>;
  }
  const can = perm => patternCan(user, app, authPermissions, item, perm);
  if (!PATTERN_EDITOR_PERMISSIONS.some(can)) {
    return <div className={t.noAccess}>You do not have permission to manage this pattern.</div>;
  }

  const allPages = [
    ...navPages,
    userMenuTab,
    ...(item.pattern_type === 'page' ? [pagesTab, sourcesTab, activityTab, perfTab] : []),
    storageTab,
    // the tabs the pattern's own type adds (patterns/registry.js admin.editorTabs)
    ...(getPatternType(item.pattern_type)?.admin?.editorTabs || []),
    ...(item.pages || []),
    ...(item.pattern_type === 'page' ? [
      { path: 'page_templates', name: 'Page Templates', component: PageTemplateManagerPane },
      { path: 'edit_pattern', name: 'Format Manager', component: FormatManager }
    ] : [])
  ];
  // No admin row yet → the stand-in is a core row with no grants, so only site `*` passes.
  const canEditUserMenu = can(EDIT_PATTERN)
    || patternCan(user, app, authPermissions, adminPatternRow || { pattern_type: 'admin' }, EDIT_PATTERN);
  const canStorage = siteCan(user, app, authPermissions, MANAGE_STORAGE);
  const pages = allPages.filter(d => d.path === 'user_menu' ? canEditUserMenu : d.path === 'storage' ? canStorage : can(tabPermission(d.path)));
  // No tab in the URL → the first one this user can use (Access, for an
  // edit-pattern-permissions-only user). A tab the user can't use is shown as
  // denied, not silently swapped for another.
  const requested = page ? allPages.find(d => d.path === page) : pages[0];
  const isTabDenied = Boolean(requested) && !pages.includes(requested);
  const PageComp = requested?.component || pages[0].component
  const currentTabName = requested?.name || page;
    return (
      <div className={t.wrapper}>
        <Breadcrumbs
          parentBaseUrl={parentBaseUrl}
          patternUrl={`${baseUrl}/${id}`}
          patternName={item.name}
          tabName={currentTabName}
        />
          <div className={t.content}>
           <div className={t.contentInner}>
            {isTabDenied ? (
              <div className={t.noAccess}>You do not have permission to use this tab.</div>
            ) : (
            // Keyed by the pattern: tabs seed their drafts from `value` once (the Overview's
            // `useImmer(value)`, Format Manager's attributes), so moving to another pattern's tab
            // without a reload (back/forward) would otherwise keep showing the previous pattern.
            // A reload of the same pattern keeps its id, so saving doesn't remount the tab.
            <PageComp
                key={item.id}
                app={item.app}
                type={item.type}
              value={item}
              onChange={(d) => d}
              attributes={attributes}
                apiUpdate={apiUpdate}
                apiLoad={apiLoad}
                falcor={falcor}
            />
            )}
           </div>
          </div>
      </div>
    )
}

export default PatternEditor

// `admin / <pattern name> / <tab>` — matches design_system_v6/pages/
// admin-pattern-overview.html's header trail and siteConfig.jsx's own
// AdminBreadcrumb (Sites/Themes level), replacing the old OL/LI +
// SVG-triangle-separator markup, which also had a real bug: its map callback
// shadowed the outer `page` string param with the loop variable of the same
// name, so the trail's second segment (`page.name`/`page.path` on a plain
// string) always rendered blank (2026-09-20).
const Breadcrumbs = ({parentBaseUrl, patternUrl, patternName, tabName}) => {
    const { theme, UI } = React.useContext(ThemeContext);
    const { ThemeToggle } = UI || {};
    const t = { ...patternEditorTheme, ...(theme?.admin?.patternEditor || {}) }

  return (
      <div className={t.breadcrumbBar}>
        <Link to={parentBaseUrl || '/'} className={t.breadcrumbHomeLink}>admin</Link>
        <span className={t.breadcrumbSep}>/</span>
        <Link to={patternUrl} className={t.breadcrumbLink}>{patternName || 'pattern'}</Link>
        <span className={t.breadcrumbSep}>/</span>
        <span className={t.breadcrumbCurrent}>{tabName}</span>
        <span className='flex-1' />
        <div className={t.breadcrumbActions}>
          <ThemeToggle />
        </div>
      </div>
  )
}
