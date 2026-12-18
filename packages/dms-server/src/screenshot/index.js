'use strict';
/**
 * page_screenshot (agent-design-systems-full-method.md, P8): a page of the site, or a file of one of its static apps,
 * rendered in headless Chromium and returned as images, so an agent can look at what it made.
 *
 *   POST /_dms/screenshot/:app
 *        { path }                       a page of the site: "/bakery/home" (a path), or a full URL on the site's own
 *                                       host (see ./origins.js; anything else is refused)
 *        { static_app, file?, source? } a file of a static app ("design-system/theme.html"; default its entry), on the
 *                                       content origin. source: "working" (the files as they are now, for someone who
 *                                       may edit the app; the default for them) or "live" (what visitors see)
 *        widths?    [1280, 390] by default; each 320 to 1920
 *        full_page? the whole page, cut at DMS_SCREENSHOT_MAX_HEIGHT; else one window, from `y` (default 0)
 *        as_user?   render signed in as the caller (a site page only); otherwise signed out
 *        draft?     the path is a page's draft through the page editor (dms-mcp gives the edit route, for a page never
 *                   published or when asked): needs as_user; the editor's own controls (data-dms-edit-chrome) are hidden,
 *                   and the answer says which it rendered: `rendered: "draft"`, or "published" when the editor sent the
 *                   caller on to the page (they may not edit it)
 *        site_origin?  the site address the caller sees (the MCP's public host): used when it is one of the site's
 *        → { url, rendered_as, rendered?, source?, images: [{ width, height, page_height, truncated, scaled, mime, data (base64),
 *            status, blocked, final_url, edit_chrome_hidden? }] }
 *   GET  /_dms/screenshot/:app/shots?static_app=<instance>
 *        → { shots: { <file path>: { desktop: ISO time, mobile: ISO time } } }: when each file was last screenshotted,
 *          as the working files (design_check compares it with each file's last change)
 *
 * Who may: anyone signed in, for a signed-out render of a site page (it shows what any visitor sees) and for a static
 * app's live files; the working files need edit-app on the app. `as_user` renders with a session made for the caller
 * alone, good for a few minutes, never shown to anyone and dropped with the browser context. A static app's files are
 * always read as a signed-out visitor reads them (the content origin never sees a session).
 *
 * Limits: DMS_SCREENSHOT_CONCURRENCY renders at once (2) and a short queue, DMS_SCREENSHOT_PER_USER requests per user
 * per 10 minutes (30), DMS_SCREENSHOT_TIMEOUT_MS per request (45 s), DMS_SCREENSHOT_MAX_HEIGHT (4000 px) and
 * DMS_SCREENSHOT_MAX_BYTES per image (3 MB; a larger one is scaled down).
 */
const fs = require('fs');
const path = require('path');
const origins = require('./origins');

const APP = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const INSTANCE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const DEFAULT_WIDTHS = [1280, 390];
const SESSION_SECONDS = 5 * 60;

const envInt = (name, dflt, min = 1, max = Infinity) => {
  const n = parseInt(process.env[name], 10);
  return Number.isInteger(n) && n >= min ? Math.min(n, max) : dflt;
};
const limits = () => ({
  concurrency: envInt('DMS_SCREENSHOT_CONCURRENCY', 2, 1, 16),
  perUser: envInt('DMS_SCREENSHOT_PER_USER', 30, 1, 10000),
  timeoutMs: envInt('DMS_SCREENSHOT_TIMEOUT_MS', 45_000, 5000, 300_000),
  maxHeight: envInt('DMS_SCREENSHOT_MAX_HEIGHT', 4000, 800, 20_000),
  maxBytes: envInt('DMS_SCREENSHOT_MAX_BYTES', 3 * 1024 * 1024, 200_000, 20 * 1024 * 1024),
});

const bad = (message, status = 400, code) => Object.assign(new Error(message), { status, ...(code ? { code } : {}) });

// ---- a small gate: N at once, a short queue -------------------------------------------------------------------

function gate() {
  let running = 0;
  const queue = [];
  const next = () => { if (running < limits().concurrency && queue.length) { running++; queue.shift()(); } };
  return async (fn) => {
    if (queue.length >= limits().concurrency * 4) throw bad('The screenshot service is busy; try again in a minute.', 503, 'busy');
    await new Promise((r) => { queue.push(r); next(); });
    try { return await fn(); } finally { running--; next(); }
  };
}

// ---- where each file was last looked at ------------------------------------------------------------------------

function shotStore(dir) {
  const cache = new Map();
  const file = (siteApp) => path.join(dir(), `${siteApp}.json`);
  const read = (siteApp) => {
    if (!cache.has(siteApp)) {
      let v = {};
      try { v = JSON.parse(fs.readFileSync(file(siteApp), 'utf8')) || {}; } catch { /* none yet */ }
      cache.set(siteApp, v);
    }
    return cache.get(siteApp);
  };
  return {
    record(siteApp, instance, filePath, widths, at = new Date()) {
      const all = read(siteApp);
      const inst = (all[instance] = all[instance] || {});
      const entry = (inst[filePath] = inst[filePath] || {});
      for (const w of widths) entry[w < 600 ? 'mobile' : 'desktop'] = at.toISOString();
      try {
        fs.mkdirSync(dir(), { recursive: true });
        fs.writeFileSync(file(siteApp), JSON.stringify(all));
      } catch (e) { console.warn('[screenshot] could not save the record:', e.message); }
    },
    of(siteApp, instance) { return read(siteApp)[instance] || {}; },
  };
}

// ---- the routes ----------------------------------------------------------------------------------------------

/**
 * Mounts the routes. Injectable for the tests: `controller`, `authorize`, `render(url, options)` (default ./render.js),
 * `sessionFor(user)` (a short-lived token for the caller), `appForHost(host)`, `proxy(url)`, `shotsDir()`.
 * @param {{ port: () => number|string }} options - the port this server answers on (its own origin)
 */
function registerScreenshotRoutes(app, {
  port, controller, authorize, render, sessionFor, appForHost, proxy, shotsDir,
} = {}) {
  if (!controller) controller = require('../routes/dms/dms.route').controller;
  if (!authorize) ({ authorize } = require('../routes/auth'));
  if (!render) render = (url, opts) => require('./render').renderShots(url, opts);
  if (!sessionFor) sessionFor = defaultSessionFor;
  if (!proxy) {
    proxy = async (url, accept) => {
      const { guardedFetch } = require('../file_intake/guard');
      const { PROXY_MAX_BYTES, PROXY_UA } = require('./render');
      return guardedFetch(url, { maxBytes: PROXY_MAX_BYTES, timeoutMs: 10_000, headers: { 'User-Agent': PROXY_UA, Accept: accept || '*/*' } });
    };
  }
  const shots = shotStore(shotsDir || (() => require('../utils/var-dir').varDir('screenshots')));
  const run = gate();
  const { requireUser } = require('../routes/auth/requestUser');
  const releases = require('../app_content/releases');
  const content = require('../app_content');

  const fail = (res, e) => {
    if (!e.status || e.status >= 500 && e.status !== 501 && e.status !== 503) console.error('[screenshot]', e.stack || e.message);
    res.status(e.status || 500).json({ error: e.status ? e.message : `Server error: ${e.message}`, ...(e.code ? { code: e.code } : {}) });
  };

  const recent = new Map();   // user id → [times]
  const allow = (user) => {
    const now = Date.now();
    const list = (recent.get(String(user.id)) || []).filter((t) => t > now - 10 * 60 * 1000);
    if (list.length >= limits().perUser) return false;
    list.push(now);
    recent.set(String(user.id), list);
    if (recent.size > 5000) recent.clear();
    return true;
  };

  const may = async (siteApp, instance, verb, user) => {
    const d = await authorize({ row: { id: null, app: siteApp, type: `${instance}|file`, data: {} }, verb, user, app: siteApp, fresh: true });
    return !!(d && d.allow);
  };

  /** The site origin to render on: the caller's site_origin when it is one of the site's, else this server's own. */
  const siteOrigin = async (siteApp, asked) => {
    const opts = { port, appForHost };
    if (asked && await origins.isSiteOrigin(asked, siteApp, opts)) return origins.originOf(asked);
    // a hub shows a tenant's site by its host: never fall back to the server's own address there
    if (asked && require('../utils/subdomain').rootDomain()) {
      throw bad(`${asked} isn't one of ${siteApp}'s addresses on this hub.`, 400, 'not_this_site');
    }
    return origins.selfOrigins(port)[0] || null;
  };

  app.post('/_dms/screenshot/:app', async (req, res) => {
    try {
      const user = requireUser(req, res);
      if (!user) return;
      const siteApp = req.params.app;
      if (!APP.test(siteApp || '')) throw bad('Bad app name');
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const L = limits();

      const widths = body.widths == null ? DEFAULT_WIDTHS : (Array.isArray(body.widths) ? body.widths : [body.widths]).map(Number);
      if (!widths.length || widths.length > 3 || widths.some((w) => !Number.isInteger(w) || w < 320 || w > 1920)) throw bad('widths: one to three widths in px, each 320 to 1920 (e.g. [1280, 390]).');
      const y = body.y == null ? 0 : Number(body.y);
      if (!Number.isInteger(y) || y < 0 || y > 100_000) throw bad('y: a whole number of px from the top.');
      const fullPage = body.full_page === true;
      const asUser = body.as_user === true;
      const draft = body.draft === true;
      if (draft && !asUser) throw bad('draft: a page\'s draft is shown only to someone who may edit it; give as_user too.');
      if (draft && body.static_app != null) throw bad('draft: a site page only (a static app has source: "working").');

      // what to open, and the origins the page may load from
      const base = await siteOrigin(siteApp, typeof body.site_origin === 'string' ? body.site_origin : null);
      if (!base) throw bad('This server can\'t open its own pages (no port).', 500);
      const allowed = new Set([...origins.fixedSiteOrigins(port), base]);
      let url, shown, source = null, record = null;
      if (body.static_app != null) {
        const instance = String(body.static_app);
        if (!INSTANCE.test(instance)) throw bad(`static_app: "${instance}" isn't an app's name.`);
        const pattern = await releases.findPattern(controller, siteApp, instance);
        if (!pattern || pattern.data.pattern_type !== 'static_app') throw bad(`No static app "${instance}" on ${siteApp}.`, 404);
        let file = body.file == null || body.file === '' ? '' : content.normalizeAppPath(String(body.file).replace(/^\/+/, ''));
        if (file === null || (file && file.endsWith('/'))) throw bad(`file: "${body.file}" isn't a file path in the app.`);
        if (asUser) throw bad('as_user: a static app\'s files are always shown as a visitor sees them; leave it out.');
        const editor = await may(siteApp, instance, 'edit-app', user);
        source = body.source == null ? (editor ? 'working' : 'live') : String(body.source);
        if (!['working', 'live'].includes(source)) throw bad('source: "working" or "live".');
        if (source === 'working' && !editor) throw bad('Not authorized: the working files need edit-app on this app; use source "live".', 403);
        if (source === 'live' && !(await may(siteApp, instance, 'read', user))) throw bad('Not authorized to read this app.', 403);
        const origin = origins.contentOriginFor(base, siteApp, instance);
        if (!origin) throw bad('This server isn\'t set up to show static apps (no content origin).', 409);
        allowed.add(origin);
        const enc = `${encodeURIComponent(siteApp)}/${encodeURIComponent(instance)}/${file.split('/').map(encodeURIComponent).join('/')}`;
        if (source === 'working') {
          const { token } = releases.previewToken(siteApp, instance);
          url = `${origin}/_app_preview/${token}/${enc}`;
          shown = `${origin}/_app_preview/…/${enc}`;
        } else {
          url = `${origin}/_app/${enc}`;
          shown = url;
        }
        // what design_check reads: the working files, looked at (live counts when nothing is published yet)
        const working = source === 'working' || !(await releases.liveState(controller, siteApp, instance)).release;
        if (working) record = { instance, file: file || null };
      } else {
        const raw = typeof body.path === 'string' ? body.path.trim() : '';
        if (!raw) throw bad('path: a page of the site ("/bakery/home"), or static_app (and file) for a design system\'s page.');
        if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('//')) {
          const o = origins.originOf(raw);
          if (!o || !(await origins.isSiteOrigin(o, siteApp, { port, appForHost }))) {
            throw bad(`${raw} isn't on this site. page_screenshot opens only the site's own pages (give a path like "/home") and its static apps.`, 400, 'not_this_site');
          }
          url = new URL(raw).href;
          allowed.add(o);
        } else {
          if (!raw.startsWith('/')) throw bad('path: start it with "/", e.g. "/home".');
          url = new URL(raw, base).href;
          if (new URL(url).origin !== base) throw bad('path: a path on the site, e.g. "/home".');
        }
        shown = url;
      }
      if (!allow(user)) throw bad('Too many screenshots; wait a few minutes.', 429, 'rate_limited');

      const target = new URL(url).origin;
      const token = asUser ? await sessionFor(user) : null;
      if (asUser && !token) throw bad('Couldn\'t make a session for you; render signed out instead.', 500);
      const started = Date.now();
      const images = await run(() => render(url, {
        allowed, siteApp, token, tokenOrigins: asUser ? [target] : [], widths, fullPage, y,
        maxHeight: L.maxHeight, maxBytes: L.maxBytes, timeoutMs: L.timeoutMs, proxy, hideEditChrome: draft,
      }));
      if (record) {
        let file = record.file;
        if (!file) {
          // the entry the manifest names
          const m = await controller.findByDataKey(siteApp, [`${record.instance}|file`], 'path', content.MANIFEST_PATH).catch(() => null);
          try {
            const d = typeof m.data === 'string' ? JSON.parse(m.data) : m.data;
            const text = d.encoding === 'base64' ? Buffer.from(d.content || '', 'base64').toString('utf8') : String(d.content || '');
            file = content.normalizeAppPath(JSON.parse(text).entry || 'index.html');
          } catch { file = 'index.html'; }
          file = file || 'index.html';
        }
        shots.record(siteApp, record.instance, file, widths);
      }
      console.log(`[screenshot] ${siteApp}: ${shown.replace(/^https?:\/\/[^/]+/, '')} at ${widths.join(', ')} px${asUser ? ' as the caller' : ''} in ${Date.now() - started} ms, by ${user.email || user.id}`);
      res.set('Cache-Control', 'no-store');
      res.json({
        url: shown, rendered_as: asUser ? 'user' : 'signed_out', ...(source ? { source } : {}),
        // a draft render stays on the path asked for; the editor sends someone who may not edit on to the page
        ...(draft ? { rendered: images.every((i) => { try { return new URL(i.final_url).pathname === new URL(url).pathname; } catch { return false; } }) ? 'draft' : 'published' } : {}),
        images: images.map((i) => ({
          width: i.width, height: i.height, image_width: i.image_width || i.width, page_height: i.page_height, truncated: !!i.truncated,
          scaled: !!i.scaled, status: i.status, blocked: i.blocked || [], mime: i.mime,
          ...(i.edit_chrome_hidden != null ? { edit_chrome_hidden: i.edit_chrome_hidden } : {}),
          final_url: i.final_url && source === 'working' ? String(i.final_url).replace(/\/_app_preview\/[^/]+\//, '/_app_preview/…/') : i.final_url,
          data: Buffer.isBuffer(i.data) ? i.data.toString('base64') : i.data,
        })),
      });
    } catch (e) { fail(res, e); }
  });

  app.get('/_dms/screenshot/:app/shots', async (req, res) => {
    try {
      const user = requireUser(req, res);
      if (!user) return;
      const siteApp = req.params.app;
      const instance = String(req.query.static_app || '');
      if (!APP.test(siteApp || '') || !INSTANCE.test(instance)) throw bad('Bad app or static_app name');
      if (!(await may(siteApp, instance, 'read', user))) throw bad('Not authorized to read this app.', 403);
      res.set('Cache-Control', 'no-store');
      res.json({ static_app: instance, shots: shots.of(siteApp, instance) });
    } catch (e) { fail(res, e); }
  });
}

/** A session for `user` alone, good for SESSION_SECONDS: signed like a sign-in, against their current password stamp. */
async function defaultSessionFor(user) {
  if (!user || !user.email) return null;
  const { getDb } = require('../db');
  const { getUserByEmail } = require('../auth/utils/queries');
  const { createUserToken } = require('../auth/utils/crypto');
  const db = getDb(process.env.DMS_AUTH_DB_ENV || 'auth-sqlite');
  const { rows } = await getUserByEmail(db, user.email);
  const u = rows && rows[0];
  if (!u) return null;
  return createUserToken(u.email, u.password, user.project || null, u.session_version || 0, SESSION_SECONDS);
}

module.exports = { registerScreenshotRoutes, shotStore, limits, DEFAULT_WIDTHS };
