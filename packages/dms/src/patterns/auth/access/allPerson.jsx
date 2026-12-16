import React from 'react'
import { useNavigate } from 'react-router'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { AuthContext } from '../context'
import { callAuthServer } from '../api'
import { accessTheme } from './access.theme'
import { useAccess } from './AccessContext'
import { PageHeader, Section, Tags, Flag } from './parts'
import { Dialog, DisableAccountDialog, SetPasswordDialog } from './dialogs'
import { usePlatformRead } from './usePlatformRead'
import { ago, plural } from './format'

// One account across every site: where it is, its groups there, and the two things only the platform
// group can do to it.
// `params` comes from the route (dms-manager matches the child path itself; React Router's own
// useParams only has the raw remainder under '*').
export default function AllPerson({ params = {} }) {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { Button, Select } = UI
    const { user, AUTH_HOST } = React.useContext(AuthContext)
    const { paths, isPlatform, app } = useAccess()
    const navigate = useNavigate()
    const { data, error, reload } = usePlatformRead('/access/all/people', {}, isPlatform)
    const { data: groupData } = usePlatformRead('/access/all/groups', {}, isPlatform)
    const [site, setSite] = React.useState('')
    const [group, setGroup] = React.useState('')
    const [status, setStatus] = React.useState('')
    const [disabling, setDisabling] = React.useState(null)
    const [deleting, setDeleting] = React.useState(false)
    const [setting, setSetting] = React.useState(null)

    if (!isPlatform) return <div className={t.notice}>You need All Sites access to see every site.</div>
    if (error) return <div className={t.error} role="alert">{error}</div>
    if (!data) return <div className={t.loading}>Loading…</div>
    let email = params.email || ''
    try { email = decodeURIComponent(email) } catch { /* already plain */ }
    const person = data.people.find(p => p.email === email)
    if (!person) {
        return <div className={t.pageNarrow}><PageHeader title="No such account" back={{ to: paths.allPeople, label: 'All people' }} subtitle="No account has that email. It may have been deleted." /></div>
    }
    const groups = groupData?.groups || []
    const sites = [...new Set(groups.flatMap(g => g.projects))].sort()
    const onSite = site ? groups.filter(g => g.projects.includes(site) && !(person.sites.find(s => s.project === site)?.groups || []).includes(g.name)) : []
    const groupCount = new Set([...person.sites.flatMap(s => s.groups), ...person.loose_groups]).size

    const add = async () => {
        setStatus('Adding…')
        // judged by the site the group is on, so it is named as the request's site
        const res = await callAuthServer(`${AUTH_HOST}/user/group/assign`, { token: user.token, user_email: person.email, group_name: group, app: site, project: site })
            .catch(() => ({ error: 'Cannot contact the authentication server.' }))
        setStatus(res.error || '')
        if (!res.error) { setGroup(''); await reload() }
    }
    const remove = async () => {
        setStatus('Deleting…')
        const res = await callAuthServer(`${AUTH_HOST}/user/delete`, { token: user.token, user_email: person.email })
            .catch(() => ({ error: 'Cannot contact the authentication server.' }))
        if (res.error) { setStatus(res.error); return }
        navigate(paths.allPeople)
    }

    return (
        <div className={t.page}>
            <PageHeader title={person.email} back={{ to: paths.allPeople, label: 'All people' }}
                subtitle={`On ${plural(person.sites.length, 'site')} · in ${plural(groupCount, 'group')} · account made ${ago(person.created_at) || 'at an unknown time'}`} />

            <Section title="Sites">
                <div className={t.card}>
                    <div className={t.cardRows}>
                        {person.sites.map(s => (
                            <div key={s.project} className={t.cardRow}>
                                <span className={t.cardRowText}>
                                    <span className={`${t.cardRowTitle} ${t.stack}`}>{s.project}{s.project === app ? ' (this site)' : ''}</span>
                                    <span className={`${t.cardRowNote} ${t.stack}`}>
                                        {s.last_login ? `last signed in ${ago(s.last_login)}, ${plural(s.sign_ins, 'sign-in')}` : 'never signed in there'}
                                        {s.request && s.request !== 'accepted' ? ` · request ${s.request}` : ''}
                                    </span>
                                </span>
                                <Tags items={s.groups} empty={<Flag>In no group there</Flag>} />
                            </div>
                        ))}
                        {!person.sites.length && <div className={t.cardRow}><Flag>On no site: no group anywhere, never signed in, no request</Flag></div>}
                        {person.loose_groups.length > 0 && (
                            <div className={t.cardRow}>
                                <span className={t.cardRowText}><span className={t.cardRowTitle}>Groups on no site</span></span>
                                <Tags items={person.loose_groups} />
                            </div>
                        )}
                    </div>
                </div>
                <div className={t.sectionNote}>What they can do on a site is on that site&apos;s own Access pages; nothing here reads another site&apos;s content.</div>
            </Section>

            <Section title="Add to a group on a site">
                <div className={t.card}>
                    <div className={t.cardRow}>
                        <span className={t.cardRowText}><Select value={site} onChange={(v) => { setSite(v); setGroup('') }} placeholder="Choose a site" options={sites.map(s => ({ label: s, value: s }))} /></span>
                        <span className={t.cardRowText}><Select value={group} onChange={setGroup} placeholder={site ? 'Choose a group' : 'Choose a site first'} options={onSite.map(g => ({ label: g.name, value: g.name }))} /></span>
                        <Button activeStyle="primary" disabled={!site || !group || status === 'Adding…'} onClick={add}>Add to group</Button>
                    </div>
                </div>
                {status && <div className={t.notice} role="status">{status}</div>}
            </Section>

            <Section title="Account">
                <div className={t.card}>
                    <div className={t.cardRows}>
                        {person.email !== user?.email && (
                            <div className={t.cardRow}>
                                <span className={t.cardRowText}>
                                    <span className={`${t.cardRowTitle} ${t.stack}`}>Set password</span>
                                    <span className={`${t.cardRowNote} ${t.stack}`}>Choose a password for them. They are signed out everywhere, and you tell them the password.</span>
                                </span>
                                <Button activeStyle="action" onClick={() => setSetting(person)}>Set password</Button>
                            </div>
                        )}
                        <div className={t.cardRow}>
                            <span className={t.cardRowText}>
                                <span className={`${t.cardRowTitle} ${t.stack}`}>Disable account</span>
                                <span className={`${t.cardRowNote} ${t.stack}`}>Removes them from every group on every site. It does not stop them signing in.</span>
                            </span>
                            <Button activeStyle="danger" disabled={!groupCount} onClick={() => setDisabling(person)}>Disable account</Button>
                        </div>
                        <div className={t.cardRow}>
                            <span className={t.cardRowText}>
                                <span className={`${t.cardRowTitle} ${t.stack}`}>Delete account</span>
                                <span className={`${t.cardRowNote} ${t.stack}`}>The account is gone and they can no longer sign in anywhere. This cannot be undone.</span>
                            </span>
                            <Button activeStyle="dangerSolid" onClick={() => { setStatus(''); setDeleting(true) }}>Delete account</Button>
                        </div>
                    </div>
                </div>
            </Section>

            <SetPasswordDialog person={setting} onClose={() => setSetting(null)} path="/password/force" />
            <DisableAccountDialog person={disabling} onClose={() => setDisabling(null)} onDone={reload} />
            <Dialog title="Delete account" open={deleting} onClose={() => setDeleting(false)}>
                <div>Delete {person.email}? They can no longer sign in to any site, and this cannot be undone.</div>
                {status && <div role="status">{status}</div>}
                <div><Button activeStyle="dangerSolid" disabled={status === 'Deleting…'} onClick={remove}>Delete account</Button></div>
            </Dialog>
        </div>
    )
}
