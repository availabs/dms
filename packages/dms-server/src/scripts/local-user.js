#!/usr/bin/env node
/**
 * Create a user with a password, or set a user's password, straight in the auth database.
 *
 *   node src/scripts/local-user.js add <email> --db <config> --app <app> [--group <name>] [--apply] [--password-stdin]
 *   node src/scripts/local-user.js password <email> --db <config> [--apply] [--password-stdin]
 *
 * Run as `dms-server user add …` / `dms-server user password …` (bin/dms-server.js), which names the
 * database as the launcher does. It makes no HTTP request and adds no route: it works only for someone
 * who can already open the database, and that person can already write the `users` table.
 *
 *  - Dry run unless --apply: it prints the database, the user, and their groups and sites.
 *  - The password is typed at a prompt, or read from stdin with --password-stdin. There is no
 *    --password <value>: it would land in shell history and in process lists.
 *  - Same effects as the routes (auth/utils/accounts.js): `add` refuses an email that has an account;
 *    `password` ends the user's sessions. Nothing prints a password.
 *  - `add` puts the user in --group (default: the site's public group). The group must already be in
 *    the site; this never creates one.
 *
 * Task: planning/tasks/completed/auth-create-user-and-set-password-verbs.md (library planning).
 */
const readline = require('readline');

const BY = 'local command';

/** One line describing the database a config opens, with no credentials. */
function describeDb(name, config) {
  if (config.type === 'sqlite') return `${name} (SQLite, ${config.filename})`;
  return `${name} (Postgres, ${config.database} on ${config.host || 'localhost'}:${config.port || 5432})`;
}

/** The whole of stdin, without its final newline. */
function readStdin(stream = process.stdin) {
  return new Promise((resolve, reject) => {
    let text = '';
    stream.setEncoding('utf8');
    stream.on('data', (c) => { text += c; });
    stream.on('end', () => resolve(text.replace(/\r?\n$/, '')));
    stream.on('error', reject);
  });
}

/** Asks for a line at the terminal without showing what is typed. */
function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (text) => { if (text.includes(question)) rl.output.write(question); };
    rl.question(question, (answer) => { rl.output.write('\n'); rl.close(); resolve(answer); });
  });
}

/** The password for --apply: stdin when asked for, else typed twice at a terminal. */
async function readPassword(opts) {
  if (opts.passwordStdin) return readStdin();
  if (!process.stdin.isTTY) throw new Error('No terminal to type a password at. Pipe it in with --password-stdin.');
  const first = await askHidden('Password: ');
  const again = await askHidden('Again: ');
  if (first !== again) throw new Error('The two passwords are not the same.');
  return first;
}

/**
 * Does the work against an open auth database. `opts.password` is read only with `opts.apply`.
 * @param {object} db - the auth database
 * @param {{ command: 'add'|'password', email: string, app?: string, group?: string, apply?: boolean, password?: string }} opts
 * @param {(line: string) => void} [say]
 * @returns {Promise<{ applied: boolean, email: string }>}
 */
async function run(db, opts, say = console.log) {
  const { checkPassword, createAccount, setAccountPassword } = require('../auth/utils/accounts');
  const q = require('../auth/utils/queries');
  const email = String(opts.email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) throw new Error('Give the user\'s email.');
  const { rows: [existing] } = await q.getUserByEmail(db, email);
  const { rows: memberships } = await db.query(
    `SELECT uig.group_name, gip.project_name FROM users_in_groups AS uig
     LEFT JOIN groups_in_projects AS gip ON gip.group_name = uig.group_name
     WHERE uig.user_email = $1 ORDER BY gip.project_name, uig.group_name`, [email]);

  if (opts.command === 'add') {
    if (existing) throw new Error(`${email} already has an account. Use "user password" to set its password.`);
    if (!opts.app) throw new Error('Name the site with --app.');
    const group = opts.group || `${opts.app} Public`;
    const { rows: [link] } = await db.query(
      'SELECT count(1) AS count FROM groups_in_projects WHERE group_name = $1 AND project_name = $2', [group, opts.app]);
    if (!+(link?.count || 0)) {
      const { rows } = await db.query('SELECT group_name FROM groups_in_projects WHERE project_name = $1 ORDER BY group_name', [opts.app]);
      throw new Error(`${opts.app} has no group "${group}". ${rows.length ? `Its groups: ${rows.map(r => r.group_name).join(', ')}.` : 'It has no groups yet: sign up the first user in the browser.'}`);
    }
    say(`  user       ${email} (new)`);
    say(`  site       ${opts.app}`);
    say(`  group      ${group}`);
    if (!opts.apply) { say('\nDry run: nothing written. Add --apply to create the user.'); return { applied: false, email }; }
    checkPassword(opts.password);
    await createAccount(db, { email, password: opts.password, group, project: opts.app, by: BY });
    console.log(`[auth] ${BY} created user ${email} in ${group} on ${opts.app}`);
    say(`\nCreated ${email}. They can sign in now.`);
    return { applied: true, email };
  }

  if (opts.command === 'password') {
    if (!existing) throw new Error(`No account for ${email}. Use "user add" to create one.`);
    const sites = [...new Set(memberships.map(m => m.project_name).filter(Boolean))];
    say(`  user       ${email}`);
    say(`  groups     ${memberships.length ? [...new Set(memberships.map(m => m.group_name))].join(', ') : 'none'}`);
    say(`  sites      ${sites.length ? sites.join(', ') : 'none'}`);
    if (!opts.apply) { say('\nDry run: nothing written. Add --apply to set the password.'); return { applied: false, email }; }
    checkPassword(opts.password);
    await setAccountPassword(db, { email, password: opts.password });
    console.log(`[auth] ${BY} set the password of ${email}`);
    say(`\nPassword set for ${email}. They are signed out everywhere.`);
    return { applied: true, email };
  }

  throw new Error(`Unknown command ${opts.command}`);
}

function parse(argv) {
  const o = { command: argv[0], email: argv[1], apply: false, passwordStdin: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    const value = () => { const v = argv[++i]; if (v === undefined) throw new Error(`${a} needs a value`); return v; };
    if (a === '--apply') o.apply = true;
    else if (a === '--password-stdin') o.passwordStdin = true;
    else if (a === '--db') o.db = value();
    else if (a === '--app') o.app = value();
    else if (a === '--group') o.group = value();
    else if (a === '--password' || a.startsWith('--password=')) throw new Error('There is no --password option: it would be saved in your shell history. Type it at the prompt, or pipe it in with --password-stdin.');
    else throw new Error(`Unknown option ${a}`);
  }
  if (!['add', 'password'].includes(o.command)) throw new Error('Use "add <email>" or "password <email>".');
  if (!o.db) throw new Error('Name the auth database config with --db.');
  return o;
}

async function main() {
  const opts = parse(process.argv.slice(2));
  const { loadConfig } = require('../db/config');
  const { getDb, awaitReady } = require('../db');
  console.log(`  database   ${describeDb(opts.db, loadConfig(opts.db))}`);
  const db = getDb(opts.db);
  await awaitReady(db);
  // checked before the password is asked for, so a wrong email or group costs no typing
  if (opts.apply) await run(db, { ...opts, apply: false }, () => {});
  if (opts.apply) opts.password = await readPassword(opts);
  await run(db, opts);
}

if (require.main === module) {
  main().then(() => process.exit(0), (e) => { console.error(`dms-server user: ${e.message}`); process.exit(1); });
}

module.exports = { run, parse, describeDb };
