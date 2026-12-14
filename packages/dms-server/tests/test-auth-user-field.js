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
console.log(`\n${pass} passed`);
