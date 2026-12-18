/**
 * `{ perms, user: '<field>' }` in the rule language: the caller holds the verb AND the row's field holds their
 * user id ("the player named on the row"). Judged on the stored row; on a create, on what is being created.
 * Task: src/dms/planning/tasks/current/stage4-app-platform-gaps.md. The client copy is checked by
 * packages/dms/src/dms-manager/auth/can.test.js and kept identical by judge.sync.test.js.
 *
 * Run: node tests/test-auth-user-field.js
 */
const assert = require('assert');
const { judge } = require('../src/routes/auth/judge');

const PLAY = ['create-character'];
const RULE = {
  owner: 'self',
  ops: {
    create: PLAY,
    edit: { anyOf: [{ perms: ['run-game'] }, { perms: PLAY, user: 'player_user_id' }, { perms: PLAY, creator: true }] },
    delete: { anyOf: [{ perms: ['run-game'] }, { perms: PLAY, user: 'player_user_id' }] },
  },
};
const env = (user, perms, creator = false) => ({
  user, grants: { self: { perms } }, creator,
  holds: (ap, p) => !!ap && p.some(x => ap.perms.includes(x)), isBlank: () => false,
});
const ana = { id: 5, authed: true }, ben = { id: 6, authed: true };
let pass = 0;
const ok = (name, d, want) => { assert.strictEqual(d.allow, want, `${name}: ${d.reason}`); pass++; console.log(`  ✓ ${name}`); };

ok('player named on the row edits', judge(RULE, env(ben, PLAY), { op: 'edit', keys: ['hp'], row: { player_user_id: 6 } }), true);
ok('id stored as a string matches', judge(RULE, env(ben, PLAY), { op: 'edit', keys: ['hp'], row: { player_user_id: '6' } }), true);
ok('a list of ids matches', judge(RULE, env(ben, PLAY), { op: 'delete', row: { player_user_id: [4, 6] } }), true);
ok('someone else is refused', judge(RULE, env(ben, PLAY), { op: 'delete', row: { player_user_id: 5 } }), false);
ok('the refusal names the field', judge(RULE, env(ben, PLAY), { op: 'delete', row: { player_user_id: 5 } }).reason.includes('player_user_id') ? { allow: true } : { allow: false, reason: 'no field in reason' }, true);
ok('named but without the verb is refused', judge(RULE, env(ben, []), { op: 'delete', row: { player_user_id: 6 } }), false);
ok('no field on the row is refused', judge(RULE, env(ben, PLAY), { op: 'delete', row: {} }), false);
ok('signed out never matches', judge(RULE, env(null, PLAY), { op: 'delete', row: { player_user_id: 6 } }), false);
ok('the creator alternative still works', judge(RULE, env(ana, PLAY, true), { op: 'edit', keys: ['hp'], row: { player_user_id: 6 } }), true);
ok('the GM edits any', judge(RULE, env(ana, ['run-game']), { op: 'delete', row: { player_user_id: 6 } }), true);
ok('a rule without the clause is unchanged', judge({ owner: 'self', ops: { delete: PLAY } }, env(ben, PLAY), { op: 'delete', row: {} }), true);
// `when: [{ key, value }]` (gap 13): one value of a field needs more than the rest. A player soft-deletes their own
// character but only the GM may clear `deleted_at` (restore it).
const GM = ['run-game'];
const MINE = { anyOf: [{ perms: GM }, { perms: PLAY, user: 'player_user_id' }] };
const SOFT = { owner: 'self', ops: { edit: { fieldsFrom: 'rule', when: [{ key: 'deleted_at', value: null, perms: GM }], default: MINE } } };
const mine = { player_user_id: 6, deleted_at: '2026-12-16' };
ok('player soft-deletes their own character', judge(SOFT, env(ben, PLAY), { op: 'edit', keys: ['deleted_at'], patch: { deleted_at: '2026-12-16' }, row: { player_user_id: 6 } }), true);
ok('player cannot clear deleted_at (null)', judge(SOFT, env(ben, PLAY), { op: 'edit', keys: ['deleted_at'], patch: { deleted_at: null }, row: mine }), false);
ok('player cannot clear deleted_at (removed)', judge(SOFT, env(ben, PLAY), { op: 'edit', keys: ['deleted_at'], patch: {}, row: mine }), false);
ok("player cannot clear deleted_at ('')", judge(SOFT, env(ben, PLAY), { op: 'edit', keys: ['deleted_at'], patch: { deleted_at: '' }, row: mine }), false);
ok('player clearing it beside another field is refused', judge(SOFT, env(ben, PLAY), { op: 'edit', keys: ['hp', 'deleted_at'], patch: { hp: 3, deleted_at: null }, row: mine }), false);
ok('player edits other fields', judge(SOFT, env(ben, PLAY), { op: 'edit', keys: ['hp'], patch: { hp: 3 }, row: mine }), true);
ok('the GM clears deleted_at', judge(SOFT, env(ana, GM), { op: 'edit', keys: ['deleted_at'], patch: { deleted_at: null }, row: mine }), true);
ok('value matches by ===', judge({ owner: 'self', ops: { edit: { fieldsFrom: 'rule', when: [{ key: 'status', value: 'published', perms: GM }], default: PLAY } } },
  env(ben, PLAY), { op: 'edit', keys: ['status'], patch: { status: 'published' } }), false);
ok('another value falls to the default', judge({ owner: 'self', ops: { edit: { fieldsFrom: 'rule', when: [{ key: 'status', value: 'published', perms: GM }], default: PLAY } } },
  env(ben, PLAY), { op: 'edit', keys: ['status'], patch: { status: 'draft' } }), true);
console.log(`\n${pass} passed`);
