/**
 * The API's CORS allow-list (src/cors.js; ITS plan 1.3, its-cors-lockdown.md), over HTTP: an allowed origin gets the
 * headers with credentials, a refused one none and a 403 preflight; no Origin is unaffected. Allowed: the request's
 * own host, a hosted site (a real sites folder) and its tenant-hub stand-in, DMS_PUBLIC_URL, DMS_CORS_ORIGINS
 * (unset = every origin, `self`, exact and `*.` patterns, `*`), localhost by DMS_CORS_ALLOW_LOCALHOST and NODE_ENV.
 * No database.
 *
 * Run: node tests/test-cors.js
 */
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');

const cors = require('../src/cors');
const { createSitesMiddleware } = require('../src/sites');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 3).join('\n      ')}`); }
};

const ENV = ['DMS_CORS_ORIGINS', 'DMS_CORS_ALLOW_LOCALHOST', 'DMS_PUBLIC_URL', 'NODE_ENV'];
const saved = Object.fromEntries(ENV.map(k => [k, process.env[k]]));
const setEnv = (vals) => { for (const k of ENV) { if (vals[k] === undefined) delete process.env[k]; else process.env[k] = vals[k]; } };

// a sites folder with one hosted site
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cors-sites-'));
fs.mkdirSync(path.join(root, 'alpha', 'builds', 'b1', 'client'), { recursive: true });
fs.writeFileSync(path.join(root, 'alpha', 'builds', 'b1', 'client', 'index.html'), '<html></html>');
fs.writeFileSync(path.join(root, 'alpha', 'site.json'), JSON.stringify({ hosts: ['www.alpha.test', '*.alpha.test'], live: 'b1' }));
const sites = createSitesMiddleware({ sitesDir: root });
const hubTenant = (h) => h === 'hub.test' || h.endsWith('.hub.test');   // stands in for resolveHost on a hub

let server, port;
function start() {
  const app = express();
  // a fresh check per server, so the per-origin cache never carries one case's env into the next
  app.use(cors.corsMiddleware(cors.createCorsCheck({ servesHost: h => sites.servesHost(h) || hubTenant(h) })));
  app.all('/graph', (req, res) => res.json({ ok: true }));
  return new Promise(r => { server = app.listen(0, '127.0.0.1', () => { port = server.address().port; r(); }); });
}
const stop = () => new Promise(r => server.close(r));

function request(method, origin, host) {
  return new Promise((resolve, reject) => {
    const headers = {};
    if (origin) headers.Origin = origin;
    if (host) headers.Host = host;
    if (method === 'OPTIONS') { headers['Access-Control-Request-Method'] = 'POST'; headers['Access-Control-Request-Headers'] = 'authorization,content-type'; }
    const req = http.request({ host: '127.0.0.1', port, path: '/graph', method, headers }, res => {
      let body = ''; res.on('data', c => body += c); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject); req.end();
  });
}
const allowed = async (origin, host) => {
  const r = await request('GET', origin, host);
  assert.strictEqual(r.headers['access-control-allow-origin'], origin, `${origin} should be allowed`);
  assert.strictEqual(r.headers['access-control-allow-credentials'], 'true');
  assert.match(r.headers.vary || '', /Origin/);
};
const refused = async (origin, host) => {
  const r = await request('GET', origin, host);
  assert.strictEqual(r.status, 200, 'the request itself still answers');
  assert.strictEqual(r.headers['access-control-allow-origin'], undefined, `${origin} should be refused`);
  assert.strictEqual(r.headers['access-control-allow-credentials'], undefined);
};
const withEnv = async (vals, fn) => { setEnv(vals); await start(); try { await fn(); } finally { await stop(); } };

async function run() {
  console.log('\nCORS allow-list (ITS 1.3)');

  await t('off by default: with DMS_CORS_ORIGINS unset every origin is allowed (nothing breaks on deploy)', () => withEnv({ NODE_ENV: 'production' }, async () => {
    await allowed('https://evil.example');
    await allowed('http://localhost:5173');
    assert.strictEqual((await request('OPTIONS', 'https://evil.example')).status, 200);
  }));

  await t('self: other origins refused, the preflight 403; no Origin unaffected', () => withEnv({ NODE_ENV: 'production', DMS_CORS_ORIGINS: 'self' }, async () => {
    await refused('https://evil.example');
    const pre = await request('OPTIONS', 'https://evil.example');
    assert.strictEqual(pre.status, 403);
    assert.strictEqual(pre.headers['access-control-allow-origin'], undefined);
    const plain = await request('GET');
    assert.strictEqual(plain.status, 200);
    assert.strictEqual(plain.headers['access-control-allow-origin'], undefined);
    assert.match(plain.headers['cache-control'], /no-store/);
  }));

  await t('the request\'s own host, a hosted site (exact and wildcard) and a hub tenant are allowed', () => withEnv({ NODE_ENV: 'production', DMS_CORS_ORIGINS: 'self' }, async () => {
    await allowed('https://api.own.test', 'api.own.test');
    await allowed('https://www.alpha.test');
    await allowed('https://maps.alpha.test');
    await allowed('https://mny.hub.test');
    await refused('https://alpha.test.evil.example');
    const pre = await request('OPTIONS', 'https://www.alpha.test');
    assert.strictEqual(pre.status, 200);
    assert.match(pre.headers['access-control-allow-headers'], /Authorization/);
  }));

  await t('DMS_CORS_ORIGINS: exact origins (scheme and port count) and *. patterns', () => withEnv({
    NODE_ENV: 'production', DMS_CORS_ORIGINS: 'https://mitigateny.org/, https://*.netlify-site.test',
  }, async () => {
    await allowed('https://mitigateny.org');
    await refused('http://mitigateny.org');
    await refused('https://mitigateny.org:8443');
    await refused('https://www.mitigateny.org');
    await allowed('https://preview.netlify-site.test');
    await refused('https://netlify-site.test');
    await refused('http://preview.netlify-site.test');
  }));

  await t('DMS_PUBLIC_URL\'s origin is allowed', () => withEnv({ NODE_ENV: 'production', DMS_CORS_ORIGINS: 'self', DMS_PUBLIC_URL: 'https://dms.example.org/' }, async () => {
    await allowed('https://dms.example.org');
  }));

  await t('localhost: off in production, on otherwise, DMS_CORS_ALLOW_LOCALHOST overrides both', async () => {
    await withEnv({ NODE_ENV: 'production', DMS_CORS_ORIGINS: 'self' }, async () => {
      await refused('http://localhost:5173');
      await refused('http://mny.localhost:5173');
    });
    await withEnv({ NODE_ENV: 'production', DMS_CORS_ORIGINS: 'self', DMS_CORS_ALLOW_LOCALHOST: '1' }, async () => {
      await allowed('http://localhost:5173');
      await allowed('http://mny.localhost:5173');
      await allowed('http://127.0.0.1:5173');
    });
    await withEnv({ DMS_CORS_ORIGINS: 'self' }, async () => { await allowed('http://localhost:5173'); });
    await withEnv({ DMS_CORS_ORIGINS: 'self', DMS_CORS_ALLOW_LOCALHOST: '0' }, async () => { await refused('http://localhost:5173'); });
  });

  await t('DMS_CORS_ORIGINS=* allows every origin (the old behaviour)', () => withEnv({ NODE_ENV: 'production', DMS_CORS_ORIGINS: '*' }, async () => {
    await allowed('https://anything.example');
  }));

  await t('a null or non-http Origin: allowed when all are (as before), refused with the list on', async () => {
    await withEnv({ NODE_ENV: 'production' }, async () => {
      await allowed('null');
      await allowed('file://x');
    });
    await withEnv({ NODE_ENV: 'production', DMS_CORS_ORIGINS: 'self' }, async () => {
      await refused('null');
      await refused('file://x');
    });
  });

  await t('describe() names what is allowed', async () => {
    setEnv({ NODE_ENV: 'production' });
    assert.match(cors.describe(), /every origin/);
    setEnv({ NODE_ENV: 'production', DMS_CORS_ORIGINS: 'self' });
    assert.match(cors.describe(), /own sites \(no others/);
    setEnv({ DMS_CORS_ORIGINS: 'https://a.org' });
    assert.match(cors.describe(), /localhost, https:\/\/a\.org/);
  });

  setEnv(saved);
  fs.rmSync(root, { recursive: true, force: true });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

run().catch(e => { console.error(e); process.exit(1); });
