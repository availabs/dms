import React from "react";
import { Link, useNavigate } from "react-router";
import { useFalcor } from "@availabs/avl-falcor";
import { ThemeContext } from "../../../ui/useTheme";
import { AuthContext } from "../context";
import { callAuthServer } from "../api";
import { nameToSlug, getInstance } from "../../../utils/type-utils";
import { provisionTemplatePatterns, createCorePatterns } from "../../../utils/tenantProvisioning";
import SiteTemplatePicker from "../../admin/pages/SiteTemplatePicker";
import { hostTenant, getRootDomain } from '../../../utils/hostResolver';
import { falcorGraph } from "@availabs/avl-falcor";
import { sendTokenWith } from '../../../utils/requestScope';

// A hand copy of dms-server's list (routes/tenants/signup.js RESERVED_SUBDOMAINS), for an early message: the
// server's is the rule. Keep the two in step.
const RESERVED_SUBDOMAINS = [
    'www', 'api', 'admin', 'mail', 'smtp', 'ftp', 'dev', 'staging', 'test', 'app', 'portal',
    'auth', 'login', 'logout', 'signup', 'signin', 'register', 'account', 'accounts', 'profile', 'oauth', 'sso',
    'docs', 'doc', 'status', 'support', 'help', 'billing', 'pay', 'payments', 'static', 'assets', 'cdn', 'media',
    'files', 'uploads', 'blog', 'news', 'email', 'imap', 'pop', 'pop3', 'mx', 'ns', 'ns1', 'ns2', 'dns',
    'root', 'hub', 'dms', 'graph', 'mcp', 'apps', 'usercontent', 'content', 'preview', 'sandbox', 'demo',
    'dashboard', 'console', 'system', 'security', 'abuse', 'postmaster', 'webmaster', 'hostmaster', 'info',
    'localhost', 'internal', 'prod', 'production', 'beta', 'alpha', 'tenant', 'tenants', 'site', 'sites',
];
// the server's rule too (dms-server auth/utils/accounts.js MIN_PASSWORD_LENGTH)
const MIN_PASSWORD_LENGTH = 10;
const SUBDOMAIN_RE = /^[a-z0-9][a-z0-9_-]{1,61}[a-z0-9]$/;

function validateSubdomain(slug) {
    if (!slug) return 'Subdomain is required';
    if (!SUBDOMAIN_RE.test(slug)) return 'Subdomain must be 3–63 characters: lowercase letters, digits, hyphens, or underscores';
    if (slug.includes('--')) return 'Subdomain cannot contain two hyphens in a row';
    if (RESERVED_SUBDOMAINS.includes(slug)) return `"${slug}" is a reserved subdomain`;
    return null;
}

export default function AuthSignup({ disableSignup, adminPath }) {
    const [credentials, setCredentials] = React.useState({ email: '', password: '', verifyPassword: '' });
    const [tenantForm, setTenantForm] = React.useState({ name: '', subdomain: '' });
    const [selectedTemplateId, setSelectedTemplateId] = React.useState('simple_site');
    const [status, setStatus] = React.useState('');
    const [submitting, setSubmitting] = React.useState(false);
    const [showPassword, setShowPassword] = React.useState(false);
    const { theme, UI } = React.useContext(ThemeContext);
    const { AUTH_HOST, PROJECT_NAME, baseUrl, isMultiTenant, siteType } = React.useContext(AuthContext);
    const siteTemplates = theme?.site_templates ?? [];
    const pageTemplates = theme?.page_templates ?? [];
    const { FieldSet, Button, Icon } = UI;
    const navigate = useNavigate();
    const { falcor } = useFalcor();

    const sectionGroupTheme = theme?.auth?.authPages?.sectionGroup?.default || {};
    const iconMarkEl = sectionGroupTheme.iconMarkWrapper && (
      <span className={sectionGroupTheme.iconMarkWrapper}>
        <Icon icon="Tile" className={sectionGroupTheme.iconMark} />
      </span>
    );

    // Detect whether we are on root domain in multi-tenant mode
    // The tenant this host belongs to ('' on the platform root; utils/hostResolver.js).
    const currentSubdomain = typeof window !== 'undefined' ? hostTenant(window.location.host) : '';
    const isTenantSignup = isMultiTenant && !currentSubdomain;

    if (disableSignup) {
        return (
            <div className={sectionGroupTheme.pageWrapper}>
                {iconMarkEl}
                <div className={sectionGroupTheme.pageTitle}>Sign up disabled</div>
                <p className={sectionGroupTheme.disabledNotice ?? 'text-sm text-gray-500'}>Sign up is not available. Please contact an administrator.</p>
            </div>
        );
    }

    // ── Tenant creation flow ──────────────────────────────────────────────────
    if (isTenantSignup) {
        const handleTenantSignup = async () => {
            setStatus('');
            const slug = nameToSlug(tenantForm.subdomain || tenantForm.name);
            const subdomainError = validateSubdomain(slug);
            if (subdomainError) { setStatus(subdomainError); return; }
            if (!credentials.email) { setStatus('Email is required'); return; }
            if (credentials.password.length < MIN_PASSWORD_LENGTH) { setStatus(`A password needs at least ${MIN_PASSWORD_LENGTH} characters`); return; }
            if (credentials.password !== credentials.verifyPassword) { setStatus('Passwords do not match'); return; }

            setSubmitting(true);
            try {
                const siteInstance = getInstance(siteType) || siteType;
                const tenantName = tenantForm.name || slug;

                // 1. The account, the project and its groups, the tenant's site row and its place on the hub: one
                // server call (dms-server routes/tenants/signup.js), which checks the name, the password and the
                // limits, and sends the "Confirm your email" mail when the server has mail.
                const res = await fetch(`${AUTH_HOST}/tenants/signup`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                    body: JSON.stringify({
                        name: tenantName,
                        subdomain: slug,
                        email: credentials.email,
                        password: credentials.password,
                        templateId: selectedTemplateId,
                        authPath: baseUrl || '/auth',
                        adminPath: adminPath || '/list',
                        // the hub's email branding, as the other auth emails carry it (the server fills siteOrigin)
                        emailTheme: {
                            ...(theme?.auth?.emailTheme || {}),
                            logoUrl: theme?.auth?.emailTheme?.logoUrl || theme?.logo?.img || '',
                            logoTitle: theme?.logo?.title || PROJECT_NAME,
                        },
                    }),
                });
                const out = await res.json().catch(() => null);
                if (!res.ok || !out?.tenant) {
                    // a server without the endpoint (not multi-tenant, or older) answers with a page, not JSON
                    throw new Error(out?.error?.message || (typeof out?.error === 'string' ? out.error : '')
                        || 'Sign-up is not available on this server.');
                }
                const token = out.user?.token;
                if (!token) throw new Error('Your site was made, but signing you in failed. Sign in on your site.');

                // 2. The site's patterns, written as the new admin (their token, not this page's session): the
                // auth and admin patterns, then the template's. Each is registered on the site as it is made,
                // so an interrupted page still leaves a site that routes.
                const graphHost = `${falcor?._source?._jsongUrl || ''}`.replace(/\/graph$/, '') || AUTH_HOST;
                const asAdmin = sendTokenWith(falcorGraph(graphHost), token);
                const tenantSiteId = out.tenant.siteId;
                try {
                    const corePatternRefs = await createCorePatterns(asAdmin, {
                        app: slug,
                        siteInstance,
                        siteId: tenantSiteId,
                        adminGroupName: slug,
                        // With a root domain (nested <sub>.<tenant>.<root> hosts) a tenant's auth and admin answer on
                        // every host of the tenant, as the copied tenants' do; legacy multi-tenant: the tenant's label.
                        subdomain: getRootDomain() ? '*' : slug,
                        adminPath,
                    });
                    const { allPatternRefs: templateRefs, allEnvRefs } = await provisionTemplatePatterns(asAdmin, {
                        app: slug,
                        siteInstance,
                        selectedTemplateId,
                        siteTemplates,
                        pageTemplates,
                        adminGroupName: slug,
                        // With a root domain the tenant's root is '' (no key), like any site's; legacy: the tenant's label.
                        subdomain: getRootDomain() ? undefined : slug,
                        siteId: tenantSiteId,
                        initialPatternRefs: corePatternRefs,
                    });
                    const siteUpdate = { patterns: [...corePatternRefs, ...templateRefs] };
                    if (allEnvRefs.length) siteUpdate.dms_envs = allEnvRefs;
                    await asAdmin.call(['dms', 'data', 'edit'], [slug, +tenantSiteId, siteUpdate]);
                } catch (e) {
                    // the site and the account exist; what is missing can be added from the site's admin
                    console.warn('Site template not fully set up:', e?.message || e);
                }

                // 3. Full-page redirect to the new site's sign-in (another origin: navigate can't go there)
                const { protocol, host } = window.location;
                window.location.href = `${out.url || `${protocol}//${slug}.${host}`}${baseUrl}/login`;
            } catch (err) {
                setStatus(err.message || 'Something went wrong. Please try again.');
                setSubmitting(false);
            }
        };

        return (
            <div className={sectionGroupTheme.pageWrapper}>
                {iconMarkEl}
                <div className={sectionGroupTheme.pageTitle}>Create account</div>

                <FieldSet
                    components={[
                        {
                            type: 'Input',
                            label: 'organization name',
                            value: tenantForm.name,
                            onChange: (e) => setTenantForm({ ...tenantForm, name: e.target.value }),
                        },
                        {
                            type: 'Input',
                            label: 'subdomain',
                            value: tenantForm.subdomain,
                            onChange: (e) => setTenantForm({ ...tenantForm, subdomain: e.target.value }),
                        },
                        {
                            type: 'Input',
                            label: 'email',
                            value: credentials.email,
                            onChange: (e) => setCredentials({ ...credentials, email: e.target.value }),
                        },
                        {
                            type: 'Input',
                            input_type: showPassword ? 'text' : 'password',
                            label: `password (at least ${MIN_PASSWORD_LENGTH} characters)`,
                            value: credentials.password,
                            onChange: (e) => setCredentials({ ...credentials, password: e.target.value }),
                        },
                        {
                            type: 'Input',
                            input_type: showPassword ? 'text' : 'password',
                            label: 'verify password',
                            value: credentials.verifyPassword,
                            onChange: (e) => setCredentials({ ...credentials, verifyPassword: e.target.value }),
                        },
                    ]}
                />
                <label className={sectionGroupTheme.showPassword ?? 'flex items-center gap-2 text-sm text-gray-600'}>
                    <input type='checkbox' checked={showPassword} onChange={(e) => setShowPassword(e.target.checked)} />
                    show password
                </label>

                <SiteTemplatePicker
                    siteTemplates={siteTemplates}
                    selectedTemplateId={selectedTemplateId}
                    onSelect={setSelectedTemplateId}
                />

                {status && <div className={sectionGroupTheme.status ?? 'text-sm text-red-600 mt-2'}>{status}</div>}

                <Button
                    activeStyle='primaryBlock'
                    disabled={submitting || credentials.password.length < MIN_PASSWORD_LENGTH || credentials.password !== credentials.verifyPassword}
                    onClick={handleTenantSignup}
                >
                    <span className={sectionGroupTheme.actionText}>
                        {submitting ? 'creating…' : 'create account'}
                    </span>
                </Button>

                <div className={sectionGroupTheme.prompt}>
                    Already have an account?{' '}
                    <span>
                        <Link to={`${baseUrl}/login`} className={sectionGroupTheme.forgotPasswordText}>sign in</Link>
                    </span>
                </div>
            </div>
        );
    }

    // ── Standard single-user signup (unchanged) ───────────────────────────────
    // Previously a bare unstyled <div> — no pageWrapper, so the status
    // message rendered with no background/border/padding at all (looked
    // "transparent" against the page instead of a card).
    if (status) return <div className={sectionGroupTheme.pageWrapper}>{status}</div>;
    return (
        <div className={sectionGroupTheme.pageWrapper}>
            {iconMarkEl}
            <div className={sectionGroupTheme.pageTitle}>Sign up</div>

            <FieldSet
                components={[
                    {
                        type: 'Input',
                        label: 'email',
                        value: credentials.email,
                        onChange: (e) => setCredentials({ ...credentials, email: e.target.value }),
                    },
                    {
                        type: 'Input',
                        input_type: 'password',
                        label: 'password',
                        value: credentials.password,
                        onChange: (e) => setCredentials({ ...credentials, password: e.target.value }),
                    },
                    {
                        type: 'Input',
                        input_type: 'password',
                        label: 'verify password',
                        value: credentials.verifyPassword,
                        onChange: (e) => setCredentials({ ...credentials, verifyPassword: e.target.value }),
                    },
                ]}
            />

            <Button
                activeStyle='primaryBlock'
                disabled={credentials.password !== credentials.verifyPassword}
                onClick={async () => {
                    const emailTheme = {
                        ...(theme?.auth?.emailTheme || {}),
                        logoUrl:    theme?.auth?.emailTheme?.logoUrl || theme?.logo?.img || '', // a theme's email logo beats the (possibly relative) site logo
                        logoTitle:  theme?.logo?.title || PROJECT_NAME,
                        siteOrigin: window.location.origin,
                    };
                    await callAuthServer(`${AUTH_HOST}/signup/assign/group`,
                        { ...credentials, project: PROJECT_NAME, emailTheme })
                        .then(res => {
                            if (res.error) {
                                setStatus(res.error);
                                console.error('Error', res.error);
                            } else {
                                setStatus(res.message);
                                navigate(`${baseUrl}/login`);
                            }
                        })
                        .catch(() => {
                            setStatus('Cannot contact authentication server.');
                        });
                }}
            >
                <span className={sectionGroupTheme.actionText}>sign up</span>
            </Button>

            <div className={sectionGroupTheme.prompt}>
                Already have an account?{' '}
                <span>
                    <Link to={`${baseUrl}/login`} className={sectionGroupTheme.forgotPasswordText}>sign in</Link>
                </span>
            </div>
        </div>
    );
}
