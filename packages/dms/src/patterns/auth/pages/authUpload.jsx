import React from "react";
import { Link, useNavigate, useLocation } from "react-router";
import { ThemeContext } from "../../../ui/useTheme";
import { AuthContext } from "../context";

// Upload files for an agent (dms-server src/file_intake; library task agent-design-systems-full-method.md, P7).
// An agent in a chat app can't pass the person's files to a tool, so it asks the server for an upload link
// (`upload_link`) and shows it. The link opens this page with ?link=<signed link>: signed in to this site as the
// account that asked, the person drops logos, photos or font files, and each is written into the static app or
// theme draft the link names, as their own write. The server judges everything (who, until when, what kind of
// file); this page only shows what it says.
export default function AuthUpload ({ API_HOST = '' }) {
    const { theme, UI } = React.useContext(ThemeContext);
    const { user, baseUrl } = React.useContext(AuthContext);
    const { FileInput, Icon } = UI;
    const navigate = useNavigate();
    const location = useLocation();
    const link = new URLSearchParams(location.search).get('link') || '';
    const [info, setInfo] = React.useState(null);      // { target: { kind, name }, note, max_bytes, accepts, expires_at }
    const [status, setStatus] = React.useState('');
    const [sent, setSent] = React.useState([]);        // [{ name, path?, error? }]
    const [busy, setBusy] = React.useState(false);

    const pages = theme?.auth?.authPages || {};
    const sectionGroupTheme = pages.sectionGroup?.default || {};
    const base = `${API_HOST}/_dms/files/uploads/${encodeURIComponent(link)}`;
    const headers = user?.token ? { Authorization: user.token } : {};

    // signed out: sign in first, then come back to this address
    React.useEffect(() => {
        if (!user?.authed && !user?.isAuthenticating) {
            navigate(`${baseUrl}/login`, { state: { from: `${location.pathname}${location.search}` } });
        }
    }, [user?.authed, user?.isAuthenticating]);

    React.useEffect(() => {
        if (!user?.authed || user?.isAuthenticating || !user?.token) return;
        if (!link) { setStatus('No upload link in the address.'); return; }
        let live = true;
        fetch(base, { headers })
            .then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) }))
            .then(({ ok, body }) => { if (!live) return; if (ok) { setInfo(body); setStatus(''); } else setStatus(body.error || 'This link does not work.'); })
            .catch(() => live && setStatus('Cannot reach the server.'));
        return () => { live = false; };
    }, [user?.authed, user?.isAuthenticating, user?.token, link]);

    const upload = async (files) => {
        if (!files.length) return;
        setBusy(true);
        for (const file of files) {
            let entry;
            try {
                const res = await fetch(`${base}?name=${encodeURIComponent(file.name)}`, {
                    method: 'POST',
                    headers: { ...headers, 'Content-Type': 'application/octet-stream' },
                    body: file,
                });
                const body = await res.json().catch(() => ({}));
                entry = res.ok
                    ? { name: file.name, path: body.files?.[0]?.path || file.name }
                    : { name: file.name, error: body.error || `Refused (${res.status}).` };
            } catch {
                entry = { name: file.name, error: 'Cannot reach the server.' };
            }
            setSent((list) => [...list, entry]);
        }
        setBusy(false);
    };

    if (!user?.authed || user?.isAuthenticating) return <div className={sectionGroupTheme.pageWrapper}>Loading…</div>;

    const mb = info ? Math.round((info.max_bytes / 1048576) * 10) / 10 : 0;
    const kinds = info?.accepts ? info.accepts.join(', ') : '';
    const into = info ? (info.target.kind === 'theme_draft' ? `Theme ${info.target.name}` : info.target.name) : '';

    return (
        <div className={sectionGroupTheme.pageWrapper}>
            {sectionGroupTheme.iconMarkWrapper && (
              <span className={sectionGroupTheme.iconMarkWrapper}>
                <Icon icon="Upload" className={sectionGroupTheme.iconMark} />
              </span>
            )}
            <div className={sectionGroupTheme.pageTitle}>Upload files</div>

            {status ? <div className={pages.formStatus} role="status">{status}</div> : null}

            {info && <>
                <div className={pages.formStatus} data-testid="upload-target">
                    To {into}{info.note ? ` · ${info.note}` : ''}
                </div>
                <FileInput dropzone multiple loading={busy} accept={info.accepts.map((e) => `.${e}`).join(',')}
                           hint={`${kinds} · up to ${mb} MB each`} onChange={upload} />
                {sent.length ? (
                    <ul className={pages.uploadList} data-testid="upload-list">
                        {sent.map((s, i) => (
                            <li key={i} className={s.error ? pages.uploadItemFailed : pages.uploadItem}>
                                {s.error ? `${s.name}: ${s.error}` : `${s.path} · added`}
                            </li>
                        ))}
                    </ul>
                ) : null}
                {sent.some((s) => !s.error) ? <div className={pages.formStatus}>Done? Tell your agent.</div> : null}
            </>}

            <Link to={`${baseUrl}/logout`} className={pages.formLink}>Not {user.email}? Sign out</Link>
        </div>
    )
}
