import React from "react";
import { Link, NavLink } from "react-router";
import { ThemeContext } from "../../../ui/useTheme";
import { useAuth } from "../context";

// The auth pattern's two manage shells (src/dms/planning/tasks/completed/auth-admin-ui-separation.md;
// mockups design_system_v6/pages/access-*.html and account-profile.html). Site admin (the admin
// pattern) keeps its SideNav; these two look like separate places on purpose:
//   AccessLayout  — Users / Groups / Access log: a dark top band and tabs, no SideNav.
//   AccountLayout — Profile: one narrow personal page, no admin links.
// Classes come from `theme.auth.authPages.access` / `.account` (auth/defaultTheme.js).

// Access: who can do what on this site.
//   tabs        [{name, path, icon}], already filtered to what the user may open
//   adminPath   "Back to site admin", top left: Access is entered from site admin's menu, so it
//               returns there. Only when `showSiteAdmin`; otherwise "View site" is the way out.
//   siteHome    "View site", top right, for everyone (manageAuthConfig: utils/patternMounts siteHomePath)
//   accountPath the avatar's link
export function AccessLayout({ children, tabs = [], adminPath, showSiteAdmin, accountPath, siteHome = '/' }) {
    const { theme, UI } = React.useContext(ThemeContext) || {};
    const { Icon, ThemeToggle } = UI || {};
    const { user } = useAuth();
    const a = theme?.auth?.authPages?.access || {};
    return (
        <div className={a.wrapper}>
            <header className={a.band}>
                <div className={a.bandInner}>
                    {showSiteAdmin && adminPath ? (
                        <>
                            <Link to={adminPath} className={a.backLink} title="Back to site admin">
                                <Icon icon="ArrowLeft" className={a.backIcon} />
                                <span className={a.backText}>Back to site admin</span>
                            </Link>
                            <span className={a.bandDivider} />
                        </>
                    ) : null}
                    <span className={a.brand}>
                        <span className={a.brandMark}><Icon icon="Key" className={a.brandIcon} /></span>
                        <span className={a.brandTitle}>Access</span>
                    </span>
                    <span className={a.spacer} />
                    <Link to={siteHome} className={a.viewSiteLink} title="View site">
                        View site
                        <Icon icon="ArrowUpRight" className={a.viewSiteIcon} />
                    </Link>
                    {ThemeToggle ? <ThemeToggle buttonStyle="themeToggleOnDark" /> : null}
                    {user?.authed ? (
                        <Link to={accountPath} className={a.avatar} title="Your account">
                            {(user.email || '?')[0].toLowerCase()}
                        </Link>
                    ) : null}
                </div>
            </header>
            <nav className={a.tabBar}>
                <div className={a.tabBarInner}>
                    {tabs.map(tab => (
                        <NavLink key={tab.path} to={tab.path} end
                                 className={({ isActive }) => isActive ? a.tabActive : a.tab}>
                            {tab.icon ? <Icon icon={tab.icon} className={a.tabIcon} /> : null}
                            {tab.name}
                        </NavLink>
                    ))}
                </div>
            </nav>
            <main className={a.main}>
                <div className={a.content}>{children}</div>
            </main>
        </div>
    );
}

// Account: the signed-in person's own page. "Back to site" and the dark-mode toggle only.
export function AccountLayout({ children, siteHome = '/' }) {
    const { theme, UI } = React.useContext(ThemeContext) || {};
    const { Icon, ThemeToggle } = UI || {};
    const a = theme?.auth?.authPages?.account || {};
    return (
        <div className={a.wrapper}>
            <header className={a.header}>
                <div className={a.headerInner}>
                    <Link to={siteHome} className={a.backLink}>
                        <Icon icon="ArrowLeft" className={a.backIcon} />
                        Back to site
                    </Link>
                    <span className={a.spacer} />
                    {ThemeToggle ? <ThemeToggle /> : null}
                </div>
            </header>
            <main className={a.main}>
                <div className={a.fade} />
                <div className={a.content}>{children}</div>
            </main>
        </div>
    );
}
