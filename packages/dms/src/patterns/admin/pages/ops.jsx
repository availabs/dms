import React from 'react'
import { useLocation, useSearchParams } from 'react-router'
import { AdminContext } from '../context'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { siteHoldsNamed, ALL_SITES } from '../../../dms-manager/auth/admin'
import { dmsTelemetry, dmsTelemetryTestAlert, dmsTelemetryWrite } from '../../../api'
import { opsPageTheme } from './ops.theme'
import { OpsTimeChart, OpsSpark } from './opsTimeChart'
import { fillBuckets, stepFor, windowLabel, change, MINUTE } from './opsChart'
import { num, short, ms, pct, when, clock, level, PILL } from './opsFormat'
import { OpsSiteHealth, OpsReleases, OpsObjectives, OpsJobs, OpsSecurity, OpsVitals, OpsCapacity, OpsEvidence } from './opsCards'

// The admin's Ops page (plat_observability E6; src/dms/planning/tasks/current/observability-e6-ops-page.md; mockup
// design_system_v6/pages/admin-ops.html): how the server is doing, from the telemetry dms-server records (E1–E5, E8).
// For a person the site row names for `all-sites`; every route it reads checks that again (telemetry/routes.js).
// It writes nothing but the alert test email. One page, its sections anchored from the sidenav; it reloads each
// minute while open, since rows are written once a minute.
// E6b (observability-e6b-ops-dashboard-improvements.md): one filter for the whole page, kept in the URL: a range or a
// window narrowed from a chart (`from` / `to`), and an app, set from the picker or by clicking an app anywhere.
// E9 (observability-e9-ops-dashboard-round-2.md): objectives, release markers, every site worst first, a narrowed
// window's evidence, last week's line, background jobs, sign-in security, page speed, capacity, and alerts that can be
// acknowledged and silenced, with what to do and a history.

const RANGES = [
    { key: '1h', minutes: 60, series: 'minute', days: 1 },
    { key: '24h', minutes: 1440, series: 'hour', days: 1 },
    { key: '7d', minutes: 10080, series: 'hour', days: 7 },
    { key: '30d', minutes: 43200, series: 'hour', days: 30 },
]
const ALL_APPS = '_all'
const RELOAD_MS = 60 * 1000
const WEEK = 7 * 24 * 60 * MINUTE
const EVIDENCE_MAX = 3 * 60 * MINUTE      // a narrowed window this short lists its samples
const SILENCES = [[60, '1 h'], [240, '4 h'], [1440, '1 day']]

export default function OpsPage() {
    const { API_HOST, app, user, authPermissions, subdomain } = React.useContext(AdminContext) || {}
    const { UI, theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const { Button, Select, Pill } = UI
    const t = { ...opsPageTheme, ...getComponentTheme(themeFromContext, 'admin.opsPage') }
    const location = useLocation()

    const allowed = siteHoldsNamed(user, authPermissions, ALL_SITES, subdomain || '')
    // the page's one filter, in the URL so a link shows the same view; a new filter is a history entry, so Back undoes
    // a narrowing
    const [params, setParams] = useSearchParams()
    const range = RANGES.find(r => r.key === params.get('range')) || RANGES[1]
    const fromParam = +params.get('from'), toParam = +params.get('to')
    const narrowed = fromParam > 0 && toParam > fromParam ? { from: fromParam, to: toParam } : null
    const appFilter = params.get('app') || ALL_APPS
    const setFilter = React.useCallback((changes) => {
        setParams(prev => {
            const next = new URLSearchParams(prev)
            for (const [k, v] of Object.entries(changes)) {
                if (v === null || v === undefined || v === '' || v === ALL_APPS) next.delete(k); else next.set(k, String(v))
            }
            return next
        }, { preventScrollReset: true })
    }, [setParams])
    const setRange = (r) => setFilter({ range: r.key === RANGES[1].key ? null : r.key, from: null, to: null })
    const setAppFilter = (a) => setFilter({ app: a })
    const toggleApp = (a) => setAppFilter(appFilter === a ? null : a)
    const narrow = (from, to) => setFilter({ from, to })
    // reads take the window: a narrowed one as from / to, else the range, ending now
    const spanMs = narrowed ? narrowed.to - narrowed.from : range.minutes * MINUTE
    const seriesBy = narrowed ? stepFor(spanMs) : range.series
    const winKey = narrowed ? `${narrowed.from}-${narrowed.to}` : range.key
    const win = React.useMemo(() => (narrowed ? { from: narrowed.from, to: narrowed.to } : { minutes: range.minutes }), [winKey]) // eslint-disable-line react-hooks/exhaustive-deps
    // People reads one app: the app filter's, or this site's while every app is shown
    const peopleApp = appFilter !== ALL_APPS ? appFilter : app
    const [hover, setHover] = React.useState(null)            // the time charts' shared crosshair: a bucket index
    const [loadedKey, setLoadedKey] = React.useState(null)    // the filter the shown answer belongs to
    const [data, setData] = React.useState({})
    const [errors, setErrors] = React.useState({})
    const [loadedAt, setLoadedAt] = React.useState(null)
    const [openQuery, setOpenQuery] = React.useState(null)
    const [openError, setOpenError] = React.useState(null)
    const [errorSamples, setErrorSamples] = React.useState(null)
    const [slowRows, setSlowRows] = React.useState(null)     // the opened query's samples
    const [callerRows, setCallerRows] = React.useState(null) // the opened query's callers
    const [pgRows, setPgRows] = React.useState(null)         // pg_stat_statements, read only while that view is shown
    const [people, setPeople] = React.useState({})           // { usage, cohorts }
    const [peopleError, setPeopleError] = React.useState({})
    const [testMail, setTestMail] = React.useState('')
    const [querySource, setQuerySource] = React.useState('server')   // dms-server's view or Postgres's
    const [slo, setSlo] = React.useState({})                  // { report, error }
    const [capacity, setCapacity] = React.useState({})        // { report, error }
    const [evidence, setEvidence] = React.useState({ slow: null, errors: null })
    const [showHistory, setShowHistory] = React.useState(false)
    const [history, setHistory] = React.useState(null)
    const [alertBusy, setAlertBusy] = React.useState('')
    const latest = React.useRef(0)
    const latestPeople = React.useRef(0)

    // The reads follow who is signed in, not the user object: a sign-in renewal replaces that object right after
    // the page loads, and keying on it sent every read twice. The token is taken when a read is sent.
    const userRef = React.useRef(user)
    React.useEffect(() => { userRef.current = user })
    const userId = user?.id
    const read = React.useCallback((path, query) => dmsTelemetry({ API_HOST, user: userRef.current, app, path, query }),
        [API_HOST, app, userId]) // eslint-disable-line react-hooks/exhaustive-deps
    const write = React.useCallback((path, body) => dmsTelemetryWrite({ API_HOST, user: userRef.current, app, path, body }),
        [API_HOST, app, userId]) // eslint-disable-line react-hooks/exhaustive-deps

    const load = React.useCallback(async () => {
        if (!allowed) return
        const run = ++latest.current
        const key = `${winKey}|${appFilter}`
        const scope = { ...win, app: appFilter === ALL_APPS ? undefined : appFilter }
        // the same span just before, for each tile's change
        const to = narrowed ? narrowed.to : Date.now()
        const prev = { from: to - 2 * spanMs, to: to - spanMs, app: scope.app }
        // the same window a week before, for the charts' faint line (up to a week long: a longer one would overlap it)
        const ghost = spanMs <= WEEK ? { from: to - spanMs - WEEK, to: to - WEEK, app: scope.app } : null
        // Process stats come from the by=all reads and the series (its per-bucket stats feed the tile trends); the
        // other golden reads skip them (saturation=0). Queries and Postgres statements aren't recorded by app.
        const reads = {
            status: () => read('status'),
            alerts: () => read('alerts'),
            all: () => read('health', { ...scope, by: 'all' }),
            prev: () => read('health', { ...prev, by: 'all' }),
            series: () => read('health', { ...scope, by: seriesBy }),
            byApp: () => read('health', { ...win, by: 'app', saturation: 0 }),
            routes: () => read('health', { ...scope, by: 'route', saturation: 0 }),
            load: () => read('health', { ...scope, section: 'load', limit: 200 }),
            falcor: () => read('health', { ...scope, section: 'falcor', limit: 15 }),
            sync: () => read('health', { ...scope, section: 'sync' }),
            queries: () => read('health', { ...win, section: 'queries', limit: 15 }),
            errs: () => read('health', { ...scope, section: 'errors', limit: 25, detail: 1 }),
            // E9
            prevByApp: () => read('health', { from: prev.from, to: prev.to, by: 'app', saturation: 0 }),
            ghost: () => (ghost ? read('health', { ...ghost, by: seriesBy, saturation: 0 }) : Promise.resolve(null)),
            releases: () => read('releases', win),
            jobs: () => read('jobs', win),
            security: () => read('security', { ...win, by: seriesBy }),
            vitals: () => read('vitals', { ...scope, limit: 25 }),
        }
        const names = Object.keys(reads)
        const answers = await Promise.allSettled(names.map(n => reads[n]()))
        if (run !== latest.current) return   // a newer load started: drop this one
        const next = {}, failed = {}
        answers.forEach((a, i) => { if (a.status === 'fulfilled') next[names[i]] = a.value; else failed[names[i]] = a.reason?.message || 'failed' })
        setData(next); setErrors(failed); setLoadedAt(new Date().toISOString()); setLoadedKey(key)
    }, [allowed, read, win, winKey, narrowed?.to, spanMs, seriesBy, appFilter]) // eslint-disable-line react-hooks/exhaustive-deps

    // People: its own reads, so picking another app reads only them
    const loadPeople = React.useCallback(async () => {
        if (!allowed || !peopleApp) return
        const run = ++latestPeople.current
        try {
            const to = narrowed ? narrowed.to : Date.now()
            const usage = await read('usage', { app: peopleApp, from: to - spanMs, to, limit: 15 })
            if (run === latestPeople.current) { setPeople(p => ({ ...p, usage })); setPeopleError(e => ({ ...e, usage: null })) }
        } catch (e) { if (run === latestPeople.current) setPeopleError(x => ({ ...x, usage: e.message })) }
    }, [allowed, read, peopleApp, winKey]) // eslint-disable-line react-hooks/exhaustive-deps

    React.useEffect(() => { load() }, [load])
    React.useEffect(() => { loadPeople() }, [loadPeople])
    // rows are written once a minute: reload each minute while the tab is visible
    React.useEffect(() => {
        if (!allowed) return
        if (narrowed && narrowed.to < Date.now() - 2 * MINUTE) return   // a past window: its rows are written
        const timer = setInterval(() => { if (document.visibilityState === 'visible') { load(); loadPeople() } }, RELOAD_MS)
        return () => clearInterval(timer)
    }, [allowed, load, loadPeople, narrowed?.to]) // eslint-disable-line react-hooks/exhaustive-deps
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
        read('health', { ...win, section: 'pg', limit: 15 })
            .then(r => live && setPgRows(r.rows || [])).catch(e => live && setPgRows({ error: e.message }))
        return () => { live = false }
    }, [allowed, read, querySource, win, loadedAt])
    // an opened query's callers and slowest samples, when its row is opened
    React.useEffect(() => {
        setSlowRows(null); setCallerRows(null)
        if (!openQuery) return
        let live = true
        read('health', { ...win, section: 'callers', fingerprint: openQuery, limit: 10 })
            .then(r => live && setCallerRows(r.error ? { error: r.error } : (r.rows || [])))
            .catch(e => live && setCallerRows({ error: e.message }))
        read('health', { ...win, section: 'slow', fingerprint: openQuery, limit: 5, app: appFilter === ALL_APPS ? undefined : appFilter })
            .then(r => live && setSlowRows(r.rows || []))
            .catch(e => live && setSlowRows({ error: e.message }))
        return () => { live = false }
    }, [openQuery, win, appFilter, read])
    // objectives: 30 days whatever the filter, so read on open and after a change, and with the minute reload
    const loadSlo = React.useCallback(() => {
        if (!allowed) return
        read('slo').then(report => setSlo({ report })).catch(e => setSlo(x => ({ ...x, error: e.message })))
    }, [allowed, read])
    React.useEffect(() => { loadSlo() }, [loadSlo, loadedAt])
    const saveSlo = async (body) => { await write('slo', body); loadSlo() }
    const removeSlo = async (a) => { await write('slo/remove', { app: a }); loadSlo() }
    // capacity: sizes don't move by the minute: read on open and when asked
    // one address's or one account's failed sign-ins, when its row is opened in Sign-in security
    const loadAttempts = React.useCallback((q) => read('security/attempts', { ...win, ...q }), [read, win])
    const loadCapacity = React.useCallback(() => {
        if (!allowed) return
        setCapacity(c => ({ report: c.report, error: null }))
        read('capacity').then(report => setCapacity({ report })).catch(e => setCapacity(x => ({ ...x, error: e.message })))
    }, [allowed, read])
    React.useEffect(() => { loadCapacity() }, [loadCapacity])
    // a short narrowed window: its error samples and slow queries, listed
    const evidenceOn = narrowed && spanMs <= EVIDENCE_MAX
    React.useEffect(() => {
        if (!allowed || !evidenceOn) return
        let live = true
        setEvidence({ slow: null, errors: null })
        const scopeApp = appFilter === ALL_APPS ? undefined : appFilter
        read('health', { ...win, section: 'slow', limit: 100, app: scopeApp })
            .then(r => live && setEvidence(x => ({ ...x, slow: r.rows || [] }))).catch(() => live && setEvidence(x => ({ ...x, slow: [] })))
        read('health', { ...win, section: 'samples', limit: 100, app: scopeApp })
            .then(r => live && setEvidence(x => ({ ...x, errors: r.rows || [] }))).catch(() => live && setEvidence(x => ({ ...x, errors: [] })))
        return () => { live = false }
    }, [allowed, evidenceOn, win, appFilter, read])
    // the alerts' history, while it is open: the page's window, or the last 7 days with a range shorter than that
    React.useEffect(() => {
        if (!allowed || !showHistory) return
        let live = true
        const to = narrowed ? narrowed.to : Date.now()
        read('alerts/history', { from: to - Math.max(spanMs, WEEK), to, limit: 100 })
            .then(r => live && setHistory(r.rows || [])).catch(e => live && setHistory({ error: e.message }))
        return () => { live = false }
    }, [allowed, showHistory, winKey, loadedAt, read]) // eslint-disable-line react-hooks/exhaustive-deps
    const alertAction = async (path, body) => {
        setAlertBusy('saving…')
        try { await write(path, body); setAlertBusy(''); load() } catch (e) { setAlertBusy(e.message) }
    }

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
        read('health', { ...win, section: 'errors', fingerprint: openError, limit: 5 })
            .then(r => setErrorSamples(r.rows || [])).catch(e => setErrorSamples({ error: e.message }))
    }, [openError, win, read])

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

    // ── the time series: every bucket of the window, placed by time; an empty one is a gap ──
    const seriesRows = data.series?.golden || []
    const stepMs = data.series?.step_ms || (seriesBy === 'hour' ? 60 * MINUTE : MINUTE)
    const winFrom = data.series?.from ? Date.parse(data.series.from) : null
    const winTo = data.series?.to ? Date.parse(data.series.to) : null
    const buckets = fillBuckets(seriesRows, { from: winFrom, to: winTo, step: stepMs })
    const satBuckets = fillBuckets(data.series?.saturation?.series || [], { from: winFrom, to: winTo, step: stepMs })
    const bucketMin = stepMs / MINUTE
    const trend = (list, f) => list.map(b => (b.row ? f(b.row) : null))
    const latencySeries = ['p50', 'p95', 'p99'].map((k, i) => ({ key: k, label: k, color: t.seriesColors[i], value: (r) => r[k], format: ms }))
    const requestSeries = [
        { key: 'ok', label: 'answered', color: t.requestColors[0], value: (r) => Math.max(0, (+r.requests || 0) - (+r.errors || 0) - (+r.refused || 0)), format: num },
        { key: 'refused', label: 'refused (401/403)', color: t.requestColors[1], value: (r) => +r.refused || 0, format: num },
        { key: 'errors', label: 'server errors (5xx)', color: t.requestColors[2], value: (r) => +r.errors || 0, format: num },
    ]
    const perBucket = bucketMin === 1 ? 'minute' : 'hour'
    const windowText = narrowed ? windowLabel(narrowed.from, narrowed.to) : `the last ${range.key}`
    const prevText = narrowed ? 'the span before' : `the ${range.key} before`

    // ── the six numbers, each with its trend over the window and its change against the span before ──
    const prevAll = data.prev?.golden?.[0] || null
    const prevSat = data.prev?.saturation || { processes: [], pools: [] }
    const cpuOf = (st) => (st.processes.length ? st.processes.reduce((s, p) => s + (+p.cpu_pct || 0), 0) / st.processes.length : null)
    const loopOf = (st) => (st.processes.length ? Math.max(...st.processes.map(p => +p.loop_p99_ms || 0)) : null)
    const poolOf = (st) => (st.pools?.length ? Math.max(...st.pools.map(p => +p.waiting_pct || 0)) : null)
    const cpu = cpuOf(sat), loop = loopOf(sat), poolWait = poolOf(sat)
    const kpis = [
        { label: 'Requests', value: all ? short(all.rate_per_min) : '–', unit: '/min', note: all ? `${num(all.requests)} in range` : '', lvl: 'na',
            spark: trend(buckets, r => r.requests / bucketMin), chg: change(all?.rate_per_min, prevAll?.rate_per_min) },
        { label: 'Server errors', value: all ? (all.error_rate * 100).toFixed(2) : '–', unit: '%', note: all ? `${num(all.refused)} refused (401/403)` : '', lvl: all ? level(all.error_rate, thresholds.errorRate) : 'na',
            spark: trend(buckets, r => r.error_rate * 100), chg: change(all?.error_rate, prevAll?.error_rate) },
        { label: 'Response p95', value: all ? ms(all.p95).split(' ')[0] : '–', unit: all ? ms(all.p95).split(' ')[1] : '', note: all ? `p99 ${ms(all.p99)}` : '', lvl: all ? level(all.p99, thresholds.p99Ms) : 'na',
            spark: trend(buckets, r => r.p95), chg: change(all?.p95, prevAll?.p95) },
        { label: 'Loop delay p99', value: loop === null ? '–' : Math.round(loop), unit: 'ms', note: 'slowest process', lvl: level(loop, thresholds.loopMs),
            spark: trend(satBuckets, r => r.loop_p99_ms), chg: change(loop, loopOf(prevSat)) },
        { label: 'CPU', value: cpu === null ? '–' : Math.round(cpu), unit: '%', note: 'of one core, per process', lvl: 'na',
            spark: trend(satBuckets, r => r.cpu_pct), chg: change(cpu, cpuOf(prevSat)) },
        { label: 'DB pool waits', value: poolWait === null ? '–' : poolWait, unit: '%', note: 'of samples, busiest pool', lvl: level(poolWait, thresholds.poolWaitingPct),
            spark: trend(satBuckets, r => r.pool_waiting_pct), chg: change(poolWait, poolOf(prevSat)) },
    ]

    // ── E9: last week's line, the server starts on the charts ──
    const ghostBuckets = data.ghost ? fillBuckets(data.ghost.golden || [], { from: winFrom - WEEK, to: winTo - WEEK, step: stepMs, now: Infinity }) : null
    const latencyGhost = ghostBuckets ? { buckets: ghostBuckets, label: 'last week', value: (r) => r.p95, format: ms } : null
    const requestGhost = ghostBuckets ? { buckets: ghostBuckets, label: 'last week', value: (r) => +r.requests || 0, format: num } : null
    const starts = data.releases?.rows || []
    const markers = starts.map(s => ({
        at: Date.parse(s.at), changed: !!s.changed,
        title: `${clock(s.at)} · ${s.changed ? `new release ${s.release || ''}` : s.changed === false ? `restart (${s.release || 'same release'})` : `started (${s.release || 'no release name'})`} on ${s.host}. Click to show the hour either side.`,
    }))
    const narrowToStart = (m) => narrow(m.at - 60 * MINUTE, Math.min(Date.now(), m.at + 60 * MINUTE))
    const appsForSlo = [...new Set((data.byApp?.golden || []).map(r => r.app).filter(Boolean))].sort()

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

    const appCell = (a) => (a
        ? <button type='button' className={t.appLink} title={appFilter === a ? 'Show every app' : `Show only ${a}`}
            onClick={(e) => { e.stopPropagation(); toggleApp(a) }}>{a}</button>
        : 'no app')
    const notByApp = (what) => (appFilter !== ALL_APPS ? <div className={t.scopeNote}>{`${what} aren't recorded by app: this shows every app.`}</div> : null)
    const dim = loadedKey !== null && loadedKey !== `${winKey}|${appFilter}` ? t.loading : t.loaded

    return (
        <div className={t.page}>
            <div className={t.filters}>
                <div className={t.rangeGroup} role='tablist' aria-label='Range'>
                    {RANGES.map(r => (
                        <button key={r.key} type='button' role='tab' aria-selected={!narrowed && r.key === range.key}
                            className={!narrowed && r.key === range.key ? t.rangeButtonOn : t.rangeButton} onClick={() => setRange(r)}>{r.key}</button>
                    ))}
                </div>
                {narrowed && (
                    <span className={t.windowChip}>
                        {windowLabel(narrowed.from, narrowed.to)}
                        <button type='button' className={t.windowChipClear} aria-label={`Back to the last ${range.key}`} title={`Back to the last ${range.key}`}
                            onClick={() => setFilter({ from: null, to: null })}>✕</button>
                    </span>
                )}
                <div className={t.filterSelect}>
                    <Select value={appFilter} onChange={v => setAppFilter(v || ALL_APPS)}
                        options={[{ label: 'All apps', value: ALL_APPS }, ...[...new Set([...appsSeen, ...(appFilter === ALL_APPS ? [] : [appFilter])])].map(a => ({ label: a, value: a }))]} />
                </div>
                <span className={t.spacer} />
                <span className={t.updated}>
                    {!loadedAt ? 'loading…' : narrowed && narrowed.to < Date.now() - 2 * MINUTE ? `a past window · updated ${clock(loadedAt)}` : `updated ${clock(loadedAt)} · reloads each minute`}
                </span>
            </div>

            <div className={t.title}>Ops</div>
            <p className={t.lede}>
                {appFilter === ALL_APPS ? 'Every site this server serves' : appFilter}, {windowText}.{' '}
                {sat.processes.length ? `${sat.processes.length} process${sat.processes.length === 1 ? '' : 'es'} reporting.` : ''}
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
                            <Button activeStyle='small' onClick={() => setShowHistory(v => !v)}>{showHistory ? 'Hide history' : 'History'}</Button>
                        </div>
                        {failedNote('alerts')}
                        {alertBusy && <div className={t.error}>{alertBusy}</div>}
                        {alerts.map(a => (
                            <div key={a.key} className={t.alertRow}>
                                {pill(a.firing ? 'bad' : a.event ? 'warn' : 'good')}
                                <span className={t.alertTitle}>{a.title || a.key}</span>
                                {a.acked_by && a.firing && <span className={t.alertMeta}>{`seen by ${a.acked_by}, ${clock(a.acked_at)}`}</span>}
                                {a.silenced_until && <span className={t.alertMeta}>{`silenced until ${clock(a.silenced_until)}`}</span>}
                                <span className={t.alertWhen}>
                                    {a.firing ? `firing since ${clock(a.since)}` : a.event ? clock(a.at) : `resolved ${clock(a.resolved_at)}`}
                                </span>
                                {(a.firing || !a.event) && (
                                    <span className={t.alertActions}>
                                        {a.firing && !a.acked_by && <button type='button' className={t.linkButton} onClick={() => alertAction('alerts/ack', { key: a.key })}>{"I'm on it"}</button>}
                                        {a.silenced_until
                                            ? <button type='button' className={t.linkButton} onClick={() => alertAction('alerts/silence', { key: a.key, minutes: 0 })}>unsilence</button>
                                            : SILENCES.map(([m, label]) => (
                                                <button key={m} type='button' className={t.linkButton} title={`No email for this alert for ${label}; it still shows here`}
                                                    onClick={() => alertAction('alerts/silence', { key: a.key, minutes: m })}>{`silence ${label}`}</button>
                                            ))}
                                    </span>
                                )}
                                {a.firing && a.runbook && <span className={t.alertRunbook}>{`What to do: ${a.runbook}`}{data.alerts.runbookUrl && <> <a className={t.linkButton} href={data.alerts.runbookUrl} target='_blank' rel='noreferrer'>runbook</a></>}</span>}
                            </div>
                        ))}
                        {data.alerts && !alerts.length && <div className={t.empty}>No alerts.</div>}
                        {showHistory && (
                            <div className={t.cardFoot}>
                                {history === null ? 'loading…' : history.error ? history.error : !history.length ? 'Nothing in the alerts\' history for this span.' : (
                                    <div className={t.bars}>
                                        {history.map((h, i) => (
                                            <div key={i} className={t.evidenceRow}>
                                                <span className={t.alertWhen}>{clock(h.at)}</span>
                                                <span className={h.change === 'firing' ? t.hot : h.change === 'resolved' ? t.good : t.warm}>{h.change === 'event' ? 'new' : h.change}</span>
                                                <span className={t.alertTitle}>{h.title}</span>
                                                {h.silenced && <span className={t.alertMeta}>silenced, not emailed</span>}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* objectives (E9) */}
            {section('objectives', 'Are we keeping our promise?', 'Each objective over the last 30 days, whatever the range above.')}
            <div className={t.grid}>
                <div className={t.full}>
                    <OpsObjectives report={slo.report} error={slo.error} apps={appsForSlo} onSave={saveSlo} onRemove={removeSlo} />
                </div>
            </div>

            <div className={dim}>
            {/* servers (E2) */}
            {section('servers', 'Are the servers behaving well?', 'Every request, by route, counted in memory and written once a minute. Click or drag on a chart to narrow the page to that time; click an app to show only it.')}
            {failedNote('all')}
            <div className={t.kpis}>
                {kpis.map(k => (
                    <div key={k.label} className={t.kpi}>
                        <div className={t.kpiHead}><span className={t.kpiLabel}>{k.label}</span>{k.lvl !== 'na' && pill(k.lvl)}</div>
                        <div className={t.kpiValueRow}>
                            <span className={t.kpiValue}>{k.value}</span><span className={t.kpiUnit}>{k.unit}</span>
                            <span className={t.spacer} />
                            {k.chg && <span className={t.kpiChange} title={`against ${prevText}`}>{k.chg.text}</span>}
                        </div>
                        <div className={t.kpiNote}>{k.note}</div>
                        <OpsSpark values={k.spark} color={t.kpiSparkColor} className={t.kpiSpark} />
                    </div>
                ))}
            </div>
            <div className={t.grid}>
                <div className={t.wide}>
                    <div className={t.stack}>
                        {evidenceOn && <OpsEvidence slow={evidence.slow} errors={evidence.errors} windowText={windowText} />}
                        <OpsTimeChart title='Response time · ms' buckets={buckets} step={stepMs} series={latencySeries} scaleToggle
                            markers={markers} onMarker={narrowToStart} ghost={latencyGhost}
                            threshold={thresholds.p99Ms ? { value: thresholds.p99Ms, label: `p99 alert ${ms(thresholds.p99Ms)}` } : null}
                            hover={hover} onHover={setHover} onNarrow={narrow} tickFormat={(v) => num(v)}
                            tooltipFoot={(r) => `${num(r.requests)} requests · ${pct(r.error_rate * 100, 2)} errors`} />
                        <OpsTimeChart title={`Requests per ${perBucket}`} kind='bars' buckets={buckets} step={stepMs} series={requestSeries}
                            markers={markers} onMarker={narrowToStart} ghost={requestGhost}
                            hover={hover} onHover={setHover} onNarrow={narrow} tickFormat={short}
                            tooltipFoot={(r) => `${num(r.requests)} in all · ${pct(r.error_rate * 100, 2)} server errors`} />
                    </div>
                </div>
                <div className={t.narrow}>
                    <div className={t.cardPad}>
                        <span className={t.cardTitle}>Requests by app</span>
                        <p className={t.cardNote}>{'Click an app to show only it. "No app": hosted sites\' pages and files, and site-level loads.'}</p>
                        <div className={t.bars}>
                            {byApp.slice(0, 12).map(r => {
                                const share = (r.requests / appTop) * 100
                                const value = `${Math.round((r.requests / appTotal) * 100)}%`
                                if (!r.app) return bar({ key: '-', share, label: 'no app', muted: true, value })
                                return (
                                    <button key={r.app} type='button' aria-pressed={appFilter === r.app} onClick={() => toggleApp(r.app)}
                                        className={appFilter === r.app ? t.barButtonOn : appFilter === ALL_APPS ? t.barButton : t.barButtonDim}>
                                        <div className={t.barFill} style={{ width: `${Math.max(0, Math.min(100, share))}%` }} />
                                        <span className={t.barLabel}>{r.app}</span>
                                        <span className={t.barValue}>{value}</span>
                                    </button>
                                )
                            })}
                        </div>
                        {nothing(byApp)}
                    </div>
                </div>
                <div className={t.full}>
                    {failedNote('byApp')}
                    <OpsSiteHealth rows={data.byApp?.golden || []} prevRows={data.prevByApp?.golden || []} thresholds={thresholds}
                        appFilter={appFilter} allApps={ALL_APPS} onApp={toggleApp} prevText={prevText} />
                </div>
                <div className={t.full}>
                    {failedNote('releases')}
                    <OpsReleases rows={starts} onNarrow={narrow} />
                </div>
                <div className={t.full}>
                    <div className={t.card}>
                        <div className={t.cardHeader}>
                            <span className={t.cardTitle}>Processes</span>
                            <span className={t.cardNote}>Event-loop delay says Node is overloaded: above 100 ms every request waits.</span>
                        </div>
                        {notByApp('Process stats')}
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
                                                {appFilter === ALL_APPS && <td className={t.tdName}>{appCell(r.app)}</td>}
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
                                            <td className={t.tdName}>{appCell(r.app)}</td><td className={t.tdTag}>{r.op}</td>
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
                        {notByApp('Database queries')}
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
                                                                <p className={t.detailLabel}>Called from</p>
                                                                {callerRows === null ? <p className={t.detailLine}>loading…</p>
                                                                    : callerRows.error ? <p className={t.detailLine}>{callerRows.error}</p>
                                                                    : callerRows.length ? (
                                                                        <table className={t.table}>
                                                                            <thead><tr>
                                                                                <th className={t.th}>caller</th><th className={t.thRight}>calls</th><th className={t.thRight}>mean</th>
                                                                                <th className={t.thRight}>p95</th><th className={t.thRight}>slow</th><th className={t.thRight}>total time</th>
                                                                            </tr></thead>
                                                                            <tbody>
                                                                                {callerRows.map((c, i) => (
                                                                                    <tr key={i} className={t.tr}>
                                                                                        <td className={t.tdCode}>{c.caller || 'not recorded (before callers were kept)'}</td>
                                                                                        <td className={t.tdRight}>{short(c.calls)}</td><td className={t.tdRight}>{ms(c.mean_ms)}</td>
                                                                                        <td className={t.tdRight}>{ms(c.p95)}</td><td className={t.tdRight}>{num(c.slow)}</td>
                                                                                        <td className={t.tdRight}>{ms(c.total_ms)}</td>
                                                                                    </tr>
                                                                                ))}
                                                                            </tbody>
                                                                        </table>
                                                                    ) : <p className={t.detailLine}>No calls in this range.</p>}
                                                                <p className={t.detailLabel}>Slowest samples</p>
                                                                {slowRows === null ? <p className={t.detailLine}>loading…</p>
                                                                    : slowRows.error ? <p className={t.detailLine}>{slowRows.error}</p>
                                                                    : slowRows.length ? slowRows.map((s, i) => (
                                                                    <p key={i} className={t.detailLine}>{clock(s.ts)} · {ms(s.ms)} · {s.rows ?? '–'} rows · {s.caller || s.route || '–'} · {s.app || 'no app'} · {s.host} pid {s.pid}</p>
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
                                <div className={t.cardFoot}>Click a row for the code that runs it and its slowest samples. Literals are replaced by ?, so one row is one query shape.</div>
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
                                    <th className={t.th}>error</th><th className={t.th}>trend</th><th className={t.th}>where</th><th className={t.th}>app</th><th className={t.thRight}>count</th>
                                    <th className={t.th}>first seen</th><th className={t.th}>last seen</th><th className={t.th}>release</th>
                                </tr></thead>
                                <tbody>
                                    {errs.map(e => {
                                        const open = openError === e.fingerprint
                                        return (
                                            <React.Fragment key={`${e.app}|${e.fingerprint}`}>
                                                <tr className={open ? t.trOpen : t.trClick} onClick={() => setOpenError(open ? null : e.fingerprint)}>
                                                    <td className={t.tdCode}>
                                                        {e.type ? `${e.type}: ${e.message}` : `${e.fingerprint} (no sample kept)`}
                                                        {e.seen_before === false && <span className={t.newBadge} title='Not counted before this window'><Pill activeStyle='status_warn' text='new' /></span>}
                                                    </td>
                                                    <td className={t.td} title={e.trend ? `per ${e.trend.step_ms >= 3600000 ? 'hour' : 'minute'}` : undefined}>
                                                        <OpsSpark kind='bars' values={e.trend?.counts || []} color={t.errorTrendColor} className={t.errorTrend} />
                                                    </td>
                                                    <td className={t.tdTag}>{e.source} · {e.kind}</td>
                                                    <td className={t.tdName}>{appCell(e.app)}</td>
                                                    <td className={t.tdRight}>{num(e.count)}</td>
                                                    <td className={t.tdMuted}>{clock(e.first_seen)}</td>
                                                    <td className={t.tdMuted}>{when(e.last_seen)}</td>
                                                    <td className={t.tdTag}>{(e.releases || []).length > 1 ? `${e.releases.length} releases` : (e.releases || [])[0] || '–'}</td>
                                                </tr>
                                                {open && (
                                                    <tr><td colSpan={8} className={t.tdDetail}>
                                                        {errorSamples === null ? <p className={t.detailLine}>loading…</p>
                                                            : errorSamples.error ? <p className={t.detailLine}>{errorSamples.error}</p>
                                                                : errorSamples.map((s, i) => (
                                                                    <div key={i}>
                                                                        <pre className={t.pre}>{s.stack || `${s.type}: ${s.message}`}</pre>
                                                                        <p className={t.detailLine}>{clock(s.ts)} · {s.route || '–'} · {s.app || 'no app'} · {s.source === 'client' ? (s.browser || 'browser') : (s.user_id ? `user ${s.user_id}` : 'no user')} · {s.release || '–'} · {s.source === 'client' ? `received by ${s.host}` : `${s.host} pid ${s.pid}`}</p>
                                                                        {(s.client_ip || s.user_agent || s.referer) && (
                                                                            <p className={t.detailLine}>Sent by {s.client_ip || 'an unknown address'} · {s.user_agent || 'no user agent'}{s.referer ? ` · from ${s.referer}` : ''}</p>
                                                                        )}
                                                                        {s.request && <pre className={t.pre}>{s.request}</pre>}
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

            {/* background jobs (E9) */}
            {section('jobs', 'Are the background jobs running?', 'The DAMA task queue and schedules of every DAMA database this server knows: loads, publishes, scheduled updates. Read live, not recorded.')}
            {notByApp('Background jobs')}
            <div className={t.grid}>
                <div className={t.full}><OpsJobs report={data.jobs} error={errors.jobs} /></div>
            </div>

            {/* sign-in security (E9) */}
            {section('security', 'Is anyone trying to get in?', 'Failed sign-ins from the auth database: every site together, since a failure happens before the site is known.')}
            {notByApp('Sign-in failures')}
            <OpsSecurity report={data.security} error={errors.security} hover={hover} onHover={setHover} onNarrow={narrow}
                threshold={thresholds.failedLogins} refusedTotal={all ? all.refused : null} loadAttempts={loadAttempts} />

            {/* page speed (E9) */}
            {section('speed', 'How fast do pages feel?', 'Measured in visitors\' browsers, once per page load: what they waited for, not only what the server took.')}
            <div className={t.grid}>
                <div className={t.full}><OpsVitals report={data.vitals} error={errors.vitals} onApp={toggleApp} showApp={appFilter === ALL_APPS} /></div>
            </div>

            {/* capacity (E9) */}
            {section('capacity', 'Will we run out of room?', 'Database sizes and this machine\'s disk, whatever the range above.')}
            <div className={t.grid}>
                <div className={t.full}><OpsCapacity report={capacity.report} error={capacity.error} onRefresh={loadCapacity} /></div>
            </div>

            {/* people, one app at a time (E5) */}
            <div id='users' className={t.sectionHead}>
                <div className={t.cardHeader}>
                    <div>
                        <h2 className={t.sectionTitle}>What are people doing? · {peopleApp}</h2>
                        <p className={t.sectionNote}>
                            One app at a time: these numbers never follow a person across apps. Named by the permission each action needed.
                            {appFilter === ALL_APPS ? ' This site\'s app while every app is shown; pick an app at the top for another.' : ''}
                        </p>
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
                        <span className={t.cardTitle}>What they did, {windowText}</span>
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
