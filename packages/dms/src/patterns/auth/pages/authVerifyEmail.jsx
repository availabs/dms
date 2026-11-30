import React from "react";
import { Link, useSearchParams } from "react-router";
import { ThemeContext } from "../../../ui/useTheme";
import { AuthContext } from "../context";

// "Confirm your email": where the new tenant's welcome email links (dms-server routes/tenants/welcome.js,
// tenant-signup-production-readiness.md). Sends the link's token to POST /tenants/verify, which marks the
// tenant row email_verified. Runs on load from the page, not from the link itself, so an email scanner that
// prefetches links doesn't confirm on the person's behalf.
export default function AuthVerifyEmail() {
    const { theme, UI } = React.useContext(ThemeContext);
    const { AUTH_HOST, baseUrl } = React.useContext(AuthContext);
    const { Icon } = UI;
    const [params] = useSearchParams();
    const token = params.get('token');
    const [state, setState] = React.useState({ status: token ? 'checking' : 'error', message: token ? '' : 'This link is not valid.' });
    const t = theme?.auth?.authPages?.sectionGroup?.default || {};

    React.useEffect(() => {
        if (!token) return;
        let ignore = false;
        fetch(`${AUTH_HOST}/tenants/verify`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token }),
        })
            .then(r => r.json().catch(() => ({})))
            .then(res => {
                if (ignore) return;
                if (res?.confirmed) setState({ status: 'done', message: res.already ? 'Your email was already confirmed.' : 'Your email is confirmed.' });
                else setState({ status: 'error', message: res?.error || 'This link is not valid.' });
            })
            .catch(() => { if (!ignore) setState({ status: 'error', message: 'Cannot contact the server. Try the link again.' }); });
        return () => { ignore = true; };
    }, [token, AUTH_HOST]);

    return (
        <div className={t.pageWrapper}>
            {t.iconMarkWrapper && (
                <span className={t.iconMarkWrapper}>
                    <Icon icon="Tile" className={t.iconMark} />
                </span>
            )}
            <div className={t.pageTitle}>Confirm your email</div>
            <div className={state.status === 'error' ? t.status : t.subtitle}>
                {state.status === 'checking' ? 'Confirming…' : state.message}
            </div>
            {state.status !== 'checking' ? (
                <Link to={`${baseUrl}/login`} className={t.actionText}>Sign in</Link>
            ) : null}
        </div>
    );
}
