import React from 'react'
import { useSearchParams } from 'react-router'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { accessTheme } from './access.theme'
import { useAccess } from './AccessContext'
import AccessList from './AccessList'
import { PageHeader, Toolbar, Who, Tags, Flag } from './parts'
import { DisableAccountDialog } from './dialogs'
import { usePlatformRead } from './usePlatformRead'
import { ago, isStale, toMs, plural } from './format'

const lastOf = (p) => p.sites.map(s => toMs(s.last_login)).filter(Boolean).sort((a, b) => b - a)[0] || null
const inNoGroup = (p) => p.account && p.sites.length > 0 && p.sites.every(s => !s.groups.length) && !p.loose_groups.length
const FILTERS = {
    '': () => true,
    no_site: (p) => p.account && !p.sites.length,
    no_group: inNoGroup,
    invited: (p) => !p.account,
    several: (p) => p.sites.length > 1,
}

// Every account on every site. First the ones no site's own list can show: accounts on no site at all.
export default function AllPeople() {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { Button } = UI
    const { paths, isPlatform } = useAccess()
    const { data, error, reload } = usePlatformRead('/access/all/people', {}, isPlatform)
    const [params, setParams] = useSearchParams()
    const search = params.get('q') || ''
    const filter = FILTERS[params.get('show')] ? params.get('show') : ''
    const setParam = (key, value) => setParams(prev => { const n = new URLSearchParams(prev); if (value) n.set(key, value); else n.delete(key); return n }, { replace: true })
    const [selected, setSelected] = React.useState(new Set())
    const [disabling, setDisabling] = React.useState(null)

    if (!isPlatform) return <div className={t.notice}>You need All Sites access to see every site.</div>
    const people = data?.people || []
    const counts = data?.counts || {}
    const shown = people.filter(FILTERS[filter]).filter(p => !search || p.email.toLowerCase().includes(search.toLowerCase())
        || p.sites.some(s => s.project.toLowerCase().includes(search.toLowerCase())))
    const filters = [
        { key: '', label: 'All', count: people.length },
        { key: 'no_site', label: 'On no site', count: counts.no_site ?? 0 },
        { key: 'no_group', label: 'In no group anywhere', count: counts.no_group ?? 0 },
        { key: 'invited', label: 'Invited', count: counts.invited ?? 0 },
        { key: 'several', label: 'On more than one site', count: people.filter(FILTERS.several).length },
    ]
    const columns = [
        { key: 'email', label: 'Person', sort: p => p.email,
            render: p => <Who name={p.email} to={p.account ? paths.allPerson(p.email) : null} dashed={!lastOf(p)}
                line={!p.account ? 'invited, no account yet' : !p.sites.length ? `account made ${ago(p.created_at) || 'at an unknown time'}, never used on a site` : null} /> },
        { key: 'sites', label: 'Sites', sort: p => p.sites.length,
            render: p => <Tags items={p.sites.map(s => s.project)} empty={<Flag>On no site</Flag>} /> },
        { key: 'groups', label: 'Groups', right: true, sort: p => p.sites.reduce((n, s) => n + s.groups.length, 0) + p.loose_groups.length,
            render: p => { const n = new Set([...p.sites.flatMap(s => s.groups), ...p.loose_groups]).size; return n || (p.account ? <Flag>None</Flag> : <span className={t.tdQuiet}>—</span>) } },
        { key: 'last', label: 'Last sign-in, any site', right: true, sort: lastOf,
            render: p => { const l = lastOf(p); return l ? <span className={isStale(l) ? t.stale : undefined}>{ago(l)}</span> : <span className={t.tdQuiet}>never</span> } },
    ]
    const bands = [
        { key: 'no_site', label: 'On no site', note: 'No group on any site, no sign-in, no request. No site\'s People list shows them.', test: FILTERS.no_site },
        { key: 'no_group', label: 'In no group anywhere', note: 'They signed in or signed up somewhere and have only baseline access there.', test: inNoGroup },
        { key: 'invited', label: 'Invited', test: FILTERS.invited },
        { key: 'rest', label: 'In a group', test: () => true },
    ]
    const one = selected.size === 1 ? people.find(p => selected.has(p.email)) : null

    return (
        <div className={t.page}>
            <PageHeader title="All people" subtitle="Every account in the sign-in system, across every site it serves." />
            {error && <div className={t.error} role="alert">{error}</div>}
            <Toolbar search={search} onSearch={v => setParam('q', v)} placeholder="Search by email or site" filters={filters} filter={filter} onFilter={v => setParam('show', v)} />
            {!data && !error ? <div className={t.loading}>Loading every account…</div> : (
                <AccessList columns={columns} rows={shown} rowKey={p => p.email} rowHref={p => (p.account ? paths.allPerson(p.email) : null)}
                    bands={filter ? null : bands} noun="account"
                    empty={search || filter ? 'No account matches. Clear the search or the filter.' : 'No accounts yet.'}
                    select={{ selected, onChange: setSelected, canSelect: p => p.account }}
                    selectionBar={(
                        <div className={t.selectionBar}>
                            <span className={t.selectionCount}>{plural(selected.size, 'account')} selected</span>
                            <span className={t.selectionSpacer} />
                            {one
                                ? <Button activeStyle="danger" onClick={() => setDisabling(one)}>Disable account</Button>
                                : <span className={t.tdQuiet}>Select one account to disable it, or open it for more.</span>}
                            <Button activeStyle="action" onClick={() => setSelected(new Set())}>Clear</Button>
                        </div>
                    )} />
            )}
            <DisableAccountDialog person={disabling} onClose={() => setDisabling(null)} onDone={async () => { setSelected(new Set()); await reload() }} />
        </div>
    )
}
