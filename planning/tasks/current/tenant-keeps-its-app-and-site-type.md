# A hub tenant keeps its own app name and site type

**Initiatives:** [plat_qa_automation](../../../../../planning/initiatives/plat_qa_automation.md), [plat_tenant_hub](../../../../../planning/initiatives/plat_tenant_hub.md) · **Status:** doing · **Created by:** rdubowsky@albany.edu · **Edited by:** —

**Topic:** dms-manager / multi-tenant · **Started:** 2026-12-11 · For: the dev hub at `dev.availabs.com`
([deploys-plugin.md](../../../../../planning/shared/tasks/current/deploys-plugin.md), step 2)

## Objective

A hub can serve a tenant whose app and site are exactly as production has them: tenant `mny` → app
`mitigat-ny-prod` with site `prod:site`, tenant `tny` → app `npmrdsv5` with site `dev2:site`. No rows are renamed.

The original hub (availabs.com) got there by renaming (`deploy/tenant_hub_copy.mjs`: apps to `mny` / `tny`, both site
types to the hub's `test`). The dev hub restores production's backups as they are (owner, 2026-12-11: keep the
original data intact). That breaks two assumptions, and the original hub, whose names match, is unaffected by both
fixes.

## 1. Sign-in uses the tenant's app, not the subdomain

**Status:** done; live on dev 2026-12-11 (dev.availabs.com); unit-tested; the owner signed in on `mny.dev`
2026-12-14 ("looks good").

- **Today:** on `<tenant>.<root>` the browser's sign-in project is the subdomain
  (`render/spa/dmsSiteFactory.jsx`, `CurrentProjectName`, and the tenant routes' `PROJECT_NAME`). The comment says why:
  "= tenant.app by convention".
- **With production's names:** on `mny.dev.availabs.com` the project is `mny`, which production's login database
  doesn't have. `POST /login` refuses: "You do not have access to project mny"
  (`dms-server/src/auth/handlers/auth.js:112`).
- **Already right:** an alias host (devmny.org) signs in to the resolved tenant's app (`aliasProject`), and the server's
  render passes the tenant's app (`render/ssr2/handler.jsx:172`).
- **Fix:** on any tenant host, the project is the tenant's app once known: the tenant row's `app`, or on a server-rendered
  first load the app of the site data the server sent. Until then the subdomain, as before.
- **Built:** `render/spa/utils/signInProject.js` decides the project (alias or subdomain host: the tenant's app,
  else the subdomain, or the root's app on an alias; elsewhere `PROJECT_NAME` or the app). `dmsSiteFactory.jsx`
  feeds it the resolved tenant's app (`resolvedTenantApp`, set for any tenant host where it was alias-only) or the
  server render's (`firstRenderApp`), and the tenant routes take `PROJECT_NAME = tenantApp`. `aliasProject` is gone.
- **Before the tenant resolves** (a build without SSR only): the placeholder project's token check fails with a plain
  error, not `invalid_token`, so the stored token is kept (`patterns/auth/api.js forgetRefusedToken`). The visitor
  shows signed out until the provider re-checks with the tenant's app, as on alias hosts before this change.
- **No change on availabs.com:** checked 2026-12-11, all seven tenants have `subdomain === app` (mny, tny, fusion,
  weatheranalytics, opdgig, chat, landbank). Tenants made by Admin → Tenants → Add get an app named after the subdomain.

## 2. A tenant row may name its site type

**Status:** done 2026-12-11; unit-tested; live on dev (`tny.dev.availabs.com` renders TransportNY's `dev2` site).

- **Today:** a tenant is loaded with the root's config, app swapped (`tenantScopedConfig`); the site type stays the
  root's (`dmsSiteFactory.jsx` tenant load). Every tenant's site must have the root's instance.
- **With production's names:** MitigateNY is `prod:site`, TransportNY `dev2:site`. No root instance fits both.
- **Fix:** the tenant row may carry its site's type; the tenant load uses it when present, the root's otherwise.
  Check the server's tenant resolution (SSR handler, `utils/subdomain.js`) for the same assumption.
- **Built:**
  - the tenant format (`patterns/admin/admin.format.js` `tenant`) gains an optional `site_type` (`dev2` or `dev2:site`);
  - `tenantScopedConfig` moved to `render/spa/utils/tenantScopedConfig.js` and takes the tenant's site type
    (`type` = instance, `format.type` = `<instance>:site`); `tenantSiteType(tenant)` reads the row's;
  - the tenant load (`dmsSiteFactory.jsx`) uses it for the site row, the registered formats and attributes, and
    what it reports (`onResolvedSiteData`, and `onResolvedSyncApp`'s new second argument);
  - the first render on a tenant host takes the type of the site row the server sent (`firstRenderType`);
  - sync starts with the tenant's type (`resolvedSyncType`): its skeleton bootstrap reads the site row by exact
    type (`dms-server routes/sync/sync.js fetchSkeleton`).
- **Checked, no change needed:**
  - the server's page render resolves tenants through this same `dmsSiteFactory`;
  - the server finds a tenant app's site as its one `:site` row, whatever the instance
    (`plugins/activations.js:95`, `routes/tenants/pgEnvs.js`), and tenant delete reads the hub's own site row;
  - sign-up on the root keeps the hub's type for the tenant it makes (`authSignup.jsx`), which is right.
- **Rejected:** rewriting TransportNY's `dev2` type paths in the dev copy. It changes the data, and content carried back
  with `dms stack diff/apply` would then have the wrong types.

## Files

- `packages/dms/src/render/spa/dmsSiteFactory.jsx`: change 1 (done), then change 2.
- `packages/dms/src/render/spa/utils/signInProject.js` and `signInProject.test.js` (new).
- Change 2: `packages/dms/src/patterns/admin/admin.format.js` (`site_type`), `render/spa/utils/tenantScopedConfig.js` and
  `tenantScopedConfig.test.js` (new), `dmsSiteFactory.jsx`.

## Testing checklist

- [x] Change 1 unit test (`render/spa/utils/signInProject.test.js`, 6 tests, pass 2026-12-11): tenant subdomain host with app ≠ subdomain → the app; app = subdomain → unchanged; alias host
      → the app; root host → `PROJECT_NAME` or the root app; before the tenant is known → the subdomain.
- [x] Change 1 in a browser: signing in on `mny.dev.availabs.com` (app `mitigat-ny-prod`). The owner signed in
      there on 2026-12-14: "looks good to me". Was: a hub with tenant `mny` → app `mitigat-ny-prod`, signed in on `mny.<root>` (with the dev hub's
      local run).
- [x] Change 2 unit test (`render/spa/utils/tenantScopedConfig.test.js`, 5 tests, pass 2026-12-11).
- [x] Change 2 live on dev (2026-12-11): `tny.dev.availabs.com` (`npmrdsv5`, `dev2:site`, root `prod`) renders
      185 KB server-side, in the container and over HTTPS. Was: `tny` → `npmrdsv5` / `dev2:site` loads its pages.
- [ ] availabs.com unchanged: its tenants' names match, so both fixes are no-ops there (checked by reading the rows).

## Found on the way (not this task)

- `tests/deriveAuthVocabulary.test.js` "auth — the new user/group formats reproduce its auth-route verbs" fails
  (`derived.descendants` is undefined) with or without these changes: the case uses only `deriveAuthVocabulary.js`
  and `patterns/auth/auth.format.js`, neither touched here. Seen 2026-12-11; not investigated.
