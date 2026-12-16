'use strict';
/**
 * THE APP CONTENT ORIGIN: serves the files of static apps (the `static_app` pattern) from an origin other
 * than the DMS page's, so an app's code can never read the page's storage or DOM, where the user's token is.
 * Task: packages/dms/../planning/tasks/current/static-app-pattern.md. Row contract: the client package's
 * src/patterns/static_app/appFiles.js.
 *
 *   GET /_app/<app>/<instance>/<path>   the file at <path> as visitors get it: from the LIVE RELEASE when the
 *                                       app has been published (./releases.js), else the `{instance}|file`
 *                                       row whose data.path is <path> (the working files). Judged as a READ
 *                                       BY A SIGNED-OUT VISITOR (no cookie, no token is read here), served
 *                                       with its own content type and a strict CSP
 *   GET /_app/<app>/<instance>/         the entry the app's dms-app.json names (default index.html)
 *   GET /_app_v/<version>/<app>/<instance>/<path>
 *                                       the same from one published version, cached as immutable
 *   GET /_app_preview/<token>/<app>/<instance>/<path>
 *                                       the WORKING files, for an editor: <token> is a signed, expiring link
 *                                       the DMS server hands to edit-app holders (POST .../preview)
 *   GET /_app/_dms/bridge.js            the bridge script apps load (the client package's
 *                                       src/patterns/static_app/bridge/dms-bridge.js)
 *   GET /_app/_dms/tailwind.js          Tailwind's in-browser compiler (@tailwindcss/browser, the version pinned in
 *                                       this package's dependencies), so a page here can use Tailwind classes
 *                                       without a CDN, which the policy below refuses (design systems:
 *                                       the client package's docs/design-systems.md)
 *   anything else                       404
 *
 * It listens on its own port, DMS_APP_CONTENT_PORT (started from src/index.js; the launcher picks one), and
 * answers nothing but the routes above. It never imports, evaluates or renders a file: it reads a row and
 * writes its bytes. The DMS server, on its own port, answers `GET /_app_content/origin` so the page knows
 * where to point the frame: DMS_APP_CONTENT_ORIGIN when set (a hub's separate host name), else the
 * request's own host on the content port.
 *
 * It also registers the write check for `file` rows (routes/dms/write-checks.js): a path that isn't a safe
 * relative path, a second row for one path, or content that isn't what its encoding says is refused on
 * every write path; `size` and `sha256` are recomputed and `mime` is normalised.
 *
 * PER-APP ORIGINS (publish-to-the-hub.md, D5). When DMS_APP_CONTENT_ORIGIN holds `{app}` (and optionally
 * `{instance}`), e.g. `https://{app}--{instance}.usercontent.example.org`, each app gets its own origin, so apps
 * can't read each other's storage. A request's host is read against the template and only that app's (and
 * instance's) paths are served there; any other `/_app...` path is 404. Names go into a host label by
 * `hostLabel`: lowercase letters and digits as they are, `_` as `-u`, `-` as `-h` (so `--` never occurs inside
 * a name, and the mapping reverses); a name with an upper-case letter, or a label over 63 characters, has no
 * per-app origin (the app page says the server can't show it). On a multi-tenant server with no
 * DMS_APP_CONTENT_ORIGIN, a page on `localhost` / `*.localhost` gets `http://{app}--{instance}.localhost:<port>`.
 * Without placeholders every app shares one origin, as before.
 *
 * Known limit: an app whose files aren't readable by a signed-out visitor doesn't load (preview links aside).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE_KIND = 'file';
const MANIFEST_PATH = 'dms-app.json';
const DEFAULT_ENTRY = 'index.html';
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const OCTET_STREAM = 'application/octet-stream';
const APP_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const INSTANCE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

// --- the same rules as the client package's appFiles.js (tests/test-app-content.js compares them) -------

function normalizeAppPath(raw) {
  if (typeof raw !== 'string') return null;
  let p = raw.trim();
  if (p.endsWith('/')) p += DEFAULT_ENTRY;
  if (!p || p.length > 512 || p.startsWith('/')) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\%]/.test(p)) return null;
  const parts = p.split('/');
  if (parts.some(s => !s || s === '.' || s === '..')) return null;
  return parts.join('/');
}

const MIME_BY_EXT = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json; charset=utf-8',
  txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8', csv: 'text/csv; charset=utf-8',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', mp4: 'video/mp4', webm: 'video/webm',
  wasm: 'application/wasm', pdf: 'application/pdf',
};
const MIME_SHAPE = /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*(; ?charset=[a-z0-9_-]+)?$/i;
const extOf = (p) => { const m = /\.([A-Za-z0-9]+)$/.exec(p || ''); return m ? m[1].toLowerCase() : ''; };

function mimeFor(p, stored) {
  if (typeof stored === 'string' && MIME_SHAPE.test(stored.trim())) return stored.trim();
  return MIME_BY_EXT[extOf(p)] || OCTET_STREAM;
}

// --- per-app origins (D5) ------------------------------------------------------------------------------------

const LABEL_NAME = /^[a-z0-9_-]+$/;
const LABEL_ENC = /^(?:[a-z0-9]|-[uh])+$/;

/** A name as it appears in a host label (`my_app` → `my-uapp`), or null when it can't (upper case, other). */
function hostLabel(name) {
  if (typeof name !== 'string' || !LABEL_NAME.test(name)) return null;
  return name.replace(/[_-]/g, c => (c === '_' ? '-u' : '-h'));
}
/** The name a host label stands for, or null. */
function labelName(label) {
  if (typeof label !== 'string' || !LABEL_ENC.test(label)) return null;
  return label.replace(/-([uh])/g, (m, c) => (c === 'u' ? '_' : '-'));
}

const TEMPLATE = /^(https?):\/\/([A-Za-z0-9.{}_-]+)(?::(\d{1,5}))?$/;
const isTemplate = (t) => /\{(app|instance)\}/.test(t || '');
const multiTenant = () => (process.env.DMS_MULTI_TENANT || process.env.VITE_DMS_MULTI_TENANT) === '1';
const LOCALHOST = (h) => h === 'localhost' || /\.localhost$/.test(h);

/** A template's parts, or null when it isn't one we can serve: `{app}` in the host name, nothing else odd. */
function parseTemplate(t) {
  const m = TEMPLATE.exec(t || '');
  if (!m || !m[2].includes('{app}')) return null;
  const host = m[2];
  const rest = host.replace(/\{app\}|\{instance\}/g, '');
  if (/[{}]/.test(rest) || (host.match(/\{app\}/g) || []).length !== 1 || (host.match(/\{instance\}/g) || []).length > 1) return null;
  const parts = host.toLowerCase().split(/(\{app\}|\{instance\})/).filter(Boolean);
  const names = [];
  const re = parts.map((p) => {
    if (p === '{app}' || p === '{instance}') { names.push(p.slice(1, -1)); return '((?:[a-z0-9]|-[uh])+)'; }
    return p.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
  }).join('');
  return { protocol: m[1], host, port: m[3] || null, re: new RegExp(`^${re}$`), names, perInstance: names.includes('instance') };
}

/**
 * Where apps are served from, for a request to the DMS server: the configured origin or template, else (with
 * DMS_APP_CONTENT_PORT) the request's host on that port, a `*.localhost` template on a local multi-tenant
 * server. Null when there is none.
 */
function originTemplateFor(req) {
  const fixed = (process.env.DMS_APP_CONTENT_ORIGIN || '').trim().replace(/\/+$/, '');
  if (fixed) return fixed;
  const port = contentPort();
  if (!port) return null;
  const host = req && req.hostname;
  if (!host || !/^[A-Za-z0-9.-]+$|^\[[0-9a-fA-F:]+\]$/.test(host)) return null;
  if (multiTenant() && LOCALHOST(host)) return `http://{app}--{instance}.localhost:${port}`;
  return `${req.protocol === 'https' ? 'https' : 'http'}://${host}:${port}`;
}

/**
 * Which apps a content request's host may be served: null = any (one shared origin), `{ app, instance }` (an
 * instance of null: any of that app's), or false = none (a per-app server, a host that isn't one of its).
 */
function hostScope(hostname, port = contentPort()) {
  const h = String(hostname || '').toLowerCase();
  const fixed = (process.env.DMS_APP_CONTENT_ORIGIN || '').trim().replace(/\/+$/, '');
  let t = null;
  if (fixed) {
    if (!isTemplate(fixed)) return null;
    t = parseTemplate(fixed);
    if (!t) return false;
  } else if (multiTenant() && port) {
    t = parseTemplate(`http://{app}--{instance}.localhost:${port}`);
    // the local default: a `<app>--<instance>.localhost` host is one app's; any other host is the shared origin
    if (!t.re.test(h)) return null;
  } else {
    return null;
  }
  const m = t.re.exec(h);
  if (!m) return false;
  const scope = { app: null, instance: null };
  t.names.forEach((n, i) => { scope[n] = labelName(m[i + 1]); });
  if (!scope.app || (t.perInstance && !scope.instance)) return false;
  return scope;
}

// --- responses --------------------------------------------------------------------------------------------

// The app's own files only: no fetch, frame, form or script source on any other origin (so an app can't
// reach the DMS page's origin with the visitor's cookies, nor send what it holds anywhere else). Inline
// script and style are allowed: the origin holds nothing of the DMS page's.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "connect-src 'self'",
  "worker-src 'self'",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

// An SVG file's own policy: a drawing, nothing more (style and data: images inside it only)
const SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; sandbox";

function baseHeaders(res) {
  res.set({
    'Content-Security-Policy': CSP,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-cache',
  });
}

const parseData = (d) => { if (typeof d !== 'string') return d || {}; try { return JSON.parse(d); } catch { return {}; } };

function decodeContent(data) {
  const content = typeof data.content === 'string' ? data.content : '';
  return data.encoding === 'base64' ? Buffer.from(content, 'base64') : Buffer.from(content, 'utf8');
}

/** Where the bridge script is: the client package, from the app folder (an installed app) or this repo. */
function bridgeCandidates() {
  const rel = 'src/patterns/static_app/bridge/dms-bridge.js';
  const out = [];
  if (process.env.DMS_APP_ROOT) {
    try {
      const fromApp = require('module').createRequire(path.join(path.resolve(process.env.DMS_APP_ROOT), 'package.json'));
      out.push(fromApp.resolve(`@availabs/dms/${rel}`));
    } catch { /* not installed there */ }
  }
  out.push(path.resolve(__dirname, '../../../dms', rel));
  return out;
}
function readBridge() {
  for (const file of bridgeCandidates()) {
    try { return fs.readFileSync(file); } catch { /* next */ }
  }
  return null;
}

/** Tailwind's in-browser compiler: { body, version } or null. Read once; it changes only with this package. */
let tailwindCache;
function readTailwind() {
  if (tailwindCache !== undefined) return tailwindCache;
  try {
    const main = require.resolve('@tailwindcss/browser');
    const pkg = JSON.parse(fs.readFileSync(path.join(path.dirname(main), '..', 'package.json'), 'utf8'));
    tailwindCache = { body: fs.readFileSync(main), version: pkg.version };
  } catch (e) {
    console.warn('[app-content] @tailwindcss/browser is not installed, /_app/_dms/tailwind.js is off:', e.message);
    tailwindCache = null;
  }
  return tailwindCache;
}

/**
 * The content origin's express app. Dependencies are injectable for the tests:
 *   controller   the DMS controller (findByDataKey)
 *   authorize / applyMode   routes/auth
 *   bridge       () => Buffer | null
 *   tailwind     () => { body: Buffer, version } | null
 */
function createContentApp({ controller, authorize, applyMode, bridge = readBridge, tailwind = readTailwind } = {}) {
  const express = require('express');
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);

  if (!controller) controller = require('../routes/dms/dms.route').controller;
  if (!authorize || !applyMode) ({ authorize, applyMode } = require('../routes/auth'));

  const notFound = (res, status = 404, text = 'Not found') => { baseHeaders(res); res.set('Cache-Control', 'no-store'); res.status(status).type('text/plain').send(text); };
  const releases = require('./releases');

  // a signed-out visitor's read of one file row, or null when there is none it may read
  async function readFile(siteApp, instance, filePath) {
    const type = `${instance}|${FILE_KIND}`;
    let row;
    try { row = await controller.findByDataKey(siteApp, [type], 'path', filePath); } catch { return { status: 404 }; }
    if (!row) return { status: 404 };
    const data = parseData(row.data);
    const d = await authorize({ row: { id: row.id, app: siteApp, type: row.type, data }, verb: 'read', user: null, app: siteApp });
    if (!applyMode(d, { guard: 'read', kind: 'read file', target: `${row.id} ${row.type}`, user: null, app: siteApp, mode: 'enforce', dedupe: true })) {
      return { status: 403 };
    }
    return { status: 200, data };
  }

  // an editor's preview (a valid preview token): the working file, not judged as a visitor's read
  async function readWorking(siteApp, instance, filePath) {
    let row;
    try { row = await controller.findByDataKey(siteApp, [`${instance}|${FILE_KIND}`], 'path', filePath); } catch { return { status: 404 }; }
    return row ? { status: 200, data: parseData(row.data) } : { status: 404 };
  }

  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') { baseHeaders(res); res.set('Allow', 'GET, HEAD'); return res.status(405).type('text/plain').send('Method not allowed'); }
    return next();
  });

  app.get('/_app/_dms/bridge.js', (req, res) => {
    const body = bridge();
    if (!body) return notFound(res);
    baseHeaders(res);
    res.type('text/javascript; charset=utf-8').send(body);
  });

  // The same file until the server's package is upgraded: cached a day, then revalidated by its version.
  app.get('/_app/_dms/tailwind.js', (req, res) => {
    const tw = tailwind();
    if (!tw) return notFound(res);
    const etag = `"tailwindcss-browser-${tw.version}"`;
    baseHeaders(res);
    res.set({ 'Cache-Control': 'public, max-age=86400', ETag: etag, 'X-Tailwind-Version': tw.version });
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    res.type('text/javascript; charset=utf-8').send(tw.body);
  });

  // Serves <path> of an app: `source` says which files (live, one version, or the working files for a preview).
  async function serveApp(req, res, { siteApp, instance, rawRest, prefix, source }) {
    if (!APP_NAME.test(siteApp) || !INSTANCE_NAME.test(instance)) return notFound(res);
    const scope = hostScope(req.hostname);
    if (scope === false || (scope && (scope.app !== siteApp || (scope.instance && scope.instance !== instance)))) return notFound(res);
    if (rawRest === undefined) { res.set('Location', `${prefix}/${siteApp}/${instance}/`); return res.status(301).end(); }
    let rest;
    try { rest = decodeURIComponent(rawRest); } catch { return notFound(res, 400, 'Bad path'); }
    if (rest !== '' && !normalizeAppPath(rest)) return notFound(res, 400, 'Bad path');

    // which files: a release (live or named), or the working rows
    let release = null;
    if (source.version != null) {
      release = await releases.releaseByVersion(controller, siteApp, instance, source.version);
      if (!release) return notFound(res);
    } else if (!source.working) {
      const live = await releases.liveState(controller, siteApp, instance);
      if (live.broken) return notFound(res, 404, "This app's live release is missing. Publish it again.");
      release = live.release;
    }
    const read = async (filePath) => {
      if (!release) return source.working && source.trusted ? readWorking(siteApp, instance, filePath) : readFile(siteApp, instance, filePath);
      const f = await releases.releaseFile(controller, siteApp, instance, release, filePath);
      if (!f) return { status: 404 };
      // judged as a signed-out visitor's read of the blob row: the pattern's grants, as a file's
      const d = await authorize({ row: { id: f.row.id, app: siteApp, type: f.row.type, data: {} }, verb: 'read', user: null, app: siteApp });
      if (!applyMode(d, { guard: 'read', kind: 'read blob', target: `${f.row.id} ${f.row.type}`, user: null, app: siteApp, mode: 'enforce', dedupe: true })) return { status: 403 };
      return { status: 200, data: f.data };
    };

    let filePath;
    if (rest === '') {
      // the folder itself: the entry the manifest names
      const m = await read(MANIFEST_PATH);
      let entry = DEFAULT_ENTRY;
      if (m.status === 200) {
        try { entry = normalizeAppPath(JSON.parse(decodeContent(m.data).toString('utf8')).entry || DEFAULT_ENTRY) || DEFAULT_ENTRY; } catch { /* default */ }
      }
      filePath = entry;
    } else {
      filePath = normalizeAppPath(rest);
    }
    const f = await read(filePath);
    if (f.status === 403) return notFound(res, 403, "This app's files aren't public.");
    if (f.status !== 200) return notFound(res);
    const body = decodeContent(f.data);
    const etag = `"${f.data.sha256 || crypto.createHash('sha256').update(body).digest('hex')}"`;
    baseHeaders(res);
    res.set('ETag', etag);
    res.set('Content-Type', mimeFor(filePath, f.data.mime));
    // an SVG opened on its own runs no script and loads nothing from elsewhere (drawn by <img> it never does)
    if (/^image\/svg\+xml/i.test(res.get('Content-Type'))) res.set('Content-Security-Policy', SVG_CSP);
    // a named version never changes; the live one is revalidated by its ETag; working files are never kept
    res.set('Cache-Control', source.version != null ? 'public, max-age=31536000, immutable' : release ? 'no-cache' : 'no-store');
    if (source.working && source.trusted) res.set('X-Robots-Tag', 'noindex');
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    res.status(200).send(body);
  }

  app.get(/^\/_app\/([^/]+)\/([^/]+)(?:\/(.*))?$/, (req, res, next) => serveApp(req, res, {
    siteApp: req.params[0], instance: req.params[1], rawRest: req.params[2], prefix: '/_app', source: {},
  }).catch(next));

  app.get(/^\/_app_v\/([1-9][0-9]{0,8})\/([^/]+)\/([^/]+)(?:\/(.*))?$/, (req, res, next) => serveApp(req, res, {
    siteApp: req.params[1], instance: req.params[2], rawRest: req.params[3], prefix: `/_app_v/${req.params[0]}`, source: { version: Number(req.params[0]) },
  }).catch(next));

  app.get(/^\/_app_preview\/([^/]+)\/([^/]+)\/([^/]+)(?:\/(.*))?$/, (req, res, next) => {
    const [token, siteApp, instance] = [req.params[0], req.params[1], req.params[2]];
    if (!releases.previewTokenValid(token, siteApp, instance)) return notFound(res, 403, 'This preview link is not valid or has expired. Open the preview again from the app page.');
    return serveApp(req, res, { siteApp, instance, rawRest: req.params[3], prefix: `/_app_preview/${token}`, source: { working: true, trusted: true } }).catch(next);
  });

  app.use((req, res) => notFound(res));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => { console.error('[app-content]', err.message); notFound(res, 500, 'Server error'); });
  return app;
}

// --- the DMS server's side ---------------------------------------------------------------------------------

const contentPort = () => { const n = parseInt(process.env.DMS_APP_CONTENT_PORT, 10); return Number.isInteger(n) && n > 0 ? n : null; };

/**
 * The content origin for a request to the DMS server, or null when none is set up. With a per-app template,
 * `{ app, instance }` name the app (no app: null, there is no shared origin); one that can't go in a host
 * label (upper case, too long) has none.
 */
function contentOriginFor(req, { app, instance } = {}) {
  const t = originTemplateFor(req);
  if (!t) return null;
  if (!isTemplate(t)) return /^https?:\/\/[^/{}]+$/.test(t) ? t : null;
  const p = parseTemplate(t);
  if (!p || !app) return null;
  const a = hostLabel(app), i = p.perInstance ? hostLabel(instance) : '';
  if (!a || (p.perInstance && !i)) return null;
  const host = p.host.replace('{app}', a).replace('{instance}', i);
  if (host.split('.').some(l => !l || l.length > 63) || /--$|^-/.test(a)) return null;
  return `${p.protocol}://${host}${p.port ? `:${p.port}` : ''}`;
}

/** Whether apps get an origin each on this server (for a request to the DMS server). */
const perAppOrigins = (req) => isTemplate(originTemplateFor(req));

function registerOriginRoute(app) {
  // `?app=&instance=` name the app; a per-app server answers null without them
  app.get('/_app_content/origin', (req, res) => {
    const q = req.query || {};
    const name = (v) => (typeof v === 'string' && v ? v : undefined);
    res.json({ origin: contentOriginFor(req, { app: name(q.app), instance: name(q.instance) }), per_app: perAppOrigins(req) });
  });
}

function refuse(message) { const e = new Error(message); e.status = 400; return e; }

/**
 * The `file` row check: the stored path is safe and unique in its app, the content decodes, and `size`,
 * `sha256` and `mime` describe it. `findByPath(app, type, path)` → a row or null (the controller's).
 */
function fileWriteCheck(findByPath) {
  return {
    keys: ['path', 'content', 'encoding', 'mime', 'size', 'sha256'],
    async check({ op, app, type, data, stored }) {
      const merged = { ...(stored || {}), ...data };
      const filePath = normalizeAppPath(merged.path);
      if (!filePath) throw refuse(`file: "${merged.path}" isn't a file path in the app (relative, no "." or ".." parts)`);
      const encoding = merged.encoding == null ? 'utf8' : merged.encoding;
      if (!['utf8', 'base64'].includes(encoding)) throw refuse('file: encoding must be "utf8" or "base64"');
      const content = merged.content == null ? '' : merged.content;
      if (typeof content !== 'string') throw refuse('file: content must be a string');
      if (encoding === 'base64' && !/^[A-Za-z0-9+/]*={0,2}$/.test(content.replace(/\s+/g, ''))) throw refuse('file: content is not base64');
      const bytes = encoding === 'base64' ? Buffer.from(content, 'base64') : Buffer.from(content, 'utf8');
      if (bytes.length > MAX_FILE_BYTES) throw refuse(`file: ${filePath} is larger than ${MAX_FILE_BYTES / 1048576} MB`);
      const pathChanged = op === 'create' || (stored && normalizeAppPath(stored.path) !== filePath);
      if (pathChanged && findByPath) {
        const other = await findByPath(app, type, filePath);
        if (other) throw refuse(`file: ${filePath} already exists (row ${other.id}); change that row instead`);
      }
      const out = { ...data, path: filePath, encoding, size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), mime: mimeFor(filePath, merged.mime) };
      if (data.content === undefined && op === 'edit') delete out.content;
      return out;
    },
  };
}

/**
 * Mounts the DMS server's side: the origin route, the `file` and `blob` write checks, and the release routes
 * (./releases.js). `verified(app)`, when given, holds publishing until the app's owner has verified their email.
 */
function mount(app, { verified } = {}) {
  registerOriginRoute(app);
  // on a hub: an unverified tenant publishes only once its email is confirmed (when the hub can send mail)
  if (!verified && multiTenant()) verified = (siteApp) => require('../routes/tenants/signup').mayPublish(siteApp);
  const { controller } = require('../routes/dms/dms.route');
  const { registerWriteCheck } = require('../routes/dms/write-checks');
  const releases = require('./releases');
  registerWriteCheck(FILE_KIND, fileWriteCheck(
    (siteApp, type, filePath) => controller.findByDataKey(siteApp, [type], 'path', filePath).catch(() => null)));
  registerWriteCheck(releases.BLOB_KIND, releases.blobWriteCheck(
    (siteApp, type, sum) => controller.findByDataKey(siteApp, [type], 'sha256', sum).catch(() => null)));
  registerWriteCheck(releases.RELEASE_KIND, releases.releaseWriteCheck);
  releases.registerReleaseRoutes(app, { controller, verified });
}

/** Starts the content origin's listener when DMS_APP_CONTENT_PORT is set. A port in use is reported, not fatal. */
function listen({ host = process.env.HOST } = {}) {
  const port = contentPort();
  if (!port) return null;
  const server = createContentApp().listen(...(host ? [port, host] : [port]), () => {
    console.log(`App content origin on port ${port} (static apps' files, /_app/...)`);
  });
  server.on('error', (e) => console.error(`[app-content] not started on port ${port}: ${e.message}`));
  return server;
}

module.exports = {
  createContentApp, registerOriginRoute, contentOriginFor, fileWriteCheck, mount, listen,
  normalizeAppPath, mimeFor, hostLabel, labelName, hostScope, parseTemplate, CSP, SVG_CSP, FILE_KIND, MANIFEST_PATH, MAX_FILE_BYTES,
};
