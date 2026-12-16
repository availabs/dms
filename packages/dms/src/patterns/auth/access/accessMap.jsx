import React from 'react'
import { Link } from 'react-router'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { accessTheme } from './access.theme'
import { useAccess } from './AccessContext'
import { PageHeader, Marks, MarksLegend } from './parts'
import { readAccess, groupSources, userSource, BASELINE, fullAccess, exceptionCount } from './accessModel'
import { BUILT_IN } from './format'

const labelOf = (container, value) => (container.verbs.find(v => v.value === value) || {}).label || value

function Cell({ container, sources, full, t }) {
    const a = readAccess(container, sources)
    const declared = container.verbs.length
    const held = container.verbs.filter(v => a.held.has(v.value)).length
    const everything = full || a.everything
    const words = everything ? 'Everything' : held ? `${held} of ${declared} actions` : 'None'
    const names = everything ? 'Every action' : [...a.held].map(v => labelOf(container, v)).join(', ') || 'No access'
    const buckets = full ? Object.fromEntries(Object.entries(a.buckets).map(([k, v]) => [k, v === null ? null : 'all'])) : a.buckets
    const rows = exceptionCount(a)
    const tip = `${names}${rows ? ` · ${rows.toLocaleString('en-US')} exception${rows === 1 ? '' : 's'}` : ''}`
    return (
        <td className={t.mapCell} title={tip}>
            <Marks buckets={buckets} />
            <span className={`${t.mapCellText} ${held || everything ? '' : t.tdQuiet}`}>{words}{a.exceptions.length ? '*' : ''}</span>
        </td>
    )
}

// Who × patterns. Columns are grouped by pattern type and each group folds away; the first column and
// the header stay put while the rest scrolls.
export default function AccessMap() {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { Button } = UI
    const { users, groups, summary, summaryLoading, containers, paths, app, loading } = useAccess()
    const [closed, setClosed] = React.useState(new Set())
    const [onlyDiffering, setOnlyDiffering] = React.useState(false)

    if (loading || summaryLoading) return <div className={t.loading}>Loading…</div>
    const kinds = []
    for (const c of containers) {
        let k = kinds.find(x => x.label === c.typeLabel)
        if (!k) kinds.push(k = { label: c.typeLabel, containers: [] })
        k.containers.push(c)
    }
    const columns = kinds.flatMap(k => (closed.has(k.label) ? [] : k.containers))
    const toggle = (label) => setClosed(prev => { const n = new Set(prev); if (n.has(label)) n.delete(label); else n.add(label); return n })

    const baselineRows = BASELINE.map(s => ({ key: s.key, name: s.label, sources: [s], to: null }))
    const groupRows = (groups || []).filter(g => !BUILT_IN.includes(g.name)).map(g => ({ key: g.name, name: g.name, sources: groupSources(g.name), to: paths.group(g.name) }))
    // people named directly anywhere: their own entry alone, so the row shows what was given by name
    const directIds = new Set()
    const collect = (g) => Object.keys((g && g.users) || {}).forEach(id => directIds.add(String(id)))
    collect(summary?.site?.grants)
    for (const c of summary?.containers || []) { collect(c.grants.self); collect(c.grants.descendants); (c.exceptions || []).forEach(e => collect(e.grants)) }
    const byId = Object.fromEntries((users || []).filter(p => p.id != null).map(p => [String(p.id), p]))
    const directRows = [...directIds].map(id => ({ key: `user-${id}`, name: byId[id]?.email || `user #${id}`, sources: [userSource(id)], to: byId[id] ? paths.person(id) : null }))

    const differs = (row) => containers.some(c => {
        const a = readAccess(c, row.sources)
        return !a.baselineOnly && a.held.size > 0
    }) || fullAccess(summary, row.sources, app)
    const bands = [
        { label: 'Baseline access', rows: baselineRows },
        { label: 'Groups', rows: onlyDiffering ? groupRows.filter(differs) : groupRows },
        { label: 'Granted directly to a person', rows: directRows },
    ].filter(b => b.rows.length)
    const span = columns.length + 1

    return (
        <div className={t.page}>
            <PageHeader title="Access map" subtitle="Every group against every pattern. Hover a cell for the actions by name; open a group to change them.">
                <Button activeStyle={onlyDiffering ? 'chipOn' : 'chip'} aria-pressed={onlyDiffering} onClick={() => setOnlyDiffering(v => !v)}>Only groups with access of their own</Button>
            </PageHeader>
            <div className={t.card}>
                <div className={t.mapScroll}>
                    <table className={t.mapTable}>
                        <thead>
                            <tr>
                                <th scope="col" rowSpan={2} className={t.mapCorner}>Who</th>
                                {kinds.map(k => (
                                    <th key={k.label} scope="colgroup" colSpan={closed.has(k.label) ? 1 : k.containers.length} className={t.mapKindHead}>
                                        <button type="button" className={t.sortButtonOn} aria-expanded={!closed.has(k.label)} onClick={() => toggle(k.label)}>
                                            {closed.has(k.label) ? '▸' : '▾'} {k.label} · {k.containers.length}
                                        </button>
                                    </th>
                                ))}
                            </tr>
                            <tr>
                                {kinds.map(k => (closed.has(k.label)
                                    ? <th key={k.label} scope="col" className={t.mapHead}><span className={t.tdQuiet}>hidden</span></th>
                                    : k.containers.map(c => <th key={c.key} scope="col" className={t.mapHead}>{c.name}</th>)))}
                            </tr>
                        </thead>
                        <tbody>
                            {bands.map(band => (
                                <React.Fragment key={band.label}>
                                    <tr>
                                        <th scope="rowgroup" className={t.mapBand}>{band.label}</th>
                                        <td colSpan={Math.max(1, span - 1)} className={t.mapBandFill} />
                                    </tr>
                                    {band.rows.map(row => {
                                        const full = fullAccess(summary, row.sources, app)
                                        return (
                                            <tr key={row.key}>
                                                <th scope="row" className={t.mapWho}>{row.to ? <Link to={row.to} className={t.rowLink}>{row.name}</Link> : row.name}</th>
                                                {kinds.map(k => (closed.has(k.label)
                                                    ? <td key={k.label} className={t.mapCell} />
                                                    : k.containers.map(c => <Cell key={c.key} container={c} sources={row.sources} full={full} t={t} />)))}
                                            </tr>
                                        )
                                    })}
                                </React.Fragment>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
            <MarksLegend />
            <div className={t.sectionNote}>* some pages or sources in the pattern set their own access for this row. A group&apos;s row counts baseline access too, drawn grey.</div>
        </div>
    )
}
