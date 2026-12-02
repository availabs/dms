'use strict';
/**
 * Which hosts belong to an app, so the public collector writes a pageview only into the table of the
 * app whose site it came from (platform-web-analytics.md §2). A host belongs to an app when:
 *
 *   1. a site this server hosts serves it (`<checkout>-sites/<site>/site.json` hosts) and that site's
 *      live build was built for the app (its client/deploy-info.json env VITE_DMS_APP);
 *   2. on a multi-tenant server, it resolves to the app's tenant (subdomain or verified alias:
 *      appSettings/store.js appForHost);
 *   3. it matches the app's own list, Settings → Analytics → allowed hosts (for a site served from
 *      somewhere else, e.g. Netlify).
 *
 * `known` is false when none of the three says anything about the app: the collector then stores the
 * row flagged `unverified_host` rather than guessing.
 */
const fs = require('fs');
const path = require('path');
const { hostMatches } = require('./collect');

const NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
const TTL_MS = 60 * 1000;

let sitesDir = null;
let hosted = { at: 0, byApp: new Map() };   // app -> [host patterns]

function setSitesDir(dir) { sitesDir = dir ? path.resolve(dir) : null; hosted = { at: 0, byApp: new Map() }; }

const normalize = (h) => {
  let host = String(h || '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  if (host.endsWith('.localhost')) host = host.slice(0, -'.localhost'.length);
  return host;
};

/** The hosted sites' hosts by the app their live build was built for. Cached a minute. */
function hostedHostsByApp() {
  if (!sitesDir) return new Map();
  if (Date.now() - hosted.at < TTL_MS) return hosted.byApp;
  const byApp = new Map();
  let names = [];
  try { names = fs.readdirSync(sitesDir); } catch { names = []; }
  for (const name of names) {
    if (!NAME_RE.test(name)) continue;
    try {
      const site = JSON.parse(fs.readFileSync(path.join(sitesDir, name, 'site.json'), 'utf8'));
      if (typeof site.live !== 'string' || !NAME_RE.test(site.live)) continue;
      const info = JSON.parse(fs.readFileSync(path.join(sitesDir, name, 'builds', site.live, 'client', 'deploy-info.json'), 'utf8'));
      const app = info && info.env && info.env.VITE_DMS_APP;
      if (!app) continue;
      const hosts = (Array.isArray(site.hosts) ? site.hosts : []).map(normalize).filter(Boolean);
      byApp.set(app, [...(byApp.get(app) || []), ...hosts]);
    } catch { /* a site without a readable site.json or deploy-info.json says nothing */ }
  }
  hosted = { at: Date.now(), byApp };
  return byApp;
}

/**
 * { belongs, known } for `host` (a page's hostname, or a request's Origin host) and `app`.
 * `allowedHosts` is the app's Settings list.
 */
async function hostBelongs(app, host, allowedHosts = []) {
  const h = normalize(host);
  const hostedHosts = hostedHostsByApp().get(app) || [];
  const listed = Array.isArray(allowedHosts) ? allowedHosts : [];
  let known = hostedHosts.length > 0 || listed.length > 0;
  if (h && (hostMatches(h, hostedHosts) || hostMatches(h, listed))) return { belongs: true, known: true };

  const multi = (process.env.DMS_MULTI_TENANT || process.env.VITE_DMS_MULTI_TENANT) === '1';
  if (multi && h) {
    const owner = await require('../appSettings/store').appForHost(h).catch(() => null);
    const hub = process.env.DMS_APP || process.env.VITE_DMS_APP || '';
    // appForHost answers the hub's app for any host that isn't a tenant's: that proves nothing
    if (owner && owner !== hub) {
      if (owner === app) return { belongs: true, known: true };
      known = true;
    }
    // a tenant's hosts are always known (its subdomain at least), so anything else is foreign
    if (!known) {
      const tenants = await require('../domains/store').tenants().catch(() => []);
      if (tenants.some(t => t.data && t.data.app === app)) known = true;
    }
  }
  return { belongs: false, known };
}

module.exports = { setSitesDir, hostBelongs, hostedHostsByApp, normalizeHost: normalize };
