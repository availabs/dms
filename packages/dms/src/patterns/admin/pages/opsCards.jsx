import React from 'react'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { opsPageTheme } from './ops.theme'
import { OpsTimeChart, OpsSpark } from './opsTimeChart'
import { fillBuckets, change } from './opsChart'
import { num, short, ms, pct, when, clock, hhmm, dur, bytes, level, PILL } from './opsFormat'

// The Ops page's E9 cards (src/dms/planning/tasks/current/observability-e9-ops-dashboard-round-2.md): each reads what
// ops.jsx loaded for the page's one filter and renders it; the writes (objectives) go back through ops.jsx.

const HOUR = 60 * 60 * 1000

function Change({ now, before, worseUp = true }) {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...opsPageTheme, ...getComponentTheme(themeFromContext, 'admin.opsPage') }
    const c = change(now, before)
    if (!c) return null
    const cls = c.dir === 0 ? t.kpiChange : (c.dir > 0) === worseUp ? t.up : t.down
    return <span className={cls}>{c.text}</span>
}

// ── 2. every site at once, worst first ──────────────────────────────────────────────────────────────
export function OpsSiteHealth({ rows = [], prevRows = [], thresholds = {}, appFilter, allApps, onApp, prevText }) {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...opsPageTheme, ...getComponentTheme(themeFromContext, 'admin.opsPage') }
    const { Pill } = UI
    const prev = new Map(prevRows.map(r => [r.app || '', r]))
    const errLimit = thresholds.errorRate || 0.05, p99Limit = thresholds.p99Ms || 5000
    // how bad: the error rate and p95 against their alert limits; at least 20 requests to count, so one failed
    // request on a quiet site doesn't top the list
    const score = (r) => (r.requests < 20 ? -1 : (r.error_rate / errLimit) + ((r.p95 || 0) / p99Limit))
    const list = rows.slice().sort((a, b) => score(b) - score(a) || b.requests - a.requests)
    const lvl = (r) => {
        const e = level(r.error_rate, errLimit), p = level(r.p95, p99Limit)
        return r.requests < 20 ? 'na' : [e, p].includes('bad') ? 'bad' : [e, p].includes('warn') ? 'warn' : 'good'
    }
    return (
        <div className={t.card}>
            <div className={t.cardHeader}>
                <span className={t.cardTitle}>Every site, worst first</span>
                <span className={t.cardNote}>{`Server errors and p95 against their alert limits; changes against ${prevText}. Click a site to show only it.`}</span>
            </div>
            <div className={t.tableScroll}>
                <table className={t.table}>
                    <thead><tr>
                        <th className={t.th}>site</th><th className={t.th}></th><th className={t.thRight}>requests / min</th><th className={t.thRight}>change</th>
                        <th className={t.thRight}>server errors</th><th className={t.thRight}>change</th><th className={t.thRight}>p95</th><th className={t.thRight}>change</th>
                        <th className={t.thRight}>refused (401/403)</th>
                    </tr></thead>
                    <tbody>
                        {list.map(r => {
                            const p = prev.get(r.app || '') || {}
                            const l = lvl(r)
                            return (
                                <tr key={r.app || '-'} className={appFilter === r.app ? t.trOpen : t.tr}>
                                    <td className={t.tdName}>{r.app
                                        ? <button type='button' className={t.appLink} onClick={() => onApp(r.app)} title={appFilter === r.app ? 'Show every app' : `Show only ${r.app}`}>{r.app}</button>
                                        : 'no app'}</td>
                                    <td className={t.td}>{l !== 'na' && <Pill activeStyle={PILL[l][0]} text={PILL[l][1]} />}</td>
                                    <td className={t.tdRight}>{short(r.rate_per_min)}</td>
                                    <td className={t.tdRight}><Change now={r.rate_per_min} before={p.rate_per_min} worseUp={false} /></td>
                                    <td className={t.tdRight}><span className={l === 'bad' && r.error_rate > errLimit ? t.hot : ''}>{pct(r.error_rate * 100, 2)}</span></td>
                                    <td className={t.tdRight}><Change now={r.error_rate} before={p.error_rate} /></td>
                                    <td className={t.tdRight}>{ms(r.p95)}</td>
                                    <td className={t.tdRight}><Change now={r.p95} before={p.p95} /></td>
                                    <td className={t.tdRight}>{num(r.refused)}</td>
                                </tr>
                            )
                        })}
                    </tbody>
                </table>
                {!list.length && <div className={t.empty}>Nothing in this range.</div>}
            </div>
            {appFilter !== allApps && <div className={t.cardFoot}>Every site is listed whatever the app filter: this table is the comparison.</div>}
        </div>
    )
}

// ── 1. server starts: deploys and restarts, and what each did ───────────────────────────────────────
export function OpsReleases({ rows = [], onNarrow }) {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...opsPageTheme, ...getComponentTheme(themeFromContext, 'admin.opsPage') }
    const { Button } = UI
    const list = rows.slice().reverse()
    const line = (label, f, b, a, worseUp = true) => (
        <React.Fragment key={label}>
            <span>{label}</span><span>{b ? f(b) : '–'}</span><span>{a ? f(a) : '–'}</span>
            <span>{b && a ? <Change now={label === 'server errors' ? a.error_rate : label === 'p95' ? a.p95 : a.rate_per_min}
                before={label === 'server errors' ? b.error_rate : label === 'p95' ? b.p95 : b.rate_per_min} worseUp={worseUp} /> : ''}</span>
        </React.Fragment>
    )
    return (
        <div className={t.card}>
            <div className={t.cardHeader}>
                <span className={t.cardTitle}>Releases and restarts</span>
                <span className={t.cardNote}>Each server start in this range: a new release (▲ on the charts) or a restart of the same one. The hour before against the hour after.</span>
            </div>
            {list.map(s => (
                <div key={`${s.host}${s.at}`} className={t.releaseRow}>
                    <span className={t.alertWhen}>{clock(s.at)}</span>
                    <span className={t.releaseName}>{s.release || 'no release name'}</span>
                    <span className={t.cardNote}>{s.changed ? `new release${s.previous_release ? `, was ${s.previous_release}` : ''}` : s.changed === false ? 'restart, same release' : 'first start noted'} · {s.server && s.server !== s.host ? `${s.server} (${s.host})` : s.host} pid {s.pid}</span>
                    <span className={t.spacer} />
                    {onNarrow && <Button activeStyle='small' onClick={() => onNarrow(Date.parse(s.at) - HOUR, Math.min(Date.now(), Date.parse(s.at) + HOUR))}>show the hour either side</Button>}
                    {(s.before || s.after) && (
                        <div className={t.compareGrid}>
                            <span className={t.compareHead}></span><span className={t.compareHead}>hour before</span><span className={t.compareHead}>hour after</span><span className={t.compareHead}></span>
                            {line('requests / min', r => short(r.rate_per_min), s.before, s.after, false)}
                            {line('server errors', r => pct(r.error_rate * 100, 2), s.before, s.after)}
                            {line('p95', r => ms(r.p95), s.before, s.after)}
                        </div>
                    )}
                </div>
            ))}
            {!list.length && <div className={t.empty}>No server started in this range.</div>}
        </div>
    )
}

// ── 3. objectives and their error budgets ───────────────────────────────────────────────────────────
export function OpsObjectives({ report, error, apps = [], onSave, onRemove }) {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...opsPageTheme, ...getComponentTheme(themeFromContext, 'admin.opsPage') }
    const { Pill, Button, Select, Input } = UI
    const choices = report?.latency_choices || [250, 500, 750, 1000, 2500, 5000, 7500, 10000]
    const [form, setForm] = React.useState({ app: '*', target: '99.5', latency_ms: 1000 })
    const [busy, setBusy] = React.useState('')
    const save = async () => {
        setBusy('saving…')
        try { await onSave({ app: form.app, target: (+form.target) / 100, latency_ms: +form.latency_ms }); setBusy('') } catch (e) { setBusy(e.message) }
    }
    const objectives = report?.objectives || []
    const state = (o) => (o.fast ? ['bad', 'burning fast'] : o.slow ? ['warn', 'burning'] : o.budget_used_pct >= 100 ? ['bad', 'spent'] : o.budget_used_pct >= 75 ? ['warn', 'low'] : ['good', 'on track'])
    return (
        <div className={t.card}>
            <div className={t.cardHeader}>
                <span className={t.cardTitle}>Objectives</span>
                <span className={t.cardNote}>
                    A promise per site: a share of requests that succeed within a time, over 30 days. A request counts against it when it fails (5xx) or is slower than the limit; pages, the API and sync count, files don&apos;t.
                    The budget is the failures the promise allows. An email goes out when it burns fast: 14× the allowed pace over the last hour, or 6× over six hours.
                </span>
            </div>
            {error && <div className={t.error}>{`Couldn't load this: ${error}`}</div>}
            {objectives.length > 0 && (
                <div className={t.tableScroll}>
                    <table className={t.table}>
                        <thead><tr>
                            <th className={t.th}>site</th><th className={t.th}>promise</th><th className={t.thRight}>30 days</th><th className={t.th}>budget used</th>
                            <th className={t.thRight}>burn, 1 h</th><th className={t.thRight}>burn, 6 h</th><th className={t.th}></th><th className={t.th}></th>
                        </tr></thead>
                        <tbody>
                            {objectives.map(o => {
                                const [lvl, label] = state(o)
                                const used = Math.min(100, o.budget_used_pct || 0)
                                return (
                                    <tr key={o.app} className={t.tr}>
                                        <td className={t.tdName}>{o.app === '*' ? 'every site' : o.app}</td>
                                        <td className={t.td}>{`${+(o.target * 100).toFixed(3)}% within ${ms(o.latency_ms)}`}</td>
                                        <td className={t.tdRight} title={`${num(o.bad)} of ${num(o.requests)} requests failed or were slow`}>{o.availability === null ? '–' : pct(o.availability * 100, 2)}</td>
                                        <td className={t.td}>
                                            <span className={t.kpiNote}>{pct(o.budget_used_pct, 0)} of {num(Math.round((1 - o.target) * o.requests))} allowed</span>
                                            <div className={t.meter}><div className={t.meterFill} style={{ width: `${used}%`, background: t.meterColors[used >= 100 ? 'bad' : used >= 75 ? 'warn' : 'good'] }} /></div>
                                        </td>
                                        <td className={t.tdRight}><span className={o.burn_1h > 14.4 ? t.hot : ''}>{o.burn_1h === null ? '–' : `${o.burn_1h}×`}</span></td>
                                        <td className={t.tdRight}><span className={o.burn_6h > 6 ? t.hot : ''}>{o.burn_6h === null ? '–' : `${o.burn_6h}×`}</span></td>
                                        <td className={t.td}><Pill activeStyle={PILL[lvl][0]} text={label} /></td>
                                        <td className={t.td}><button type='button' className={t.linkButton} onClick={() => onRemove(o.app)}>remove</button></td>
                                    </tr>
                                )
                            })}
                        </tbody>
                    </table>
                </div>
            )}
            {report && !objectives.length && <div className={t.empty}>No objectives yet. Set one below: 99.5% within 1 s is a common start.</div>}
            <div className={t.form}>
                <label className={t.formField}><span className={t.formLabel}>site</span>
                    <Select value={form.app} onChange={v => setForm(f => ({ ...f, app: v || '*' }))}
                        options={[{ label: 'every site together', value: '*' }, ...apps.map(a => ({ label: a, value: a }))]} />
                </label>
                <label className={t.formField}><span className={t.formLabel}>succeed, %</span>
                    <Input type='number' min='50' max='99.999' step='0.1' value={form.target} onChange={e => setForm(f => ({ ...f, target: e.target.value }))} />
                </label>
                <label className={t.formField}><span className={t.formLabel}>within</span>
                    <Select value={String(form.latency_ms)} onChange={v => setForm(f => ({ ...f, latency_ms: +v }))}
                        options={choices.map(c => ({ label: ms(c), value: String(c) }))} />
                </label>
                <Button activeStyle='small' onClick={save}>Save objective</Button>
                {busy && <span className={t.cardNote}>{busy}</span>}
                <span className={t.formNote}>Saving one for a site that has one replaces it.</span>
            </div>
        </div>
    )
}

// ── 4. background jobs: the DAMA task queues and schedules ─────────────────────────────────────────
export function OpsJobs({ report, error }) {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...opsPageTheme, ...getComponentTheme(themeFromContext, 'admin.opsPage') }
    const { Pill } = UI
    const dbs = report?.databases || []
    const lim = report?.limits || {}
    return (
        <div className={t.stack}>
            {error && <div className={t.error}>{`Couldn't load this: ${error}`}</div>}
            {report && !dbs.length && <div className={t.card}><div className={t.empty}>This server has no DAMA database, so no background jobs.</div></div>}
            {dbs.map(d => {
                if (d.error) return <div key={d.env} className={t.card}><div className={t.cardHeader}><span className={t.cardTitle}>{d.env}</span></div><div className={t.error}>{`Couldn't read it: ${d.error}`}</div></div>
                const waitBad = d.oldest_queued_s !== null && d.oldest_queued_s * 1000 > lim.queued_ms
                const problems = d.stuck.length + d.missed.length + (waitBad ? 1 : 0)
                return (
                    <div key={d.env} className={t.card}>
                        <div className={t.cardHeader}>
                            <span className={t.cardTitle}>{d.env}</span>
                            <Pill activeStyle={problems ? 'status_bad' : d.failed ? 'status_warn' : 'status_good'} text={problems ? `${problems} to look at` : d.failed ? `${d.failed} failed` : 'fine'} />
                        </div>
                        <div className={t.statGrid}>
                            <div className={t.stat}><div className={t.kpiLabel}>queued now</div><div className={t.statValue}>{num(d.queued)}</div>
                                <div className={waitBad ? t.alertMeta : t.statNote}>{d.oldest_queued_s === null ? 'none waiting' : `oldest waiting ${dur(d.oldest_queued_s)}`}</div></div>
                            <div className={t.stat}><div className={t.kpiLabel}>running now</div><div className={t.statValue}>{num(d.running)}</div>
                                <div className={d.stuck.length ? t.alertMeta : t.statNote}>{d.stuck.length ? `${d.stuck.length} over ${dur(lim.stuck_ms / 1000)}` : `none over ${dur(lim.stuck_ms / 1000)}`}</div></div>
                            <div className={t.stat}><div className={t.kpiLabel}>finished in range</div><div className={t.statValue}>{num(d.done + d.failed)}</div>
                                <div className={d.failed ? t.alertMeta : t.statNote}>{d.failed ? `${num(d.failed)} failed` : 'none failed'}</div></div>
                            <div className={t.stat}><div className={t.kpiLabel}>schedules late</div><div className={t.statValue}>{num(d.missed.length)}</div>
                                <div className={t.statNote}>{`more than ${dur(lim.late_ms / 1000)} past due`}</div></div>
                        </div>
                        {d.old && d.old.queued + d.old.running > 0 && (
                            <div className={t.cardNote}>{`Not counted: ${num(d.old.queued)} queued and ${num(d.old.running)} running, from more than ${dur(lim.max_age_ms / 1000)} ago`}</div>
                        )}
                        {d.stuck.length > 0 && <>
                            <div className={t.subHead}>running too long</div>
                            {d.stuck.map(s => <div key={s.task_id} className={t.evidenceRow}><span className={t.releaseName}>task {s.task_id}</span><span className={t.evidenceText}>{s.worker_path}</span><span className={t.hot}>{dur(s.running_s)}</span><span className={t.cardNote}>{s.host}{s.source_id === null ? '' : ` · source ${s.source_id}`}</span></div>)}
                        </>}
                        {d.missed.length > 0 && <>
                            <div className={t.subHead}>schedules that didn&apos;t fire</div>
                            {d.missed.map(m => <div key={m.schedule_id} className={t.evidenceRow}><span className={t.releaseName}>schedule {m.schedule_id}</span><span className={t.evidenceText}>{m.worker_path}</span><span className={t.tdTag}>{m.cron}</span><span className={t.hot}>{`due ${dur(m.late_s)} ago`}</span></div>)}
                        </>}
                        {d.workers.length > 0 && (
                            <div className={t.tableScroll}>
                                <table className={t.table}>
                                    <thead><tr><th className={t.th}>worker</th><th className={t.thRight}>done</th><th className={t.thRight}>failed</th><th className={t.thRight}>median run</th><th className={t.thRight}>longest</th></tr></thead>
                                    <tbody>
                                        {d.workers.map(w => (
                                            <tr key={w.worker_path} className={t.tr}>
                                                <td className={t.tdCode}>{w.worker_path}</td><td className={t.tdRight}>{num(w.done)}</td>
                                                <td className={t.tdRight}><span className={w.failed ? t.hot : ''}>{num(w.failed)}</span></td>
                                                <td className={t.tdRight}>{dur(w.p50_s)}</td><td className={t.tdRight}>{dur(w.max_s)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                        {d.failures.length > 0 && <>
                            <div className={t.subHead}>latest failures</div>
                            {d.failures.map(f => (
                                <div key={f.task_id} className={t.evidenceRow}>
                                    <span className={t.evidenceTime}>{clock(f.at)}</span><span className={t.releaseName}>task {f.task_id}</span><span className={t.evidenceText}>{f.worker_path}{f.scheduled ? ' · scheduled' : ''}</span>
                                    <span className={t.evidenceDetail}>{f.error || '(no message)'}</span>
                                </div>
                            ))}
                        </>}
                        {!d.workers.length && !d.stuck.length && !d.missed.length && <div className={t.empty}>No task finished in this range.</div>}
                    </div>
                )
            })}
        </div>
    )
}

// ── 5. sign-in security ─────────────────────────────────────────────────────────────────────────────
const REASONS = [['bad_password', 'wrong password'], ['unknown_user', 'unknown account'], ['locked_ip', 'refused: address locked'], ['locked_account', 'refused: account locked']]
const REASON_SHORT = { bad_password: 'wrong password', unknown_user: 'unknown account', locked_ip: 'address locked', locked_account: 'account locked', other: 'other' }
const reasonsText = (r) => Object.entries(r || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${num(v)} ${REASON_SHORT[k] || k}`).join(' · ')

/** One address's or one account's failed sign-ins, read when its row is opened. */
function SecurityAttempts({ query, loadAttempts, t, cols }) {
    const [state, setState] = React.useState({ loading: true })
    React.useEffect(() => {
        let live = true
        setState({ loading: true })
        loadAttempts(query).then(r => live && setState(r && r.error ? { error: r.error } : { rows: r.rows || [], more: !!r.more }), e => live && setState({ error: e.message || String(e) }))
        return () => { live = false }
    }, [query, loadAttempts])
    return (
        <tr><td colSpan={cols} className={t.tdDetail}>
            {state.loading && <p className={t.detailLine}>loading…</p>}
            {state.error && <p className={t.detailLine}><span className={t.hot}>{`Couldn't load these: ${state.error}`}</span></p>}
            {state.rows && state.rows.map((a, i) => (
                <p key={i} className={t.detailLine}><span className={t.detailHead}>{hhmm(a.at)}</span>{` · ${clock(a.at).split(',')[0]} · `}
                    {query.ip ? (a.account || (a.typed ? 'not an account' : 'no account given')) : a.ip}{` · ${REASON_SHORT[a.reason] || a.reason}`}</p>
            ))}
            {state.rows && state.more && <p className={t.detailLine}>{`The latest ${state.rows.length} shown; narrow the window for older ones.`}</p>}
        </td></tr>
    )
}

export function OpsSecurity({ report, error, hover, onHover, onNarrow, threshold, refusedTotal, loadAttempts }) {
    const { theme: themeFromContext = {}, UI = {} } = React.useContext(ThemeContext) || {}
    const t = { ...opsPageTheme, ...getComponentTheme(themeFromContext, 'admin.opsPage') }
    const { Pill } = UI
    const [open, setOpen] = React.useState(null)   // { ip } | { account }
    const isOpen = (q) => open && (q.ip ? open.ip === q.ip : open.account === q.account)
    const toggle = (q) => setOpen(isOpen(q) ? null : q)
    if (error) return <div className={t.card}><div className={t.error}>{`Couldn't load this: ${error}`}</div></div>
    if (!report) return <div className={t.card}><div className={t.empty}>loading…</div></div>
    const from = Date.parse(report.from), to = Date.parse(report.to)
    const buckets = fillBuckets(report.series || [], { from, to, step: report.step_ms })
    const series = REASONS.map(([k, label], i) => ({ key: k, label, color: t.securityColors[i], value: (r) => +r[k] || 0, format: num }))
    const unit = report.step_ms >= HOUR ? 'hour' : 'minute'
    return (
        <div className={t.grid}>
            <div className={t.full}>
                <div className={t.card}>
                    <div className={t.statGrid}>
                        <div className={t.stat}><div className={t.kpiLabel}>failed sign-ins</div><div className={t.statValue}>{num(report.failed)}</div>
                            <div className={t.statNote}>{report.signed_in === null ? '' : `${num(report.signed_in)} succeeded`}</div></div>
                        <div className={t.stat}><div className={t.kpiLabel}>accounts tried</div><div className={t.statValue}>{num(report.accounts)}</div>
                            <div className={t.statNote}>{`${num(report.by_reason.unknown_user)} tries at accounts that don't exist`}</div></div>
                        <div className={t.stat}><div className={t.kpiLabel}>addresses</div><div className={t.statValue}>{num(report.addresses)}</div>
                            <div className={t.statNote}>{`${num(report.locked.addresses)} locked out`}</div></div>
                        <div className={t.stat}><div className={t.kpiLabel}>accounts locked</div><div className={t.statValue}>{num(report.locked.accounts)}</div>
                            <div className={t.statNote}>{refusedTotal === null || refusedTotal === undefined ? '' : `${num(refusedTotal)} requests refused (401/403)`}</div></div>
                    </div>
                </div>
            </div>
            <div className={t.wide}>
                <OpsTimeChart title={`Failed sign-ins per ${unit}`} kind='bars' buckets={buckets} step={report.step_ms} series={series}
                    hover={hover} onHover={onHover} onNarrow={onNarrow} tickFormat={short}
                    threshold={threshold ? { value: threshold * (report.step_ms / (5 * 60 * 1000)), label: `alert pace ${threshold} / 5 min` } : null}
                    tooltipFoot={(r) => `${num(r.failed)} in all`} />
            </div>
            <div className={t.narrow}>
                <div className={t.card}>
                    <div className={t.cardHeader}><span className={t.cardTitle}>How the lockout works</span></div>
                    <div className={t.cardFoot}>An address is stopped after 5 failed sign-ins in 30 minutes, an account after 5 from any address. Both lift 30 minutes after the last real failure.</div>
                    <div className={t.cardFoot}>Accounts are listed only when they exist. Anything else typed in the email box is only counted: people type a password there by mistake.</div>
                </div>
            </div>
            <div className={t.half}>
                <div className={t.card}>
                    <div className={t.cardHeader}><span className={t.cardTitle}>Busiest addresses</span><span className={t.cardNote}>Click one for its attempts.</span></div>
                    <div className={t.tableScroll}>
                        <table className={t.table}>
                            <thead><tr><th className={t.th}>address</th><th className={t.thRight}>failed</th><th className={t.thRight}>accounts</th><th className={t.th}>why</th><th className={t.th}>last</th></tr></thead>
                            <tbody>
                                {report.top_addresses.map(a => (
                                    <React.Fragment key={a.ip}>
                                        <tr className={isOpen({ ip: a.ip }) ? t.trOpen : t.trClick} onClick={() => toggle({ ip: a.ip })}>
                                            <td className={t.tdCode}>{a.ip}{a.locked_now && <> <Pill activeStyle='status_bad' text='locked now' /></>}</td>
                                            <td className={t.tdRight}>{num(a.failed)}</td><td className={t.tdRight}>{num(a.accounts)}</td>
                                            <td className={t.tdMuted}>{reasonsText(a.reasons)}</td><td className={t.tdMuted}>{when(a.last)}</td>
                                        </tr>
                                        {isOpen({ ip: a.ip }) && loadAttempts && <SecurityAttempts query={open} loadAttempts={loadAttempts} t={t} cols={5} />}
                                    </React.Fragment>
                                ))}
                            </tbody>
                        </table>
                        {!report.top_addresses.length && <div className={t.empty}>No failed sign-ins in this range.</div>}
                    </div>
                </div>
            </div>
            <div className={t.half}>
                <div className={t.card}>
                    <div className={t.cardHeader}><span className={t.cardTitle}>Accounts under attack</span><span className={t.cardNote}>Real accounts tried most. Click one for its attempts.</span></div>
                    <div className={t.tableScroll}>
                        <table className={t.table}>
                            <thead><tr><th className={t.th}>account</th><th className={t.thRight}>failed</th><th className={t.thRight}>addresses</th><th className={t.th}>why</th><th className={t.th}>last</th></tr></thead>
                            <tbody>
                                {(report.top_accounts || []).map(a => (
                                    <React.Fragment key={a.account}>
                                        <tr className={isOpen({ account: a.account }) ? t.trOpen : t.trClick} onClick={() => toggle({ account: a.account })}>
                                            <td className={t.tdName}>{a.account}{a.locked_now && <> <Pill activeStyle='status_bad' text='locked now' /></>}</td>
                                            <td className={t.tdRight}>{num(a.failed)}</td><td className={t.tdRight}>{num(a.addresses)}</td>
                                            <td className={t.tdMuted}>{reasonsText(a.reasons)}</td><td className={t.tdMuted}>{when(a.last)}</td>
                                        </tr>
                                        {isOpen({ account: a.account }) && loadAttempts && <SecurityAttempts query={open} loadAttempts={loadAttempts} t={t} cols={5} />}
                                    </React.Fragment>
                                ))}
                            </tbody>
                        </table>
                        {!(report.top_accounts || []).length && <div className={t.empty}>No real account had a failed sign-in in this range.</div>}
                    </div>
                    {report.by_reason.unknown_user > 0 && <div className={t.cardFoot}>{`${num(report.by_reason.unknown_user)} tries at accounts that don't exist, not listed.`}</div>}
                </div>
            </div>
        </div>
    )
}

// ── 8. page speed from visitors' browsers ───────────────────────────────────────────────────────────
const VITALS = [['lcp', 'Largest paint', 'LCP: when the main content shows', ms], ['inp', 'Slowest interaction', 'INP: a click or key to the next paint', ms],
    ['cls', 'Layout shift', 'CLS: how much the page jumps', (v) => (v === null ? '–' : (+v).toFixed(2))], ['ttfb', 'First byte', 'TTFB: the server and network', ms]]
const VERDICT = { good: ['status_good', 'good'], needs_work: ['status_warn', 'needs work'], poor: ['status_bad', 'poor'] }
export function OpsVitals({ report, error, onApp, showApp }) {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...opsPageTheme, ...getComponentTheme(themeFromContext, 'admin.opsPage') }
    const { Pill } = UI
    if (error) return <div className={t.card}><div className={t.error}>{`Couldn't load this: ${error}`}</div></div>
    if (!report) return <div className={t.card}><div className={t.empty}>loading…</div></div>
    const all = report.all
    const cell = (p, k, f) => (p[k] === null ? <span className={t.tdMuted}>–</span>
        : <span className={p[`${k}_verdict`] === 'poor' ? t.hot : p[`${k}_verdict`] === 'needs_work' ? t.warm : ''}>{f(p[k])}</span>)
    return (
        <div className={t.card}>
            {!all ? <div className={t.empty}>No page loads measured in this range. Browsers send these once a page is closed or hidden, from sites with analytics on.</div> : (
                <>
                    <div className={t.statGrid}>
                        {VITALS.map(([k, label, note, f]) => (
                            <div key={k} className={t.stat}>
                                <div className={t.kpiHead}><span className={t.kpiLabel}>{label}</span>{all[`${k}_verdict`] && <Pill activeStyle={VERDICT[all[`${k}_verdict`]][0]} text={VERDICT[all[`${k}_verdict`]][1]} />}</div>
                                <div className={t.statValue}>{f(all[k])}</div>
                                <div className={t.statNote}>{`${note}; 75% of ${num(all[`${k}_n`])} loads`}</div>
                            </div>
                        ))}
                    </div>
                    <div className={t.tableScroll}>
                        <table className={t.table}>
                            <thead><tr>
                                <th className={t.th}>page</th>{showApp && <th className={t.th}>app</th>}<th className={t.thRight}>loads</th>
                                {VITALS.map(([k, label]) => <th key={k} className={t.thRight}>{label}</th>)}
                            </tr></thead>
                            <tbody>
                                {report.pages.map(p => (
                                    <tr key={`${p.app}|${p.page}`} className={t.tr}>
                                        <td className={t.tdCode}>{p.page}</td>
                                        {showApp && <td className={t.tdName}><button type='button' className={t.appLink} onClick={() => onApp(p.app)}>{p.app}</button></td>}
                                        <td className={t.tdRight}>{num(p.loads)}</td>
                                        {VITALS.map(([k, , , f]) => <td key={k} className={t.tdRight}>{cell(p, k, f)}</td>)}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <div className={t.cardFoot}>
                        <span>The 75th percentile, Google&apos;s rule: good under 2.5 s, 200 ms, 0.1 and 800 ms.</span>
                        {report.devices.map(d => <span key={d.device}>{d.device}: <span className={t.footerValue}>{num(d.loads)}</span> loads, LCP {ms(d.lcp)}</span>)}
                    </div>
                </>
            )}
        </div>
    )
}

// ── 10. capacity ────────────────────────────────────────────────────────────────────────────────────
export function OpsCapacity({ report, error, onRefresh }) {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...opsPageTheme, ...getComponentTheme(themeFromContext, 'admin.opsPage') }
    const { Button } = UI
    const [open, setOpen] = React.useState(null)
    const d = report?.disk
    const growth = (g) => (g === null || g === undefined ? 'needs two days of snapshots' : `${g >= 0 ? '+' : '−'}${bytes(Math.abs(g))} a day`)
    return (
        <div className={t.card}>
            <div className={t.cardBar}>
                <span className={t.cardTitle}>Databases and disk</span>
                <span className={t.cardNote}>Sizes now; growth from a snapshot taken once a day.</span>
                <span className={t.spacer} />
                {onRefresh && <Button activeStyle='small' onClick={onRefresh}>Measure again</Button>}
            </div>
            {error && <div className={t.error}>{`Couldn't load this: ${error}`}</div>}
            {!report && !error && <div className={t.empty}>loading…</div>}
            {d && (
                <div className={t.statGrid}>
                    <div className={t.stat}><div className={t.kpiLabel}>disk used</div><div className={t.statValue}>{pct((d.bytes / d.total) * 100, 0)}</div>
                        <div className={t.statNote}>{`${bytes(d.bytes)} of ${bytes(d.total)}`}</div>
                        <div className={t.meter}><div className={t.meterFill} style={{ width: `${(d.bytes / d.total) * 100}%`, background: t.meterColors[d.bytes / d.total > 0.9 ? 'bad' : d.bytes / d.total > 0.75 ? 'warn' : 'good'] }} /></div></div>
                    <div className={t.stat}><div className={t.kpiLabel}>free</div><div className={t.statValue}>{bytes(d.free)}</div><div className={t.statPath} title={d.path}>{d.path}</div></div>
                    <div className={t.stat}><div className={t.kpiLabel}>growth</div><div className={t.statValue}>{d.growth_per_day === null ? '–' : bytes(d.growth_per_day)}</div><div className={t.statNote}>a day, last 30 days</div></div>
                    <div className={t.stat}><div className={t.kpiLabel}>full in</div><div className={t.statValue}><span className={d.days_left !== null && d.days_left < 30 ? t.hot : ''}>{d.days_left === null ? '–' : `${num(d.days_left)} d`}</span></div>
                        <div className={t.statNote}>at that growth; this machine&apos;s disk only</div></div>
                </div>
            )}
            {report && (
                <div className={t.tableScroll}>
                    <table className={t.table}>
                        <thead><tr>
                            <th className={t.th}>database</th><th className={t.th}>configs</th><th className={t.thRight}>size</th><th className={t.thRight}>telemetry</th>
                            <th className={t.th}>growth</th><th className={t.th}>90 days</th>
                        </tr></thead>
                        <tbody>
                            {report.databases.map(x => (
                                <React.Fragment key={x.env}>
                                    <tr className={x.tables?.length ? (open === x.env ? t.trOpen : t.trClick) : t.tr} onClick={() => x.tables?.length && setOpen(open === x.env ? null : x.env)}>
                                        <td className={t.tdName}>{x.error ? x.env : `${x.label} · ${x.engine}`}</td>
                                        <td className={t.tdTag}>{(x.envs || [x.env]).join(', ')}</td>
                                        <td className={t.tdRight}>{x.error ? <span className={t.hot}>{x.error}</span> : bytes(x.bytes)}</td>
                                        <td className={t.tdRight}>{x.telemetry_bytes ? bytes(x.telemetry_bytes) : '–'}</td>
                                        <td className={t.tdMuted}>{x.error ? '' : growth(x.growth_per_day)}</td>
                                        <td className={t.td}><OpsSpark values={(x.history || []).map(h => h.bytes).concat(x.error ? [] : [x.bytes])} color={t.sparkColor} className={t.spark} /></td>
                                    </tr>
                                    {open === x.env && (
                                        <tr><td colSpan={6} className={t.tdDetail}>
                                            {x.tables.map(tb => <p key={tb.name} className={t.detailLine}><span className={t.detailHead}>{tb.name}</span> · {bytes(tb.bytes)}</p>)}
                                        </td></tr>
                                    )}
                                </React.Fragment>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            {report && <div className={t.cardFoot}>Click a database for its largest tables. A Postgres on another machine has its own disk, which this page can&apos;t see.</div>}
        </div>
    )
}

// ── 6. a narrowed window's evidence: what actually happened in it ───────────────────────────────────
export function OpsEvidence({ slow, errors, windowText }) {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...opsPageTheme, ...getComponentTheme(themeFromContext, 'admin.opsPage') }
    const items = [
        ...(Array.isArray(slow) ? slow : []).map(s => ({ ts: s.ts, kind: 'slow query', cls: t.warm, text: `${ms(s.ms)} · ${s.op || ''} ${s.fingerprint}`, where: `${s.route || '–'} · ${s.app || 'no app'} · ${s.db}` })),
        ...(Array.isArray(errors) ? errors : []).map(e => ({ ts: e.ts, kind: e.source === 'client' ? 'browser error' : 'error', cls: t.hot, text: `${e.type}: ${e.message}`, where: `${e.route || '–'} · ${e.app || 'no app'} · ${e.release || '–'}` })),
    ].sort((a, b) => String(b.ts).localeCompare(String(a.ts)))
    const loading = slow === null || errors === null
    return (
        <div className={t.card}>
            <div className={t.cardHeader}>
                <span className={t.cardTitle}>{`What happened, ${windowText}`}</span>
                <span className={t.cardNote}>Every error sample and slow query kept in this window, newest first. Shown for windows of 3 hours or less.</span>
            </div>
            <div className={t.chartTableWrap}>
                {items.map((x, i) => (
                    <div key={i} className={t.evidenceRow}>
                        <span className={t.evidenceTime}>{hhmm(x.ts)}</span>
                        <span className={`${t.evidenceKind} ${x.cls}`}>{x.kind}</span>
                        <span className={t.tdCode}>{x.text}</span>
                        <span className={t.cardNote}>{x.where}</span>
                    </div>
                ))}
            </div>
            {loading && <div className={t.empty}>loading…</div>}
            {!loading && !items.length && <div className={t.empty}>No error or slow query was kept in this window.</div>}
        </div>
    )
}
