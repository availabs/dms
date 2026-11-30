import React from "react";
import {Link} from "react-router";
import {ThemeContext} from "../../../ui/useTheme";
import {AuthContext} from "../context";
import { rankUserGroups } from "../../../utils/auth";
import { PatternAuthContext } from "../../../utils/patternAuthContext";

// The signed-in person's own page, in the Account shell (components/AccessLayout.jsx AccountLayout;
// mockup design_system_v6/pages/account-profile.html): their groups on this site (from their
// sign-in, ranked like the user menu), reset password, sign out, and "Manage access" for those
// who may. Nothing here needs an admin grant.
//   buildTabs  the Access tabs a user may open (siteConfig.jsx); the first is where "Manage access" goes
export default function Profile ({ buildTabs }) {
    const {theme, UI} = React.useContext(ThemeContext);
    const { user, baseUrl } = React.useContext(AuthContext);
    const patternAuth = React.useContext(PatternAuthContext);
    const {Icon} = UI;
    const groups = rankUserGroups({ user, ...patternAuth });
    const accessPath = buildTabs?.(user)?.[0]?.path;
    const a = theme?.auth?.authPages?.account || {};

    if(!user?.authed) return <div className={a.notice}>Sign in to see your account.</div>

    return (
        <div>
            <div className={a.identity}>
                <span className={a.avatar}>{(user.email || '?')[0].toLowerCase()}</span>
                <div className={a.identityText}>
                    <h1 className={a.title}>{user.email}</h1>
                </div>
            </div>

            <section className={a.card}>
                <div className={a.row}>
                    <div className={a.rowText}>
                        <p className={a.label}>Password</p>
                        <p className={a.hint}>We'll email you a link to set a new one.</p>
                    </div>
                    <Link to={`${baseUrl}/password/reset`} className={a.action}>
                        <Icon icon="Key" className={a.actionIcon} />
                        Reset password
                    </Link>
                </div>
                <div className={a.row}>
                    <div className={a.rowText}>
                        <p className={a.label}>Your groups on this site</p>
                        {groups.length ? (
                            <div className={a.groups}>
                                {groups.map(g => <span key={g} className={a.group}>{g}</span>)}
                            </div>
                        ) : (
                            <p className={a.none}>None</p>
                        )}
                    </div>
                </div>
            </section>

            <div className={a.footer}>
                {!user.fake ? (
                    <Link to={`${baseUrl}/logout`} className={a.signOut}>
                        <Icon icon="Logout" className={a.actionIcon} />
                        Sign out
                    </Link>
                ) : null}
                <span className={a.spacer} />
                {accessPath ? (
                    <Link to={accessPath} className={a.manageLink}>
                        <Icon icon="Key" className={a.smallIcon} />
                        Manage access
                        <Icon icon="ArrowUpRight" className={a.smallIcon} />
                    </Link>
                ) : null}
            </div>
        </div>
    )
}
