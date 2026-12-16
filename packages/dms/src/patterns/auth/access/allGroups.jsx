import React from 'react'
import { useSearchParams } from 'react-router'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { accessTheme } from './access.theme'
import { useAccess } from './AccessContext'
import AccessList from './AccessList'
import { PageHeader, Toolbar, Who, Tags, Flag } from './parts'
import { usePlatformRead } from './usePlatformRead'

const FILTERS = {
    '': () => true,
    no_site: (g) => !g.projects.length,
    shared: (g) => g.projects.length > 1,
    empty: (g) => !g.num_members,
}

// Every group, with the sites it is on. A group on no site gives nothing anywhere.
export default function AllGroups() {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { isPlatform, app, paths } = useAccess()
    const { data, error } = usePlatformRead('/access/all/groups', {}, isPlatform)
    const [params, setParams] = useSearchParams()
    const search = params.get('q') || ''
    const filter = FILTERS[params.get('show')] ? params.get('show') : ''
    const setParam = (key, value) => setParams(prev => { const n = new URLSearchParams(prev); if (value) n.set(key, value); else n.delete(key); return n }, { replace: true })
    if (!isPlatform) return <div className={t.notice}>You need All Sites access to see every site.</div>
    const groups = data?.groups || []
    const counts = data?.counts || {}
    const shown = groups.filter(FILTERS[filter]).filter(g => !search || g.name.toLowerCase().includes(search.toLowerCase())
        || g.projects.some(p => p.toLowerCase().includes(search.toLowerCase())))
    const filters = [
        { key: '', label: 'All', count: groups.length },
        { key: 'no_site', label: 'On no site', count: counts.no_site ?? 0 },
        { key: 'shared', label: 'Shared between sites', count: counts.shared ?? 0 },
        { key: 'empty', label: 'No people', count: counts.empty ?? 0 },
    ]
    const here = (g) => g.projects.includes(app)
    const columns = [
        { key: 'name', label: 'Group', sort: g => g.name, render: g => <Who name={g.name} to={here(g) ? paths.group(g.name) : null} dashed={!g.num_members} /> },
        { key: 'sites', label: 'Sites', sort: g => g.projects.length, render: g => <Tags items={g.projects} empty={<Flag>On no site</Flag>} /> },
        { key: 'people', label: 'People', right: true, sort: g => g.num_members, render: g => (g.num_members ? g.num_members.toLocaleString('en-US') : <Flag>None</Flag>) },
    ]
    const bands = [
        { key: 'no_site', label: 'On no site', note: 'It gives its people nothing anywhere.', test: FILTERS.no_site },
        { key: 'empty', label: 'No people', test: FILTERS.empty },
        { key: 'rest', label: 'In use', test: () => true },
    ]
    return (
        <div className={t.page}>
            <PageHeader title="All groups" subtitle="Every group, and the sites it is on. What a group can do is set on each site." />
            {error && <div className={t.error} role="alert">{error}</div>}
            <Toolbar search={search} onSearch={v => setParam('q', v)} placeholder="Search by group or site" filters={filters} filter={filter} onFilter={v => setParam('show', v)} />
            {!data && !error ? <div className={t.loading}>Loading groups…</div>
                : <AccessList columns={columns} rows={shown} rowKey={g => g.name} rowHref={g => (here(g) ? paths.group(g.name) : null)} bands={filter ? null : bands} noun="group"
                    empty={search || filter ? 'No group matches. Clear the search or the filter.' : 'No groups yet.'} />}
        </div>
    )
}
