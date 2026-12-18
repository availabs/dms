#!/usr/bin/env node
'use strict';
/**
 * REGISTER THE FORMAT DECLARATIONS — write what a site's client bundle declares about its row kinds
 * (auth rules, permission vocabulary, childRefs, attributes) into the site's `formats` table the auth
 * layer reads (routes/auth/formats.js; `dms_<app>.formats` under per-app split mode, made on first use). The ONLY writer of that table: no browser and no CLI can
 * (owner, 2026-11-06).
 *
 *     node register-formats.js --db <dms config> --app <app> [--file formats.json] [--extra <format.js>]... [--merge] [--apply]
 *
 * The rows come from the client package's emitter, `packages/dms/scripts/emit-formats.mjs`, which
 * derives them from the format modules exactly as the browser's registry does. Without `--file` this
 * script runs the emitter itself from the sibling checkout (`--extra` is passed through, for a host
 * app's own types: `--extra ../../src/plugins/qa/qa.format.js`, or `--extra <type>=<file>`). Installed from npm,
 * the emitter is the app's own `@availabs/dms`, and `npx dms-server formats` runs this for the app's plugins. With `--file`, the emitter's saved
 * output is used instead.
 *
 * Dry run by default: prints each key that would be written or removed and which of its columns
 * differ. `--apply` writes; the payload is the whole set, so a stored key the rows leave out is
 * removed (`--merge` instead adds and updates only: a plugin's rows beside the core set, dms-plugin-system.md).
 * Idempotent: a second run reports nothing to write. A running server reads the new rows
 * within 30 seconds (routes/auth/formats.js TTL_MS). Verify from anywhere with `dms formats diff`.
 */
const { execFileSync } = require('child_process');
const { readFileSync, existsSync } = require('fs');
const { resolve, dirname } = require('path');

function parseArgs() {
  const a = process.argv.slice(2); const o = { apply: false, extra: [] };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--db') o.db = a[++i];
    else if (a[i] === '--app') o.app = a[++i];
    else if (a[i] === '--file') o.file = a[++i];
    else if (a[i] === '--extra') o.extra.push(a[++i]);
    else if (a[i] === '--apply') o.apply = true;
    else if (a[i] === '--merge') o.merge = true;
    else { console.error(`Unknown argument: ${a[i]}`); process.exit(1); }
  }
  if (!o.db || !o.app) { console.error('--db and --app are required'); process.exit(1); }
  return o;
}

/**
 * The client package's emitter: the sibling checkout in the repo, else the app's installed `@availabs/dms`.
 * @returns {string} absolute path of emit-formats.mjs
 */
function findEmitter() {
  const sibling = resolve(__dirname, '../../../dms/scripts/emit-formats.mjs');
  if (existsSync(sibling)) return sibling;
  const from = [process.env.DMS_APP_ROOT, process.cwd()].filter(Boolean);
  try {
    return resolve(dirname(require.resolve('@availabs/dms/package.json', { paths: from })), 'scripts/emit-formats.mjs');
  } catch (e) {
    throw new Error('register-formats needs @availabs/dms for its format emitter. Install it in this folder: npm install @availabs/dms');
  }
}

/** An `--extra` value with its file made absolute; a leading `<type>=` is kept. @param {string} f @returns {string} */
function absoluteExtra(f) {
  const named = /^([A-Za-z0-9_-]+)=(.+)$/.exec(f);
  return named ? `${named[1]}=${resolve(process.cwd(), named[2])}` : resolve(process.cwd(), f);
}

/** The rows: a saved emitter file, or the emitter run now from the sibling client package. */
function loadRows(o) {
  if (o.file) {
    const parsed = JSON.parse(readFileSync(resolve(process.cwd(), o.file), 'utf8'));
    const rows = Array.isArray(parsed) ? parsed : parsed && parsed.formats;
    if (!Array.isArray(rows)) throw new Error(`${o.file}: expected the emitter's output (an array of { type, … })`);
    return rows;
  }
  const args = [findEmitter(), ...o.extra.flatMap(f => ['--extra', absoluteExtra(f)])];
  return JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'inherit'] }));
}

/**
 * What differs between two `authRules` values (`{ <kind>: { owner, ops: { <op>: rule }, escape, … } }`), one line
 * per changed operation or setting, before → after.
 * @param {object|string|null} before - stored
 * @param {object|string|null} after - from the format files
 * @returns {string[]} lines like `      note.ops.create: ["create-note"] → {"blank":true}`
 */
function ruleChanges(before, after) {
  const parse = (v) => { try { return (typeof v === 'string' ? JSON.parse(v) : v) || {}; } catch (e) { return {}; } };
  const show = (v) => (v === undefined ? '(none)' : JSON.stringify(v));
  const keys = (x, y) => [...new Set([...Object.keys(x || {}), ...Object.keys(y || {})])].sort();
  const lines = [];
  const b = parse(before);
  const a = parse(after);
  for (const kind of keys(b, a)) {
    for (const key of keys(b[kind], a[kind])) {
      const was = b[kind] && b[kind][key];
      const is = a[kind] && a[kind][key];
      if (key === 'ops') {
        for (const op of keys(was, is)) {
          if (JSON.stringify((was || {})[op]) !== JSON.stringify((is || {})[op])) lines.push(`      ${kind}.ops.${op}: ${show((was || {})[op])} → ${show((is || {})[op])}`);
        }
      } else if (JSON.stringify(was) !== JSON.stringify(is)) {
        lines.push(`      ${kind}.${key}: ${show(was)} → ${show(is)}`);
      }
    }
  }
  return lines;
}

async function main() {
  const o = parseArgs();
  process.env.DMS_DB_ENV = o.db;
  const { getDb, awaitReady } = require('../db');
  const { listFormats, upsertFormats, canonical } = require('../routes/auth/formats');
  const rows = loadRows(o);
  await awaitReady(getDb(o.db));

  console.log(`\nregister formats — ${o.apply ? 'APPLY' : 'DRY RUN'}`);
  console.log(`  db=${o.db}  app=${o.app}  rows=${rows.length} (${o.file ? o.file : 'emit-formats.mjs' + (o.extra.length ? ` --extra ${o.extra.join(' ')}` : '')})\n`);

  const have = new Map((await listFormats(o.app)).map(r => [r.type, r]));
  const want = new Map(rows.map(r => [r.type, r]));
  const COLS = ['attributes', 'authVocabulary', 'authRules', 'childRefs'];
  let same = 0;
  const changes = [];
  for (const [type, w] of want) {
    const h = have.get(type);
    if (!h) { changes.push(`  + ${type}`); continue; }
    const diff = COLS.filter(c => canonical(h[c]) !== canonical(w[c]));
    if (!diff.length) { same++; continue; }
    changes.push(`  ~ ${type}  (${diff.join(', ')})`);
    // the rules are what a change is usually about: show each operation that changes, before and after
    if (diff.includes('authRules')) changes.push(...ruleChanges(h.authRules, w.authRules));
  }
  // --merge: add and update only (a plugin's rows beside the core set); nothing is removed
  if (!o.merge) for (const type of have.keys()) if (!want.has(type)) changes.push(`  - ${type}`);
  if (!have.size) console.log(`  nothing is registered for ${o.app} yet, so every row is new\n`);
  console.log(`  already current   ${same}`);
  console.log(`  to write          ${changes.filter(c => /^  [+~] /.test(c)).length}`);
  console.log(`  to remove         ${changes.filter(c => c.startsWith('  - ')).length}`);
  for (const c of changes) console.log(c);

  if (o.apply) {
    const r = await upsertFormats(o.app, rows, { merge: !!o.merge });
    console.log(`\n  wrote ${r.written.length}, removed ${r.removed.length}, unchanged ${r.same}`);
  } else if (changes.length) {
    console.log('\n  dry run — re-run with --apply to write');
  }
  const db = getDb(o.db);
  if (db.end) await db.end();
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
