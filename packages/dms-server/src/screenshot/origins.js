'use strict';
/**
 * Which addresses page_screenshot may open (./index.js), and how each request the page then makes is treated
 * (./render.js). Pure: the tests drive these directly.
 *
 * A screenshot opens only this server's own pages. The allowed origins come from the server's configuration, never
 * from the request: the request's Host header is the caller's to write, so it names nothing here.
 *
 *   the server itself      http://127.0.0.1:<PORT> and http://localhost:<PORT> (HOST when the server binds one
 *                          address): the server that is answering
 *   DMS_PUBLIC_URL         the address the server is reached at, when set
 *   DMS_SCREENSHOT_SITE_ORIGINS   more site origins, comma-separated (a dev setup whose pages a Vite server serves)
 *   a hub's tenants        on a multi-tenant hub with DMS_ROOT_DOMAIN, `<tenant>.<root>` (and the root itself) when
 *                          that host shows the app asked about. Verified alias domains are not opened: their DNS is
 *                          the tenant's, and the same site is shown under the root domain
 *   the content origin     where static apps' files are served (DMS_APP_CONTENT_ORIGIN, or one of the hosts above
 *                          on DMS_APP_CONTENT_PORT); with per-app origins, only this app's
 *
 * In the browser, each request is one of:
 *   allowed   an allowed origin: fetched, and a redirect followed only to another allowed origin
 *   proxy     a public https GET for a sub-resource (a font, an image on a CDN): fetched by the server through the file
 *             intake guard (public addresses only, pinned, size-capped), never by the browser
 *   refuse    anything else: another site's page, a private address, ws to elsewhere, file:, a non-GET off-site
 */
const content = require('../app_content');

const HOST_RE = /^[A-Za-z0-9._-]+(:\d+)?$|^\[[0-9a-fA-F:]+\](:\d+)?$/;

/** `scheme://host[:port]` of an http(s) URL without credentials, or null. */
function originOf(raw) {
  try {
    const u = new URL(String(raw));
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
    return u.origin;
  } catch { return null; }
}

/** This server's own origins: what answers on PORT. */
function selfOrigins(port) {
  const p = parseInt(typeof port === 'function' ? port() : port, 10);
  if (!Number.isInteger(p) || p <= 0) return [];
  const h = process.env.HOST;
  if (h && h !== '0.0.0.0' && h !== '::') return [`http://${h.includes(':') ? `[${h}]` : h}:${p}`];
  return [`http://127.0.0.1:${p}`, `http://localhost:${p}`];
}

/** The site origins the configuration names, whatever the app: the server itself, DMS_PUBLIC_URL, the extra list. */
function fixedSiteOrigins(port) {
  const out = new Set(selfOrigins(port));
  const pub = originOf((process.env.DMS_PUBLIC_URL || '').trim());
  if (pub) out.add(pub);
  for (const s of String(process.env.DMS_SCREENSHOT_SITE_ORIGINS || '').split(',')) {
    const o = originOf(s.trim());
    if (o) out.add(o);
  }
  return out;
}

const rootDomain = () => require('../utils/subdomain').rootDomain();

/**
 * Whether `origin` shows `siteApp`: one of the fixed origins, or (a hub) a `<tenant>.<root>` host whose tenant is the
 * app, on https's own port or the port of a fixed origin. `appForHost(host)` → the app a host shows (injectable).
 */
async function isSiteOrigin(origin, siteApp, { port, appForHost } = {}) {
  const o = originOf(origin);
  if (!o) return false;
  const fixed = fixedSiteOrigins(port);
  if (fixed.has(o)) return true;
  const root = String(rootDomain() || '').toLowerCase().replace(/^\.+|\.+$/g, '').split(':')[0];
  if (!root) return false;
  const u = new URL(o);
  const host = u.hostname.toLowerCase();
  if (host !== root && !host.endsWith(`.${root}`)) return false;
  const ports = new Set([...fixed].map((f) => new URL(f).port));
  if (!(u.protocol === 'https:' && u.port === '') && !ports.has(u.port)) return false;
  if (!appForHost) appForHost = (h) => require('../routes/appSettings/store').appForHost(h);
  return (await appForHost(u.host)) === siteApp;
}

/** A request-like object for app_content's origin functions: `hostname` and `protocol` of a trusted origin. */
const asRequest = (origin) => { const u = new URL(origin); return { hostname: u.hostname, protocol: u.protocol.slice(0, -1), headers: {}, get: () => undefined }; };

/** The content origin for `siteApp`/`instance`, as a page on `siteOrigin` gets it; null when none is set up. */
function contentOriginFor(siteOrigin, siteApp, instance) {
  return content.contentOriginFor(asRequest(siteOrigin), { app: siteApp, instance });
}

/**
 * Whether `raw` is on a content origin of `siteApp` reached from one of `siteOrigins`: the shared origin, or (per-app
 * origins) a host whose app is this one.
 */
function isContentUrl(raw, siteApp, siteOrigins) {
  const o = originOf(raw);
  if (!o) return false;
  const u = new URL(o);
  const scope = content.hostScope(u.hostname);
  if (scope === false) return false;
  for (const s of siteOrigins) {
    if (scope === null) {
      if (content.contentOriginFor(asRequest(s), {}) === o) return true;
    } else if (scope.app === siteApp && contentOriginFor(s, siteApp, scope.instance || undefined) === o) {
      return true;
    }
  }
  return false;
}

/**
 * The browser's rule for one request, given the origins this render may open (`allowed`: a Set of site origins) and
 * the app: 'allowed' | 'proxy' | 'refuse'. `navigation`: a page or frame load; `method`: the request's.
 */
function requestPolicy(raw, { allowed, siteApp, navigation = false, method = 'GET' }) {
  let u;
  try { u = new URL(String(raw)); } catch { return 'refuse'; }
  if (u.protocol === 'ws:' || u.protocol === 'wss:') {
    const asHttp = `${u.protocol === 'wss:' ? 'https:' : 'http:'}//${u.host}`;
    return allowed.has(asHttp) ? 'allowed' : 'refuse';
  }
  const o = originOf(u.href);
  if (!o) return 'refuse';
  if (allowed.has(o) || isContentUrl(o, siteApp, allowed)) return 'allowed';
  if (navigation || method !== 'GET' || u.protocol !== 'https:' || (u.port && u.port !== '443')) return 'refuse';
  return 'proxy';
}

module.exports = { HOST_RE, originOf, selfOrigins, fixedSiteOrigins, isSiteOrigin, contentOriginFor, isContentUrl, requestPolicy };
