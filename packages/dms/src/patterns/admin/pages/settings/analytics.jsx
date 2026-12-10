import React from 'react'
import { AdminContext } from "../../context";
import { ThemeContext, getComponentTheme } from '../../../../ui/useTheme';
import { authedFetch } from '../../../../utils/authedFetch';
import { NOT_OFFERED } from '../../components/settingsMessages';
import { analyticsSettingsTheme } from './analytics.theme'

// Settings → Analytics (settingsRegistry.js; platform-web-analytics.md §5). The app's own pageviews, from its
// analytics table in the DMS database, which dms-server's collector fills for every site of the app (routes/analytics).
// The dashboard is design A of the Tessera v6 analytics designs, "the one page" (analytics-page-design-a.md): one
// filter row, a KPI strip against the previous window, visits or pageviews stacked by host with the previous window
// as a line, and four lists (pages, sources, devices, hosts) in which every row is a filter. It reads
// `GET …/analytics/dashboard`. Below it: automated traffic (the rows marked `bot`, the one place they show), tracking
// (on/off, Do Not Track, the hosts allowed besides the ones this server hosts) and DataManager (show the table in a
// data environment). Every call goes to `${target.apiBase}/analytics`, judged by the server (hub staff, or
// manage-themes on the app's site row).
const DAYS = [7, 30, 90, 365];
const FLAG_NAMES = {
	bot_ua: 'crawler user agent', bot_viewport: 'desktop with a phone-sized screen', bot_hint: 'browser looked automated',
	bot_stale: 'browser many releases out of date',
	unverified_host: 'host not known for this site', import_runaway: 'runaway session (imported)', dev_host: 'developer machine (imported)',
};
const fmt = (n) => (n == null ? '–' : Number(n).toLocaleString());
const SERIES = ['series1', 'series2', 'series3', 'series4', 'series5', 'series6'];   // theme keys, in colour order
const STROKES = ['stroke1', 'stroke2', 'stroke3', 'stroke4', 'stroke5', 'stroke6'];
const OTHER = '(other)';
const shortDate = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '')
const when = (iso) => (iso ? new Date(iso).toLocaleString() : 'never');
const dayLabel = (d, weekday) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { ...(weekday ? { weekday: 'short' } : {}), month: 'short', day: 'numeric' })
const duration = (s) => `${Math.floor(s / 60)}m ${String(Math.round(s % 60)).padStart(2, '0')}s`
const shown = (v) => (v === '' || v == null ? '(none)' : v)
const hostName = (h) => (h === OTHER ? 'other hosts' : shown(h))
// what each KPI counts (the tile's hover text)
const DEFS = {
	visits: "A visit is a session: pages in one browser on one site with no gap longer than 30 minutes, from the tracker's own visit id.",
	visitors: 'Distinct network address + browser per day, without cookies. Undercounts offices that share one network and browser build.',
	pageviews: 'Every page shown to a person. Bots and rows from hosts not known for this site are left out.',
	views_per_visit: 'Pageviews divided by visits.',
	bounce_rate: 'Visits with one pageview and nothing else.',
	duration_s: 'Median time from the first to the last event of a visit. One-page visits are left out of it.',
}
const DIM_NAMES = {
	page: 'page', entry: 'entry page', exit: 'exit page', host: 'host', referrer: 'referrer', channel: 'channel',
	device: 'device', browser: 'browser', os: 'OS', language: 'language', campaign: 'campaign',
}
// the top of an axis whose four steps are round numbers
function niceMax(v) {
	if (v <= 0) return 4
	const raw = v / 4, e = 10 ** Math.floor(Math.log10(raw))
	for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * e >= raw) return Math.round(m * e * 4)
	return Math.round(10 * e * 4)
}

function Delta({ t, now, before, goodUp = true }) {
	if (!before) return null
	const p = Math.round(((now - before) / before) * 100)
	if (p === 0) return <span className={t.deltaFlat}>0%</span>
	const good = (p > 0) === goodUp
	return <span className={good ? t.deltaUp : t.deltaDown}>{p > 0 ? '↑' : '↓'} {Math.abs(p)}%</span>
}

function Kpis({ t, dash, measure, setMeasure }) {
	const cur = dash.totals, prev = dash.prev_totals
	const tiles = [
		['visits', 'Visits', fmt, true],
		['visitors', 'Visitors', fmt, true],
		['pageviews', 'Pageviews', fmt, true],
		['views_per_visit', 'Views per visit', (v) => String(v), true],
		['bounce_rate', 'Bounce rate', (v) => `${v}%`, false],
		['duration_s', 'Visit duration', duration, true],
	]
	return (
		<div className={t.kpis}>
			<div className={t.kpi}>
				<div className={t.kpiLabel} title='Visits with a pageview in the last 5 minutes'><span className={t.kpiLive} />Now</div>
				<div className={t.kpiValueRow}><span className={t.kpiValue}>{dash.live == null ? '–' : fmt(dash.live)}</span></div>
				<div className={t.kpiWas}>{dash.live == null ? 'only for a window ending now' : 'on the site · last 5 min'}</div>
			</div>
			{tiles.map(([key, label, show, goodUp]) => {
				const pickable = key === 'visits' || key === 'pageviews'
				return (
					<div key={key} className={t.kpi} role={pickable ? 'button' : undefined} onClick={pickable ? () => setMeasure(key) : undefined}
						style={pickable && measure === key ? { boxShadow: 'inset 0 -2px 0 var(--t-cobalt)', background: 'var(--t-panel)' } : undefined}>
						<div className={t.kpiLabel} title={DEFS[key]}>{label} ⓘ</div>
						<div className={t.kpiValueRow}><span className={t.kpiValue}>{show(cur[key])}</span><Delta t={t} now={cur[key]} before={prev[key]} goodUp={goodUp} /></div>
						<div className={t.kpiWas}>was {show(prev[key])}</div>
					</div>
				)
			})}
		</div>
	)
}

function MainChart({ t, dash, measure, setMeasure, Button }) {
	const [hover, setHover] = React.useState(null)
	const colourOf = (h) => (h === OTHER ? t.seriesOther : t[SERIES[dash.hosts.indexOf(h)]] || t.seriesOther)
	const stack = [...dash.hosts, OTHER].filter(h => dash.by_day.some(d => d.hosts[h]?.[measure]))
	const vals = dash.by_day.map(d => d[measure])
	const prev = dash.prev_by_day.map(d => d[measure])
	const N = vals.length
	const top = niceMax(Math.max(1, ...vals, ...prev))
	const label = measure === 'visits' ? 'Visits' : 'Pageviews'
	const xOf = (i) => ((i + 0.5) * 100) / N
	const line = prev.slice(0, N).map((v, i) => `${xOf(i).toFixed(2)},${(100 - (v / top) * 100).toFixed(2)}`).join(' ')
	const every = N > 60 ? 30 : N > 14 ? 7 : 1
	const labelled = (i) => i % every === 0 || (i === N - 1 && (N - 1) % every >= every / 2)
	const hostTotals = Object.fromEntries(stack.map(h => [h, dash.by_day.reduce((n, d) => n + (d.hosts[h]?.[measure] || 0), 0)]))
	return (
		<div className={t.card}>
			<div className={t.body}>
				<div className={t.chartTop}>
					<div className={t.choices}>
						{['visits', 'pageviews'].map(m => (
							<Button key={m} activeStyle={measure === m ? 'chipOn' : 'chip'} onClick={() => setMeasure(m)} title={m === 'visits' ? DEFS.visits : DEFS.pageviews}>
								{m === 'visits' ? 'Visits' : 'Pageviews'}
							</Button>
						))}
					</div>
					<span className={t.compareNote}>stacked by host · line: the {dash.days} days before</span>
				</div>
				<div>
					<div className={t.chartFrame}>
						<div className={t.yAxis}>
							{[0, 1, 2, 3, 4].map(i => <span key={i} className={t.yTick} style={{ top: `${100 - i * 25}%` }}>{fmt(Math.round((top * i) / 4))}</span>)}
						</div>
						<div className={t.plot} role='img' aria-label={`${label} by day and host; the previous ${dash.days} days as a line`} onMouseLeave={() => setHover(null)}>
							{[0, 1, 2, 3, 4].map(i => <div key={i} className={t.gridLine} style={{ top: `${i * 25}%` }} />)}
							<div className={t.columns}>
								{dash.by_day.map((d, i) => {
									const segs = stack.filter(h => d.hosts[h]?.[measure])
									return (
										<div key={d.day} className={t.column} onMouseEnter={() => setHover(i)}>
											{d[measure] > 0 && (
												<div className={t.columnStack} style={{ height: `${(d[measure] / top) * 100}%` }}>
													{segs.map((h, j) => (
														<div key={h} className={`${j === segs.length - 1 ? t.segmentTop : t.segment} ${colourOf(h)}`} style={{ flexGrow: d.hosts[h][measure] }} />
													))}
												</div>
											)}
										</div>
									)
								})}
							</div>
							<svg className={t.compareSvg} viewBox='0 0 100 100' preserveAspectRatio='none' aria-hidden='true'>
								<polyline points={line} fill='none' className={t.compareHalo} strokeWidth='3.5' vectorEffect='non-scaling-stroke' strokeLinejoin='round' strokeLinecap='round' />
								<polyline points={line} fill='none' className={t.compareLine} strokeWidth='1.5' vectorEffect='non-scaling-stroke' strokeLinejoin='round' strokeLinecap='round' />
							</svg>
							{hover != null && dash.by_day[hover] && (
								<div className={`${t.tooltip} ${hover > N / 2 ? t.tooltipLeft : t.tooltipRight}`} style={{ left: `${xOf(hover)}%` }}>
									<span>{dayLabel(dash.by_day[hover].day, true)} · {label}: {fmt(vals[hover])}</span>
									{stack.filter(h => dash.by_day[hover].hosts[h]?.[measure]).map(h => (
										<span key={h} className={t.tooltipRow}><span className={`${t.legendSwatch} ${colourOf(h)}`} />{hostName(h)}: {fmt(dash.by_day[hover].hosts[h][measure])}</span>
									))}
									{dash.prev_by_day[hover] && <span className={t.tooltipMuted}>{dayLabel(dash.prev_by_day[hover].day, true)} (before): {fmt(prev[hover])}</span>}
								</div>
							)}
						</div>
					</div>
					<div className={t.xAxis}>
						{dash.by_day.map((d, i) => <span key={d.day} className={t.xTick}>{labelled(i) ? dayLabel(d.day) : ''}</span>)}
					</div>
				</div>
				<div className={t.legend}>
					{stack.map(h => (
						<span key={h} className={t.legendItem}>
							<span className={`${t.legendSwatch} ${colourOf(h)}`} />
							<span className={t.legendName}>{hostName(h)}</span>
							<span className={t.legendCount}>{fmt(hostTotals[h])}</span>
						</span>
					))}
					<span className={t.legendItem}><span className={t.legendLine} /><span className={t.legendName}>the {dash.days} days before</span></span>
				</div>
			</div>
		</div>
	)
}

// A list whose rows filter the whole page: rows = [{ label, sub, values: [..], filter: [dim, value] }]
function RowList({ t, rows, cols, dim, onPick }) {
	if (!rows.length) return <div className={t.listEmpty}>Nothing in this window</div>
	const max = Math.max(1, ...rows.map(r => r.values[0]))
	return (
		<div>
			<div className={t.listHeader}>
				<span className={t.listHeaderDim}>{dim}</span>
				{cols.map(c => <span key={c} className={t.listHeaderCol}>{c}</span>)}
			</div>
			{rows.map((r, i) => (
				<button key={i} type='button' className={r.filter ? t.row : t.rowStatic} title={r.filter ? `Show only visits where ${DIM_NAMES[r.filter[0]]} is ${shown(r.filter[1])}` : undefined}
					onClick={r.filter ? () => onPick(...r.filter) : undefined}>
					<span className={t.rowBar} style={{ width: `${(r.values[0] / max) * 100}%` }} />
					{r.swatch && <span className={`${t.rowSwatch} ${r.swatch}`} />}
					<span className={t.rowLabel}>{r.label}{r.sub && <span className={t.rowSub}>{r.sub}</span>}</span>
					{r.spark}
					{r.values.map((v, j) => <span key={j} className={t.rowValue}>{fmt(v)}</span>)}
				</button>
			))}
		</div>
	)
}

function ListCard({ t, title, tabs }) {
	const [tab, setTab] = React.useState(tabs[0].name)
	const cur = tabs.find(x => x.name === tab) || tabs[0]
	return (
		<div className={t.listCard}>
			<div className={t.listHead}>
				<span className={t.listTitle}>{title}</span>
				{tabs.length > 1 && (
					<div className={t.tabs} role='tablist'>
						{tabs.map(x => <span key={x.name} role='tab' aria-selected={x.name === tab} className={x.name === tab ? t.tabOn : t.tab} onClick={() => setTab(x.name)}>{x.name}</span>)}
					</div>
				)}
			</div>
			{cur.body}
		</div>
	)
}

function Spark({ t, values, stroke }) {
	const top = Math.max(1, ...values), N = values.length
	const pts = values.map((v, i) => `${(((i + 0.5) * 100) / N).toFixed(2)},${(100 - (v / top) * 92).toFixed(2)}`).join(' ')
	return (
		<svg className={t.spark} viewBox='0 0 100 100' preserveAspectRatio='none' aria-hidden='true'>
			<polyline points={pts} className={`${t.sparkLine} ${stroke}`} strokeWidth='1.5' vectorEffect='non-scaling-stroke' strokeLinejoin='round' />
		</svg>
	)
}

function Dashboard({ t, dash, measure, setMeasure, addFilter, Button }) {
	const rows = (list, dim, cols = ['visits'], extra = () => ({})) => list.map(r => ({
		label: shown(r.value), values: cols.map(c => r[c]), filter: [dim, r.value === '' || r.value == null ? '(none)' : r.value], ...extra(r),
	}))
	const hostIdx = (h) => dash.hosts.indexOf(h)
	return (
		<>
			<Kpis t={t} dash={dash} measure={measure} setMeasure={setMeasure} />
			<MainChart t={t} dash={dash} measure={measure} setMeasure={setMeasure} Button={Button} />
			<div className={t.cards}>
				<ListCard t={t} title='Pages' tabs={[
					{ name: 'Top pages', body: <RowList t={t} dim='page' cols={['Visits', 'Views']} rows={rows(dash.pages, 'page', ['visits', 'pageviews'])} onPick={addFilter} /> },
					{ name: 'Entry pages', body: <RowList t={t} dim='page' cols={['Visits']} rows={rows(dash.entry, 'entry')} onPick={addFilter} /> },
					{ name: 'Exit pages', body: <RowList t={t} dim='page' cols={['Visits']} rows={rows(dash.exit, 'exit')} onPick={addFilter} /> },
				]} />
				<ListCard t={t} title='Sources' tabs={[
					{ name: 'Channels', body: <RowList t={t} dim='channel' cols={['Visits']} rows={rows(dash.channels, 'channel')} onPick={addFilter} /> },
					{ name: 'Referrers', body: <RowList t={t} dim='referrer' cols={['Visits']} rows={rows(dash.referrers, 'referrer', ['visits'], r => ({ sub: r.channel?.toLowerCase() }))} onPick={addFilter} /> },
					{ name: 'Campaigns', body: <RowList t={t} dim='utm_campaign' cols={['Visits']} rows={rows(dash.campaigns, 'campaign', ['visits'], r => ({ sub: [r.source, r.medium].filter(Boolean).join(' · ') || null }))} onPick={addFilter} /> },
				]} />
				<ListCard t={t} title='Devices' tabs={[
					{ name: 'Device', body: <RowList t={t} dim='device' cols={['Visits']} rows={rows(dash.devices, 'device')} onPick={addFilter} /> },
					{ name: 'Browser', body: <RowList t={t} dim='browser' cols={['Visits']} rows={rows(dash.browsers, 'browser')} onPick={addFilter} /> },
					{ name: 'OS', body: <RowList t={t} dim='os' cols={['Visits']} rows={rows(dash.os, 'os')} onPick={addFilter} /> },
					{ name: 'Language', body: <RowList t={t} dim='language' cols={['Visits']} rows={rows(dash.languages, 'language')} onPick={addFilter} /> },
				]} />
				<ListCard t={t} title='Hosts' tabs={[
					{ name: 'Hosts', body: <RowList t={t} dim='host' cols={['Visits']} onPick={addFilter} rows={dash.host_list.map(h => ({
						label: shown(h.value), values: [h.visits], filter: ['host', h.value || '(none)'],
						swatch: hostIdx(h.value) >= 0 ? t[SERIES[hostIdx(h.value)]] : t.seriesOther,
						spark: <Spark t={t} values={h.by_day} stroke={hostIdx(h.value) >= 0 ? t[STROKES[hostIdx(h.value)]] : t.strokeOther} />,
					}))} /> },
				]} />
			</div>
		</>
	)
}

export default function AnalyticsSettings({ target = {}, onSummary }) {
	const { API_HOST, user } = React.useContext(AdminContext) || {}
	const { UI, theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
	const { Button, Switch, Textarea, Select } = UI
	const t = { ...analyticsSettingsTheme, ...getComponentTheme(themeFromContext, 'admin.analyticsSettings') }

	const base = `${API_HOST}${target.apiBase || '/hub'}/analytics`
	const [days, setDays] = React.useState(30)
	const [offset, setOffset] = React.useState(0)   // windows back from now: the ‹ › buttons
	const [type, setType] = React.useState('')
	const [filters, setFilters] = React.useState([]) // 'dim:value' strings; each selects visits
	const [measure, setMeasure] = React.useState('visits')
	const [info, setInfo] = React.useState(null)       // GET /analytics: settings, exposures, the automated-traffic summary
	const [dash, setDash] = React.useState(null)       // GET /analytics/dashboard
	const [dashError, setDashError] = React.useState('')
	const [tops, setTops] = React.useState({})         // dim -> rows (flags, for automated traffic)
	const [hostsDraft, setHostsDraft] = React.useState('')
	const [pgEnv, setPgEnv] = React.useState('')
	const [confirmRemove, setConfirmRemove] = React.useState(null)
	const [error, setError] = React.useState('')
	const [busy, setBusy] = React.useState('')
	const [saved, setSaved] = React.useState(false)

	const call = async (path, options) => {
		const res = await authedFetch(`${base}${path}`, { user, ...options })
		const json = await res.json().catch(() => ({}))
		if (!res.ok) throw new Error(json.error || (res.status === 404 ? NOT_OFFERED : `request failed (${res.status})`))
		return json
	}
	const take = (json) => {
		setInfo(json)
		setHostsDraft((json.settings?.allowed_hosts || []).join('\n'))
	}

	const query = `?days=${days}&offset=${offset}${type ? `&type=${encodeURIComponent(type)}` : ''}`
	const filterQuery = filters.map(f => `&f=${encodeURIComponent(f)}`).join('')
	React.useEffect(() => {
		let stale = false
		setError('')
		call(query).then(json => { if (!stale) take(json) }).catch(e => !stale && setError(e.message))
		call(`/top${query}&dim=flags&limit=8`).then(r => !stale && setTops({ flags: r.rows })).catch(() => !stale && setTops({ flags: null }))
		return () => { stale = true }
	}, [base, query, user?.token])
	React.useEffect(() => {
		let stale = false
		setDashError('')
		call(`/dashboard${query}${filterQuery}`)
			.then(json => { if (!stale) setDash(json) })
			.catch(e => { if (!stale) { setDash(null); setDashError(e.message === NOT_OFFERED ? 'This server has no dashboard report yet: deploy dms-server.' : e.message) } })
		return () => { stale = true }
	}, [base, query, filterQuery, user?.token])

	const addFilter = (dim, value) => {
		const f = `${dim}:${value}`
		setFilters(list => (list.includes(f) ? list : [...list, f]))
	}
	const dropFilter = (f) => setFilters(list => list.filter(x => x !== f))

	const totals = info?.summary?.totals
	React.useEffect(() => {
		onSummary?.({
			stats: [
				{ label: `visits, ${days} days`, value: dash ? fmt(dash.totals.visits) : null },
				{ label: 'pageviews', value: dash ? fmt(dash.totals.pageviews) : null },
				...(totals?.flagged ? [{ label: 'left out', value: fmt(totals.flagged), warn: true }] : []),
			],
		})
	}, [dash, totals, days])

	const run = async (what, fn) => {
		setBusy(what); setError(''); setSaved(false)
		try { take(await fn()); return true }
		catch (e) { setError(e.message); return false }
		finally { setBusy('') }
	}
	const post = (path, body) => call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
	const saveSettings = (patch) => run('settings', () => post('/settings', patch)).then(ok => ok && setSaved(true))

	if (!info) {
		return <div className={t.card}><div className={t.loading}>{error || 'Loading…'}</div></div>
	}

	const byDay = info.summary?.by_day || []
	const botPeak = Math.max(1, ...byDay.map(d => d.bots || 0))
	const botShare = totals?.all_events ? Math.round((100 * (totals.bots || 0)) / totals.all_events) : 0
	const otherLeftOut = Math.max(0, (totals?.flagged || 0) - (totals?.bots || 0))
	const hostsDirty = hostsDraft.split(/[\s,]+/).filter(Boolean).join(',') !== (info.settings.allowed_hosts || []).join(',')
	const win = dash || info.summary

	return (
		<div className={t.stack}>
			{error && <div className={t.errorText}>{error}</div>}

			<div className={t.controls}>
				<div className={t.rangeNav}>
					<Button activeStyle='small' onClick={() => setOffset(o => o + 1)} title={`The ${days} days before`}>‹</Button>
					<span className={t.rangeLabel}>{shortDate(win?.from)} – {offset === 0 ? 'now' : shortDate(win?.to)}</span>
					<Button activeStyle='small' disabled={offset === 0} onClick={() => setOffset(o => Math.max(0, o - 1))} title={`The ${days} days after`}>›</Button>
				</div>
				<div className={t.choices}>
					{DAYS.map(d => (
						<Button key={d} activeStyle={days === d ? 'primary' : 'small'} onClick={() => { setDays(d); setOffset(0) }}>{d === 365 ? '1 year' : `${d} days`}</Button>
					))}
				</div>
				{info.types.length > 1 && (
					<div className={t.choices}>
						{['', ...info.types].map(ty => (
							<Button key={ty || 'all'} activeStyle={type === ty ? 'primary' : 'small'} onClick={() => setType(ty)}>{ty || 'All sites'}</Button>
						))}
					</div>
				)}
				<span className={t.compareNote}>vs the {days} days before</span>
				{filters.length > 0 && (
					<div className={t.filterChips}>
						{filters.map(f => {
							const i = f.indexOf(':')
							return (
								<Button key={f} activeStyle='chipOn' onClick={() => dropFilter(f)} title='Remove this filter'>
									{DIM_NAMES[f.slice(0, i)]} is {f.slice(i + 1)}<span className={t.filterChipX}>×</span>
								</Button>
							)
						})}
						<Button activeStyle='linkMeta' onClick={() => setFilters([])}>clear</Button>
					</div>
				)}
				<span className={t.headerSpacer} />
				<span className={t.compareNote}>last event {when(totals?.last_event)}</span>
			</div>

			{dashError
				? <div className={t.card}><div className={t.loading}>{dashError}</div></div>
				: !dash
					? <div className={t.card}><div className={t.loading}>Loading…</div></div>
					: <Dashboard t={t} dash={dash} measure={measure} setMeasure={setMeasure} addFilter={addFilter} Button={Button} />}

			<div className={t.note}>
				<span>Left out of every number above: {fmt(totals?.bots)} bot rows and {fmt(otherLeftOut)} other rows (hosts not known for this site, developer machines). No sampling: every number is an exact count.</span>
			</div>

			<div className={t.card}>
				<div className={t.cardHeader}>
					<span className={t.cardTitle}>automated traffic</span>
					<span className={t.cardSubtitle}>crawlers and scripts, left out of every count above</span>
				</div>
				<div className={t.body}>
					<div className={t.stats}>
						<div className={t.stat}><p className={t.statValue}>{fmt(totals?.bots)}</p><p className={t.statLabel}>Bot rows</p></div>
						<div className={t.stat}><p className={t.statValue}>{botShare}%</p><p className={t.statLabel}>Of all rows recorded</p></div>
						<div className={t.stat}><p className={t.statValue}>{fmt(otherLeftOut)}</p><p className={t.statLabel}>Other rows left out (hosts not known, developer machines)</p></div>
					</div>
					{byDay.some(d => d.bots > 0) && (
						<div>
							<div className={t.chart} role='img' aria-label={`Bot rows by day, busiest ${fmt(botPeak)}`}>
								{byDay.map(d => d.bots > 0
									? <div key={d.day} className={t.botBar} style={{ height: `${Math.max(2, Math.round((d.bots / botPeak) * 100))}%` }} title={`${d.day}: ${fmt(d.bots)} bot rows`} />
									: <div key={d.day} className={t.barEmpty} title={`${d.day}: none`} />)}
							</div>
							<div className={t.chartAxis}><span>{byDay[0].day}</span><span>busiest day {fmt(botPeak)}</span><span>{byDay[byDay.length - 1].day}</span></div>
						</div>
					)}
					<div className={t.top}>
						<span className={t.topTitle}>Left out, by reason</span>
						{(tops.flags || []).length === 0
							? <span className={t.topEmpty}>{tops.flags ? 'None' : 'Loading…'}</span>
							: tops.flags.map(r => (
								<div key={r.value} className={t.topRow}>
									<span className={t.topValue} title={r.value}>{FLAG_NAMES[r.value] || r.value}</span>
									<span className={t.topCount}>{fmt(r.events)}</span>
								</div>
							))}
					</div>
				</div>
			</div>

			<div className={t.card}>
				<div className={t.cardHeader}>
					<span className={t.cardTitle}>tracking</span>
					<span className={t.cardSubtitle}>every page of this site records a pageview</span>
				</div>
				<div className={t.body}>
					<div className={t.switchRow}>
						<Switch enabled={info.settings.enabled} disabled={!!busy} setEnabled={(v) => saveSettings({ enabled: v })} label='Record pageviews' />
						<span className={t.switchText}>{info.settings.enabled ? 'Recording pageviews' : 'Not recording: pageviews are dropped'}</span>
					</div>
					<div className={t.switchRow}>
						<Switch enabled={info.settings.do_not_track} disabled={!!busy} setEnabled={(v) => saveSettings({ do_not_track: v })} label='Honour Do Not Track' />
						<span className={t.switchText}>Skip visitors whose browser asks not to be tracked</span>
					</div>
					{info.hosted_hosts.length > 0 && (
						<div className={t.field}>
							<span className={t.label}>Hosts this server serves for the site</span>
							<div className={t.hostList}>{info.hosted_hosts.map(h => <span key={h} className={t.host}>{h}</span>)}</div>
						</div>
					)}
					<div className={t.field}>
						<span className={t.label}>Other hosts</span>
						<Textarea value={hostsDraft} rows={3} placeholder={'www.example.org\n*.example.org'} onChange={e => setHostsDraft(e.target.value)} />
						<span className={t.help}>
							Hosts serving this site from somewhere else, one per line; *.example.org covers every subdomain. A pageview
							from another app&apos;s host is dropped. While no host is known, pageviews are kept but left out of the counts.
						</span>
					</div>
					<div className={t.footer}>
						<Button activeStyle='primary' disabled={!hostsDirty || !!busy} onClick={() => saveSettings({ allowed_hosts: hostsDraft })}>
							{busy === 'settings' ? 'Saving…' : 'Save hosts'}
						</Button>
						{saved && <span className={t.saved}>Saved</span>}
					</div>
				</div>
			</div>

			<div className={t.card}>
				<div className={t.cardHeader}>
					<span className={t.cardTitle}>datamanager</span>
					<span className={t.cardSubtitle}>build reports from these pageviews in a data environment</span>
				</div>
				<div className={t.body}>
					{info.exposures.length > 0 && (
						<div className={t.exposures}>
							{info.exposures.map(e => (
								<div key={e.source_id} className={t.exposure}>
									<span className={t.exposureName}>{e.pgEnv} · source {e.source_id}</span>
									<span className={t.exposureMeta}>
										{e.mode === 'view' ? 'Live: a view of this site\'s table' : `Copied hourly · last copy ${when(e.status?.at)}${e.lag ? ` · ${fmt(e.lag)} rows behind` : ''}`}
									</span>
									{e.mode === 'copy' && (
										<Button activeStyle='small' disabled={!!busy} onClick={() => run(`sync${e.source_id}`, () => post('/sync', { source_id: e.source_id }))}>
											{busy === `sync${e.source_id}` ? 'Copying…' : 'Copy now'}
										</Button>
									)}
									{confirmRemove === e.source_id ? (
										<>
											<Button activeStyle='smallDanger' disabled={!!busy} onClick={() => run(`remove${e.source_id}`, () => post('/unexpose', { source_id: e.source_id })).then(() => setConfirmRemove(null))}>
												{busy === `remove${e.source_id}` ? 'Removing…' : 'Remove from DataManager'}
											</Button>
											<Button activeStyle='small' onClick={() => setConfirmRemove(null)}>Keep</Button>
										</>
									) : (
										<Button activeStyle='small' disabled={!!busy} onClick={() => setConfirmRemove(e.source_id)}>Remove</Button>
									)}
									{e.status?.error && <span className={t.exposureError}>Last copy failed: {e.status.error}</span>}
								</div>
							))}
						</div>
					)}
					{info.pgEnvs.length > 0 ? (
						<div className={t.addRow}>
							<div className={t.select}><Select value={pgEnv} options={info.pgEnvs} onChange={v => setPgEnv(v || '')} placeholder='Data environment' /></div>
							<Button activeStyle='primary' disabled={!pgEnv || !!busy} onClick={() => run('expose', () => post('/expose', { pgEnv })).then(ok => ok && setPgEnv(''))}>
								{busy === 'expose' ? 'Adding…' : 'Show in DataManager'}
							</Button>
						</div>
					) : (
						<p className={t.help}>{info.exposures.length ? 'Shown in every data environment this site uses.' : 'This site uses no data environment yet. Attach one in Settings → Overview.'}</p>
					)}
					<p className={t.help}>
						Adds a source to the data environment. On the same database it reads this site&apos;s table directly; on
						another it holds a copy, brought up to date every hour. Removing it leaves this site&apos;s pageviews alone.
					</p>
				</div>
			</div>
		</div>
	)
}
