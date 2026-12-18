# CORS lockdown: allow the served origins only (plan 1.3)

**Initiatives:** [mny_its_security_remediation](../../../../../planning/initiatives/mny_its_security_remediation.md) · **Status:** next · **Created by:** ssangdod@albany.edu · **Edited by:** —

**Project:** DMS library (dms-server) · **Topic:** dms-server · **Started:** 2026-12-18 · **Due:** 2027-01-15

## Objective

Plan item 1.3 (phase 1, cutover gate): stop reflecting any `Origin` with credentials; allow only the origins the
server actually serves. Register: [its-security-remediation-register.md](../../../../../planning/mitigateny/tasks/current/its-security-remediation-register.md).

## Current state

`src/index.js` sets `Access-Control-Allow-Origin` to the request's `Origin`, whatever it is, with
`Access-Control-Allow-Credentials: true`: any web page can make credentialed calls to the API from a signed-in
user's browser. One server serves many sites (hosted sites by Host, hub tenants and their domains, SSR), so a fixed
list in nginx alone would break those sites.

## Proposed work

1. An allowed-origin check: the server's own hosts (`DMS_PUBLIC_URL`), every hosted site's hosts (`sites/`), the hub's
   tenant hosts and verified domains (`utils/subdomain`, `routes/domains`), `*.localhost` in development, and
   `DMS_CORS_ORIGINS` for anything else. Cached per origin.
2. Unknown origins get no CORS headers (the browser blocks the read); same-origin requests are unaffected.
3. Preflight (`OPTIONS`) answered only for allowed origins.
4. nginx: drop any wildcard there too (INFRA).

## Testing Checklist

- [ ] An allowed origin gets the headers with credentials; an unknown one gets none
- [ ] Hosted sites, a hub tenant and a verified domain still work cross-origin against the API
- [ ] The public collector (`/_dms/visits`) and the content origins keep working as designed
- [ ] Preflight refused for an unknown origin
