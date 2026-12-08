import React from 'react'
import { AdminContext } from "../../context";
import { ThemeContext, getComponentTheme } from '../../../../ui/useTheme';
import { authedFetch } from '../../../../utils/authedFetch';
import { NOT_OFFERED } from '../../components/settingsMessages';
import { analyticsSettingsTheme } from './analytics.theme'

// Settings → Analytics (settingsRegistry.js; platform-web-analytics.md §5). The app's own pageviews, from its
// analytics table in the DMS database, which dms-server's collector fills for every site of the app (routes/analytics).
// Four cards: traffic (totals, by day, top lists, people only: every flagged row is left out and counted),
// automated traffic (the rows marked `bot`, by day and by reason, the one place they show), tracking
// (on/off, Do Not Track, the hosts allowed besides the ones this server hosts) and DataManager (show the table
// in a data environment: a live view on the same database, an hourly copy on another). Every call goes to
// `${target.apiBase}/analytics`, judged by the server (hub staff, or manage-themes on the app's site row).
const DAYS = [7, 30, 90, 365];
const TOPS = [['pages', 'Pages'], ['referrers', 'Referrers'], ['hosts', 'Hosts'], ['devices', 'Devices'], ['browsers', 'Browsers']];
const FLAG_NAMES = {
	bot_ua: 'crawler user agent', bot_viewport: 'desktop with a phone-sized screen', bot_hint: 'browser looked automated',
	bot_stale: 'browser many releases out of date',
	unverified_host: 'host not known for this site', import_runaway: 'runaway session (imported)', dev_host: 'developer machine (imported)',
};
const fmt = (n) => (n == null ? '–' : Number(n).toLocaleString());
const SERIES = ['series1', 'series2', 'series3', 'series4', 'series5', 'series6'];   // theme keys, in colour order
const OTHER = '(other)';
const shortDate = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '')
const when = (iso) => (iso ? new Date(iso).toLocaleString() : 'never');

export default function AnalyticsSettings({ target = {}, onSummary }) {
	const { API_HOST, user } = React.useContext(AdminContext) || {}
	const { UI, theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
	const { Button, Switch, Textarea, Select } = UI
	const t = { ...analyticsSettingsTheme, ...getComponentTheme(themeFromContext, 'admin.analyticsSettings') }

	const base = `${API_HOST}${target.apiBase || '/hub'}/analytics`
	const [days, setDays] = React.useState(30)
	const [offset, setOffset] = React.useState(0)   // windows back from now: the ‹ › buttons
	const [type, setType] = React.useState('')
	const [info, setInfo] = React.useState(null)       // GET /analytics
	const [tops, setTops] = React.useState({})         // dim -> rows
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
	React.useEffect(() => {
		let stale = false
		setError('')
		call(query).then(json => { if (!stale) take(json) }).catch(e => !stale && setError(e.message))
		Promise.all([...TOPS, ['flags']].map(([dim]) => call(`/top${query}&dim=${dim}&limit=8`).then(r => [dim, r.rows]).catch(() => [dim, null])))
			.then(pairs => { if (!stale) setTops(Object.fromEntries(pairs)) })
		return () => { stale = true }
	}, [base, query, user?.token])

	const totals = info?.summary?.totals
	React.useEffect(() => {
		onSummary?.({
			stats: [
				{ label: `pageviews, ${days} days`, value: totals ? fmt(totals.pageviews) : null },
				{ label: 'sessions', value: totals ? fmt(totals.sessions) : null },
				...(totals?.flagged ? [{ label: 'left out', value: fmt(totals.flagged), warn: true }] : []),
			],
		})
	}, [totals, days])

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
	const peak = Math.max(1, ...byDay.map(d => d.pageviews))
	// the stacked chart: the app's busiest hosts keep their colour from window to window; the rest are "other"
	const stackHosts = info.summary?.hosts || []
	const hostColor = (h) => (h === OTHER ? t.seriesOther : t[SERIES[stackHosts.indexOf(h)]] || t.seriesOther)
	const hostTotals = {}
	for (const d of byDay) for (const [h, n] of Object.entries(d.hosts || {})) hostTotals[h] = (hostTotals[h] || 0) + n
	const legend = [...stackHosts, OTHER].filter(h => hostTotals[h])
	const botPeak = Math.max(1, ...byDay.map(d => d.bots || 0))
	const botShare = totals?.all_events ? Math.round((100 * (totals.bots || 0)) / totals.all_events) : 0
	const otherLeftOut = Math.max(0, (totals?.flagged || 0) - (totals?.bots || 0))
	const hostsDirty = hostsDraft.split(/[\s,]+/).filter(Boolean).join(',') !== (info.settings.allowed_hosts || []).join(',')

	return (
		<div className={t.stack}>
			{error && <div className={t.errorText}>{error}</div>}

			<div className={t.card}>
				<div className={t.cardHeader}>
					<span className={t.cardTitle}>traffic</span>
					<span className={t.cardSubtitle}>last event {when(totals?.last_event)}</span>
					<span className={t.headerSpacer} />
					{info.types.length > 1 && (
						<div className={t.choices}>
							{['', ...info.types].map(ty => (
								<Button key={ty || 'all'} activeStyle={type === ty ? 'primary' : 'small'} onClick={() => setType(ty)}>{ty || 'All sites'}</Button>
							))}
						</div>
					)}
					<div className={t.choices}>
						{DAYS.map(d => (
							<Button key={d} activeStyle={days === d ? 'primary' : 'small'} onClick={() => { setDays(d); setOffset(0) }}>{d === 365 ? '1 year' : `${d} days`}</Button>
						))}
					</div>
					<div className={t.rangeNav}>
						<Button activeStyle='small' onClick={() => setOffset(o => o + 1)} title={`The ${days} days before`}>‹</Button>
						<span className={t.rangeLabel}>{shortDate(info.summary?.from)} – {offset === 0 ? 'now' : shortDate(info.summary?.to)}</span>
						<Button activeStyle='small' disabled={offset === 0} onClick={() => setOffset(o => Math.max(0, o - 1))} title={`The ${days} days after`}>›</Button>
					</div>
				</div>
				<div className={t.body}>
					<div className={t.stats}>
						<div className={t.stat}><p className={t.statValue}>{fmt(totals?.pageviews)}</p><p className={t.statLabel}>Pageviews</p></div>
						<div className={t.stat}><p className={t.statValue}>{fmt(totals?.sessions)}</p><p className={t.statLabel}>Sessions</p></div>
						<div className={t.stat}><p className={t.statValue}>{fmt(totals?.events)}</p><p className={t.statLabel}>Events</p></div>
						<div className={t.stat}><p className={totals?.flagged ? t.statValueWarn : t.statValue}>{fmt(totals?.flagged)}</p><p className={t.statLabel}>Left out (bots, unknown hosts)</p></div>
					</div>
					{byDay.length > 0 ? (
						<div>
							<div className={t.chart} role='img' aria-label={`Pageviews by day and host, busiest day ${fmt(peak)}`}>
								{byDay.map(d => d.pageviews > 0
									? (
										<div key={d.day} className={t.barStack} style={{ height: `${Math.max(2, Math.round((d.pageviews / peak) * 100))}%` }}
											title={`${d.day}: ${fmt(d.pageviews)} pageviews, ${fmt(d.sessions)} sessions\n${legend.filter(h => d.hosts?.[h]).map(h => `${h === OTHER ? 'other hosts' : h}: ${fmt(d.hosts[h])}`).join('\n')}`}>
											{legend.filter(h => d.hosts?.[h]).map(h => (
												<div key={h} className={`${t.segment} ${hostColor(h)}`} style={{ flexGrow: d.hosts[h] }} />
											))}
										</div>
									)
									: <div key={d.day} className={t.barEmpty} title={`${d.day}: none`} />)}
							</div>
							<div className={t.chartAxis}><span>{byDay[0].day}</span><span>busiest day {fmt(peak)}</span><span>{byDay[byDay.length - 1].day}</span></div>
							<div className={t.legend}>
								{legend.map(h => (
									<span key={h} className={t.legendItem}>
										<span className={`${t.legendSwatch} ${hostColor(h)}`} />
										<span className={t.legendName}>{h === OTHER ? 'other hosts' : h}</span>
										<span className={t.legendCount}>{fmt(hostTotals[h])}</span>
									</span>
								))}
							</div>
						</div>
					) : (
						<p className={t.help}>No pageviews in this window yet.</p>
					)}
					<div className={t.tops}>
						{TOPS.map(([dim, title]) => (
							<div key={dim} className={t.top}>
								<span className={t.topTitle}>{title}</span>
								{(tops[dim] || []).length === 0
									? <span className={t.topEmpty}>{tops[dim] ? 'None' : 'Loading…'}</span>
									: tops[dim].map(r => (
										<div key={r.value} className={t.topRow}>
											<span className={t.topValue} title={r.value}>{r.value}</span>
											<span className={t.topCount}>{fmt(r.events)}</span>
										</div>
									))}
							</div>
						))}
					</div>
				</div>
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
