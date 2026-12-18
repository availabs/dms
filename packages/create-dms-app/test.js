/** create-dms-app: the files it writes. Run: node test.js */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp, appName, packageName, tarballOf } = require('./index.js');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'create-dms-app-'));
try {
  const target = path.join(tmp, 'My App');
  const { app, files } = createApp(target);
  assert.strictEqual(app, 'my_app');
  for (const f of ['.gitignore', '.env', 'package.json', 'index.html', 'vite.config.js', 'AGENTS.md', 'CLAUDE.md', 'README.md',
    'src/App.jsx', 'src/main.jsx', 'src/entry-ssr.jsx', 'src/index.css', 'src/themes.js', 'src/plugins/index.js', 'src/plugins/notes/plugin.js', 'src/plugins/notes/notes.format.js', '.mcp.json']) {
    assert.ok(files.includes(f) && fs.existsSync(path.join(target, f)), `missing ${f}`);
  }
  assert.ok(!fs.existsSync(path.join(target, 'gitignore')));
  assert.match(fs.readFileSync(path.join(target, '.gitignore'), 'utf8'), /^\.dms$/m);
  assert.strictEqual(fs.readFileSync(path.join(target, '.env'), 'utf8'), 'VITE_DMS_APP=my_app\nVITE_DMS_TYPE=site\n');
  const pkg = JSON.parse(fs.readFileSync(path.join(target, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.name, 'my-app');
  assert.strictEqual(pkg.scripts.dev, 'dms-server');
  assert.ok(!/NODE_ENV=/.test(pkg.scripts.start), 'npm start sets nothing in POSIX syntax (Windows)');
  assert.strictEqual(pkg.dependencies['@availabs/dms'], 'next');

  assert.throws(() => createApp(target), /isn't empty/);

  const tarballs = path.join(tmp, 'tarballs');
  fs.mkdirSync(tarballs);
  for (const f of ['availabs-dms-0.1.12.tgz', 'availabs-dms-server-0.1.0.tgz', 'availabs-dms-cli-0.1.0.tgz']) fs.writeFileSync(path.join(tarballs, f), '');
  assert.strictEqual(tarballOf(tarballs, '@availabs/dms'), 'file:' + path.join(tarballs, 'availabs-dms-0.1.12.tgz'));
  const local = path.join(tmp, 'local');
  createApp(local, { packageSource: tarballs });
  const localPkg = JSON.parse(fs.readFileSync(path.join(local, 'package.json'), 'utf8'));
  assert.strictEqual(localPkg.dependencies['@availabs/dms-server'], 'file:' + path.join(tarballs, 'availabs-dms-server-0.1.0.tgz'));
  assert.strictEqual(localPkg.dependencies['@availabs/dms-cli'], 'file:' + path.join(tarballs, 'availabs-dms-cli-0.1.0.tgz'));
  assert.strictEqual(localPkg.dependencies['@availabs/dms-mcp'], 'next'); // no tarball of it here
  assert.ok(JSON.parse(fs.readFileSync(path.join(local, '.mcp.json'), 'utf8')).mcpServers.dms);

  assert.strictEqual(appName('Field Notes 2!'), 'field_notes_2');
  assert.strictEqual(packageName('Field Notes 2!'), 'field-notes-2');
  console.log('create-dms-app: ok');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
