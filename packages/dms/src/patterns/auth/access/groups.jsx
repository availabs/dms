import React from 'react'
import { useSearchParams } from 'react-router'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { AuthContext } from '../context'
import { callAuthServer } from '../api'
import { useManagePageGate } from '../pages/useManagePageGate'
import { accessTheme } from './access.theme'
import { useAccess } from './AccessContext'
import AccessList from './AccessList'
import { PageHeader, Toolbar, Who, Flag } from './parts'
import { Dialog } from './dialogs'
import { accessPhrase, groupSources, groupHasGrants, fullAccess } from './accessModel'
import { plural, BUILT_IN } from './format'

const FILTERS = {
    '': () => true,
    empty: (g) => !g.num_members,
    no_access: (g) => !g.granted,
    shared: (g) => g.others > 0,
}

// The groups on this site, with what each can do in words.
export default function Groups() {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { Button, Input } = UI
    const { user, AUTH_HOST, PROJECT_NAME } = React.useContext(AuthContext)
    const { groups, summary, summaryLoading, containers, paths, app, reload, loading, errors = {}, canGroups, sitePermissions } = useAccess()
    const allowedGroups = useManagePageGate('auth-groups', sitePermissions)
    const [params, setParams] = useSearchParams()
    const search = params.get('q') || ''
    const filter = FILTERS[params.get('show')] ? params.get('show') : ''
    const setParam = (key, value) => setParams(prev => { const n = new URLSearchParams(prev); if (value) n.set(key, value); else n.delete(key); return n }, { replace: true })
    const [adding, setAdding] = React.useState(false)
    const [name, setName] = React.useState('')
    const [linking, setLinking] = React.useState(false)
    const [linkable, setLinkable] = React.useState(null)
    const [linkSearch, setLinkSearch] = React.useState('')
    const [status, setStatus] = React.useState('')

    const list = React.useMemo(() => (groups || []).filter(g => !BUILT_IN.includes(g.name)).map(g => ({
        ...g,
        num_members: g.num_members || 0,
        others: (g.projects || []).filter(p => p.project_name !== app).length,
        // until the summary arrives nothing is known about a group's access: no flag, no "to check"
        granted: summaryLoading || fullAccess(summary, groupSources(g.name), app) || groupHasGrants(summary, g.name),
        phrase: summaryLoading ? 'Reading access…' : accessPhrase(containers, groupSources(g.name), { summary, app }).text,
    })), [groups, summary, summaryLoading, containers, app])

    if (!allowedGroups && !canGroups) return null
    const shown = list.filter(FILTERS[filter]).filter(g => !search || g.name.toLowerCase().includes(search.toLowerCase()))
    const filters = [
        { key: '', label: 'All', count: list.length },
        { key: 'empty', label: 'No people', count: list.filter(FILTERS.empty).length },
        { key: 'no_access', label: 'Given no access', count: list.filter(FILTERS.no_access).length },
        { key: 'shared', label: 'Shared with other sites', count: list.filter(FILTERS.shared).length },
    ]

    const create = async () => {
        setStatus('Adding…')
        // a new group gets no access until someone gives it some
        const res = await callAuthServer(`${AUTH_HOST}/group/create/project/assign`, { token: user.token, group_name: name, project_name: PROJECT_NAME })
            .catch(() => ({ error: 'Cannot contact the authentication server.' }))
        if (res.error) { setStatus(res.error); return }
        setStatus(''); setName(''); setAdding(false)
        await reload()
    }
    const openLink = async () => {
        setLinking(true); setLinkable(null); setLinkSearch(''); setStatus('')
        const res = await callAuthServer(`${AUTH_HOST}/groups/linkable`, { token: user.token, project: PROJECT_NAME })
            .catch(() => ({ error: 'Cannot contact the authentication server.' }))
        if (res.error) setStatus(res.error); else setLinkable(res.groups || [])
    }
    const link = async (groupName) => {
        setStatus(`Adding ${groupName}…`)
        const res = await callAuthServer(`${AUTH_HOST}/group/project/assign`, { token: user.token, group_name: groupName, project_name: PROJECT_NAME })
            .catch(() => ({ error: 'Cannot contact the authentication server.' }))
        if (res.error) { setStatus(res.error); return }
        setStatus(''); setLinking(false)
        await reload()
    }

    const columns = [
        { key: 'name', label: 'Group', sort: g => g.name,
            render: g => <Who name={g.name} to={paths.group(g.name)} dashed={!g.num_members}
                line={g.others ? `shared with ${plural(g.others, 'other site')}` : g.name === `${app} Admin` ? 'the site\'s admins: always full access' : null} /> },
        { key: 'people', label: 'People', right: true, sort: g => g.num_members,
            render: g => (g.num_members ? g.num_members.toLocaleString('en-US') : <Flag>None</Flag>) },
        { key: 'access', label: 'Can', render: g => (g.granted ? g.phrase : <Flag>{g.phrase === 'No access' ? 'Given no access' : `${g.phrase}: nothing of its own`}</Flag>) },
    ]
    const bands = [
        { key: 'check', label: 'To check', note: 'No people, or given no access of its own.', test: g => !g.num_members || !g.granted },
        { key: 'rest', label: 'In use', test: () => true },
    ]

    return (
        <div className={t.page}>
            <PageHeader title="Groups" subtitle="Access is given to groups, pattern by pattern. People get it by being in the group.">
                {canGroups && <Button activeStyle="action" onClick={openLink}>Add a group from another site</Button>}
                {canGroups && <Button activeStyle="primary" onClick={() => { setStatus(''); setAdding(true) }}>New group</Button>}
            </PageHeader>
            {errors.groups && <div className={t.error} role="alert">{errors.groups}</div>}
            <Toolbar search={search} onSearch={v => setParam('q', v)} placeholder="Search groups" filters={filters} filter={filter} onFilter={v => setParam('show', v)} />
            {loading ? <div className={t.loading}>Loading groups…</div> : (
                <AccessList columns={columns} rows={shown} rowKey={g => g.name} rowHref={g => paths.group(g.name)} bands={filter ? null : bands} noun="group"
                    empty={search || filter ? 'No group matches. Clear the search or the filter to see them all.' : 'This site has no groups yet. Make one, then give it access.'} />
            )}

            <Dialog title="New group" open={adding} onClose={() => setAdding(false)}>
                <div>A new group can do nothing until you give it access on a pattern.</div>
                <div className={t.modalRow}>
                    <Input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="Group name" aria-label="Group name" />
                    <Button activeStyle="primary" disabled={!name.trim() || status === 'Adding…'} onClick={create}>Create group</Button>
                </div>
                {status && <div role="status">{status}</div>}
            </Dialog>

            <Dialog title="Add a group from another site" open={linking} onClose={() => setLinking(false)}>
                <div>Its people come with it. It can do nothing here until you give it access on a pattern.</div>
                <Input type="text" activeStyle="headerFilter" value={linkSearch} onChange={e => setLinkSearch(e.target.value)} placeholder="Search groups" aria-label="Search groups" />
                {linkable && (
                    <div className={t.cardRows}>
                        {linkable.filter(g => !linkSearch || g.name.toLowerCase().includes(linkSearch.toLowerCase())).map(g => (
                            <div key={g.name} className={t.cardRow}>
                                <span className={t.cardRowText}>{g.name} <span className={t.cardRowNote}>{plural(g.num_members || 0, 'person', 'people')}</span></span>
                                <Button activeStyle="small" onClick={() => link(g.name)}>Add</Button>
                            </div>
                        ))}
                        {!linkable.length && <div className={t.cardEmpty}>No other groups to add.</div>}
                    </div>
                )}
                {status && <div role="status">{status}</div>}
            </Dialog>
        </div>
    )
}
