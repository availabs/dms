// The Access pages' model (src/patterns/auth/access/accessModel.js): buckets, what a set of sources
// holds on a container, the rows that depart from it, and the list phrase built from the same read.
import { describe, it, expect } from 'vitest'
import {
    verbBucket, readAccess, accessPhrase, fullAccess, describeContainers, coverage, hasDirectAccess, groupHasGrants,
    groupSources, personSources, BASELINE, withGroupVerbs,
    exceptionCount,
} from '../src/patterns/auth/access/accessModel.js'

const PAGE = [
    { value: 'view-page', label: 'View Page', implies: ['read'] },
    { value: 'edit-page', label: 'Edit Page Content', implies: ['read', 'edit', 'delete'] },
    { value: 'publish-page', label: 'Publish Page', implies: ['read', 'edit'] },
    { value: 'edit-page-permissions', label: 'Edit Page Permissions', implies: ['read', 'edit', 'grant'] },
]
const TICKETS = [
    { value: 'view-page', label: 'View Tickets', implies: ['read'] },
    { value: 'create-page', label: 'Create Ticket', implies: ['read', 'create'] },
]
const open = { inherit: true, override: true }
const g = (groups = {}, users = {}) => ({ groups, users })
const container = (self, exceptions = [], verbs = PAGE) => ({ id: 1, verbs, grants: { self, descendants: g() }, exceptions, rows: { page: 3104, component: 9 } })

describe('verbBucket', () => {
    it('reads the bucket off implies; a declared bucket wins; nothing declared is change', () => {
        expect(PAGE.map(verbBucket)).toEqual(['see', 'change', 'change', 'manage'])
        expect(verbBucket({ value: 'download-source', implies: [], bucket: 'see' })).toBe('see')
        expect(verbBucket({ value: 'auth-users', implies: [], bucket: 'manage' })).toBe('manage')
        expect(verbBucket({ value: 'manage-storage', implies: [] })).toBe('change')
        expect(verbBucket({ value: 'x', implies: ['read'], bucket: 'nonsense' })).toBe('see')
    })
})

describe('readAccess', () => {
    it('a group over the baseline: one line per source that gives something', () => {
        const c = container(g({ public: ['view-page'], Editors: ['view-page', 'edit-page'] }))
        const a = readAccess(c, groupSources('Editors'))
        expect(a.lines.map(l => [l.source.label, l.verbs])).toEqual([['Everyone', ['view-page']], ['Editors', ['view-page', 'edit-page']]])
        expect([...a.held].sort()).toEqual(['edit-page', 'view-page'])
        expect(a.buckets).toEqual({ see: 'all', change: 'all', manage: 'none' })
        expect(a.everything).toBe(false)
        expect(a.baselineOnly).toBe(false)
    })
    it('held only through the baseline is marked baseline, and says so', () => {
        const a = readAccess(container(g({ public: ['view-page'], authenticated: ['edit-page'] })), groupSources('Viewers'))
        expect(a.buckets).toEqual({ see: 'baseline', change: 'baseline', manage: 'none' })
        expect(a.baselineOnly).toBe(true)
    })
    it('`*` is every declared verb', () => {
        const a = readAccess(container(g({ Owners: ['*'] })), groupSources('Owners'))
        expect(a.everything).toBe(true)
        expect(a.lines[0].everything).toBe(true)
        expect(a.buckets).toEqual({ see: 'all', change: 'all', manage: 'all' })
    })
    it('a type with no verb in a bucket: null, even holding everything', () => {
        const a = readAccess(container(g({ Staff: ['*'] }), [], TICKETS), groupSources('Staff'))
        expect(a.buckets).toEqual({ see: 'all', change: 'all', manage: null })
    })
    it('exceptions that stand for many rows keep their count; without one it is 1', () => {
        const c = container(g({ Staff: ['view-page'] }), [
            { id: 10, label: null, kind: 'component', count: 60794, grants: g({ Staff: ['view-page', 'edit-page'] }), reach: open },
            { id: 11, label: 'one page', kind: 'page', grants: g({ Staff: [] }), reach: open },
        ])
        const a = readAccess(c, groupSources('Staff'))
        expect(a.exceptions.map(e => [e.id, e.count])).toEqual([[10, 60794], [11, 1]])
        expect(exceptionCount(a)).toBe(60795)
    })
    it('exceptions: a row that adds a verb, one that removes all, one that cuts inheritance', () => {
        const c = container(g({ Staff: ['view-page', 'edit-page'] }), [
            { id: 10, label: 'adds', kind: 'page', grants: g({ Staff: ['view-page', 'edit-page', 'edit-page-permissions'] }), reach: open },
            { id: 11, label: 'removes', kind: 'page', grants: g({ Staff: [] }), reach: open },
            { id: 12, label: 'sealed', kind: 'page', grants: g({}, { 9: ['view-page'] }), reach: { inherit: false, override: true } },
            { id: 13, label: 'about someone else', kind: 'page', grants: g({ Other: ['view-page'] }), reach: open },
        ])
        const a = readAccess(c, groupSources('Staff'))
        expect(a.exceptions.map(e => [e.id, e.added, e.removed.sort(), e.sealed])).toEqual([
            [10, ['edit-page-permissions'], [], false],
            [11, [], ['edit-page', 'view-page'], false],
            [12, [], ['edit-page', 'view-page'], true],
        ])
        expect(a.buckets).toEqual({ see: 'part', change: 'part', manage: 'part' })
    })
    it('a row replaces a principal\'s entry, it does not add to it', () => {
        const c = container(g({ Staff: ['view-page', 'edit-page'] }), [{ id: 10, label: 'view only', kind: 'page', grants: g({ Staff: ['view-page'] }), reach: open }])
        expect(readAccess(c, groupSources('Staff')).exceptions[0].removed).toEqual(['edit-page'])
    })
    it('a person: the union of the baseline, every group and their own entry', () => {
        const c = container(g({ public: ['view-page'], Editors: ['edit-page'], Publishers: ['publish-page'] }, { 7: ['edit-page-permissions'] }),
            [{ id: 10, label: 'editors lose it', kind: 'page', grants: g({ Editors: [] }), reach: open }])
        const a = readAccess(c, personSources({ id: 7, groups: ['Editors', 'Publishers'] }))
        expect(a.everything).toBe(true)
        expect(a.lines.map(l => l.source.label)).toEqual(['Everyone', 'Editors', 'Publishers', 'direct access'])
        // the other sources still hold on that page: only what Editors alone gave is lost
        expect(a.exceptions.map(e => e.removed)).toEqual([['edit-page']])
        expect(a.buckets.change).toBe('all')
    })
    it('someone in no group holds the baseline', () => {
        const a = readAccess(container(g({ public: ['view-page'], Editors: ['edit-page'] })), personSources({ id: 3, groups: [] }))
        expect([...a.held]).toEqual(['view-page'])
        expect(a.baselineOnly).toBe(true)
    })
})

describe('accessPhrase', () => {
    const containers = [
        container(g({ public: ['view-page'], Editors: ['edit-page'] })),
        container(g({ Editors: ['view-page', 'edit-page-permissions'] })),
        container(g({ Staff: ['view-page'] }), [], TICKETS),
    ]
    it('counts patterns per bucket', () => {
        expect(accessPhrase(containers, groupSources('Editors')).text).toBe('Views 2 patterns · changes 1 · manages access on 1')
        expect(accessPhrase(containers, groupSources('Staff')).text).toBe('Views 2 patterns')
    })
    it('baseline only, no access, and full access', () => {
        expect(accessPhrase(containers, groupSources('Nobody')).text).toBe('Baseline only · views 1 pattern')
        expect(accessPhrase(containers.slice(1), groupSources('Nobody')).text).toBe('No access')
        const summary = { site: { id: 1, grants: g({ Owners: ['*'] }) } }
        expect(accessPhrase(containers, groupSources('Owners'), { summary, app: 'siteA' }).text).toBe('Full access')
        expect(fullAccess(summary, groupSources('siteA Admin'), 'siteA')).toBe(true)
        expect(fullAccess(summary, groupSources('siteB Admin'), 'siteA')).toBe(false)
        expect(fullAccess(summary, BASELINE, 'siteA')).toBe(false)
    })
    it('agrees with readAccess on the same containers', () => {
        const p = accessPhrase(containers, groupSources('Editors'))
        const seen = containers.filter(c => { const b = readAccess(c, groupSources('Editors')).buckets.see; return b && b !== 'none' }).length
        expect(p.see).toBe(seen)
    })
})

describe('describeContainers', () => {
    const verbsFor = (type, scope) => (type === 'admin' ? [{ value: 'auth-users', label: 'Manage Users', implies: [], bucket: 'manage' }]
        : type === 'datasets' && scope === 'descendants' ? [{ value: 'view-source', label: 'View source', implies: ['read'] }] : PAGE)
    const summary = {
        site: { id: 1, grants: g({ Managers: ['auth-users'] }) },
        containers: [
            { id: 2, type: 'prod|docs:pattern', kind: 'pattern', instance: 'docs', grants: { self: g(), descendants: g() }, exceptions: [], rows: {} },
            { id: 3, type: 'prod|main:dmsenv', kind: 'dmsenv', instance: 'main', grants: { self: g(), descendants: g() }, exceptions: [], rows: { source: 12 } },
            { id: 4, type: 'catalyst:theme', kind: 'theme', instance: 'catalyst', grants: { self: g(), descendants: g() }, exceptions: [], rows: {} },
            { id: 5, type: 'prod|admin:pattern', kind: 'pattern', instance: 'admin', grants: { self: g(), descendants: g() }, exceptions: [], rows: {} },
        ],
    }
    const patterns = [
        { id: 2, name: 'Docs', pattern_type: 'page' }, { id: 5, name: 'Admin', pattern_type: 'admin' },
        { id: 6, name: 'Data', pattern_type: 'datasets', dmsEnvId: 3 },
    ]
    it('the site row first; containers named by their pattern; an environment by the type that uses it; the rest left out', () => {
        const list = describeContainers(summary, { patterns, verbsFor })
        expect(list.map(c => [c.name, c.typeLabel, c.verbs.length])).toEqual([['Site settings', 'site', 1], ['Docs', 'page', 4], ['main', 'datasets data', 1]])
        expect(list[2].usedBy).toEqual(['Data'])
        expect(coverage(list[2]).text).toBe('12 sources')
        expect(coverage(list[1])).toBe(null)
    })
    it('direct access and a group with no grants', () => {
        const s = { site: { id: 1, grants: g() }, containers: [{ id: 2, grants: { self: g({ Staff: ['view-page'], Empty: [] }), descendants: g() }, exceptions: [{ id: 9, grants: g({}, { 7: ['view-page'] }), reach: open }] }] }
        expect(hasDirectAccess(s, { id: 7 })).toBe(true)
        expect(hasDirectAccess(s, { id: 8 })).toBe(false)
        expect(groupHasGrants(s, 'Staff')).toBe(true)
        expect(groupHasGrants(s, 'Empty')).toBe(false)
    })
})

describe('withGroupVerbs', () => {
    it('replaces one group in a plain value and keeps everything else, reach included', () => {
        const stored = { groups: { public: ['view-page'], Staff: ['view-page'] }, users: { 7: ['*'] }, reach: { override: false } }
        expect(withGroupVerbs(stored, 'Staff', ['view-page', 'edit-page']).value).toEqual({ ...stored, groups: { public: ['view-page'], Staff: ['view-page', 'edit-page'] } })
        expect(withGroupVerbs(stored, 'New', ['view-page']).value.groups.New).toEqual(['view-page'])
        expect(stored.groups.Staff).toEqual(['view-page'])
    })
    it('no verbs removes the group', () => {
        expect(withGroupVerbs({ groups: { public: [], Staff: ['x'] }, users: {} }, 'Staff', []).value.groups).toEqual({ public: [] })
    })
    it('a value keyed by subdomain: the entry this subdomain reads, the others untouched', () => {
        const stored = { '*': { groups: { Staff: ['a'] }, users: {} }, north: { groups: { Staff: ['b'] }, users: {} } }
        expect(withGroupVerbs(stored, 'Staff', ['c'], 'north').value).toEqual({ '*': stored['*'], north: { groups: { Staff: ['c'] }, users: {} } })
        expect(withGroupVerbs(stored, 'Staff', ['c'], 'south').value['*'].groups.Staff).toEqual(['c'])
        expect(withGroupVerbs(stored, 'Staff', ['c'], 'south').value.north).toEqual(stored.north)
    })
    it('left to the Access tab: no grants yet, or split by scope', () => {
        expect(withGroupVerbs(null, 'Staff', ['a']).unsupported).toMatch(/no access settings/)
        expect(withGroupVerbs({ groups: {}, users: {} }, 'Staff', ['a']).unsupported).toMatch(/no access settings/)
        expect(withGroupVerbs({ self: { groups: { A: ['x'] } }, descendants: {} }, 'Staff', ['a']).unsupported).toMatch(/separate settings/)
    })
})
