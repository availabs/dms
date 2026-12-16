'use strict';
/**
 * STATIC APP RELEASES (library task publish-to-the-hub.md, D4 / P2). Publishing makes a numbered, immutable
 * release of an app's working files; the pattern row points at the live one; rollback moves the pointer.
 *
 *   {instance}|blob     data = { sha256, content, encoding, mime, size }: one file's bytes, stored once per
 *                       SHA-256 in the instance. Created by publish (or through the row API, by edit-app, the
 *                       write check below making it whole); never changed or deleted through the row API (the
 *                       rule's `serverOnly: ['edit', 'delete']`).
 *   {instance}|release  data = { version, files: { path: blob_id }, mimes?: { path: mime }, created_at,
 *                       created_by, note }: written only here (`serverOnly`). `mimes` holds the paths whose type
 *                       differs from their blob's (one blob can serve two paths).
 *   pattern row         data.live_release = the live release's row id. Unset: the working files are live (an app
 *                       never published works as before). The content origin only follows it to a release row of
 *                       the same app and instance.
 *
 * HTTP (on the DMS server, JSON; mounted by ./index.js mount):
 *
 *   GET  /_dms/apps/:app/static/:instance/live       { origin, published, version, release_id, manifest, entry }
 *                                                    for the app page (AppView): open, judged as the caller's
 *                                                    read of the app's files
 *   POST /_dms/apps/:app/static/:instance/publish    { note? } → { version, release_id, url, files, new_blobs }
 *   GET  /_dms/apps/:app/static/:instance/releases   { live, releases: [{ version, release_id, created_at,
 *                                                    created_by, note, files }] } newest first
 *   POST /_dms/apps/:app/static/:instance/rollback   { version? } → { version, release_id, url }; no version: the
 *                                                    newest release older than the live one
 *   POST /_dms/apps/:app/static/:instance/preview    { url, expires_at }: a link to the working files on the
 *                                                    content origin, good for PREVIEW_SECONDS
 *
 * The four write-ish routes need `edit-app`, judged as a write of the app's files (the `file` rule: the pattern's
 * grants, site `*`, `<app> Admin`), enforced whatever DMS_AUTH_MODE says.
 */
const crypto = require('crypto');

const BLOB_KIND = 'blob';
const RELEASE_KIND = 'release';
const PREVIEW_SECONDS = 60 * 60;
const LIVE_TTL_MS = 2000;

const lib = () => require('./index');
const parseData = (d) => { if (typeof d !== 'string') return d || {}; try { return JSON.parse(d); } catch { return {}; } };
const httpError = (status, message) => Object.assign(new Error(message), { status });

function decode(data) {
  const content = typeof data.content === 'string' ? data.content : '';
  return data.encoding === 'base64' ? Buffer.from(content, 'base64') : Buffer.from(content, 'utf8');
}
const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

// ---- the blob write check -----------------------------------------------------------------------------------

/**
 * A blob made through the row API: the content decodes, `sha256` and `size` are the server's, and an instance
 * holds one blob per sha256. Only the five keys are kept. An edit never reaches here (the rule refuses it), but
 * is refused anyway.
 */
function blobWriteCheck(findBySha) {
  return {
    keys: ['sha256', 'content', 'encoding', 'mime', 'size'],
    async check({ op, app, type, data }) {
      const { refuse } = require('../routes/dms/write-checks');
      if (op !== 'create') throw refuse('blob: a blob never changes; publish again to make a new release');
      const encoding = data.encoding == null ? 'utf8' : data.encoding;
      if (!['utf8', 'base64'].includes(encoding)) throw refuse('blob: encoding must be "utf8" or "base64"');
      const content = data.content == null ? '' : data.content;
      if (typeof content !== 'string') throw refuse('blob: content must be a string');
      if (encoding === 'base64' && !/^[A-Za-z0-9+/]*={0,2}$/.test(content.replace(/\s+/g, ''))) throw refuse('blob: content is not base64');
      const bytes = decode({ content, encoding });
      if (bytes.length > lib().MAX_FILE_BYTES) throw refuse(`blob: larger than ${lib().MAX_FILE_BYTES / 1048576} MB`);
      const sum = sha256(bytes);
      if (data.sha256 != null && data.sha256 !== sum) throw refuse('blob: sha256 is not the content\'s');
      const other = findBySha && await findBySha(app, type, sum);
      if (other) throw refuse(`blob: ${sum} is already stored in this app (row ${other.id})`);
      return { sha256: sum, content, encoding, mime: lib().mimeFor('', data.mime), size: bytes.length };
    },
  };
}

/**
 * The `release` check: no release is written through the row API, whatever the rules say (the rule's
 * `serverOnly` refuses it first; this holds on a site whose formats predate the kind). Publish writes them
 * directly, in its own transaction.
 */
const releaseWriteCheck = {
  keys: [],
  async check() {
    const { refuse } = require('../routes/dms/write-checks');
    throw refuse('release: written by the server only (POST /_dms/apps/<app>/static/<instance>/publish)');
  },
};

// ---- finding the pattern and its live release -------------------------------------------------------------

/** The pattern row of `app` whose instance is `instance` ({ id, type, data }), or null. */
async function findPattern(controller, app, instance) {
  const rows = await controller.findPatternRows(app, instance);
  return rows[0] ? { ...rows[0], data: parseData(rows[0].data) } : null;
}

const liveCache = new Map();      // `${app}\n${instance}` → { at, promise }
const releaseCache = new Map();   // release row id → { id, type, data } (immutable)

function forgetLive(app, instance) { liveCache.delete(`${app}\n${instance}`); }

async function releaseRow(controller, app, id) {
  const key = `${app}\n${id}`;
  if (releaseCache.has(key)) return releaseCache.get(key);
  const [row] = await controller.getDataById([id], ['id', 'app', 'type', 'data'], app);
  if (!row) return null;
  const out = { id: +row.id, type: row.type, data: parseData(row.data) };
  if (releaseCache.size > 500) releaseCache.clear();
  releaseCache.set(key, out);
  return out;
}

/**
 * What a visitor gets: `{ pattern, release }`. `release` is null when the app was never published (the working
 * files are live); `broken` when the pointer names no release of this instance (served as an error, never the
 * working files). Cached LIVE_TTL_MS; publish and rollback forget it at once.
 */
function liveState(controller, app, instance) {
  const key = `${app}\n${instance}`;
  const hit = liveCache.get(key);
  if (hit && Date.now() - hit.at < LIVE_TTL_MS) return hit.promise;
  const promise = (async () => {
    const pattern = await findPattern(controller, app, instance);
    if (!pattern) return { pattern: null, release: null };
    const id = pattern.data.live_release;
    if (id == null || id === '') return { pattern, release: null };
    const rel = Number.isInteger(+id) && +id > 0 ? await releaseRow(controller, app, +id) : null;
    if (!rel || rel.type !== `${instance}|${RELEASE_KIND}`) return { pattern, release: null, broken: true };
    return { pattern, release: rel };
  })().catch((e) => { liveCache.delete(key); throw e; });
  liveCache.set(key, { at: Date.now(), promise });
  return promise;
}

/** A published version of the instance (any, not only the live one), or null. */
async function releaseByVersion(controller, app, instance, version) {
  // read by listing: data->>'version' is a number on SQLite and text on Postgres, so it can't be compared to one value
  const rows = await controller.getRowsByTypes(app, [`${instance}|${RELEASE_KIND}`]);
  const row = rows.map(r => ({ id: +r.id, type: r.type, data: parseData(r.data) })).find(r => Number(r.data.version) === Number(version));
  return row || null;
}

/** The blob a release maps `filePath` to, with the type it is served as; null when it has none. */
async function releaseFile(controller, app, instance, release, filePath) {
  const files = release.data.files || {};
  const id = files[filePath];
  if (id == null) return null;
  const [row] = await controller.getDataById([id], ['id', 'app', 'type', 'data'], app);
  if (!row || row.type !== `${instance}|${BLOB_KIND}`) return null;
  const data = parseData(row.data);
  const mime = (release.data.mimes && release.data.mimes[filePath]) || data.mime;
  return { row: { id: +row.id, type: row.type, data }, data: { ...data, mime } };
}

// ---- publish and rollback -----------------------------------------------------------------------------------

/** The app's live URL on its content origin, for a response; null when the server has no content origin. */
function liveUrl(req, app, instance) {
  const origin = req ? lib().contentOriginFor(req, { app, instance }) : null;
  return origin ? `${origin}/_app/${encodeURIComponent(app)}/${encodeURIComponent(instance)}/` : null;
}

/**
 * Snapshots the working files into blobs and a new release, and makes it live, in one transaction (the pattern
 * row locked first, so two publishes of one app can't take the same version).
 */
async function publish(controller, { app, instance, user, note }) {
  const { normalizeAppPath, mimeFor } = lib();
  const pattern = await findPattern(controller, app, instance);
  if (!pattern) throw httpError(404, `No app "${instance}" on ${app}`);
  const fileType = `${instance}|file`, blobType = `${instance}|${BLOB_KIND}`, relType = `${instance}|${RELEASE_KIND}`;
  if (note != null && (typeof note !== 'string' || note.length > 2000)) throw httpError(400, 'note must be text, at most 2000 characters');
  const out = await controller.transactRows(app, [fileType, blobType, relType, pattern.type], async (w) => {
    if (!(await w.lock(pattern.type, pattern.id))) throw httpError(404, `No app "${instance}" on ${app}`);
    const files = await w.rows(fileType);
    if (!files.length) throw httpError(409, 'Nothing to publish: this app has no files. Push them first (dms app push).');
    const known = new Map((await w.rows(blobType, { keys: ['sha256', 'mime'] })).map(b => [b.data.sha256, b]));
    const versions = (await w.rows(relType, { keys: ['version'] })).map(r => Number(r.data.version) || 0);
    const version = Math.max(0, ...versions) + 1;
    const map = {}, mimes = {};
    let newBlobs = 0;
    for (const f of files.sort((a, b) => String(a.data.path).localeCompare(String(b.data.path)))) {
      const filePath = normalizeAppPath(f.data.path);
      if (!filePath || map[filePath] !== undefined) continue;
      const bytes = decode(f.data);
      const sum = sha256(bytes);
      const mime = mimeFor(filePath, f.data.mime);
      let blob = known.get(sum);
      if (!blob) {
        blob = await w.create(blobType, { sha256: sum, content: f.data.content || '', encoding: f.data.encoding === 'base64' ? 'base64' : 'utf8', mime, size: bytes.length });
        known.set(sum, blob);
        newBlobs++;
      }
      map[filePath] = +blob.id;
      if (mime !== blob.data.mime) mimes[filePath] = mime;
    }
    const rel = await w.create(relType, {
      version, files: map, ...(Object.keys(mimes).length ? { mimes } : {}),
      created_at: new Date().toISOString(), created_by: user ? String(user.email || user.id) : null, note: note || '',
    });
    await w.merge(pattern.type, pattern.id, { live_release: +rel.id });
    return { version, release_id: +rel.id, files: Object.keys(map).length, new_blobs: newBlobs };
  }, user);
  forgetLive(app, instance);
  return out;
}

/** Makes `version` live (or, with none, the newest release older than the live one). */
async function rollback(controller, { app, instance, version, user }) {
  const pattern = await findPattern(controller, app, instance);
  if (!pattern) throw httpError(404, `No app "${instance}" on ${app}`);
  if (version != null && !(Number.isInteger(+version) && +version > 0)) throw httpError(400, 'version must be a positive whole number');
  const relType = `${instance}|${RELEASE_KIND}`;
  const out = await controller.transactRows(app, [relType, pattern.type], async (w) => {
    const locked = await w.lock(pattern.type, pattern.id);
    if (!locked) throw httpError(404, `No app "${instance}" on ${app}`);
    const releases = (await w.rows(relType, { keys: ['version'] })).map(r => ({ id: +r.id, version: Number(r.data.version) }));
    if (!releases.length) throw httpError(409, 'This app has never been published.');
    const live = releases.find(r => String(r.id) === String(locked.data.live_release));
    let target;
    if (version != null) {
      target = releases.find(r => r.version === +version);
      if (!target) throw httpError(404, `No version ${version}; this app has ${releases.map(r => r.version).sort((a, b) => a - b).join(', ')}`);
    } else {
      const older = releases.filter(r => live && r.version < live.version).sort((a, b) => b.version - a.version);
      if (!older.length) throw httpError(409, live ? `Version ${live.version} is the oldest; there is nothing to roll back to.` : 'No release is live; name a version.');
      target = older[0];
    }
    await w.merge(pattern.type, pattern.id, { live_release: target.id });
    return { version: target.version, release_id: target.id, previous: live ? live.version : null };
  }, user);
  forgetLive(app, instance);
  return out;
}

/** The instance's releases, newest first, and which is live. */
async function listReleases(controller, { app, instance }) {
  const pattern = await findPattern(controller, app, instance);
  if (!pattern) throw httpError(404, `No app "${instance}" on ${app}`);
  const rows = await controller.getRowsByTypes(app, [`${instance}|${RELEASE_KIND}`]);
  const releases = rows.map(r => ({ id: +r.id, data: parseData(r.data) }))
    .map(r => ({ version: Number(r.data.version), release_id: r.id, created_at: r.data.created_at || null, created_by: r.data.created_by || null, note: r.data.note || '', files: Object.keys(r.data.files || {}).length }))
    .sort((a, b) => b.version - a.version);
  const liveId = pattern.data.live_release;
  const live = releases.find(r => String(r.release_id) === String(liveId)) || null;
  return { live: live ? { version: live.version, release_id: live.release_id } : null, releases };
}

// ---- preview links ------------------------------------------------------------------------------------------

function previewKey() {
  const { JWT_SECRET } = require('../auth/utils/crypto');
  return crypto.createHmac('sha256', String(JWT_SECRET)).update('dms static app preview').digest();
}
const previewMac = (app, instance, exp) => crypto.createHmac('sha256', previewKey()).update(`${app}\n${instance}\n${exp}`).digest('base64url');

/** A token for `/_app_preview/<token>/<app>/<instance>/`: `<expiry seconds>.<mac>`. */
function previewToken(app, instance, now = Date.now()) {
  const exp = Math.floor(now / 1000) + PREVIEW_SECONDS;
  return { token: `${exp}.${previewMac(app, instance, exp)}`, expires_at: new Date(exp * 1000).toISOString() };
}

function previewTokenValid(token, app, instance, now = Date.now()) {
  const m = /^(\d{9,12})\.([A-Za-z0-9_-]{43})$/.exec(String(token || ''));
  if (!m || +m[1] * 1000 < now) return false;
  const want = Buffer.from(previewMac(app, instance, m[1]));
  const got = Buffer.from(m[2]);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

// ---- the routes ---------------------------------------------------------------------------------------------

const APP = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const INSTANCE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

/**
 * Mounts the release routes on the DMS server. Injectable for the tests: `controller`, `requireCan`,
 * `authorize` / `applyMode`, `verified(app)` (publishing held until the tenant's email is verified).
 */
function registerReleaseRoutes(app, { controller, requireCan, authorize, applyMode, verified } = {}) {
  if (!controller) controller = require('../routes/dms/dms.route').controller;
  if (!requireCan || !authorize || !applyMode) ({ requireCan, authorize, applyMode } = require('../routes/auth'));
  const base = '/_dms/apps/:app/static/:instance';
  const fail = (res, e) => {
    if (!e.status || e.status >= 500) console.error('[static releases]', e.message);
    res.status(e.status || 500).json({ error: e.status ? e.message : `Server error: ${e.message}` });
  };

  // the app named, and that it exists; null once answered
  const target = async (req, res) => {
    const { app: siteApp, instance } = req.params;
    if (!APP.test(siteApp || '') || !INSTANCE.test(instance || '')) { res.status(400).json({ error: 'Bad app or instance name' }); return null; }
    const pattern = await findPattern(controller, siteApp, instance);
    if (!pattern) { res.status(404).json({ error: `No app "${instance}" on ${siteApp}` }); return null; }
    return { siteApp, instance, pattern };
  };
  // the caller, when they may edit the app's files; null once answered
  const editor = (req, res, { siteApp, instance }) => requireCan(req, res, {
    row: { app: siteApp, type: `${instance}|file`, data: {} }, verb: 'edit-app', app: siteApp, mode: 'enforce',
  });

  app.get(`${base}/live`, async (req, res) => {
    try {
      const t = await target(req, res);
      if (!t) return;
      const user = (req.availAuthContext && req.availAuthContext.user) || null;
      const d = await authorize({ row: { app: t.siteApp, type: `${t.instance}|file`, data: {} }, verb: 'read', user, app: t.siteApp });
      if (!applyMode(d, { guard: 'read', kind: 'read file', target: `${t.siteApp}/${t.instance}`, user, app: t.siteApp, mode: 'enforce', dedupe: true })) {
        return res.status(user ? 403 : 401).json({ error: user ? `Not authorized: ${d.reason}` : 'Sign in to do this' });
      }
      const live = await liveState(controller, t.siteApp, t.instance);
      let manifestData = null;
      if (live.release) {
        const f = await releaseFile(controller, t.siteApp, t.instance, live.release, lib().MANIFEST_PATH);
        manifestData = f && f.data;
      } else {
        const row = await controller.findByDataKey(t.siteApp, [`${t.instance}|file`], 'path', lib().MANIFEST_PATH).catch(() => null);
        manifestData = row && parseData(row.data);
      }
      let manifest = null;
      if (manifestData) {
        try { manifest = JSON.parse(decode(manifestData).toString('utf8')); } catch { manifest = null; }
      }
      res.set('Cache-Control', 'no-store');
      res.json({
        origin: lib().contentOriginFor(req, { app: t.siteApp, instance: t.instance }),
        published: !!live.release, broken: !!live.broken,
        version: live.release ? Number(live.release.data.version) : null,
        release_id: live.release ? live.release.id : null,
        manifest,
      });
    } catch (e) { fail(res, e); }
  });

  app.post(`${base}/publish`, async (req, res) => {
    try {
      const t = await target(req, res);
      if (!t) return;
      const user = await editor(req, res, t);
      if (!user) return;
      if (verified && !(await verified(t.siteApp))) {
        return res.status(403).json({ error: 'Verify your email address before publishing: open the link we sent you.', code: 'email_unverified' });
      }
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const r = await publish(controller, { app: t.siteApp, instance: t.instance, user, note: body.note });
      console.log(`[static releases] ${t.siteApp}/${t.instance}: published version ${r.version} (${r.files} files, ${r.new_blobs} new) by ${user.email || user.id}`);
      res.json({ ...r, url: liveUrl(req, t.siteApp, t.instance) });
    } catch (e) { fail(res, e); }
  });

  app.get(`${base}/releases`, async (req, res) => {
    try {
      const t = await target(req, res);
      if (!t) return;
      if (!(await editor(req, res, t))) return;
      res.set('Cache-Control', 'no-store');
      res.json(await listReleases(controller, { app: t.siteApp, instance: t.instance }));
    } catch (e) { fail(res, e); }
  });

  app.post(`${base}/rollback`, async (req, res) => {
    try {
      const t = await target(req, res);
      if (!t) return;
      const user = await editor(req, res, t);
      if (!user) return;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const r = await rollback(controller, { app: t.siteApp, instance: t.instance, version: body.version == null || body.version === '' ? null : body.version, user });
      console.log(`[static releases] ${t.siteApp}/${t.instance}: version ${r.version} is live again (was ${r.previous}) by ${user.email || user.id}`);
      res.json({ ...r, url: liveUrl(req, t.siteApp, t.instance) });
    } catch (e) { fail(res, e); }
  });

  app.post(`${base}/preview`, async (req, res) => {
    try {
      const t = await target(req, res);
      if (!t) return;
      if (!(await editor(req, res, t))) return;
      const origin = lib().contentOriginFor(req, { app: t.siteApp, instance: t.instance });
      if (!origin) return res.status(409).json({ error: "This server isn't set up to show apps (no content origin)." });
      const { token, expires_at } = previewToken(t.siteApp, t.instance);
      res.set('Cache-Control', 'no-store');
      res.json({ url: `${origin}/_app_preview/${token}/${encodeURIComponent(t.siteApp)}/${encodeURIComponent(t.instance)}/`, expires_at });
    } catch (e) { fail(res, e); }
  });
}

module.exports = {
  BLOB_KIND, RELEASE_KIND, PREVIEW_SECONDS,
  blobWriteCheck, releaseWriteCheck, findPattern, liveState, forgetLive, releaseByVersion, releaseFile,
  publish, rollback, listReleases, previewToken, previewTokenValid, registerReleaseRoutes,
};
