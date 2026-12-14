'use strict';
/**
 * THE APP CONTENT ORIGIN: serves the files of static apps (the `static_app` pattern) from an origin other
 * than the DMS page's, so an app's code can never read the page's storage or DOM, where the user's token is.
 * Task: packages/dms/../planning/tasks/current/static-app-pattern.md. Row contract: the client package's
 * src/patterns/static_app/appFiles.js.
 *
 *   GET /_app/<app>/<instance>/<path>   the `{instance}|file` row of <app> whose data.path is <path>,
 *                                       judged as a READ BY A SIGNED-OUT VISITOR (no cookie, no token is
 *                                       read here), served with its own content type and a strict CSP
 *   GET /_app/<app>/<instance>/         the entry the app's dms-app.json names (default index.html)
 *   GET /_app/_dms/bridge.js            the bridge script apps load (the client package's
 *                                       src/patterns/static_app/bridge/dms-bridge.js)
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
 * Known limits (recorded in the task doc): every app shares the one content origin on a server (so apps can
 * read each other's storage on that origin, never the DMS page's); an app whose files aren't readable by a
 * signed-out visitor doesn't load.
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

/**
 * The content origin's express app. Dependencies are injectable for the tests:
 *   controller   the DMS controller (findByDataKey)
 *   authorize / applyMode   routes/auth
 *   bridge       () => Buffer | null
 */
function createContentApp({ controller, authorize, applyMode, bridge = readBridge } = {}) {
  const express = require('express');
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);

  if (!controller) controller = require('../routes/dms/dms.route').controller;
  if (!authorize || !applyMode) ({ authorize, applyMode } = require('../routes/auth'));

  const notFound = (res, status = 404, text = 'Not found') => { baseHeaders(res); res.status(status).type('text/plain').send(text); };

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

  app.get(/^\/_app\/([^/]+)\/([^/]+)(?:\/(.*))?$/, async (req, res) => {
    const [siteApp, instance, rawRest] = [req.params[0], req.params[1], req.params[2]];
    if (!APP_NAME.test(siteApp) || !INSTANCE_NAME.test(instance)) return notFound(res);
    if (rawRest === undefined) { res.set('Location', `/_app/${siteApp}/${instance}/`); return res.status(301).end(); }
    let rest;
    try { rest = decodeURIComponent(rawRest); } catch { return notFound(res, 400, 'Bad path'); }
    let filePath;
    if (rest === '') {
      // the folder itself: the entry the manifest names
      const m = await readFile(siteApp, instance, MANIFEST_PATH);
      let entry = DEFAULT_ENTRY;
      if (m.status === 200) {
        try { entry = normalizeAppPath(JSON.parse(decodeContent(m.data).toString('utf8')).entry || DEFAULT_ENTRY) || DEFAULT_ENTRY; } catch { /* default */ }
      }
      filePath = entry;
    } else {
      filePath = normalizeAppPath(rest);
      if (!filePath) return notFound(res, 400, 'Bad path');
    }
    const f = await readFile(siteApp, instance, filePath);
    if (f.status === 403) return notFound(res, 403, "This app's files aren't public.");
    if (f.status !== 200) return notFound(res);
    const body = decodeContent(f.data);
    const etag = `"${f.data.sha256 || crypto.createHash('sha256').update(body).digest('hex')}"`;
    baseHeaders(res);
    res.set('ETag', etag);
    res.set('Content-Type', mimeFor(filePath, f.data.mime));
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    res.status(200).send(body);
  });

  app.use((req, res) => notFound(res));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => { console.error('[app-content]', err.message); notFound(res, 500, 'Server error'); });
  return app;
}

// --- the DMS server's side ---------------------------------------------------------------------------------

const contentPort = () => { const n = parseInt(process.env.DMS_APP_CONTENT_PORT, 10); return Number.isInteger(n) && n > 0 ? n : null; };

/** The content origin for a request to the DMS server, or null when none is set up. */
function contentOriginFor(req) {
  const fixed = (process.env.DMS_APP_CONTENT_ORIGIN || '').trim().replace(/\/+$/, '');
  if (fixed) return /^https?:\/\/[^/]+$/.test(fixed) ? fixed : null;
  const port = contentPort();
  if (!port) return null;
  const host = req.hostname;
  if (!host || !/^[A-Za-z0-9.-]+$|^\[[0-9a-fA-F:]+\]$/.test(host)) return null;
  return `${req.protocol === 'https' ? 'https' : 'http'}://${host}:${port}`;
}

function registerOriginRoute(app) {
  app.get('/_app_content/origin', (req, res) => res.json({ origin: contentOriginFor(req) }));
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

/** Mounts the DMS server's side: the origin route and the `file` write check. */
function mount(app) {
  registerOriginRoute(app);
  const { controller } = require('../routes/dms/dms.route');
  require('../routes/dms/write-checks').registerWriteCheck(FILE_KIND, fileWriteCheck(
    (siteApp, type, filePath) => controller.findByDataKey(siteApp, [type], 'path', filePath).catch(() => null)));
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
  normalizeAppPath, mimeFor, CSP, FILE_KIND, MANIFEST_PATH,
};
