/**
 * CLI Integration Test Runner.
 *
 * Spins up a local dms-server (SQLite, per-app split mode), seeds
 * fixtures via the modern type scheme (see test/seed.js), then
 * exercises the commands and verifies output.
 *
 * Usage: node test/run.js
 */

import {
  startServer, stopServer, authenticate, runCli, seed, copyAsStack, HOST, STACK_HOST, STACK_PORT, STACK_SQLITE_PATH,
  describe, describeAsync, test, assert, assertEqual, assertIncludes, pass, summary,
} from './harness.js';
import { joinRoom, peekRoom, seedRoom } from './room-client.js';
import { existsSync, unlinkSync, mkdtempSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let server;
let stackServer;
let manifest;

async function run() {
  console.log('\nDMS CLI Integration Tests\n');

  console.log('Setup:');
  server = await startServer();
  await authenticate();

  console.log('Seeding:');
  manifest = seed();
  console.log(
    `  Seeded: site=${manifest.site}, ${manifest.patterns.length} patterns, `
    + `${manifest.pages.length} pages, ${manifest.sections.length} sections, `
    + `${manifest.dmsEnvs.length} dmsEnvs, ${manifest.sources.length} sources`
  );

  // ================================================================
  // PHASE 1 — Raw commands
  // ================================================================

  describe('Phase 1 — Raw commands', () => {
    test('raw get returns correct item');
    const rawGet = runCli(`raw get ${manifest.site}`);
    assert(rawGet.json, 'should return JSON');
    // Server returns id as a string; manifest stores it as a number.
    assertEqual(parseInt(rawGet.json.id, 10), manifest.site, 'id matches');
    pass();

    test('raw list returns items');
    // Site type is `{TYPE}:site` under per-app split mode.
    const appType = `${manifest.app}+${manifest.type}:site`;
    const rawList = runCli(`raw list "${appType}"`);
    assert(rawList.json, 'should return JSON');
    assert(rawList.json.total >= 1, 'total >= 1');
    assert(rawList.json.items.length >= 1, 'has items');
    pass();

    test('raw create + get round-trip');
    const createResult = runCli(`raw create ${manifest.app} test-temp --data '{"hello":"world"}'`);
    assert(createResult.json, 'create returns JSON');
    const createdId = createResult.json.id;
    assert(createdId, 'has created id');

    const getResult = runCli(`raw get ${createdId}`);
    assert(getResult.json, 'get returns JSON');
    assertEqual(parseInt(getResult.json.id, 10), parseInt(createdId, 10), 'id matches round-trip');
    pass();
  });

  // ================================================================
  // PHASE 2 — Site / pattern / page / section
  // ================================================================

  describe('Phase 2 — Site commands', () => {
    test('site show returns site info');
    const siteShow = runCli('site show');
    assert(siteShow.json, 'should return JSON');
    assertEqual(siteShow.json.site_name, 'CLI Test Site', 'site_name matches');
    assertEqual(siteShow.json.pattern_count, 3, 'pattern_count is 3');
    pass();

    test('site patterns returns 3 patterns');
    const sitePatterns = runCli('site patterns');
    assert(sitePatterns.json, 'should return JSON');
    assert(Array.isArray(sitePatterns.json), 'is array');
    assertEqual(sitePatterns.json.length, 3, 'has 3 patterns');
    pass();

    test('site set-name: site_name and the pages patterns\' logo title (connector_small_fixes, item 5)');
    const named = runCli('site set-name "Renamed Site" --logo-link /docs');
    assert(named.json, `should return JSON: ${named.stdout || named.stderr || ''}`);
    assertEqual(named.json.site.name, 'Renamed Site', 'site name');
    assertEqual(named.json.site.was, 'CLI Test Site', 'the name before');
    assert(named.json.patterns.length >= 1, 'at least one pages pattern named');
    assertEqual(runCli('site show').json.site_name, 'Renamed Site', 'site show reads it');
    for (const p of named.json.patterns) {
      const row = runCli(`raw get ${p.id}`).json;
      const data = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
      const theme = typeof data.theme === 'string' ? JSON.parse(data.theme) : data.theme;
      assertEqual(theme.logo.title, 'Renamed Site', `pattern ${p.id} logo title`);
      assertEqual(theme.logo.linkPath, '/docs', `pattern ${p.id} logo link`);
    }
    runCli('site set-name "CLI Test Site"');
    assertEqual(runCli('site show').json.site_name, 'CLI Test Site', 'named back');
    pass();
  });

  describe('Phase 2 — Pattern commands', () => {
    test('pattern list returns patterns');
    const patList = runCli('pattern list');
    assert(patList.json, 'should return JSON');
    assert(patList.json.items.length >= 3, 'has at least 3 patterns');
    pass();

    test('pattern show by name');
    const patShow = runCli('pattern show docs');
    assert(patShow.json, 'should return JSON');
    assertEqual(patShow.json.name, 'docs', 'name matches');
    assertEqual(patShow.json.instance, 'docs', 'instance from row type');
    pass();

    test('pattern dump by name');
    const patDump = runCli('pattern dump docs');
    assert(patDump.json, 'should return JSON');
    assert(patDump.json.data, 'has data field');
    pass();
  });

  describe('Phase 2 — Page commands', () => {
    test('page list returns pages');
    const pageList = runCli('page list');
    assert(pageList.json, 'should return JSON');
    assert(pageList.json.items.length >= 3, 'has at least 3 pages');
    pass();

    test('page show by slug');
    const pageShow = runCli('page show home');
    assert(pageShow.json, 'should return JSON');
    assertEqual(pageShow.json.title, 'Home', 'title matches');
    assertEqual(pageShow.json.url_slug, 'home', 'slug matches');
    pass();

    test('page dump with --sections');
    const pageDump = runCli('page dump home --sections');
    assert(pageDump.json, 'should return JSON');
    assert(pageDump.json._expanded_sections, 'has expanded sections');
    assert(pageDump.json._expanded_sections.length >= 2, 'at least 2 sections');
    pass();

    test('page create/update/publish/unpublish/delete lifecycle');
    const createResult = runCli("page create --title 'Test Page' --slug 'test-page'");
    assert(createResult.json, 'create returns JSON');
    const testPageId = createResult.json.id;
    assert(testPageId, 'has created page id');

    const updateResult = runCli(`page update ${testPageId} --title 'Updated Test Page'`);
    assert(updateResult.json, 'update returns JSON');
    assertIncludes(updateResult.json.message, 'updated', 'update message');

    const pubResult = runCli(`page publish ${testPageId}`);
    assertIncludes(pubResult.json.message, 'published', 'publish message');

    const showPub = runCli(`page show ${testPageId}`);
    assertEqual(showPub.json.published, 'published', 'page is published');

    const unpubResult = runCli(`page unpublish ${testPageId}`);
    assertIncludes(unpubResult.json.message, 'unpublished', 'unpublish message');

    const delResult = runCli(`page delete ${testPageId} --yes`);
    assertIncludes(delResult.json.message, 'deleted', 'delete message');
    pass();
  });

  describe('Phase 2 — Section commands', () => {
    const homeSlug = 'home';

    test('section list returns sections');
    const secList = runCli(`section list ${homeSlug}`);
    assert(secList.json, 'should return JSON');
    assert(Array.isArray(secList.json), 'is array');
    assert(secList.json.length >= 2, 'has at least 2 sections');
    pass();

    test('section show by id');
    const sectionId = manifest.sections[0].id;
    const secShow = runCli(`section show ${sectionId}`);
    assert(secShow.json, 'should return JSON');
    assertEqual(secShow.json.title, 'Hero', 'title matches');
    pass();

    test('section dump by id');
    const secDump = runCli(`section dump ${sectionId}`);
    assert(secDump.json, 'should return JSON');
    assert(secDump.json.data, 'has data field');
    pass();

    test('section create/update/delete lifecycle');
    const createResult = runCli(
      `section create ${homeSlug} --element-type lexical --title 'New Section'`
    );
    assert(createResult.json, 'create returns JSON');
    const newSecId = createResult.json.id;
    assert(newSecId, 'has created section id');
    // Also confirm it ended up with the modern `|component` type.
    assertIncludes(createResult.json.type, '|component', 'created type ends in |component');

    const updateResult = runCli(`section update ${newSecId} --set title='Updated Section'`);
    assert(updateResult.json, 'update returns JSON');
    assertIncludes(updateResult.json.message, 'updated', 'update message');

    const delResult = runCli(`section delete ${newSecId} --page ${homeSlug}`);
    assertIncludes(delResult.json.message, 'deleted', 'delete message');
    pass();

    test('section create --element-type/--title/--level write the shape the page reads (design_to_live_page_fixes P2)');
    {
      const dataOf = (id) => runCli(`raw get ${id}`).json?.data || {};
      // the flags alone
      const a = runCli(`section create ${homeSlug} --element-type lexical --title 'Flags' --level 2`).json.id;
      let d = dataOf(a);
      let ok = assertEqual(d.element?.['element-type'], 'lexical', 'element-type inside data.element');
      ok = assert(d['element-type'] === undefined, 'no top-level element-type') && ok;
      ok = assertEqual(d.title, 'Flags', 'title at the top level (the section header reads it there)') && ok;
      ok = assertEqual(String(d.level), '2', 'level at the top level') && ok;
      ok = assert(!!d.trackingId, 'a trackingId') && ok;

      // flags merge into --data: --data's element-data is kept, --element-type and --title override
      const payload = { title: 'From data', size: '6', element: { 'element-type': 'Card', 'element-data': JSON.stringify({ text: 'kept' }) } };
      const b = runCli(`section create ${homeSlug} --data '${JSON.stringify(payload)}' --element-type lexical --title 'Flag wins'`).json.id;
      d = dataOf(b);
      ok = assertEqual(d.element?.['element-type'], 'lexical', '--element-type overrides --data') && ok;
      ok = assertEqual(d.element?.['element-data'], JSON.stringify({ text: 'kept' }), "--data's element-data kept") && ok;
      ok = assertEqual(d.title, 'Flag wins', '--title overrides --data') && ok;
      ok = assertEqual(d.size, '6', "--data's other keys kept") && ok;

      // a flat --data (the old shape) is nested; element-data given as an object is stored as JSON text
      const c = runCli(`section create ${homeSlug} --data '${JSON.stringify({ 'element-type': 'lexical', 'element-data': { text: 'flat' } })}'`).json.id;
      d = dataOf(c);
      ok = assertEqual(d.element?.['element-type'], 'lexical', 'flat element-type nested') && ok;
      ok = assertEqual(d.element?.['element-data'], JSON.stringify({ text: 'flat' }), 'flat element-data nested as JSON text') && ok;
      ok = assert(d['element-type'] === undefined && d['element-data'] === undefined, 'no top-level element keys') && ok;

      // update --set element-type changes data.element and keeps its element-data
      runCli(`section update ${b} --set element-type=Card`);
      d = dataOf(b);
      ok = assertEqual(d.element?.['element-type'], 'Card', 'update --set element-type writes data.element') && ok;
      ok = assertEqual(d.element?.['element-data'], JSON.stringify({ text: 'kept' }), 'update keeps element-data') && ok;
      ok = assert(d['element-type'] === undefined, 'update: no top-level element-type') && ok;
      // update --data with a flat element-data keeps the element-type
      runCli(`section update ${b} --data '${JSON.stringify({ 'element-data': JSON.stringify({ text: 'new' }) })}'`);
      d = dataOf(b);
      ok = assertEqual(d.element?.['element-type'], 'Card', 'update --data element-data keeps element-type') && ok;
      ok = assertEqual(d.element?.['element-data'], JSON.stringify({ text: 'new' }), 'update --data element-data written') && ok;

      for (const id of [a, b, c]) runCli(`section delete ${id} --page ${homeSlug}`);
      if (ok) pass();
    }

    test('section create/update --anchor: checked, unique on the page, cleared by "" (design_to_live_page_round_2 P3)');
    {
      const dataOf = (id) => runCli(`raw get ${id}`).json?.data || {};
      const a = runCli(`section create ${homeSlug} --element-type lexical --anchor visit`).json?.id;
      let ok = assert(!!a, 'created with an anchor');
      ok = assertEqual(dataOf(a).anchor, 'visit', 'anchor stored at the top level of data') && ok;
      const bad = runCli(`section create ${homeSlug} --element-type lexical --anchor 'Visit Us'`, { expectError: true });
      ok = assert(bad.exitCode !== 0 && /lowercase letters/.test(bad.stderr) && /visit-us/.test(bad.stderr), 'a bad anchor refused with a suggestion', bad.stderr) && ok;
      const dup = runCli(`section create ${homeSlug} --element-type lexical --anchor visit`, { expectError: true });
      ok = assert(dup.exitCode !== 0 && /already section/.test(dup.stderr), 'a duplicate on the page refused on create', dup.stderr) && ok;
      const b = runCli(`section create ${homeSlug} --element-type lexical --anchor menu`).json?.id;
      const dupU = runCli(`section update ${b} --anchor visit`, { expectError: true });
      ok = assert(dupU.exitCode !== 0 && /already section/.test(dupU.stderr), 'a duplicate on the page refused on update', dupU.stderr) && ok;
      runCli(`section update ${a} --anchor visit`);
      ok = assertEqual(dataOf(a).anchor, 'visit', 'a section may keep its own anchor') && ok;
      runCli(`section update ${a} --anchor ''`);
      ok = assert(!dataOf(a).anchor, '"" clears it') && ok;
      runCli(`section update ${b} --anchor visit`);
      ok = assertEqual(dataOf(b).anchor, 'visit', 'free again once cleared') && ok;
      for (const id of [a, b]) runCli(`section delete ${id} --page ${homeSlug}`);
      if (ok) pass();
    }

    test('section delete without --page clears sections and draft_sections of every page, in any pattern (F10)');
    {
      const sec = runCli(`section create ${homeSlug} --element-type lexical --title 'F10 section'`).json.id;
      const homeId = runCli(`page show ${homeSlug}`).json.id;
      // Publishing copies sections to new rows, so name the row in `sections` directly: a page whose
      // published and draft lists share a row (older pages, raw writes) is the case F10 is about.
      const home = runCli(`raw get ${homeId}`).json.data || {};
      const stub = (home.draft_sections || []).find((s) => String(s.id) === String(sec));
      runCli(`raw update ${homeId} --data '${JSON.stringify({ sections: [...(home.sections || []), stub] })}'`);
      // ...and a page of ANOTHER pattern lists it too (a copied pattern's page kept the source's rows).
      const authPattern = manifest.patterns.find((p) => p.pattern_type === 'auth');
      const otherPage = runCli(`raw create ${manifest.app} "${authPattern.instance}|page" --data '${JSON.stringify({ title: 'F10 other pattern', draft_sections: [stub] })}'`).json.id;
      const listsOf = (pageId = homeId) => {
        const d = runCli(`raw get ${pageId}`).json.data || {};
        const ids = (k) => (d[k] || []).map((s) => String(typeof s === 'object' ? s.id : s));
        return { sections: ids('sections'), draft_sections: ids('draft_sections') };
      };
      let ok = assert(listsOf().sections.includes(String(sec)), 'published page lists the section before');
      const del = runCli(`section delete ${sec}`);
      ok = assertEqual(del.json?.pages?.length, 2, 'two pages edited') && ok;
      ok = assertEqual((del.json?.pages || []).map((p) => String(p.id)).sort().join(','), [String(homeId), String(otherPage)].sort().join(','), 'the home page and the other pattern\'s page') && ok;
      ok = assert(!listsOf(otherPage).draft_sections.includes(String(sec)), 'gone from the other pattern\'s page') && ok;
      const after = listsOf();
      ok = assert(!after.sections.includes(String(sec)), 'gone from sections') && ok;
      ok = assert(!after.draft_sections.includes(String(sec)), 'gone from draft_sections') && ok;
      const row = runCli(`raw get ${sec}`, { expectError: true });
      ok = assert(!row.json?.type, 'the section row is deleted') && ok;
      if (ok) pass();
    }
  });

  describe('Phase 2b — site unshare-sections', () => {
    test('site unshare-sections gives a page its own copy of a shared section, and of another pattern\'s section; a dry run first');
    {
      const homeSlug = 'home';
      const homeId = String(runCli(`page show ${homeSlug}`).json.id);
      const homeType = runCli(`raw get ${homeId}`).json.type;
      const inst = homeType.split('|')[0];
      const s1 = String(runCli(`section create ${homeSlug} --element-type lexical --title 'shared one'`).json.id);
      const s2 = String(runCli(`section create ${homeSlug} --element-type lexical --title 'borrowed one'`).json.id);
      const stub = (id, i = inst) => ({ id: Number(id), ref: `${manifest.app}+${i}|component` });
      // a sibling page of the same pattern that shares s1 (higher id: home keeps the row)...
      const sibling = String(runCli(`raw create ${manifest.app} "${inst}|page" --data '${JSON.stringify({ title: 'unshare sibling', draft_sections: [stub(s1)] })}'`).json.id);
      // ...and a page of another pattern that borrows s2
      const authPattern = manifest.patterns.find((p) => p.pattern_type === 'auth');
      const borrower = String(runCli(`raw create ${manifest.app} "${authPattern.instance}|page" --data '${JSON.stringify({ title: 'unshare borrower', draft_sections: [stub(s2)] })}'`).json.id);
      const draftOf = (id) => (runCli(`raw get ${id}`).json.data?.draft_sections || []);

      const dry = runCli('site unshare-sections');
      let ok = assertEqual(dry.json?.apply, false, 'dry run by default');
      ok = assert((dry.json?.shared || 0) >= 1 && (dry.json?.other_pattern || 0) >= 1, 'plans a shared and an other-pattern copy') && ok;
      ok = assertEqual(String(draftOf(sibling)[0]?.id), s1, 'the dry run wrote nothing') && ok;

      const backup = join(tmpdir(), `dms-unshare-test-${Date.now()}.json`);
      const run = runCli(`site unshare-sections --apply --backup ${backup}`);
      ok = assert(existsSync(backup), 'backup written before the writes') && ok;

      const [sib] = draftOf(sibling);
      ok = assert(String(sib?.id) !== s1, 'the sibling points at its own copy') && ok;
      const sibRow = runCli(`raw get ${sib?.id}`).json;
      ok = assertEqual(sibRow?.type, `${inst}|component`, 'copy in the sibling\'s pattern') && ok;
      ok = assertEqual(String(sibRow?.data?.parent_id ?? ''), sibling, 'the copy belongs to the sibling') && ok;
      ok = assertEqual(sibRow?.data?.title, 'shared one', 'same content') && ok;

      const [bor] = draftOf(borrower);
      const borRow = runCli(`raw get ${bor?.id}`).json;
      ok = assert(String(bor?.id) !== s2, 'the borrower points at its own copy') && ok;
      ok = assertEqual(borRow?.type, `${authPattern.instance}|component`, 'copy in the borrower\'s pattern') && ok;
      ok = assertEqual(bor?.ref, `${manifest.app}+${authPattern.instance}|component`, 'ref names the borrower\'s pattern') && ok;

      const home = draftOf(homeId).map((e) => String(e.id));
      ok = assert(home.includes(s1) && home.includes(s2), 'the keeper still lists the originals') && ok;
      ok = assert(runCli(`raw get ${s1}`).json?.type && runCli(`raw get ${s2}`).json?.type, 'the originals still exist') && ok;

      const again = runCli('site unshare-sections');
      ok = assertEqual(again.json?.copies, 0, 'nothing left to copy') && ok;
      try { unlinkSync(backup); } catch {}
      if (ok) pass();
    }
  });

  // ================================================================
  // PHASE 3 — Datasets (dmsEnv-driven)
  // ================================================================

  describe('Phase 3 — Dataset commands', () => {
    test('dataset list resolves sources via pattern.dmsEnvId');
    const dsList = runCli('dataset list');
    assert(dsList.json, 'should return JSON');
    assert(dsList.json.items.length >= 1, 'has at least 1 source');
    assertEqual(dsList.json.items[0].data.name, 'test_dataset', 'name matches');
    assert(dsList.json.dmsEnv, 'response includes dmsEnv id/type');
    pass();

    test('dataset show by name');
    const dsShow = runCli("dataset show 'test_dataset'");
    assert(dsShow.json, 'should return JSON');
    assertEqual(dsShow.json.name, 'test_dataset', 'name matches');
    assert(dsShow.json.categories, 'has categories');
    pass();

    test('dataset views returns array (may be empty)');
    const dsViews = runCli("dataset views 'test_dataset'");
    assert(dsViews.json !== undefined, 'should return JSON');
    assert(Array.isArray(dsViews.json), 'is array');
    pass();
  });

  describe('Phase 3 — Site tree', () => {
    test('site tree renders patterns + pages + sections + sources');
    const treeResult = runCli('site tree');
    assertIncludes(treeResult.stdout, 'Site:', 'contains Site: header');
    assertIncludes(treeResult.stdout, 'Pattern:', 'contains Pattern: label');
    assertIncludes(treeResult.stdout, '├', 'contains box-drawing chars');
    assertIncludes(treeResult.stdout, 'Home', 'contains Home page');
    assertIncludes(treeResult.stdout, 'Source:', 'contains Source: for datasets');
    pass();
  });

  describe('Phase 3 — Stdin support', () => {
    test('section update with stdin (--data -)');
    const sectionId = manifest.sections[0].id;
    const inputJson = JSON.stringify({ title: 'Hero Updated via Stdin' });
    const result = runCli(`section update ${sectionId} --data -`, { stdin: inputJson });
    assert(result.json, 'should return JSON');
    assertIncludes(result.json.message, 'updated', 'update message');

    const showResult = runCli(`section show ${sectionId}`);
    assertEqual(showResult.json.title, 'Hero Updated via Stdin', 'title was updated via stdin');
    pass();
  });

  // ================================================================
  // PHASE 3c — Building a site from the CLI (stage4-app-platform-gaps.md, gaps 5 and 16)
  // ================================================================

  describe('Phase 3c — raw create from a file, source grants, groups and users', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'dms-cli-'));
    try {
      test('raw create --data <file>');
      const file = join(scratch, 'row.json');
      writeFileSync(file, JSON.stringify({ from: 'file' }));
      const created = runCli(`raw create ${manifest.app} test-from-file --data ${file}`);
      assert(created.json?.id, 'created');
      const got = runCli(`raw get ${created.json.id}`);
      const data = typeof got.json.data === 'string' ? JSON.parse(got.json.data) : got.json.data;
      assertEqual(data.from, 'file', 'data read from the file');
      pass();

      test('dataset grant sets, replaces and removes one group on an internal source');
      const g1 = runCli("dataset grant test_dataset --group Editors --perms view-source,update-source");
      assertEqual(JSON.stringify(g1.json.after), JSON.stringify(['view-source', 'update-source']), 'granted');
      const g2 = runCli("dataset grant test_dataset --group Viewers --perms view-source");
      assertEqual(JSON.stringify(g2.json.auth_permissions.groups.Editors), JSON.stringify(['view-source', 'update-source']), 'other groups kept');
      const g3 = runCli("dataset grant test_dataset --group Editors --remove");
      assertEqual(g3.json.auth_permissions.groups.Editors, undefined, 'removed');
      assertEqual(JSON.stringify(g3.json.auth_permissions.groups.Viewers), JSON.stringify(['view-source']), 'the other stays');
      const src = runCli(`raw get ${manifest.sources[0].id}`);
      const srcData = typeof src.json.data === 'string' ? JSON.parse(src.json.data) : src.json.data;
      const stored = typeof srcData.auth_permissions === 'string' ? JSON.parse(srcData.auth_permissions) : srcData.auth_permissions;
      assertEqual(JSON.stringify(stored.groups), JSON.stringify({ Viewers: ['view-source'] }), 'stored on the source row');
      const bad = runCli('dataset grant test_dataset --perms x', { expectError: true });
      assert(bad.exitCode !== 0, 'no grantee is refused');
      pass();

      test('group create, user create (password from a 0600 file), group add-user');
      const grp = runCli('group create cli_players');
      assertIncludes(JSON.stringify(grp.json), 'cli_players', 'group created');
      runCli('group create cli_gms');
      const pw = join(scratch, 'pw');
      writeFileSync(pw, 'PlayerPass1\n', { mode: 0o600 });
      const user = runCli(`user create player1@test.com --group cli_players --password-file ${pw}`);
      assertEqual(user.json.email, 'player1@test.com', 'user created');
      const add = runCli('group add-user cli_gms player1@test.com');
      assert(add.json?.message, 'added');
      const dup = runCli(`user create player1@test.com --group cli_players --password-file ${pw}`, { expectError: true });
      assert(dup.exitCode !== 0, 'an existing email is refused');
      pass();
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  // ================================================================
  // PHASE 4 — Page-structure room sync (Bug 20)
  // ================================================================
  // A page's live-edit Yjs room wins over the DB once it has content, so a
  // CLI write to draft_sections must also update the room — else the next
  // browser section save reverts the page to the room's stale list.

  await describeAsync('Phase 4 — Page-structure room sync', async () => {
    const about = manifest.pages.find((p) => p.title === 'About');
    const pageId = about.id;
    const dbIds = () => {
      const row = runCli(`raw get ${pageId}`).json;
      const data = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
      return (data.draft_sections || []).map((s) => String(s.id));
    };
    const stubsOf = (ids, ref) => ids.map((id) => ({ id, ref }));
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    // Long enough for the server to persist + destroy an emptied room, so the
    // next join reloads from yjs_states (tests persistence, not just memory).
    const PERSIST_MS = 1500;

    test('never-written room: CLI leaves it alone (no_room), room stays empty');
    let r = runCli(`section create ${pageId} --element-type lexical --title 'R1'`);
    assertEqual(r.json?.room_sync?.status, 'no_room', 'room_sync status');
    await sleep(PERSIST_MS);
    let peek = await peekRoom(HOST, pageId);
    if (assert(peek.empty, 'room still never-written (browser will seed from DB)')) pass();

    // Reproduce the incident: a browser opens the page and seeds the room
    // from the current (1-section) draft, then leaves.
    const ref = r.json && `cli-test+${r.json.type}`;
    const seeded = dbIds();
    await seedRoom(HOST, pageId, stubsOf(seeded, ref));
    await sleep(PERSIST_MS);

    test('incident repro: section create on a seeded room repairs it');
    r = runCli(`section create ${pageId} --element-type lexical --title 'R2'`);
    assertEqual(r.json?.room_sync?.status, 'repaired', 'room_sync status');
    r = runCli(`section create ${pageId} --element-type lexical --title 'R3'`);
    assertEqual(r.json?.room_sync?.status, 'repaired', 'second create also repaired');
    await sleep(PERSIST_MS);
    peek = await peekRoom(HOST, pageId);
    let ok = assertEqual(dbIds().length, 3, 'DB has 3 draft sections');
    ok = assert(same(peek.ids, dbIds()), `persisted room ${JSON.stringify(peek.ids)} == DB ${JSON.stringify(dbIds())}`) && ok;
    if (ok) pass();

    test('in-sync room: page update --set title reports in_sync, room unchanged');
    r = runCli(`page update ${pageId} --set title='About Renamed'`);
    assertEqual(r.json?.room_sync?.status, 'in_sync', 'room_sync status');
    peek = await peekRoom(HOST, pageId);
    if (assert(same(peek.ids, dbIds()), 'room still == DB')) pass();

    test('--no-room-sync skips sync; sync-room --check detects stale; sync-room repairs');
    r = runCli(`--no-room-sync section create ${pageId} --element-type lexical --title 'R4'`);
    ok = assertEqual(r.json?.room_sync, undefined, 'no room_sync in output');
    await sleep(PERSIST_MS);
    let chk = runCli(`page sync-room ${pageId} --check`, { expectError: true });
    ok = assertEqual(chk.exitCode, 1, '--check exits 1 when stale') && ok;
    ok = assertIncludes(chk.stdout, '"stale"', '--check reports stale') && ok;
    peek = await peekRoom(HOST, pageId);
    ok = assertEqual(peek.ids.length, 3, '--check did not write') && ok;
    r = runCli(`page sync-room ${pageId}`);
    ok = assertEqual(r.json?.room_sync?.status, 'repaired', 'sync-room repairs') && ok;
    r = runCli(`page sync-room ${pageId} --check`);
    ok = assertEqual(r.json?.room_sync?.status, 'in_sync', 'then in_sync (exit 0)') && ok;
    if (ok) pass();

    test('live browser in the room: CLI delete is applied to the live doc and persisted');
    const live = await joinRoom(HOST, pageId);
    ok = assert(same(live.ids(), dbIds()), 'live member starts in sync');
    const victim = dbIds()[1];
    r = runCli(`section delete ${victim} --page ${pageId}`);
    ok = assertEqual(r.json?.room_sync?.status, 'repaired', 'room_sync status') && ok;
    await sleep(300); // let the live member drain the relayed update
    ok = assert(same(live.ids(), dbIds()), `live doc ${JSON.stringify(live.ids())} == DB ${JSON.stringify(dbIds())}`) && ok;
    ok = assert(!live.ids().includes(victim), 'deleted section gone from live doc') && ok;
    await live.leave();
    await sleep(PERSIST_MS);
    peek = await peekRoom(HOST, pageId);
    ok = assert(same(peek.ids, dbIds()), 'persisted after the live member left') && ok;
    if (ok) pass();

    test('raw update: page row with draft_sections syncs; non-page row does not');
    const reordered = [...dbIds()].reverse();
    r = runCli(`raw update ${pageId} --data '${JSON.stringify({ draft_sections: stubsOf(reordered, ref) })}'`);
    ok = assertEqual(r.json?.room_sync?.status, 'repaired', 'page row repaired (reorder)');
    peek = await peekRoom(HOST, pageId);
    ok = assert(same(peek.ids, reordered), 'room has the new order') && ok;
    r = runCli(`raw update ${manifest.sections[0].id} --set title='Hero Raw'`);
    ok = assertEqual(r.json?.room_sync, undefined, 'section row: no room sync') && ok;
    if (ok) pass();

    test('raw update --set: the value given replaces a list or object, it is not merged into it');
    {
      const sec = manifest.sections[0].id;
      runCli(`raw update ${sec} --set 'grants.groups.editors=["a","b"]' --set grants.groups.viewers='["c"]'`);
      runCli(`raw update ${sec} --set 'grants.groups.editors=[]'`);
      const row = runCli(`raw get ${sec}`).json;
      const g = (row?.data || row)?.grants?.groups || {};
      ok = assertEqual(JSON.stringify(g.editors), '[]', 'the list is emptied');
      ok = assertEqual(JSON.stringify(g.viewers), '["c"]', 'a sibling key is kept') && ok;
      if (ok) pass();
    }

    test('full replace to empty draft_sections empties the room (not "never-written")');
    r = runCli(`page update ${pageId} --data '{"draft_sections":[]}'`);
    ok = assertEqual(r.json?.room_sync?.status, 'repaired', 'room_sync status');
    await sleep(PERSIST_MS);
    peek = await peekRoom(HOST, pageId);
    ok = assert(!peek.empty && peek.ids.length === 0, `room written and empty (empty=${peek.empty}, ids=${peek.ids})`) && ok;
    if (ok) pass();

    test('sync-room on a missing page fails with exit 1');
    chk = runCli('page sync-room 99999999', { expectError: true });
    ok = assertEqual(chk.exitCode, 1, 'exit code');
    if (assert(/failed|not found/i.test(chk.stdout + chk.stderr), 'reports failure') && ok) pass();
  });

  // ================================================================
  // PHASE 5 — stack diff: a copy of this database served as a preview stack
  // ================================================================

  await describeAsync('Phase 5 — stack diff', async () => {
    const about = manifest.pages.find((p) => p.title === 'About').id;  // changed in the stack only
    const home = manifest.pages.find((p) => p.title === 'Home').id;    // changed in the stack, then in production
    const sectionType = runCli(`raw get ${manifest.sections[0].id}`).json.type;
    // A section that exists at the copy, for the stack to delete.
    const doomed = runCli(`raw create ${manifest.app} "${sectionType}" --data '{"title":"Deleted in the stack"}'`).json.id;

    stopServer(server);
    await sleep(500);
    const copiedAt = copyAsStack();
    server = await startServer({ fresh: false });
    stackServer = await startServer({ port: STACK_PORT, dbEnv: 'cli-test-stack', sqlitePath: STACK_SQLITE_PATH, fresh: false });
    const inStack = { host: STACK_HOST };

    runCli(`raw update ${about} --set description='edited in the stack'`, inStack);
    runCli(`raw update ${home} --set description='edited in the stack'`, inStack);
    const created = runCli(`raw create ${manifest.app} "${sectionType}" --data '{"title":"New in the stack"}'`, inStack).json.id;
    runCli(`raw delete ${manifest.app} "${sectionType}" ${doomed}`, inStack);
    const diffArgs = `stack diff --stack ${STACK_HOST} --since ${copiedAt}`;
    const byId = (rows) => Object.fromEntries(rows.map((r) => [String(r.id), r]));

    test('before any production edit: new, change, delete; no conflict; exit 0');
    let r = runCli(diffArgs);
    let rows = byId(r.json?.rows || []);
    let ok = assertEqual(r.exitCode, 0, 'exit code');
    ok = assertEqual(rows[String(about)]?.result, 'change', 'About: change') && ok;
    ok = assert(rows[String(about)]?.fields?.settings?.includes('description'), 'About: description listed as a changed setting') && ok;
    ok = assertEqual(rows[String(home)]?.result, 'change', 'Home: change') && ok;
    ok = assertEqual(rows[String(created)]?.result, 'new', 'new section: new') && ok;
    ok = assertEqual(rows[String(doomed)]?.result, 'delete', 'deleted section: delete') && ok;
    ok = assertEqual(r.json?.conflicts, 0, 'no conflicts') && ok;
    if (ok) pass();

    test('a production edit after the copy is a conflict; every row is still listed; exit 3');
    await sleep(1100); // SQLite stamps updated_at to the second
    runCli(`raw update ${home} --set description='edited in production'`);
    r = runCli(diffArgs, { expectError: true });
    let report = null;
    try { report = JSON.parse(r.stdout); } catch {}
    rows = byId(report?.rows || []);
    ok = assertEqual(r.exitCode, 3, 'exit code');
    ok = assertEqual(rows[String(home)]?.result, 'conflict', 'Home: conflict') && ok;
    ok = assert(/after the copy/.test(rows[String(home)]?.reason || ''), 'Home: reason names the production change') && ok;
    ok = assertEqual(rows[String(about)]?.result, 'change', 'About: still a change') && ok;
    ok = assertEqual(rows[String(created)]?.result, 'new', 'new section: still listed') && ok;
    ok = assertEqual(rows[String(doomed)]?.result, 'delete', 'deleted section: still listed') && ok;
    ok = assertEqual(report?.conflicts, 1, 'one conflict') && ok;
    if (ok) pass();

    test('no copy time (no --since, no /_stack.json): refuses with exit 1');
    r = runCli(`stack diff --stack ${STACK_HOST}`, { expectError: true });
    ok = assertEqual(r.exitCode, 1, 'exit code');
    if (assert(/_stack\.json/.test(r.stdout + r.stderr), 'says how to give the copy time') && ok) pass();
  });

  // ================================================================
  // PHASE 6 — stack apply
  // ================================================================

  await describeAsync('Phase 6 — stack apply', async () => {
    const home = manifest.pages.find((p) => p.title === 'Home').id;
    const edited = manifest.sections[0].id;                              // retitled in the stack
    const homeRow = runCli(`raw get ${home}`).json;
    const pageType = homeRow.type;
    const sectionType = runCli(`raw get ${edited}`).json.type;
    const ref = (id) => ({ id: String(id), ref: `${manifest.app}+${sectionType}` });
    const data = (id, opts) => { const d = runCli(`raw get ${id}`, opts).json?.data; return typeof d === 'string' ? JSON.parse(d) : d; };
    // Rows that exist at the copy: one for the stack to delete, one to lose a key.
    const doomed = runCli(`raw create ${manifest.app} "${sectionType}" --data '{"title":"Deleted in the stack (apply)"}'`).json.id;
    const trimmed = runCli(`raw create ${manifest.app} "${sectionType}" --data '{"title":"Loses a key","temp_note":"gone in the stack"}'`).json.id;
    const homeBefore = data(home);
    const titleBefore = data(edited).title;

    stopServer(stackServer);
    stopServer(server);
    await sleep(1100); // SQLite stamps updated_at to the second: the copy time must be later than every row's
    const copiedAt = copyAsStack();
    server = await startServer({ fresh: false });
    stackServer = await startServer({ port: STACK_PORT, dbEnv: 'cli-test-stack', sqlitePath: STACK_SQLITE_PATH, fresh: false });
    const inStack = { host: STACK_HOST };
    // Production moves on: its next id is no longer the stack's, as on a real site.
    runCli(`raw create ${manifest.app} test-temp --data '{"note":"made in production after the copy"}'`);

    // The stack's work: a new section on Home, a retitled section, a new page with its own section, a deleted
    // section, a removed key, then Home published (which makes published copies there).
    const added = runCli(`raw create ${manifest.app} "${sectionType}" --data '{"title":"Added in the stack"}'`, inStack).json.id;
    const homeDraft = [...homeBefore.draft_sections, ref(added)];
    runCli(`raw update ${home} --data '${JSON.stringify({ draft_sections: homeDraft, has_changes: true })}'`, inStack);
    runCli(`raw update ${edited} --data '{"title":"Retitled in the stack"}'`, inStack);
    const pageSection = runCli(`raw create ${manifest.app} "${sectionType}" --data '{"title":"On the new page"}'`, inStack).json.id;
    const newPage = runCli(`raw create ${manifest.app} "${pageType}" --data '${JSON.stringify({
      title: 'Made in the stack', url_slug: 'made_in_the_stack', index: 99, published: 'draft', draft_sections: [ref(pageSection)],
    })}'`, inStack).json.id;
    runCli(`raw delete ${manifest.app} "${sectionType}" ${doomed}`, inStack);
    runCli(`raw update ${trimmed} --data '{"temp_note":null}'`, inStack); // SQLite's merge drops a key sent as null
    runCli(`page publish ${home}`, inStack);

    const file = join(tmpdir(), `dms-cli-stack-diff-${process.pid}.json`);
    const diffArgs = `--output ${file} stack diff --stack ${STACK_HOST} --since ${copiedAt}`;
    runCli(diffArgs);

    test('dry run: lists the writes in order and writes nothing');
    let r = runCli(`stack apply ${file} --site https://site.example/`);
    let steps = r.json?.steps || [];
    const stepOf = (stackId) => steps.find((x) => String(x.stack_id) === String(stackId));
    let ok = assertEqual(r.json?.applied, false, 'not applied');
    ok = assertEqual(stepOf(added)?.op, 'create', 'new section: create') && ok;
    ok = assertEqual(stepOf(newPage)?.op, 'create', 'new page: create') && ok;
    ok = assert(steps.indexOf(stepOf(pageSection)) < steps.indexOf(stepOf(newPage)), 'the new page comes after its section') && ok;
    ok = assertEqual(stepOf(edited)?.op, 'edit', 'retitled section: edit') && ok;
    ok = assertEqual(JSON.stringify(stepOf(home)?.fields?.sort()), JSON.stringify(['draft_sections', 'has_changes']), 'Home: only its draft side') && ok;
    ok = assertEqual(JSON.stringify(stepOf(trimmed)?.removed), JSON.stringify(['temp_note']), 'removed key listed') && ok;
    ok = assertEqual(stepOf(doomed)?.op, 'delete', 'deleted section: delete') && ok;
    ok = assert(steps.indexOf(stepOf(doomed)) > steps.indexOf(stepOf(home)), 'deletes come last') && ok;
    ok = assertEqual((r.json?.skipped || []).length, homeBefore.draft_sections.length + 1, 'the stack\'s published copies are skipped') && ok;
    ok = assert(/^https:\/\/site\.example\/(.+\/)?edit\//.test(r.json?.publish?.find((p) => String(p.id) === String(home))?.url || ''), 'Home\'s edit address is on --site') && ok;
    ok = assertEqual(JSON.stringify(data(home)), JSON.stringify(homeBefore), 'production\'s Home is untouched') && ok;
    if (ok) pass();

    test('a different host than the diff\'s production: refuses, exit 1');
    r = runCli(`stack apply ${file} --apply`, { host: STACK_HOST, expectError: true });
    ok = assertEqual(r.exitCode, 1, 'exit code');
    if (assert(/diff was made against/.test(r.stderr), 'says which host the diff is for') && ok) pass();

    test('the stack changed after the diff: refuses, exit 1, nothing written');
    runCli(`raw update ${edited} --data '{"title":"Retitled twice in the stack"}'`, inStack);
    r = runCli(`stack apply ${file} --apply`, { expectError: true });
    ok = assertEqual(r.exitCode, 1, 'exit code');
    ok = assert(/changed after the diff file was written/.test(r.stdout), 'says the stack changed') && ok;
    if (assertEqual(data(edited).title, titleBefore, 'production\'s section is untouched') && ok) pass();

    test('--apply: production gets the rows, pages as drafts, with production ids');
    runCli(diffArgs);
    r = runCli(`stack apply ${file} --apply`);
    steps = r.json?.steps || [];
    const ids = r.json?.ids || {};
    const homeAfter = data(home);
    const newSectionId = ids[String(added)];
    ok = assertEqual(r.json?.applied, true, 'applied');
    ok = assert(steps.length > 0 && steps.every((x) => x.done), 'every write done') && ok;
    ok = assert(newSectionId && String(newSectionId) !== String(added), 'the new section has a production id of its own') && ok;
    ok = assertEqual(data(newSectionId)?.title, 'Added in the stack', 'the new section\'s data') && ok;
    ok = assertEqual(JSON.stringify(homeAfter.draft_sections.map((x) => String(x.id))),
      JSON.stringify([...homeBefore.draft_sections.map((x) => String(x.id)), String(newSectionId)]), 'Home\'s draft lists the production id') && ok;
    ok = assertEqual(JSON.stringify(homeAfter.sections), JSON.stringify(homeBefore.sections), 'Home\'s published sections are unchanged') && ok;
    ok = assertEqual(homeAfter.has_changes, true, 'Home has changes to publish') && ok;
    ok = assertEqual(data(edited).title, 'Retitled twice in the stack', 'the retitled section') && ok;
    ok = assert(!('temp_note' in data(trimmed)) || data(trimmed).temp_note === null, 'the removed key is gone') && ok;
    const pageAfter = data(ids[String(newPage)]);
    ok = assertEqual(pageAfter?.published, 'draft', 'the new page is a draft') && ok;
    ok = assertEqual(String(pageAfter?.draft_sections?.[0]?.id), String(ids[String(pageSection)]), 'the new page lists its section\'s production id') && ok;
    const gone = runCli(`raw get ${doomed}`, { expectError: true });
    ok = assert(gone.exitCode !== 0, 'the deleted section is gone') && ok;
    ok = assertEqual((r.json?.publish || []).map((p) => String(p.id)).sort().join(','), [String(home), String(ids[String(newPage)])].sort().join(','), 'lists the pages to publish') && ok;
    if (ok) pass();

    test('the same file again: production has changed since the copy, so it refuses, exit 3');
    await sleep(1100);
    r = runCli(`stack apply ${file} --apply`, { expectError: true });
    ok = assertEqual(r.exitCode, 3, 'exit code');
    if (assert(/conflict/.test(r.stdout), 'lists the conflicts') && ok) pass();
    if (existsSync(file)) unlinkSync(file);
  });

  // ================================================================
  // PHASE 7 — stack apply with the server's child sweep on
  // ================================================================
  // dms-server deletes a section that a page save drops from the page's lists (DMS_CHILD_SWEEP_MODE, default
  // `delete`), for a pattern that declares its children. Live sites declare them; this site's fixtures don't, so the
  // page pattern gets the declaration here, last, where it changes no earlier phase.

  await describeAsync('Phase 7 — stack apply: a publish in the stack, with the child sweep on', async () => {
    const docs = manifest.patterns.find((p) => p.pattern_type === 'page');
    const sectionType = runCli(`raw get ${manifest.sections[0].id}`).json.type;
    const pageType = runCli(`raw get ${manifest.pages[0].id}`).json.type;
    const ref = (id) => ({ id: String(id), ref: `${manifest.app}+${sectionType}` });
    const data = (id, opts) => { const d = runCli(`raw get ${id}`, opts).json?.data; return typeof d === 'string' ? JSON.parse(d) : d; };
    const exists = (id, opts = {}) => runCli(`raw get ${id}`, { ...opts, expectError: true }).exitCode === 0;
    const ids = (list) => (list || []).map((x) => String(x.id));

    runCli(`raw update ${docs.id} --data '${JSON.stringify({ childRefs: { page: { sections: 'component', draft_sections: 'component' } } })}'`);
    // The server keeps a pattern's declaration from its first lookup (dms.controller.js childRefsForType), and the
    // earlier phases' saves looked this one up before it existed. A restart reads it again.
    stopServer(server);
    server = await startServer({ fresh: false });
    // In production before the copy: a page with two sections, published, so production has its own published copies.
    const kept = runCli(`raw create ${manifest.app} "${sectionType}" --data '{"title":"Kept, retitled in the stack"}'`).json.id;
    const dropped = runCli(`raw create ${manifest.app} "${sectionType}" --data '{"title":"Removed from the draft in the stack"}'`).json.id;
    const page = runCli(`raw create ${manifest.app} "${pageType}" --data '${JSON.stringify({
      title: 'Swept', url_slug: 'swept_in_the_stack', index: 98, published: '', draft_sections: [ref(kept), ref(dropped)],
    })}'`).json.id;
    runCli(`page publish ${page}`);
    const before = data(page);
    const oldCopies = ids(before.sections);

    stopServer(stackServer);
    stopServer(server);
    await sleep(1100);
    const copiedAt = copyAsStack();
    server = await startServer({ fresh: false });
    stackServer = await startServer({ port: STACK_PORT, dbEnv: 'cli-test-stack', sqlitePath: STACK_SQLITE_PATH, fresh: false });
    const inStack = { host: STACK_HOST };

    // The stack's work, as an editor does it: retitle one section, take the other out of the draft, publish.
    runCli(`raw update ${kept} --data '{"title":"Retitled in the stack"}'`, inStack);
    runCli(`raw update ${page} --data '${JSON.stringify({ draft_sections: [ref(kept)], has_changes: true })}'`, inStack);
    runCli(`page publish ${page}`, inStack);

    test('setup: production has its own published copies, and the stack\'s sweep removed them and the dropped section');
    let ok = assertEqual(oldCopies.length, 2, 'two published copies in production');
    ok = assert(oldCopies.every((id) => ![String(kept), String(dropped)].includes(id)), 'the copies are rows of their own') && ok;
    ok = assert(!exists(dropped, inStack), 'the stack swept the dropped section') && ok;
    ok = assert(oldCopies.every((id) => !exists(id, inStack)), 'the stack swept the old published copies') && ok;
    if (ok) pass();

    const file = join(tmpdir(), `dms-cli-stack-sweep-${process.pid}.json`);
    runCli(`--output ${file} stack diff --stack ${STACK_HOST} --since ${copiedAt}`);

    test('dry run: the old published copies are skipped, never deleted');
    let r = runCli(`stack apply ${file}`);
    let steps = r.json?.steps || [];
    const stepOf = (id) => steps.find((x) => String(x.stack_id) === String(id));
    const skipOf = (id) => (r.json?.skipped || []).find((x) => String(x.id) === String(id));
    ok = assertEqual(stepOf(kept)?.op, 'edit', 'the retitled section: edit');
    ok = assertEqual(stepOf(page)?.op, 'edit', 'the page: edit') && ok;
    ok = assertEqual(stepOf(dropped)?.op, 'delete', 'the dropped section: delete') && ok;
    ok = assert(oldCopies.every((id) => !stepOf(id)), 'no step for an old published copy') && ok;
    ok = assert(oldCopies.every((id) => /published page still shows it/.test(skipOf(id)?.reason || '')), 'each old copy skipped, with the reason') && ok;
    if (ok) pass();

    test('--apply: every step runs, and production\'s live page keeps its sections');
    r = runCli(`stack apply ${file} --apply`, { expectError: true });
    steps = r.json?.steps || [];
    const after = data(page);
    ok = assertEqual(r.exitCode, 0, 'exit code');
    ok = assertEqual(r.json?.stopped, undefined, 'no stop') && ok;
    ok = assert(steps.length === 3 && steps.every((x) => x.done), 'all three steps done') && ok;
    ok = assertEqual(JSON.stringify(ids(after.sections)), JSON.stringify(oldCopies), 'the published side is unchanged') && ok;
    ok = assert(oldCopies.every((id) => exists(id)), 'every row it lists is still there') && ok;
    ok = assertEqual(JSON.stringify(ids(after.draft_sections)), JSON.stringify([String(kept)]), 'the draft lists the kept section only') && ok;
    ok = assertEqual(after.has_changes, true, 'the page has changes to publish') && ok;
    ok = assertEqual(data(kept)?.title, 'Retitled in the stack', 'the retitled section') && ok;
    ok = assert(!exists(dropped), 'the dropped section is gone') && ok;
    if (ok) pass();
    if (existsSync(file)) unlinkSync(file);
  });

  const exitCode = summary();

  stopServer(stackServer);
  stopServer(server);
  process.exit(exitCode);
}

run().catch((err) => {
  console.error('\nTest runner error:', err);
  if (stackServer) stopServer(stackServer);
  if (server) stopServer(server);
  process.exit(1);
});
