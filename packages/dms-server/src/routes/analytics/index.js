'use strict';
/**
 * Web analytics, part of every DMS app (src/dms/planning/tasks/current/platform-web-analytics.md).
 *
 * Public, the collector (registerAnalyticsCollector; index.js mounts it BEFORE the hosted sites, so it
 * answers on every site's own host as well as on the API host):
 *
 *     POST /_dms/visits             { app, type, events: [...] } as text/plain → { ok, inserted, dropped }
 *
 *   The path names nothing a tracker blocklist matches: EasyPrivacy's generic `/analytics/event` rule
 *   blocked the first path, /_dms/analytics/events, for about 22% of MitigateNY's visitors (owner chose a
 *   neutral path, 2026-12-08). The old path still answers, for builds made before the rename.
 *
 *   Writes only the app's analytics table (db/table-resolver.js ensureAnalyticsTable). An event is
 *   dropped when the app has no site row, `type` isn't one of its sites, tracking is off for the app,
 *   the host (the request's Origin, else the page's) belongs to another app (./hosts.js), it is a
 *   developer's host on a production server, or the IP is over its rate. Bots are stored flagged
 *   (decision D3), never dropped.
 *
 * The app's Analytics settings page (registerAnalyticsRoutes), for hub staff (`manage-tenants` on the
 * hub) or the app's own admins (`manage-themes` on its site row, as App settings; decision D5), under
 * `/_dms/apps/:app/analytics`, `/hub/analytics`, and on a multi-tenant server `/tenants/:tenant/analytics`:
 *
 *     GET  <base>                    settings, site types, summary (?days=&type=&offset=), hosts, data environments, exposures
 *     GET  <base>/top                ?dim=pages|referrers|hosts|devices|browsers|os|events|flags&days=&type=&limit=&offset=
 *     GET  <base>/dashboard          ?days=&offset=&type=&f=dim:value (repeatable; dim:!value excludes) — the page's
 *                                    report (store.dashboard; analytics-page-design-a.md)
 *                                    offset: how many windows of `days` back the window ends (0 = now)
 *     POST <base>/settings           { enabled, do_not_track, allowed_hosts }
 *     POST <base>/expose             { pgEnv }       show the analytics in a DataManager (./expose.js)
 *     POST <base>/unexpose           { source_id }   remove that DataManager source (the app's rows stay)
 *     POST <base>/sync               { source_id }   copy now (copy mode)
 *
 * And `headTag(req)`: the SSR page head's `window.__DMS_ANALYTICS__ = { app, type, disabled }` for the
 * site the request's Host shows (decision D2), so the first pageview needs no hydration.
 */
const express = require('express');
const { requireUser } = require('../auth/requestUser');
const { siteCan } = require('../auth');
const domains = require('../domains/store');
const collect = require('./collect');
const hosts = require('./hosts');
const store = require('./store');

const APP_NAME = /^[\w.+-]+$/;
const TYPE_NAME = /^[\w.+-]{1,100}$/;
const hubApp = () => process.env.DMS_APP || process.env.VITE_DMS_APP || '';
const hubType = () => process.env.DMS_TYPE || process.env.VITE_DMS_TYPE || '';
const multiTenant = () => (process.env.DMS_MULTI_TENANT || process.env.VITE_DMS_MULTI_TENANT) === '1';
// a developer's localhost pageviews are stored flagged dev_host, so they stay out of the counts on every
// server (DMS_ANALYTICS_ALLOW_DEV_HOSTS=1 stores them unflagged, for trying the Analytics page locally)
const allowDevHosts = () => process.env.DMS_ANALYTICS_ALLOW_DEV_HOSTS === '1';
const fail = (res, e) => res.status(e.status || 500).json({ error: e.message });

const limiter = collect.createRateLimiter({ max: parseInt(process.env.DMS_ANALYTICS_RATE_PER_MIN, 10) || 120 });
// browser errors (E4) have their own, smaller budget per IP: a page in an error loop sends 10 at most, but many tabs can
const errorLimiter = collect.createRateLimiter({ max: 30 });
// Core Web Vitals (E9): one set per page load
const vitalsLimiter = collect.createRateLimiter({ max: 60 });

function clientIp(req) {
  return collect.normalizeIp(req.ip || (req.socket && req.socket.remoteAddress));
}

function originHost(req) {
  const origin = req.get('origin');
  if (!origin || origin === 'null') return '';
  try { return new URL(origin).hostname.toLowerCase(); } catch { return ''; }
}

/** The collector's work for one request: { status, body }. Exported for tests. */
async function collectEvents(req) {
  let payload;
  try { payload = collect.parseBody(req.body); } catch (e) { return { status: 400, body: { ok: false, error: e.message } }; }
  const { app, type, events, errors, vitals } = payload;
  const drop = (reason) => ({ status: 202, body: { ok: false, inserted: 0, dropped: events.length, ...(errors.length ? { errors: 0 } : {}), reason } });
  if (!events.length && !errors.length && !vitals) return { status: 200, body: { ok: true, inserted: 0, dropped: 0 } };
  if (!APP_NAME.test(app) || !TYPE_NAME.test(type)) return drop('app and type are required');

  const { siteId, types, settings } = await store.readSettings(app);
  if (!siteId) return drop(`no app "${app}" on this server`);
  if (!types.includes(type)) return drop(`"${type}" is not a site of ${app}`);
  if (settings.enabled === false) return drop('tracking is off for this site');

  const ip = clientIp(req);
  if (collect.ipIgnored(ip, process.env.DMS_ANALYTICS_IGNORE_IP)) return drop('ignored IP');
  const allowed = events.length ? limiter.allow(ip || 'unknown', events.length) : 0;
  if (events.length && !allowed) return drop('rate limit');

  const userAgent = req.get('user-agent') || '';
  const fromOrigin = originHost(req);
  const recordedErrors = errors.length ? await collectErrors(payload, { app, ip, userAgent, fromOrigin, settings }) : 0;
  const recordedVitals = vitals ? await collectVitals(payload, { app, ip, userAgent, fromOrigin, settings }) : false;
  const withErrors = (body) => ({ ...body, ...(errors.length ? { errors: recordedErrors } : {}), ...(vitals ? { vitals: recordedVitals } : {}) });
  if (!events.length) return { status: 200, body: withErrors({ ok: true, inserted: 0, dropped: 0 }) };
  const newestChrome = await store.newestChromeFor(app);
  const now = new Date();
  const rows = [];
  const verdicts = new Map();   // host -> { belongs, known }
  for (const event of events.slice(0, allowed)) {
    const row = collect.buildRow(event, { app, type, ip, userAgent, newestChrome }, now);
    if (!row) continue;
    // a browser can't forge Origin; the page's hostname is only the fallback (a beacon from the same origin has none)
    const host = fromOrigin || row.host;
    if (collect.isDevHost(host)) {
      if (!allowDevHosts()) row.flags = row.flags ? `${row.flags},dev_host` : 'dev_host';
    } else {
      if (!verdicts.has(host)) verdicts.set(host, await hosts.hostBelongs(app, host, settings.allowed_hosts));
      const { belongs, known } = verdicts.get(host);
      if (!belongs) {
        if (known) continue;
        row.flags = row.flags ? `${row.flags},unverified_host` : 'unverified_host';
      }
    }
    rows.push(row);
  }
  const inserted = await store.insertRows(app, rows);
  return { status: 200, body: withErrors({ ok: true, inserted, dropped: events.length - inserted }) };
}

/**
 * A page's browser errors (plat_observability E4) → telemetry/errors.js recordClient; how many were recorded. The
 * visits' drops apply (unknown app or site, tracking off, ignored IP: checked by the caller), and: a crawler's user
 * agent, a developer's host (unless DMS_ANALYTICS_ALLOW_DEV_HOSTS=1), a host that belongs to another app, and more
 * than 30 a minute from one IP.
 */
async function collectErrors({ errors, release }, { app, ip, userAgent, fromOrigin, settings }) {
  if (collect.isBotAgent(userAgent)) return 0;
  const host = fromOrigin || String(errors[0].host || '').toLowerCase();
  if (!host) return 0;
  if (collect.isDevHost(host)) { if (!allowDevHosts()) return 0; }
  else {
    const { belongs, known } = await hosts.hostBelongs(app, host, settings.allowed_hosts);
    if (!belongs && known) return 0;
  }
  const n = errorLimiter.allow(ip || 'unknown', errors.length);
  const { browser } = collect.parseUserAgent(userAgent);
  const major = (/(?:Edg|OPR|Firefox|FxiOS|Chrome|CriOS|Version)\/(\d+)/.exec(userAgent) || [])[1];
  const errorsModule = require('../../telemetry/errors');
  let recorded = 0;
  for (const e of errors.slice(0, n)) {
    if (errorsModule.recordClient(e, { app, release, browser: major ? `${browser} ${major}` : browser })) recorded++;
  }
  return recorded;
}

/**
 * One page load's Core Web Vitals (plat_observability E9) → telemetry/vitals.js; whether they were recorded. The same
 * drops as browser errors, and at most 60 a minute from one IP (a page sends one set per load).
 */
async function collectVitals({ vitals }, { app, ip, userAgent, fromOrigin, settings }) {
  if (collect.isBotAgent(userAgent)) return false;
  const host = fromOrigin || String(vitals.host || '').toLowerCase();
  if (!host) return false;
  if (collect.isDevHost(host)) { if (!allowDevHosts()) return false; }
  else {
    const { belongs, known } = await hosts.hostBelongs(app, host, settings.allowed_hosts);
    if (!belongs && known) return false;
  }
  if (!vitalsLimiter.allow(ip || 'unknown', 1)) return false;
  return require('../../telemetry/vitals').record(vitals, { app, userAgent });
}

function registerAnalyticsCollector(app, { sitesDir } = {}) {
  hosts.setSitesDir(sitesDir || null);
  const parse = express.text({ type: () => true, limit: '64kb' });
  const cors = (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    res.set('Cache-Control', 'no-store');
  };
  const paths = ['/_dms/visits', '/_dms/analytics/events'];
  app.options(paths, (req, res) => { cors(req, res); res.status(204).end(); });
  app.post(paths, parse, async (req, res) => {
    cors(req, res);
    try {
      const { status, body } = await collectEvents(req);
      res.status(status).json(body);
    } catch (e) {
      console.error(`[analytics] collector: ${e.message}`);
      res.status(500).json({ ok: false, error: 'could not record' });
    }
  });
}

// ── the Settings page's routes ──────────────────────────────────────────────────────────────────

/** The app the request is about, after judging the caller; null once answered. */
async function editable(req, res) {
  const user = requireUser(req, res);
  if (!user) return null;
  let app = hubApp();
  if (req.params.app !== undefined) {
    app = req.params.app;
    if (!APP_NAME.test(app) || !(await store.siteRowOf(app))) { res.status(404).json({ error: `no app "${app}" on this server` }); return null; }
  } else if (req.params.tenant !== undefined) {
    const row = await domains.tenantBySubdomain(req.params.tenant, { fresh: true });
    if (!row || !row.data.app) { res.status(404).json({ error: `no tenant "${req.params.tenant}"` }); return null; }
    app = row.data.app;
  }
  const isStaff = multiTenant() && await siteCan(hubApp(), user, ['manage-tenants']);
  if (!isStaff && !(await siteCan(app, user, ['manage-themes']))) {
    res.status(403).json({ error: 'Not authorized: needs manage-themes on this site' });
    return null;
  }
  return { app, user };
}

async function describe(app, { days, type, offset }) {
  const expose = require('./expose');
  const { settings, types } = await store.readSettings(app, { fresh: true });
  const [summary, pgEnvs, exposures] = await Promise.all([
    store.summary(app, { days, type, offset }),
    expose.attachedPgEnvs(app).catch(() => []),
    expose.describeExposures(app, settings.exposures || []),
  ]);
  return {
    app,
    settings: { enabled: settings.enabled !== false, do_not_track: Boolean(settings.do_not_track), allowed_hosts: settings.allowed_hosts || [] },
    types,
    hosted_hosts: hosts.hostedHostsByApp().get(app) || [],
    summary,
    pgEnvs: pgEnvs.filter(p => !exposures.some(e => e.pgEnv === p)),
    exposures,
  };
}

function registerAnalyticsRoutes(app) {
  const bases = [...(multiTenant() ? ['/tenants/:tenant/analytics'] : []), '/hub/analytics', '/_dms/apps/:app/analytics'];
  const handle = (fn) => async (req, res) => {
    try {
      const who = await editable(req, res);
      if (!who) return;
      res.json(await fn(who, req));
    } catch (e) { fail(res, e); }
  };
  for (const base of bases) {
    app.get(base, handle((who, req) => describe(who.app, { days: req.query.days, type: req.query.type, offset: req.query.offset })));
    app.get(`${base}/top`, handle((who, req) => store.top(who.app, { dim: req.query.dim, days: req.query.days, type: req.query.type, limit: req.query.limit, offset: req.query.offset })));
    app.get(`${base}/dashboard`, handle((who, req) => store.dashboard(who.app, { days: req.query.days, type: req.query.type, offset: req.query.offset, filters: req.query.f })));
    app.post(`${base}/settings`, handle(async (who, req) => {
      const body = req.body || {};
      const patch = {};
      for (const k of ['enabled', 'do_not_track', 'allowed_hosts']) if (k in body) patch[k] = body[k];
      await store.writeSettings(who.app, patch, who.user);
      console.log(`[analytics] ${who.app} settings saved by ${who.user.email}`);
      return describe(who.app, {});
    }));
    app.post(`${base}/expose`, handle(async (who, req) => {
      await require('./expose').expose({ app: who.app, pgEnv: (req.body || {}).pgEnv, user: who.user });
      return describe(who.app, {});
    }));
    app.post(`${base}/unexpose`, handle(async (who, req) => {
      await require('./expose').unexpose({ app: who.app, sourceId: (req.body || {}).source_id, user: who.user });
      return describe(who.app, {});
    }));
    app.post(`${base}/sync`, handle(async (who, req) => {
      const expose = require('./expose');
      const { settings } = await store.readSettings(who.app, { fresh: true });
      const e = (settings.exposures || []).find(x => +x.source_id === +(req.body || {}).source_id);
      if (!e) throw store.refuse(404, 'No such DataManager source for this site\'s analytics');
      const result = await expose.syncCopy(who.app, e);
      return { ...result, ...(await describe(who.app, {})) };
    }));
  }
}

const esc = (s) => `${s}`.replace(/[<>&\u2028\u2029]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** The SSR head's analytics line for the site a request shows; '' when there's nothing to track. */
async function headTag(req) {
  const app = await require('../appSettings/store').appForHost(req.headers.host || '');
  const type = hubType();
  if (!app || !type) return '';
  const { siteId, settings } = await store.readSettings(app);
  if (!siteId) return '';
  const config = { app, type, ...(settings.enabled === false ? { disabled: true } : {}), ...(settings.do_not_track ? { doNotTrack: true } : {}) };
  return `<script>window.__DMS_ANALYTICS__=${esc(JSON.stringify(config))}</script>`;
}

module.exports = { registerAnalyticsCollector, registerAnalyticsRoutes, collectEvents, headTag };
