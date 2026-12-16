#!/usr/bin/env node
'use strict';
/**
 * Name the people who hold `all-sites` on a site: the auth pattern's all-sites pages and the routes over
 * the whole auth database (routes/auth/grants.js EXPLICIT_VERBS, auth/utils/permissions.js allSitesAuthority).
 *
 *     node grant-all-sites.js --db <dms config> --auth-db <auth config> --app <site>
 *                             [--user <email>]… [--from-group <name>] [--apply]
 *
 * Why a script: the verb reaches every site, so no browser can hand out the first one. `*` does not
 * cover it, `<app> Admin` does not pass, a group cannot hold it, and a grants edit that adds it is
 * refused unless the writer already holds it on that site. This is where the first holder comes from.
 *
 *   --user        an account, by email. Repeat for several.
 *   --from-group  every member of this group, as of now. This is how the people who had the pages
 *                 through the group `AVAIL` keep them (until 2026-12-11 membership of that group was
 *                 the whole check). Later members of the group get nothing: name them with --user.
 *
 * DRY RUN unless --apply. ADDITIVE AND IDEMPOTENT: it adds `all-sites` to `users.<id>` in the site
 * row's `data.authPermissions` and removes nothing. A person who belongs to no group of the site is
 * listed with a warning and still written: the verb is honoured only for someone on the site, so add
 * them to a group there too.
 */
const { ALL_SITES, storedGrants } = require('../routes/auth/grants');

const parse = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch { return null; } };

function parseArgs(argv) {
  const o = { apply: false, users: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => { const v = argv[++i]; if (v === undefined) throw new Error(`${a} needs a value`); return v; };
    if (a === '--db') o.db = value();
    else if (a === '--auth-db') o.authDb = value();
    else if (a === '--app') o.app = value();
    else if (a === '--user') o.users.push(value().toLowerCase());
    else if (a === '--from-group') o.fromGroup = value();
    else if (a === '--apply') o.apply = true;
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!o.db || !o.authDb || !o.app) throw new Error('--db, --auth-db and --app are required');
  if (!o.users.length && !o.fromGroup) throw new Error('Name someone: --user <email> or --from-group <name>');
  return o;
}

/**
 * @param {object} dms - the DMS database adapter; `table`: the app's data_items table, quoted
 * @param {object} auth - the auth database adapter
 * @param {{ app, users: string[], fromGroup?: string, apply: boolean }} o
 * @returns {Promise<{ site, adds: { id, email, onSite }[], unknown: string[], applied: boolean }>}
 */
async function run(dms, auth, table, o, say = console.log) {
  const rowsOf = (r) => r.rows ?? r;
  const emails = new Set(o.users);
  if (o.fromGroup) {
    const members = rowsOf(await auth.query('SELECT user_email FROM users_in_groups WHERE group_name = $1 ORDER BY user_email', [o.fromGroup]));
    if (!members.length) say(`  group ${o.fromGroup} has no members`);
    for (const m of members) emails.add(String(m.user_email).toLowerCase());
  }
  const [site] = rowsOf(await dms.query(`SELECT id, type, data FROM ${table} WHERE app = $1 AND type LIKE '%:site' ORDER BY id`, [o.app]));
  if (!site) throw new Error(`${o.app} has no site row in this database`);
  const data = parse(site.data) || {};
  const stored = storedGrants(data.authPermissions) || {};
  if (stored['*'] !== undefined) throw new Error('the site row holds per-subdomain grants in data.authPermissions; add the grant by hand');

  const adds = [], unknown = [], have = [];
  for (const email of [...emails].sort()) {
    const [u] = rowsOf(await auth.query('SELECT id, email FROM users WHERE email = $1', [email]));
    if (!u) { unknown.push(email); continue; }
    const [m] = rowsOf(await auth.query(
      `SELECT count(1) AS n FROM users_in_groups AS uig
       JOIN groups_in_projects AS gip ON gip.group_name = uig.group_name
       WHERE uig.user_email = $1 AND gip.project_name = $2`, [email, o.app]));
    const mine = [].concat(((stored.users || {})[u.id]) || []);
    (mine.includes(ALL_SITES) ? have : adds).push({ id: u.id, email, onSite: +(m?.n || 0) > 0 });
  }

  say(`  site row     #${site.id} ${site.type}`);
  for (const h of have) say(`   = ${h.email} (user ${h.id}) already holds ${ALL_SITES}`);
  for (const a of adds) say(`   + ${a.email} (user ${a.id})${a.onSite ? '' : `   ! in no group of ${o.app}: the verb does nothing for them until they are`}`);
  for (const e of unknown) say(`   ? ${e}: no such account, skipped`);

  if (!adds.length) { say('\n  Nothing to add.'); return { site, adds, unknown, applied: false }; }
  if (!o.apply) { say('\nDRY RUN: nothing was written. Re-run with --apply.'); return { site, adds, unknown, applied: false }; }

  const users = { ...(stored.users || {}) };
  for (const a of adds) users[a.id] = [...new Set([...[].concat(users[a.id] || []), ALL_SITES])];
  const merged = { ...stored, groups: stored.groups || {}, users };
  const set = dms.type === 'postgres'
    ? `data = jsonb_set(COALESCE(data, '{}'::jsonb), '{authPermissions}', $2::jsonb)`
    : `data = json_set(COALESCE(data, '{}'), '$.authPermissions', json($2))`;
  await dms.query(`UPDATE ${table} SET ${set} WHERE id = $1`, [site.id, JSON.stringify(merged)]);
  say(`\n  ${adds.length} ${adds.length === 1 ? 'person now holds' : 'people now hold'} ${ALL_SITES} on ${o.app}. A running server reads it on the next request.`);
  return { site, adds, unknown, applied: true };
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const { loadConfig } = require('../db/config');
  const { PostgresAdapter } = require('../db/adapters/postgres');
  const { SqliteAdapter } = require('../db/adapters/sqlite');
  const { resolveTable } = require('../db/table-resolver');
  const open = (name) => { const c = loadConfig(name); return { config: c, db: c.type === 'postgres' ? new PostgresAdapter(c) : new SqliteAdapter(c) }; };
  const dms = open(o.db), auth = open(o.authDb);
  const t = resolveTable(o.app, '', dms.config.type, dms.config.splitMode);
  const table = dms.config.type === 'postgres' ? `"${t.schema}"."${t.table}"` : t.table;
  console.log(`\ngrant ${ALL_SITES}: ${o.apply ? 'APPLY' : 'DRY RUN'}\n  db=${o.db}  auth-db=${o.authDb}  app=${o.app}\n`);
  try { await run(dms.db, auth.db, table, o); }
  finally { await dms.db.end?.(); await auth.db.end?.(); }
}

if (require.main === module) main().catch((e) => { console.error(`grant-all-sites: ${e.message}`); process.exit(1); });

module.exports = { run, parseArgs };
