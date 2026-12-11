import React from 'react'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { accessTheme } from './access.theme'
import { useAccess } from './AccessContext'
import AccessList from './AccessList'
import { PageHeader, Section, Who, Spark, DayChart, Flag } from './parts'
import { usePlatformRead } from './usePlatformRead'
import { ago, toMs, plural } from './format'

const RANGES = [[7, '7 days'], [30, '30 days'], [84, '12 weeks']]

// Sign-ins across every site, by site, and failed sign-ins. A failed sign-in is recorded with an
// address and a time only, so it cannot be split by site or by account.
export default function AllSignIns() {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { Button } = UI
    const { isPlatform, app, paths } = useAccess()
    const [days, setDays] = React.useState(30)
    const { data, error } = usePlatformRead('/access/all/signins', { days }, isPlatform)
    if (!isPlatform) return <div className={t.notice}>You need All Sites access to see every site.</div>
    const range = RANGES.find(r => r[0] === days)[1]
    const top = data ? Math.max(1, ...data.sites.flatMap(s => s.weeks)) : 1
    const columns = [
        { key: 'project', label: 'Site', sort: s => s.project, render: s => <Who name={s.project} to={s.project === app ? paths.signIns : null} dashed={!s.count} line={s.project === app ? 'this site' : null} /> },
        { key: 'who', label: 'People who signed in', right: true, sort: s => s.signed_in, render: s => `${s.signed_in} of ${s.people}` },
        { key: 'count', label: `Sign-ins, ${range}`, right: true, sort: s => s.count, render: s => s.count.toLocaleString('en-US') },
        { key: 'weeks', label: 'Weekly, 12 weeks', render: s => <Spark values={s.weeks} top={top} /> },
        { key: 'last', label: 'Last sign-in', right: true, sort: s => toMs(s.last_login), render: s => (s.last_login ? ago(s.last_login) : <span className={t.tdQuiet}>never</span>) },
    ]
    const bands = [
        { key: 'quiet', label: `No sign-ins in the last ${range}`, test: s => !s.count },
        { key: 'rest', label: 'Signed in to', test: () => true },
    ]
    return (
        <div className={t.page}>
            <PageHeader title="All sign-ins" subtitle="Sign-ins across every site, and the attempts that failed.">
                <div className={t.rangeButtons} role="group" aria-label="Range">
                    {RANGES.map(([n, label]) => <Button key={n} activeStyle={days === n ? 'chipOn' : 'chip'} aria-pressed={days === n} onClick={() => setDays(n)}>{label}</Button>)}
                </div>
            </PageHeader>
            {error && <div className={t.error} role="alert">{error}</div>}
            {!data && !error && <div className={t.loading}>Loading sign-ins…</div>}
            {data && <>
                <div className={t.grid2}>
                    <DayChart days={data.days} total={data.total} label={`sign-ins in the last ${range}, across ${plural(data.sites.filter(s => s.count).length, 'site')}`} />
                    <DayChart days={data.failed} total={data.failed_total} label={`failed sign-ins in the last ${range}, all sites together`} />
                </div>
                {data.failed_total > 0 && <div className={t.sectionNote}><Flag>A failed sign-in records the address it came from and the time, not the site or the account.</Flag></div>}
                <Section title="By site">
                    <AccessList columns={columns} rows={data.sites} rowKey={s => s.project} rowHref={s => (s.project === app ? paths.signIns : null)} bands={bands} noun="site" empty="No sites yet." />
                </Section>
            </>}
        </div>
    )
}
