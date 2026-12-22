'use strict';
/**
 * Pure helpers for the web analytics collector: a tracker payload → rows of the app's analytics table
 * (db/table-resolver.js buildAnalyticsTableSQL). No database, no Express, so tests can cover them
 * directly. Moved from dms-template's data-types/analytics/collect.js
 * (src/dms/planning/tasks/current/platform-web-analytics.md).
 *
 * Payload (the tracker, dms-template public/analytics.js → POST /_dms/visits), sent as a
 * JSON string with Content-Type text/plain (navigator.sendBeacon's default, and a CORS "simple
 * request", so no preflight):
 *
 *   { app, type, events: [ { name, url, referrer, title, hostname, screen, language, session_id, ts,
 *                            bot_hint?, props? }, … ],
 *     errors?: [ { kind, type, message, stack, route, host }, … ], release?,
 *     vitals?: { path, lcp, inp, cls, ttfb, host } }
 *
 * `errors` are the page's browser errors (plat_observability E4): recorded in the telemetry tables
 * (telemetry/errors.js recordClient), never in the analytics table. `vitals` are one page load's Core Web Vitals
 * (E9, telemetry/vitals.js), sent once, when the page is first hidden.
 */
const net = require('net');

const MAX_BATCH = 50;
const MAX_ERRORS = 10;   // the tracker sends at most 10 per page load
// Client timestamps are trusted within this window (batched events are a few seconds old at most);
// anything outside it is stamped with the server's clock.
const MAX_EVENT_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

const BOT_RE = /bot\b|crawl|spider|slurp|bingpreview|headlesschrome|lighthouse|pagespeed|pingdom|uptime|monitor|curl\/|wget\/|python-requests|axios\//i;
const UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
const DESKTOP_OS = ['Windows', 'Mac OS', 'Linux', 'Chrome OS'];
const MOBILE_OS = ['iOS', 'Android OS'];

// The columns the collector writes, in INSERT order. id, import_key and the defaults are the table's.
const INSERT_COLUMNS = [
  'app', 'type', 'created_at', 'session_id', 'event_name',
  'url_path', 'url_query', 'page_title', 'host',
  'referrer_domain', 'referrer_path', 'referrer_query',
  'screen', 'language', 'browser', 'os', 'device', 'ip', 'user_agent',
  ...UTM, 'flags', 'bot', 'data',
];

// Longest value kept per text column; longer ones are cut (the tables are text, so this is a guard
// against junk, not a schema limit).
const MAX_LENGTH = {
  type: 100, session_id: 64, event_name: 100, url_path: 2000, url_query: 2000, page_title: 500, host: 255,
  referrer_domain: 255, referrer_path: 2000, referrer_query: 2000, screen: 20, language: 35,
  browser: 40, os: 40, device: 20, user_agent: 1000,
  utm_source: 255, utm_medium: 255, utm_campaign: 255, utm_term: 255, utm_content: 255,
};

/** Request body → { app, type, events }. Throws a plain-language Error on a bad body. */
function parseBody(body) {
  let parsed = body;
  if (Buffer.isBuffer(parsed)) parsed = parsed.toString('utf8');
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch { throw new Error('body is not JSON'); }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('expected { app, type, events: [...] }');
  if (!Array.isArray(parsed.events)) throw new Error('expected { app, type, events: [...] }');
  if (parsed.events.length > MAX_BATCH) throw new Error(`at most ${MAX_BATCH} events per request`);
  const errors = Array.isArray(parsed.errors) ? parsed.errors.filter(e => e && typeof e === 'object' && !Array.isArray(e)).slice(0, MAX_ERRORS) : [];
  return {
    app: typeof parsed.app === 'string' ? parsed.app.trim() : '',
    // the site's instance name ('prod'). A site row's whole type ('prod:site') is accepted too: DmsSite's
    // configure() sent that from 2026-12-08's builds, and every pageview was dropped until this read it
    type: typeof parsed.type === 'string' ? parsed.type.trim().replace(/:site$/, '') : '',
    events: parsed.events.filter(e => e && typeof e === 'object' && !Array.isArray(e)),
    errors,
    release: typeof parsed.release === 'string' ? parsed.release.trim().slice(0, 100) : '',
    vitals: parsed.vitals && typeof parsed.vitals === 'object' && !Array.isArray(parsed.vitals) ? {
      path: typeof parsed.vitals.path === 'string' ? parsed.vitals.path.slice(0, 2000) : '/',
      host: typeof parsed.vitals.host === 'string' ? parsed.vitals.host.slice(0, 255) : '',
      lcp: parsed.vitals.lcp, inp: parsed.vitals.inp, cls: parsed.vitals.cls, ttfb: parsed.vitals.ttfb,
    } : null,
  };
}

/**
 * Whether `host` matches one of `patterns`: exact names, or '*.example.org' for any subdomain (not the
 * bare domain), the same rule as dms-server's site hosts.
 */
function hostMatches(host, patterns) {
  const h = String(host || '').toLowerCase();
  if (!h || !Array.isArray(patterns)) return false;
  return patterns.some((p) => {
    const pat = String(p || '').trim().toLowerCase();
    if (!pat) return false;
    if (pat.startsWith('*.')) return h.endsWith(pat.slice(1)) && h.length > pat.length - 1;
    return h === pat;
  });
}

/** Comma/space/newline-separated text or an array → a clean list of host patterns. Throws on a bad one. */
function parseHostList(value) {
  const list = Array.isArray(value) ? value : String(value || '').split(/[\s,]+/);
  const out = [];
  for (const raw of list) {
    const p = String(raw || '').trim().toLowerCase();
    if (!p) continue;
    if (!/^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(p)) {
      throw new Error(`not a host name or *.wildcard: ${JSON.stringify(raw)}`);
    }
    if (!out.includes(p)) out.push(p);
  }
  return out;
}

/** localhost, *.localhost, and bare IP hosts: a developer's machine, never a real visitor's site. */
function isDevHost(host) {
  const h = String(host || '').toLowerCase();
  return h === 'localhost' || h.endsWith('.localhost') || net.isIP(h) > 0;
}

function isBotAgent(userAgent) {
  return !userAgent || BOT_RE.test(userAgent);
}

// ── stale browsers ──────────────────────────────────────────────────────────────────────────────
// Chrome and Edge update themselves, so a real visitor's browser is within a release or two of the newest.
// A crawler often pins one old build: the 2026-12 MitigateNY one sent Chrome 145 from Linux datacenter
// ranges while visitors were on 158. "Newest" comes from the app's own traffic, never a hard-coded version.
// Browsers built on Chromium that report an older Chrome number on purpose (Samsung Internet, in-app web
// views, …) are left out of the rule.
const STALE_LAG = 8;   // releases behind the newest in use: about 8 months
const CHROMIUM_FORK_RE = /SamsungBrowser|UCBrowser|YaBrowser|QQBrowser|MiuiBrowser|HuaweiBrowser|Silk\/|OPR\/|Vivaldi|Electron\/|; wv\)/i;

/** The Chrome major version of a plain Chrome or Edge user agent, else null. */
function chromeMajor(userAgent) {
  if (!userAgent || CHROMIUM_FORK_RE.test(userAgent)) return null;
  const m = /\bChrome\/(\d+)\./.exec(userAgent);
  return m ? parseInt(m[1], 10) : null;
}

/**
 * The newest Chrome major in real use, from [userAgent, rows] counts: the highest version with at least
 * 20 rows and 1% of the Chrome rows (so one spoofed "Chrome/999" doesn't move it). null when too few.
 */
function newestChromeMajor(counts) {
  const byMajor = new Map();
  let total = 0;
  for (const [ua, n] of counts) {
    const major = chromeMajor(ua);
    if (major == null) continue;
    byMajor.set(major, (byMajor.get(major) || 0) + Number(n));
    total += Number(n);
  }
  const min = Math.max(20, total * 0.01);
  const used = [...byMajor].filter(([, n]) => n >= min).map(([major]) => major);
  return used.length ? Math.max(...used) : null;
}

/** A plain Chrome / Edge more than STALE_LAG releases behind `newest`. */
function isStaleBrowser(userAgent, newest) {
  const major = chromeMajor(userAgent);
  return Boolean(newest) && major != null && major < newest - STALE_LAG;
}

/** A row is a bot when any of its flags is a bot_ reason (the other flags are about where it came from). */
function hasBotFlag(flags) {
  return String(flags || '').split(',').some(f => f.startsWith('bot_'));
}

function parseUserAgent(ua) {
  if (!ua) return { browser: 'Unknown', os: 'Unknown' };
  // Order matters: iPhone/iPad UAs say "like Mac OS X", Android UAs say "Linux".
  let os = 'Unknown';
  if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS';
  else if (/Android/.test(ua)) os = 'Android OS';
  else if (/Windows/.test(ua)) os = 'Windows';
  else if (/CrOS/.test(ua)) os = 'Chrome OS';
  else if (/Mac OS X|Macintosh/.test(ua)) os = 'Mac OS';
  else if (/Linux/.test(ua)) os = 'Linux';

  // Edge and Opera UAs also say "Chrome"; Chrome UAs also say "Safari".
  let browser = 'Unknown';
  if (/Edg(e|A|iOS)?\//.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/.test(ua)) browser = 'Opera';
  else if (/Firefox\/|FxiOS\//.test(ua)) browser = 'Firefox';
  else if (/Chrome\/|CriOS\//.test(ua)) browser = 'Chrome';
  else if (/Safari\//.test(ua)) browser = 'Safari';
  return { browser, os };
}

const screenWidth = (screen) => parseInt(String(screen || '').split('x')[0], 10);

/** 'WxH' screen + OS → desktop | laptop | tablet | mobile (the legacy collector's thresholds). */
function getDevice(screen, os) {
  const width = screenWidth(screen);
  if (MOBILE_OS.includes(os)) return width > 479 ? 'tablet' : 'mobile';
  if (!Number.isFinite(width)) return null;
  if (os === 'Chrome OS') return 'laptop';
  if (width >= 1920) return 'desktop';
  if (width >= 1024) return 'laptop';
  if (width >= 479) return 'tablet';
  return 'mobile';
}

/**
 * The bot flags for one event (platform-web-analytics.md §4; stored, never dropped, D3):
 *   bot_ua        the user agent is missing or names a crawler / monitor / headless browser
 *   bot_viewport  a desktop OS with a screen under 479 px wide. The 2026-11 MitigateNY crawler (4 Chrome
 *                 UAs on Windows/Mac, a new /16 per visit) carried it on every row; real traffic didn't.
 *   bot_hint      the tracker said so (its own checks)
 *   bot_stale     a plain Chrome / Edge more than STALE_LAG releases behind the newest in the app's traffic
 *                 (`newestChrome`; the rule is off until the app has enough traffic to know it)
 * Any of them sets the row's `bot` column.
 */
function botFlags({ userAgent, os, screen, hint, newestChrome = null }) {
  const flags = [];
  if (isBotAgent(userAgent)) flags.push('bot_ua');
  const width = screenWidth(screen);
  if (DESKTOP_OS.includes(os) && Number.isFinite(width) && width < 479) flags.push('bot_viewport');
  if (hint) flags.push('bot_hint');
  if (isStaleBrowser(userAgent, newestChrome)) flags.push('bot_stale');
  return flags;
}

function normalizeIp(ip) {
  if (!ip) return null;
  let s = String(ip).trim();
  if (s === '::1') s = '127.0.0.1';
  s = s.replace(/^::ffff:/, '');
  return net.isIP(s) ? s : null;
}

/** IP in an ignore list ('1.2.3.4, 10.0.0.0/8'); IPv4 CIDR only. */
function ipIgnored(ip, list) {
  if (!ip || !list) return false;
  const entries = String(list).split(',').map(s => s.trim()).filter(Boolean);
  const toInt = (a) => a.split('.').reduce((n, o) => (n << 8) + parseInt(o, 10), 0) >>> 0;
  return entries.some((e) => {
    if (e === ip) return true;
    if (!e.includes('/') || !net.isIPv4(ip)) return false;
    const [range, bits] = e.split('/');
    if (!net.isIPv4(range)) return false;
    const mask = Number(bits) === 0 ? 0 : (~0 << (32 - Number(bits))) >>> 0;
    return (toInt(ip) & mask) === (toInt(range) & mask);
  });
}

function safeDecodeURI(s) {
  try { return decodeURI(s); } catch { return s; }
}

function clip(column, value) {
  if (value === undefined || value === null) return null;
  const s = String(value);
  const max = MAX_LENGTH[column];
  return max && s.length > max ? s.slice(0, max) : s;
}

/**
 * One tracker event → a row object keyed by INSERT_COLUMNS, or null when it can't be stored (no page
 * URL or no session). `client` = { app, type, ip, userAgent, newestChrome } from the request (newestChrome:
 * store.newestChromeFor, for bot_stale); `now` = Date.
 * `created_at` is an ISO string (both databases take it; SQLite compares it as text).
 */
function buildRow(event, client, now = new Date()) {
  const sessionId = typeof event.session_id === 'string' ? event.session_id.trim() : '';
  if (!sessionId || typeof event.url !== 'string' || !event.url) return null;

  const hostname = typeof event.hostname === 'string' ? event.hostname.toLowerCase() : '';
  const base = hostname ? `https://${hostname}` : 'https://localhost';
  let page;
  try { page = new URL(event.url, base); } catch { return null; }
  const host = hostname || page.hostname;

  let referrerPath = '', referrerQuery = '', referrerDomain = '';
  if (typeof event.referrer === 'string' && event.referrer) {
    try {
      const ref = new URL(event.referrer, base);
      referrerPath = safeDecodeURI(ref.pathname);
      referrerQuery = ref.search.slice(1);
      referrerDomain = ref.hostname.replace(/^www\./, '');
    } catch { /* unparseable referrer: leave blank */ }
  }

  let createdAt = now;
  const ts = Number(event.ts);
  if (Number.isFinite(ts) && ts <= now.getTime() + MAX_CLOCK_SKEW_MS && ts >= now.getTime() - MAX_EVENT_AGE_MS) {
    createdAt = new Date(ts);
  }

  const { browser, os } = parseUserAgent(client.userAgent);
  const screen = typeof event.screen === 'string' ? event.screen : null;
  const q = page.searchParams;
  const props = event.props && typeof event.props === 'object' && !Array.isArray(event.props) ? event.props : null;

  const row = {
    app: client.app,
    type: client.type,
    created_at: createdAt.toISOString(),
    session_id: sessionId,
    event_name: typeof event.name === 'string' && event.name ? event.name : 'pageview',
    url_path: safeDecodeURI(page.pathname + page.hash),
    url_query: page.search.slice(1),
    page_title: typeof event.title === 'string' ? event.title : null,
    host,
    referrer_domain: referrerDomain,
    referrer_path: referrerPath,
    referrer_query: referrerQuery,
    screen,
    language: typeof event.language === 'string' ? event.language : null,
    browser,
    os,
    device: getDevice(screen, os),
    ip: client.ip || null,
    user_agent: client.userAgent || null,
    flags: botFlags({ userAgent: client.userAgent, os, screen, hint: Boolean(event.bot_hint), newestChrome: client.newestChrome }).join(','),
    data: props ? JSON.stringify(props).length <= 4000 ? props : null : null,
  };
  row.bot = hasBotFlag(row.flags);
  for (const k of UTM) row[k] = q.get(k);
  for (const k of Object.keys(MAX_LENGTH)) row[k] = clip(k, row[k]);
  return row;
}

/**
 * Fixed-window counter per key: allow(key, n) → how many of n events may go through now. In memory,
 * per server process; it stops a runaway tab, not a determined attacker.
 */
function createRateLimiter({ windowMs = 60_000, max = 120, clock = Date.now } = {}) {
  const buckets = new Map();
  return {
    allow(key, n = 1) {
      const t = clock();
      let b = buckets.get(key);
      if (!b || t - b.start >= windowMs) {
        b = { start: t, count: 0 };
        buckets.set(key, b);
        if (buckets.size > 50_000) { // drop expired buckets now and then
          for (const [k, v] of buckets) if (t - v.start >= windowMs) buckets.delete(k);
        }
      }
      const ok = Math.max(0, Math.min(n, max - b.count));
      b.count += ok;
      return ok;
    },
  };
}

module.exports = {
  MAX_BATCH,
  MAX_ERRORS,
  INSERT_COLUMNS,
  UTM,
  parseBody,
  hostMatches,
  parseHostList,
  isDevHost,
  isBotAgent,
  parseUserAgent,
  getDevice,
  botFlags,
  chromeMajor,
  newestChromeMajor,
  isStaleBrowser,
  hasBotFlag,
  STALE_LAG,
  normalizeIp,
  ipIgnored,
  buildRow,
  createRateLimiter,
};
