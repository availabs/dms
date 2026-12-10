import React from "react";
import {ThemeContext} from "../../../ui/useTheme";
import {AuthContext} from "../context";
import { callAuthServer, syncSessionCookie } from "../api";

const EMPTY_PASSWORDS = { current: '', password: '', confirm: '' };

// Change password, in place: the current password and a new one, saved by the auth server's
// /password/update (no email link; it sends a short "your password was changed" notice). The new
// password makes the old token invalid, so the token it returns replaces the old one everywhere the
// session keeps it: localStorage, the auth context, and the page host's session cookie.
// Task: src/dms/planning/tasks/completed/account-change-password-inline.md
export function ChangePassword({ a }) {
    const { theme, UI } = React.useContext(ThemeContext);
    const { user, setUser, AUTH_HOST, PROJECT_NAME } = React.useContext(AuthContext);
    const { Button, Input, FieldLabel, Icon } = UI;
    const [open, setOpen] = React.useState(false);
    const [fields, setFields] = React.useState(EMPTY_PASSWORDS);
    const [error, setError] = React.useState('');
    const [saving, setSaving] = React.useState(false);
    const [done, setDone] = React.useState(false);

    const set = (key) => (e) => { setFields(f => ({ ...f, [key]: e.target.value })); setError(''); };
    const mismatch = fields.confirm !== '' && fields.password !== fields.confirm;
    const ready = fields.current && fields.password && fields.password === fields.confirm && !saving;
    const close = () => { setOpen(false); setFields(EMPTY_PASSWORDS); setError(''); };

    const save = async () => {
        setSaving(true);
        const emailTheme = {
            ...(theme?.auth?.emailTheme || {}),
            logoUrl: theme?.auth?.emailTheme?.logoUrl || theme?.logo?.img || '',
            logoTitle: theme?.logo?.title || PROJECT_NAME,
            siteOrigin: window.location.origin,
        };
        try {
            const res = await callAuthServer(`${AUTH_HOST}/password/update`, {
                token: user.token, current: fields.current, password: fields.password, project: PROJECT_NAME, emailTheme,
            });
            if (res?.error || !res?.token) {
                setError(res?.error || 'Password not changed.');
                return;
            }
            try { window.localStorage.setItem('userToken', res.token); } catch { /* private window: the context still has it */ }
            setUser({ ...user, token: res.token });
            await syncSessionCookie(res.token);
            close();
            setDone(true);
        } catch {
            setError('Cannot contact the authentication server.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className={a.passwordRow}>
            <div className={a.passwordHead}>
                <div className={a.rowText}>
                    <p className={a.label}>Password</p>
                    {done && !open ? <p className={a.success}>Your password has been changed.</p> : null}
                </div>
                {!open ? (
                    <Button activeStyle="action" onClick={() => { setOpen(true); setDone(false); }}>
                        <Icon icon="Key" className={a.actionIcon} />
                        Change password
                    </Button>
                ) : null}
            </div>
            {open ? (
                <div className={a.passwordForm}>
                    <div className={a.passwordFields}>
                        <FieldLabel text="Current password" htmlFor="account-pw-current" />
                        <Input id="account-pw-current" type="password" autoComplete="current-password"
                               value={fields.current} onChange={set('current')} />
                        <FieldLabel text="New password" htmlFor="account-pw-new" />
                        <Input id="account-pw-new" type="password" autoComplete="new-password"
                               value={fields.password} onChange={set('password')} />
                        <FieldLabel text="Confirm new password" htmlFor="account-pw-confirm" />
                        <Input id="account-pw-confirm" type="password" autoComplete="new-password"
                               value={fields.confirm} onChange={set('confirm')} />
                    </div>
                    {mismatch || error ? <p className={a.error}>{error || "Passwords don't match."}</p> : null}
                    <div className={a.passwordActions}>
                        <Button activeStyle="action" onClick={close}>Cancel</Button>
                        <Button activeStyle="primary" disabled={!ready} onClick={save}>{saving ? 'Saving…' : 'Save'}</Button>
                    </div>
                </div>
            ) : null}
        </div>
    );
}

// Sign out of every other device: the auth server bumps the user's session version, so every token they hold
// stops working, and returns a fresh one for this device (kept like a changed password's).
// Task: src/dms/planning/tasks/current/auth-sessions-renew-on-use.md
export function SignOutOtherDevices({ a }) {
    const { UI } = React.useContext(ThemeContext);
    const { user, setUser, AuthAPI } = React.useContext(AuthContext);
    const { Button, Icon } = UI;
    const [confirming, setConfirming] = React.useState(false);
    const [saving, setSaving] = React.useState(false);
    const [error, setError] = React.useState('');
    const [done, setDone] = React.useState(false);

    const signOut = async () => {
        setSaving(true);
        setError('');
        try {
            const res = await AuthAPI.signOutEverywhere();
            setUser({ ...user, token: res.token });
            setConfirming(false);
            setDone(true);
        } catch (e) {
            setError(e?.message === 'There was a network problem.' ? 'Cannot contact the authentication server.' : (e?.message || 'Not signed out.'));
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className={a.row}>
            <div className={a.rowText}>
                <p className={a.label}>Other devices</p>
                {done ? <p className={a.success}>Signed out on every other device.</p>
                      : <p className={a.hint}>Browsers and phones where you're signed in</p>}
                {error ? <p className={a.error}>{error}</p> : null}
            </div>
            {confirming ? (
                <>
                    <Button activeStyle="action" onClick={() => setConfirming(false)}>Cancel</Button>
                    <Button activeStyle="primary" disabled={saving} onClick={signOut}>{saving ? 'Signing out…' : 'Confirm sign out'}</Button>
                </>
            ) : (
                <Button activeStyle="action" onClick={() => { setConfirming(true); setDone(false); }}>
                    <Icon icon="Logout" className={a.actionIcon} />
                    Sign out other devices
                </Button>
            )}
        </div>
    );
}
