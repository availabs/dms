/**
 * The lookup route (`src/routes/lookup`; planning/tasks/current/lookup-field-row-reorder-owner-rows.md, part B):
 * signed-in only, https + allowlisted hosts only, no redirects, JSON only, a size cap, the cache and the per-user
 * limit. No database. The outside host is a stub `fetch`; the route runs on a real Express app over HTTP.
 *
 *   node tests/test-lookup.js
 */
const assert = require('assert');
const express = require('express');
const { createLookupHandler, checkUrl, allowedHosts } = require('../src/routes/lookup');

let passed = 0; let failed = 0;
async function t(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e && e.stack}`); }
}

const json = (obj, init = {}) => new Response(JSON.stringify(obj), { status: 200, headers: { 'content-type': 'application/json' }, ...init });

(async () => {
  console.log('\n--- checkUrl / allowedHosts ---');
  const hosts = allowedHosts(' api.example.com , Cat.Example.org ');
  await t('allowlist parsing: trimmed, lower-cased', async () => {
    assert.deepStrictEqual([...hosts], ['api.example.com', 'cat.example.org']);
  });
  await t('refusals: none configured, not a URL, http, credentials, another host', async () => {
    assert.strictEqual(checkUrl('https://api.example.com/x', new Set()).status, 503);
    assert.strictEqual(checkUrl('nope', hosts).status, 400);
    assert.strictEqual(checkUrl('http://api.example.com/x', hosts).status, 400);
    assert.strictEqual(checkUrl('https://u:p@api.example.com/x', hosts).status, 400);
    assert.strictEqual(checkUrl('https://api.example.com.evil.net/x', hosts).status, 403);
    assert.strictEqual(checkUrl('https://169.254.169.254/latest', hosts).status, 403);
  });
  await t('an allowed URL passes, fragment dropped', async () => {
    assert.strictEqual(checkUrl('https://CAT.example.org/s?q=a b#frag', hosts).url, 'https://cat.example.org/s?q=a%20b');
  });

  console.log('\n--- the route over HTTP ---');
  const seen = [];
  let clock = 1_000_000;
  const fetchImpl = async (url, init) => {
    seen.push({ url, init });
    const u = new URL(url);
    if (u.pathname === '/redirect') return new Response(null, { status: 302, headers: { location: 'https://elsewhere/' } });
    if (u.pathname === '/html') return new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } });
    if (u.pathname === '/big') return new Response('{"a":"' + 'x'.repeat(1024 * 1024 + 10) + '"}', { status: 200, headers: { 'content-type': 'application/json' } });
    if (u.pathname === '/500') return json({ error: 'boom' }, { status: 500 });
    return json({ data: [{ title: 'the record', q: u.searchParams.get('q') }] });
  };
  const app = express();
  app.use((req, res, next) => { // stands in for the JWT middleware
    const id = req.get('x-test-user');
    if (id) req.availAuthContext = { user: { id: +id, email: `${id}@x` } };
    next();
  });
  app.get('/_dms/lookup', createLookupHandler({ fetchImpl, hosts, now: () => clock }));
  const server = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}/_dms/lookup?url=`;
  const get = (url, user = '7') => fetch(base + encodeURIComponent(url), { headers: user ? { 'x-test-user': user } : {} });

  await t('anonymous: 401, nothing fetched', async () => {
    const r = await get('https://api.example.com/s?q=a', null);
    assert.strictEqual(r.status, 401);
    assert.strictEqual(seen.length, 0);
  });
  await t('a host not on the list: 403, nothing fetched', async () => {
    const r = await get('https://other.example.com/s?q=a');
    assert.strictEqual(r.status, 403);
    assert.strictEqual(seen.length, 0);
  });
  await t('an allowed search is passed through as JSON, GET with no redirects', async () => {
    const r = await get('https://api.example.com/s?q=boygenius');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.headers.get('x-dms-lookup-cache'), 'miss');
    assert.deepStrictEqual(await r.json(), { data: [{ title: 'the record', q: 'boygenius' }] });
    assert.strictEqual(seen.length, 1);
    assert.strictEqual(seen[0].init.method, 'GET');
    assert.strictEqual(seen[0].init.redirect, 'manual');
  });
  await t('the same URL again is answered from the cache', async () => {
    const r = await get('https://api.example.com/s?q=boygenius', '8');
    assert.strictEqual(r.headers.get('x-dms-lookup-cache'), 'hit');
    assert.strictEqual(seen.length, 1);
  });
  await t('after an hour the cache entry is stale and fetched again', async () => {
    clock += 61 * 60 * 1000;
    const r = await get('https://api.example.com/s?q=boygenius');
    assert.strictEqual(r.headers.get('x-dms-lookup-cache'), 'miss');
    assert.strictEqual(seen.length, 2);
  });
  await t('a redirect, an error status, HTML, or more than 1 MB: 502, not cached', async () => {
    for (const p of ['/redirect', '/500', '/html', '/big']) {
      const r = await get(`https://api.example.com${p}`);
      assert.strictEqual(r.status, 502, p);
    }
    const n = seen.length;
    await get('https://api.example.com/html');
    assert.strictEqual(seen.length, n + 1);
  });
  await t('30 calls in 10 s per user, then 429; another user unaffected; later allowed again', async () => {
    clock += 60 * 1000;
    let last;
    for (let i = 0; i < 31; i++) last = await get(`https://api.example.com/s?q=n${i}`, '9');
    assert.strictEqual(last.status, 429);
    assert.strictEqual((await get('https://api.example.com/s?q=other', '10')).status, 200);
    clock += 11 * 1000;
    assert.strictEqual((await get('https://api.example.com/s?q=again', '9')).status, 200);
  });
  await t('a cached answer is served even when the user is over the limit', async () => {
    for (let i = 0; i < 31; i++) await get(`https://api.example.com/s?q=m${i}`, '11');
    assert.strictEqual((await get('https://api.example.com/s?q=boygenius', '11')).status, 200);
  });

  server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
