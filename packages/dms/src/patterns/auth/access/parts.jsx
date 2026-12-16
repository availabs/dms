import React from 'react'
import { Link } from 'react-router'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { accessTheme } from './access.theme'
import { BUCKETS, readAccess, coverage, verbBucket, exceptionCount } from './accessModel'
import { dayLabel, niceMax, plural } from './format'

const MARK_WORDS = { see: 'See', change: 'Change', manage: 'Manage access' }
const STATE_WORDS = { all: 'on everything in the pattern', part: 'on part of it', baseline: 'from baseline access', none: 'no' }

// see · change · manage for ONE pattern. Filled by coverage: everything in the pattern, part of it,
// baseline access only, none. A type with no verb in a bucket shows no mark for it.
export function Marks({ buckets }) {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const cls = { all: t.markAll, part: t.markPart, baseline: t.markBaseline, none: t.markNone }
    const words = BUCKETS.filter(b => buckets[b]).map(b => `${MARK_WORDS[b]}: ${STATE_WORDS[buckets[b]]}`).join('. ')
    return (
        <span className={t.marks} role="img" aria-label={words} title={words}>
            {BUCKETS.map(b => <span key={b} className={`${t.mark} ${buckets[b] ? cls[buckets[b]] : t.markAbsent}`} />)}
        </span>
    )
}

export function MarksLegend() {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    return (
        <div className={t.legend}>
            <span>Three marks per pattern: see · change · manage access.</span>
            <span className={t.legendItem}><span className={`${t.mark} ${t.markAll}`} />on everything in the pattern</span>
            <span className={t.legendItem}><span className={`${t.mark} ${t.markPart}`} />on part of it</span>
            <span className={t.legendItem}><span className={`${t.mark} ${t.markBaseline}`} />from baseline access</span>
            <span className={t.legendItem}><span className={`${t.mark} ${t.markNone}`} />none</span>
        </div>
    )
}

// A tile with the initial, the name (a link when `to` is given) and one quiet line of facts.
export function Who({ name, line, to, dashed = false, initial }) {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    return (
        <span className={t.who}>
            <span className={dashed ? t.tileDashed : t.tile} aria-hidden="true">{(initial || name || '?').charAt(0).toLowerCase()}</span>
            <span className={t.whoText}>
                <span className={t.whoName}>{to ? <Link to={to} className={t.rowLink}>{name}</Link> : <span className={t.patternName}>{name}</span>}</span>
                {line ? <span className={`${t.whoLine} ${t.stack}`}>{line}</span> : null}
            </span>
        </span>
    )
}

export function Flag({ children }) {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    return <span className={t.flag}><span className={t.flagDot} aria-hidden="true" />{children}</span>
}

export function Tags({ items = [], empty = null }) {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    if (!items.length) return empty
    return <span className={t.tags}>{items.map(i => <span key={i} className={t.tag}>{i}</span>)}</span>
}

export function PageHeader({ title, subtitle, back, children }) {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { Icon } = UI
    return (
        <div className={t.header}>
            <div className={t.headerText}>
                {back ? <Link to={back.to} className={t.headerBack}><Icon icon="ArrowLeft" className={t.headerBackIcon} />{back.label}</Link> : null}
                <h1 className={t.title}>{title}</h1>
                {subtitle ? <p className={t.subtitle}>{subtitle}</p> : null}
            </div>
            {children ? <div className={t.headerActions}>{children}</div> : null}
        </div>
    )
}

export function Section({ title, note, action, children }) {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    return (
        <section className={t.section}>
            <div className={t.sectionHead}>
                <h2 className={t.sectionTitle}>{title}</h2>
                {note ? <span className={t.sectionNote}>{note}</span> : null}
                <span className={t.sectionSpacer} />
                {action}
            </div>
            {children}
        </section>
    )
}

// Search box + a line of filters with counts. `filters`: [{ key, label, count }]; '' is "all".
export function Toolbar({ search, onSearch, placeholder, filters = [], filter, onFilter, children }) {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { Icon, Input, Button } = UI
    return (
        <div className={t.toolbar}>
            <div className={t.toolbarRow}>
                <label className={t.searchWrapper}>
                    <Icon icon="Search" className={t.searchIcon} />
                    <Input type="text" activeStyle="bare" value={search} onChange={e => onSearch(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
                </label>
                {children}
            </div>
            {filters.length > 0 && (
                <div className={t.filterRow} role="group" aria-label="Filter">
                    {filters.map(f => (
                        <Button key={f.key} activeStyle={filter === f.key ? 'chipOn' : 'chip'} aria-pressed={filter === f.key} onClick={() => onFilter(f.key)}>
                            {f.label}{f.count != null ? <span className={t.filterCount}>{f.count}</span> : null}
                        </Button>
                    ))}
                </div>
            )}
        </div>
    )
}

// Twelve weekly counts as bars. `top` is shared by the column, so two rows can be compared.
export function Spark({ values = [], top }) {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const max = Math.max(top || 0, ...values, 1)
    return (
        <span className={t.spark} role="img" aria-label={`Weekly, oldest first: ${values.join(', ')}`}>
            {values.map((v, i) => (v
                ? <span key={i} className={t.sparkBar} style={{ height: `${Math.max(12, Math.round((v / max) * 100))}%` }} />
                : <span key={i} className={t.sparkZero} />))}
        </span>
    )
}

// One series per day, with a value axis and a tooltip on each bar.
export function DayChart({ days = [], total, label }) {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const max = niceMax(Math.max(...days.map(d => d.count), 1))
    const ticks = days.length ? [days[0], days[Math.floor(days.length / 2)], days[days.length - 1]] : []
    return (
        <div className={t.chartCard}>
            <div className={t.chartHead}>
                <span className={t.chartValue}>{Number(total || 0).toLocaleString('en-US')}</span>
                <span className={t.chartLabel}>{label}</span>
            </div>
            <div className={t.chartBody}>
                <div className={t.chartAxis} aria-hidden="true"><span>{max}</span><span>{max / 2}</span><span>0</span></div>
                <div className={t.chartPlot}>
                    <div className={t.chartBars} role="img" aria-label={`${label}: ${days.map(d => `${dayLabel(d.day)} ${d.count}`).join(', ')}`}>
                        {days.map(d => (
                            <div key={d.day} className={t.chartBarSlot}>
                                <div className={t.chartBar} style={{ height: `${(d.count / max) * 100}%` }} />
                                <span className={t.chartTip}>{dayLabel(d.day)} · {d.count}</span>
                            </div>
                        ))}
                    </div>
                    <div className={t.chartTicks} aria-hidden="true">{ticks.map(d => <span key={d.day}>{dayLabel(d.day)}</span>)}</div>
                </div>
            </div>
        </div>
    )
}

const labelOf = (container, value) => (container.verbs.find(v => v.value === value) || {}).label || value

// One row per pattern: what is held (in the pattern type's own words), what it covers, and what each
// source gives. `sources` is who is being read (accessModel.js groupSources / personSources).
//   showSources   the "from" column: a person's page, where several things give access
//   onEdit        (container) => void: the group page's Edit / Give access
//   editable      (container) => boolean
export function PatternAccessTable({ containers, sources, showSources = false, onEdit = null, editable = () => false, linkFor = null }) {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { Button } = UI
    const [open, setOpen] = React.useState(null)
    const span = 3 + (showSources ? 1 : 0) + (onEdit ? 1 : 0)
    return (
        <div className={t.card}>
            <div className={t.tableScroll}>
                <table className={t.table}>
                    <thead>
                        <tr>
                            <th scope="col" className={t.th}>Pattern</th>
                            <th scope="col" className={t.th}>Can</th>
                            <th scope="col" className={t.th}>Covers</th>
                            {showSources && <th scope="col" className={t.th}>From</th>}
                            {onEdit && <th scope="col" className={`${t.th} ${t.thRight}`}><span className={t.srOnly}>Edit</span></th>}
                        </tr>
                    </thead>
                    <tbody>
                        {containers.map(c => {
                            const a = readAccess(c, sources)
                            const cov = coverage(c)
                            const own = new Set(a.lines.filter(l => !l.source.baseline).flatMap(l => l.verbs))
                            const held = c.verbs.filter(v => a.held.has(v.value))
                            const extra = [...a.held].filter(v => !c.verbs.some(x => x.value === v))
                            return (
                                <React.Fragment key={c.key}>
                                    <tr className={t.row}>
                                        <th scope="row" className={t.td}>
                                            <span className={t.patternName}>{linkFor && linkFor(c) ? <Link to={linkFor(c)} className={t.rowLink}>{c.name}</Link> : c.name}</span>
                                            <span className={`${t.patternType} ${t.stack}`}>{c.typeLabel}{c.usedBy && c.usedBy.length ? ` · used by ${c.usedBy.join(', ')}` : ''}</span>
                                        </th>
                                        <td className={t.td}>
                                            <span className={t.patternNameRow}>
                                                <Marks buckets={a.buckets} />
                                                {a.everything && own.size
                                                    ? <span>Everything</span>
                                                    : !a.held.size
                                                        ? <span className={t.tdQuiet}>No access</span>
                                                        : <span className={t.verbs}>
                                                            {held.map(v => <span key={v.value} className={own.has(v.value) ? t.verb : t.verbBaseline} title={own.has(v.value) ? undefined : 'From baseline access'}>{v.label}</span>)}
                                                            {extra.map(v => <span key={v} className={t.verb}>{v}</span>)}
                                                        </span>}
                                            </span>
                                        </td>
                                        <td className={t.td}>
                                            {cov ? <span>all {cov.text}</span> : <span className={t.tdQuiet}>{c.isSite ? 'the site' : 'the pattern'}</span>}
                                            {a.exceptions.length > 0 && (
                                                <>{' · '}
                                                    <button type="button" className={t.exceptionToggle} aria-expanded={open === c.key} onClick={() => setOpen(open === c.key ? null : c.key)}>
                                                        {plural(exceptionCount(a), 'exception')}
                                                    </button>
                                                </>
                                            )}
                                        </td>
                                        {showSources && (
                                            <td className={t.td}>
                                                <span className={t.sourceLines}>
                                                    {a.lines.map(l => (
                                                        <span key={`${l.source.type}-${l.source.key}`} className={t.sourceLine}>
                                                            <span className={t.sourceName}>{l.source.label}</span>
                                                            {': '}{l.everything ? 'everything' : l.verbs.map(v => labelOf(c, v)).join(', ')}
                                                        </span>
                                                    ))}
                                                    {!a.lines.length && <span className={t.tdQuiet}>—</span>}
                                                </span>
                                            </td>
                                        )}
                                        {onEdit && (
                                            <td className={`${t.td} ${t.tdRight}`}>
                                                {editable(c) && <Button activeStyle="small" onClick={() => onEdit(c)}>{own.size ? 'Edit' : 'Give access'}</Button>}
                                            </td>
                                        )}
                                    </tr>
                                    {open === c.key && (
                                        <tr className={t.exceptionRow}>
                                            <td colSpan={span} className={t.exceptionCell}>
                                                <div className={t.exceptionList}>
                                                    {a.exceptions.map(e => (
                                                        <div key={e.id} className={t.exceptionItem}>
                                                            <span className={t.exceptionLabel}>{e.count > 1 ? plural(e.count, e.kind) : e.label || `${e.kind} #${e.id}`}</span>
                                                            {e.added.length > 0 && <span>also {e.added.map(v => labelOf(c, v)).join(', ')}</span>}
                                                            {e.removed.length > 0 && <span>not {e.removed.map(v => labelOf(c, v)).join(', ')}</span>}
                                                            {e.sealed && <span className={t.tdQuiet}>its own access only</span>}
                                                            <span className={t.tdQuiet}>{e.count > 1 ? `set on each ${e.kind}` : `set on the ${e.kind}`}</span>
                                                        </div>
                                                    ))}
                                                </div>
                                            </td>
                                        </tr>
                                    )}
                                </React.Fragment>
                            )
                        })}
                        {!containers.length && <tr><td colSpan={span} className={t.empty}>No patterns on this site yet.</td></tr>}
                    </tbody>
                </table>
            </div>
        </div>
    )
}

// The verbs of one pattern type as checkboxes, for one group: the group page's edit dialog.
export function VerbPicker({ container, value, onChange }) {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const all = value.includes('*')
    const set = (verb, on) => onChange(on ? [...new Set([...value.filter(v => v !== '*'), verb])] : value.filter(v => v !== verb && v !== '*'))
    return (
        <div className={t.editGrid}>
            <label className={t.editOption}>
                <input type="checkbox" className={t.checkbox} checked={all} onChange={e => onChange(e.target.checked ? ['*'] : [])} />
                Everything
            </label>
            {container.verbs.map(v => (
                <label key={v.value} className={t.editOption} title={`Counts as "${verbBucket(v)}" in summaries`}>
                    <input type="checkbox" className={t.checkbox} checked={all || value.includes(v.value)} disabled={all} onChange={e => set(v.value, e.target.checked)} />
                    {v.label}
                </label>
            ))}
        </div>
    )
}
