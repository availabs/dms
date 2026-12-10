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
import { ThemeContext } from '../src/ui/useTheme'
import defaultTheme from '../src/ui/defaultTheme'
import { AuthContext } from '../src/patterns/auth/context'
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
                <AccessContext.Provider value={access}>
                    <Routes><Route path={route} element={element} /></Routes>
                </AccessContext.Provider>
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
        const out = text(render(paths.person(7), `${base}/people/:id`, <Person />))
        expect(out).toContain('ana@t')
        expect(out).toContain('Edit Page Content')
        expect(out).toContain('Edit Page Permissions')
        expect(out).toContain('Editors')
    })
    it('a person not on the site says so', () => {
        expect(text(render(paths.person(99), `${base}/people/:id`, <Person />))).toContain('Not on this site')
    })
    it('groups: empty and ungranted groups first', () => {
        const out = text(render(paths.groups, paths.groups, <Groups />))
        expect(out).toContain('To check')
        expect(out).toContain('shared with 1 other site')
        expect(out).not.toContain('public')
    })
    it('a group: its verbs, its exception, its people', () => {
        const out = text(render(paths.group('Editors'), `${base}/groups/:name`, <Group />))
        expect(out).toContain('Edit Page Content')
        expect(out).toContain('1 exception')
        expect(out).toContain('ana@t')
    })
    it('the admins group is said to have full access', () => {
        expect(text(render(paths.group('demo Admin'), `${base}/groups/:name`, <Group />))).toContain('full access to the site')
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
        expect(text(render(paths.allPerson('ana@t'), `${base}/all/people/:email`, <AllPerson />))).toContain('Loading')
        expect(text(render(paths.allSites, paths.allSites, <AllSitesList />))).toContain('Sites')
        expect(text(render(paths.allGroups, paths.allGroups, <AllGroups />))).toContain('All groups')
        expect(text(render(paths.allSignIns, paths.allSignIns, <AllSignIns />))).toContain('All sign-ins')
    })
    it('all-sites pages refuse anyone outside the platform group', () => {
        const html = renderToStaticMarkup(
            <MemoryRouter initialEntries={[paths.allPeople]}>
                <ThemeContext.Provider value={{ theme: {}, UI }}>
                    <AuthContext.Provider value={auth}>
                        <AccessContext.Provider value={{ ...access, isPlatform: false }}><AllPeople /></AccessContext.Provider>
                    </AuthContext.Provider>
                </ThemeContext.Provider>
            </MemoryRouter>
        )
        expect(text(html)).toContain('Only the platform group')
    })
    it('the shell: both nav groups for the platform group, site admin when allowed, the page inside', () => {
        const html = renderToStaticMarkup(
            <MemoryRouter initialEntries={[paths.people]}>
                <ThemeContext.Provider value={{ theme: defaultTheme, UI }}>
                    <AuthContext.Provider value={auth}>
                        <AccessShell app="demo" base={base} adminPath="/admin" canSiteAdmin={() => true} siteHome="/" sitePatterns={[]} sitePermissions={{}}>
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
    it('your account: three tabs, and nothing about other people', () => {
        const page = (tab) => text(render(`${base}/account`, `${base}/account`, <Account tab={tab} accountBase={`${base}/account`} accessPathFor={() => base} app="demo" />))
        expect(page('profile')).toMatch(/Profile.*Sign-in.*Your access/)
        expect(page('profile')).toContain('Manage access')
        expect(page('sign_in')).toContain('Change password')
        expect(page('access')).toContain('Loading your access')
    })
})
