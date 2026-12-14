#!/usr/bin/env node
/**
 * Tests the npm packages the way a stranger gets them, then (with --publish) publishes those same files.
 *
 *   node scripts/npm-release.mjs             pack, make an app from the packed starter, build it, start it
 *   node scripts/npm-release.mjs --publish   the same, then `npm publish` each tarball whose version is not on npm yet
 *   --keep                                   leave the work folder in place (its path is printed)
 *
 * Nothing here reads the repo's node_modules or .env: the app is created in a temp folder from tarballs.
 * Publishing needs `npm login` first, and a clean, committed working tree.
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const PUBLISH = args.has('--publish');
const KEEP = args.has('--keep');

// Publish order: the MCP server depends on the CLI; the starter's template depends on all of them.
const PACKAGES = ['packages/dms', 'packages/dms-server', 'packages/dms-cli', 'packages/dms-mcp', 'packages/create-dms-app'];
// Never in a tarball: settings, databases, runtime files.
const FORBIDDEN = [/(^|\/)\.env(\.|$)(?!example)/, /\.sqlite(-shm|-wal)?$/, /^package\/var\//, /^package\/logs\//, /\.config\.json$/];
const ALLOWED = [/\.example\.config\.json$/, /\.env\.example$/];

const run = (cmd, argv, opts = {}) => execFileSync(cmd, argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...opts });
const step = msg => console.log(`\n== ${msg}`);

function free_port() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

async function wait_for(url, ms) {
  const until = Date.now() + ms;
  let last;
  while (Date.now() < until) {
    try {
      const res = await fetch(url);
      return { status: res.status, body: await res.text() };
    } catch (e) { last = e; }
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error(`No answer from ${url} in ${ms / 1000}s (${last?.cause?.code || last?.message})`);
}

async function main() {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dms-npm-release-'));
  const tarballs = path.join(work, 'tarballs');
  fs.mkdirSync(tarballs);
  console.log(`Work folder: ${work}`);

  if (PUBLISH) {
    step('Checks before publishing');
    const who = run('npm', ['whoami'], { stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    console.log(`npm user: ${who}`);
    const dirty = run('git', ['status', '--porcelain'], { cwd: repo }).trim();
    if (dirty) throw new Error(`The working tree has uncommitted changes; commit first so the published files match a commit.\n${dirty}`);
  }

  step('Pack');
  const packed = [];
  for (const dir of PACKAGES) {
    const [info] = JSON.parse(run('npm', ['pack', '--json', '--pack-destination', tarballs], { cwd: path.join(repo, dir) }));
    const bad = info.files.map(f => 'package/' + f.path).filter(f => FORBIDDEN.some(re => re.test(f)) && !ALLOWED.some(re => re.test(f)));
    if (bad.length) throw new Error(`${info.name} would publish files it must not:\n  ${bad.join('\n  ')}`);
    const manifest = JSON.parse(fs.readFileSync(path.join(repo, dir, 'package.json'), 'utf8'));
    packed.push({ name: info.name, version: info.version, file: path.join(tarballs, info.filename), tag: manifest.publishConfig?.tag, access: manifest.publishConfig?.access });
    console.log(`${info.name}@${info.version}: ${info.files.length} files, ${(info.size / 1e6).toFixed(1)} MB`);
  }

  step('Create an app from the packed starter');
  const runner = path.join(work, 'runner');
  fs.mkdirSync(runner);
  fs.writeFileSync(path.join(runner, 'package.json'), '{"name":"runner","private":true}\n');
  run('npm', ['install', '--no-audit', '--no-fund', packed.find(p => p.name === 'create-dms-app').file], { cwd: runner });
  run(path.join(runner, 'node_modules/.bin/create-dms-app'), ['smoke_app'], { cwd: work, env: { ...process.env, DMS_PACKAGE_SOURCE: tarballs }, stdio: ['ignore', 'inherit', 'inherit'] });
  const app = path.join(work, 'smoke_app');

  step('Build it');
  run('npm', ['run', 'build'], { cwd: app, stdio: ['ignore', 'inherit', 'inherit'] });

  for (const mode of ['development', 'production']) {
    step(`Start it (${mode})`);
    const port = await free_port();
    const env = { ...process.env, NODE_ENV: mode };
    for (const key of Object.keys(env)) if (/^(DMS_|VITE_|JWT_SECRET$|HOST$|PORT$)/.test(key)) delete env[key];
    const server = spawn('npx', ['dms-server', '--port', String(port)], { cwd: app, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let log = '';
    server.stdout.on('data', d => { log += d; });
    server.stderr.on('data', d => { log += d; });
    try {
      const page = await wait_for(`http://127.0.0.1:${port}/list`, 90_000);
      if (page.status !== 200) throw new Error(`/list answered ${page.status}`);
      if (page.body.includes('<!--app-html-->') || page.body.length < 2000) throw new Error('/list came back without a server-rendered page');
      console.log(`/list: 200, ${page.body.length} bytes of rendered HTML`);
      // a new database: the address the launcher prints leads to the setup form
      for (const first of ['/', '/auth/login']) {
        const res = await fetch(`http://127.0.0.1:${port}${first}`, { redirect: 'manual' });
        const to = res.headers.get('location') || '';
        if (res.status !== 302 || !to.endsWith('/list/create')) throw new Error(`${first} on a new database answered ${res.status} ${to}, expected a redirect to /list/create`);
      }
      const form = await fetch(`http://127.0.0.1:${port}/list/create`);
      if (form.status !== 200 || !(await form.text()).includes('New site')) throw new Error('/list/create did not render the setup form');
      console.log('/ and /auth/login: redirect to the setup form');
    } catch (e) {
      console.error(log.split('\n').slice(-40).join('\n'));
      throw e;
    } finally {
      try { process.kill(-server.pid, 'SIGTERM'); } catch {}
      await new Promise(r => setTimeout(r, 800));
    }
  }
  step('Register the formats (npx dms-server formats)');
  {
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (/^(DMS_|VITE_|JWT_SECRET$|HOST$|PORT$)/.test(key)) delete env[key];
    const formats = (...flags) => run('npx', ['dms-server', 'formats', ...flags], { cwd: app, env });
    const dry = formats();
    if (!/^\s+\+ notes\+pattern$/m.test(dry)) throw new Error(`The dry run does not list the example plugin's pattern type (notes+pattern):\n${dry}`);
    if (!/dry run/.test(dry)) throw new Error(`A plain run should be a dry run:\n${dry}`);
    formats('--apply');
    const again = formats();
    if (!/to write\s+0\b/.test(again) || !/to remove\s+0\b/.test(again)) throw new Error(`After --apply a second run should have nothing to do:\n${again}`);
    console.log(again.split('\n').filter(l => /already current|to write|to remove/.test(l)).join('\n'));
  }

  if (!fs.existsSync(path.join(app, '.dms/data/dms.sqlite'))) throw new Error('The server did not create .dms/data/dms.sqlite in the app folder');
  const strays = run('find', [path.join(app, 'node_modules/@availabs'), '-name', '*.sqlite', '-o', '-type', 'd', '-name', 'var', '-maxdepth', '3']).trim();
  if (strays) throw new Error(`The server wrote inside node_modules:\n${strays}`);

  console.log('\nSmoke test passed.');

  if (PUBLISH) {
    for (const p of packed) {
      // A version already on the registry can't be published again: skip it, so one command releases
      // whichever packages changed.
      let live = '';
      try { live = run('npm', ['view', `${p.name}@${p.version}`, 'version', '--prefer-online'], { stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch {}
      if (live === p.version) { console.log(`\n== ${p.name}@${p.version} is already published, skipped`); continue; }
      step(`Publish ${p.name}@${p.version}${p.tag ? ` (tag ${p.tag})` : ''}`);
      const argv = ['publish', p.file];
      if (p.tag) argv.push('--tag', p.tag);
      if (p.access) argv.push('--access', p.access);
      // stdio inherited: npm asks for a one-time password here when the account requires one.
      execFileSync('npm', argv, { stdio: 'inherit' });
    }
    console.log('\nPublished. Try it:  npm create dms-app@next my-app');
  }

  if (KEEP) console.log(`\nKept: ${work}`);
  else fs.rmSync(work, { recursive: true, force: true });
}

main().catch(e => { console.error(`\nFAILED: ${e.message}`); process.exit(1); });
