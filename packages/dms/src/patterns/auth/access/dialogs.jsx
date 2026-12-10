import React from 'react'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { AuthContext } from '../context'
import { callAuthServer } from '../api'
import { accessTheme } from './access.theme'
import { useAccess } from './AccessContext'
import { plural } from './format'

// The frame every dialog here shares: a title, a close button, a body.
export function Dialog({ title, open, onClose, children }) {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { Modal, Button, Icon } = UI
    return (
        <Modal open={open} setOpen={(v) => { if (!v) onClose() }}>
            <div className={t.modalHeader}>
                <div className={t.modalTitle}>{title}</div>
                <Button activeStyle="iconRow" aria-label="Close" onClick={onClose}><Icon icon="XMark" /></Button>
            </div>
            <div className={t.modalBody}>{children}</div>
        </Modal>
    )
}

// Add a person by email: the server creates the account if there is none, adds them to the site's
// public group and emails them a link (dms-server /signup/assign/group).
export function AddPersonDialog({ open, onClose, onDone }) {
    const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { Input, Button } = UI
    const { user, AUTH_HOST, PROJECT_NAME } = React.useContext(AuthContext)
    const { emailTheme, authBase } = useAccess()
    const [email, setEmail] = React.useState('')
    const [status, setStatus] = React.useState('')
    React.useEffect(() => { if (open) { setEmail(''); setStatus('') } }, [open])
    const add = async () => {
        setStatus('Adding…')
        const res = await callAuthServer(`${AUTH_HOST}/signup/assign/group`, {
            token: user.token, email, url: `${window.location.origin}${authBase}/login`, project: PROJECT_NAME,
            emailTheme: { ...emailTheme, logoTitle: emailTheme.logoTitle || PROJECT_NAME, siteOrigin: window.location.origin },
        }).catch(() => ({ error: 'Cannot contact the authentication server.' }))
        if (res.error) { setStatus(res.error); return }
        await onDone()
        onClose()
    }
    return (
        <Dialog title="Add a person" open={open} onClose={onClose}>
            <div>They get an email with a link to sign in. Add them to a group afterwards to give them more than everyone has.</div>
            <div className={t.modalRow}>
                <Input type="text" value={email} onChange={e => setEmail(e.target.value)} placeholder="Email address" aria-label="Email address" />
                <Button activeStyle="primary" disabled={!email.trim() || status === 'Adding…'} onClick={add}>Add person</Button>
            </div>
            {status && <div role="status">{status}</div>}
        </Dialog>
    )
}

export function ResetPasswordDialog({ person, onClose }) {
    const { UI } = React.useContext(ThemeContext) || {}
    const { Button } = UI
    const { AUTH_HOST, PROJECT_NAME } = React.useContext(AuthContext)
    const { emailTheme, authBase } = useAccess()
    const [status, setStatus] = React.useState('')
    React.useEffect(() => { setStatus('') }, [person?.email])
    const send = async () => {
        setStatus('Sending…')
        const res = await callAuthServer(`${AUTH_HOST}/password/reset`, {
            project_name: PROJECT_NAME, email: person.email, host: `${window.location.host}`,
            url: `${window.location.origin}${authBase}/login`,
            emailTheme: { ...emailTheme, logoTitle: emailTheme.logoTitle || PROJECT_NAME, siteOrigin: window.location.origin },
        }).catch(() => ({ error: 'Cannot contact the authentication server.' }))
        setStatus(res.error || res.message || 'Sent.')
    }
    return (
        <Dialog title="Reset password" open={!!person} onClose={onClose}>
            <div>Email {person?.email} a link to choose a new password?</div>
            <div><Button activeStyle="primary" disabled={status === 'Sending…'} onClick={send}>Send reset email</Button></div>
            {status && <div role="status">{status}</div>}
        </Dialog>
    )
}

// A destructive action with a preview. The preview is its own read-only route (`…/plan`), never a flag
// on the route that writes (dms-server CLAUDE.md); a server without it 404s, the dialog says so and the
// action stays available. The plan informs, it never gates.
//   planPath / applyPath   auth routes
//   body                   what both are sent
//   describe(plan)         node: what the plan says
//   fallback               node: what to say when there is no plan
export function PlanDialog({ title, question, confirm, open, onClose, onDone, planPath, applyPath, body, describe, fallback }) {
    const { UI } = React.useContext(ThemeContext) || {}
    const { Button } = UI
    const { AUTH_HOST } = React.useContext(AuthContext)
    const [plan, setPlan] = React.useState(null)
    const [planError, setPlanError] = React.useState('')
    const [status, setStatus] = React.useState('')
    const key = open ? JSON.stringify(body) : null
    React.useEffect(() => {
        if (!key) return undefined
        let live = true
        setPlan(null); setPlanError(''); setStatus('')
        callAuthServer(`${AUTH_HOST}${planPath}`, body)
            .catch(() => ({ error: "This server can't preview the removal." }))
            .then(res => { if (live) { if (res.error) setPlanError(res.error); else setPlan(res) } })
        return () => { live = false }
    }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
    const apply = async () => {
        setStatus('Working…')
        const res = await callAuthServer(`${AUTH_HOST}${applyPath}`, body).catch(() => ({ error: 'Cannot contact the authentication server.' }))
        if (res.error) { setStatus(res.error); return }
        await onDone(res)
        onClose()
    }
    return (
        <Dialog title={title} open={open} onClose={onClose}>
            <div>{question}</div>
            {!plan && !planError && <div role="status">Checking what this removes…</div>}
            {planError && <div>{planError}</div>}
            {planError && !plan && fallback}
            {plan && describe(plan)}
            {status && <div role="status">{status}</div>}
            <div><Button activeStyle="dangerSolid" disabled={status === 'Working…'} onClick={apply}>{confirm}</Button></div>
        </Dialog>
    )
}

// Rows a removal could not rewrite, named so someone can fix them by hand.
export function SkippedGrants({ skipped = [] }) {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    if (!skipped.length) return null
    return (
        <div className={t.modalWarning}>
            These rows name them in access settings that aren&apos;t in the expected format, so they are left unchanged. Fix each in its own access settings:
            <ul className={t.modalList}>{skipped.map(s => <li key={s.id}>{s.type} #{s.id}: {s.reason}</li>)}</ul>
        </div>
    )
}

export function RemovePersonDialog({ person, onClose, onDone }) {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { user, PROJECT_NAME } = React.useContext(AuthContext)
    return (
        <PlanDialog title="Remove from site" confirm="Remove from site" open={!!person} onClose={onClose} onDone={onDone}
            question={`Remove ${person?.email} from ${PROJECT_NAME}? Their account stays.`}
            planPath="/user/project/remove/plan" applyPath="/user/project/remove"
            body={{ token: user.token, user_email: person?.email, project: PROJECT_NAME }}
            fallback={<div>They leave this site&apos;s groups (shared groups too, so they lose that access on other sites), and their own access on this site&apos;s patterns, pages and sources is removed.</div>}
            describe={(plan) => <>
                <div>Groups they leave: {plan.groups.join(', ')}</div>
                {plan.sharedGroups.length > 0 && (
                    <div className={t.modalWarning}>
                        These groups are shared with other sites, so they lose that access too:
                        <ul className={t.modalList}>{plan.sharedGroups.map(s => <li key={s.group}>{s.group}: {s.otherProjects.join(', ')}</li>)}</ul>
                    </div>
                )}
                {plan.siteGrants.length > 0 && <div>Their own access on {plural(plan.siteGrants.length, 'pattern, page or source', 'patterns, pages or sources')} here is removed.</div>}
                <SkippedGrants skipped={plan.skippedGrants} />
            </>} />
    )
}

export function RemoveGroupDialog({ group, onClose, onDone }) {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { user, PROJECT_NAME } = React.useContext(AuthContext)
    return (
        <PlanDialog title="Remove group from site" confirm="Remove group" open={!!group} onClose={onClose} onDone={onDone}
            question={`Remove ${group?.name} from ${PROJECT_NAME}?`}
            planPath="/group/delete/plan" applyPath="/group/delete"
            body={{ token: user.token, name: group?.name, project: PROJECT_NAME }}
            fallback={<div>Its people lose the access it gives here, and its access on this site&apos;s patterns, pages and sources is removed. If no other site uses it, the group is deleted.</div>}
            describe={(plan) => <>
                {plan.members > 0 && <div>Its {plural(plan.members, 'person', 'people')} lose the access it gives here.</div>}
                {plan.siteGrants?.length > 0 && <div>Its access on {plural(plan.siteGrants.length, 'pattern, page or source', 'patterns, pages or sources')} here is removed.</div>}
                {plan.otherProjects?.length > 0 && <div>It stays on {plan.otherProjects.join(', ')}, with its people.</div>}
                {plan.deletes && <div>No other site uses it, so the group is deleted.</div>}
                {plan.projects?.length > 0 && <div className={t.modalWarning}>It is removed from: {plan.projects.join(', ')}.</div>}
                <SkippedGrants skipped={plan.skippedGrants} />
            </>} />
    )
}

// "Disable account": for now, remove the person from every group on every site (owner 2026-12-10).
// It does not stop them signing in, and the dialog says so.
export function DisableAccountDialog({ person, onClose, onDone }) {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const { user } = React.useContext(AuthContext)
    return (
        <PlanDialog title="Disable account" confirm="Remove from every group" open={!!person} onClose={onClose} onDone={onDone}
            question={`Remove ${person?.email} from every group on every site?`}
            planPath="/user/disable/plan" applyPath="/user/disable"
            body={{ token: user.token, user_email: person?.email }}
            fallback={<div>They leave every group on every site, and their own access on each site is removed.</div>}
            describe={(plan) => <>
                {!plan.groups.length && <div>They are in no group, so there is nothing to remove.</div>}
                {plan.sites.length > 0 && (
                    <ul className={t.modalList}>
                        {plan.sites.map(s => (
                            <li key={s.project}>
                                {s.project}: leaves {s.groups.join(', ')}
                                {s.siteGrants.length > 0 ? `; their own access on ${plural(s.siteGrants.length, 'row')} is removed` : ''}
                            </li>
                        ))}
                    </ul>
                )}
                {plan.sites.flatMap(s => s.skippedGrants || []).length > 0 && <SkippedGrants skipped={plan.sites.flatMap(s => s.skippedGrants || [])} />}
                <div className={t.modalWarning}>This does not stop them signing in. Their account stays, and they keep what everyone signed in is given.</div>
            </>} />
    )
}
