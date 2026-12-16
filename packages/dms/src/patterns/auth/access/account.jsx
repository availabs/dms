import React from 'react'
import { Link } from 'react-router'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { AuthContext } from '../context'
import { callAuthServer } from '../api'
import { rankUserGroups } from '../../../dms-manager/auth/permissions'
import { PatternAuthContext } from '../../../utils/patternAuthContext'
import { patternVerbs, getPatternType } from '../../registry'
import { ChangePassword, SignOutOtherDevices } from '../pages/profile'
import { accessTheme } from './access.theme'
import { PatternAccessTable, MarksLegend, Tags } from './parts'
import { describeContainers, personSources, accessPhrase } from './accessModel'

// What you can do on this site, read-only: the same per-pattern table as a person's page, cut down
// by the server to your own entries (dms-server /access/mine), with the group each line comes from.
function YourAccess({ app, sitePatterns, siteType }) {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { user, AUTH_HOST, PROJECT_NAME } = React.useContext(AuthContext)
    const [state, setState] = React.useState({ data: null, error: '' })
    React.useEffect(() => {
        if (!user?.token) return undefined
        let live = true
        callAuthServer(`${AUTH_HOST}/access/mine`, { token: user.token, project: PROJECT_NAME })
            .catch(() => ({ error: 'Cannot contact the authentication server.' }))
            .then(res => { if (live) setState(res.error ? { data: null, error: res.error } : { data: res, error: '' }) })
        return () => { live = false }
    }, [user?.token, AUTH_HOST, PROJECT_NAME])

    if (state.error) return <div className={t.error} role="alert">{state.error}</div>
    if (!state.data) return <div className={t.loading}>Loading your access…</div>
    const containers = describeContainers(state.data, {
        patterns: sitePatterns, verbsFor: patternVerbs, siteType,
        typeName: (type) => getPatternType(type)?.admin?.defaultName || type,
    })
    const sources = personSources({ id: user.id, groups: state.data.groups || [] })
    return (
        <>
            <div className={t.notice}>
                {accessPhrase(containers, sources, { summary: state.data, app }).text}. You get everything any of your groups gives, plus what everyone signed in has.
                To be given more, ask one of this site&apos;s admins.
            </div>
            <PatternAccessTable containers={containers} sources={sources} showSources />
            <MarksLegend />
        </>
    )
}

const TABS = [['profile', 'Profile', ''], ['sign_in', 'Sign-in', '/sign_in'], ['access', 'Your access', '/access']]

// Your account: for everyone signed in, in the site's own theme. Profile · Sign-in · Your access.
//   tab          'profile' | 'sign_in' | 'access'
//   accountBase  this page's path, the tabs hang off it
//   accessPathFor(user)  the Access pages, for someone who may open them (else null). Asked of the live
//                user from AuthContext: these routes load no data, so the route's own `user` is stale.
export default function Account({ tab = 'profile', accountBase, accessPathFor = () => null, app, sitePatterns = [], siteType }) {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const a = getComponentTheme(themeFromContext, 'auth.authPages.account')
    const { Icon, ThemeToggle } = UI
    const { user, baseUrl } = React.useContext(AuthContext)
    const patternAuth = React.useContext(PatternAuthContext)

    if (!user?.authed) return <div className={a.notice}>Sign in to see your account.</div>
    const groups = rankUserGroups({ user, ...patternAuth })
    const accessPath = accessPathFor(user)

    return (
        <div className={tab === 'access' ? t.accountWrapWide : t.accountWrap}>
            <div className={t.accountHead}>
                <span className={a.avatar}>{(user.email || '?')[0].toLowerCase()}</span>
                <div className={t.accountHeadText}>
                    <h1 className={a.title}>{user.email}</h1>
                </div>
                {accessPath ? (
                    <Link to={accessPath} className={a.manageLink}>
                        <Icon icon="Key" className={a.smallIcon} />
                        Manage access
                    </Link>
                ) : null}
            </div>
            <nav className={t.accountTabs} aria-label="Your account">
                {TABS.map(([key, label, path]) => (
                    <Link key={key} to={`${accountBase}${path}`} className={tab === key ? t.accountTabOn : t.accountTab} aria-current={tab === key ? 'page' : undefined}>{label}</Link>
                ))}
            </nav>

            {tab === 'profile' && (
                <section className={a.card}>
                    <div className={a.row}>
                        <div className={a.rowText}>
                            <p className={a.label}>Email</p>
                            <p className={a.value}>{user.email}</p>
                            <p className={t.scopeNote}>The same on every site you sign in to.</p>
                        </div>
                    </div>
                    <div className={a.row}>
                        <div className={a.rowText}>
                            <p className={a.label}>Your groups on this site</p>
                            {groups.length ? <div className={a.groups}><Tags items={groups} /></div> : <p className={a.none}>None</p>}
                        </div>
                    </div>
                    <div className={a.row}>
                        <div className={a.rowText}>
                            <p className={a.label}>Appearance</p>
                            <p className={t.scopeNote}>Light or dark, kept in this browser.</p>
                        </div>
                        <ThemeToggle />
                    </div>
                </section>
            )}

            {tab === 'sign_in' && (
                <>
                    <section className={a.card}>
                        <ChangePassword a={a} />
                        {!user.fake ? <SignOutOtherDevices a={a} /> : null}
                    </section>
                    {!user.fake ? (
                        <div className={a.footer}>
                            <Link to={`${baseUrl}/logout`} className={a.signOut}>
                                <Icon icon="Logout" className={a.actionIcon} />
                                Sign out
                            </Link>
                        </div>
                    ) : null}
                </>
            )}

            {tab === 'access' && <YourAccess app={app} sitePatterns={sitePatterns} siteType={siteType} />}
        </div>
    )
}
