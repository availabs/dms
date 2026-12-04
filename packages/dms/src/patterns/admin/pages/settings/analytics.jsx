import React from 'react'
import { AdminContext } from "../../context";
import { ThemeContext, getComponentTheme } from '../../../../ui/useTheme';
import { authedFetch } from '../../../../utils/authedFetch';
import { NOT_OFFERED } from '../../components/settingsMessages';
import { analyticsSettingsTheme } from './analytics.theme'

// Settings → Analytics (settingsRegistry.js; platform-web-analytics.md §5). The app's own pageviews, from its
// analytics table in the DMS database, which dms-server's collector fills for every site of the app (routes/analytics).
// Three cards: traffic (totals, by day, top lists; rows flagged as bots are left out and counted), tracking
// (on/off, Do Not Track, the hosts allowed besides the ones this server hosts) and DataManager (show the table
// in a data environment: a live view on the same database, an hourly copy on another). Every call goes to
// `${target.apiBase}/analytics`, judged by the server (hub staff, or manage-themes on the app's site row).
const DAYS = [7, 30, 90, 365];
const TOPS = [['pages', 'Pages'], ['referrers', 'Referrers'], ['hosts', 'Hosts'], ['devices', 'Devices'], ['browsers', 'Browsers'], ['flags', 'Left out, by reason']];
const FLAG_NAMES = {
	bot_ua: 'crawler user agent', bot_viewport: 'desktop with a phone-sized screen', bot_hint: 'browser looked automated',
	unverified_host: 'host not known for this site', import_runaway: 'runaway session (imported)', dev_host: 'developer machine (imported)',
};
const fmt = (n) => (n == null ? '–' : Number(n).toLocaleString());
const when = (iso) => (iso ? new Date(iso).toLocaleString() : 'never');

export default function AnalyticsSettings({ target = {}, onSummary }) {
	const { API_HOST, user } = React.useContext(AdminContext) || {}
	const { UI, theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
	const { Button, Switch, Textarea, Select } = UI
	const t = { ...analyticsSettingsTheme, ...getComponentTheme(themeFromContext, 'admin.analyticsSettings') }

	const base = `${API_HOST}${target.apiBase || '/hub'}/analytics`
	const [days, setDays] = React.useState(30)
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

	const query = `?days=${days}${type ? `&type=${encodeURIComponent(type)}` : ''}`
	React.useEffect(() => {
		let stale = false
		setError('')
		call(query).then(json => { if (!stale) take(json) }).catch(e => !stale && setError(e.message))
		Promise.all(TOPS.map(([dim]) => call(`/top${query}&dim=${dim}&limit=8`).then(r => [dim, r.rows]).catch(() => [dim, null])))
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
							<Button key={d} activeStyle={days === d ? 'primary' : 'small'} onClick={() => setDays(d)}>{d === 365 ? '1 year' : `${d} days`}</Button>
						))}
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
							<div className={t.chart} role='img' aria-label={`Pageviews by day, busiest ${fmt(peak)}`}>
								{byDay.map(d => d.pageviews > 0
									? <div key={d.day} className={t.bar} style={{ height: `${Math.max(2, Math.round((d.pageviews / peak) * 100))}%` }} title={`${d.day}: ${fmt(d.pageviews)} pageviews, ${fmt(d.sessions)} sessions, ${fmt(d.flagged)} left out`} />
									: <div key={d.day} className={t.barEmpty} title={`${d.day}: none`} />)}
							</div>
							<div className={t.chartAxis}><span>{byDay[0].day}</span><span>busiest day {fmt(peak)}</span><span>{byDay[byDay.length - 1].day}</span></div>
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
											<span className={t.topValue} title={r.value}>{dim === 'flags' ? (FLAG_NAMES[r.value] || r.value) : r.value}</span>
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
