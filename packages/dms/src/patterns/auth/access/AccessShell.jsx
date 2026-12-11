import React from 'react'
import { Link, useLocation } from 'react-router'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { AuthContext } from '../context'
import { callAuthServer } from '../api'
import { canOpenManagePage } from '../../../dms-manager/auth/permissions'
import { patternVerbs, getPatternType } from '../../registry'
import { AccessContext } from './AccessContext'
import { accessTheme } from './access.theme'
import { describeContainers } from './accessModel'

const AUTH_USERS = 'auth-users'
const AUTH_GROUPS = 'auth-groups'
// (the all-sites pages: see ALL_SITES below)
// The verb that opens the all-sites pages: held only by a person the site row names (dms-server
// routes/auth/grants.js EXPLICIT_VERBS). The server decides; this only shows or hides the nav.
const ALL_SITES = 'all-sites'

const CRUMBS = {
    '': 'overview', people: 'people', groups: 'groups', map: 'access map', sign_ins: 'sign-ins',
    'all/people': 'all sites · people', 'all/sites': 'all sites · sites', 'all/groups': 'all sites · groups', 'all/sign_ins': 'all sites · sign-ins',
}

// The Access shell: the Layout site admin uses, with a SideNav in two groups.
//   this site   overview · people · groups · access map · sign-ins
//   all sites   all people · sites · all groups · all sign-ins      (holders of all-sites)
// It loads this site's people, groups and access summary once and hands them to every page
// (AccessContext), so a count on the Overview and the list it opens are the same rows.
//
// The live user from AuthContext, not the route's `props.user`: these routes load no data, so nothing
// re-renders the wrapper once the real groups replace the placeholder seeded on refresh.
export default function AccessShell({ children, app, base, adminPath, canSiteAdmin = () => false, siteHome = '/', sitePatterns = [], sitePermissions = {}, siteType = 'admin', accessUrlFor = () => null, emailTheme = {}, authBase = '', apiUpdate = null, subdomain = '' }) {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { Layout, LayoutGroup, ThemeToggle, Icon } = UI
    const { user, AUTH_HOST, PROJECT_NAME } = React.useContext(AuthContext) || {}
    const location = useLocation()

    const canUsers = canOpenManagePage(user, app, AUTH_USERS, sitePermissions)
    const canGroups = canOpenManagePage(user, app, AUTH_GROUPS, sitePermissions)
    const isPlatform = !!user?.authed && user.id != null && [].concat(sitePermissions?.users?.[user.id] || []).includes(ALL_SITES)
    const ready = !!user?.authed && !user?.isAuthenticating

    const [data, setData] = React.useState({ users: null, counts: null, groups: null, summary: null, summaryLoading: true, may: {}, errors: {} })
    const latest = React.useRef(0)   // the newest load: an older one's answers are dropped
    const load = React.useCallback(async () => {
        if (!ready || !(canUsers || canGroups)) return
        const body = { token: user.token, project: PROJECT_NAME }
        const ask = (path) => callAuthServer(`${AUTH_HOST}${path}`, body).catch(() => ({ error: 'Cannot contact the authentication server.' }))
        // The summary is the slow one (it reads every row of the site that carries grants), so the lists
        // do not wait for it: people and groups show as soon as they arrive, and what the summary says
        // about each (`summaryLoading`) fills in after.
        const run = ++latest.current
        const put = (patch, errors) => { if (run === latest.current) setData(d => ({ ...d, ...patch, errors: { ...d.errors, ...errors } })) }
        setData(d => ({ ...d, summaryLoading: true }))
        const lists = Promise.all([
            canUsers ? ask('/users/byProject') : Promise.resolve({ users: [], counts: null }),
            ask('/groups/byproject'),
        ]).then(([people, groups]) => put({
            users: people.error ? [] : people.users || [], counts: people.error ? null : people.counts || null,
            // what else the server would let this person do from these pages (create users, set passwords)
            may: people.error ? {} : people.may || {},
            groups: groups.error ? [] : (groups.groups || []),
        }, { people: people.error, groups: groups.error }))
        const access = ask('/access/summary').then(summary => put({ summary: summary.error ? null : summary, summaryLoading: false }, { summary: summary.error }))
        await Promise.all([lists, access])
    }, [ready, canUsers, canGroups, user?.token, AUTH_HOST, PROJECT_NAME])
    React.useEffect(() => { load() }, [load])

    const containers = React.useMemo(() => describeContainers(data.summary, {
        patterns: sitePatterns, verbsFor: patternVerbs, siteType,
        typeName: (type) => getPatternType(type)?.admin?.defaultName || type,
    }), [data.summary, sitePatterns, siteType])

    const paths = React.useMemo(() => ({
        overview: base, people: `${base}/people`, person: (id) => `${base}/people/${encodeURIComponent(id)}`,
        groups: `${base}/groups`, group: (name) => `${base}/groups/${encodeURIComponent(name)}`,
        map: `${base}/map`, signIns: `${base}/sign_ins`,
        allPeople: `${base}/all/people`, allPerson: (email) => `${base}/all/people/${encodeURIComponent(email)}`,
        allSites: `${base}/all/sites`, allGroups: `${base}/all/groups`, allSignIns: `${base}/all/sign_ins`,
    }), [base])

    const navItems = [
        { name: 'access · this site' },
        { name: 'Overview', path: paths.overview, icon: 'Home' },
        ...(canUsers ? [{ name: 'People', path: paths.people, icon: 'User' }] : []),
        { name: 'Groups', path: paths.groups, icon: 'Group' },
        { name: 'Access map', path: paths.map, icon: 'Lock' },
        ...(canUsers ? [{ name: 'Sign-ins', path: paths.signIns, icon: 'ClockIcon' }] : []),
        ...(isPlatform ? [
            { name: 'access · all sites' },
            { name: 'All people', path: paths.allPeople, icon: 'Users' },
            { name: 'Sites', path: paths.allSites, icon: 'Globe' },
            { name: 'All groups', path: paths.allGroups, icon: 'Group' },
            { name: 'All sign-ins', path: paths.allSignIns, icon: 'ClockIcon' },
        ] : []),
        ...(canSiteAdmin(user) && adminPath ? [{ name: 'Site admin', path: adminPath, icon: 'Settings' }] : []),
    ]

    const rest = location.pathname.slice(base.length).split('/').filter(Boolean)
    const allSites = rest[0] === 'all'
    const crumbKey = allSites ? rest.slice(0, 2).join('/') : (rest[0] || '')
    const value = {
        ...data, containers, paths, app, user, canUsers, canGroups, isPlatform, reload: load, accessUrlFor, emailTheme, authBase, sitePermissions, apiUpdate, subdomain,
        loading: ready && (canUsers || canGroups) && data.groups === null,
    }

    return (
        <AccessContext.Provider value={value}>
            <Layout navItems={navItems} sideNavActiveStyle="admin">
                <div className={t.breadcrumbBar}>
                    <Link to={paths.overview} className={t.breadcrumbHome}>access</Link>
                    <span className={t.breadcrumbSep}>/</span>
                    <span className={t.breadcrumbCurrent}>{CRUMBS[crumbKey] || crumbKey.replace(/_/g, ' ')}</span>
                    <span className={t.breadcrumbSpacer} />
                    <div className={t.breadcrumbActions}>
                        <Link to={siteHome} className={t.breadcrumbLink}>View site<Icon icon="ArrowUpRight" className={t.breadcrumbLinkIcon} /></Link>
                        {ThemeToggle ? <ThemeToggle /> : null}
                    </div>
                </div>
                {!allSites && data.summary?.mode === 'log' && (
                    <div className={t.modeStrip} role="status">
                        <span className={t.modeDot} aria-hidden="true" />
                        <span>Rules are recorded, not enforced, on this site. What these pages show is what the rules say; a refusal is logged and let through.</span>
                    </div>
                )}
                <LayoutGroup activeStyle="adminContent">{children}</LayoutGroup>
            </Layout>
        </AccessContext.Provider>
    )
}
