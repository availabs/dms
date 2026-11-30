import React from "react";
import { get } from "lodash-es";
import { Link, useNavigate } from "react-router";
import { useFalcor } from "@availabs/avl-falcor";
import { ThemeContext } from "../../../ui/useTheme";
import { AuthContext } from "../context";
import { callAuthServer } from "../api";
import { nameToSlug, getInstance } from "../../../utils/type-utils";
import { provisionTemplatePatterns, createCorePatterns } from "../../../utils/tenantProvisioning";
import SiteTemplatePicker from "../../admin/pages/SiteTemplatePicker";
import { stampSiteRow } from "../../registry";
import { hostTenant, getRootDomain } from '../../../utils/hostResolver';
import { authedFetch } from '../../../utils/authedFetch';

const RESERVED_SUBDOMAINS = ['www', 'api', 'admin', 'mail', 'smtp', 'ftp', 'dev', 'staging', 'test', 'app', 'portal'];
const SUBDOMAIN_RE = /^[a-z0-9][a-z0-9_-]{1,61}[a-z0-9]$/;

function validateSubdomain(slug) {
    if (!slug) return 'Subdomain is required';
    if (!SUBDOMAIN_RE.test(slug)) return 'Subdomain must be 3–63 characters: lowercase letters, digits, hyphens, or underscores';
    if (RESERVED_SUBDOMAINS.includes(slug)) return `"${slug}" is a reserved subdomain`;
    return null;
}

export default function AuthSignup({ disableSignup, adminPath }) {
    const [credentials, setCredentials] = React.useState({ email: '', password: '', verifyPassword: '' });
    const [tenantForm, setTenantForm] = React.useState({ name: '', subdomain: '' });
    const [selectedTemplateId, setSelectedTemplateId] = React.useState('simple_site');
    const [status, setStatus] = React.useState('');
    const [submitting, setSubmitting] = React.useState(false);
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
            if (credentials.password !== credentials.verifyPassword) { setStatus('Passwords do not match'); return; }

            setSubmitting(true);
            try {
                const masterApp = PROJECT_NAME;
                const siteInstance = getInstance(siteType) || siteType;
                const tenantName = tenantForm.name || slug;

                // 1. Create auth project + admin/public groups + first user
                const setupRes = await callAuthServer(`${AUTH_HOST}/init/setup`, {
                    email: credentials.email,
                    password: credentials.password,
                    project: slug,
                });
                if (setupRes.error && setupRes.error !== 'duplicate key value violates unique constraint "groups_pkey"') {
                    throw new Error(setupRes.error);
                }

                // 2. Create tenant row in master app
                const tenantType = `${siteInstance}|${slug}:tenant`;
                const tenantRes = await falcor.call(
                    ['dms', 'data', 'create'],
                    // email_verified: false until the welcome email's link is followed (dms-server routes/tenants/welcome.js)
                    [masterApp, tenantType, { name: tenantName, subdomain: slug, app: slug, email_verified: false }]
                );
                const tenantId = Object.keys(tenantRes?.json?.dms?.data?.byId || {}).find(k => k !== '$__path');
                if (!tenantId) throw new Error('Failed to create tenant row');

                // 3. Append tenant ref to master site's tenants array
                const siteKey = `${masterApp}+${siteInstance}:site`;
                await falcor.get(['dms', 'data', siteKey, 'byIndex', [0], ['id', 'data']]);
                const cache = falcor.getCache();
                const byIndexRef = get(cache, ['dms', 'data', siteKey, 'byIndex', 0]);
                if (!byIndexRef?.value) throw new Error('Master site not found');
                const siteRow = get(cache, [...byIndexRef.value]);
                const siteId = siteRow?.id;
                if (!siteId) throw new Error('Master site ID not found');
                const siteDataValue = siteRow?.data?.$type === 'atom' ? siteRow.data.value : siteRow?.data;
                const currentTenants = Array.isArray(siteDataValue?.tenants) ? siteDataValue.tenants : [];
                await falcor.call(['dms', 'data', 'edit'], [masterApp, +siteId, {
                    tenants: [...currentTenants, { ref: `${masterApp}+${tenantType}`, id: +tenantId }]
                }]);

                // 4. Create tenant's own site row in tenant app
                const tenantSiteRes = await falcor.call(
                    ['dms', 'data', 'create'],
                    [slug, `${siteInstance}:site`, stampSiteRow({ site_name: tenantName })]
                );
                const tenantSiteId = Object.keys(tenantSiteRes?.json?.dms?.data?.byId || {}).find(k => k !== '$__path');
                if (!tenantSiteId) throw new Error('Failed to create tenant site');

                // 5. Create the tenant's auth + admin patterns and register them on its site
                const corePatternRefs = await createCorePatterns(falcor, {
                    app: slug,
                    siteInstance,
                    siteId: tenantSiteId,
                    adminGroupName: slug,
                    // With a root domain (nested <sub>.<tenant>.<root> hosts) a tenant's auth and admin answer on
                    // every host of the tenant, as the copied tenants' do; legacy multi-tenant: the tenant's label.
                    subdomain: getRootDomain() ? '*' : slug,
                    adminPath,
                });

                // 6. Create template patterns then update tenant site with all refs.
                // siteId/initialPatternRefs make provisioning register each pattern
                // on the tenant site as it's created (crash-safe).
                const { allPatternRefs: templateRefs, allEnvRefs } = await provisionTemplatePatterns(falcor, {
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
                const allPatternRefs = [...corePatternRefs, ...templateRefs];
                const siteUpdate = { patterns: allPatternRefs };
                if (allEnvRefs.length) siteUpdate.dms_envs = allEnvRefs;
                await falcor.call(['dms', 'data', 'edit'], [slug, +tenantSiteId, siteUpdate]);

                // 7. The welcome email (the site's address, sign-in and admin links, "Confirm your email"), sent to
                // the new admin's own address by dms-server's POST /tenants/welcome. A failure here doesn't stop
                // the signup: the site exists and works; the email is a courtesy and a later confirmation.
                try {
                    const login = await callAuthServer(`${AUTH_HOST}/login`, { email: credentials.email, password: credentials.password, project: slug });
                    if (login?.user?.token) {
                        const res = await authedFetch(`${AUTH_HOST}/tenants/welcome`, {
                            user: { token: login.user.token },
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                tenant: slug, authPath: baseUrl, adminPath,
                                // the hub's email branding, as the other auth emails carry it (the server fills siteOrigin)
                                emailTheme: {
                                    ...(theme?.auth?.emailTheme || {}),
                                    logoUrl: theme?.auth?.emailTheme?.logoUrl || theme?.logo?.img || '',
                                    logoTitle: theme?.logo?.title || PROJECT_NAME,
                                },
                            }),
                        });
                        // authedFetch throws only on 401/403: anything else that isn't ok is said here, not lost
                        // (a server not in multi-tenant mode has no /tenants routes and answers with its page)
                        if (!res.ok) {
                            const body = await res.json().catch(() => ({}));
                            console.warn(`Welcome email not sent (${res.status}):`, body.error || 'no /tenants/welcome on this server');
                        }
                    } else {
                        console.warn('Welcome email not sent: could not sign in as the new admin', login?.error || '');
                    }
                } catch (e) {
                    console.warn('Welcome email not sent:', e?.message || e);
                }
                // 8. Full-page redirect to subdomain login (different origin — can't use navigate)
                const { protocol, host } = window.location;
                window.location.href = `${protocol}//${slug}.${host}${baseUrl}/login`;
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

                <SiteTemplatePicker
                    siteTemplates={siteTemplates}
                    selectedTemplateId={selectedTemplateId}
                    onSelect={setSelectedTemplateId}
                />

                {status && <div className={sectionGroupTheme.status ?? 'text-sm text-red-600 mt-2'}>{status}</div>}

                <Button
                    activeStyle='primaryBlock'
                    disabled={submitting || credentials.password !== credentials.verifyPassword}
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
