import React from "react";
import { Link, useNavigate, useLocation } from "react-router";
import { ThemeContext } from "../../../ui/useTheme";
import { AuthContext } from "../context";

// Browser-approval sign-in (dms-server /device/*, auth/handlers/device.js): a program such as the dms MCP
// server or `dms login` shows its user this page's address and a code. Signed in to this site, the user
// approves (the program then acts as them, with a session token like any sign-in) or denies.
// Task: planning/tasks/current/dms-mcp-server.md (library planning).
//
// The same page is the consent screen of an OAuth sign-in from a chat app's connector to /mcp
// (dms-server auth/oauth.js): /oauth/authorize sends the browser here with ?request=<id>. Approve or deny
// answers with the client's redirect address, which the page then opens: another site, so a full page load.
// Task: planning/tasks/current/agent-themes-from-chat.md (library planning), P5.
export default function AuthDevice () {
    const { theme, UI } = React.useContext(ThemeContext);
    const { user, AuthAPI, baseUrl } = React.useContext(AuthContext);
    const { FieldSet, Button, Icon } = UI;
    const navigate = useNavigate();
    const location = useLocation();
    const params = new URLSearchParams(location.search);
    const [code, setCode] = React.useState(params.get('code') || '');
    const oauthRequest = params.get('request');   // an OAuth sign-in (a chat app's connector)
    const [request, setRequest] = React.useState(null);   // { client_name, project, user_code, expires_in }
    const [status, setStatus] = React.useState('');
    const [done, setDone] = React.useState(false);
    const [busy, setBusy] = React.useState(false);

    const pages = theme?.auth?.authPages || {};
    const sectionGroupTheme = pages.sectionGroup?.default || {};

    // signed out: sign in first, then come back to this address with the code
    React.useEffect(() => {
        if (!user?.authed && !user?.isAuthenticating) {
            navigate(`${baseUrl}/login`, { state: { from: `${location.pathname}${location.search}` } });
        }
    }, [user?.authed, user?.isAuthenticating]);

    const call = async (path, body) => {
        setBusy(true);
        try {
            return await AuthAPI.callAuthServer(path, { ...body, token: user.token });
        } catch {
            return { error: 'Cannot contact the authentication server.' };
        } finally {
            setBusy(false);
        }
    };

    const look = async (value = code) => {
        if (oauthRequest) {
            const res = await call('/oauth/consent/show', { request: oauthRequest });
            if (res.error) { setStatus(res.error); setRequest(null); return; }
            setStatus('');
            setRequest({ ...res, oauth: true });
            return;
        }
        if (!value.trim()) return;
        const res = await call('/device/show', { user_code: value });
        if (res.error) { setStatus(res.error); setRequest(null); return; }
        setStatus('');
        setRequest(res);
    };

    // a code in the address: look it up once signed in
    React.useEffect(() => {
        if (user?.authed && !user?.isAuthenticating && user?.token && (code || oauthRequest) && !request) look(code);
    }, [user?.authed, user?.isAuthenticating, user?.token]);

    const answer = async (path) => {
        if (request.oauth) {
            const res = await call(path, { request: oauthRequest });
            if (res.error) { setStatus(res.error); return; }
            setDone(true);
            setStatus(path.endsWith('/approve') ? `Approved. Returning to ${request.redirect_host}…` : `Denied. Returning to ${request.redirect_host}…`);
            // the client's own address on another site: a full page load, not a route of this app
            window.location.assign(res.redirect_to);
            return;
        }
        const res = await call(path, { user_code: request.user_code });
        setStatus(res.error || (path === '/device/approve' ? 'Approved. You can close this tab.' : 'Denied.'));
        if (!res.error) setDone(true);
    };

    if (!user?.authed || user?.isAuthenticating) return <div className={sectionGroupTheme.pageWrapper}>Loading…</div>;

    return (
        <div className={sectionGroupTheme.pageWrapper}>
            {sectionGroupTheme.iconMarkWrapper && (
              <span className={sectionGroupTheme.iconMarkWrapper}>
                <Icon icon="Tile" className={sectionGroupTheme.iconMark} />
              </span>
            )}
            <div className={sectionGroupTheme.pageTitle}>{oauthRequest ? 'Connect an app' : 'Approve sign-in'}</div>

            {status ? <div className={pages.formStatus} role="status">{status}</div> : null}

            {!request && !done && !oauthRequest && <>
                <FieldSet
                    components={[
                        { type: 'Input', label: 'code', value: code, onChange: (e) => setCode(e.target.value) },
                    ]}
                />
                <Button activeStyle='primaryBlock' disabled={busy || !code.trim()} onClick={() => look()}>
                    <span className={sectionGroupTheme.actionText}>continue</span>
                </Button>
            </>}

            {request?.oauth && !done && <>
                <div className={pages.formStatus} data-testid="oauth-request">
                    <strong>{request.client_name}</strong> wants to work on {request.project} as {user.email}.
                    {' '}It returns to {request.redirect_host}.
                </div>
                <Button activeStyle='primaryBlock' disabled={busy} onClick={() => answer('/oauth/consent/approve')}>
                    <span className={sectionGroupTheme.actionText}>Approve</span>
                </Button>
                <Button activeStyle='linkMeta' disabled={busy} onClick={() => answer('/oauth/consent/deny')}>Deny</Button>
            </>}

            {request && !request.oauth && !done && <>
                <div className={pages.formStatus} data-testid="device-request">
                    <strong>{request.client_name}</strong> asks to act as {user.email} on {request.project}.
                    {' '}Code {request.user_code}.
                </div>
                <Button activeStyle='primaryBlock' disabled={busy} onClick={() => answer('/device/approve')}>
                    <span className={sectionGroupTheme.actionText}>Approve</span>
                </Button>
                <Button activeStyle='linkMeta' disabled={busy} onClick={() => answer('/device/deny')}>Deny</Button>
            </>}

            <Link to={`${baseUrl}/logout`} className={pages.formLink}>Not {user.email}? Sign out</Link>
        </div>
    )
}
