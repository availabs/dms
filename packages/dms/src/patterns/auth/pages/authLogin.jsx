import React, {useState} from "react";
import {useNavigate, useLocation, Link} from "react-router";
import {ThemeContext} from "../../../ui/useTheme";
import {AuthContext} from "../context";
import {analyticsSession, callAuthServer, syncSessionCookie} from "../api";


export default function AuthLogin ({ disableSignup, ...props }) {
    const navigate = useNavigate();
    const location = useLocation();
    const [credentials, setCredentials] = React.useState({email: '', password: ''});
    const [error, setError] = useState('');
    const { theme, UI } = React.useContext(ThemeContext);
    const { baseUrl, setUser, PROJECT_NAME, AuthAPI, defaultRedirectUrl } = React.useContext(AuthContext);
    const { FieldSet, Button, Icon } = UI;
    // A server-rendered form can be typed into before it hydrates: the fields then hold text that state
    // doesn't, and the first re-render would wipe it. On hydration, state takes what the fields hold; until
    // then, sign in is disabled, which also stops Enter from submitting the form natively.
    const formRef = React.useRef(null);
    const [hydrated, setHydrated] = useState(false);
    React.useEffect(() => {
        const fields = formRef.current?.elements;
        setCredentials(c => ({
            email: c.email || fields?.email?.value || '',
            password: c.password || fields?.password?.value || '',
        }));
        setHydrated(true);
    }, []);

    const submit = React.useCallback(e => {
        e.preventDefault();
        e.stopPropagation();
        AuthAPI.callAuthServer(`/login`, { ...credentials, project: PROJECT_NAME, analytics_session: analyticsSession() })
            .then(res => {
                if (res.error) {
                    setError(res.error);
                    console.error('Error', res.error);
                } else {
                    if (window.localStorage) {
                        window.localStorage.setItem('userToken', res?.user?.token);
                    }
                    setUser({ ...res.user, groups: [...(res.user.groups || []), 'public'], authed: true, isAuthenticating: false })
                    // the page host's session cookie, before the next document load can ask for a page
                    syncSessionCookie(res?.user?.token).then(() =>
                        navigate(location?.state?.from || defaultRedirectUrl, { replace: true }));
                }
            })
            .catch(error => {
                console.error('Cannot contact authentication server.', error);
            });
    }, [AuthAPI, credentials, PROJECT_NAME, setUser, navigate]);

    const t = theme?.auth?.authPages?.sectionGroup?.default || {};
    const sectionGroupTheme = t;
    return (
        <form ref={formRef} onSubmit={ submit } className={t.formWrapper}>
            <div className={t.pageWrapper}>
                {/* Brand line — renders only when the theme provides `brandWrapper` (BC:
                    themes without it render nothing here, exactly as before). */}
                {t.brandWrapper && (
                  <div className={t.brandWrapper}>
                    {t.brandMarkText && <span className={t.brandMark}>{t.brandMarkText}</span>}
                    {t.brandNameText && <span className={t.brandName}>{t.brandNameText}</span>}
                  </div>
                )}

                {/* Icon mark — renders only when the theme sets `iconMarkWrapper`
                    (BC: themes without it render nothing here, exactly as before). */}
                {t.iconMarkWrapper && (
                  <span className={t.iconMarkWrapper}>
                    <Icon icon="Tile" className={t.iconMark} />
                  </span>
                )}

                {/* Title block. When the theme sets `headingText` it renders the
                    kicker + headline (+ accent) + subtitle; otherwise it falls back to the
                    original single `pageTitle` "Sign in" (BC). */}
                {t.headingText ? (
                  <div className={t.headingBlock}>
                    {t.kickerText && <span className={t.kicker}>{t.kickerText}</span>}
                    <h1 className={t.heading}>
                      {t.headingText}
                      {t.headingAccentText && <span className={t.headingAccent}>{t.headingAccentText}</span>}
                    </h1>
                    {t.subtitleText && <p className={t.subtitle}>{t.subtitleText}</p>}
                  </div>
                ) : (
                  <div className={t.pageTitle}>Sign in</div>
                )}
                <FieldSet
                    components={[
                        {
                            type:'Input',
                            label: 'email',
                            name: 'email',
                            autoComplete: 'username',
                            value: credentials.email,
                            onChange: (e) => {
                                setCredentials({...credentials, email: e.target.value})
                            }
                        },{
                            type:'Input',
                            input_type: 'password',
                            label: 'password',
                            name: 'password',
                            autoComplete: 'current-password',
                            value: credentials.password,
                            // Forgot link sits inline on the password label row (better tab
                            // order than a link between the password field and Sign in).
                            labelAccessory: (
                                <Link to={`${baseUrl}/password/forgot`} className={t.forgotPasswordText}>forgot?</Link>
                            ),
                            onChange: (e) => {
                                setCredentials({...credentials, password: e.target.value})
                            }
                        },
                    ]}
                />

                {
                    error ? <div className={t.error ?? 'text-red-500 bg-red-50 rounded-md px-2 py-1'}>{error}</div> : null
                }
                <Button
                    buttonType="submit"
                    activeStyle='primaryBlock'
                    disabled={!hydrated}
                >
                    <span className={sectionGroupTheme.actionText}>sign in</span>
                </Button>

                {/* Optional "or" divider + SSO button — render only when the theme opts in
                    via `divider` / `ssoButton` (an on/off flag; the button's look is UI.Button 'actionFull'). SSO has no provider wired yet, so clicking
                    surfaces a friendly notice rather than failing silently. */}
                {t.divider && (
                  <div className={t.divider}>{t.dividerText || 'or'}</div>
                )}
                {t.ssoButton && (
                  <Button activeStyle='actionFull'
                          onClick={() => setError('Single sign-on is not available yet.')}>
                    {t.ssoMarkText && <span className={t.ssoMark}>{t.ssoMarkText}</span>}
                    {t.ssoButtonText || 'Continue with SSO'}
                  </Button>
                )}

                {!disableSignup && (
                  <div className={sectionGroupTheme.prompt}>
                    Don't have an account?
                    <span className={sectionGroupTheme.forgotPasswordText}><Link to={`${baseUrl}/signup`}>sign up</Link></span>
                  </div>
                )}

                {/* Optional trailing utility row (e.g. "browse without account" /
                    "request access") — render only when the theme provides links. */}
                {Array.isArray(t.utilityLinks) && t.utilityLinks.length > 0 && (
                  <div className={t.utilityWrapper}>
                    {t.utilityLinks.map((l, i) => (
                      <Link key={i} to={l.to || '#'} className={t.utilityLink}>{l.text}</Link>
                    ))}
                  </div>
                )}

            </div>
        </form>
    )
}
