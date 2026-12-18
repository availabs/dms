#!/usr/bin/env node
/**
 * create-dms-app: copy the starter app in ./template into a new folder.
 *
 *   npm create dms-app my-app        (the same as: npx create-dms-app my-app)
 *
 * The new folder is an ordinary project that depends on @availabs/dms and @availabs/dms-server from npm. It has
 * no link back to this package: it gets fixes by updating those two, so keep the template small.
 *
 * DMS_PACKAGE_SOURCE=<folder of npm-pack tarballs> makes the new app depend on those files instead of npm.
 * The clean-room smoke test uses it to try unpublished packages.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const HELP = `Usage: npm create dms-app <folder> [-- --no-install]

Creates a new DMS app in <folder>: a site with pages, sign-in and a database (SQLite, in the folder).

Options:
  --no-install   don't run npm install in the new folder
  --help         show this help
`;

/** A name DMS accepts as an app: lowercase, underscores. @param {string} name @returns {string} */
function appName(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'app';
}

/** A valid npm package name for the folder. @param {string} name @returns {string} */
function packageName(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9-_.]+/g, '-').replace(/^[-_.]+|[-_.]+$/g, '') || 'dms-app';
}

/**
 * The tarball of `pkg` in `dir` (as `npm pack` names it), as a file: dependency.
 * @param {string} dir @param {string} pkg - e.g. '@availabs/dms' @returns {string}
 */
function tarballOf(dir, pkg) {
  const prefix = pkg.replace(/^@/, '').replace('/', '-') + '-';
  const found = fs.readdirSync(dir).filter(f => f.startsWith(prefix) && /^\d/.test(f.slice(prefix.length)) && f.endsWith('.tgz')).sort();
  if (!found.length) throw new Error(`No ${prefix}<version>.tgz in ${dir}`);
  return 'file:' + path.join(dir, found[found.length - 1]);
}

/**
 * Writes the starter app into `target`.
 * @param {string} target - absolute path of the new folder; must not exist, or be empty
 * @param {{packageSource?: string}} [opts]
 * @returns {{app: string, files: string[]}}
 */
function createApp(target, opts = {}) {
  if (fs.existsSync(target) && fs.readdirSync(target).length) {
    throw new Error(`${target} already exists and isn't empty`);
  }
  const template = path.join(__dirname, 'template');
  const name = path.basename(target);
  const app = appName(name);
  const files = [];

  const copy = (from, to) => {
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
      // npm drops a file named .gitignore from a published package, so the template calls it "gitignore"
      const outName = entry.name === 'gitignore' ? '.gitignore' : entry.name;
      const src = path.join(from, entry.name);
      const dest = path.join(to, outName);
      if (entry.isDirectory()) {
        fs.mkdirSync(dest, { recursive: true });
        copy(src, dest);
      } else {
        fs.copyFileSync(src, dest);
        files.push(path.relative(target, dest));
      }
    }
  };
  fs.mkdirSync(target, { recursive: true });
  copy(template, target);

  const pkgFile = path.join(target, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
  pkg.name = packageName(name);
  if (opts.packageSource) {
    const dir = path.resolve(opts.packageSource);
    for (const dep of ['@availabs/dms', '@availabs/dms-server']) pkg.dependencies[dep] = tarballOf(dir, dep);
    // the CLI (a dependency of @availabs/dms) and the MCP server, when they were packed too: a direct
    // dependency on the tarball is the copy every package that needs them gets
    const has = (dep) => { try { tarballOf(dir, dep); return true; } catch { return false; } };
    if (has('@availabs/dms-cli')) pkg.dependencies['@availabs/dms-cli'] = tarballOf(dir, '@availabs/dms-cli');
    // dms-mcp is a dependency (not dev): dms-server serves its tools at /mcp in production too
    if (has('@availabs/dms-mcp') && pkg.dependencies?.['@availabs/dms-mcp']) pkg.dependencies['@availabs/dms-mcp'] = tarballOf(dir, '@availabs/dms-mcp');
    // the skills, a dependency of the MCP server: the packed copy, when there is one, not npm's
    if (has('@availabs/dms-skills') && pkg.dependencies?.['@availabs/dms-mcp']) pkg.dependencies['@availabs/dms-skills'] = tarballOf(dir, '@availabs/dms-skills');
  }
  fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n');

  // The site's name in the database. The server and the page's build both read it from here.
  fs.writeFileSync(path.join(target, '.env'), `VITE_DMS_APP=${app}\nVITE_DMS_TYPE=site\n`);
  files.push('.env');

  return { app, files: files.sort() };
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) return console.log(HELP);
  const unknown = args.filter(a => a.startsWith('-') && a !== '--no-install');
  const folders = args.filter(a => !a.startsWith('-'));
  if (unknown.length || folders.length !== 1) {
    console.error(unknown.length ? `Unknown option ${unknown[0]}\n` : 'Name the folder for the new app.\n');
    console.error(HELP);
    process.exit(2);
  }

  const target = path.resolve(folders[0]);
  try {
    createApp(target, { packageSource: process.env.DMS_PACKAGE_SOURCE });
  } catch (e) {
    console.error(`create-dms-app: ${e.message}`);
    process.exit(1);
  }
  console.log(`Created ${target}`);

  const relPath = path.relative(process.cwd(), target) || '.';
  const rel = /\s/.test(relPath) ? `"${relPath}"` : relPath;
  if (!args.includes('--no-install')) {
    console.log('Installing packages (a minute or two)…');
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const res = spawnSync(npm, ['install'], { cwd: target, stdio: 'inherit' });
    if (res.status !== 0) {
      console.error(`\nnpm install failed. Fix the problem above, then run it again:\n  cd ${rel}\n  npm install`);
      process.exit(1);
    }
  }
  console.log(`\nNext:\n  cd ${rel}${args.includes('--no-install') ? '\n  npm install' : ''}\n  npm run dev\n\nThen open the address it prints and create your site.`);
}

if (require.main === module) main();

module.exports = { createApp, appName, packageName, tarballOf };
