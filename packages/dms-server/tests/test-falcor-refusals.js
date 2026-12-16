/**
 * A refused Falcor call is answered with the refusal's own status, not 500
 * (planning: starter-first-hour-fixes.md, section C).
 *
 *   - `refusal(message, user)` (routes/auth/requestUser.js): 401 with nobody signed in, 403 with a user
 *   - `requireFalcorUser` throws a 401 refusal
 *   - the Falcor endpoint (utils/falcor-express) answers a thrown refusal with its status and
 *     `{ error: message }`, whether it is thrown while dispatching or delivered through the observable,
 *     and still answers 500 for any other error
 */
const http = require('http');
const express = require('express');

const falcorExpress = require('../src/utils/falcor-express');
const { refusal, requireFalcorUser } = require('../src/routes/auth/requestUser');

let passed = 0;
let failed = 0;
const assert = (ok, message) => { if (!ok) throw new Error(`Assertion failed: ${message}`); };
async function test(name, fn) {
  try { await fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (err) { console.log(`  ✗ ${name}: ${err.message}`); failed++; }
}

const failing = err => ({ subscribe(onNext, onError) { setImmediate(() => onError(err)); return { isDisposed: false, dispose() {} }; } });

/** The real endpoint over a data source whose `call` fails the way `how` says. */
async function ask(how) {
  const app = express();
  app.use(express.urlencoded({ extended: true }));
  app.use('/graph', falcorExpress.dataSourceRoute(() => ({ call: how })));
  const server = http.createServer(app);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const quiet = { log: console.log, error: console.error };
  console.log = console.error = () => {};
  try {
    const body = new URLSearchParams({ method: 'call', callPath: '["dms","data","edit"]', arguments: '[]', pathSuffixes: '[]', paths: '[]' });
    const res = await fetch(`http://127.0.0.1:${server.address().port}/graph`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    return { status: res.status, body: await res.json() };
  } finally {
    Object.assign(console, quiet);
    await new Promise(r => server.close(r));
  }
}

(async () => {
  console.log('falcor refusals');

  await test('refusal: 401 with nobody signed in, 403 with a user', () => {
    const anon = refusal('Sign in to do this', null);
    const user = refusal('Not authorized: missing edit-page', { id: 7 });
    assert(anon instanceof Error && anon.status === 401 && anon.message === 'Sign in to do this', 'anonymous is 401');
    assert(user instanceof Error && user.status === 403, 'a user is 403');
  });

  await test('requireFalcorUser: a 401 refusal with nobody signed in, the user otherwise', () => {
    let thrown = null;
    try { requireFalcorUser({}); } catch (e) { thrown = e; }
    assert(thrown && thrown.status === 401 && thrown.message === 'Sign in to do this', 'throws a 401 refusal');
    const user = { id: 1 };
    assert(requireFalcorUser({ user }) === user, 'returns the user');
  });

  await test('a route that refuses a signed-out caller answers 401', async () => {
    const r = await ask(() => failing(refusal('Sign in to do this', null)));
    assert(r.status === 401, `status ${r.status}`);
    assert(r.body.error === 'Sign in to do this' && Object.keys(r.body).length === 1, `body ${JSON.stringify(r.body)}`);
  });

  await test('a route that refuses a signed-in user answers 403', async () => {
    const r = await ask(() => failing(refusal('Not authorized: missing edit-page', { id: 7 })));
    assert(r.status === 403, `status ${r.status}`);
    assert(r.body.error === 'Not authorized: missing edit-page', `body ${JSON.stringify(r.body)}`);
  });

  await test('a refusal thrown while dispatching is answered the same way', async () => {
    const r = await ask(() => { throw refusal('Sign in to do this', null); });
    assert(r.status === 401 && r.body.error === 'Sign in to do this', `${r.status} ${JSON.stringify(r.body)}`);
  });

  await test('any other error is still a 500', async () => {
    const plain = await ask(() => failing(new Error('database is locked')));
    assert(plain.status === 500 && plain.body.error === 'database is locked', `${plain.status}`);
    const odd = Object.assign(new Error('conflict'), { status: 409 });
    assert((await ask(() => failing(odd))).status === 500, 'a status that is not a refusal is not passed through');
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
