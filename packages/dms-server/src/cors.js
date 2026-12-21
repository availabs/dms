'use strict';

/**
 * Which origins may call the API from a browser, with credentials (ITS plan 1.3; planning:
 * src/dms/planning/tasks/current/its-cors-lockdown.md). Before 2026-12-20 the server reflected any Origin.
 *
 * Off by default: with `DMS_CORS_ORIGINS` unset or empty every origin is allowed, as before, so a deploy breaks
 * nothing. Setting it turns the allow-list on (`self` alone: this server's own sites and nothing else). Then allowed:
 *   - the request's own host (a hosted site calling its own address)
 *   - a host this server serves: a hosted site (`sites/`), the tenant hub's root domain, its tenants and their
 *     verified domains (utils/subdomain resolveHost)
 *   - `DMS_PUBLIC_URL`'s origin
 *   - `DMS_CORS_ORIGINS`: comma-separated origins (`https://mitigateny.org`) or subdomain patterns
 *     (`https://*.example.org`, which does not match example.org itself). Sites hosted elsewhere, e.g. Netlify, go here.
 *     `self` adds nothing (it only turns the list on); `*` allows every origin.
 *   - localhost (`localhost`, `*.localhost`, `127.0.0.1`, `[::1]`, any port) when `DMS_CORS_ALLOW_LOCALHOST=1`;
 *     the default is on when NODE_ENV is not `production`, off when it is.
 *
 * With the list on, an Origin that isn't an http(s) origin (`null` from a sandboxed frame or file://) is refused.
 * A refused origin gets no CORS headers, so the browser won't let the page read the answer, and its preflight gets
 * a 403. Requests with no Origin (same-origin pages, the CLI, scripts) are not affected.
 */

const CACHE_MS = 60 * 1000;
const CACHE_MAX = 5000;

const LOCAL_RE = /^(localhost|.+\.localhost|127\.0\.0\.1|\[::1\])$/;

function localhostAllowed() {
  const v = process.env.DMS_CORS_ALLOW_LOCALHOST;
  if (v === '1' || v === 'true') return true;
  if (v === '0' || v === 'false') return false;
  return process.env.NODE_ENV !== 'production';
}

/** DMS_CORS_ORIGINS → { any, exact: Set<origin>, patterns: [{ scheme, suffix }] }; unset or empty → any (off) */
function parseList(raw) {
  const out = { any: false, exact: new Set(), patterns: [] };
  const entries = `${raw || ''}`.split(',').map(s => s.trim().replace(/\/+$/, '').toLowerCase()).filter(Boolean);
  if (!entries.length) out.any = true;
  for (const entry of entries) {
    if (entry === '*') { out.any = true; continue; }
    if (entry === 'self') continue;
    const m = entry.match(/^(https?):\/\/\*\.(.+)$/);
    if (m) out.patterns.push({ scheme: m[1], suffix: `.${m[2]}` });
    else out.exact.add(entry);
  }
  return out;
}

function parseOrigin(origin) {
  try {
    const u = new URL(origin);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return { origin: u.origin.toLowerCase(), scheme: u.protocol.slice(0, -1), hostname: u.hostname.toLowerCase(), host: u.host.toLowerCase() };
  } catch { return null; }
}

/**
 * @param {{ servesHost?: (hostname: string) => boolean }} options - servesHost: whether this server serves a page
 *   on that host name (hosted sites, the hub's tenants and domains)
 * @returns {(origin: string, requestHost?: string) => boolean}
 */
function createCorsCheck({ servesHost = () => false } = {}) {
  const cache = new Map();   // origin|requestHost → { ok, at }

  function decide(o, requestHost) {
    const list = parseList(process.env.DMS_CORS_ORIGINS);
    if (list.any) return true;
    if (requestHost && o.host === `${requestHost}`.toLowerCase()) return true;
    if (list.exact.has(o.origin)) return true;
    if (list.patterns.some(p => p.scheme === o.scheme && o.hostname.endsWith(p.suffix))) return true;
    const pub = process.env.DMS_PUBLIC_URL && parseOrigin(process.env.DMS_PUBLIC_URL);
    if (pub && pub.origin === o.origin) return true;
    if (LOCAL_RE.test(o.hostname)) return localhostAllowed();
    return !!servesHost(o.hostname);
  }

  let listRaw, listAny = true;   // parseList(DMS_CORS_ORIGINS).any, re-read only when the setting changes
  return function isAllowed(origin, requestHost) {
    const raw = process.env.DMS_CORS_ORIGINS;
    if (raw !== listRaw) { listRaw = raw; listAny = parseList(raw).any; }
    // allow-all (unset, empty or `*`) is the old behaviour exactly: any Origin, `null` and malformed ones included
    if (listAny) return true;
    const o = parseOrigin(origin);
    if (!o) return false;
    const key = `${o.origin}|${requestHost || ''}`;
    const now = Date.now();
    const hit = cache.get(key);
    if (hit && now - hit.at < CACHE_MS) return hit.ok;
    const ok = decide(o, requestHost);
    if (cache.size >= CACHE_MAX) cache.clear();
    cache.set(key, { ok, at: now });
    return ok;
  };
}

/** The API's CORS middleware: headers for an allowed origin, a 403 preflight for a refused one. */
function corsMiddleware(isAllowed) {
  return function cors(req, res, next) {
    res.header('Cache-Control', 'no-store,no-cache,must-revalidate');
    const origin = req.get('origin');
    if (origin) {
      res.header('Vary', 'Origin');
      if (isAllowed(origin, req.get('host'))) {
        res.header('Access-Control-Allow-Origin', origin);
        res.header('Access-Control-Allow-Credentials', 'true');
        res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization, X-DMS-App');
        res.header('Access-Control-Allow-Methods', 'GET,PUT,POST,DELETE,PATCH,OPTIONS');
      } else if (req.method === 'OPTIONS') {
        return res.status(403).end();
      }
    }
    if (req.method === 'OPTIONS') return res.end();
    next();
  };
}

/** One startup line: what the server allows, so a missing DMS_CORS_ORIGINS shows in the log. */
function describe() {
  const list = parseList(process.env.DMS_CORS_ORIGINS);
  if (list.any) return '[cors] every origin may call the API with credentials (set DMS_CORS_ORIGINS to turn the allow-list on)';
  const extra = [...list.exact, ...list.patterns.map(p => `${p.scheme}://*${p.suffix}`)];
  return `[cors] allowed: this server's own sites${localhostAllowed() ? ', localhost' : ''}${extra.length ? `, ${extra.join(', ')}` : ' (no others: sites hosted elsewhere, e.g. Netlify, are refused)'}`;
}

module.exports = { createCorsCheck, corsMiddleware, parseList, describe, localhostAllowed };
