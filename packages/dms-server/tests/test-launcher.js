/**
 * The dms-server launcher (bin/dms-server.js) and the runtime-folder helper (src/utils/var-dir.js).
 * Run: node tests/test-launcher.js
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { prepare, parseArgs, appName, pluginFormats } = require('../bin/dms-server.js');

let passed = 0;
function test(name, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dms-launcher-'));
  try { fn(dir); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n    ${e.stack}`); process.exitCode = 1; }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

console.log('launcher');

test('an empty folder: SQLite, secret, var folder, localhost, enforce; API only', (dir) => {
  const env = {};
  const info = prepare(dir, env);
  assert.strictEqual(env.DMS_DB_ENV, 'local');
  assert.strictEqual(env.DMS_AUTH_DB_ENV, 'local');
  assert.strictEqual(env.DMS_DB_CONFIG_DIRS, path.join(dir, '.dms/db-configs'));
  const config = JSON.parse(fs.readFileSync(path.join(dir, '.dms/db-configs/local.config.json'), 'utf8'));
  assert.deepStrictEqual(config, { type: 'sqlite', role: ['dms', 'auth', 'dama'], filename: '../data/dms.sqlite', splitMode: 'per-app' });
  assert.match(env.JWT_SECRET, /^[0-9a-f]{64}$/);
  assert.strictEqual(fs.statSync(path.join(dir, '.dms/secret')).mode & 0o777, 0o600);
  assert.strictEqual(env.DMS_VAR_DIR, path.join(dir, '.dms/var'));
  assert.strictEqual(env.HOST, '127.0.0.1');
  assert.strictEqual(env.DMS_AUTH_MODE, 'enforce');
  assert.strictEqual(env.DMS_APP_CONTENT_PORT, '3002', "static apps' files on the next port");
  assert.strictEqual(fs.readFileSync(path.join(dir, '.dms/.gitignore'), 'utf8'), '*\n');
  assert.strictEqual(env.DMS_SSR, undefined);
  assert.strictEqual(env.DMS_APP_ROOT, undefined);
  assert.strictEqual(info.ssr, false);
  assert.strictEqual(info.database, path.join(dir, '.dms/data/dms.sqlite'));
});

test('a second run reuses the secret and the config', (dir) => {
  const first = {}; prepare(dir, first);
  const second = {}; const info = prepare(dir, second);
  assert.strictEqual(second.JWT_SECRET, first.JWT_SECRET);
  assert.deepStrictEqual(info.created, []);
});

test('a configured database is left alone: no .dms database files, no config dir added', (dir) => {
  const env = { DMS_DB_ENV: 'dms-prod', DMS_AUTH_DB_ENV: 'auth-prod', DMS_DB_CONFIG_DIRS: '/etc/dms', JWT_SECRET: 's', DMS_VAR_DIR: '/srv/var', HOST: '0.0.0.0', DMS_AUTH_MODE: 'log' };
  const before = { ...env };
  const info = prepare(dir, env);
  assert.deepStrictEqual(env, before);
  assert.strictEqual(info.database, null);
  assert.ok(!fs.existsSync(path.join(dir, '.dms')));
});

test('only one database variable set: still left alone', (dir) => {
  const env = { DMS_DB_ENV: 'dms-prod' };
  prepare(dir, env);
  assert.strictEqual(env.DMS_DB_ENV, 'dms-prod');
  assert.strictEqual(env.DMS_AUTH_DB_ENV, undefined);
  assert.ok(!fs.existsSync(path.join(dir, '.dms/db-configs')));
});

test('an app folder: server render on, the app folder and the site name set for server and page', (dir) => {
  fs.writeFileSync(path.join(dir, 'index.html'), '<html></html>');
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'src/entry-ssr.jsx'), '');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: '@me/My-App' }));
  const env = {};
  const info = prepare(dir, env);
  assert.strictEqual(env.DMS_SSR, '1');
  assert.strictEqual(env.DMS_APP_ROOT, dir);
  for (const k of ['DMS_APP', 'VITE_DMS_APP']) assert.strictEqual(env[k], 'my_app');
  for (const k of ['DMS_TYPE', 'VITE_DMS_TYPE']) assert.strictEqual(env[k], 'site');
  assert.strictEqual(info.ssr, true);

  const named = { VITE_DMS_APP: 'chosen', VITE_DMS_TYPE: 'prod' };
  prepare(dir, named);
  assert.strictEqual(named.DMS_APP, 'chosen');
  assert.strictEqual(named.DMS_TYPE, 'prod');

  const off = {};
  assert.strictEqual(prepare(dir, off, { ssr: false }).ssr, false);
  assert.strictEqual(off.DMS_SSR, undefined);
});

test('flags', () => {
  assert.deepStrictEqual(parseArgs(['--port', '4000', '--host', '0.0.0.0', '--no-ssr']), { ssr: false, help: false, port: '4000', host: '0.0.0.0' });
  assert.strictEqual(parseArgs(['--production']).production, true);
  assert.throws(() => parseArgs(['--port']), /needs a value/);
  assert.throws(() => parseArgs(['--nope']), /Unknown option/);
  const env = {}; prepare(os.tmpdir(), { ...env, DMS_DB_ENV: 'x', JWT_SECRET: 's', DMS_VAR_DIR: '/v' }, {});
  assert.strictEqual(appName('@scope/Some App!'), 'some_app');
  assert.strictEqual(appName(''), 'app');
});

test('the server ends when the launcher ends, even when the launcher is killed outright', () => {
  // a launcher stand-in: starts a never-ending child the way bin/dms-server.js does, prints its pid, exits at once
  const guard = path.join(__dirname, '../bin/exit_with_launcher.js');
  const launcher = `const { spawn } = require('child_process');
    const c = spawn(process.execPath, ['--require', ${JSON.stringify(guard)}, '-e', 'setInterval(() => {}, 1000)'], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], detached: true });
    c.on('spawn', () => { console.log(c.pid); process.kill(process.pid, 'SIGKILL'); });`;
  const out = require('child_process').spawnSync(process.execPath, ['-e', launcher], { encoding: 'utf8' });
  const pid = Number(out.stdout.trim());
  assert.ok(pid > 0, `no child pid: ${out.stdout} ${out.stderr}`);
  const alive = () => { try { process.kill(pid, 0); return true; } catch (e) { return false; } };
  for (let i = 0; i < 50 && alive(); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  if (alive()) { process.kill(pid, 'SIGKILL'); throw new Error('the child outlived its launcher'); }
});

console.log('var-dir');

test('DMS_VAR_DIR unset: the package folders, exactly as before', () => {
  const saved = process.env.DMS_VAR_DIR; delete process.env.DMS_VAR_DIR;
  const { varRoot, varDir, logsDir } = require('../src/utils/var-dir');
  const pkg = path.resolve(__dirname, '..');
  assert.strictEqual(varRoot(), path.join(pkg, 'var'));
  for (const name of ['delete-backups', 'tenant-backups', 'tmp-etl', 'dama-files', 'plugins', 'perf', 'css', 'pdf-exports']) {
    assert.strictEqual(varDir(name), path.join(pkg, 'var', name));
  }
  assert.strictEqual(logsDir(), path.join(pkg, 'logs'));
  process.env.DMS_VAR_DIR = '/srv/dms-var';
  assert.strictEqual(varDir('plugins'), '/srv/dms-var/plugins');
  assert.strictEqual(logsDir(), '/srv/dms-var/logs');
  if (saved === undefined) delete process.env.DMS_VAR_DIR; else process.env.DMS_VAR_DIR = saved;
});

test('formats: the subcommand and its flags', () => {
  assert.deepStrictEqual(parseArgs(['formats', '--apply', '--app', 'my_app']), { ssr: true, help: false, command: 'formats', apply: true, app: 'my_app' });
  assert.throws(() => parseArgs(['--port', '1', 'formats']), /Unknown option formats/);
});

test('user: the subcommand, its flags, and no --password', () => {
  assert.deepStrictEqual(parseArgs(['user', 'add', 'a@b.c', '--group', 'Editors', '--apply', '--password-stdin']),
    { ssr: true, help: false, command: 'user', action: 'add', email: 'a@b.c', group: 'Editors', apply: true, passwordStdin: true });
  assert.deepStrictEqual(parseArgs(['user', 'password', 'a@b.c', '--db', 'prod']),
    { ssr: true, help: false, command: 'user', action: 'password', email: 'a@b.c', db: 'prod' });
  assert.throws(() => parseArgs(['user', 'remove', 'a@b.c']), /user add <email>/);
  assert.throws(() => parseArgs(['user', 'add']), /user add <email>/);
  assert.throws(() => parseArgs(['user', 'add', 'a@b.c', '--password', 'hunter2']), /no --password option/);
  assert.throws(() => parseArgs(['user', 'add', 'a@b.c', '--password=hunter2']), /no --password option/);
});

test('user: a database from your own configuration must be named with --db', () => {
  const { userDatabase } = require('../bin/dms-server.js');
  // the launcher's own .dms database: no naming needed
  assert.strictEqual(userDatabase('/app/.dms/data/dms.sqlite', 'local', undefined), 'local');
  assert.throws(() => userDatabase('/app/.dms/data/dms.sqlite', 'local', 'prod'), /not this folder's database/);
  // DMS_AUTH_DB_ENV from the shell or .env: refused until --db repeats it
  assert.throws(() => userDatabase(null, 'prod-auth', undefined), /run it again with --db prod-auth/);
  assert.throws(() => userDatabase(null, 'prod-auth', 'other'), /run it again with --db prod-auth/);
  assert.strictEqual(userDatabase(null, 'prod-auth', 'prod-auth'), 'prod-auth');
  assert.throws(() => userDatabase(null, undefined, undefined), /No auth database/);
});

test('formats: plugin format files are named by their pattern type', (dir) => {
  const plugin = (name, patterns, files) => {
    const folder = path.join(dir, 'src/plugins', name);
    fs.mkdirSync(path.join(folder, 'deep'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name, dms: { contributes: { patterns } } }));
    for (const f of files) fs.writeFileSync(path.join(folder, f), '');
  };
  assert.deepStrictEqual(pluginFormats(dir), { extras: [], skipped: [] });
  plugin('notes', ['notes'], ['notes.format.js', 'deep/tag.format.js', 'notes.childRefs.js', 'index.js']);
  plugin('games', ['sheet', 'party'], ['sheet.format.js', 'party.member.format.js', 'dice.format.js']);
  fs.mkdirSync(path.join(dir, 'src/plugins/no_manifest'));
  fs.writeFileSync(path.join(dir, 'src/plugins/no_manifest/x.format.js'), '');
  const at = (f) => path.join(dir, 'src/plugins', f);
  assert.deepStrictEqual(pluginFormats(dir), {
    extras: [
      `party=${at('games/party.member.format.js')}`, `sheet=${at('games/sheet.format.js')}`,
      `notes=${at('notes/deep/tag.format.js')}`, `notes=${at('notes/notes.childRefs.js')}`, `notes=${at('notes/notes.format.js')}`,
    ],
    skipped: [at('games/dice.format.js')],
  });
});

console.log(`\n${passed} passed${process.exitCode ? ', with failures' : ''}`);
