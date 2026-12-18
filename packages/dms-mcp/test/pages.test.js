// Section data through the connector (skills-through-the-connector.md, P2): section_add / section_update with the
// CLI's full section data (element type and data, band, size, padding, height, card), over the MCP tools in remote
// mode against a throwaway dms-server (the sibling package) under enforce with its own temp SQLite databases.
// Port: DMS_TEST_PAGES_PORT (4978). Run: npm test (node --test).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createDmsMcpServer } from '../src/server.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = resolve(__dirname, '..', '..', 'dms-server');
const PORT = Number(process.env.DMS_TEST_PAGES_PORT || 4978);
const HUB = `http://localhost:${PORT}`;
const TENANT = `http://acme.localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let server, tmp, log = '';
const post = async (path, body, token) => {
  const r = await fetch(`${HUB}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: HUB, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};

async function start() {
  tmp = mkdtempSync(join(tmpdir(), 'dms-mcp-pages-'));
  writeFileSync(join(tmp, 'p-dms.config.json'), JSON.stringify({ type: 'sqlite', role: 'dms', filename: join(tmp, 'dms.sqlite') }));
  writeFileSync(join(tmp, 'p-auth.config.json'), JSON.stringify({ type: 'sqlite', role: 'auth', filename: join(tmp, 'auth.sqlite') }));
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(DMS_|VITE_DMS_|SMTP_)/.test(k)) delete env[k];
  Object.assign(env, {
    DMS_DB_CONFIG_DIRS: tmp, DMS_DB_ENV: 'p-dms', DMS_AUTH_DB_ENV: 'p-auth', PORT: String(PORT),
    DMS_MULTI_TENANT: '1', DMS_ROOT_DOMAIN: 'localhost', DMS_APP: 'hub', DMS_TYPE: 'prod', DMS_AUTH_MODE: 'enforce',
    DMS_APP_CONTENT_PORT: String(PORT + 1), DMS_TENANT_BACKUP_DIR: join(tmp, 'backups'),
    JWT_SECRET: 'dms-mcp-pages-test-secret', DMS_MCP_HTTP: '0',
  });
  server = spawn('node', [join(SERVER_DIR, 'src', 'index.js')], { cwd: SERVER_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.on('data', (d) => { log += d; });
  server.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`${HUB}/_dms/site`)).status < 500) return; } catch { /* not yet */ }
    await sleep(500);
  }
  throw new Error(`server did not start:\n${log.slice(-3000)}`);
}

async function mcpAs(token) {
  const s = createDmsMcpServer({ getConfig: () => ({ host: `http://127.0.0.1:${PORT}`, publicHost: TENANT, app: 'acme', type: 'prod', authToken: token, via: 'agent' }), remote: true });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await s.connect(a);
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(b);
  return async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    const text = r.content?.[0]?.text || '';
    let json = null; try { json = JSON.parse(text); } catch { /* text */ }
    return { isError: !!r.isError, text, json };
  };
}

test('section_add / section_update with bands, element types and layout', { timeout: 180000 }, async (t) => {
  await start();
  try {
    const setup = await post('/init/setup', { email: 'staff@hub.test', password: 'staff-password-1', project: 'hub' });
    const hubToken = setup.body?.user?.token || (await post('/login', { email: 'staff@hub.test', password: 'staff-password-1', project: 'hub' })).body?.user?.token;
    assert.ok(hubToken, JSON.stringify(setup.body));
    const { createFalcorClient } = await import('@availabs/dms-cli/src/client.js');
    await createFalcorClient(HUB, hubToken).call(['dms', 'data', 'create'], ['hub', 'prod:site', {
      site_name: 'Hub', patterns: [], tenants: [], authPermissions: { groups: { 'hub Admin': ['*'], public: [] }, users: {} },
    }]);
    const acme = await post('/tenants/signup', { name: 'Acme', subdomain: 'acme', email: 'acme@test.example', password: 'acme-password-1' });
    const token = acme.body?.user?.token;
    assert.ok(token, JSON.stringify(acme.body));
    const call = await mcpAs(token);

    const pat = await call('pattern_create', { name: 'Site', base_url: '/' });
    assert.ok(!pat.isError, pat.text);
    const pg = await call('page_create', { title: 'Home' });
    assert.ok(!pg.isError, pg.text);
    const page = pg.json.id;

    await t.test('section_types: element types with their data, bands, and the theme\'s options', async () => {
      const r = await call('section_types', { pattern: 'Site' });
      assert.ok(!r.isError, r.text);
      const types = r.json.element_types.map((x) => x.element_type);
      for (const ty of ['lexical', 'Card', 'Spreadsheet', 'Graph', 'Filter']) assert.ok(types.includes(ty), ty);
      assert.ok(r.json.element_types.every((x) => x.element_data && x.what));
      assert.match(r.json.groups.group, /header/);
      assert.match(r.json.groups.group_style, /content/);
      assert.match(r.json.options.padding, /0, 2, 4, 6, 8/);
      assert.match(r.json.options.height, /fill/);
    });

    let hero;
    await t.test('a hero in a header band the page lacked: the band made as the editor makes it', async () => {
      const r = await call('section_add', { page, content: '# Fresh bread daily\n\nBaked before dawn.', group: 'header', size: '1', padding: { top: '8', bottom: '8' } });
      assert.ok(!r.isError, r.text);
      assert.equal(r.json.group.name, 'header');
      assert.equal(r.json.group.position, 'top');
      assert.equal(r.json.group.style, 'header');
      assert.equal(r.json.group_created, true);
      assert.deepEqual(r.json.padding, { top: '8', bottom: '8' });
      hero = r.json.id;
      // a second section in the header goes there too, the band not made twice
      const again = await call('section_add', { page, content: 'More', group: 'header' });
      assert.ok(!again.isError && !again.json.group_created && again.json.position === 1, again.text);
      assert.ok(!(await call('section_remove', { section: again.json.id })).isError);
    });

    let body;
    await t.test('content and a footer band', async () => {
      const c = await call('section_add', { page, content: 'Welcome in.', height: 'fill', bg: 'tint', border: ['top'], radius: true });
      assert.ok(!c.isError, c.text);
      assert.equal(c.json.group.name, 'default');
      body = c.json.id;
      const f = await call('section_add', { page, content: '© Acme Bakery', group: 'footer', padding: '4' });
      assert.ok(!f.isError, f.text);
      assert.equal(f.json.group.position, 'bottom');
      assert.equal(f.json.group.name, 'footer');
      assert.deepEqual(f.json.padding, { top: '4', right: '4', bottom: '4', left: '4' });
    });

    let card;
    await t.test('a Card of static cells (an image and a button link) by element_type + element_data, and by data', async () => {
      const element_data = {
        display: { gridSize: 2 },
        columns: [
          { name: 'photo', origin: 'static', staticValue: 'https://example.org/loaf.jpg', isImg: true, show: true },
          { name: 'order', origin: 'static', staticValue: 'Order now', isLink: true, location: '/order', show: true },
        ],
        filters: { op: 'AND', groups: [] }, data: [], externalSource: { columns: [] },
      };
      const r = await call('section_add', { page, element_type: 'Card', element_data, size: '1/2', position: 0 });
      assert.ok(!r.isError, r.text);
      assert.equal(r.json.element_type, 'Card');
      assert.equal(r.json.position, 0);
      card = r.json.id;
      // the CLI's --data shape
      const d = await call('section_add', { page, data: { group: 'content', size: '1/2', element: { 'element-type': 'Card', 'element-data': JSON.stringify(element_data) } } });
      assert.ok(!d.isError, d.text);
      assert.equal(d.json.element_type, 'Card');
      const read = await call('page_read', { page });
      const cards = read.json.sections.filter((s) => s.element_type === 'Card');
      assert.equal(cards.length, 2);
      assert.equal(cards[0].id, card);
      assert.equal(cards[0].position, 0, 'position 0 of its band');
      assert.equal(cards[0].element_data.columns[1].staticValue, 'Order now');
      assert.deepEqual(read.json.groups.map((g) => g.position), ['top', 'content', 'bottom', 'sidebar'].filter((p) => read.json.groups.some((g) => g.position === p)));
      const welcome = read.json.sections.find((s) => s.id === body);
      assert.equal(welcome.height, 'fill');
      assert.equal(welcome.bg, 'tint');
      assert.deepEqual(welcome.border, { top: true, right: false, bottom: false, left: false });
    });

    await t.test('section_update moves a section to another band, and to a place in it', async () => {
      const r = await call('section_update', { section: card, group: 'header', position: 0 });
      assert.ok(!r.isError, r.text);
      assert.equal(r.json.group.name, 'header');
      assert.equal(r.json.moved, true);
      let read = await call('page_read', { page });
      const header = read.json.sections.filter((s) => s.group === 'header');
      assert.deepEqual(header.map((s) => s.id), [card, hero]);
      // to a new named band at the bottom, styled
      const m = await call('section_update', { section: card, group: 'Order strip', group_position: 'bottom', group_style: 'content', height: 'fill' });
      assert.ok(!m.isError, m.text);
      assert.equal(m.json.group.displayName, 'Order strip');
      assert.equal(m.json.group.position, 'bottom');
      read = await call('page_read', { page });
      assert.ok(read.json.groups.some((g) => g.displayName === 'Order strip' && g.style === 'content'));
      assert.equal(read.json.sections.find((s) => s.id === card).height, 'fill');
      // rich text: its Markdown changes, its band stays
      const u = await call('section_update', { section: hero, content: '# Fresh bread, every day' });
      assert.ok(!u.isError, u.text);
      read = await call('page_read', { page });
      const h = read.json.sections.find((s) => s.id === hero);
      assert.equal(h.group, 'header');
      assert.match(h.markdown, /every day/);
    });

    await t.test('refusals: an unknown type with the list, bad sizes, steps, styles and shapes', async () => {
      const bad = await call('section_add', { page, element_type: 'Carousel', element_data: {} });
      assert.ok(bad.isError);
      assert.match(bad.text, /No section type "Carousel"/);
      assert.match(bad.text, /Card, Spreadsheet/);
      const pad = await call('section_add', { page, content: 'x', padding: 'pt-3 pb-1' });
      assert.ok(pad.isError && /class string/.test(pad.text), pad.text);
      const step = await call('section_add', { page, content: 'x', padding: { top: '5' } });
      assert.ok(step.isError && /padding.top: "5"/.test(step.text), step.text);
      const size = await call('section_add', { page, content: 'x', size: '7/8' });
      assert.ok(size.isError && /No section size/.test(size.text), size.text);
      const band = await call('section_add', { page, content: 'x', group: 'header', group_style: 'nope' });
      assert.ok(band.isError && /No band style "nope"/.test(band.text), band.text);
      const flat = await call('section_add', { page, data: { 'element-type': 'Card', 'element-data': '{}' } });
      assert.ok(flat.isError && /inside data.element/.test(flat.text), flat.text);
      const md = await call('section_add', { page, element_type: 'Card', content: '# no' });
      assert.ok(md.isError && /element_data/.test(md.text), md.text);
      const toCard = await call('section_update', { section: card, content: 'x' });
      assert.ok(toCard.isError && /Card section/.test(toCard.text), toCard.text);
      const read = await call('page_read', { page });
      assert.equal(read.json.sections.length, 5, 'a refused add left nothing behind');
    });

    // design_to_live_page_fixes.md, P3-P5
    await t.test('a card shadow: offered, stored, read back, cleared; an unknown one refused with the theme\'s', async () => {
      const types = await call('section_types', { pattern: 'Site' });
      assert.match(types.json.options.shadow, /none, sm, md/);
      const r = await call('section_add', { page, content: 'A card', bg: 'white', shadow: 'md', radius: true });
      assert.ok(!r.isError, r.text);
      assert.equal(r.json.shadow, 'md');
      let read = await call('page_read', { page });
      assert.equal(read.json.sections.find((s) => s.id === r.json.id).shadow, 'md');
      const bad = await call('section_add', { page, content: 'x', shadow: 'cutout' });
      assert.ok(bad.isError && /No section shadow "cutout".*none, sm, md/.test(bad.text), bad.text);
      const viaData = await call('section_update', { section: r.json.id, data: { shadow: 'sm' } });
      assert.ok(!viaData.isError, viaData.text);
      read = await call('page_read', { page });
      assert.equal(read.json.sections.find((s) => s.id === r.json.id).shadow, 'sm');
      const none = await call('section_update', { section: r.json.id, shadow: 'none' });
      assert.ok(!none.isError, none.text);
      read = await call('page_read', { page });
      assert.equal(read.json.sections.find((s) => s.id === r.json.id).shadow, undefined);
      assert.ok(!(await call('section_remove', { section: r.json.id })).isError);
    });

    await t.test('buttons and eyebrows in rich text: the editor\'s nodes, checked against the theme, read back', async () => {
      const types = await call('section_types', { pattern: 'Site' });
      assert.deepEqual([...types.json.buttons.page_styles].sort(), ['action', 'plain', 'primary']);
      assert.ok(types.json.text_styles.named.includes('eyebrow'));
      assert.match(types.json.content, /\{button=primary\}/);
      const md = '{style=eyebrow} Fresh from the oven\n\n## Our bread\n\n[Order now](/order){button=primary} [See the menu](/menu){button=action}';
      const r = await call('section_add', { page, content: md });
      assert.ok(!r.isError, r.text);
      const read = await call('page_read', { page });
      assert.equal(read.json.sections.find((s) => s.id === r.json.id).markdown, md);
      const badB = await call('section_add', { page, content: '[Go](/go){button=shouty}' });
      assert.ok(badB.isError && /No page button style "shouty".*: (?=[^(]*primary)(?=[^(]*action)(?=[^(]*plain)/s.test(badB.text), badB.text);
      // the UI's own buttons are not page styles (design_to_live_page_round_2.md, P3)
      const internal = await call('section_add', { page, content: '[Close](/x){button=modalCancel}' });
      assert.ok(internal.isError && /Not a page button style "modalCancel".*UI's own/s.test(internal.text), internal.text);
      assert.ok(!types.json.buttons.page_styles.some((n) => /modal|drawer|navMobile|default Buttons/.test(n)));
      const badS = await call('section_add', { page, content: '{style=kicker} New' });
      assert.ok(badS.isError && /No text style "kicker".*eyebrow/s.test(badS.text), badS.text);
      assert.ok(!(await call('section_remove', { section: r.json.id })).isError);
    });

    await t.test('anchors: set, read back, unique on the page, checked, cleared; a button to one (round 2, P3)', async () => {
      const types = await call('section_types', { pattern: 'Site' });
      assert.match(types.json.options.anchor, /\[Visit us\]\(#visit\)\{button\}/);
      const visit = await call('section_add', { page, content: '## Visit us\n\nOpen every day.', anchor: 'visit' });
      assert.ok(!visit.isError, visit.text);
      assert.equal(visit.json.anchor, 'visit');
      assert.equal(visit.json.link, '#visit');
      const hero2 = await call('section_add', { page, content: '[Visit us](#visit){button=primary}', data: { anchor: 'top_hero' } });
      assert.ok(!hero2.isError, hero2.text);
      let read = await call('page_read', { page });
      assert.equal(read.json.sections.find((s) => s.id === visit.json.id).anchor, 'visit');
      assert.equal(read.json.sections.find((s) => s.id === hero2.json.id).anchor, 'top_hero');
      assert.equal(read.json.sections.find((s) => s.id === hero2.json.id).markdown, '[Visit us](#visit){button=primary}');
      const dup = await call('section_add', { page, content: 'x', anchor: 'visit' });
      assert.ok(dup.isError && /"visit" is already section \d+'s/.test(dup.text), dup.text);
      const dupU = await call('section_update', { section: hero2.json.id, anchor: 'visit' });
      assert.ok(dupU.isError && /already section/.test(dupU.text), dupU.text);
      const bad = await call('section_add', { page, content: 'x', anchor: 'Visit Us' });
      assert.ok(bad.isError && /lowercase letters.*"visit-us"/.test(bad.text), bad.text);
      const digits = await call('section_add', { page, content: 'x', anchor: '42' });
      assert.ok(digits.isError && /add a letter/.test(digits.text), digits.text);
      const same = await call('section_update', { section: visit.json.id, anchor: 'visit' });
      assert.ok(!same.isError, same.text);
      const cleared = await call('section_update', { section: visit.json.id, anchor: '' });
      assert.ok(!cleared.isError, cleared.text);
      read = await call('page_read', { page });
      assert.equal(read.json.sections.find((s) => s.id === visit.json.id).anchor, undefined);
      const moved = await call('section_update', { section: hero2.json.id, anchor: 'visit' });
      assert.ok(!moved.isError && moved.json.anchor === 'visit', moved.text);
      for (const id of [visit.json.id, hero2.json.id]) assert.ok(!(await call('section_remove', { section: id })).isError);
    });

    await t.test('band_remove: an empty band goes; a band with sections only with with_sections', async () => {
      const add = await call('section_add', { page, content: 'Leftover', group: 'Spare band' });
      assert.ok(!add.isError && add.json.group_created, add.text);
      const refused = await call('band_remove', { page, band: 'Spare band' });
      assert.ok(refused.isError && /holds 1 section.*with_sections/s.test(refused.text), refused.text);
      const gone = await call('band_remove', { page, band: 'spare band', with_sections: true });
      assert.ok(!gone.isError, gone.text);
      assert.deepEqual(gone.json.removed_sections, [add.json.id]);
      let read = await call('page_read', { page });
      assert.ok(!read.json.groups.some((g) => g.displayName === 'Spare band'));
      assert.ok(!read.json.sections.some((s) => s.id === add.json.id));
      // the page's empty sidebar band
      const side = await call('band_remove', { page, band: 'sidebar' });
      assert.ok(!side.isError && !side.json.removed_sections, side.text);
      read = await call('page_read', { page });
      assert.ok(!read.json.groups.some((g) => g.position === 'sidebar'));
      const none = await call('band_remove', { page, band: 'Nope' });
      assert.ok(none.isError && /No band "Nope".*Its bands/.test(none.text), none.text);
      assert.equal(read.json.sections.length, 5);
    });

    await t.test('publish keeps the bands', async () => {
      const r = await call('page_publish', { page });
      assert.ok(!r.isError, r.text);
    });
    await t.test('the nav: link pages, hide_in_nav, index, page_update; the nav as it will read (round 2, P6 notes)', async () => {
      const read0 = await call('page_read', { page });
      const bad = await call('page_create', { title: 'Visit', nav_link: '#visit' });
      assert.ok(bad.isError);
      assert.match(bad.text, /works only on the page it is on.*"\/#visit"/s);
      assert.ok((await call('page_create', { title: 'Visit', nav_link: 'visit page' })).isError);
      const link = await call('page_create', { title: 'Visit', slug: 'visit_link', index: 2, nav_link: '/#visit' });
      assert.ok(!link.isError, link.text);
      assert.equal(link.json.nav_link, '/#visit');
      assert.match(link.json.note, /link page/);
      const entry = link.json.nav.find((n) => n.id === link.json.id);
      assert.deepEqual([entry.label, entry.path], ['Visit', '/#visit']);
      assert.match(entry.state, /draft/);
      // the home page (published above) is in the nav: the result says how to take it out
      assert.ok(link.json.nav.some((n) => n.label === 'Home' && !n.state));
      assert.match(link.json.nav_how, /hide_in_nav: true/);
      const pub = await call('page_publish', { page: 'visit_link' });
      assert.ok(!pub.json.nav.find((n) => n.id === link.json.id).state, 'published: in the nav');
      const up = await call('page_update', { page, hide_in_nav: true });
      assert.ok(!up.isError, up.text);
      assert.deepEqual(up.json.changed, ['hide_in_nav']);
      assert.deepEqual(up.json.nav.map((n) => n.label), ['Visit']);
      assert.doesNotMatch(up.json.nav_how, /The home page/);
      const re = await call('page_update', { page: 'visit_link', title: 'Find us', index: 1, nav_link: '' });
      assert.ok(!re.isError, re.text);
      assert.equal(re.json.nav_link, undefined);
      assert.deepEqual(re.json.nav, [{ id: link.json.id, label: 'Find us', path: '/visit_link' }]);
      assert.ok((await call('page_update', { page: 'visit_link' })).isError, 'nothing to change');
      assert.match((await call('page_update', { page: 'visit_link', slug: read0.json.url_slug })).text, /is taken/);
      const read = await call('page_read', { page });
      assert.equal(read.json.hide_in_nav, true);
      assert.match(up.json.nav_how, /nav_link: "\/#visit"/, 'a pattern at /: the anchor after /');
    });

    await t.test('connector_small_fixes: nav_how with the pattern\'s base, no empty default band, the site\'s name', async () => {
      const bak = await call('pattern_create', { name: 'Bakery', base_url: '/bakery' });
      assert.ok(!bak.isError, bak.text);
      const home = await call('page_create', { pattern: 'Bakery', title: 'Crumb', slug: 'home' });
      assert.ok(!home.isError, home.text);
      assert.match(home.json.nav_how, /nav_link: "\/bakery#visit"/, home.json.nav_how);
      // the page starts with the editor's default band; a hero in the header drops it, empty
      let read = await call('page_read', { pattern: 'Bakery', page: 'home' });
      assert.ok(read.json.groups.some((g) => g.name === 'default'), JSON.stringify(read.json.groups));
      const hero = await call('section_add', { pattern: 'Bakery', page: 'home', group: 'header', content: '# Crumb' });
      assert.ok(!hero.isError, hero.text);
      assert.match(hero.json.empty_band_removed, /default/);
      read = await call('page_read', { pattern: 'Bakery', page: 'home' });
      assert.ok(!read.json.groups.some((g) => g.name === 'default'), JSON.stringify(read.json.groups));
      // a named band after it: no default band made, none removed again
      const menu = await call('section_add', { pattern: 'Bakery', page: 'home', group: 'Menu', content: '## Menu' });
      assert.ok(!menu.isError && !menu.json.empty_band_removed, menu.text);
      // a page whose first section is in the content band keeps its default band
      const p2 = await call('page_create', { pattern: 'Bakery', title: 'About' });
      const body = await call('section_add', { pattern: 'Bakery', page: p2.json.id, content: 'Hello' });
      assert.equal(body.json.group.name, 'default');
      const foot = await call('section_add', { pattern: 'Bakery', page: p2.json.id, group: 'footer', content: 'Bye' });
      assert.ok(!foot.json.empty_band_removed, foot.text);
      read = await call('page_read', { pattern: 'Bakery', page: p2.json.id });
      assert.ok(read.json.groups.some((g) => g.name === 'default'));

      // the site's name: site_name and every pages pattern's logo title
      const named = await call('site_set_name', { name: 'Crumb Bakery', logo_link: '/bakery' });
      assert.ok(!named.isError, named.text);
      assert.equal(named.json.site.name, 'Crumb Bakery');
      assert.deepEqual(named.json.patterns.map((p) => p.name).sort(), ['Bakery', 'Site']);
      const tree = await call('site_tree');
      assert.match(tree.text, /Crumb Bakery/);
      const { createFalcorClient } = await import('@availabs/dms-cli/src/client.js');
      const { fetchByIds, parseData } = await import('@availabs/dms-cli/src/utils/data.js');
      const rows = await fetchByIds(createFalcorClient(HUB.replace('localhost', '127.0.0.1'), token), 'acme', named.json.patterns.map((p) => p.id), ['id', 'data']);
      for (const r of rows) {
        const theme = parseData(parseData(r.data).theme);
        assert.equal(theme.logo.title, 'Crumb Bakery');
        assert.equal(theme.logo.linkPath, '/bakery');
      }
      assert.ok((await call('site_set_name', { name: '  ' })).isError);
      assert.ok((await call('site_set_name', { name: 'X', logo_link: 'bakery' })).isError);
      assert.ok((await call('site_set_name', { name: 'X', pattern: 'Nope' })).isError);
    });
  } finally {
    server.kill('SIGTERM');
    await sleep(300);
    rmSync(tmp, { recursive: true, force: true });
  }
});
