#!/usr/bin/env node
/**
 * The access summary (src/routes/auth/summary.js) over real DMS rows: containers are the rows directly
 * beneath the site, exceptions the rows beneath them that carry grants of their own, counted by kind.
 *
 *   DMS_TEST_DB=cli-test DMS_DB_ENV=cli-test node tests/test-access-summary.js
 */
'use strict';
const DMS_DB = process.env.DMS_TEST_DB || 'cli-test';
process.env.DMS_DB_ENV = process.env.DMS_DB_ENV || DMS_DB;

const assert = require('assert');
const AUTH = require('../src/routes/auth');
const { siteAccessSummary } = require('../src/routes/auth/summary');

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${e.stack.split('\n').slice(0, 4).join('\n      ')}`); }
};

(async () => {
  const { getDb, awaitReady } = require('../src/db');
  getDb(DMS_DB);
  await awaitReady();
  const controller = require('../src/routes/dms/dms.controller').createController(DMS_DB);
  const APP = `summary_${Date.now()}`;
  const insert = async (type, data) => +(await controller.createData([APP, type, data], null))[0].id;

  const siteId = await insert('prod:site', { site_name: 'summary', authPermissions: { groups: { Managers: ['auth-users'], public: [] }, users: {} } });
  const docs = await insert('prod|docs:pattern', { name: 'docs', pattern_type: 'page',
    authPermissions: { '*': { groups: { Staff: ['view-page', 'edit-page'], public: ['view-page'] }, users: { 7: ['publish-page'] } },
      north: { groups: { Staff: ['view-page'] }, users: {} } } });
  const blank = await insert('prod|blank:pattern', { name: 'blank', pattern_type: 'page' });
  const env = await insert('prod|main:dmsenv', { name: 'main', authPermissions: { groups: { Analysts: ['view-source'] }, users: {} } });
  for (let i = 0; i < 4; i++) await insert('docs|page', { title: `plain ${i}` });
  const added = await insert('docs|page', { title: 'adds a verb', authPermissions: { groups: { Staff: ['view-page', 'edit-page', 'publish-page'] }, users: {} } });
  const removed = await insert('docs|page', { title: 'removes one', authPermissions: { groups: { Staff: [] }, users: {} } });
  const sealed = await insert('docs|page', { title: 'sealed', authPermissions: { groups: {}, users: { 9: ['view-page'] }, reach: { inherit: false } } });
  await insert('docs|page', { title: 'empty grants', authPermissions: { groups: {}, users: {} } });
  await insert('docs|page', { title: 'malformed', authPermissions: { groups: ['nope'] } }).catch(() => null);
  await insert('docs|component', { title: 'a section' });
  // many rows that say the same thing: one exception, counted. A different verb order is still the same.
  const alike = [];
  for (let i = 0; i < 5; i++) alike.push(await insert('docs|component', { title: `section ${i}`, authPermissions: { groups: { Editors: i % 2 ? ['edit-page', 'view-page'] : ['view-page', 'edit-page'] }, users: {} } }));
  const unlike = await insert('docs|component', { title: 'its own', authPermissions: { groups: { Editors: ['view-page'] }, users: {} } });
  const source = await insert('main|counts:source', { name: 'counts', auth_permissions: { groups: { Analysts: ['view-source', 'download-source'] }, users: {} } });
  await insert('main|other:source', { name: 'other' });
  AUTH.clearSnapshots();

  const s = await siteAccessSummary(APP, { controller });
  const by = Object.fromEntries(s.containers.map(c => [c.instance, c]));

  await t('the site row\'s own grants, and the mode', async () => {
    assert.strictEqual(+s.site.id, siteId);
    assert.deepStrictEqual(s.site.grants.groups.Managers, ['auth-users']);
    assert.ok(['log', 'enforce'].includes(s.mode));
  });
  await t('containers: every row directly beneath the site, with or without grants', async () => {
    assert.deepStrictEqual(Object.keys(by).sort(), ['blank', 'docs', 'main']);
    assert.strictEqual(+by.docs.id, docs);
    assert.strictEqual(+by.blank.id, blank);
    assert.strictEqual(+by.main.id, env);
    assert.deepStrictEqual(by.blank.grants.self, { groups: {}, users: {} });
    assert.deepStrictEqual(by.docs.grants.self.groups.Staff, ['view-page', 'edit-page']);
    assert.deepStrictEqual(by.docs.grants.descendants.users, { 7: ['publish-page'] });
    assert.deepStrictEqual(by.docs.reach, { inherit: true, override: true });
    assert.strictEqual(by.docs.stored.key, 'authPermissions');
    assert.deepStrictEqual(Object.keys(by.docs.stored.value).sort(), ['*', 'north'], 'as stored, every subdomain');
    assert.deepStrictEqual(by.blank.stored, { key: 'authPermissions', value: null });
    assert.strictEqual(s.site.stored.key, 'authPermissions');
  });
  await t('exceptions: rows beneath that carry grants; an empty grant is none; reach rides along', async () => {
    const ex = Object.fromEntries(by.docs.exceptions.map(e => [+e.id, e]));
    assert.deepStrictEqual(Object.keys(ex).map(Number).sort((a, b) => a - b), [added, removed, sealed, alike[0], unlike].sort((a, b) => a - b));
    assert.deepStrictEqual([ex[added].count, ex[removed].count, ex[sealed].count], [1, 1, 1]);
    assert.deepStrictEqual(ex[added].grants.groups.Staff, ['view-page', 'edit-page', 'publish-page']);
    assert.deepStrictEqual(ex[removed].grants.groups.Staff, []);
    assert.deepStrictEqual(ex[sealed].reach, { inherit: false, override: true });
    assert.strictEqual(ex[added].label, 'adds a verb');
    assert.strictEqual(ex[added].kind, 'page');
    assert.deepStrictEqual(by.blank.exceptions, []);
  });
  await t('rows of one kind that say the same are one exception with a count; a page saying it too is its own', async () => {
    const ex = Object.fromEntries(by.docs.exceptions.map(e => [+e.id, e]));
    assert.deepStrictEqual([ex[alike[0]].count, ex[alike[0]].kind, ex[alike[0]].label], [5, 'component', null]);
    assert.deepStrictEqual([ex[unlike].count, ex[unlike].label], [1, 'its own']);
    assert.strictEqual(by.docs.exceptions.reduce((n, e) => n + e.count, 0), 9);
  });
  await t('a source with its own grants is an exception of its environment', async () => {
    assert.deepStrictEqual(by.main.exceptions.map(e => [+e.id, e.kind, e.label]), [[source, 'source', 'counts']]);
  });
  await t('rows beneath each container, by kind', async () => {
    assert.ok(by.docs.rows.page >= 8, JSON.stringify(by.docs.rows));
    assert.strictEqual(by.docs.rows.component, 7);
    assert.strictEqual(by.main.rows.source, 2);
    assert.deepStrictEqual(by.blank.rows, {});
  });
  await t('a subdomain\'s entry is what is read for that subdomain', async () => {
    AUTH.clearSnapshots();
    const n = await siteAccessSummary(APP, { controller, subdomain: 'north' });
    const d = n.containers.find(c => c.instance === 'docs');
    assert.deepStrictEqual(d.grants.self, { groups: { Staff: ['view-page'] }, users: {} });
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
