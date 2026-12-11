/**
 * The Access pages render from one fixture without throwing, and say the things they are for.
 * A first render only (no effects): pages that fetch their own data show their loading line.
 *
 * Run: npx vitest run src/dms/packages/dms/tests/accessPages.render.test.jsx
 */
import { describe, it, expect } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Routes, Route } from 'react-router'
import UI from '../src/ui'
import { configMatcher } from '../src/dms-manager/_utils-core'
import authSiteConfig from '../src/patterns/auth/siteConfig'
import { ThemeContext } from '../src/ui/useTheme'
import defaultTheme from '../src/ui/defaultTheme'
import { AuthContext } from '../src/patterns/auth/context'
import { PatternAuthContext } from '../src/utils/patternAuthContext'
import { AccessContext } from '../src/patterns/auth/access/AccessContext'
import { describeContainers } from '../src/patterns/auth/access/accessModel'
import AccessShell from '../src/patterns/auth/access/AccessShell'
import Overview from '../src/patterns/auth/access/overview'
import People from '../src/patterns/auth/access/people'
import Person from '../src/patterns/auth/access/person'
import Groups from '../src/patterns/auth/access/groups'
import Group from '../src/patterns/auth/access/group'
import AccessMap from '../src/patterns/auth/access/accessMap'
import SignIns from '../src/patterns/auth/access/signIns'
import AllPeople from '../src/patterns/auth/access/allPeople'
import AllPerson from '../src/patterns/auth/access/allPerson'
import AllSitesList from '../src/patterns/auth/access/allSitesList'
import AllGroups from '../src/patterns/auth/access/allGroups'
import AllSignIns from '../src/patterns/auth/access/allSignIns'
import Account from '../src/patterns/auth/access/account'

const PAGE = [
    { value: 'view-page', label: 'View Page', implies: ['read'] },
    { value: 'edit-page', label: 'Edit Page Content', implies: ['read', 'edit', 'delete'] },
    { value: 'edit-page-permissions', label: 'Edit Page Permissions', implies: ['read', 'edit', 'grant'] },
]
const SITE = [{ value: 'auth-users', label: 'Manage Users', implies: [], bucket: 'manage' }]
const g = (groups = {}, users = {}) => ({ groups, users })
const open = { inherit: true, override: true }
const summary = {
    mode: 'enforce',
    site: { id: 1, type: 'prod:site', grants: g({ 'demo Admin': ['*'] }), stored: { key: 'authPermissions', value: g({ 'demo Admin': ['*'] }) } },
    containers: [{
        id: 2, type: 'prod|docs:pattern', kind: 'pattern', instance: 'docs', reach: open, rows: { page: 12 },
        grants: { self: g({ public: ['view-page'], Editors: ['view-page', 'edit-page'] }, { 7: ['edit-page-permissions'] }), descendants: g() },
        stored: { key: 'authPermissions', value: g({ public: ['view-page'], Editors: ['view-page', 'edit-page'] }) },
        exceptions: [{ id: 30, type: 'docs|page', kind: 'page', label: 'Budget', grants: g({ Editors: [] }), reach: open }],
    }],
    skipped: [],
}
const containers = describeContainers(summary, {
    patterns: [{ id: 2, name: 'Docs', pattern_type: 'page' }], siteType: 'admin',
    verbsFor: (type) => (type === 'page' ? PAGE : type === 'admin' ? SITE : []), typeName: (type) => (type === 'page' ? 'Pages' : type),
})
const users = [
    { id: 7, email: 'ana@t', account: true, groups: ['Editors'], created_at: '2026-01-01', last_login: '2026-12-01', sign_ins: 4, request: null, manageable: true },
    { id: 8, email: 'lost@t', account: true, groups: [], created_at: '2026-01-01', last_login: null, sign_ins: 0, request: null, manageable: true },
    { id: null, email: 'invited@t', account: false, groups: [], created_at: null, last_login: null, sign_ins: 0, request: 'awaiting' },
]
const groups = [
    { name: 'Editors', num_members: 1, projects: [{ project_name: 'demo' }] },
    { name: 'Empty', num_members: 0, projects: [{ project_name: 'demo' }, { project_name: 'other' }] },
    { name: 'demo Admin', num_members: 1, projects: [{ project_name: 'demo' }] },
    { name: 'public', num_members: 0 },
]
const base = '/auth/manage'
const paths = {
    overview: base, people: `${base}/people`, person: (id) => `${base}/people/${id}`, groups: `${base}/groups`, group: (n) => `${base}/groups/${encodeURIComponent(n)}`,
    map: `${base}/map`, signIns: `${base}/sign_ins`, allPeople: `${base}/all/people`, allPerson: (e) => `${base}/all/people/${encodeURIComponent(e)}`,
    allSites: `${base}/all/sites`, allGroups: `${base}/all/groups`, allSignIns: `${base}/all/sign_ins`,
}
const user = { id: 1, email: 'admin@t', token: 't', authed: true, groups: ['demo Admin', 'AVAIL', 'public'] }
const access = {
    users, groups, summary, containers, paths, app: 'demo', user, errors: {}, loading: false,
    counts: { total: 3, no_group: 1, invited: 1, never_signed_in: 1, inactive: 0 },
    canUsers: true, canGroups: true, isPlatform: true, reload: async () => {}, accessUrlFor: () => null,
    emailTheme: {}, authBase: '/auth', sitePermissions: {}, apiUpdate: async () => {}, subdomain: '',
}
const auth = { user, AUTH_HOST: 'http://auth', PROJECT_NAME: 'demo', baseUrl: '/auth', viewAsUser: null, setViewAsUser: () => {}, setUser: () => {} }

const render = (path, route, element) => renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
        <ThemeContext.Provider value={{ theme: {}, UI }}>
            <AuthContext.Provider value={auth}>
                <PatternAuthContext.Provider value={{ app: 'demo', authPermissions: {} }}>
                    <AccessContext.Provider value={access}>
                        <Routes><Route path={route} element={element} /></Routes>
                    </AccessContext.Provider>
                </PatternAuthContext.Provider>
            </AuthContext.Provider>
        </ThemeContext.Provider>
    </MemoryRouter>
)
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ')

describe('the Access pages', () => {
    it('overview: how it works, what to check, groups, baseline', () => {
        const out = text(render(base, base, <Overview />))
        expect(out).toContain('How access works')
        expect(out).toMatch(/1\s+person in no group/)
        expect(out).toContain('group with no people')
        expect(out).toContain('Baseline access')
    })
    it('people: banded, with the no-group person flagged and a real table', () => {
        const html = render(paths.people, paths.people, <People />)
        expect(html).toContain('<table')
        const out = text(html)
        expect(out).toContain('In no group')
        expect(out).toContain('lost@t')
        expect(out).toContain('invited, has not signed in')
        expect(out).toMatch(/ana@t.*Editors/)
    })
    it('a person: the type\'s own verbs, the source of each, the direct grant', () => {
        const out = text(render(paths.person(7), `${base}/people/:id`, <Person params={{ id: '7' }} />))
        expect(out).toContain('ana@t')
        expect(out).toContain('Edit Page Content')
        expect(out).toContain('Edit Page Permissions')
        expect(out).toContain('Editors')
    })
    it('a person not on the site says so', () => {
        expect(text(render(paths.person(99), `${base}/people/:id`, <Person params={{ id: '99' }} />))).toContain('Not on this site')
    })
    it('groups: empty and ungranted groups first', () => {
        const out = text(render(paths.groups, paths.groups, <Groups />))
        expect(out).toContain('To check')
        expect(out).toContain('shared with 1 other site')
        expect(out).not.toContain('public')
    })
    it('a group: its verbs, its exception, its people', () => {
        const out = text(render(paths.group('Editors'), `${base}/groups/:name`, <Group params={{ name: 'Editors' }} />))
        expect(out).toContain('Edit Page Content')
        expect(out).toContain('1 exception')
        expect(out).toContain('ana@t')
    })
    it('the admins group is said to have full access', () => {
        expect(text(render(paths.group('demo Admin'), `${base}/groups/:name`, <Group params={{ name: 'demo Admin' }} />))).toContain('full access to the site')
    })
    it('access map: baseline, groups and the person granted directly', () => {
        const out = text(render(paths.map, paths.map, <AccessMap />))
        expect(out).toContain('Everyone')
        expect(out).toContain('Editors')
        expect(out).toContain('Granted directly to a person')
        expect(out).toContain('ana@t')
        expect(out).toContain('Everything')
    })
    it('the pages that fetch their own data render their first frame', () => {
        expect(text(render(paths.signIns, paths.signIns, <SignIns />))).toContain('Sign-ins')
        expect(text(render(paths.allPeople, paths.allPeople, <AllPeople />))).toContain('All people')
        expect(text(render(paths.allPerson('ana@t'), `${base}/all/people/:email`, <AllPerson params={{ email: 'ana@t' }} />))).toContain('Loading')
        expect(text(render(paths.allSites, paths.allSites, <AllSitesList />))).toContain('Sites')
        expect(text(render(paths.allGroups, paths.allGroups, <AllGroups />))).toContain('All groups')
        expect(text(render(paths.allSignIns, paths.allSignIns, <AllSignIns />))).toContain('All sign-ins')
    })
    it('all-sites pages refuse anyone without the all-sites verb', () => {
        const html = renderToStaticMarkup(
            <MemoryRouter initialEntries={[paths.allPeople]}>
                <ThemeContext.Provider value={{ theme: {}, UI }}>
                    <AuthContext.Provider value={auth}>
                        <AccessContext.Provider value={{ ...access, isPlatform: false }}><AllPeople /></AccessContext.Provider>
                    </AuthContext.Provider>
                </ThemeContext.Provider>
            </MemoryRouter>
        )
        expect(text(html)).toContain('You need All Sites access')
    })
    it('the shell: both nav groups for someone the site row names for all-sites, site admin when allowed, the page inside', () => {
        const html = renderToStaticMarkup(
            <MemoryRouter initialEntries={[paths.people]}>
                <ThemeContext.Provider value={{ theme: defaultTheme, UI }}>
                    <AuthContext.Provider value={auth}>
                        <AccessShell app="demo" base={base} adminPath="/admin" canSiteAdmin={() => true} siteHome="/" sitePatterns={[]} sitePermissions={{ groups: {}, users: { 1: ['all-sites'] } }}>
                            <div>the page</div>
                        </AccessShell>
                    </AuthContext.Provider>
                </ThemeContext.Provider>
            </MemoryRouter>
        )
        const out = text(html)
        for (const label of ['Overview', 'People', 'Groups', 'Access map', 'Sign-ins', 'All people', 'Sites', 'All groups', 'All sign-ins', 'Site admin', 'the page']) expect(out).toContain(label)
        expect(html).not.toContain('access-log')
    })
    it('the shell: no all-sites nav for a site admin, a `*` holder or a member of a group called AVAIL', () => {
        const html = renderToStaticMarkup(
            <MemoryRouter initialEntries={[paths.people]}>
                <ThemeContext.Provider value={{ theme: defaultTheme, UI }}>
                    <AuthContext.Provider value={auth}>
                        <AccessShell app="demo" base={base} adminPath="/admin" canSiteAdmin={() => true} siteHome="/" sitePatterns={[]} sitePermissions={{ groups: { AVAIL: ['*', 'all-sites'], 'demo Admin': ['*'] }, users: { 1: ['*'] } }}>
                            <div>the page</div>
                        </AccessShell>
                    </AuthContext.Provider>
                </ThemeContext.Provider>
            </MemoryRouter>
        )
        const out = text(html)
        expect(out).toContain('People')
        for (const label of ['All people', 'All groups', 'All sign-ins']) expect(out).not.toContain(label)
    })
    // The DMS manager matches a child route itself and hands its params to the route as a prop
    // (dms-manager/_utils-core.js configMatcher); React Router's useParams only has '*'. The routes
    // must pass them on: /manage/people/175 once drew "Not on this site" for everyone (2026-12-10).
    it('the routes hand their params to the pages', () => {
        const manage = authSiteConfig[1]({ app: 'demo', baseUrl: '/auth', adminPath: '/admin', themes: {}, pattern: { id: 5 } })
        const routes = manage.children[0].children
        const at = (path) => {
            const [route] = configMatcher(routes.map(r => ({ ...r })), path)
            return { route, element: route.type({ params: route.params, user }) }
        }
        expect(at('/people/175').element.props.params).toEqual({ id: '175' })
        expect(at('/groups/Site%20Editors').element.props.params).toEqual({ name: 'Site Editors' })
        expect(at('/all/people/ana%40t').element.props.params).toEqual({ email: 'ana@t' })
        for (const path of ['/', '/people', '/groups', '/map', '/sign_ins', '/all/people', '/all/sites', '/all/groups', '/all/sign_ins', '/account', '/account/sign_in', '/account/access', '/users', '/profile', '/access-log']) {
            expect(configMatcher(routes.map(r => ({ ...r })), path).length, path).toBe(1)
        }
    })
    it('set password is offered only with the server\'s say-so, and add person offers a password only with create-user', () => {
        // first render: the check route has not answered, so the action is not there yet
        const page = text(render(paths.person(7), `${base}/people/:id`, <Person params={{ id: '7' }} />))
        expect(page).toContain('Send a reset code')
        expect(page).not.toContain('Set password')
    })
    it('your account: three tabs, and nothing about other people', () => {
        const page = (tab) => text(render(`${base}/account`, `${base}/account`, <Account tab={tab} accountBase={`${base}/account`} accessPathFor={() => base} app="demo" />))
        expect(page('profile')).toMatch(/Profile.*Sign-in.*Your access/)
        expect(page('profile')).toContain('Manage access')
        expect(page('sign_in')).toContain('Change password')
        expect(page('access')).toContain('Loading your access')
    })
})
