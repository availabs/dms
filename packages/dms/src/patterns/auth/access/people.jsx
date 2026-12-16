import React from 'react'
import { useSearchParams } from 'react-router'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { AuthContext } from '../context'
import { callAuthServer } from '../api'
import { useManagePageGate } from '../pages/useManagePageGate'
import { accessTheme } from './access.theme'
import { useAccess } from './AccessContext'
import AccessList from './AccessList'
import { PageHeader, Toolbar, Who, Tags, Flag } from './parts'
import { AddPersonDialog } from './dialogs'
import { accessPhrase, personSources, hasDirectAccess } from './accessModel'
import { ago, isStale, toMs, plural, BUILT_IN } from './format'

// What one person's row says under their name: the fact about them most worth a glance.
const quietLine = (p) => {
    if (!p.account) return p.request === 'awaiting' ? 'invited, has not signed in' : 'asked to join'
    if (!p.groups.length) return p.last_login ? 'signed in here, in no group' : 'added here, in no group'
    return null
}

const FILTERS = {
    '': () => true,
    no_group: (p) => p.account && !p.groups.length,
    invited: (p) => !p.account,
    never: (p) => p.account && !p.last_login,
    inactive: (p) => p.account && isStale(p.last_login),
    direct: (p) => p.direct,
}

// People on this site: everyone in one of its groups, and everyone who signed in, signed up or was
// invited here and is in none (dms-server auth/handlers/user.js peopleOfProject).
export default function People() {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { Button, Select } = UI
    const { user, AUTH_HOST } = React.useContext(AuthContext)
    const { users, counts, groups, summary, summaryLoading, containers, paths, app, reload, loading, errors = {}, sitePermissions } = useAccess()
    const allowed = useManagePageGate('auth-users', sitePermissions)
    const [params, setParams] = useSearchParams()
    const search = params.get('q') || ''
    const filter = FILTERS[params.get('show')] ? params.get('show') : ''
    const setParam = (key, value) => setParams(prev => { const n = new URLSearchParams(prev); if (value) n.set(key, value); else n.delete(key); return n }, { replace: true })
    const [adding, setAdding] = React.useState(false)
    const [selected, setSelected] = React.useState(new Set())
    const [toGroup, setToGroup] = React.useState('')
    const [status, setStatus] = React.useState('')

    const people = React.useMemo(() => (users || []).map(p => ({
        ...p,
        direct: hasDirectAccess(summary, p),
        phrase: !p.account ? null : summaryLoading ? 'Reading access…' : accessPhrase(containers, personSources(p), { summary, app }).text,
    })), [users, summary, summaryLoading, containers, app])

    if (!allowed) return null
    const shown = people.filter(FILTERS[filter]).filter(p => !search || p.email.toLowerCase().includes(search.toLowerCase())
        || p.groups.some(g => g.toLowerCase().includes(search.toLowerCase())))
    const directCount = people.filter(p => p.direct).length
    const filters = [
        { key: '', label: 'All', count: people.length },
        { key: 'no_group', label: 'In no group', count: counts?.no_group ?? 0 },
        { key: 'invited', label: 'Invited', count: counts?.invited ?? 0 },
        { key: 'never', label: 'Never signed in', count: counts?.never_signed_in ?? 0 },
        { key: 'inactive', label: 'Not signed in for 90 days', count: counts?.inactive ?? 0 },
        { key: 'direct', label: 'Direct access', count: directCount },
    ]
    const assignable = (groups || []).filter(g => !BUILT_IN.includes(g.name) && g.assignable !== false)

    const addToGroup = async () => {
        setStatus('Adding…')
        const failed = []
        for (const email of selected) {
            const res = await callAuthServer(`${AUTH_HOST}/user/group/assign`, { token: user.token, user_email: email, group_name: toGroup })
                .catch(() => ({ error: 'no answer' }))
            if (res.error) failed.push(email)
        }
        await reload()
        setStatus(failed.length ? `Could not add ${failed.join(', ')}.` : `Added ${plural(selected.size, 'person', 'people')} to ${toGroup}.`)
        if (!failed.length) { setSelected(new Set()); setToGroup('') }
    }

    const columns = [
        { key: 'email', label: 'Person', sort: p => p.email,
            render: p => <Who name={p.email} to={p.account ? paths.person(p.id) : null} line={quietLine(p)} dashed={!p.account || !p.last_login} /> },
        { key: 'groups', label: 'Groups', sort: p => p.groups.length,
            render: p => <Tags items={p.groups} empty={p.account ? <Flag>In no group</Flag> : <span className={t.tdQuiet}>—</span>} /> },
        { key: 'access', label: 'Can', render: p => p.phrase
            ? <span>{p.phrase}{p.direct ? <span className={t.tdQuiet}> · some of it granted directly</span> : null}</span>
            : <span className={t.tdQuiet}>nothing until they sign in</span> },
        { key: 'last', label: 'Last sign-in here', right: true, sort: p => toMs(p.last_login),
            render: p => p.last_login ? <span className={isStale(p.last_login) ? t.stale : undefined}>{ago(p.last_login)}</span> : <span className={t.tdQuiet}>never</span> },
    ]
    const bands = [
        { key: 'no_group', label: 'In no group', note: 'They have only what everyone has. Add them to a group, or remove them.', test: FILTERS.no_group },
        { key: 'invited', label: 'Invited', test: FILTERS.invited },
        { key: 'grouped', label: 'In a group', test: () => true },
    ]

    return (
        <div className={t.page}>
            <PageHeader title="People" subtitle="Everyone with an account on this site. A person gets what their groups give, plus what everyone has.">
                <Button activeStyle="primary" onClick={() => setAdding(true)}>Add person</Button>
            </PageHeader>
            {errors.people && <div className={t.error} role="alert">{errors.people}</div>}
            <Toolbar search={search} onSearch={v => setParam('q', v)} placeholder="Search people by email or group"
                filters={filters} filter={filter} onFilter={v => setParam('show', v)} />
            {loading ? <div className={t.loading}>Loading people…</div> : (
                <AccessList columns={columns} rows={shown} rowKey={p => p.email} rowHref={p => (p.account ? paths.person(p.id) : null)}
                    bands={filter ? null : bands} noun="person" nounPlural="people"
                    empty={search || filter ? 'No one matches. Clear the search or the filter to see everyone.' : 'No one is on this site yet. Add a person to start.'}
                    select={{ selected, onChange: (s) => { setSelected(s); setStatus('') }, canSelect: p => p.account && p.manageable !== false }}
                    selectionBar={(
                        <div className={t.selectionBar}>
                            <span className={t.selectionCount}>{plural(selected.size, 'person', 'people')} selected</span>
                            <span className={t.selectionSelect}>
                                <Select value={toGroup} onChange={setToGroup} placeholder="Choose a group"
                                    options={assignable.map(g => ({ label: g.name, value: g.name }))} />
                            </span>
                            <Button activeStyle="primary" disabled={!toGroup || status === 'Adding…'} onClick={addToGroup}>Add to group</Button>
                            <span className={t.selectionSpacer} />
                            <Button activeStyle="action" onClick={() => setSelected(new Set())}>Clear</Button>
                        </div>
                    )} />
            )}
            {status && <div className={t.notice} role="status">{status}</div>}
            <AddPersonDialog open={adding} onClose={() => setAdding(false)} onDone={reload} />
        </div>
    )
}
