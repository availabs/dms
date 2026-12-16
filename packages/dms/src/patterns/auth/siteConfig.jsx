import React from "react";
import {Navigate, useLocation} from "react-router";
import UI from "../../ui";
import {getPatternTheme, getAdminTheme, ThemeContext} from "../../ui/useTheme";
import { AccountLayout } from "./components/AccessLayout";
import authFormat from "./auth.format.js";
import { lazyComponent } from "../../utils/lazyComponent";
import { siteCan, VIEW_PATTERN_LIST, AUTH_USERS, AUTH_GROUPS } from "../../dms-manager/auth/admin";
import { setAuthRequestScope } from "./api";
import { canOpenManagePage } from "../../dms-manager/auth/permissions";
import { siteHomePath } from "../../utils/patternMounts";

// Code-split: auth pages load only when an auth route renders. See
// planning/tasks/completed/bundle-split-initial-graph.md.
const AuthLogin = lazyComponent('auth/AuthLogin', () => import("./pages/authLogin"));
const AuthLogout = lazyComponent('auth/AuthLogout', () => import("./pages/authLogout"));
const AuthSignup = lazyComponent('auth/AuthSignup', () => import("./pages/authSignup"));
const AuthResetPassword = lazyComponent('auth/AuthResetPassword', () => import("./pages/authResetPassword"));
const AuthForgotPassword = lazyComponent('auth/AuthForgotPassword', () => import("./pages/authForgotPassword"));
const AuthVerifyEmail = lazyComponent('auth/AuthVerifyEmail', () => import("./pages/authVerifyEmail"));
const AuthDevice = lazyComponent('auth/AuthDevice', () => import("./pages/authDevice"));
const AuthUpload = lazyComponent('auth/AuthUpload', () => import("./pages/authUpload"));
// The Access pages (access/*.jsx; planning/tasks/current/access-pages-build-from-v6-designs.md)
const AccessShell = lazyComponent('auth/AccessShell', () => import("./access/AccessShell"));
const Overview = lazyComponent('auth/AccessOverview', () => import("./access/overview"));
const People = lazyComponent('auth/AccessPeople', () => import("./access/people"));
const Person = lazyComponent('auth/AccessPerson', () => import("./access/person"));
const Groups = lazyComponent('auth/AccessGroups', () => import("./access/groups"));
const Group = lazyComponent('auth/AccessGroup', () => import("./access/group"));
const AccessMap = lazyComponent('auth/AccessMap', () => import("./access/accessMap"));
const SignIns = lazyComponent('auth/AccessSignIns', () => import("./access/signIns"));
const AllPeople = lazyComponent('auth/AccessAllPeople', () => import("./access/allPeople"));
const AllPerson = lazyComponent('auth/AccessAllPerson', () => import("./access/allPerson"));
const AllSitesList = lazyComponent('auth/AccessAllSites', () => import("./access/allSitesList"));
const AllGroups = lazyComponent('auth/AccessAllGroups', () => import("./access/allGroups"));
const AllSignIns = lazyComponent('auth/AccessAllSignIns', () => import("./access/allSignIns"));
const Account = lazyComponent('auth/Account', () => import("./access/account"));
const AuthAccessLog = lazyComponent('auth/AuthAccessLog', () => import("./pages/authAccessLog"));
import {cloneDeep, merge} from "lodash-es";


let authImgI = null;

// The manage routes' shell. Your account is for everyone signed in and wears the site's own theme
// (the auth pattern's, as the sign-in pages do); everything else is the Access shell, in the theme
// site admin uses (access/AccessShell.jsx).
const ManageShell = ({children, theme, accountTheme, siteHome, apiUpdate, ...shell}) => {
    const location = useLocation();
    if (/\/manage\/account(\/|$)/.test(location.pathname)) {
        return (
            <ThemeContext.Provider value={{theme: accountTheme, UI}}>
                <AccountLayout siteHome={siteHome}>{children}</AccountLayout>
            </ThemeContext.Provider>
        );
    }
    return (
        <ThemeContext.Provider value={{theme, UI}}>
            <AccessShell {...shell} siteHome={siteHome} apiUpdate={apiUpdate}>{children}</AccessShell>
        </ThemeContext.Provider>
    );
}

const AuthLayout = ({children, theme, imgI}) => {
    const {Layout, LayoutGroup} = UI;
    const pages = theme?.auth?.authPages || {};
    const sg = pages.sectionGroup?.default || {};
    // mny's own theme (mny/auth.js) sets a real `wrapper4ImgList` — that's
    // the signal it wants the existing two-column split (form + a rotating
    // hazard-photo panel) preserved exactly as it renders today. Every theme
    // that doesn't set one (the default/tessera path, and any theme that
    // hasn't done its own auth-page pass yet) gets the mockups' single
    // centered card instead, with NO SideNav/TopNav chrome at all — Layout's
    // sidenav/topnav visibility is one GLOBAL on/off switch
    // (`layout.options.sideNav.size`), not something one `<Layout>` instance
    // can turn off on its own, so the bare path skips Layout entirely rather
    // than fighting that gate (2026-09-18).
    const isSplit = Array.isArray(sg.wrapper4ImgList) && sg.wrapper4ImgList.length > 0;

    if (isSplit) {
        return (
            <Layout activeStyle={'auth'} topNavActiveStyle={'auth'}>
                <LayoutGroup activeStyle={'auth'}>
                    <div className={sg.wrapper3}>
                        {children}
                    </div>
                    <div className={sg.wrapper4}>
                        <div
                            className={sg.wrapper4Img}
                            style={{ backgroundImage: `url(${sg.wrapper4ImgList[imgI]})` }}
                        />
                    </div>
                </LayoutGroup>
            </Layout>
        )
    }

    return (
        <div className={pages.bareWrapper}>
            <div className={pages.bareBand}>
                <div className="t6-sheet-fade" />
                {/* `relative` lifts the page above the absolutely-positioned
                    fade — without it the grid paints over every page's card
                    (positioned elements paint after in-flow ones). */}
                <div className={pages.bareContent ?? 'relative w-full'}>
                    {children}
                </div>
            </div>
        </div>
    )
}
const authConfig = ({
  app = "default-app",
  baseUrl = '/dms_auth',
  adminPath,
    pattern,
  themes = {},
  API_HOST = '',
  ssrCollect,
}) => {

  baseUrl = baseUrl === '/' ? '' : baseUrl;
    // Every auth call from now on names this site, so the server judges the auth verbs on its site row (api.js)
    setAuthRequestScope({ app });
    // hard coding mny_admin for dev, needs to come from pattern
    const theme = getPatternTheme(themes, pattern, ssrCollect); //getPatternTheme(themes, {...pattern, theme: {selectedTheme: ''}});
    if (authImgI === null) {
        const totalImages = theme?.auth?.authPages?.sectionGroup?.default?.wrapper4ImgList?.length || 0;
        authImgI = Math.floor(Math.random() * totalImages);
    }
  // ----------------------
  return {
    app,
    baseUrl,
    format: { ...authFormat, app },
    children: [
      {
        type: (props) => {
          return (

              <ThemeContext.Provider value={{theme, UI}}>
                  <AuthLayout theme={theme} imgI={authImgI}>
                      {props.children}
                  </AuthLayout>
              </ThemeContext.Provider>

          )
        },
        action: 'list',
        path: `/*`,
        children: [
            {
                type: (props) => {
                    return (
                        <div className={theme?.auth?.authPages?.landing ?? 'flex flex-col gap-3'}>
                            Admin

                        </div>
                    )
                },
                path: `/*`,

            },
          {
              type: props => <AuthLogin {...props} disableSignup={!!pattern?.disable_signup} />,
              path: "login",
          },
          {
              type: props => <AuthLogout {...props} />,
              path: "logout",
          },
          {
              type: props => <AuthSignup {...props} disableSignup={!!pattern?.disable_signup} adminPath={adminPath} />,
              path: "signup",
          },
            {
              type: props => <AuthResetPassword {...props} />,
              path: "password/reset",
          },
          {
              type: props => <AuthForgotPassword {...props} />,
              path: "password/forgot",
          },
          {
              // the new tenant's welcome email links here (pages/authVerifyEmail.jsx)
              type: props => <AuthVerifyEmail {...props} />,
              path: "verify-email",
          },
          {
              // a program (the dms MCP server, `dms login`) asks to act as the signed-in user (pages/authDevice.jsx)
              type: props => <AuthDevice {...props} />,
              path: "device",
          },
          {
              // an agent's upload link: the signed-in person drops files into a static app or theme draft
              // (pages/authUpload.jsx; dms-server src/file_intake)
              type: props => <AuthUpload {...props} API_HOST={API_HOST} />,
              path: "upload",
          },
        ]
      }
    ]
  }
}

const manageAuthConfig = ({
  app = "default-app",
  baseUrl = '/dms_auth',
  adminPath='/',
  themes = {},
  pattern,
  adminPatternRow,
  adminThemeSource,
  authPermissions = {},
  adminAuthPermissions = {},
  datasources = [],
  // the site's pattern rows: "View site" / "Back to site" go to the site's home on this host
  sitePatterns = [],
  API_HOST,
  isMultiTenant = false,
  // the host's normalized subdomain ('' on the root domain; render/spa/utils pattern2routes)
  subdomain = '',
  // the tenant this host belongs to ('' on the platform root; utils/hostResolver.js)
  tenantSubdomain = subdomain,
  ssrCollect,
}) => {

    baseUrl = baseUrl === '/' ? '' : baseUrl;
    setAuthRequestScope({ app });

    const base = `${baseUrl}/manage`;
    // Where "Manage access" on Your account goes: the Access pages, for someone who may open them
    const accessPathFor = (user) => (canOpenManagePage(user, app, AUTH_USERS, adminAuthPermissions)
        || canOpenManagePage(user, app, AUTH_GROUPS, adminAuthPermissions) ? base : null);
    // "View site" (Access) and "Back to site" (Account): the site's home on this host, not a bare "/",
    // which is wrong where nothing is mounted at the root. The auth and admin mounts are tools, not the site.
    const siteHome = siteHomePath(sitePatterns, subdomain, {
        excludeIds: [pattern?.id, adminPatternRow?.id], excludePaths: [adminPath],
    });
    // "Back to site admin" in the Access band: only for someone who can open the site list there.
    const canSiteAdmin = (user) => siteCan(user, app, adminAuthPermissions, VIEW_PATTERN_LIST);
    // The site's Access tab (the Admin pattern's, which edits the site row), for the open-auth warning
    const accessPatternId = adminPatternRow?.id || pattern?.id;
    const patternAccessUrl = (id) => `${adminPath.replace(/\/+$/, '')}/manage_pattern/${id}/permissions`;
    const authAccessUrl = accessPatternId ? patternAccessUrl(accessPatternId) : null;
    // Where a row's access is edited whole: the site's, or a pattern's own Access tab. A data
    // environment has no tab of its own here, so it gets no link.
    const accessUrlFor = (container) => (container.isSite ? authAccessUrl
        : container.kind === 'pattern' ? patternAccessUrl(container.id) : null);
    // the pattern type whose format declares the site row's verbs: the admin row's own
    const siteVerbsType = adminPatternRow?.pattern_type || 'admin';

    // Same theme as the admin pattern's pages (Sites/Themes/Pattern Editor):
    // the library default plus this auth pattern's theme's `admin` key (its
    // logo) — see getAdminTheme. The login pages above use the auth theme
    // whole (incl. its `auth` key); these manage pages don't.
    // (or the saved admin row's theme, once it selects one — pattern2routes).
    const theme = getAdminTheme(themes, adminThemeSource || pattern, ssrCollect);
    // Emails sent from these pages (Users: add user / reset password) carry the
    // auth theme's branding, like the login pages' emails — not the admin theme's.
    const authTheme = getPatternTheme(themes, pattern);
    const emailTheme = {
        ...(authTheme?.auth?.emailTheme || {}),
        logoUrl:   authTheme?.auth?.emailTheme?.logoUrl || authTheme?.logo?.img || '',
        logoTitle: authTheme?.logo?.title || '',
    };

  // ----------------------
  return {
    app,
    baseUrl: `${baseUrl}/manage`,
    format: { ...authFormat, app },
    children: [
      {
        type: (props) => (
            <ManageShell theme={theme} accountTheme={authTheme} siteHome={siteHome} apiUpdate={props.apiUpdate}
                app={app} base={base} authBase={baseUrl} adminPath={adminPath} canSiteAdmin={canSiteAdmin}
                sitePatterns={sitePatterns} sitePermissions={adminAuthPermissions} siteType={siteVerbsType}
                accessUrlFor={accessUrlFor} emailTheme={emailTheme} subdomain={subdomain}>
                {props.children}
            </ManageShell>
        ),
        action: 'list',
        path: `/*`,
        children: [
          {
            type: () => <Overview />,
            path: "",
          },
          { type: () => <People />, reqPermissions: ['auth-users'], path: "people" },
          { type: props => <Person params={props.params} />, reqPermissions: ['auth-users'], path: "people/:id" },
          { type: () => <Groups />, reqPermissions: ['auth-groups'], path: "groups" },
          { type: props => <Group params={props.params} />, reqPermissions: ['auth-groups'], path: "groups/:name" },
          { type: () => <AccessMap />, path: "map" },
          { type: () => <SignIns />, reqPermissions: ['auth-users'], path: "sign_ins" },
          // every site: holders of `all-sites` on this site, checked by each page and by the server
          { type: () => <AllPeople />, path: "all/people" },
          { type: props => <AllPerson params={props.params} />, path: "all/people/:email" },
          { type: () => <AllSitesList />, path: "all/sites" },
          { type: () => <AllGroups />, path: "all/groups" },
          { type: () => <AllSignIns />, path: "all/sign_ins" },
          // Your account: everyone signed in
          ...[['profile', 'account'], ['sign_in', 'account/sign_in'], ['access', 'account/access']].map(([tab, path]) => ({
            type: () => <Account tab={tab} accountBase={`${base}/account`} accessPathFor={accessPathFor}
                app={app} sitePatterns={sitePatterns} siteType={siteVerbsType} />,
            path,
          })),
          // the old addresses, still linked from menus and themes
          { type: () => <Navigate to={`${base}/people`} replace />, path: "users" },
          { type: () => <Navigate to={`${base}/account`} replace />, path: "profile" },
          // routed, and out of the nav: it is not part of Access (owner 2026-12-10)
          {
            type: props => <AuthAccessLog {...props} app={app} API_HOST={API_HOST} />,
            path: "access-log",
          },
        ]
      }
    ]
  }
}
const config = [authConfig, manageAuthConfig]
export default config
