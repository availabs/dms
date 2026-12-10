import React from 'react'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { AuthContext } from '../context'
import { callAuthServer } from '../api'
import { useManagePageGate } from '../pages/useManagePageGate'
import { accessTheme } from './access.theme'
import { useAccess } from './AccessContext'
import AccessList from './AccessList'
import { PageHeader, Section, Who, Tags, Flag, Spark, DayChart } from './parts'
import { ago, toMs, plural } from './format'

const RANGES = [[7, '7 days'], [30, '30 days'], [84, '12 weeks']]

// Sign-ins on this site: per day, by person, and who did not. One row per sign-in is recorded, with
// its site; open sessions are not recorded, so there is no "signed in now" list.
export default function SignIns() {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { Button } = UI
    const { user, AUTH_HOST, PROJECT_NAME } = React.useContext(AuthContext)
    const { paths, sitePermissions } = useAccess()
    const allowed = useManagePageGate('auth-users', sitePermissions)
    const [days, setDays] = React.useState(30)
    const [data, setData] = React.useState(null)
    const [error, setError] = React.useState('')

    React.useEffect(() => {
        if (!allowed) return undefined
        let live = true
        callAuthServer(`${AUTH_HOST}/access/signins`, { token: user.token, project: PROJECT_NAME, days })
            .catch(() => ({ error: 'Cannot contact the authentication server.' }))
            .then(res => { if (live) { if (res.error) setError(res.error); else { setError(''); setData(res) } } })
        return () => { live = false }
    }, [allowed, days, AUTH_HOST, PROJECT_NAME, user?.token])

    if (!allowed) return null
    const top = data ? Math.max(1, ...data.people.flatMap(p => p.weeks)) : 1
    const range = RANGES.find(r => r[0] === days)[1]
    const columns = [
        { key: 'email', label: 'Person', sort: p => p.email, render: p => <Who name={p.email} to={paths.person(p.id)} /> },
        { key: 'groups', label: 'Groups', render: p => <Tags items={p.groups} empty={<Flag>In no group</Flag>} /> },
        { key: 'count', label: `Sign-ins, ${range}`, right: true, sort: p => p.count, render: p => p.count.toLocaleString('en-US') },
        { key: 'weeks', label: 'Weekly, 12 weeks', render: p => <Spark values={p.weeks} top={top} /> },
        { key: 'last', label: 'Last sign-in', right: true, sort: p => toMs(p.last_login), render: p => ago(p.last_login) },
    ]
    const idleColumns = [
        { key: 'email', label: 'Person', sort: p => p.email, render: p => <Who name={p.email} to={paths.person(p.id)} dashed={!p.last_login} /> },
        { key: 'groups', label: 'Groups', render: p => <Tags items={p.groups} empty={<Flag>In no group</Flag>} /> },
        { key: 'last', label: 'Last sign-in', right: true, sort: p => toMs(p.last_login), render: p => (p.last_login ? ago(p.last_login) : <span className={t.tdQuiet}>never</span>) },
    ]

    return (
        <div className={t.page}>
            <PageHeader title="Sign-ins" subtitle="Who signs in to this site, and who has stopped.">
                <div className={t.rangeButtons} role="group" aria-label="Range">
                    {RANGES.map(([n, label]) => <Button key={n} activeStyle={days === n ? 'chipOn' : 'chip'} aria-pressed={days === n} onClick={() => setDays(n)}>{label}</Button>)}
                </div>
            </PageHeader>
            {error && <div className={t.error} role="alert">{error}</div>}
            {!data && !error && <div className={t.loading}>Loading sign-ins…</div>}
            {data && <>
                <DayChart days={data.days} total={data.total} label={`sign-ins in the last ${range}, by ${plural(data.people.length, 'person', 'people')}`} />
                <Section title="By person" note={`signed in during the last ${range}`}>
                    <AccessList columns={columns} rows={data.people} rowKey={p => p.email} rowHref={p => paths.person(p.id)} noun="person" nounPlural="people"
                        empty={`No one signed in during the last ${range}.`} />
                </Section>
                <Section title="Did not sign in" note={`people on this site with no sign-in in the last ${range}`}>
                    <AccessList columns={idleColumns} rows={data.idle} rowKey={p => p.email} rowHref={p => paths.person(p.id)} noun="person" nounPlural="people"
                        empty="Everyone on this site signed in during the range." />
                </Section>
            </>}
        </div>
    )
}
