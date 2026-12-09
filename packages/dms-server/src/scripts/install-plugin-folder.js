#!/usr/bin/env node
'use strict';
/**
 * INSTALL A PLUGIN RELEASE FROM A FOLDER on this server's machine, for a release with no public URL (a private repo).
 * The folder is what `dms plugin build` + `dms plugin pack` leave in the plugin's directory: its `index.json` and
 * the files it lists.
 *
 *     node src/scripts/install-plugin-folder.js <folder> [--apply] [--no-current]
 *
 * The folder is served on 127.0.0.1 for the length of the run and installed by the server's own installer
 * (plugins/installer.js): index.json validated, every listed file checked by size and sha512, written to
 * `<plugins dir>/<name>/<version>/` atomically; versions are immutable. Then the version is made current (unless
 * --no-current), as POST /_dms/plugins/install does. Dry run by default: the same checks into a temp folder,
 * which is removed. Unsigned, like every install until signatures exist: this script is run by someone with a shell
 * on the server, which is the trust it relies on.
 *
 * Run it where the server runs and with the same environment, so the plugins folder is the server's own
 * (DMS_PLUGINS_DIR, default dms-server/var/plugins). In Docker:
 *
 *     docker cp src/plugins/wcdb <container>:/tmp/wcdb-release
 *     docker exec <container> node src/dms/packages/dms-server/src/scripts/install-plugin-folder.js /tmp/wcdb-release --apply
 *
 * Not done here: the `plugin` row the install route records (source, date) for the admin's Plugins page, which
 * lists the plugin from the plugins folder either way. Client, SSR and theme parts are live at once; server code
 * (routes, workers) runs after the server restarts.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { installRelease } = require('../plugins/installer');
const store = require('../plugins/store');

const args = process.argv.slice(2);
const folder = args.find(a => !a.startsWith('--'));
const apply = args.includes('--apply');
const makeCurrent = !args.includes('--no-current');

if (!folder) {
  console.error('usage: install-plugin-folder.js <folder with index.json> [--apply] [--no-current]');
  process.exit(2);
}
const root = path.resolve(folder);
if (!fs.existsSync(path.join(root, 'index.json'))) {
  console.error(`${root}: no index.json (run \`dms plugin build\` and \`dms plugin pack\` first)`);
  process.exit(2);
}

// only what the release lists is served; the installer asks for nothing else
const listed = new Set(['index.json', ...JSON.parse(fs.readFileSync(path.join(root, 'index.json'), 'utf8')).files.map(f => f.path)]);
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/release\//, '');
  if (!listed.has(rel)) { res.statusCode = 404; return res.end(); }
  fs.readFile(path.join(root, rel), (e, buf) => { if (e) { res.statusCode = 404; res.end(); } else res.end(buf); });
});

server.listen(0, '127.0.0.1', async () => {
  const url = `http://127.0.0.1:${server.address().port}/release/index.json`;
  const dir = apply ? store.pluginsDir() : fs.mkdtempSync(path.join(os.tmpdir(), 'dms-plugin-check-'));
  try {
    const r = await installRelease({ url, dir, verifySignature: async () => true });
    if (!apply) {
      console.log(`dry run: ${r.name} ${r.version} checks out (${r.files} files). Run again with --apply to install into ${store.pluginsDir()}.`);
    } else {
      if (makeCurrent) store.setCurrentVersion(r.name, r.version, dir);
      const index = store.releaseIndex(r.name, r.version, dir);
      console.log(`${r.already ? 'already installed' : 'installed'}: ${r.name} ${r.version} in ${r.dir}${makeCurrent ? ' (current)' : ''}`);
      if (index?.entries?.server) console.log('its server code runs after the server restarts.');
      // "current" is only the default for an activation with no version: a site whose activation names a
      // version keeps loading that one (platform-patches-wcdb-deploy.md, item 2)
      console.log(`a site whose ${r.name} activation names a version keeps serving that version: switch it in the site's`
        + ` admin (Settings → Plugins) or with plugins/activations.js setActivation({ app, plugin: '${r.name}', version: '${r.version}' }).`);
    }
  } catch (e) {
    console.error(`not installed: ${e.message}`);
    process.exitCode = 1;
  } finally {
    if (!apply) fs.rmSync(dir, { recursive: true, force: true });
    server.close();
  }
});
