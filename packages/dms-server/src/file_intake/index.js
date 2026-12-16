'use strict';
/**
 * Files into a static app or a theme draft from outside the agent (agent-design-systems-full-method.md, P7). An
 * agent in a chat app can't read the person's disk or download a font; these routes get the bytes in for it.
 *
 *   POST /_dms/files/:app/upload_links { into, note?, folder? }
 *        a signed, short-lived link to the site's upload page (the auth pattern's `upload` page,
 *        `<auth path>/upload?link=<link>`), for the caller only. Answers { link, path, expires_at, target }
 *   GET  /_dms/files/uploads/:link         what the upload page shows: the target, the note, the limits
 *   POST /_dms/files/uploads/:link?name=<file name>   (body: the file's bytes, application/octet-stream)
 *        one file, written into the link's target
 *   POST /_dms/files/:app/import { url, into, path? }
 *        fetches an https file (./guard.js) and writes it into the target. A font stylesheet (Google Fonts,
 *        Fontsource, Bunny) is read for its faces: the font files it names are fetched and written, and the
 *        answer holds the @font-face text (a static app) or the theme `fonts` entries (a theme draft) that use them
 *
 *   into   { static_app: "<pattern instance>" } | { theme_draft: <draft row id> }
 *
 * Who may: the signed-in caller, when they may write the target: a file row of the app (`create` on
 * `<instance>|file`, as a write through /graph is judged) or `manage-themes` on the site row (a draft). Judged
 * here whatever DMS_AUTH_MODE says, before anything is fetched or stored. An upload link works only for the
 * account that asked for it, and only until it expires; each file is judged again when it arrives.
 *
 * What is written goes through the ordinary row API as the caller (a Falcor router made for them, the same
 * routes /graph serves), so the row rules and the write checks (`file`, `theme_draft`) apply as to any write.
 * Only fonts and images come in (./fileTypes.js), recognised by their bytes; an SVG only when it is a plain
 * drawing.
 */
const crypto = require('crypto');
const { guardedFetch } = require('./guard');
const types = require('./fileTypes');
const fonts = require('./fonts');

const APP = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const INSTANCE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const DRAFT_FILE_BYTES = 1024 * 1024;  // themeRelease.js LIMITS.fileBytes
const CSS_BYTES = 512 * 1024;
const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 dms-server-file-import';

const envInt = (name, dflt) => { const n = parseInt(process.env[name], 10); return Number.isInteger(n) && n > 0 ? n : dflt; };
/** The largest file that comes in (an upload or an import), DMS_FILE_IN_MAX_BYTES, default 5 MB. */
const maxFileBytes = () => envInt('DMS_FILE_IN_MAX_BYTES', 5 * 1024 * 1024);
/** How long an upload link works, DMS_UPLOAD_LINK_MINUTES, default 30. */
const linkMinutes = () => Math.min(envInt('DMS_UPLOAD_LINK_MINUTES', 30), 24 * 60);

const parseData = (d) => { if (typeof d !== 'string') return d || {}; try { return JSON.parse(d); } catch { return {}; } };
const kindOf = (type) => String(type || '').split('|').pop();
const bad = (message, status = 400, code) => Object.assign(new Error(message), { status, ...(code ? { code } : {}) });

// ---- upload links -------------------------------------------------------------------------------------------

function linkKey() {
  const { JWT_SECRET } = require('../auth/utils/crypto');
  return crypto.createHmac('sha256', String(JWT_SECRET)).update('dms upload link').digest();
}
const linkMac = (body) => crypto.createHmac('sha256', linkKey()).update(body).digest('base64url');

/** `<payload>.<mac>`; payload = base64url JSON { a: app, u: user id, k: kind, t: target, n: note, f: folder, e: expiry s } */
function signLink(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${linkMac(body)}`;
}

/** The link's payload, or null when it isn't one of this server's or has expired. */
function readLink(link, now = Date.now()) {
  const m = /^([A-Za-z0-9_-]{10,2000})\.([A-Za-z0-9_-]{43})$/.exec(String(link || ''));
  if (!m) return null;
  const want = Buffer.from(linkMac(m[1]));
  const got = Buffer.from(m[2]);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  let p;
  try { p = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')); } catch { return null; }
  if (!p || typeof p.e !== 'number' || p.e * 1000 < now) return null;
  return p;
}

// ---- targets ------------------------------------------------------------------------------------------------

/**
 * The target named by `into`: { kind: 'static_app', instance, name } or { kind: 'theme_draft', id, name }.
 * Throws 400 / 404.
 */
async function resolveTarget(controller, app, into) {
  const i = into && typeof into === 'object' ? into : {};
  if (i.static_app != null) {
    const instance = String(i.static_app);
    if (!INSTANCE.test(instance)) throw bad(`into.static_app: "${instance}" isn't an app's name.`);
    const rows = await controller.findPatternRows(app, instance);
    const row = rows.map((r) => ({ ...r, data: parseData(r.data) })).find((r) => r.data.pattern_type === 'static_app');
    if (!row) throw bad(`No static app "${instance}" on ${app}.`, 404);
    return { kind: 'static_app', instance, name: row.data.name || instance, patternId: +row.id };
  }
  if (i.theme_draft != null) {
    const id = Number(i.theme_draft);
    if (!Number.isInteger(id) || id <= 0) throw bad('into.theme_draft: the draft\'s row id.');
    const [row] = await controller.getDataById([id], ['id', 'app', 'type', 'data'], app);
    if (!row || (row.app && row.app !== app) || kindOf(row.type) !== 'theme_draft') throw bad(`No theme draft ${id} on ${app}.`, 404);
    return { kind: 'theme_draft', id, type: row.type, name: parseData(row.data).name || String(id) };
  }
  throw bad('into: { static_app: "<app>" } or { theme_draft: <draft id> }.');
}

const targetLimit = (target) => (target.kind === 'theme_draft' ? Math.min(DRAFT_FILE_BYTES, maxFileBytes()) : maxFileBytes());

/** A path in the target: the static app's file rule, or the draft's. Null when it isn't one. */
function targetPath(target, raw) {
  if (target.kind === 'theme_draft') return require('../plugins/themeRelease').normalizeFilePath(raw);
  const p = require('../app_content').normalizeAppPath(raw);
  return p && !p.endsWith('/') ? p : null;
}

/** A file name as it arrives (a browser's, a URL's last part) made into a safe one with the detected extension. */
function safeName(raw, ext) {
  const base = String(raw || '').split(/[\\/]/).pop().replace(/\.[A-Za-z0-9]+$/, '');
  const s = base.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^[-_]+|[-_]+$/g, '').slice(0, 80) || 'file';
  return `${s}.${ext}`;
}

/** The folder a file goes in: the one asked for, else fonts/ or images/. */
function folderFor(target, folder, kind) {
  if (folder) {
    const f = String(folder).replace(/^\/+|\/+$/g, '');
    if (f && !targetPath(target, `${f}/x.png`)) throw bad(`folder "${folder}" isn't a folder in the ${target.kind === 'theme_draft' ? 'draft' : 'app'}.`);
    return f ? `${f}/` : '';
  }
  return kind === 'font' ? 'fonts/' : 'images/';
}

// ---- writing, as the caller --------------------------------------------------------------------------------

/** The routes /graph serves, as `user`: every write below is judged and checked as theirs. */
function defaultRouterFor({ user, reqMeta, subdomain, requestApp }) {
  return require('../routes')({ user, subdomain, reqMeta, requestApp });
}

const callRouter = (router, path, args) => new Promise((resolve, reject) => {
  router.call(path, args, [], []).subscribe(resolve, reject);
});

/** What a refused write said, without the Falcor wrapping. */
const writeError = (e) => bad(String(e && e.message || e).replace(/^Error:\s*/, ''), e && e.status === 401 ? 401 : e && e.status === 403 ? 403 : 400);

const draftLocks = new Map();   // draft id → the promise of the last write queued on it
function onDraft(id, fn) {
  const prev = draftLocks.get(id) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  draftLocks.set(id, next);
  next.finally(() => { if (draftLocks.get(id) === next) draftLocks.delete(id); }).catch(() => {});
  return next;
}

/**
 * Writes `files` ([{ path, bytes, mime }]) into the target as the caller. Returns [{ path, size, mime, created |
 * updated | unchanged: true }].
 */
async function writeFiles({ controller, router, app }, target, files) {
  const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
  if (target.kind === 'static_app') {
    const type = `${target.instance}|file`;
    const out = [];
    for (const f of files) {
      const data = { path: f.path, content: f.bytes.toString('base64'), encoding: 'base64', mime: f.mime, size: f.bytes.length, sha256: sha(f.bytes) };
      const existing = await controller.findByDataKey(app, [type], 'path', f.path).catch(() => null);
      try {
        if (existing) {
          if (parseData(existing.data).sha256 === data.sha256) { out.push({ path: f.path, size: data.size, mime: f.mime, unchanged: true }); continue; }
          await callRouter(router, ['dms', 'data', 'edit'], [app, +existing.id, data]);
          out.push({ path: f.path, size: data.size, mime: f.mime, updated: true });
        } else {
          await callRouter(router, ['dms', 'data', 'create'], [app, type, data]);
          out.push({ path: f.path, size: data.size, mime: f.mime, created: true });
        }
      } catch (e) { throw writeError(e); }
    }
    return out;
  }
  // a draft: one edit of its `files`, queued behind any other write this process makes to it
  return onDraft(target.id, async () => {
    const [row] = await controller.getDataById([target.id], ['id', 'data'], app);
    const current = parseData(parseData(row && row.data).files);
    const next = { ...current };
    const out = [];
    for (const f of files) {
      const entry = { content: f.bytes.toString('base64'), size: f.bytes.length, sha256: sha(f.bytes) };
      const was = current[f.path];
      out.push({ path: f.path, size: entry.size, mime: f.mime, ...(was ? (was.sha256 === entry.sha256 ? { unchanged: true } : { updated: true }) : { created: true }) });
      next[f.path] = entry;
    }
    if (out.every((o) => o.unchanged)) return out;
    try { await callRouter(router, ['dms', 'data', 'edit'], [app, target.id, { files: next }]); } catch (e) { throw writeError(e); }
    return out;
  });
}

// ---- the routes ---------------------------------------------------------------------------------------------

/**
 * Mounts the routes. Injectable for the tests: `controller`, `authorize`, `siteCan`, `routerFor(ctx)`,
 * `fetchOptions` (handed to guardedFetch: the tests' local server).
 */
function registerFileIntakeRoutes(app, { controller, authorize, siteCan, routerFor = defaultRouterFor, fetchOptions = {} } = {}) {
  if (!controller) controller = require('../routes/dms/dms.route').controller;
  if (!authorize || !siteCan) ({ authorize, siteCan } = require('../routes/auth'));
  const { requireUser } = require('../routes/auth/requestUser');

  const fail = (res, e) => {
    if (!e.status || e.status >= 500) console.error('[file intake]', e.stack || e.message);
    res.status(e.status || 500).json({ error: e.status ? e.message : `Server error: ${e.message}`, ...(e.code ? { code: e.code } : {}) });
  };

  /** Whether `user` may write into `target` on `siteApp`; throws 403 when not. */
  const mayWrite = async (siteApp, target, user) => {
    if (target.kind === 'theme_draft') {
      if (!(await siteCan(siteApp, user, ['manage-themes']))) throw bad('Not authorized: needs manage-themes on this site to add files to a theme draft.', 403);
      return;
    }
    const d = await authorize({ row: { id: null, app: siteApp, type: `${target.instance}|file`, data: {} }, verb: 'create', user, app: siteApp, fresh: true });
    if (!d.allow) throw bad(`Not authorized to add files to ${target.name}: ${d.reason || 'no grant'}.`, 403);
  };

  const ctxFor = (req, user, siteApp) => ({
    controller, app: siteApp,
    router: routerFor({
      user, subdomain: '', requestApp: siteApp,
      reqMeta: { ip: req.clientIp || req.ip || null, userAgent: req.headers['user-agent'] || null, authState: 'authenticated', via: req.headers['x-dms-via'] || null },
    }),
  });

  // ---- upload links ----

  app.post('/_dms/files/:app/upload_links', async (req, res) => {
    try {
      const user = requireUser(req, res);
      if (!user) return;
      const siteApp = req.params.app;
      if (!APP.test(siteApp || '')) throw bad('Bad app name');
      const body = req.body || {};
      const target = await resolveTarget(controller, siteApp, body.into);
      await mayWrite(siteApp, target, user);
      const note = typeof body.note === 'string' ? body.note.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 300) : '';
      if (body.folder) folderFor(target, body.folder);
      const exp = Math.floor(Date.now() / 1000) + linkMinutes() * 60;
      const link = signLink({ a: siteApp, u: String(user.id), k: target.kind, t: target.kind === 'static_app' ? target.instance : target.id, n: note, f: body.folder ? String(body.folder) : '', e: exp });
      const authPath = (process.env.DMS_AUTH_PATH || process.env.VITE_DMS_AUTH_PATH || '/auth').replace(/\/+$/, '');
      res.set('Cache-Control', 'no-store');
      res.json({
        link, path: `${authPath}/upload?link=${encodeURIComponent(link)}`, expires_at: new Date(exp * 1000).toISOString(),
        target: { kind: target.kind, name: target.name }, max_bytes: targetLimit(target), accepts: types.ACCEPTED,
      });
    } catch (e) { fail(res, e); }
  });

  // the link, its target, and that the caller is the person it was made for; answered and null when not
  const linkFor = async (req, res) => {
    const user = requireUser(req, res);
    if (!user) return null;
    const p = readLink(req.params.link);
    if (!p) { res.status(410).json({ error: 'This upload link is not valid or has expired. Ask for a new one.', code: 'link_expired' }); return null; }
    if (String(user.id) !== String(p.u)) { res.status(403).json({ error: 'This upload link was made for another account. Sign in as the person who asked for it.', code: 'other_user' }); return null; }
    const target = await resolveTarget(controller, p.a, p.k === 'static_app' ? { static_app: p.t } : { theme_draft: p.t });
    await mayWrite(p.a, target, user);
    return { user, p, target };
  };

  app.get('/_dms/files/uploads/:link', async (req, res) => {
    try {
      const l = await linkFor(req, res);
      if (!l) return;
      res.set('Cache-Control', 'no-store');
      res.json({
        app: l.p.a, target: { kind: l.target.kind, name: l.target.name }, note: l.p.n || '', folder: l.p.f || '',
        expires_at: new Date(l.p.e * 1000).toISOString(), max_bytes: targetLimit(l.target), accepts: types.ACCEPTED,
      });
    } catch (e) { fail(res, e); }
  });

  app.post('/_dms/files/uploads/:link', async (req, res) => {
    try {
      const l = await linkFor(req, res);
      if (!l) return;
      const bytes = Buffer.isBuffer(req.body) ? req.body : null;
      if (!bytes || !bytes.length) throw bad('Send the file\'s bytes as the body (Content-Type: application/octet-stream).');
      const max = targetLimit(l.target);
      if (bytes.length > max) throw bad(`The file is ${bytes.length} bytes; at most ${max}.`, 413, 'too_big');
      const name = String(req.query.name || 'file').slice(0, 200);
      const t = types.classify(bytes, { name });
      const path = `${folderFor(l.target, l.p.f, t.kind)}${safeName(name, t.ext)}`;
      if (!targetPath(l.target, path)) throw bad(`"${path}" isn't a file path.`);
      const written = await writeFiles(ctxFor(req, l.user, l.p.a), l.target, [{ path, bytes, mime: t.mime }]);
      console.log(`[file intake] ${l.p.a}: upload ${path} (${bytes.length} bytes) into ${l.target.kind} ${l.target.name}, by ${l.user.email || l.user.id}`);
      res.json({ target: { kind: l.target.kind, name: l.target.name }, files: written });
    } catch (e) { fail(res, e); }
  });

  // ---- import by URL ----

  const recent = new Map();   // user id → [times]: 60 imports per 10 minutes
  const allowImport = (user) => {
    const now = Date.now();
    const list = (recent.get(String(user.id)) || []).filter((t) => t > now - 10 * 60 * 1000);
    if (list.length >= 60) return false;
    list.push(now);
    recent.set(String(user.id), list);
    if (recent.size > 5000) recent.clear();
    return true;
  };

  app.post('/_dms/files/:app/import', async (req, res) => {
    try {
      const user = requireUser(req, res);
      if (!user) return;
      const siteApp = req.params.app;
      if (!APP.test(siteApp || '')) throw bad('Bad app name');
      const { url, into, path } = req.body || {};
      if (typeof url !== 'string' || !url) throw bad('url: the https address of the file.');
      const target = await resolveTarget(controller, siteApp, into);
      await mayWrite(siteApp, target, user);
      if (!allowImport(user)) throw bad('Too many imports; wait a few minutes.', 429, 'rate_limited');
      const max = targetLimit(target);
      const got = await guardedFetch(url, { maxBytes: Math.max(max, CSS_BYTES), headers: { 'User-Agent': BROWSER_UA, Accept: 'text/css,font/woff2,image/*,*/*;q=0.5' }, ...fetchOptions });
      const ctx = ctxFor(req, user, siteApp);
      const sniffed = types.sniff(got.body);
      const isCss = !sniffed && (/^text\/css\b/i.test(got.contentType) || /@font-face/i.test(got.body.subarray(0, 4096).toString('utf8')));

      if (isCss) {
        if (got.body.length > CSS_BYTES) throw bad(`The stylesheet is larger than ${CSS_BYTES} bytes.`, 400, 'too_big');
        const faces = fonts.parseFontCss(got.body.toString('utf8'), got.url);
        if (!faces.length) throw bad('The stylesheet names no font files (woff2, woff, ttf, otf) in @font-face rules.', 400, 'no_fonts');
        const folder = path ? folderFor(target, path) : 'fonts/';
        const bySrc = new Map();
        for (const f of faces) {
          if (!bySrc.has(f.src)) {
            const file = await guardedFetch(f.src, { maxBytes: max, headers: { 'User-Agent': BROWSER_UA, Referer: got.url }, ...fetchOptions });
            const t = types.classify(file.body, { name: f.src });
            if (t.kind !== 'font') throw bad(`${f.src} isn't a font file.`, 400, 'file_type');
            // one file for several weights (a variable font): named for all of them, e.g. fraunces-400-700
            const weights = [...new Set(faces.filter((x) => x.src === f.src).flatMap((x) => String(x.weight).split(/\s+/)))]
              .sort((a, b) => (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0));
            const weight = weights.length > 1 ? `${weights[0]} ${weights[weights.length - 1]}` : f.weight;
            bySrc.set(f.src, { path: `${folder}${fonts.faceFileName({ ...f, weight, format: { woff2: 'woff2', woff: 'woff', ttf: 'truetype', otf: 'opentype' }[t.ext] })}`, bytes: file.body, mime: t.mime, ext: t.ext });
          }
        }
        // two faces that name one file (a variable font) store it once
        const files = [...new Map([...bySrc.values()].map((f) => [f.path, f])).values()];
        const written = await writeFiles(ctx, target, files);
        const stored = faces.map((f) => {
          const file = bySrc.get(f.src);
          return { ...f, format: { woff2: 'woff2', woff: 'woff', ttf: 'truetype', otf: 'opentype' }[file.ext], url: target.kind === 'theme_draft' ? `./${file.path}` : file.path };
        });
        console.log(`[file intake] ${siteApp}: imported ${files.length} font file(s) from ${new URL(got.url).host} into ${target.kind} ${target.name}, by ${user.email || user.id}`);
        return res.json({
          source: got.url, target: { kind: target.kind, name: target.name }, files: written,
          families: [...new Set(stored.map((f) => f.family))],
          ...(target.kind === 'static_app'
            ? { font_face_css: fonts.faceCss(stored), note: 'Paste font_face_css into _shared.css at the app\'s root (its url()s are relative to that file); a stylesheet in a folder needs "../" before each.' }
            : { theme_fonts: fonts.themeFonts(stored), note: 'Put theme_fonts in the theme\'s "fonts" list (theme_draft_write), then use the family in class strings, e.g. font-[\'Fraunces\'].' }),
        });
      }

      const t = types.classify(got.body, { name: got.url });
      let p;
      if (path && !/\/$/.test(path)) {
        p = String(path).replace(/^\/+/, '');
        if (types.extOf(p) !== t.ext) p = `${p.replace(/\.[A-Za-z0-9]+$/, '')}.${t.ext}`;
      } else {
        p = `${folderFor(target, path, t.kind)}${safeName(new URL(got.url).pathname, t.ext)}`;
      }
      const norm = targetPath(target, p);
      if (!norm) throw bad(`path "${p}" isn't a file path in the ${target.kind === 'theme_draft' ? 'draft' : 'app'}.`);
      p = norm;
      if (got.body.length > max) throw bad(`The file is ${got.body.length} bytes; at most ${max}.`, 400, 'too_big');
      const written = await writeFiles(ctx, target, [{ path: p, bytes: got.body, mime: t.mime }]);
      console.log(`[file intake] ${siteApp}: imported ${p} from ${new URL(got.url).host} into ${target.kind} ${target.name}, by ${user.email || user.id}`);
      res.json({ source: got.url, target: { kind: target.kind, name: target.name }, files: written });
    } catch (e) { fail(res, e); }
  });
}

module.exports = { registerFileIntakeRoutes, signLink, readLink, resolveTarget, writeFiles, safeName, maxFileBytes, linkMinutes };
