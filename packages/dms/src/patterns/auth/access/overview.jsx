import React from 'react'
import { Link } from 'react-router'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { accessTheme } from './access.theme'
import { useAccess } from './AccessContext'
import { PageHeader, Section, PatternAccessTable, MarksLegend, Who } from './parts'
import { accessPhrase, groupSources, groupHasGrants, hasDirectAccess, fullAccess, readAccess, BASELINE } from './accessModel'
import { ago, plural, BUILT_IN } from './format'

const MAX_RESULTS = 5

// The landing page: how access works here, a way straight to a person or a group, what to look at,
// and what everyone has before any group.
export default function Overview() {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { Icon, Input } = UI
    const { users, counts, groups, summary, summaryLoading, containers, paths, app, loading, canUsers, errors = {} } = useAccess()
    const [query, setQuery] = React.useState('')

    if (loading) return <div className={t.loading}>Loading…</div>
    const people = users || []
    const own = (groups || []).filter(g => !BUILT_IN.includes(g.name))
    const q = query.trim().toLowerCase()
    const foundPeople = q ? people.filter(p => p.email.toLowerCase().includes(q)) : []
    const foundGroups = q ? own.filter(g => g.name.toLowerCase().includes(q)) : []

    const can = (g) => (summaryLoading ? 'Reading access…' : accessPhrase(containers, groupSources(g.name), { summary, app }).text)
    const direct = people.filter(p => hasDirectAccess(summary, p)).length
    const emptyGroups = own.filter(g => !g.num_members).length
    const ungranted = summaryLoading ? 0 : own.filter(g => !fullAccess(summary, groupSources(g.name), app) && !groupHasGrants(summary, g.name)).length
    // patterns anyone signed in can change: the "open to anyone signed in" case, named
    const openTo = containers.filter(c => { const b = readAccess(c, BASELINE).buckets; return b.change === 'baseline' || b.change === 'all' || b.manage === 'baseline' || b.manage === 'all' })
    const checks = [
        canUsers && counts && { n: counts.no_group, what: 'in no group', note: 'They have only baseline access. Add them to a group, or remove them.', to: `${paths.people}?show=no_group`, noun: ['person', 'people'] },
        canUsers && counts && { n: counts.invited, what: 'invited, not yet signed in', note: 'An invite that was never taken up can be sent again.', to: `${paths.people}?show=invited`, noun: ['person', 'people'] },
        canUsers && counts && { n: counts.inactive, what: 'not signed in for 90 days', note: 'Still needed? If not, remove them from the site.', to: `${paths.people}?show=inactive`, noun: ['person', 'people'] },
        canUsers && { n: direct, what: 'with access granted directly', note: 'Access given by name does not follow a group. Check it is still meant.', to: `${paths.people}?show=direct`, noun: ['person', 'people'] },
        { n: emptyGroups, what: 'with no people', note: 'Add people, or remove the group.', to: `${paths.groups}?show=empty`, noun: ['group', 'groups'] },
        { n: ungranted, what: 'given no access of their own', note: 'Its people have only baseline access. Give it access on a pattern.', to: `${paths.groups}?show=no_access`, noun: ['group', 'groups'] },
        { n: openTo.length, what: 'anyone signed in can change', note: openTo.map(c => c.name).join(', '), to: paths.map, noun: ['pattern', 'patterns'] },
        { n: (summary?.skipped || []).length, what: 'with access settings that could not be read', note: (summary?.skipped || []).map(s => `${s.type} #${s.id}`).join(', '), to: paths.map, noun: ['row', 'rows'] },
    ].filter(c => c && c.n > 0)

    return (
        <div className={t.page}>
            <PageHeader title="Access" subtitle="Who can do what on this site." />
            {errors.summary && <div className={t.error} role="alert">The access summary could not be read: {errors.summary}</div>}

            <div className={t.toolbar}>
                <label className={t.searchWrapper}>
                    <Icon icon="Search" className={t.searchIcon} />
                    <Input type="text" activeStyle="bare" value={query} onChange={e => setQuery(e.target.value)}
                        placeholder="Find a person or a group" aria-label="Find a person or a group" />
                </label>
                {q && (
                    <div className={t.findResults}>
                        {canUsers && (
                            <div>
                                <div className={t.findBlockTitle}>People</div>
                                {foundPeople.slice(0, MAX_RESULTS).map(p => (
                                    <Link key={p.email} to={p.account ? paths.person(p.id) : `${paths.people}?q=${encodeURIComponent(p.email)}`} className={t.findRow}>
                                        <Who name={p.email} dashed={!p.last_login}
                                            line={`${p.groups.length ? p.groups.join(', ') : 'in no group'} · ${p.last_login ? `signed in ${ago(p.last_login)}` : 'never signed in'}`} />
                                    </Link>
                                ))}
                                {!foundPeople.length && <div className={t.cardEmpty}>No one matches.</div>}
                                {foundPeople.length > 0 && <Link to={`${paths.people}?q=${encodeURIComponent(query.trim())}`} className={t.findMore}>See all {foundPeople.length} in People</Link>}
                            </div>
                        )}
                        <div>
                            <div className={t.findBlockTitle}>Groups</div>
                            {foundGroups.slice(0, MAX_RESULTS).map(g => (
                                <Link key={g.name} to={paths.group(g.name)} className={t.findRow}>
                                    <Who name={g.name} dashed={!g.num_members}
                                        line={`${plural(g.num_members || 0, 'person', 'people')} · ${can(g)}`} />
                                </Link>
                            ))}
                            {!foundGroups.length && <div className={t.cardEmpty}>No group matches.</div>}
                            {foundGroups.length > 0 && <Link to={`${paths.groups}?q=${encodeURIComponent(query.trim())}`} className={t.findMore}>See all {foundGroups.length} in Groups</Link>}
                        </div>
                    </div>
                )}
            </div>

            <Section title="How access works">
                <div className={t.card}>
                    <div className={t.proseList}>
                        <p className={t.prose}>Access is given to <strong>groups</strong>, one <strong>pattern</strong> at a time: a set of pages, a set of data, or the site&apos;s own settings. A pattern&apos;s pages and sources follow it unless one sets its own.</p>
                        <p className={t.prose}>A <strong>person</strong> gets everything any of their groups gives, plus <strong>baseline access</strong>: what Everyone and Anyone signed in are given.</p>
                        <p className={t.prose}>Access is set on each pattern&apos;s Access tab, or from a group&apos;s page here. These pages read those settings; they keep no copy.</p>
                    </div>
                </div>
            </Section>

            <Section title="To check">
                <div className={t.card}>
                    <div className={t.cardRows}>
                        {checks.map(c => (
                            <div key={c.what} className={t.cardRow}>
                                <span className={t.cardRowCount}>{c.n}</span>
                                <span className={t.cardRowText}>
                                    <span className={`${t.cardRowTitle} ${t.stack}`}>{c.n === 1 ? c.noun[0] : c.noun[1]} {c.what}</span>
                                    <span className={`${t.cardRowNote} ${t.stack}`}>{c.note}</span>
                                </span>
                                <Link to={c.to} className={t.cardRowLink}>Show {c.n === 1 ? 'it' : 'them'}</Link>
                            </div>
                        ))}
                        {!checks.length && <div className={t.cardEmpty}>Nothing to check. Everyone is in a group and every group is in use.</div>}
                    </div>
                </div>
            </Section>

            <Section title="Groups" note={plural(own.length, 'group')} action={<Link to={paths.groups} className={t.cardRowLink}>All groups</Link>}>
                <div className={t.card}>
                    <div className={t.cardRows}>
                        {own.map(g => (
                            <div key={g.name} className={t.cardRow}>
                                <span className={t.cardRowText}><Who name={g.name} to={paths.group(g.name)} dashed={!g.num_members} line={plural(g.num_members || 0, 'person', 'people')} /></span>
                                <span>{can(g)}</span>
                            </div>
                        ))}
                        {!own.length && <div className={t.cardEmpty}>This site has no groups yet. <Link to={paths.groups} className={t.cardRowLink}>Make one</Link>, then give it access.</div>}
                    </div>
                </div>
            </Section>

            <Section title="Baseline access" note="what everyone has before any group">
                <PatternAccessTable containers={containers} sources={BASELINE} showSources />
                <MarksLegend />
            </Section>
        </div>
    )
}
