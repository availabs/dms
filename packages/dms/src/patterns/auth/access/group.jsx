import React from 'react'
import { Link, useNavigate } from 'react-router'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { AuthContext } from '../context'
import { callAuthServer } from '../api'
import { useManagePageGate } from '../pages/useManagePageGate'
import { accessTheme } from './access.theme'
import { useAccess } from './AccessContext'
import { PageHeader, Section, PatternAccessTable, MarksLegend, VerbPicker, Who } from './parts'
import { Dialog, RemoveGroupDialog } from './dialogs'
import { accessPhrase, groupSources, fullAccess, withGroupVerbs } from './accessModel'
import { ago, plural, BUILT_IN } from './format'

// One group: its access per pattern (baseline shown grey), edited here; the rows that depart from it;
// its people.
// `params` comes from the route (dms-manager matches the child path itself; React Router's own
// useParams only has the raw remainder under '*').
export default function Group({ params = {} }) {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { Button, Select } = UI
    const { user, AUTH_HOST } = React.useContext(AuthContext)
    const { users, groups, summary, summaryLoading, containers, paths, app, reload, loading, canUsers, canGroups, sitePermissions, apiUpdate, subdomain, accessUrlFor } = useAccess()
    const allowed = useManagePageGate('auth-groups', sitePermissions)
    const [editing, setEditing] = React.useState(null)
    const [verbs, setVerbs] = React.useState([])
    const [status, setStatus] = React.useState('')
    const [removing, setRemoving] = React.useState(null)
    const [addPerson, setAddPerson] = React.useState('')
    const navigate = useNavigate()

    if (!allowed && !canUsers) return null
    if (loading || summaryLoading || groups === null) return <div className={t.loading}>Loading…</div>
    let name = params.name || ''
    try { name = decodeURIComponent(name) } catch { /* already plain */ }
    const group = groups.find(g => g.name === name)
    if (!group || BUILT_IN.includes(name)) {
        return (
            <div className={t.pageNarrow}>
                <PageHeader title="No such group here" back={{ to: paths.groups, label: 'Groups' }}
                    subtitle="This site has no group with that name. It may have been removed." />
            </div>
        )
    }

    const sources = groupSources(name)
    const full = fullAccess(summary, sources, app)
    const members = (users || []).filter(p => p.groups.includes(name))
    const others = (group.projects || []).filter(p => p.project_name !== app)
    const candidates = (users || []).filter(p => p.account && !p.groups.includes(name))
    const mayEdit = canGroups && group.manageable !== false

    const openEdit = (container) => {
        const entry = (container.grants.self.groups || {})[name] || []
        setVerbs(entry.includes('*') ? ['*'] : entry)
        setStatus('')
        setEditing(container)
    }
    const plan = editing ? withGroupVerbs(editing.stored?.value, name, verbs, subdomain) : null
    const save = async () => {
        setStatus('Saving…')
        try {
            await apiUpdate({
                data: { id: editing.id, [editing.stored.key]: plan.value },
                config: { format: { app, type: editing.type, attributes: [] } }, skipNavigate: true,
            })
        } catch (e) {
            setStatus(e?.message || 'Not saved.')
            return
        }
        await reload()
        setEditing(null)
    }
    const changeMember = async (path, email) => {
        setStatus('Saving…')
        const res = await callAuthServer(`${AUTH_HOST}${path}`, { token: user.token, user_email: email, group_name: name })
            .catch(() => ({ error: 'Cannot contact the authentication server.' }))
        await reload()
        setStatus(res.error || '')
        setAddPerson('')
    }

    return (
        <div className={t.page}>
            <PageHeader title={name} back={{ to: paths.groups, label: 'Groups' }}
                subtitle={`${plural(members.length || group.num_members || 0, 'person', 'people')} · ${accessPhrase(containers, sources, { summary, app }).text}${others.length ? ` · shared with ${plural(others.length, 'other site')}` : ''}`} />

            <Section title="What this group can do" note="read from this site's access settings just now">
                {full && <div className={t.notice}>This group has full access to the site: {name === `${app} Admin` ? 'it is the site\'s admins group, which always does.' : 'it is given everything on the site itself.'} The lines below do not limit it.</div>}
                <PatternAccessTable containers={containers} sources={sources} linkFor={accessUrlFor}
                    onEdit={mayEdit && apiUpdate ? openEdit : null} editable={(c) => !c.isSite || name !== `${app} Admin`} />
                <div className={t.sectionNote}>Grey is baseline access: what Everyone and Anyone signed in are given, which this group has without being named.</div>
                <MarksLegend />
            </Section>

            <Section title="People" note={plural(members.length, 'person', 'people')}>
                <div className={t.card}>
                    <div className={t.cardRows}>
                        {members.map(p => (
                            <div key={p.email} className={t.cardRow}>
                                <span className={t.cardRowText}>
                                    <Who name={p.email} to={p.id != null ? paths.person(p.id) : null} dashed={!p.last_login}
                                        line={p.last_login ? `last signed in ${ago(p.last_login)}` : 'never signed in here'} />
                                </span>
                                {canUsers && group.assignable !== false && <Button activeStyle="small" onClick={() => changeMember('/user/group/remove', p.email)}>Remove</Button>}
                            </div>
                        ))}
                        {!members.length && <div className={t.cardEmpty}>{canUsers ? 'No one is in this group yet.' : `${plural(group.num_members || 0, 'person', 'people')}. You can manage groups but not people, so their names are not shown.`}</div>}
                        {canUsers && group.assignable !== false && candidates.length > 0 && (
                            <div className={t.cardRow}>
                                <span className={t.cardRowText}>
                                    <Select value={addPerson} onChange={setAddPerson} searchable placeholder="Choose a person"
                                        options={candidates.map(p => ({ label: p.email, value: p.email }))} />
                                </span>
                                <Button activeStyle="primary" disabled={!addPerson} onClick={() => changeMember('/user/group/assign', addPerson)}>Add to group</Button>
                            </div>
                        )}
                    </div>
                </div>
                {status && !editing && <div className={t.notice} role="status">{status}</div>}
            </Section>

            {mayEdit && (
                <Section title="Remove this group">
                    <div className={t.card}>
                        <div className={t.cardRow}>
                            <span className={t.cardRowText}>
                                <span className={t.cardRowNote}>
                                    Its people lose what it gives here, and its access on this site is removed.
                                    {others.length ? ' It stays on the other sites that use it.' : ' No other site uses it, so the group is deleted.'}
                                </span>
                            </span>
                            <Button activeStyle="danger" onClick={() => setRemoving(group)}>Remove from site</Button>
                        </div>
                    </div>
                </Section>
            )}

            <Dialog title={editing ? `${name} on ${editing.name}` : ''} open={!!editing} onClose={() => setEditing(null)}>
                {editing && plan.unsupported ? (
                    <>
                        <div>{editing.name} has {plan.unsupported}, so its access is set on its own Access tab, where all of it can be seen.</div>
                        {accessUrlFor(editing) && <div><Link className={t.rowLink} to={accessUrlFor(editing)}>Open {editing.name}&apos;s Access tab</Link></div>}
                    </>
                ) : editing ? (
                    <>
                        <div>What {name} can do on {editing.name}{editing.isSite ? '' : ' and everything in it'}. A page or source with its own access for this group keeps it.</div>
                        <VerbPicker container={editing} value={verbs} onChange={setVerbs} />
                        <div className={t.editActions}>
                            <Button activeStyle="primary" disabled={status === 'Saving…'} onClick={save}>Save access</Button>
                            <Button activeStyle="action" onClick={() => setEditing(null)}>Cancel</Button>
                            {status && <span className={t.editStatus} role="status">{status}</span>}
                        </div>
                    </>
                ) : null}
            </Dialog>
            <RemoveGroupDialog group={removing} onClose={() => setRemoving(null)} onDone={async () => { await reload(); navigate(paths.groups) }} />
        </div>
    )
}
