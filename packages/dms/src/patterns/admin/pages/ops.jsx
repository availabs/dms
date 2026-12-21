import React from 'react'
import { useLocation } from 'react-router'
import { AdminContext } from '../context'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { siteHoldsNamed, ALL_SITES } from '../../../dms-manager/auth/admin'
import { dmsTelemetry, dmsTelemetryTestAlert } from '../../../api'
import { opsPageTheme } from './ops.theme'

// The admin's Ops page (plat_observability E6; src/dms/planning/tasks/current/observability-e6-ops-page.md; mockup
// design_system_v6/pages/admin-ops.html): how the server is doing, from the telemetry dms-server records (E1–E5, E8).
// For a person the site row names for `all-sites`; every route it reads checks that again (telemetry/routes.js).
// It writes nothing but the alert test email. One page, its sections anchored from the sidenav; it reloads each
// minute while open, since rows are written once a minute.

const RANGES = [
    { key: '1h', minutes: 60, series: 'minute', days: 1 },
    { key: '24h', minutes: 1440, series: 'hour', days: 1 },
    { key: '7d', minutes: 10080, series: 'hour', days: 7 },
    { key: '30d', minutes: 43200, series: 'hour', days: 30 },
]
const ALL_APPS = '_all'
const RELOAD_MS = 60 * 1000

// ── formatting ─────────────────────────────────────────────────────────────────────────────────────
const num = (v) => (v === null || v === undefined || Number.isNaN(+v) ? '–' : (+v).toLocaleString())
const short = (v) => {
    if (v === null || v === undefined) return '–'
    const n = +v
    if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`
    if (n >= 1e4) return `${Math.round(n / 1e3)}k`
    if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k`
    return String(Math.round(n * 100) / 100)
}
const ms = (v) => {
    if (v === null || v === undefined) return '–'
    const n = +v
    if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)} s`
    if (n >= 10) return `${Math.round(n)} ms`
    return `${n.toFixed(1)} ms`
}
const pct = (v, digits = 1) => (v === null || v === undefined ? '–' : `${(+v).toFixed(digits)}%`)
const when = (iso) => {
    if (!iso) return '–'
    const d = new Date(iso)
    const ago = (Date.now() - d.getTime()) / 1000
    if (ago < 60) return 'just now'
    if (ago < 3600) return `${Math.round(ago / 60)} min ago`
    if (ago < 86400) return `${Math.round(ago / 3600)} h ago`
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
const clock = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–')

// A level against an alert threshold (E8's): over it 'bad', over half of it 'warn'.
const level = (v, limit) => (v === null || v === undefined || !limit ? 'na' : v > limit ? 'bad' : v > limit / 2 ? 'warn' : 'good')
const PILL = { good: ['status_good', 'fine'], warn: ['status_warn', 'watch'], bad: ['status_bad', 'act'], na: ['status_na', '–'] }

export default function OpsPage() {
    const { API_HOST, app, user, authPermissions, subdomain } = React.useContext(AdminContext) || {}
    const { UI, theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const { Button, Select, Pill } = UI
    const t = { ...opsPageTheme, ...getComponentTheme(themeFromContext, 'admin.opsPage') }
    const location = useLocation()

    const allowed = siteHoldsNamed(user, authPermissions, ALL_SITES, subdomain || '')
    const [range, setRange] = React.useState(RANGES[1])
    const [appFilter, setAppFilter] = React.useState(ALL_APPS)
    const [peopleApp, setPeopleApp] = React.useState(app)
    const [data, setData] = React.useState({})
    const [errors, setErrors] = React.useState({})
    const [loadedAt, setLoadedAt] = React.useState(null)
    const [openQuery, setOpenQuery] = React.useState(null)
    const [openError, setOpenError] = React.useState(null)
    const [errorSamples, setErrorSamples] = React.useState(null)
    const [slowRows, setSlowRows] = React.useState(null)     // the opened query's samples
    const [pgRows, setPgRows] = React.useState(null)         // pg_stat_statements, read only while that view is shown
    const [people, setPeople] = React.useState({})           // { usage, cohorts }
    const [peopleError, setPeopleError] = React.useState({})
    const [testMail, setTestMail] = React.useState('')
    const [querySource, setQuerySource] = React.useState('server')   // dms-server's view or Postgres's
    const latest = React.useRef(0)
    const latestPeople = React.useRef(0)

    // The reads follow who is signed in, not the user object: a sign-in renewal replaces that object right after
    // the page loads, and keying on it sent every read twice. The token is taken when a read is sent.
    const userRef = React.useRef(user)
    React.useEffect(() => { userRef.current = user })
    const userId = user?.id
    const read = React.useCallback((path, query) => dmsTelemetry({ API_HOST, user: userRef.current, app, path, query }),
        [API_HOST, app, userId]) // eslint-disable-line react-hooks/exhaustive-deps

    const load = React.useCallback(async () => {
        if (!allowed) return
        const run = ++latest.current
        const scope = { minutes: range.minutes, app: appFilter === ALL_APPS ? undefined : appFilter }
        // Process stats come from the by=all read only; the other golden reads skip them (saturation=0).
        const reads = {
            status: () => read('status'),
            alerts: () => read('alerts'),
            all: () => read('health', { ...scope, by: 'all' }),
            series: () => read('health', { ...scope, by: range.series, saturation: 0 }),
            byApp: () => read('health', { minutes: range.minutes, by: 'app', saturation: 0 }),
            routes: () => read('health', { ...scope, by: 'route', saturation: 0 }),
            load: () => read('health', { ...scope, section: 'load', limit: 200 }),
            falcor: () => read('health', { ...scope, section: 'falcor', limit: 15 }),
            sync: () => read('health', { ...scope, section: 'sync' }),
            queries: () => read('health', { minutes: range.minutes, section: 'queries', limit: 15 }),
            errs: () => read('health', { ...scope, section: 'errors', limit: 25 }),
        }
        const names = Object.keys(reads)
        const answers = await Promise.allSettled(names.map(n => reads[n]()))
        if (run !== latest.current) return   // a newer load started: drop this one
        const next = {}, failed = {}
        answers.forEach((a, i) => { if (a.status === 'fulfilled') next[names[i]] = a.value; else failed[names[i]] = a.reason?.message || 'failed' })
        setData(next); setErrors(failed); setLoadedAt(new Date().toISOString())
    }, [allowed, read, range, appFilter])

    // People: its own reads, so picking another app reads only them
    const loadPeople = React.useCallback(async () => {
        if (!allowed || !peopleApp) return
        const run = ++latestPeople.current
        try {
            const usage = await read('usage', { app: peopleApp, days: range.days, limit: 15 })
            if (run === latestPeople.current) { setPeople(p => ({ ...p, usage })); setPeopleError(e => ({ ...e, usage: null })) }
        } catch (e) { if (run === latestPeople.current) setPeopleError(x => ({ ...x, usage: e.message })) }
    }, [allowed, read, peopleApp, range.days])

    React.useEffect(() => { load() }, [load])
    React.useEffect(() => { loadPeople() }, [loadPeople])
    // rows are written once a minute: reload each minute while the tab is visible
    React.useEffect(() => {
        if (!allowed) return
        const timer = setInterval(() => { if (document.visibilityState === 'visible') { load(); loadPeople() } }, RELOAD_MS)
        return () => clearInterval(timer)
    }, [allowed, load, loadPeople])
    // return rates: always 12 weeks (D-E5-3), rebuilt once a day, so read once per app, not each minute
    React.useEffect(() => {
        if (!allowed || !peopleApp) return
        let live = true
        setPeople(p => ({ ...p, cohorts: null }))
        read('usage', { app: peopleApp, days: 84, limit: 1 })
            .then(cohorts => live && setPeople(p => ({ ...p, cohorts })))
            .catch(e => live && setPeopleError(x => ({ ...x, cohorts: e.message })))
        return () => { live = false }
    }, [allowed, read, peopleApp])
    // Postgres's view of the queries: only while it is shown, refreshed with each reload
    React.useEffect(() => {
        if (!allowed || querySource !== 'pg') return
        let live = true
        read('health', { minutes: range.minutes, section: 'pg', limit: 15 })
            .then(r => live && setPgRows(r.rows || [])).catch(e => live && setPgRows({ error: e.message }))
        return () => { live = false }
    }, [allowed, read, querySource, range.minutes, loadedAt])
    // an opened query's slowest samples, when its row is opened
    React.useEffect(() => {
        setSlowRows(null)
        if (!openQuery) return
        let live = true
        read('health', { minutes: range.minutes, section: 'slow', limit: 500, app: appFilter === ALL_APPS ? undefined : appFilter })
            .then(r => live && setSlowRows((r.rows || []).filter(x => x.fingerprint === openQuery).slice(0, 5)))
            .catch(e => live && setSlowRows({ error: e.message }))
        return () => { live = false }
    }, [openQuery, range.minutes, appFilter, read])
    // the sidenav's section links are anchors on this page: scroll once the sections exist
    const loaded = loadedAt !== null
    React.useEffect(() => {
        const id = (location.hash || '').slice(1)
        if (id) document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, [location.hash, loaded])

    // an error group's samples, when its row is opened
    React.useEffect(() => {
        setErrorSamples(null)
        if (!openError) return
        read('health', { minutes: range.minutes, section: 'errors', fingerprint: openError, limit: 5 })
            .then(r => setErrorSamples(r.rows || [])).catch(e => setErrorSamples({ error: e.message }))
    }, [openError, range.minutes, read])

    if (!user?.authed || user?.isAuthenticating) return null
    if (!allowed) {
        return <div className={t.page}><div className={t.title}>Ops</div><p className={t.notice}>Ops is for people this site names for All Sites.</p></div>
    }

    const status = data.status
    const off = status && status.enabled === false
    const all = data.all?.golden?.[0] || null
    const sat = data.all?.saturation || { processes: [], pools: [] }
    const thresholds = data.alerts?.thresholds || {}
    const rows = (k) => data[k]?.rows || []
    const failedNote = (k) => (errors[k] ? <div className={t.error}>{`Couldn't load this: ${errors[k]}`}</div> : null)
    const nothing = (list, text = 'Nothing in this range.') => (list.length ? null : <div className={t.empty}>{text}</div>)
    const pill = (lvl) => <Pill activeStyle={PILL[lvl][0]} text={PILL[lvl][1]} />

    // ── the six numbers ──
    const cpu = sat.processes.length ? sat.processes.reduce((s, p) => s + (+p.cpu_pct || 0), 0) / sat.processes.length : null
    const loop = sat.processes.length ? Math.max(...sat.processes.map(p => +p.loop_p99_ms || 0)) : null
    const poolWait = sat.pools?.length ? Math.max(...sat.pools.map(p => +p.waiting_pct || 0)) : null
    const kpis = [
        { label: 'Requests', value: all ? short(all.rate_per_min) : '–', unit: '/min', note: all ? `${num(all.requests)} in range` : '', lvl: 'na' },
        { label: 'Server errors', value: all ? (all.error_rate * 100).toFixed(2) : '–', unit: '%', note: all ? `${num(all.refused)} refused (4xx)` : '', lvl: all ? level(all.error_rate, thresholds.errorRate) : 'na' },
        { label: 'Response p95', value: all ? ms(all.p95).split(' ')[0] : '–', unit: all ? ms(all.p95).split(' ')[1] : '', note: all ? `p99 ${ms(all.p99)}` : '', lvl: all ? level(all.p99, thresholds.p99Ms) : 'na' },
        { label: 'Loop delay p99', value: loop === null ? '–' : Math.round(loop), unit: 'ms', note: 'slowest process', lvl: level(loop, thresholds.loopMs) },
        { label: 'CPU', value: cpu === null ? '–' : Math.round(cpu), unit: '%', note: 'of one core, per process', lvl: 'na' },
        { label: 'DB pool waits', value: poolWait === null ? '–' : poolWait, unit: '%', note: 'of samples, busiest pool', lvl: level(poolWait, thresholds.poolWaitingPct) },
    ]

    // ── response-time series ──
    const series = rows('series').length ? rows('series') : (data.series?.golden || [])
    const yMax = Math.max(1, ...series.map(r => +r.p99 || 0))
    const yTop = yMax <= 100 ? 100 : yMax <= 500 ? 500 : yMax <= 1000 ? 1000 : Math.ceil(yMax / 1000) * 1000
    const pts = (key) => series.map((r, i) => `${series.length > 1 ? (i / (series.length - 1)) * 100 : 50},${100 - ((+r[key] || 0) / yTop) * 100}`).join(' ')
    const xLabels = series.length ? [0, Math.floor(series.length / 2), series.length - 1].map(i => series[i]?.t) : []

    // ── requests by app ──
    const byApp = (data.byApp?.golden || []).slice().sort((a, b) => b.requests - a.requests)
    const appTotal = byApp.reduce((s, r) => s + (+r.requests || 0), 0) || 1
    const appTop = byApp.length ? byApp[0].requests : 1

    // ── routes, joined with their database load ──
    const loadBy = new Map(rows('load').map(r => [`${r.app}|${r.method} ${r.route}`, r]))
    const loadByRoute = new Map()
    for (const r of rows('load')) {
        const k = `${r.method} ${r.route}`
        const o = loadByRoute.get(k) || { requests: 0, queries: 0, db_ms: 0 }
        o.requests += r.requests; o.queries += r.queries_per_request * r.requests; o.db_ms += r.db_ms
        loadByRoute.set(k, o)
    }
    const routes = (data.routes?.golden || []).map(r => ({ ...r, cost: (+r.requests || 0) * (+r.p50 || 0) }))
        .sort((a, b) => b.cost - a.cost).slice(0, 15)
    const routeLoad = (r) => (appFilter !== ALL_APPS ? loadBy.get(`${r.app}|${r.method} ${r.route}`) : null) || (() => {
        const o = loadByRoute.get(`${r.method} ${r.route}`)
        return o && o.requests ? { queries_per_request: o.queries / o.requests, db_share: null, db_ms_per_request: o.db_ms / o.requests } : null
    })()

    const falcor = rows('falcor'); const falcorTop = Math.max(1, ...falcor.map(r => +r.total_ms || 0))
    const queries = rows('queries'); const queryTop = Math.max(1, ...queries.map(r => +r.total_ms || 0))
    const pg = Array.isArray(pgRows) ? pgRows : []; const pgTop = Math.max(1, ...pg.map(r => +r.total_ms || 0))
    const errs = rows('errs')

    // ── people ──
    const usage = people.usage
    // the apps in the picker: those with requests in the range (requests by app), and this one
    const appsSeen = [...new Set(byApp.map(r => r.app).filter(Boolean))].sort()
    const usageEvents = usage?.events || []
    const eventTop = Math.max(1, ...usageEvents.map(e => e.events))
    const lastClosed = usage?.active?.[usage.active.length - 1]
    const cohortWeeks = []
    for (const c of people.cohorts?.cohorts || []) {
        let w = cohortWeeks.find(x => x.week === c.week)
        if (!w) cohortWeeks.push(w = { week: c.week, size: c.size, cells: [] })
        w.cells[c.offset] = c.size ? Math.round((c.users / c.size) * 100) : 0
    }
    const cohortCols = Math.min(13, Math.max(0, ...cohortWeeks.map(w => w.cells.length)))

    // ── telemetry's own cost ──
    const ws = status?.writerStats || []
    const recSamples = ws.reduce((s, r) => s + (+r.record_samples || 0), 0)
    const recAvgUs = recSamples ? ws.reduce((s, r) => s + (+r.record_us_sum || 0), 0) / recSamples : null
    const busyMax = ws.length ? Math.max(...ws.map(r => +r.busy_ms || 0)) : null
    const blockMax = ws.length ? Math.max(...ws.map(r => +r.max_block_ms || 0)) : null
    const dropped = ws.reduce((s, r) => s + (+r.dropped || 0), 0)
    const failedFlushes = ws.reduce((s, r) => s + (+r.failed_flushes || 0), 0)
    const runner = (status?.jobState || []).find(j => j.name === 'runner')

    const alerts = (data.alerts?.alerts || [])
        .filter(a => a.firing || a.event || a.resolved_at)
        .sort((a, b) => (b.firing ? 1 : 0) - (a.firing ? 1 : 0) || String(b.updated).localeCompare(String(a.updated)))
        .slice(0, 8)

    const sendTest = async () => {
        setTestMail('sending…')
        try {
            const r = await dmsTelemetryTestAlert({ API_HOST, user, app })
            setTestMail(r.sent ? `Sent to ${r.recipients} address${r.recipients === 1 ? '' : 'es'}.` : (r.error || 'Not sent.'))
        } catch (e) { setTestMail(e.message) }
    }

    const section = (id, title, note) => (
        <div id={id} className={t.sectionHead}><h2 className={t.sectionTitle}>{title}</h2>{note && <p className={t.sectionNote}>{note}</p>}</div>
    )
    const bar = ({ key, share, label, value, mono, muted }) => (
        <div key={key} className={t.barRow}>
            <div className={t.barFill} style={{ width: `${Math.max(0, Math.min(100, share))}%` }} />
            <span className={mono ? t.barLabelMono : muted ? t.barLabelMuted : t.barLabel}>{label}</span>
            <span className={t.barValue}>{value}</span>
        </div>
    )
    const cellBar = (share, value) => (
        <div className={t.cellBar}><div className={t.barFill} style={{ width: `${Math.max(2, Math.min(100, share))}%` }} /><span className={t.barValue}>{value}</span></div>
    )

    return (
        <div className={t.page}>
            <div className={t.filters}>
                <div className={t.rangeGroup} role='tablist' aria-label='Range'>
                    {RANGES.map(r => (
                        <button key={r.key} type='button' role='tab' aria-selected={r.key === range.key}
                            className={r.key === range.key ? t.rangeButtonOn : t.rangeButton} onClick={() => setRange(r)}>{r.key}</button>
                    ))}
                </div>
                <div className={t.filterSelect}>
                    <Select value={appFilter} onChange={v => setAppFilter(v || ALL_APPS)}
                        options={[{ label: 'All apps', value: ALL_APPS }, ...[...new Set([...appsSeen, ...(appFilter === ALL_APPS ? [] : [appFilter])])].map(a => ({ label: a, value: a }))]} />
                </div>
                <span className={t.spacer} />
                <span className={t.updated}>{loadedAt ? `updated ${clock(loadedAt)} · reloads each minute` : 'loading…'}</span>
            </div>

            <div className={t.title}>Ops</div>
            <p className={t.lede}>
                Every site this server serves.{' '}
                {sat.processes.length ? `${sat.processes.length} process${sat.processes.length === 1 ? '' : 'es'} reporting in this range.` : ''}
            </p>

            {off && <p className={t.notice}>Telemetry is off on this server (DMS_TELEMETRY=off). Nothing below is being recorded.</p>}
            {status && !off && !all && !errors.all && <p className={t.notice}>Nothing recorded in this range yet. Rows appear a minute or two after the first requests.</p>}

            {/* alerts (E8) */}
            <div className={t.grid}>
                <div className={t.full}>
                    <div className={t.card}>
                        <div className={t.cardBar}>
                            <span className={t.cardTitle}>Alerts</span>
                            <span className={t.spacer} />
                            <span className={t.cardNote}>
                                {data.alerts ? (data.alerts.enabled ? `Emailed to ${data.alerts.recipients} address${data.alerts.recipients === 1 ? '' : 'es'}` : 'Off: no DMS_ALERT_EMAILS or no SMTP settings') : ''}
                            </span>
                            {data.alerts?.enabled && <Button activeStyle='small' onClick={sendTest}>Send a test email</Button>}
                            {testMail && <span className={t.cardNote}>{testMail}</span>}
                        </div>
                        {failedNote('alerts')}
                        {alerts.map(a => (
                            <div key={a.key} className={t.alertRow}>
                                {pill(a.firing ? 'bad' : 'good')}
                                <span className={t.alertTitle}>{a.title || a.key}</span>
                                <span className={t.alertWhen}>
                                    {a.firing ? `firing since ${clock(a.since)}` : a.event ? clock(a.at) : `resolved ${clock(a.resolved_at)}`}
                                </span>
                            </div>
                        ))}
                        {data.alerts && !alerts.length && <div className={t.empty}>No alerts.</div>}
                    </div>
                </div>
            </div>

            {/* servers (E2) */}
            {section('servers', 'Are the servers behaving well?', 'Every request, by route, counted in memory and written once a minute.')}
            {failedNote('all')}
            <div className={t.kpis}>
                {kpis.map(k => (
                    <div key={k.label} className={t.kpi}>
                        <div className={t.kpiHead}><span className={t.kpiLabel}>{k.label}</span>{k.lvl !== 'na' && pill(k.lvl)}</div>
                        <div className={t.kpiValueRow}><span className={t.kpiValue}>{k.value}</span><span className={t.kpiUnit}>{k.unit}</span></div>
                        <div className={t.kpiNote}>{k.note}</div>
                    </div>
                ))}
            </div>
            <div className={t.grid}>
                <div className={t.wide}>
                    <div className={t.cardPad}>
                        <div className={t.padHeader}>
                            <span className={t.cardTitle}>Response time, all requests · ms</span>
                            <span className={t.legend}>
                                {['p50', 'p95', 'p99'].map((k, i) => (
                                    <span key={k} className={t.legendItem}><span className={t.legendSwatch} style={{ background: t.seriesColors[i] }} />{k}</span>
                                ))}
                            </span>
                        </div>
                        {series.length ? (
                            <>
                                <div className={t.chart}>
                                    <div className={t.chartTicks}>
                                        {[0, 0.5, 1].map(f => <span key={f} className={t.chartTick} style={{ top: `${100 - f * 100}%` }}>{num(Math.round(yTop * f))}</span>)}
                                    </div>
                                    <div className={t.chartPlot}>
                                        <svg className={t.chartSvg} viewBox='0 0 100 100' preserveAspectRatio='none' aria-hidden='true'>
                                            {[0, 50, 100].map(y => <line key={y} x1='0' x2='100' y1={y} y2={y} className={t.gridLine} strokeWidth='1' vectorEffect='non-scaling-stroke' />)}
                                            {['p50', 'p95', 'p99'].map((k, i) => (
                                                <polyline key={k} points={pts(k)} fill='none' stroke={t.seriesColors[i]} strokeWidth='2' strokeLinejoin='round' vectorEffect='non-scaling-stroke' />
                                            ))}
                                        </svg>
                                        {series.length < 30 && ['p50', 'p95', 'p99'].map((k, i) => series.map((r, j) => (
                                            <span key={`${k}${j}`} className={t.chartDot} title={`${clock(r.t)} ${k} ${ms(r[k])}`}
                                                style={{ background: t.seriesColors[i], left: `${series.length > 1 ? (j / (series.length - 1)) * 100 : 50}%`, top: `${100 - ((+r[k] || 0) / yTop) * 100}%` }} />
                                        )))}
                                    </div>
                                </div>
                                <div className={t.chartX}>{xLabels.map((x, i) => <span key={i}>{clock(x)}</span>)}</div>
                            </>
                        ) : nothing([])}
                    </div>
                </div>
                <div className={t.narrow}>
                    <div className={t.cardPad}>
                        <span className={t.cardTitle}>Requests by app</span>
                        <p className={t.cardNote}>{'"No app": hosted sites\' pages and files, and site-level loads.'}</p>
                        <div className={t.bars}>
                            {byApp.slice(0, 8).map(r => (
                                bar({ key: r.app || '-', share: (r.requests / appTop) * 100, label: r.app || 'no app', muted: !r.app,
                                    value: `${Math.round((r.requests / appTotal) * 100)}%` })
                            ))}
                        </div>
                        {nothing(byApp)}
                    </div>
                </div>
                <div className={t.full}>
                    <div className={t.card}>
                        <div className={t.cardHeader}>
                            <span className={t.cardTitle}>Processes</span>
                            <span className={t.cardNote}>Event-loop delay says Node is overloaded: above 100 ms every request waits.</span>
                        </div>
                        <div className={t.tableScroll}>
                            <table className={t.table}>
                                <thead><tr>
                                    <th className={t.th}>process</th><th className={t.thRight}>CPU</th><th className={t.thRight}>memory</th>
                                    <th className={t.thRight}>heap used</th><th className={t.thRight}>loop delay p99</th><th className={t.thRight}>GC / min</th>
                                    <th className={t.thRight}>live sockets · rooms</th><th className={t.th}>last report</th>
                                </tr></thead>
                                <tbody>
                                    {sat.processes.map(p => (
                                        <tr key={`${p.host}:${p.pid}`} className={t.tr}>
                                            <td className={t.tdCode}>{p.host} · pid {p.pid}</td>
                                            <td className={t.tdRight}>{pct(p.cpu_pct, 0)}</td>
                                            <td className={t.tdRight}>{num(Math.round(p.rss_mb))} MB</td>
                                            <td className={t.tdRight}>{num(Math.round(p.heap_used_mb))} MB · {pct(p.heap_pct, 0)}</td>
                                            <td className={t.tdRight}><span className={level(p.loop_p99_ms, thresholds.loopMs) === 'bad' ? t.hot : ''}>{ms(p.loop_p99_ms)}</span></td>
                                            <td className={t.tdRight}>{ms(p.gc_ms_per_min)}</td>
                                            <td className={t.tdRight}>{num(p.ws_clients)} · {num(p.sync_rooms)}</td>
                                            <td className={t.tdMuted}>{when(p.last)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            {nothing(sat.processes)}
                        </div>
                        {sat.pools?.length > 0 && (
                            <div className={t.cardFoot}>
                                {sat.pools.map(p => (
                                    <span key={p.pool}><span className={t.footerValue}>{p.pool}</span> pool: up to {p.total_max} connections, fewest idle {p.idle_min ?? '–'}, waited {pct(p.waiting_pct, 0)} of the time</span>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* where time goes (E3) */}
            {section('time', 'Where is the time going?', 'Sorted by total time: a little slow and called constantly costs more than very slow and rare.')}
            <div className={t.grid}>
                <div className={t.full}>
                    <div className={t.card}>
                        <div className={t.cardHeader}>
                            <span className={t.cardTitle}>Routes</span>
                            <span className={t.cardNote}>Sorted by requests × median, an estimate of total time.</span>
                        </div>
                        {failedNote('routes')}
                        <div className={t.tableScroll}>
                            <table className={t.table}>
                                <thead><tr>
                                    <th className={t.th}>route</th>{appFilter === ALL_APPS && <th className={t.th}>app</th>}<th className={t.th}>kind</th><th className={t.thRight}>requests</th>
                                    <th className={t.thRight}>p50</th><th className={t.thRight}>p95</th><th className={t.thRight}>p99</th>
                                    <th className={t.thRight}>errors</th><th className={t.thRight}>queries / req</th><th className={t.thRight}>db ms / req</th>
                                </tr></thead>
                                <tbody>
                                    {routes.map(r => {
                                        const l = routeLoad(r)
                                        return (
                                            <tr key={`${r.app}|${r.method} ${r.route}`} className={t.tr}>
                                                <td className={t.tdCode}>{r.method} {r.route}</td>
                                                {appFilter === ALL_APPS && <td className={t.tdName}>{r.app || 'no app'}</td>}
                                                <td className={t.tdTag}>{r.kind}</td>
                                                <td className={t.tdRight}>{short(r.requests)}</td>
                                                <td className={t.tdRight}>{ms(r.p50)}</td>
                                                <td className={t.tdRight}>{ms(r.p95)}</td>
                                                <td className={t.tdRight}><span className={+r.p99 > (thresholds.p99Ms || 5000) ? t.hot : ''}>{ms(r.p99)}</span></td>
                                                <td className={t.tdRight}><span className={r.errors ? t.hot : ''}>{r.errors ? pct(r.error_rate * 100) : '0'}</span></td>
                                                <td className={t.tdRight}>{l ? (+l.queries_per_request).toFixed(1) : '–'}</td>
                                                <td className={t.tdRight}>{l ? ms(l.db_ms_per_request) : '–'}</td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                            {nothing(routes)}
                        </div>
                    </div>
                </div>
                <div className={t.left}>
                    <div className={t.card}>
                        <div className={t.cardHeader}><span className={t.cardTitle}>Falcor routes</span></div>
                        {failedNote('falcor')}
                        <div className={t.tableScroll}>
                            <table className={t.table}>
                                <thead><tr>
                                    <th className={t.th}>route</th><th className={t.thRight}>calls</th><th className={t.thRight}>p95</th>
                                    <th className={t.thRight}>paths / call</th><th className={t.thRight}>failed</th><th className={t.th}>total time</th>
                                </tr></thead>
                                <tbody>
                                    {falcor.map(r => (
                                        <tr key={`${r.app}|${r.method}|${r.route}`} className={t.tr} title={r.app || 'no app'}>
                                            <td className={t.tdCode}>{r.route}</td>
                                            <td className={t.tdRight}>{short(r.calls)}</td>
                                            <td className={t.tdRight}>{ms(r.p95)}</td>
                                            <td className={t.tdRight}>{(+r.paths_per_call || 0).toFixed(1)}</td>
                                            <td className={t.tdRight}><span className={r.errors ? t.hot : ''}>{num(r.errors)}</span></td>
                                            <td className={t.td}>{cellBar((r.total_ms / falcorTop) * 100, ms(r.total_ms))}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            {nothing(falcor)}
                        </div>
                    </div>
                </div>
                <div className={t.right}>
                    <div className={t.card}>
                        <div className={t.cardHeader}><span className={t.cardTitle}>Live sync</span></div>
                        {failedNote('sync')}
                        <div className={t.tableScroll}>
                            <table className={t.table}>
                                <thead><tr>
                                    <th className={t.th}>app</th><th className={t.th}>op</th><th className={t.thRight}>calls</th>
                                    <th className={t.thRight}>changes</th><th className={t.thRight}>p95</th><th className={t.thRight}>too large</th>
                                </tr></thead>
                                <tbody>
                                    {rows('sync').map(r => (
                                        <tr key={`${r.app}|${r.op}`} className={t.tr}>
                                            <td className={t.tdName}>{r.app || 'no app'}</td><td className={t.tdTag}>{r.op}</td>
                                            <td className={t.tdRight}>{short(r.calls)}</td><td className={t.tdRight}>{short(r.changes)}</td>
                                            <td className={t.tdRight}>{ms(r.p95)}</td>
                                            <td className={t.tdRight}><span className={r.too_large ? t.warm : ''}>{num(r.too_large)}</span></td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            {nothing(rows('sync'))}
                        </div>
                    </div>
                </div>
                <div className={t.full}>
                    <div className={t.card}>
                        <div className={t.cardHeader}>
                            <span className={t.cardTitle}>Database queries</span>
                            <div className={t.rangeGroup} role='tablist' aria-label='Source'>
                                {[['server', 'as dms-server sees them'], ['pg', 'as Postgres sees them']].map(([k, label]) => (
                                    <button key={k} type='button' role='tab' aria-selected={querySource === k}
                                        className={querySource === k ? t.rangeButtonOn : t.rangeButton} onClick={() => setQuerySource(k)}>{label}</button>
                                ))}
                            </div>
                        </div>
                        {querySource === 'server' ? (
                            <>
                                {failedNote('queries')}
                                <div className={t.tableScroll}>
                                    <table className={t.table}>
                                        <thead><tr>
                                            <th className={t.th}>query shape</th><th className={t.th}>database</th><th className={t.thRight}>calls</th>
                                            <th className={t.thRight}>mean</th><th className={t.thRight}>p95</th><th className={t.thRight}>slow</th><th className={t.th}>total time</th>
                                        </tr></thead>
                                        <tbody>
                                            {queries.map(q => {
                                                const open = openQuery === q.fingerprint
                                                return (
                                                    <React.Fragment key={`${q.db}|${q.fingerprint}`}>
                                                        <tr className={open ? t.trOpen : t.trClick} onClick={() => setOpenQuery(open ? null : q.fingerprint)}>
                                                            <td className={t.tdCode}>{q.fingerprint}</td><td className={t.tdTag}>{q.db}</td>
                                                            <td className={t.tdRight}>{short(q.calls)}</td><td className={t.tdRight}>{ms(q.mean_ms)}</td>
                                                            <td className={t.tdRight}>{ms(q.p95)}</td>
                                                            <td className={t.tdRight}><span className={q.slow ? t.warm : ''}>{num(q.slow)}</span></td>
                                                            <td className={t.td}>{cellBar((q.total_ms / queryTop) * 100, ms(q.total_ms))}</td>
                                                        </tr>
                                                        {open && (
                                                            <tr><td colSpan={7} className={t.tdDetail}>
                                                                {slowRows === null ? <p className={t.detailLine}>loading…</p>
                                                                    : slowRows.error ? <p className={t.detailLine}>{slowRows.error}</p>
                                                                    : slowRows.length ? slowRows.map((s, i) => (
                                                                    <p key={i} className={t.detailLine}>{clock(s.ts)} · {ms(s.ms)} · {s.rows ?? '–'} rows · {s.route || '–'} · {s.app || 'no app'} · {s.host} pid {s.pid}</p>
                                                                )) : <p className={t.detailLine}>No samples over the slow threshold in this range.</p>}
                                                            </td></tr>
                                                        )}
                                                    </React.Fragment>
                                                )
                                            })}
                                        </tbody>
                                    </table>
                                    {nothing(queries)}
                                </div>
                                <div className={t.cardFoot}>Click a row for its slowest samples. Literals are replaced by ?, so one row is one query shape.</div>
                            </>
                        ) : (
                            <>
                                {pgRows?.error && <div className={t.error}>{`Couldn't load this: ${pgRows.error}`}</div>}
                                <div className={t.tableScroll}>
                                    <table className={t.table}>
                                        <thead><tr>
                                            <th className={t.th}>query</th><th className={t.th}>database</th><th className={t.thRight}>calls</th>
                                            <th className={t.thRight}>mean</th><th className={t.thRight}>rows</th><th className={t.thRight}>cache hits</th><th className={t.th}>total time</th>
                                        </tr></thead>
                                        <tbody>
                                            {pg.map(q => (
                                                <tr key={`${q.db}|${q.queryid}`} className={t.tr}>
                                                    <td className={t.tdCode}>{q.query}</td><td className={t.tdTag}>{q.db}</td>
                                                    <td className={t.tdRight}>{short(q.calls)}</td><td className={t.tdRight}>{ms(q.mean_ms)}</td>
                                                    <td className={t.tdRight}>{short(q.rows)}</td><td className={t.tdRight}>{pct(q.cache_hit_pct, 0)}</td>
                                                    <td className={t.td}>{cellBar((q.total_ms / pgTop) * 100, ms(q.total_ms))}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                    {pgRows === null ? <div className={t.empty}>loading…</div> : nothing(pg, 'Nothing from pg_stat_statements in this range (the extension may not be installed).')}
                                </div>
                                <div className={t.cardFoot}>pg_stat_statements, per-minute differences: every client of the database, with cache hits.</div>
                            </>
                        )}
                    </div>
                </div>
            </div>

            {/* errors (E4) */}
            {section('errors', 'What is breaking?', 'Server errors grouped by fingerprint (type, message without its numbers, top frame): one row per bug, not per occurrence.')}
            <div className={t.grid}>
                <div className={t.full}>
                    <div className={t.card}>
                        {failedNote('errs')}
                        <div className={t.tableScroll}>
                            <table className={t.table}>
                                <thead><tr>
                                    <th className={t.th}>error</th><th className={t.th}>where</th><th className={t.th}>app</th><th className={t.thRight}>count</th>
                                    <th className={t.th}>first seen</th><th className={t.th}>last seen</th><th className={t.th}>release</th>
                                </tr></thead>
                                <tbody>
                                    {errs.map(e => {
                                        const open = openError === e.fingerprint
                                        return (
                                            <React.Fragment key={`${e.app}|${e.fingerprint}`}>
                                                <tr className={open ? t.trOpen : t.trClick} onClick={() => setOpenError(open ? null : e.fingerprint)}>
                                                    <td className={t.tdCode}>{e.type ? `${e.type}: ${e.message}` : `${e.fingerprint} (no sample kept)`}</td>
                                                    <td className={t.tdTag}>{e.source} · {e.kind}</td>
                                                    <td className={t.tdName}>{e.app || 'no app'}</td>
                                                    <td className={t.tdRight}>{num(e.count)}</td>
                                                    <td className={t.tdMuted}>{clock(e.first_seen)}</td>
                                                    <td className={t.tdMuted}>{when(e.last_seen)}</td>
                                                    <td className={t.tdTag}>{(e.releases || []).length > 1 ? `${e.releases.length} releases` : (e.releases || [])[0] || '–'}</td>
                                                </tr>
                                                {open && (
                                                    <tr><td colSpan={7} className={t.tdDetail}>
                                                        {errorSamples === null ? <p className={t.detailLine}>loading…</p>
                                                            : errorSamples.error ? <p className={t.detailLine}>{errorSamples.error}</p>
                                                                : errorSamples.map((s, i) => (
                                                                    <div key={i}>
                                                                        <pre className={t.pre}>{s.stack || `${s.type}: ${s.message}`}</pre>
                                                                        <p className={t.detailLine}>{clock(s.ts)} · {s.route || '–'} · {s.app || 'no app'} · {s.source === 'client' ? (s.browser || 'browser') : (s.user_id ? `user ${s.user_id}` : 'no user')} · {s.release || '–'} · {s.source === 'client' ? `received by ${s.host}` : `${s.host} pid ${s.pid}`}</p>
                                                                    </div>
                                                                ))}
                                                    </td></tr>
                                                )}
                                            </React.Fragment>
                                        )
                                    })}
                                </tbody>
                            </table>
                            {nothing(errs, 'No errors in this range.')}
                        </div>
                    </div>
                </div>
            </div>

            {/* people, one app at a time (E5) */}
            <div id='users' className={t.sectionHead}>
                <div className={t.cardHeader}>
                    <div>
                        <h2 className={t.sectionTitle}>What are people doing? · {peopleApp}</h2>
                        <p className={t.sectionNote}>One app at a time: these numbers never follow a person across apps. Named by the permission each action needed.</p>
                    </div>
                    <div className={t.filterSelect}>
                        <Select value={peopleApp} onChange={v => v && setPeopleApp(v)}
                            options={[...new Set([app, ...appsSeen])].map(a => ({ label: a, value: a }))} />
                    </div>
                </div>
            </div>
            {peopleError.usage && <div className={t.error}>{`Couldn't load this: ${peopleError.usage}`}</div>}
            <div className={t.kpis4}>
                {[
                    ['Active today', usage?.live?.today, 'people so far (UTC)'],
                    ['Last 7 days', usage?.live?.week ?? lastClosed?.wau, 'people'],
                    ['Last 30 days', usage?.live?.month ?? lastClosed?.mau, 'people'],
                    ['New', lastClosed?.new_users, lastClosed ? `on ${lastClosed.day}, first seen in 90 days` : 'after the first full day'],
                ].map(([label, v, note]) => (
                    <div key={label} className={t.kpi}>
                        <div className={t.kpiLabel}>{label}</div>
                        <div className={t.kpiValueRow}><span className={t.kpiValue}>{v === null || v === undefined ? '–' : num(v)}</span></div>
                        <div className={t.kpiNote}>{note}</div>
                    </div>
                ))}
            </div>
            <div className={t.grid}>
                <div className={t.right}>
                    <div className={t.cardPad}>
                        <span className={t.cardTitle}>What they did, last {range.days === 1 ? 'day' : `${range.days} days`}</span>
                        <p className={t.cardNote}>Saved writes, by the permission each needed; signing in and opening the site.</p>
                        <div className={t.bars}>
                            {usageEvents.slice(0, 12).map(e => (
                                bar({ key: `${e.event}|${e.kind}`, mono: true, share: (e.events / eventTop) * 100, label: e.event,
                                    value: `${num(e.events)}${e.users === null ? '' : ` · ${num(e.users)} people`}` })
                            ))}
                        </div>
                        {nothing(usageEvents)}
                    </div>
                </div>
                <div className={t.left}>
                    <div className={t.card}>
                        <div className={t.cardHeader}>
                            <span className={t.cardTitle}>Most active people</span>
                            <span className={t.cardNote}>Names are kept 90 days.</span>
                        </div>
                        {usage && !usage.users ? <div className={t.empty}>Names are kept 90 days. Pick a shorter range to see who.</div> : (
                            <div className={t.tableScroll}>
                                <table className={t.table}>
                                    <thead><tr>
                                        <th className={t.th}>person</th><th className={t.thRight}>actions</th><th className={t.thRight}>kinds of action</th><th className={t.th}>last seen</th>
                                    </tr></thead>
                                    <tbody>
                                        {(usage?.users || []).map(u => (
                                            <tr key={u.user_id} className={t.tr}>
                                                <td className={t.td}>{u.email || `user ${u.user_id}`}</td>
                                                <td className={t.tdRight}>{num(u.events)}</td>
                                                <td className={t.tdRight}>{num(u.distinct_events)}</td>
                                                <td className={t.tdMuted}>{when(u.last_seen)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                                {nothing(usage?.users || [])}
                            </div>
                        )}
                    </div>
                </div>
                <div className={t.full}>
                    <div className={t.cardPad}>
                        <div className={t.padHeader}>
                            <span className={t.cardTitle}>Do new people come back?</span>
                            <span className={t.cardNote}>Each row: the people first seen that week; each cell: the share active again n weeks later.</span>
                        </div>
                        {cohortWeeks.length ? (
                            <div className={t.tableScroll}>
                                <table className={t.table}>
                                    <thead><tr>
                                        <th className={t.th}>first seen</th><th className={t.thRight}>people</th>
                                        {Array.from({ length: cohortCols }, (_, i) => <th key={i} className={t.thRight}>wk {i}</th>)}
                                    </tr></thead>
                                    <tbody>
                                        {cohortWeeks.map(w => (
                                            <tr key={w.week} className={t.tr}>
                                                <td className={t.tdName}>week of {w.week}</td><td className={t.tdRight}>{num(w.size)}</td>
                                                {Array.from({ length: cohortCols }, (_, i) => (
                                                    <td key={i} className={t.cohortCell}
                                                        style={w.cells[i] === undefined ? undefined : { background: `color-mix(in srgb, ${t.cohortShade} ${Math.round(w.cells[i] * 0.55)}%, transparent)` }}>
                                                        {w.cells[i] === undefined ? '' : `${w.cells[i]}%`}
                                                    </td>
                                                ))}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : <div className={t.empty}>Return rates start after the first full week.</div>}
                    </div>
                </div>
            </div>

            {/* telemetry's own cost (E1) */}
            <div id='writer' className={t.footer}>
                <span className={t.footerLabel}>telemetry · its own cost, this process</span>
                <span className={t.footerItem}>recording <span className={t.footerValue}>{recAvgUs === null ? '–' : `${recAvgUs.toFixed(1)} µs`}</span> avg</span>
                <span className={t.footerItem}>writing <span className={t.footerValue}>{busyMax === null ? '–' : `${busyMax.toFixed(1)} ms`}</span>/min of 50</span>
                <span className={t.footerItem}>longest block <span className={t.footerValue}>{blockMax === null ? '–' : `${blockMax.toFixed(1)} ms`}</span></span>
                <span className={t.footerItem}>dropped <span className={t.footerValue}>{num(dropped)}</span> · failed writes <span className={t.footerValue}>{num(failedFlushes)}</span></span>
                <span className={t.footerItem}>jobs <span className={t.footerValue}>{runner ? `ran ${when(runner.updated_at)}` : 'not run yet'}</span></span>
                <span className={t.footerItem}>user ids <span className={t.footerValue}>{status ? (status.userIds === false ? 'off' : 'kept 90 days') : '–'}</span></span>
            </div>
        </div>
    )
}
