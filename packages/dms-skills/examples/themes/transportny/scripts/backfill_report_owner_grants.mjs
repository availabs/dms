#!/usr/bin/env node
// Gives every existing report's owner full access on that one report page — the page-level grant
// Create Report and Make a copy now stamp on new reports (report-edit-button-owner-gate.md). Owners come
// from the report's `reports_snap_2` catalog row (`user:<id>` tags); the grant is written to the page
// row's `authPermissions` as `{users: {<id>: ['*']}}`, merged into whatever grant the page already has.
//
// Needed because client groups hold only `create-page` on the npmrds_sub pattern: without the page
// grant, a client opening their own existing report gets an editor they can't edit.
//
//   node src/themes/transportny/scripts/backfill_report_owner_grants.mjs           # dry run: prints the plan
//   node src/themes/transportny/scripts/backfill_report_owner_grants.mjs --apply   # backs up, then writes
//
// Idempotent: a page whose owners already hold `*` is skipped, so it's safe to re-run (e.g. for reports
// created between a deploy and the run). All reads/writes go through the dms CLI. `dms raw update --data`
// sends only `authPermissions`; the server merges top-level keys (dms.controller.js setDataById), so no
// other field on the page is touched.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const HOST = process.env.DMS_HOST || 'http://localhost:3001';
const APP = 'npmrdsv5';
const SITE_TYPE = 'dev2';
const PAGE_TYPE = 'npmrds_sub|page';
// reports_snap_2 — the report catalog (ReportPickerModal/reportCatalogSource.js).
const CATALOG_SOURCE_ID = 2177438;
const CATALOG_VIEW_ID = 2177440;
const APPLY = process.argv.includes('--apply');

const AUTH_TOKEN = process.env.DMS_AUTH_TOKEN || (() => {
  execFileSync('bash', [resolve(REPO, 'scratchpad/npmrds-sub/mint_token.sh')], { stdio: 'pipe' });
  return readFileSync(resolve(REPO, 'scratchpad/npmrds-sub/.dms-auth-token'), 'utf8').trim();
})();

function dms(args) {
  const full = ['--host', HOST, '--app', APP, '--type', SITE_TYPE, '--auth-token', AUTH_TOKEN, '--format', 'json', ...args];
  const out = execFileSync('dms', full, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  return out ? JSON.parse(out) : null;
}

const parseJSON = (v, fallback) => {
  if (v && typeof v === 'object') return v;
  if (typeof v !== 'string' || !v) return fallback;
  try { return JSON.parse(v); } catch { return fallback; }
};

const catalog = dms(['dataset', 'query', String(CATALOG_SOURCE_ID), '--view', String(CATALOG_VIEW_ID), '--limit', '5000']);
const owned = (catalog?.items || [])
  .map((r) => r.data || r)
  .map((r) => ({
    reportId: String(r.report_id || ''),
    name: r.name,
    owners: parseJSON(r.tags, []).filter((t) => typeof t === 'string' && t.startsWith('user:')).map((t) => t.slice(5)),
  }))
  .filter((r) => r.reportId && r.owners.length);
console.log(`catalog rows: ${catalog?.items?.length ?? 0} · with a user: tag: ${owned.length}`);

const plan = [];
const skipped = [];
for (const r of owned) {
  let row;
  try { row = dms(['raw', 'get', r.reportId]); } catch (e) { skipped.push([r, 'raw get failed']); continue; }
  if (!row?.id || row.id === 'no-access') { skipped.push([r, 'page not found']); continue; }
  if (row.type !== PAGE_TYPE) { skipped.push([r, `type ${row.type}`]); continue; }
  const before = parseJSON(row.data?.authPermissions, null);
  const current = before && !Array.isArray(before) ? before : {};
  const users = { ...(current.users || {}) };
  const added = r.owners.filter((id) => !(users[id] || []).includes('*'));
  if (!added.length) { skipped.push([r, 'already granted']); continue; }
  added.forEach((id) => { users[id] = ['*']; });
  plan.push({ ...r, pageId: row.id, slug: row.data?.url_slug, added, before: row.data?.authPermissions ?? null, after: { ...current, users } });
}

for (const p of plan) console.log(`  grant  ${p.pageId}  ${p.slug}  → user ${p.added.join(', ')}`);
for (const [r, why] of skipped) console.log(`  skip   ${r.reportId}  ${r.name ?? ''}  (${why})`);
console.log(`${plan.length} page(s) to grant · ${skipped.length} skipped`);

if (!APPLY) {
  console.log('DRY RUN — nothing written. Re-run with --apply to write.');
  process.exit(0);
}
if (!plan.length) process.exit(0);

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupDir = resolve(REPO, 'scratchpad/npmrds-sub/backups');
mkdirSync(backupDir, { recursive: true });
const backupFile = resolve(backupDir, `report_owner_grants.${stamp}.before.json`);
writeFileSync(backupFile, JSON.stringify(plan.map(({ pageId, slug, before }) => ({ pageId, slug, authPermissions: before })), null, 2));
console.log(`backup: ${backupFile}`);

let failed = 0;
for (const p of plan) {
  try {
    dms(['raw', 'update', String(p.pageId), '--data', JSON.stringify({ authPermissions: p.after })]);
    const check = parseJSON(dms(['raw', 'get', String(p.pageId)])?.data?.authPermissions, {});
    const ok = p.added.every((id) => (check?.users?.[id] || []).includes('*'));
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${p.pageId}  ${p.slug}`);
    if (!ok) failed += 1;
  } catch (e) {
    failed += 1;
    console.log(`  FAIL  ${p.pageId}  ${p.slug}  ${String(e.message).split('\n')[0]}`);
  }
}
console.log(failed ? `${failed} write(s) failed — restore from ${backupFile}` : 'all grants written');
process.exit(failed ? 1 : 0);
