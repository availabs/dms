import React from "react";
import {useLocation} from "react-router";
import UI from "../../ui";
import {getPatternTheme, getAdminTheme, ThemeContext} from "../../ui/useTheme";
import { AccessLayout, AccountLayout } from "./components/AccessLayout";
import authFormat from "./auth.format.js";
import { lazyComponent } from "../../utils/lazyComponent";
import { useAuth } from "./context";
import { siteCan, VIEW_PATTERN_LIST, AUTH_USERS, AUTH_GROUPS } from "../../utils/adminPermissions";
import { setAuthRequestScope } from "./api";
import OpenAuthWarning from "./components/OpenAuthWarning";
import { canOpenManagePage } from "../../utils/auth";
import { siteHomePath } from "../../utils/patternMounts";

// Code-split: auth pages load only when an auth route renders. See
// planning/tasks/completed/bundle-split-initial-graph.md.
const AuthLogin = lazyComponent('auth/AuthLogin', () => import("./pages/authLogin"));
const AuthLogout = lazyComponent('auth/AuthLogout', () => import("./pages/authLogout"));
const AuthSignup = lazyComponent('auth/AuthSignup', () => import("./pages/authSignup"));
const AuthUsers = lazyComponent('auth/AuthUsers', () => import("./pages/authUsers"));
const AuthGroups = lazyComponent('auth/AuthGroups', () => import("./pages/authGroups"));
const AuthResetPassword = lazyComponent('auth/AuthResetPassword', () => import("./pages/authResetPassword"));
const AuthForgotPassword = lazyComponent('auth/AuthForgotPassword', () => import("./pages/authForgotPassword"));
const AuthVerifyEmail = lazyComponent('auth/AuthVerifyEmail', () => import("./pages/authVerifyEmail"));
const Profile = lazyComponent('auth/Profile', () => import("./pages/profile"));
const AuthAccessLog = lazyComponent('auth/AuthAccessLog', () => import("./pages/authAccessLog"));
import {cloneDeep, merge} from "lodash-es";


let authImgI = null;

// Users / Groups / Access log render in the Access shell, Profile in the Account shell
// (components/AccessLayout.jsx; src/dms/planning/tasks/completed/auth-admin-ui-separation.md). Neither
// carries the admin SideNav: site admin is one link away, shown only to those who can use it.
// The live user from AuthContext, not the route's `props.user`: these manage routes load no
// data, so nothing re-renders the route wrapper once the real groups replace the placeholder
// `['public']` seeded on refresh, and permission-gated links would stay hidden (found 2026-09-30).
const ManageShell = ({children, buildTabs, canSiteAdmin, adminPath, accountPath, siteHome}) => {
    const { user } = useAuth();
    const location = useLocation();
    if (/\/profile\/?$/.test(location.pathname)) {
        return <AccountLayout siteHome={siteHome}>{children}</AccountLayout>;
    }
    return (
        <AccessLayout tabs={buildTabs(user)} adminPath={adminPath} showSiteAdmin={canSiteAdmin(user)} accountPath={accountPath} siteHome={siteHome}>
            {children}
        </AccessLayout>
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

    // The Access tabs `user` can open: each shows exactly when its page's own gate would let them
    // in (pages/useManagePageGate.js), so nobody lands on a page with no tabs. The Access log is
    // for admins only, as its server route (`${app} Admin` / AVAIL; pages/authAccessLog.jsx).
    const buildTabs = (user) => [
        ...(canOpenManagePage(user, app, AUTH_USERS, adminAuthPermissions) ? [{
            name: 'Users', path: `${baseUrl}/manage/users`, icon: 'User'
        }] : []),
        ...(canOpenManagePage(user, app, AUTH_GROUPS, adminAuthPermissions) ? [{
            name: 'Groups', path: `${baseUrl}/manage/groups`, icon: 'Group'
        }] : []),
        ...(canOpenManagePage(user, app, null, adminAuthPermissions) ? [{
            name: 'Access log', path: `${baseUrl}/manage/access-log`, icon: 'Shield'
        }] : []),
    ];
    // "View site" (Access) and "Back to site" (Account): the site's home on this host, not a bare "/",
    // which is wrong where nothing is mounted at the root. The auth and admin mounts are tools, not the site.
    const siteHome = siteHomePath(sitePatterns, subdomain, {
        excludeIds: [pattern?.id, adminPatternRow?.id], excludePaths: [adminPath],
    });
    // "Back to site admin" in the Access band: only for someone who can open the site list there.
    const canSiteAdmin = (user) => siteCan(user, app, adminAuthPermissions, VIEW_PATTERN_LIST);
    // The site's Access tab (the Admin pattern's, which edits the site row), for the open-auth warning
    const accessPatternId = adminPatternRow?.id || pattern?.id;
    const authAccessUrl = accessPatternId
        ? `${adminPath.replace(/\/+$/, '')}/manage_pattern/${accessPatternId}/permissions`
        : null;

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
        type: (props) => {
          return (
              <ThemeContext.Provider value={{theme, UI}}>
                  <ManageShell buildTabs={buildTabs} canSiteAdmin={canSiteAdmin} adminPath={adminPath} accountPath={`${baseUrl}/manage/profile`} siteHome={siteHome}>
                      {props.children}
                  </ManageShell>
              </ThemeContext.Provider>
          )
        },
        action: 'list',
        path: `/*`,
        children: [
          {
            type: props => <>
                <OpenAuthWarning app={app} authPermissions={adminAuthPermissions} editUrl={authAccessUrl} />
                <AuthUsers {...props} app={app} authPermissions={adminAuthPermissions} emailTheme={emailTheme} />
            </>,
            reqPermissions: ['auth-users'],
            path: "users",
          },
          {
            type: props => <>
                <OpenAuthWarning app={app} authPermissions={adminAuthPermissions} editUrl={authAccessUrl} />
                <AuthGroups {...props} authPermissions={adminAuthPermissions} />
            </>,
            reqPermissions: ['auth-groups'],
            path: "groups",
          },
            {
                type: props => <Profile {...props} buildTabs={buildTabs} />,
                path: "profile",
            },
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
