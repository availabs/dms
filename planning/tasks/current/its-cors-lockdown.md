# CORS lockdown: allow the served origins only (plan 1.3)

**Initiatives:** [mny_its_security_remediation](../../../../../planning/initiatives/mny_its_security_remediation.md) · **Status:** doing · **Created by:** ssangdod@albany.edu · **Edited by:** ssangdod@albany.edu (2026-12-20: built, off by default)

**Project:** DMS library (dms-server) · **Topic:** dms-server · **Started:** 2026-12-18 · **Due:** 2027-01-15

## Objective

Plan item 1.3 (phase 1, cutover gate): stop reflecting any `Origin` with credentials; allow only the origins the
server actually serves. Register: [its-security-remediation-register.md](../../../../../planning/mitigateny/tasks/current/its-security-remediation-register.md).

## Current state

`src/index.js` sets `Access-Control-Allow-Origin` to the request's `Origin`, whatever it is, with
`Access-Control-Allow-Credentials: true`: any web page can make credentialed calls to the API from a signed-in
user's browser. One server serves many sites (hosted sites by Host, hub tenants and their domains, SSR), so a fixed
list in nginx alone would break those sites.

## Built (2026-12-20), off by default

Owner, 2026-12-20: dev and prod servers are now separate, so each gets its own CORS settings. The blockers are the
sites still on Netlify, which go on the allow-list. The default allows every origin, so a deploy breaks nothing.

- `src/cors.js`. **Off by default:** with `DMS_CORS_ORIGINS` unset or empty, every origin is allowed, as before.
  Setting it turns the allow-list on, and then these are allowed:
  - the request's own host;
  - a hosted site's host (`sites/`, `servesHost` on the sites middleware, aliases included);
  - the hub's root domain, its tenants and their verified domains (`utils/subdomain resolveHost`);
  - `DMS_PUBLIC_URL`;
  - the listed origins (exact, with scheme and port, or `https://*.domain`). `self` alone means only the server's
    own sites;
  - localhost (`localhost`, `*.localhost`, `127.0.0.1`, `[::1]`) by `DMS_CORS_ALLOW_LOCALHOST`, on unless
    `NODE_ENV=production`.

  A refused origin gets no CORS headers (the browser won't let the page read the answer) and a 403 preflight.
  Requests with no `Origin` are unaffected. Answers carry `Vary: Origin`; the decision is cached per origin for
  60 s.
- `src/index.js`: the old reflect-everything middleware replaced; one startup line (`[cors] …`) says what is allowed.
- `tests/test-cors.js`: new, 9 cases, in `npm test`. test-sites 31/31 unchanged.
- **Live check:** the real server in the scratch rig (`NODE_ENV=production`, `DMS_CORS_ORIGINS=https://mitigateny.org`).
  - The listed origin got the headers.
  - `https://evil.example` and `http://localhost:5173` got none and a 403 preflight.
  - `/_dms/health` still answered.
- Docs: `dms-server-env.md` (2 rows), dms-template's `.env.example`.

**Configuration per server:**

| Server | Setting |
|---|---|
| prod (serves MitigateNY's Netlify sites) | `DMS_CORS_ORIGINS=` every Netlify site's domains, `www.` and bare |
| dev | `DMS_CORS_ORIGINS=` its Netlify dev sites, plus `DMS_CORS_ALLOW_LOCALHOST=1` for local Vite |
| hub | `DMS_CORS_ORIGINS=self` once nothing outside it calls it |

**The Netlify domains are not in the repo.** `package.json` names the Netlify sites only by id: `deploy-mnyprod`,
`deploy-devmny`, `deploy-tnyprod`, `deploy-devtny`, `deploy-landbank`, `deploy-wcdb`, `deploy-weather-ent`,
`deploy-b3nson`, `deploy-ctp`, `deploy-dmsdocs`. Some (devtny, tnyprod, weather) have since moved to mercury
(`deploy/targets.json` `hostedOn`), and those need no listing.

**MitigateNY's public address is `https://hazardmitigation.ny.gov`** (checked 2026-12-22: www.mitigateny.org answers 302 to
it), **and every county has its own address under it** (`suffolk.hazardmitigation.ny.gov`, `erie.…`; dozens in legacy
prod's request log). The list on legacy prod has to include both `https://hazardmitigation.ny.gov` and
`https://*.hazardmitigation.ny.gov`: with only the mitigateny.org names, as in `.env.example`, or only the main address,
those sites would stop loading data. The same log shows pages on `*.availabs.com` (chat, fusion, capitalregionindicators,
the dev hub), www.capitalregionindicators.org and www.transportny.org calling it too: build the list from that log.

**Limitations, for ITS:**
1. The Netlify list is kept by hand. A domain left off is a site that stops loading data, so it changes whenever a
   site moves to or from Netlify. This goes away as their DNS moves to mercury.
2. Netlify deploy previews (generated URLs) can't call a locked-down server, unless `*.netlify.app` is allowed, and
   anyone can host a page there.
3. A dev server allowing localhost is a standing exception, kept off production.
4. WebSockets (sync, collaborative editing) are not covered by CORS. They authenticate by token, not cookie.

Background on the risk: sign-in is a bearer token in a header, not a cookie. The page host's session cookie, used
only for server-side rendering, is `HttpOnly; SameSite=Lax` with no `Domain` (`auth/session.js`). So even
reflected, another site's page couldn't make signed-in calls; the allow-list is what the plan asks for.

## Proposed work (when picked up)

1. An allowed-origin check: the server's own hosts (`DMS_PUBLIC_URL`), every hosted site's hosts (`sites/`), the hub's
   tenant hosts and verified domains (`utils/subdomain`, `routes/domains`), `*.localhost` in development, and
   `DMS_CORS_ORIGINS` for anything else. Cached per origin.
2. Unknown origins get no CORS headers (the browser blocks the read); same-origin requests are unaffected.
3. Preflight (`OPTIONS`) answered only for allowed origins.
4. nginx: drop any wildcard there too (INFRA).

## Testing Checklist

- [x] An allowed origin gets the headers with credentials; an unknown one gets none (test-cors, rig)
- [ ] Hosted sites, a hub tenant and a verified domain still work cross-origin against the API (test-cors covers the check; not run in a browser). 2026-12-20: checked with the real tenant resolver set up as the hub (`DMS_MULTI_TENANT=1`, root `availabs.com`, alias `devmny.org`): with `self`, the root, `mny.`, `albany.mny.`, `devmny.org` and `albany.devmny.org` are allowed; a `*.netlify.app` site, other sites, localhost and `null` are refused. Unset now allows `null` too, as the old server did
- [ ] The public collector (`/_dms/visits`) and the content origins keep working as designed
- [x] Preflight refused for an unknown origin
- [ ] Each server's `DMS_CORS_ORIGINS` set with its Netlify domains (operator)
