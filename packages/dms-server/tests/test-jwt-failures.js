/**
 * JWT middleware failure classification
 * (planning/tasks/current/no-access-stub-default-theme.md, fix 2).
 *
 * The middleware must keep serving expected auth failures (bad/expired token,
 * unknown user) quietly as anonymous — but auth INFRASTRUCTURE failures
 * (auth-DB/network errors) were being swallowed by the same silent catch,
 * making every affected request anonymous with zero trace. Those must warn.
 *
 * Run: node tests/test-jwt-failures.js
 */
const assert = require('assert');
const { createJwtMiddleware } = require('../src/auth/jwt');
const { createUserToken, signToken } = require('../src/auth/utils/crypto');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.message}`); }
};

// Minimal fake auth DB. verifyAndGetUser issues two queries:
//   SELECT * FROM users WHERE email = $1
//   group lookup (joins groups/projects)
const makeDb = ({ users = [], groups = [], throwWith = null } = {}) => ({
  query: async (sql) => {
    if (throwWith) throw throwWith;
    if (/FROM users\b/i.test(sql)) return { rows: users }; // \b: not users_in_groups
    return { rows: groups };
  },
});

// Run the middleware once and capture console.warn calls
async function runMiddleware(db, token) {
  const middleware = createJwtMiddleware('unused-env', { db });
  const req = { method: 'POST', headers: token ? { authorization: token } : {} };
  const warns = [];
  const origWarn = console.warn;
  console.warn = (...args) => warns.push(args.join(' '));
  try {
    await new Promise((resolve) => middleware(req, {}, resolve));
  } finally {
    console.warn = origWarn;
  }
  return { user: req.availAuthContext?.user ?? null, warns };
}

async function main() {
  console.log('jwt middleware failure classification:');

  await t('valid token + healthy DB → user set, no warn', async () => {
    const token = await createUserToken('ok@test.com', 'HASH', 'proj');
    const db = makeDb({
      users: [{ id: 1, email: 'ok@test.com', password: 'HASH' }],
      groups: [{ name: 'Admin', auth_level: 10, meta: null }],
    });
    const { user, warns } = await runMiddleware(db, token);
    assert.strictEqual(user?.email, 'ok@test.com');
    assert.deepStrictEqual(user?.groups, ['Admin']);
    assert.strictEqual(warns.length, 0);
  });

  await t('no authorization header → anonymous, no warn', async () => {
    const { user, warns } = await runMiddleware(makeDb(), null);
    assert.strictEqual(user, null);
    assert.strictEqual(warns.length, 0);
  });

  await t('garbage token → anonymous, no warn (expected failure)', async () => {
    const { user, warns } = await runMiddleware(makeDb(), 'not-a-jwt');
    assert.strictEqual(user, null);
    assert.strictEqual(warns.length, 0);
  });

  await t('expired token → anonymous, no warn (expected failure)', async () => {
    const token = await signToken(
      { email: 'old@test.com', password: 'HASH', project: 'proj' }, -10);
    const { user, warns } = await runMiddleware(makeDb(), token);
    assert.strictEqual(user, null);
    assert.strictEqual(warns.length, 0);
  });

  await t('valid token, unknown user → anonymous, no warn (expected failure)', async () => {
    const token = await createUserToken('gone@test.com', 'HASH', 'proj');
    const { user, warns } = await runMiddleware(makeDb({ users: [] }), token);
    assert.strictEqual(user, null);
    assert.strictEqual(warns.length, 0);
  });

  await t('valid token + auth-DB error → anonymous AND warn logged', async () => {
    const token = await createUserToken('dbdown@test.com', 'HASH', 'proj');
    const db = makeDb({ throwWith: new Error('connect ECONNREFUSED 10.0.0.5:5432') });
    const { user, warns } = await runMiddleware(db, token);
    assert.strictEqual(user, null);
    assert.strictEqual(warns.length, 1, `expected 1 warn, got ${warns.length}`);
    assert(warns[0].includes('ECONNREFUSED'), `warn should carry the cause: ${warns[0]}`);
  });

  console.log('\ntoken cache (auth-levels-to-permissions, Resume step 3):');
  const { tokenCache } = require('../src/auth/jwt');
  const { afterAuthCall } = require('../src/auth');

  await t('the cache TTL does not slide: a token in steady use is re-verified after TOKEN_TTL', async () => {
    tokenCache.clear();
    const token = await createUserToken('slide@test.com', 'HASH', 'proj');
    const users = [{ id: 3, email: 'slide@test.com', password: 'HASH' }];
    const db = makeDb({ users, groups: [{ name: 'Editors', auth_level: 1, meta: null }] });
    assert.deepStrictEqual((await runMiddleware(db, token)).user.groups, ['Editors']);
    // verified 6 minutes ago, used a moment ago: before, each use reset the clock
    tokenCache.get(token).time = Date.now() - 6 * 60 * 1000;
    const after = makeDb({ users, groups: [] });
    assert.deepStrictEqual((await runMiddleware(after, token)).user.groups, [], 'expired entry re-verified');
  });

  await t('a successful group / password change empties the cache; a failed one or a read does not', async () => {
    tokenCache.clear();
    const token = await createUserToken('revoke@test.com', 'HASH', 'proj');
    const users = [{ id: 4, email: 'revoke@test.com', password: 'HASH' }];
    await runMiddleware(makeDb({ users, groups: [{ name: 'Editors', auth_level: 1, meta: null }] }), token);
    afterAuthCall('/users', { users: [] });
    afterAuthCall('/user/group/remove', { error: 'no such group' });
    assert.strictEqual(tokenCache.size, 1, 'reads and failures keep the cache');
    afterAuthCall('/user/group/remove', { message: 'removed' });
    assert.strictEqual(tokenCache.size, 0);
    const { user } = await runMiddleware(makeDb({ users, groups: [] }), token);
    assert.deepStrictEqual(user.groups, [], 'the removed group is gone on the next request');
  });

  // the token carries a stamp of the password hash, never the hash (rsc-view-pages.md S5 finding)
  const payloadOf = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));

  await t('a login token does not contain the password hash', async () => {
    const token = await createUserToken('stamp@test.com', '$2a$10$secrethashvalue', 'proj');
    const payload = payloadOf(token);
    assert.strictEqual(payload.password, undefined);
    assert.ok(payload.pw && !token.includes('secrethashvalue'));
  });

  await t('a token issued before a password change is refused after it', async () => {
    tokenCache.clear();
    const token = await createUserToken('changed@test.com', 'OLDHASH', 'proj');
    const { user, warns } = await runMiddleware(makeDb({ users: [{ id: 5, email: 'changed@test.com', password: 'NEWHASH' }] }), token);
    assert.strictEqual(user, null);
    assert.strictEqual(warns.length, 0);
  });

  await t('a token from before the stamp (carrying the hash) still works until it expires', async () => {
    tokenCache.clear();
    const token = await signToken({ email: 'legacy@test.com', password: 'HASH', project: 'proj' });
    const users = [{ id: 6, email: 'legacy@test.com', password: 'HASH' }];
    assert.strictEqual((await runMiddleware(makeDb({ users }), token)).user?.email, 'legacy@test.com');
    tokenCache.clear();
    const bad = await signToken({ email: 'legacy@test.com', password: 'OTHER', project: 'proj' });
    assert.strictEqual((await runMiddleware(makeDb({ users }), bad)).user, null);
  });

  await t('a user with no password matches no token', async () => {
    tokenCache.clear();
    const token = await signToken({ email: 'nopw@test.com', project: 'proj' });
    assert.strictEqual((await runMiddleware(makeDb({ users: [{ id: 7, email: 'nopw@test.com', password: null }] }), token)).user, null);
  });

  // sign out everywhere: the user's session_version is folded into the stamp (auth-sessions-renew-on-use.md)
  await t('a token from before the session version existed (version 0) still verifies', async () => {
    tokenCache.clear();
    const token = await createUserToken('v0@test.com', 'HASH', 'proj');
    const users = [{ id: 8, email: 'v0@test.com', password: 'HASH', session_version: 0 }];
    assert.strictEqual((await runMiddleware(makeDb({ users }), token)).user?.email, 'v0@test.com');
  });

  await t('bumping session_version refuses every token issued before; one issued after works', async () => {
    tokenCache.clear();
    const before = await createUserToken('bump@test.com', 'HASH', 'proj', 0);
    const users = [{ id: 9, email: 'bump@test.com', password: 'HASH', session_version: 1 }];
    assert.strictEqual((await runMiddleware(makeDb({ users }), before)).user, null);
    const after = await createUserToken('bump@test.com', 'HASH', 'proj', 1);
    assert.strictEqual((await runMiddleware(makeDb({ users }), after)).user?.email, 'bump@test.com');
  });

  await t('signing out everywhere also refuses a pre-stamp token (carrying the hash)', async () => {
    tokenCache.clear();
    const token = await signToken({ email: 'legacy2@test.com', password: 'HASH', project: 'proj' });
    const users = [{ id: 10, email: 'legacy2@test.com', password: 'HASH', session_version: 2 }];
    assert.strictEqual((await runMiddleware(makeDb({ users }), token)).user, null);
  });

  await t('a sign-out-everywhere call empties the token cache', async () => {
    tokenCache.clear();
    const token = await createUserToken('cache@test.com', 'HASH', 'proj');
    await runMiddleware(makeDb({ users: [{ id: 11, email: 'cache@test.com', password: 'HASH' }] }), token);
    assert.strictEqual(tokenCache.size, 1);
    afterAuthCall('/sessions/revoke', { token: 'new' });
    assert.strictEqual(tokenCache.size, 0);
  });

  await t('JWT_EXPIRY defaults to 30 days', async () => {
    if (process.env.JWT_EXPIRY) return; // an explicit setting wins; nothing to check
    const token = await createUserToken('exp@test.com', 'HASH', 'proj');
    const { exp, iat } = payloadOf(token);
    assert.strictEqual(exp - iat, 30 * 24 * 3600);
  });

  console.log(`\njwt-failure tests: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
