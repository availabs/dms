import React from 'react'
import { Link } from 'react-router'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { AuthContext } from '../context'
import { callAuthServer } from '../api'
import { siteCan } from '../../../dms-manager/auth/admin'
import { useManagePageGate } from '../pages/useManagePageGate'
import { accessTheme } from './access.theme'
import { useAccess } from './AccessContext'
import { PageHeader, Section, PatternAccessTable, MarksLegend, Flag } from './parts'
import { ResetPasswordDialog, RemovePersonDialog, SetPasswordDialog } from './dialogs'
import { accessPhrase, personSources, hasDirectAccess, fullAccess } from './accessModel'
import { ago, BUILT_IN } from './format'

// One person on this site: per pattern, what they can do, what it covers and what each source gives.
// `params` comes from the route (dms-manager matches the child path itself; React Router's own
// useParams only has the raw remainder under '*').
export default function Person({ params = {} }) {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { Button, Select } = UI
    const { user, AUTH_HOST, viewAsUser, setViewAsUser } = React.useContext(AuthContext)
    const { users, groups, summary, summaryLoading, containers, paths, app, reload, loading, sitePermissions, may = {} } = useAccess()
    const allowed = useManagePageGate('auth-users', sitePermissions)
    const [addGroup, setAddGroup] = React.useState('')
    const [status, setStatus] = React.useState('')
    const [resetting, setResetting] = React.useState(null)
    const [removing, setRemoving] = React.useState(null)
    const [setting, setSetting] = React.useState(null)
    // "Set password" shows only for a person the server would let this caller set it for: its rule looks
    // at every site the person is on, which this page cannot see (dms-server /user/password/set/check).
    const [canSetPassword, setCanSetPassword] = React.useState(false)
    const shown = (users || []).find(p => String(p.id) === String(params.id))
    const shownEmail = shown?.account ? shown.email : null
    React.useEffect(() => {
        setCanSetPassword(false)
        if (!allowed || !may.setPassword || !shownEmail || !user?.token) return undefined
        let live = true
        callAuthServer(`${AUTH_HOST}/user/password/set/check`, { token: user.token, project: app, userEmail: shownEmail })
            .catch(() => ({ allowed: false }))
            .then(res => { if (live) setCanSetPassword(!!res.allowed) })
        return () => { live = false }
    }, [allowed, may.setPassword, shownEmail, user?.token, AUTH_HOST, app])

    if (!allowed) return null
    if (loading || summaryLoading || users === null) return <div className={t.loading}>Loading…</div>
    const person = users.find(p => String(p.id) === String(params.id))
    if (!person) {
        return (
            <div className={t.pageNarrow}>
                <PageHeader title="Not on this site" back={{ to: paths.people, label: 'People' }}
                    subtitle="No one with that account is on this site. They may have been removed, or the link is from another site." />
            </div>
        )
    }

    const sources = personSources(person)
    const full = fullAccess(summary, sources, app)
    const phrase = accessPhrase(containers, sources, { summary, app }).text
    const direct = hasDirectAccess(summary, person)
    const canManage = person.manageable !== false
    const canViewAs = siteCan(user, app, sitePermissions, 'view-as')
    const viewing = viewAsUser?.email === person.email
    const joinable = (groups || []).filter(g => !BUILT_IN.includes(g.name) && g.assignable !== false && !person.groups.includes(g.name))

    const change = async (path, group_name) => {
        setStatus('Saving…')
        const res = await callAuthServer(`${AUTH_HOST}${path}`, { token: user.token, user_email: person.email, group_name })
            .catch(() => ({ error: 'Cannot contact the authentication server.' }))
        await reload()
        setStatus(res.error || '')
        setAddGroup('')
    }

    return (
        <div className={t.page}>
            <PageHeader title={person.email} back={{ to: paths.people, label: 'People' }}
                subtitle={`${phrase}. Last signed in here ${person.last_login ? ago(person.last_login) : 'never'}.`}>
                {canViewAs && (
                    <Button activeStyle="action" onClick={() => setViewAsUser(viewing ? null
                        : { ...person, groups: [...new Set([...(person.groups || []), 'public'])], authed: true, isAuthenticating: false })}>
                        {viewing ? 'Stop viewing as them' : 'View site as them'}
                    </Button>
                )}
                {canManage && <Button activeStyle="action" onClick={() => setResetting(person)}>Send a reset code</Button>}
                {canSetPassword && <Button activeStyle="action" onClick={() => setSetting(person)}>Set password</Button>}
            </PageHeader>

            <Section title="What they can do" note="read from this site's access settings just now">
                <div className={t.notice}>
                    A person gets everything any of their groups gives, plus baseline access: what Everyone and Anyone signed in are given.
                    Where a page or source sets its own access for one of those, that replaces the pattern&apos;s for it; those are the exceptions.
                    {full ? ' This person has full access to the site, so none of the lines below limit them.' : ''}
                </div>
                <PatternAccessTable containers={containers} sources={sources} showSources />
                <MarksLegend />
            </Section>

            <div className={t.grid2}>
                <Section title="Groups on this site">
                    <div className={t.card}>
                        <div className={t.cardRows}>
                            {person.groups.map(g => (
                                <div key={g} className={t.cardRow}>
                                    <span className={t.cardRowText}><Link to={paths.group(g)} className={t.rowLink}>{g}</Link></span>
                                    {canManage && <Button activeStyle="small" onClick={() => change('/user/group/remove', g)}>Remove</Button>}
                                </div>
                            ))}
                            {!person.groups.length && <div className={t.cardRow}><Flag>In no group: only baseline access</Flag></div>}
                            {canManage && joinable.length > 0 && (
                                <div className={t.cardRow}>
                                    <span className={t.cardRowText}>
                                        <Select value={addGroup} onChange={setAddGroup} placeholder="Choose a group"
                                            options={joinable.map(g => ({ label: g.name, value: g.name }))} />
                                    </span>
                                    <Button activeStyle="primary" disabled={!addGroup} onClick={() => change('/user/group/assign', addGroup)}>Add to group</Button>
                                </div>
                            )}
                        </div>
                    </div>
                    {status && <div className={t.notice} role="status">{status}</div>}
                </Section>
                <Section title="Account">
                    <div className={t.card}>
                        <div className={t.cardRows}>
                            <div className={t.cardRow}><span className={t.cardRowText}>Account created</span><span>{ago(person.created_at) || 'unknown'}</span></div>
                            <div className={t.cardRow}><span className={t.cardRowText}>Sign-ins here</span><span>{person.sign_ins}</span></div>
                            <div className={t.cardRow}>
                                <span className={t.cardRowText}>Direct access</span>
                                <span>{direct ? 'Yes: granted to them by name, shown as "direct access" above' : 'None'}</span>
                            </div>
                            {canManage && person.groups.length > 0 && (
                                <div className={t.cardRow}>
                                    <span className={t.cardRowText}>
                                        <span className={t.cardRowTitle}>Remove from site</span>
                                        <span className={`${t.cardRowNote} ${t.stack}`}>Leaves every group here and loses their own access. The account stays.</span>
                                    </span>
                                    <Button activeStyle="danger" onClick={() => setRemoving(person)}>Remove from site</Button>
                                </div>
                            )}
                        </div>
                    </div>
                </Section>
            </div>
            <ResetPasswordDialog person={resetting} onClose={() => setResetting(null)} />
            <SetPasswordDialog person={setting} onClose={() => setSetting(null)} />
            <RemovePersonDialog person={removing} onClose={() => setRemoving(null)} onDone={reload} />
        </div>
    )
}
