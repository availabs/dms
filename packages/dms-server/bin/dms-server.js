#!/usr/bin/env node
/**
 * dms-server: start the server in the current folder with nothing configured.
 *
 * It fills in what the environment doesn't say, then starts src/index.js, which is unchanged: a deployment that
 * runs `node src/index.js` (the Docker image, `npm start`) never passes through here.
 *
 *   .env                     loaded if present; a variable already set in the shell wins
 *   database                 neither DMS_DB_ENV nor DMS_AUTH_DB_ENV set → SQLite at .dms/data/dms.sqlite
 *   JWT_SECRET               not set → generated once into .dms/secret
 *   DMS_VAR_DIR              not set → .dms/var (uploads, plugins, compiled CSS, backups)
 *   HOST                     not set → 127.0.0.1
 *   DMS_AUTH_MODE            not set → enforce
 *   DMS_APP_CONTENT_PORT     not set, database chosen here → the server's port + 1 (static apps' files, another origin)
 *   server render            the folder is an app (index.html + src/entry-ssr.jsx) → DMS_SSR=1, DMS_APP_ROOT
 *   DMS_APP / DMS_TYPE       not set → the package.json name (underscores) / "site"
 *
 * Design: planning/tasks/current/npm-packages-install-and-run.md, Phase 2.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const HELP = `Usage: dms-server [options]
       dms-server formats [--apply] [--app <name>] [--dir <path>]
       dms-server user add <email> [--group <name>] [--app <name>] [--apply] [--password-stdin]
       dms-server user password <email> [--apply] [--password-stdin]

Starts the DMS server in the current folder. With no configuration it uses a SQLite database in .dms/,
listens on localhost only, and enforces permissions. In an app folder it also renders the app's pages.

Options:
  --port <n>     port to listen on (default: PORT, else 3001)
  --host <addr>  address to listen on (default: HOST, else 127.0.0.1; 0.0.0.0 opens it to the network)
  --dir <path>   the app folder (default: the current folder)
  --no-ssr       serve the API only, even in an app folder
  --production   serve the app's build (dist/), as NODE_ENV=production does; the same on every system
  --help         show this help

dms-server formats
  Registers what the app's patterns declare about their rows (permission rules, the permissions a site can
  grant, fields) in this folder's database: the built-in patterns plus every plugin in src/plugins. Run it
  after changing a *.format.js file; a pattern added in the admin otherwise keeps the rules it was created
  with. Prints what would change; --apply writes it. A running server picks the change up within 30 seconds.

dms-server user add <email> / dms-server user password <email>
  Creates a user with a password, or sets a user's password, in this folder's database. For a machine
  with no mail set up: test accounts, a second sign-in, someone locked out. It talks to the database, not
  to a server, so it works only for someone who can already open that database.
  Prints what it would do; --apply does it, and then asks for the password at a prompt (typed twice, not
  shown) or reads it from stdin with --password-stdin. There is no --password option. A password needs
  at least 10 characters.
  "add" puts the user in --group (default: the site's public group), which must already be in the site.
  With a database from your own configuration (DMS_AUTH_DB_ENV) and not the one this command creates in
  .dms/, repeat its config name with --db so a stray variable can't send this to the wrong database.
`;

/** Reads the launcher's flags. @param {string[]} argv @returns {{port?:string, host?:string, dir?:string, ssr:boolean, help:boolean}} */
function parseArgs(argv) {
  const out = { ssr: true, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === 'formats' && i === 0) out.command = 'formats';
    else if (a === 'user' && i === 0) {
      out.command = 'user';
      out.action = argv[++i];
      out.email = argv[++i];
      if (!['add', 'password'].includes(out.action) || !out.email || out.email.startsWith('-')) {
        throw new Error('Use "user add <email>" or "user password <email>"');
      }
    }
    else if (a === '--group') out.group = value();
    else if (a === '--db') out.db = value();
    else if (a === '--password-stdin') out.passwordStdin = true;
    else if (a === '--password' || a.startsWith('--password=')) {
      throw new Error('There is no --password option: it would be saved in your shell history. Type it at the prompt, or pipe it in with --password-stdin');
    }
    else if (a === '--apply') out.apply = true;
    else if (a === '--app') out.app = value();
    else if (a === '--no-ssr') out.ssr = false;
    else if (a === '--production') out.production = true;
    else if (a === '--port') out.port = value();
    else if (a === '--host') out.host = value();
    else if (a === '--dir') out.dir = value();
    else throw new Error(`Unknown option ${a}`);
  }
  return out;
}

/** A name DMS accepts as an app: lowercase, underscores. @param {string} name @returns {string} */
function appName(name) {
  return String(name || '').toLowerCase().replace(/^@[^/]+\//, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'app';
}

/**
 * Fills `env` in for the folder `dir`, creating .dms/ files as needed. Never changes a variable that is set.
 * @param {string} dir - the app folder (absolute)
 * @param {Record<string, string|undefined>} env - changed in place
 * @param {{port?:string, host?:string, ssr?:boolean}} [opts]
 * @returns {{dir:string, database:string|null, ssr:boolean, created:string[]}} what was decided, for the banner
 */
function prepare(dir, env, opts = {}) {
  const created = [];
  const dmsDir = path.join(dir, '.dms');
  const ensureDmsDir = () => {
    if (fs.existsSync(dmsDir)) return;
    fs.mkdirSync(dmsDir, { recursive: true });
    // everything in here is local state: keep it out of git whatever the app's own .gitignore says
    fs.writeFileSync(path.join(dmsDir, '.gitignore'), '*\n');
    created.push('.dms/');
  };

  if (opts.port) env.PORT = String(opts.port);
  if (opts.host) env.HOST = String(opts.host);

  // Database: only when the environment names none.
  let database = null;
  if (!env.DMS_DB_ENV && !env.DMS_AUTH_DB_ENV) {
    ensureDmsDir();
    const configs = path.join(dmsDir, 'db-configs');
    const configFile = path.join(configs, 'local.config.json');
    if (!fs.existsSync(configFile)) {
      fs.mkdirSync(configs, { recursive: true });
      fs.mkdirSync(path.join(dmsDir, 'data'), { recursive: true });
      // `dama` too: the sources and views an app's plugins keep their data in (an isolated plugin owns sources, never
      // hidden tables), on the same file. Attach it to the site as the pgEnv `local` (stage4-app-platform-gaps.md).
      fs.writeFileSync(configFile, JSON.stringify({
        type: 'sqlite', role: ['dms', 'auth', 'dama'], filename: '../data/dms.sqlite', splitMode: 'per-app',
      }, null, 2) + '\n');
      created.push('.dms/db-configs/local.config.json');
    }
    env.DMS_DB_CONFIG_DIRS = [configs, env.DMS_DB_CONFIG_DIRS].filter(Boolean).join(':');
    env.DMS_DB_ENV = 'local';
    env.DMS_AUTH_DB_ENV = 'local';
    database = path.join(dmsDir, 'data', 'dms.sqlite');
  }

  if (!env.JWT_SECRET) {
    ensureDmsDir();
    const secretFile = path.join(dmsDir, 'secret');
    if (!fs.existsSync(secretFile)) {
      fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex') + '\n', { mode: 0o600 });
      created.push('.dms/secret');
    }
    env.JWT_SECRET = fs.readFileSync(secretFile, 'utf8').trim();
  }

  if (!env.DMS_VAR_DIR) {
    ensureDmsDir();
    env.DMS_VAR_DIR = path.join(dmsDir, 'var');
    fs.mkdirSync(env.DMS_VAR_DIR, { recursive: true });
  }

  if (!env.HOST) env.HOST = '127.0.0.1';
  if (!env.DMS_AUTH_MODE) env.DMS_AUTH_MODE = 'enforce';
  // static apps' files are served from another origin: the next port (src/app_content). Only for the local
  // setup this launcher made; a configured deployment opens a second port only when it sets one itself.
  if (database && !env.DMS_APP_CONTENT_PORT && !env.DMS_APP_CONTENT_ORIGIN) env.DMS_APP_CONTENT_PORT = String((parseInt(env.PORT, 10) || 3001) + 1);

  // An app folder: render its pages too.
  const isApp = fs.existsSync(path.join(dir, 'index.html')) && fs.existsSync(path.join(dir, 'src', 'entry-ssr.jsx'));
  let ssr = !!env.DMS_SSR;
  if (opts.ssr === false) {
    delete env.DMS_SSR;
    ssr = false;
  } else if (isApp && env.DMS_SSR === undefined) {
    env.DMS_SSR = '1';
    ssr = true;
  }
  if (isApp) {
    if (!env.DMS_APP_ROOT) env.DMS_APP_ROOT = dir;
    let pkgName = '';
    try { pkgName = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).name; } catch (e) { /* no package.json */ }
    const app = env.DMS_APP || env.VITE_DMS_APP || appName(pkgName);
    const type = env.DMS_TYPE || env.VITE_DMS_TYPE || 'site';
    // the server render reads DMS_*, the page's own build reads VITE_DMS_*: one answer for both
    for (const k of ['DMS_APP', 'VITE_DMS_APP']) if (!env[k]) env[k] = app;
    for (const k of ['DMS_TYPE', 'VITE_DMS_TYPE']) if (!env[k]) env[k] = type;
  }

  return { dir, database, ssr, created };
}

/**
 * The format files of the app's own plugins, as `--extra` values for the registration script.
 * A plugin is a folder under src/plugins whose package.json has a `dms` manifest. With one contributed pattern
 * type, every *.format.js / *.childRefs.js in the folder belongs to it; with several, a file belongs to the type
 * its name starts with (`<type>.format.js`, `<type>.<anything>.format.js`) and any other file is skipped.
 * @param {string} dir - the app folder (absolute)
 * @returns {{extras:string[], skipped:string[]}} `<type>=<absolute file>` values, and files no type claimed
 */
function pluginFormats(dir) {
  const extras = [];
  const skipped = [];
  const root = path.join(dir, 'src', 'plugins');
  if (!fs.existsSync(root)) return { extras, skipped };
  const filesIn = (folder) => fs.readdirSync(folder, { withFileTypes: true }).flatMap((e) => {
    if (e.name === 'node_modules' || e.name.startsWith('.')) return [];
    const full = path.join(folder, e.name);
    if (e.isDirectory()) return filesIn(full);
    return /\.(format|childRefs)\.js$/.test(e.name) ? [full] : [];
  });
  for (const e of fs.readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!e.isDirectory()) continue;
    const folder = path.join(root, e.name);
    let manifest;
    try { manifest = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')).dms; } catch (err) { continue; }
    const types = (manifest && manifest.contributes && manifest.contributes.patterns) || [];
    if (!types.length) continue;
    for (const file of filesIn(folder).sort()) {
      const type = types.length === 1 ? types[0] : types.find((t) => path.basename(file).split('.')[0] === t);
      if (type) extras.push(`${type}=${file}`);
      else skipped.push(file);
    }
  }
  return { extras, skipped };
}

/** `dms-server formats`: registers the app's format declarations in its database. Dry run unless --apply. */
function formats(dir, args) {
  const info = prepare(dir, process.env, { ssr: false });
  const app = args.app || process.env.DMS_APP || process.env.VITE_DMS_APP || appName(readPackageName(dir));
  const { extras, skipped } = pluginFormats(dir);
  for (const file of skipped) {
    console.error(`dms-server: skipped ${path.relative(dir, file)}: its plugin has several pattern types, so name the file <type>.format.js`);
  }
  console.log(`dms-server formats\n  folder     ${info.dir}\n  database   ${info.database || `${process.env.DMS_DB_ENV} (from your configuration)`}`);
  const script = path.join(__dirname, '../src/scripts/register-formats.js');
  const child = spawn(process.execPath, [
    script, '--db', process.env.DMS_DB_ENV, '--app', app,
    ...extras.flatMap((x) => ['--extra', x]), ...(args.apply ? ['--apply'] : []),
  ], { cwd: dir, env: process.env, stdio: 'inherit' });
  child.on('exit', (code, signal) => process.exit(signal ? 1 : code ?? 0));
}

/**
 * The `--db` rule for `dms-server user`: a database this launcher made in .dms/ needs no naming; any
 * other (DMS_AUTH_DB_ENV from the shell or .env) must be repeated with --db, so a production variable
 * left in a shell cannot send the command to the wrong place.
 * @param {string|null} launcherDatabase - prepare()'s `database`: the .dms file, or null
 * @param {string|undefined} authEnv - DMS_AUTH_DB_ENV after prepare()
 * @param {string|undefined} named - the --db value
 * @returns {string} the config to open
 */
function userDatabase(launcherDatabase, authEnv, named) {
  if (!authEnv) throw new Error('No auth database is configured (DMS_AUTH_DB_ENV)');
  if (launcherDatabase) {
    if (named && named !== authEnv) throw new Error(`--db ${named} is not this folder's database (${authEnv})`);
    return authEnv;
  }
  if (named !== authEnv) {
    throw new Error(`This would change the database "${authEnv}", named by your configuration and not created by dms-server in .dms/. If that is the one you mean, run it again with --db ${authEnv}`);
  }
  return authEnv;
}

/** `dms-server user add|password`: a user or a password, straight in this folder's auth database. Dry run unless --apply. */
function user(dir, args) {
  const info = prepare(dir, process.env, { ssr: false });
  let db;
  try {
    db = userDatabase(info.database, process.env.DMS_AUTH_DB_ENV, args.db);
  } catch (e) {
    console.error(`dms-server: ${e.message}`);
    process.exit(2);
  }
  const app = args.app || process.env.DMS_APP || process.env.VITE_DMS_APP || appName(readPackageName(dir));
  console.log(`dms-server user ${args.action}\n  folder     ${info.dir}`);
  const script = path.join(__dirname, '../src/scripts/local-user.js');
  const child = spawn(process.execPath, [
    script, args.action, args.email, '--db', db, '--app', app,
    ...(args.group ? ['--group', args.group] : []), ...(args.apply ? ['--apply'] : []),
    ...(args.passwordStdin ? ['--password-stdin'] : []),
  ], { cwd: dir, env: process.env, stdio: 'inherit' });
  child.on('exit', (code, signal) => process.exit(signal ? 1 : code ?? 0));
}

/** The folder's package.json name, or ''. @param {string} dir @returns {string} */
function readPackageName(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).name || ''; } catch (e) { return ''; }
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`dms-server: ${e.message}\n\n${HELP}`);
    process.exit(2);
  }
  if (args.help) {
    console.log(HELP);
    return;
  }

  const dir = path.resolve(args.dir || '.');
  if (!fs.existsSync(dir)) {
    console.error(`dms-server: ${dir} doesn't exist`);
    process.exit(2);
  }
  process.chdir(dir);

  // .env first, so its values count as "set". loadEnvFile never replaces a variable the shell already has.
  const envFile = path.join(dir, '.env');
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

  if (args.command === 'formats') return formats(dir, args);
  if (args.command === 'user') return user(dir, args);

  if (args.production) process.env.NODE_ENV = 'production';
  const info = prepare(dir, process.env, args);
  const port = process.env.PORT || '3001';

  console.log('dms-server');
  console.log(`  folder     ${info.dir}`);
  console.log(`  database   ${info.database || `${process.env.DMS_DB_ENV} (from your configuration)`}`);
  console.log(`  pages      ${info.ssr ? 'rendered by this server' : 'not served (API only)'}`);
  console.log(`  address    http://${process.env.HOST === '0.0.0.0' ? 'localhost' : process.env.HOST}:${port}`);
  if (info.created.length) console.log(`  created    ${info.created.join(', ')}`);
  console.log('');

  // A child process, so Node gets the header-size flag the server's own start script uses. The IPC channel and
  // exit_with_launcher.js end the server when this process goes, however it goes (a killed `npm run dev`, a
  // closed terminal): otherwise the server would keep the port.
  const child = spawn(process.execPath, [
    '--max-http-header-size=1048576', '--require', path.join(__dirname, 'exit_with_launcher.js'), path.join(__dirname, '../src/index.js'),
  ], { cwd: dir, env: process.env, stdio: ['inherit', 'inherit', 'inherit', 'ipc'] });
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => child.kill(sig));
  // `npm run dev` runs this under `sh -c`; killing npm ends npm and the shell but not this process, which would
  // keep the server running on its port. So when whatever started this goes away (the parent changes), stop.
  const parent = process.ppid;
  setInterval(() => { if (process.ppid !== parent) child.kill('SIGTERM'); }, 1000).unref();
  child.on('exit', (code, signal) => process.exit(signal ? 1 : code ?? 0));
}

if (require.main === module) main();

module.exports = { parseArgs, prepare, appName, pluginFormats, userDatabase };
