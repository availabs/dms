// The auth project a site signs in to and checks tokens against (dmsSiteFactory: the auth provider's
// PROJECT_NAME and the routes'). The login database groups each app's users under a project named after
// the app (`<app> Admin`, `<app> Public`).
//
// On a hub tenant's host (multi-tenant, an alias domain or `<tenant>.<root>`) the project is the tenant's
// app, once known: the tenant row's `app`, or the app of the site data a server render sent. Until then a
// subdomain host uses its subdomain, which is the app whenever the two are named alike (every tenant
// Admin → Tenants → Add makes), and an alias host the root's app (nothing auth-bound renders before the
// tenant resolves). A tenant whose app is named apart from its subdomain (tenant `mny` → app
// `mitigat-ny-prod`, a hub serving production's names unchanged) needs the app: the subdomain names no
// project there, and POST /login refuses it.
//
// Anywhere else: the configured PROJECT_NAME, else the site's app.
export function signInProject({ isMultiTenant, onAliasHost, tenantSubdomain, tenantApp, PROJECT_NAME, app }) {
  if (isMultiTenant && (onAliasHost || tenantSubdomain)) {
    if (tenantApp) return tenantApp
    return onAliasHost ? app : tenantSubdomain
  }
  return PROJECT_NAME || app
}
