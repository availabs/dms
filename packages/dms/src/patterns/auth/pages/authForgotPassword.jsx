import React from "react";
import { Link } from "react-router";
import {ThemeContext} from "../../../ui/useTheme";
import {AuthContext} from "../context";

// Forgot password, in two steps (dms-server /password/reset and /password/reset/confirm):
//   1. your email: the server mails the account a code. Nothing changes, and the answer is the same
//      whether the email has an account or not.
//   2. the code and a new password: the password changes. You then sign in with it.
// Until 2026-12-10 step 1 replaced the password with a random one straight away, for any email typed.
// Task: planning/tasks/current/auth-password-reset-by-code.md (library planning).
export default function AuthForgotPassword () {
    const [fields, setFields] = React.useState({ email: '', code: '', password: '', again: '' });
    const [step, setStep] = React.useState('email');     // 'email' | 'code' | 'done'
    const [status, setStatus] = React.useState('');
    const [busy, setBusy] = React.useState(false);
    const { theme, UI } = React.useContext(ThemeContext);
    const { PROJECT_NAME, AuthAPI, baseUrl } = React.useContext(AuthContext);
    const { FieldSet, Button, Icon } = UI;

    const pages = theme?.auth?.authPages || {};
    const sectionGroupTheme = pages.sectionGroup?.default || {};
    const set = (key) => (e) => { setFields(f => ({ ...f, [key]: e.target.value })); };

    const call = async (path, body) => {
        setBusy(true);
        try {
            return await AuthAPI.callAuthServer(path, body);
        } catch {
            return { error: 'Cannot contact the authentication server.' };
        } finally {
            setBusy(false);
        }
    };

    const sendCode = async () => {
        const emailTheme = {
            ...(theme?.auth?.emailTheme || {}),
            logoUrl:    theme?.auth?.emailTheme?.logoUrl || theme?.logo?.img || '', // a theme's email logo beats the (possibly relative) site logo
            logoTitle:  theme?.logo?.title || PROJECT_NAME,
            siteOrigin: window.location.origin,
        };
        const res = await call(`/password/reset`, { email: fields.email, project_name: PROJECT_NAME, emailTheme });
        if (res.error) { setStatus(res.error); return; }
        setStatus(res.message);
        // no mail on this server: there is no code to enter, so stay on this step with the message
        if (res.emailSent !== false) setStep('code');
    };

    const choose = async () => {
        if (fields.password !== fields.again) { setStatus("The two passwords are not the same."); return; }
        const res = await call(`/password/reset/confirm`, { email: fields.email, code: fields.code, password: fields.password });
        if (res.error) { setStatus(res.error); return; }
        setStatus(res.message);
        setStep('done');
    };

    return (
        <div className={sectionGroupTheme.pageWrapper}>
            {sectionGroupTheme.iconMarkWrapper && (
              <span className={sectionGroupTheme.iconMarkWrapper}>
                <Icon icon="Tile" className={sectionGroupTheme.iconMark} />
              </span>
            )}
            <div className={sectionGroupTheme.pageTitle}>{step === 'code' ? 'Choose a new password' : 'Forgot password'}</div>

            {status ? <div className={pages.formStatus} role="status">{status}</div> : null}

            {step === 'email' && <>
                <FieldSet
                    components={[
                        { type:'Input', label: 'email', value: fields.email, onChange: set('email') },
                    ]}
                />
                <Button activeStyle='primaryBlock' disabled={busy || !fields.email.trim()} onClick={sendCode}>
                    <span className={sectionGroupTheme.actionText}>send me a code</span>
                </Button>
            </>}

            {step === 'code' && <>
                <FieldSet
                    components={[
                        { type:'Input', label: 'code from the email', value: fields.code, onChange: set('code') },
                        { type:'Input', input_type: 'password', label: 'new password (at least 10 characters)', value: fields.password, onChange: set('password') },
                        { type:'Input', input_type: 'password', label: 'new password again', value: fields.again, onChange: set('again') },
                    ]}
                />
                <Button activeStyle='primaryBlock' disabled={busy || !fields.code.trim() || fields.password.length < 10 || !fields.again} onClick={choose}>
                    <span className={sectionGroupTheme.actionText}>change password</span>
                </Button>
                <Button activeStyle='linkMeta' disabled={busy} onClick={() => { setStatus(''); setStep('email'); }}>Send another code</Button>
            </>}

            <Link to={`${baseUrl}/login`} className={pages.formLink}>{step === 'done' ? 'Sign in' : 'Back to sign in'}</Link>
        </div>
    )
}
