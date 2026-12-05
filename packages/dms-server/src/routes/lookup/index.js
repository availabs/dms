'use strict';
/**
 * `GET /_dms/lookup?url=<https URL>`: a signed-in user's read of an outside JSON API, for the `lookup` column type
 * (search as you type over a catalogue; planning/tasks/current/lookup-field-row-reorder-owner-rows.md, part B).
 *
 * Most catalogues send no CORS header, so the browser can't call them itself; this passes the call through.
 * What may be called is the operator's choice, not a page author's: only https URLs whose host is listed in
 * `DMS_LOOKUP_HOSTS` (comma-separated host names; empty = the route answers 503). GET only, no redirects,
 * JSON only, 1 MB at most. Answers are cached in memory (1 hour, 2,000 entries) and each user may make 30 calls
 * in 10 seconds (429 after). Nothing is stored; nothing here knows any catalogue.
 */
const { requireUser } = require('../auth/requestUser');

const MAX_BYTES = 1024 * 1024;
const TIMEOUT_MS = 8000;
const CACHE_MS = 60 * 60 * 1000;
const CACHE_MAX = 2000;
const RATE_WINDOW_MS = 10 * 1000;
const RATE_MAX = 30;

function allowedHosts(raw = process.env.DMS_LOOKUP_HOSTS) {
  return new Set(String(raw || '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean));
}

/** The URL to call, or the reason it can't be: { url } | { status, error }. */
function checkUrl(raw, hosts) {
  if (!hosts.size) return { status: 503, error: 'lookups are not configured on this server (DMS_LOOKUP_HOSTS)' };
  let url;
  try { url = new URL(String(raw || '')); } catch { return { status: 400, error: 'url must be an absolute URL' }; }
  if (url.protocol !== 'https:') return { status: 400, error: 'url must be https' };
  if (url.username || url.password) return { status: 400, error: 'url must not carry credentials' };
  if (!hosts.has(url.hostname.toLowerCase())) return { status: 403, error: `host ${url.hostname} is not allowed for lookups` };
  url.hash = '';
  return { url: url.toString() };
}

async function readCapped(res, max) {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) throw new Error('response too large');
  const reader = res.body && res.body.getReader ? res.body.getReader() : null;
  if (!reader) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > max) throw new Error('response too large');
    return buf;
  }
  const chunks = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { reader.cancel().catch(() => {}); throw new Error('response too large'); }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

function createLookupHandler({ fetchImpl = globalThis.fetch, hosts = null, now = () => Date.now() } = {}) {
  const cache = new Map(); // url -> { at, body }
  const calls = new Map(); // user id -> [timestamps]

  return async function lookup(req, res) {
    const user = requireUser(req, res);
    if (!user) return;
    const checked = checkUrl(req.query && req.query.url, hosts || allowedHosts());
    if (checked.error) return res.status(checked.status).json({ error: checked.error });
    const { url } = checked;

    const hit = cache.get(url);
    if (hit && now() - hit.at < CACHE_MS) {
      cache.delete(url); cache.set(url, hit); // most recently used last
      res.set('Content-Type', 'application/json').set('X-DMS-Lookup-Cache', 'hit');
      return res.send(hit.body);
    }

    const key = String(user.id ?? user.email ?? 'user');
    const recent = (calls.get(key) || []).filter(t => now() - t < RATE_WINDOW_MS);
    if (recent.length >= RATE_MAX) {
      calls.set(key, recent);
      return res.status(429).json({ error: 'too many lookups; wait a few seconds' });
    }
    recent.push(now()); calls.set(key, recent);
    if (calls.size > 10000) calls.clear();

    let body;
    try {
      const out = await fetchImpl(url, {
        method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { Accept: 'application/json', 'User-Agent': 'dms-lookup/1.0' },
      });
      if (out.status >= 300 && out.status < 400) return res.status(502).json({ error: 'the lookup host answered with a redirect' });
      if (!out.ok) return res.status(502).json({ error: `the lookup host answered ${out.status}` });
      if (!/json|javascript/i.test(out.headers.get('content-type') || '')) return res.status(502).json({ error: 'the lookup host did not answer JSON' });
      body = await readCapped(out, MAX_BYTES);
      JSON.parse(body.toString('utf8'));
    } catch (e) {
      const msg = e && e.name === 'TimeoutError' ? 'the lookup host did not answer in time' : (e && e.message) || 'lookup failed';
      return res.status(502).json({ error: msg });
    }

    cache.set(url, { at: now(), body });
    while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    res.set('Content-Type', 'application/json').set('X-DMS-Lookup-Cache', 'miss');
    return res.send(body);
  };
}

function registerLookupRoutes(app, opts) {
  app.get('/_dms/lookup', createLookupHandler(opts));
}

module.exports = { registerLookupRoutes, createLookupHandler, checkUrl, allowedHosts };
