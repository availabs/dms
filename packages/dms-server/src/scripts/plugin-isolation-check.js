#!/usr/bin/env node
/**
 * Checks (and, with --apply, fixes) what isolated plugins depend on, for one or more Postgres pgEnvs.
 * Task: src/dms/planning/tasks/current/plugin-isolation-level-2.md (P0, P4).
 *
 *   node src/scripts/plugin-isolation-check.js <pgEnv> [<pgEnv> …] [--apply] [--plugin <name> --reads a,b]
 *
 * Without --apply it changes nothing: it prints the database checklist (pg.js checklist): CREATE on schema public,
 * plpgsql / sql usable by every role, lo_compat_privileges, SECURITY DEFINER functions open to everyone, a
 * superuser server login. With --apply it runs the listed fixes (revoking CREATE on public and the two languages
 * from PUBLIC, granting the languages back to the server's own login). Those are changes to the whole database:
 * a role other than the server's that writes functions needs USAGE granted back by hand.
 *
 * With --plugin it also audits that plugin's login against the catalog (grants it should not hold, objects it
 * owns outside its scratch schema). Also prints whether this machine can sandbox plugin processes.
 */
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const flag = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const plugin = flag('--plugin');
const reads = String(flag('--reads') || '').split(',').map(s => s.trim()).filter(Boolean);
const envs = args.filter((a, i) => !a.startsWith('--') && !['--plugin', '--reads'].includes(args[i - 1]));

(async () => {
  if (!envs.length) { console.error('usage: plugin-isolation-check.js <pgEnv> [...] [--apply] [--plugin <name> --reads a,b]'); process.exit(2); }
  const launcher = require('../plugins/isolation/launcher');
  const caps = launcher.capabilities();
  console.log(`sandbox on this machine: ${caps.bwrap ? 'bubblewrap' : 'NONE (isolated plugins will not start unless DMS_PLUGIN_SANDBOX=none, which is not a boundary)'}${caps.systemdScope ? ', systemd scope limits' : ', no cgroup limits'}`);
  const { getDb, awaitReady } = require('../db');
  const PG = require('../plugins/isolation/pg');
  let bad = 0;
  for (const env of envs) {
    const db = getDb(env); await awaitReady();
    if (db.type !== 'postgres') { console.log(`\n${env}: not Postgres (isolated plugins get no SQL here)`); continue; }
    const r = await PG.checklist(db);
    console.log(`\n${env}: ${r.ok ? 'ready' : 'needs changes'}`);
    for (const p of r.problems) console.log(`  ${p.severity === 'warn' ? '!' : '✗'} ${p.message}${p.fix ? `\n      fix: ${p.fix}` : ''}`);
    if (!r.ok && apply) {
      const done = await PG.harden(db);
      for (const s of done) console.log(`  applied: ${s}`);
    } else if (!r.ok) { bad++; console.log('  (dry run: --apply runs the fixes)'); }
    if (plugin) {
      const f = await PG.audit(db, plugin, { reads });
      console.log(`  audit of ${plugin}: ${f.length ? '' : 'nothing out of place'}`);
      for (const x of f) console.log(`    ✗ ${x}`);
      if (f.length) bad++;
    }
  }
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e.message); process.exit(1); });
