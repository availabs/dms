import React from 'react'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { accessTheme } from './access.theme'
import { useAccess } from './AccessContext'
import AccessList from './AccessList'
import { PageHeader, Who, Flag } from './parts'
import { usePlatformRead } from './usePlatformRead'
import { ago, isStale, toMs } from './format'

// Every site the sign-in system serves: its people, its groups, its admins, when it was last used.
export default function AllSitesList() {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { isPlatform, app, paths } = useAccess()
    const { data, error } = usePlatformRead('/access/all/sites', {}, isPlatform)
    if (!isPlatform) return <div className={t.notice}>You need All Sites access to see every site.</div>
    const columns = [
        { key: 'project', label: 'Site', sort: s => s.project,
            render: s => <Who name={s.project} to={s.project === app ? paths.overview : null} dashed={!s.counts.total} line={s.project === app ? 'this site' : null} /> },
        { key: 'people', label: 'People', right: true, sort: s => s.counts.total, render: s => s.counts.total.toLocaleString('en-US') },
        { key: 'no_group', label: 'In no group', right: true, sort: s => s.counts.no_group, render: s => (s.counts.no_group ? <Flag>{s.counts.no_group}</Flag> : <span className={t.tdQuiet}>0</span>) },
        { key: 'groups', label: 'Groups', right: true, sort: s => s.groups, render: s => s.groups },
        { key: 'admins', label: 'Site admins', right: true, sort: s => s.admins, render: s => (s.admins ? s.admins : <Flag>None</Flag>) },
        { key: 'last', label: 'Last sign-in', right: true, sort: s => toMs(s.last_login),
            render: s => (s.last_login ? <span className={isStale(s.last_login) ? t.stale : undefined}>{ago(s.last_login)}</span> : <span className={t.tdQuiet}>never</span>) },
    ]
    const bands = [
        { key: 'check', label: 'To check', note: 'No site admins, no people, or never signed in to.', test: s => !s.admins || !s.counts.total || !s.last_login },
        { key: 'rest', label: 'In use', test: () => true },
    ]
    return (
        <div className={t.page}>
            <PageHeader title="Sites" subtitle="Every site this sign-in system serves. Open a site's own Access pages to see what its groups can do there." />
            {error && <div className={t.error} role="alert">{error}</div>}
            {!data && !error ? <div className={t.loading}>Loading sites…</div>
                : <AccessList columns={columns} rows={data?.sites || []} rowKey={s => s.project} rowHref={s => (s.project === app ? paths.overview : null)} bands={bands} noun="site" empty="No sites yet." />}
        </div>
    )
}
