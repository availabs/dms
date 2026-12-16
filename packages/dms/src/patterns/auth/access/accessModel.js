// THE ACCESS MODEL — what the Access pages say about a site's grants, computed in one place.
//
// The server hands over the stored grants laid out by container (dms-server routes/auth/summary.js:
// a container is a row directly beneath the site, an exception a row beneath it with grants of its
// own). Everything the pages show is derived here, so a list's phrase, a person's page and the map
// read the same answer.
//
// Nothing here names a verb or a pattern type. A verb's label comes from the format that declares it
// (patterns/registry.js patternVerbs); its BUCKET is the one thing the summaries across patterns use:
//
//     see · change · manage
//
// declared on the verb (`bucket`), else read off what the verb already says it confers (`implies`):
// `grant` is manage, any of create / edit / delete is change, `read` alone is see. A verb that
// declares neither counts as change, so a summary can overstate access and never hide it.

export const BUCKETS = ['see', 'change', 'manage']

export const EVERYONE = 'public'
export const SIGNED_IN = 'authenticated'
export const ALL = '*'

export function verbBucket(verb) {
    if (verb && BUCKETS.includes(verb.bucket)) return verb.bucket
    const implies = (verb && verb.implies) || []
    if (implies.includes('grant')) return 'manage'
    if (implies.some(v => v === 'create' || v === 'edit' || v === 'delete')) return 'change'
    if (implies.includes('read')) return 'see'
    return 'change'
}

const asList = (v) => (Array.isArray(v) ? v : v ? [v] : [])

/** A source of access: one group, the two built-in grantees, or a person's own entry. */
export const groupSource = (name) => ({ type: 'groups', key: name, label: name })
export const userSource = (id, label = 'direct access') => ({ type: 'users', key: String(id), label })
export const BASELINE = [
    { type: 'groups', key: EVERYONE, label: 'Everyone', baseline: true },
    { type: 'groups', key: SIGNED_IN, label: 'Anyone signed in', baseline: true },
]

/** What one grants value gives one source: the verbs listed, or undefined when it does not name them. */
const entryOf = (grants, source) => {
    const map = (grants && grants[source.type]) || {}
    return Object.prototype.hasOwnProperty.call(map, source.key) ? asList(map[source.key]) : undefined
}

/** A container's grants for one source, both scopes together (a grant on the pattern covers it and its rows). */
function containerVerbs(container, source) {
    const self = entryOf(container.grants && container.grants.self, source)
    const below = entryOf(container.grants && container.grants.descendants, source)
    if (self === undefined && below === undefined) return undefined
    return [...new Set([...(self || []), ...(below || [])])]
}

/**
 * What a row beneath the container gives one source, by the judge's own rule (dms-server grants.js
 * mergeAuthPermissions): the row's entry for a principal replaces the container's, an empty list
 * removes it, and a row that cuts inheritance holds only what it says itself.
 */
function exceptionVerbs(container, exception, source) {
    const own = entryOf(exception.grants, source)
    if (own !== undefined) return own
    if (exception.reach && exception.reach.inherit === false) return []
    return containerVerbs(container, source) || []
}

/** The declared verbs a held list covers: `*` is all of them; a held verb nobody declared is kept by name. */
function expand(held, verbs) {
    if (held.includes(ALL)) return new Set([...verbs.map(v => v.value), ...held.filter(v => v !== ALL)])
    return new Set(held)
}

const union = (sets) => new Set(sets.flatMap(s => [...s]))
const sameSet = (a, b) => a.size === b.size && [...a].every(v => b.has(v))

/**
 * One container read for a set of sources (a group with the baseline, or a person's groups, their own
 * entry and the baseline).
 *
 * @param {object}   container  a summary container, with `verbs` attached ([{ value, label, implies, bucket? }])
 * @param {object[]} sources    groupSource / userSource / BASELINE entries
 * @returns {{
 *   held: Set<string>,                       verbs held on the container itself
 *   everything: boolean,                     every declared verb
 *   lines: [{ source, verbs: string[], everything }],   what each source gives, sources that give nothing left out
 *   exceptions: [{ id, label, kind, type, count, added: string[], removed: string[], sealed: boolean }],
 *   buckets: { see, change, manage },        'all' | 'part' | 'baseline' | 'none' | null (the type has no verb in it)
 *   baselineOnly: boolean                    everything held comes from the baseline
 * }}
 */
export function readAccess(container, sources) {
    const verbs = container.verbs || []
    const lines = []
    for (const source of sources) {
        const list = containerVerbs(container, source)
        if (!list || !list.length) continue
        const set = expand(list, verbs)
        lines.push({ source, verbs: [...set], everything: list.includes(ALL) })
    }
    const held = union(lines.map(l => new Set(l.verbs)))
    const own = union(lines.filter(l => !l.source.baseline).map(l => new Set(l.verbs)))

    const exceptions = []
    for (const e of container.exceptions || []) {
        const here = union(sources.map(s => expand(exceptionVerbs(container, e, s), verbs)))
        if (sameSet(here, held)) continue
        exceptions.push({
            // `count`: how many rows of this kind say exactly this (the server groups them; older servers send none)
            id: e.id, label: e.label, kind: e.kind, type: e.type, count: e.count || 1,
            added: [...here].filter(v => !held.has(v)), removed: [...held].filter(v => !here.has(v)),
            sealed: !!(e.reach && e.reach.inherit === false), held: here,
        })
    }

    const bucketOf = Object.fromEntries(verbs.map(v => [v.value, verbBucket(v)]))
    const inBucket = (set, bucket) => [...set].some(v => (bucketOf[v] || 'change') === bucket)
    const buckets = {}
    for (const bucket of BUCKETS) {
        if (!verbs.some(v => verbBucket(v) === bucket) && !inBucket(held, bucket)) { buckets[bucket] = null; continue }
        const onContainer = inBucket(held, bucket)
        const lostSomewhere = exceptions.some(e => !inBucket(e.held, bucket))
        const gainedSomewhere = exceptions.some(e => inBucket(e.held, bucket))
        if (onContainer) buckets[bucket] = lostSomewhere ? 'part' : inBucket(own, bucket) ? 'all' : 'baseline'
        else buckets[bucket] = gainedSomewhere ? 'part' : 'none'
    }
    const declared = verbs.map(v => v.value)
    return {
        held, lines, exceptions, buckets,
        everything: declared.length > 0 && declared.every(v => held.has(v)),
        baselineOnly: held.size > 0 && own.size === 0 && !exceptions.some(e => e.added.length),
    }
}

/** Whether a set of sources holds everything on the site: `*` on the site row, or the site's admins group. */
export function fullAccess(summary, sources, app) {
    if (sources.some(s => s.type === 'groups' && s.key === `${app} Admin`)) return true
    const site = summary && summary.site
    return !!site && sources.some(s => (entryOf(site.grants, s) || []).includes(ALL))
}

/**
 * The words a list shows for access across every container: "Views 5 patterns · changes 3 · manages
 * access on 1". Built from readAccess, so it cannot disagree with the table it summarises.
 *
 * @returns {{ full, baselineOnly, see, change, manage, direct, text }}
 */
export function accessPhrase(containers, sources, { summary = null, app = '' } = {}) {
    if (fullAccess(summary, sources, app)) return { full: true, baselineOnly: false, see: 0, change: 0, manage: 0, text: 'Full access' }
    const counts = { see: 0, change: 0, manage: 0 }
    let baselineOnly = true
    for (const c of containers) {
        const a = readAccess(c, sources)
        for (const b of BUCKETS) if (a.buckets[b] && a.buckets[b] !== 'none') counts[b]++
        if (a.held.size && !a.baselineOnly) baselineOnly = false
        if (a.exceptions.some(e => e.added.length)) baselineOnly = false
    }
    const n = (count) => `${count} pattern${count === 1 ? '' : 's'}`
    const parts = [
        counts.see ? `views ${n(counts.see)}` : null,
        counts.change ? `changes ${counts.change}` : null,
        counts.manage ? `manages access on ${counts.manage}` : null,
    ].filter(Boolean)
    if (!parts.length) return { full: false, baselineOnly: false, ...counts, text: 'No access' }
    const words = parts.join(' · ')
    const text = baselineOnly ? `Baseline only · ${words}` : words.charAt(0).toUpperCase() + words.slice(1)
    return { full: false, baselineOnly, ...counts, text }
}

/** The sources that make up one person here: the baseline, each of their groups, and their own entry. */
export const personSources = (person) => [
    ...BASELINE,
    ...((person && person.groups) || []).map(groupSource),
    ...(person && person.id != null ? [userSource(person.id)] : []),
]

/** A group with the baseline beneath it. */
export const groupSources = (name) => [...BASELINE, groupSource(name)]

/** Whether anything on the site names this person directly (a grant to their id, not through a group). */
export function hasDirectAccess(summary, person) {
    if (!summary || !person || person.id == null) return false
    const source = userSource(person.id)
    const names = (g) => (entryOf(g, source) || []).length > 0
    return names(summary.site && summary.site.grants)
        || (summary.containers || []).some(c => names(c.grants.self) || names(c.grants.descendants) || (c.exceptions || []).some(e => names(e.grants)))
}

/** Whether a group is granted anything anywhere on the site. */
export function groupHasGrants(summary, name) {
    if (!summary) return true
    const source = groupSource(name)
    const names = (g) => (entryOf(g, source) || []).length > 0
    return names(summary.site && summary.site.grants)
        || (summary.containers || []).some(c => names(c.grants.self) || names(c.grants.descendants) || (c.exceptions || []).some(e => names(e.grants)))
}

/** "3,104 pages", "12 sources": what sits beneath a container, largest kind first. */
export function coverage(container) {
    const kinds = Object.entries(container.rows || {}).sort((a, b) => b[1] - a[1])
    if (!kinds.length) return null
    const [kind, count] = kinds[0]
    return { kind, count, text: `${count.toLocaleString('en-US')} ${kind}${count === 1 ? '' : 's'}` }
}

/**
 * The summary's containers as the pages list them: the site row first (its verbs are the site's),
 * then each container, named and typed by the pattern rows the route already holds.
 *
 * @param {object}   summary
 * @param {object}   opts
 * @param {object[]} opts.patterns   the site's pattern rows ({ id, name, pattern_type, dmsEnvId })
 * @param {(patternType: string, scope?: string) => object[]} opts.verbsFor   registry.js patternVerbs
 * @param {(patternType: string) => string} opts.typeName   the type's display name
 * @param {string}   opts.siteType   the pattern type whose vocabulary is the site row's
 */
export function describeContainers(summary, { patterns = [], verbsFor, typeName = (t) => t, siteType = 'admin' } = {}) {
    if (!summary || !summary.site) return []
    const byId = Object.fromEntries(patterns.map(p => [String(p.id), p]))
    const usersOf = (id) => patterns.filter(p => p.dmsEnvId != null && String(p.dmsEnvId) === String(id))
    const out = [{
        id: summary.site.id, key: `site-${summary.site.id}`, isSite: true, name: 'Site settings', typeLabel: 'site', patternType: siteType,
        verbs: verbsFor(siteType, 'descendants'), grants: { self: summary.site.grants, descendants: { groups: {}, users: {} } },
        exceptions: [], rows: {},
    }]
    for (const c of summary.containers || []) {
        const pattern = byId[String(c.id)]
        const users = pattern ? [] : usersOf(c.id)
        // a row patterns point at (a data environment) carries the verbs of the rows beneath it, as
        // the pattern type that uses it declares them
        const patternType = pattern ? pattern.pattern_type : users[0] && users[0].pattern_type
        if (!patternType) continue                   // a site-level row no pattern type describes (a theme, a tenant)
        if (pattern && pattern.pattern_type === siteType) continue   // its Access tab is the site row's, listed above
        out.push({
            ...c, key: `row-${c.id}`, isSite: false, patternType,
            name: pattern ? (pattern.name || c.instance) : (c.instance || `#${c.id}`),
            typeLabel: pattern ? typeName(patternType) : `${typeName(patternType)} data`,
            usedBy: users.map(p => p.name),
            verbs: verbsFor(patternType, pattern ? null : 'descendants'),
        })
    }
    return out
}

/**
 * A container's stored grants with one group's verbs replaced, in the shape they were stored in.
 *
 * Only the plain shapes are rewritten: `{ groups, users }`, or that under each subdomain key. A value
 * split by scope (`self` / `descendants`) is left to the pattern's own Access tab, and so is a row
 * with no grants at all: a first grant changes who may read the pattern (a row that grants nothing is
 * open to read), which is a decision to make where the whole of it can be seen.
 *
 * @returns {{ value: object } | { unsupported: string }}
 */
export function withGroupVerbs(stored, group, verbs, subdomain = '') {
    const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v)
    if (!isObject(stored)) return { unsupported: 'no access settings yet' }
    const keyed = stored['*'] !== undefined
    const at = keyed ? (stored[subdomain] !== undefined ? subdomain : '*') : null
    const entry = keyed ? stored[at] : stored
    if (!isObject(entry)) return { unsupported: 'access settings in an older format' }
    if (entry.self !== undefined || entry.descendants !== undefined) return { unsupported: 'separate settings for the pattern and for what is in it' }
    const named = Object.keys(entry.groups || {}).length + Object.keys(entry.users || {}).length
    if (!named) return { unsupported: 'no access settings yet' }
    const groups = { ...(entry.groups || {}) }
    if (verbs.length) groups[group] = verbs
    else delete groups[group]
    const next = { ...entry, groups }
    return { value: keyed ? { ...stored, [at]: next } : next }
}

/** How many rows the exceptions of one reading stand for (an exception may be many rows that say the same). */
export const exceptionCount = (access) => (access?.exceptions || []).reduce((n, e) => n + (e.count || 1), 0)
