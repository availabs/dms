// Control Room — SYNC script (client-custom, non-core; the create + refresh tool).
//
// ⚠ DRY RUN UNLESS --apply. Without it this prints the plan and writes NOTHING (banner at the
//   start and the end). With --apply every row it is about to edit or delete is backed up to
//   scratchpad/<app>-<type>/backups/ first (via lib/cr.mjs), then written.
// WRITES: sitemgmt_pages (inventory, counters, stage tuples; creates new pages; --prune deletes),
//   sitemgmt_tickets (hygiene + page_* denorms; --clear-tickets deletes), sitemgmt_stories
//   (--clear-stories deletes), and the three sources' schema config (additive).
// THIS IS THE SYNC — other QA tools leave derived state stale and their caller runs this once,
//   when all of its writes are done (qa-process.md § Keeping the control room in sync).
// AUTH: lib/cr.mjs — DMS_AUTH_TOKEN, else DMS_EMAIL/DMS_PASSWORD from the repo-root .env.
// HOME: src/themes/transportny/qa_skills/tools/ (promoted from scratchpad 2026-07-07 so the
// agent QA process — qa_skills/qa-process.md — can rely on it). Run from dms-template root.
// Parameterized by --app and a --patterns list. Pulls live pages from each content pattern,
// upserts them into the control room's `sitemgmt_pages` source (keyed by page_key), and keeps
// the QA-process columns coherent. The `sitemgmt_tickets` dataset is left in place (the tool's
// other half); pass --clear-tickets to empty it.
//
//   --reset         force EVERY page to the process-start stage "Proposed"
//                   (gates cleared, bug counts zeroed). Without it the script only refreshes
//                   inventory fields (name/route/build) and PRESERVES accumulated QA state.
//   --prune         delete page rows whose page_key is NOT in the synced patterns (mirror the
//                   inventory exactly to the configured patterns — drops stale/demo rows).
//   --clear-tickets delete all rows from sitemgmt_tickets (the dataset/source stays).
//   --clear-stories delete all rows from sitemgmt_stories (ground-up process reset; T1 re-proposes).
//   --no-design     skip the design-mockup ingest (by default each page's design-system mockup
//                   HTML is inlined into design_html so the control room's Design page can render it).
//   --apply         actually write (DRY by default — prints the plan and exits).
//
// Usage (from dms-template root):
//   node src/themes/transportny/qa_skills/tools/cr_sync.mjs --app npmrdsv5            # dry — read it
//   node src/themes/transportny/qa_skills/tools/cr_sync.mjs --app npmrdsv5 --apply
//
// CLI (dataset/page reads, schema edits) + falcor client (split-table row read/write/delete).
import { readFileSync, existsSync } from "node:fs";
import { connect, readRows as crReadRows, Writer, modeBanner, makeCli, cliJson, boardCounts, QaToolError } from "./lib/cr.mjs";

// ── args ──
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : def; };
// --app overrides DMS_APP (env / .env) for this run; lib/cr.mjs resolves the rest of the target
if (opt("app")) process.env.DMS_APP = opt("app");
// --patterns overrides the config; when omitted, the tracked patterns come from the
// `sitemgmt_patterns` internal dataset (add a row there + re-run sync to track a new pattern).
const PATTERNS_FLAG = (opt("patterns", process.env.PATTERNS || "")).split(",").map((s) => s.trim()).filter(Boolean);
const APPLY = flag("apply") || process.env.APPLY === "1";
const RESET = flag("reset") || process.env.RESET === "1";
const PRUNE = flag("prune") || process.env.PRUNE === "1";
const CLEAR_TICKETS = flag("clear-tickets") || process.env.CLEAR_TICKETS === "1";
const CLEAR_STORIES = flag("clear-stories") || process.env.CLEAR_STORIES === "1";
const DESIGN = !flag("no-design"); // ingest design-system mockup HTML into design_html by default
const ASOF = opt("asof", process.env.ASOF || new Date().toISOString().slice(0, 10));
let conn;
try { conn = await connect({ tool: "cr_sync", log: (m) => console.log(m) }); }
catch (e) { if (e instanceof QaToolError) { console.error(e.message); process.exit(1); } throw e; }
const { cfg, token, fc } = conn;
const APP = cfg.app;
const cli = makeCli(cfg, token);
const clean = (s) => JSON.stringify(cliJson(s));
const jget = (id) => cliJson(cli("raw", "get", String(id)));
console.log(modeBanner(APPLY, "cr_sync"));
// Every row write goes through this Writer: dry = plan only; --apply = back up the touched rows,
// then write. flush() runs after each step below so a later step's reads see the earlier writes
// (e.g. --reset's stage change must land before the stage-tuple reconcile reads it). No sync
// reminder — this IS the sync. Its own plan lines below replace the Writer's per-row printing.
const W = new Writer({ fc, app: cfg.app, type: cfg.type, tool: "cr_sync", apply: APPLY, remind: false, verbose: false, log: (m) => console.log(m) });

// ── the control-room sources for this app (resolved by name in lib/cr.mjs) ──
const asSrc = (d) => ({ ...d, source_id: d.sourceId, view_id: d.viewId });
const PAGES = asSrc(conn.ds.sitemgmt_pages);
const TICKETS = asSrc(conn.ds.sitemgmt_tickets);
const PATTERNS_CFG = asSrc(conn.ds.sitemgmt_patterns);
const STORIES_DS = asSrc(conn.ds.sitemgmt_stories);

// ── helpers ──
const readRows = (env, viewId, cols) => crReadRows(fc, { env, viewId }, cols);
function listPages(pattern) {
  // `--limit 1000`: the CLI defaults to 50 rows and npmrds_sub crossed 50 live pages on 2026-09-02,
  // which would have turned every enrolled slug past the cut into an ALLOWLIST MISS.
  const out = cli("page", "list", "--pattern", pattern, "--limit", "1000");
  const line = out.split("\n").find((l) => l.trim().startsWith("{") || l.trim().startsWith("["));
  return (line ? (JSON.parse(line).items || JSON.parse(line)) : []) || [];
}
const buildOf = (published) => (published && published !== "draft" ? "Published" : "Built (draft)");
const LABELS = { tsmo2: "TSMO", freightatlas2: "Freight Atlas", npmrds2: "NPMRDS", npmrdsv5: "NPMRDS" };
const labelOf = (p) => LABELS[p] || p.replace(/[_-]+/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());

// ── process-start fields (the QA workflow starts every page at "Proposed") ──
const PROPOSED = { stage: "Proposed", stage_order: 1, next_step: "Scope & accept the user stories",
  ai_reviewed: "", dev_ready: "", client_approved: "", open_bugs: 0, blockers: 0, majors: 0, rag: "amber" };

// 0) make sure sitemgmt_pages carries the workflow columns + 6-stage select options
function ensurePagesSchema() {
  const row = jget(PAGES.source_id), data = row.data;
  const config = typeof data.config === "string" ? JSON.parse(data.config || "{}") : (data.config || {});
  config.attributes = config.attributes || [];
  const byName = new Map(config.attributes.map((a) => [a.name, a]));
  const STAGE_OPTS = ["Proposed", "Design", "Implemented", "QA", "Dev Acceptance", "Client Acceptance"].map((v) => ({ label: v, value: v }));
  const want = [
    { name: "stage", display_name: "Stage", type: "select", options: STAGE_OPTS },
    { name: "stage_order", display_name: "Stage order", type: "integer" },
    { name: "next_step", display_name: "Next step", type: "text" },
    { name: "url", display_name: "Live URL", type: "text" },
    { name: "ai_reviewed", display_name: "AI Reviewed", type: "text" },
    { name: "dev_ready", display_name: "Dev Ready", type: "text" },
    { name: "client_approved", display_name: "Client Approved", type: "text" },
    { name: "design_file", display_name: "Design file", type: "text" },
    { name: "design_html", display_name: "Design HTML", type: "text" },
  ];
  let changed = false;
  for (const w of want) {
    const ex = byName.get(w.name);
    if (!ex) { config.attributes.push(w); changed = true; }
    else if (w.name === "stage" && JSON.stringify(ex.options) !== JSON.stringify(STAGE_OPTS)) { ex.options = STAGE_OPTS; changed = true; }
  }
  console.log(`SCHEMA sitemgmt_pages: ${changed ? "updated (workflow cols + 6-stage options)" : "already coherent"}`);
  if (changed) W.raw(`source-${PAGES.source_id}-sitemgmt_pages`, `update sitemgmt_pages schema config (source ${PAGES.source_id})`, row,
    () => cli("raw", "update", String(PAGES.source_id), "--data", JSON.stringify({ config: JSON.stringify(config) })));
}
ensurePagesSchema();

// 0a-pre) make sure sitemgmt_patterns DECLARES the include_slugs allowlist column.
// `readRows` fetches with `data->>'include_slugs'`, so the allowlist works whether or not the
// attribute is declared — but an undeclared key is invisible in the DMS forms UI, which means
// nobody but a script can maintain the allowlist. Declaring it is what makes default-deny
// enrolment an OWNER-EDITABLE control rather than a code change. Additive and idempotent: it
// only ever appends the one missing attribute, never edits or removes an existing one.
function ensurePatternsSchema() {
  const row = jget(PATTERNS_CFG.source_id), data = row.data;
  const config = typeof data.config === "string" ? JSON.parse(data.config || "{}") : (data.config || {});
  config.attributes = config.attributes || [];
  const has = config.attributes.some((a) => a.name === "include_slugs");
  if (!has) {
    config.attributes.push({
      name: "include_slugs",
      display_name: "Include slugs (allowlist)",
      type: "text",
      description: "Comma-separated page slugs to enrol. EMPTY = inventory every live page of this pattern (legacy behaviour). Non-empty = enrol ONLY these slugs.",
    });
  }
  console.log(`SCHEMA sitemgmt_patterns: ${!has ? "updated (added include_slugs)" : "already coherent"}`);
  if (!has) W.raw(`source-${PATTERNS_CFG.source_id}-sitemgmt_patterns`, `update sitemgmt_patterns schema config (source ${PATTERNS_CFG.source_id})`, row,
    () => cli("raw", "update", String(PATTERNS_CFG.source_id), "--data", JSON.stringify({ config: JSON.stringify(config) })));
}
ensurePatternsSchema();

// 0a) make sure sitemgmt_tickets carries the denormalized target-page columns (script-owned; the
// tickets table shows the friendly page name, and the ticket detail's target line / Details rail
// need the route + current stage — per the tickets/ticket mockups).
function ensureTicketsSchema() {
  const row = jget(TICKETS.source_id), data = row.data;
  const config = typeof data.config === "string" ? JSON.parse(data.config || "{}") : (data.config || {});
  config.attributes = config.attributes || [];
  const byName = new Map(config.attributes.map((a) => [a.name, a]));
  let changed = false;
  // 7-status vocabulary (2026-07-15, Alex): Triage / In progress / In review are the
  // agent-actionable open set; "Needs decision" parks tickets awaiting a human product/design
  // call (style or content changes), "Needs data" parks tickets requiring dataset/ETL work we
  // don't do automatically — both still count as OPEN in every counter, but the QA agent must
  // not pick them up. Resolved / Closed unchanged.
  const STATUS_OPTS = ["Triage", "In progress", "In review", "Needs decision", "Needs data", "Resolved", "Closed"]
    .map((v) => ({ label: v, value: v }));
  const want = [
    { name: "page_name", display_name: "Page", type: "text" },
    { name: "page_route", display_name: "Page route", type: "text" },
    { name: "page_stage", display_name: "Page stage", type: "text" },
    // surface (page_key prefix) — filter ops are exact-match only, so per-pattern ticket
    // queries (overview tickets bars) need it denormalized; LIKE on page_key isn't available.
    { name: "surface", display_name: "Surface", type: "text" },
    { name: "status", display_name: "Status", type: "select", options: STATUS_OPTS },
    // triage assessment: the agent's proposed fix / disposition, written during T3 assess
    { name: "suggested_solution", display_name: "Suggested solution", type: "textarea" },
    // ── tracking fields (2026-07-15, Alex: "add all the values you suggested") ──
    // kind of ask — orthogonal to the lifecycle status
    { name: "category", display_name: "Category", type: "select",
      options: ["bug", "style", "data", "content", "enhancement"].map((v) => ({ label: v, value: v })) },
    // what was actually done (written when a ticket is Resolved) + when
    { name: "resolution", display_name: "Resolution", type: "textarea" },
    { name: "resolved_date", display_name: "Resolved", type: "text" },
    // row id of the ticket this duplicates (dupes are kept + linked, not deleted)
    { name: "duplicate_of", display_name: "Duplicate of", type: "text" },
    { name: "effort", display_name: "Effort", type: "select",
      options: ["S", "M", "L"].map((v) => ({ label: v, value: v })) },
    // reporter/human confirmation that the fix landed ("agent says fixed" ≠ verified)
    { name: "verified", display_name: "Verified", type: "text" },
    { name: "verified_by", display_name: "Verified by", type: "text" },
    // screenshot / attachment URL (one image disambiguates most style reports)
    { name: "screenshot", display_name: "Screenshot", type: "text" },
  ];
  const added = [];
  for (const w of want) {
    const ex = byName.get(w.name);
    if (!ex) { config.attributes.push(w); added.push(w.name); changed = true; }
    else if (w.name === "status" && JSON.stringify(ex.options) !== JSON.stringify(STATUS_OPTS)) { ex.options = STATUS_OPTS; ex.type = "select"; added.push("status options"); changed = true; }
  }
  console.log(`SCHEMA sitemgmt_tickets: ${changed ? `updated (+${added.join(", +")})` : "already coherent"}`);
  if (changed) W.raw(`source-${TICKETS.source_id}-sitemgmt_tickets`, `update sitemgmt_tickets schema config (source ${TICKETS.source_id})`, row,
    () => cli("raw", "update", String(TICKETS.source_id), "--data", JSON.stringify({ config: JSON.stringify(config) })));
}
ensureTicketsSchema();
await W.flush();

// 0b) resolve the tracked patterns — from the sitemgmt_patterns config dataset by default, or
// from --patterns when given. Each entry carries its own surface + label (single source of truth).
//
// subdomain/base_url are READ FROM THE PATTERN ROWS themselves (per Alex 2026-07-14: "they
// really should read from the pattern themselves") — the DMS pattern row's data.subdomain/
// data.base_url are what actually route the site, so links composed from them can't drift.
// A NON-EMPTY subdomain/base_url on the sitemgmt_patterns config row acts as an EXPLICIT
// OVERRIDE (logged loudly). A pattern subdomain of "*" (wildcard) yields path-only links.
const patternRowFields = (() => {
  const list = JSON.parse(clean(cli("pattern", "list")));
  const items = list.items || list || [];
  return (name) => {
    const row = items.find((p) => (p.data?.name || p.name) === name);
    const dd = row?.data || row || {};
    const sd = dd.subdomain && dd.subdomain !== "*" ? dd.subdomain : "";
    return { subdomain: sd, base_url: dd.base_url || "/" };
  };
})();
const withPatternFields = (entry, cfgSubdomain = "", cfgBase = "") => {
  const fromPattern = patternRowFields(entry.pattern);
  const subdomain = cfgSubdomain || fromPattern.subdomain;
  const base_url = cfgBase || fromPattern.base_url;
  if (cfgSubdomain && cfgSubdomain !== fromPattern.subdomain)
    console.log(`  OVERRIDE ${entry.pattern}: config subdomain '${cfgSubdomain}' (pattern row says '${fromPattern.subdomain || "*"}') — blank the config column to follow the pattern`);
  return { ...entry, subdomain, base_url };
};
let surfaces;
if (PATTERNS_FLAG.length) {
  surfaces = PATTERNS_FLAG.map((p) => withPatternFields({ pattern: p, surface: p, surface_label: labelOf(p) }));
} else {
  const cfg = await readRows(PATTERNS_CFG.env, PATTERNS_CFG.view_id, ["pattern", "surface", "surface_label", "subdomain", "base_url", "sort_order", "enabled", "include_slugs"]);
  surfaces = cfg.filter((r) => r.enabled === "yes").sort((a, b) => (+a.sort_order || 0) - (+b.sort_order || 0))
    .map((r) => withPatternFields({ pattern: r.pattern, surface: r.surface || r.pattern, surface_label: r.surface_label || labelOf(r.pattern), include_slugs: r.include_slugs || "" }, r.subdomain || "", r.base_url === "/" ? "" : (r.base_url || "")));
}
// compose the live-page URL: //<subdomain>.<host-suffix><base_url><slug>, protocol-relative.
// The patterns are multi-tenant — subdomain is a host label (tsmo2, freightatlas, npmrds2), so it
// needs the shared host suffix appended. The URL is STORED DATA, so it can't follow the viewing
// host — we hardcode the deployed dev domain (devtny.org, per Alex 2026-07-08) rather than a
// localhost suffix that breaks everywhere but a local dev box. --host-suffix / HOST_SUFFIX override
// (e.g. --host-suffix localhost:5173 for a purely local loop).
const HOST_SUFFIX = opt("host-suffix", process.env.HOST_SUFFIX || "devtny.org");
const pageUrl = (sd, base, slug) => { const path = "/" + `${base || "/"}/${slug}`.replace(/\/+/g, "/").replace(/^\//, ""); return sd ? `//${sd}.${HOST_SUFFIX}${path}` : path; };
console.log(`app=${APP}  patterns=[${surfaces.map((s) => s.pattern).join(", ")}]${PATTERNS_FLAG.length ? " (--patterns)" : " (from sitemgmt_patterns config)"}  ${APPLY ? "APPLY" : "DRY"}${RESET ? " RESET" : ""}${PRUNE ? " PRUNE" : ""}${CLEAR_TICKETS ? " CLEAR-TICKETS" : ""}${CLEAR_STORIES ? " CLEAR-STORIES" : ""}`);

// ── design-system mockup ingest ──
// Each tracked page pulls its converged design-system mockup HTML into design_html so the control
// room's Design page can render it (via the design_frame columnType, in a sandboxed iframe). We
// INLINE _shared.css and STRIP the dev-only ds-nav widget; the Tailwind + Google-Fonts CDN tags are
// kept (they load inside the iframe). Filenames are mostly conventional — a small override map covers
// the irregular slugs. Add a KEY_FILE_OVERRIDE entry when a new page's file doesn't match the rule.
const PAGES_DIR = "src/themes/transportny/TransportNY Design System/dms_design_system_v2/pages";
const SURFACE_PREFIX = { tsmo2: "tsmo-", freightatlas2: "freight-atlas-", npmrds: "npmrds-" };

// The platform_docs mockups do NOT follow the flat SURFACE_PREFIX rule, in three ways, so the
// prefix rule resolves NONE of them (added 2026-09-21 when the docs surface was enrolled):
//   1. they live in their own `pages/docs/` SUBDIRECTORY, not the flat pages dir;
//   2. they encode slug nesting with `--` and KEEP the slug's underscores — slug
//      `admin/users_and_permissions` is `docs/admin--users_and_permissions.html`, where the
//      prefix rule would have asked for `docs-admin/users-and-permissions.html`;
//   3. they carry their own stylesheet and nav widget (`_docs.css`, `_docs-nav.js`) and link
//      the shared stylesheet RELATIVELY as `../_shared.css` — see ingestDesign for both.
// A surface listed here resolves by subdirectory instead; the returned path stays relative to
// PAGES_DIR so every existsSync/readFileSync below is unchanged.
const SURFACE_SUBDIR = { docs: "docs" };
const KEY_FILE_OVERRIDE = {
  // the platform front door — its mockup is the unprefixed landing.html
  "landing:landing": "landing.html",
  // the docs front door — slug `home`, but its mockup is the section's index.html
  "docs:home": "docs/index.html",
  "tsmo2:corridor_view": "tsmo-corridor.html",
  // ── npmrds (pattern npmrds_sub) ──────────────────────────────────────────────
  // The `npmrds-` prefix rule already resolves the two enrolled slugs by convention:
  //   macro → npmrds-macro.html · home → npmrds-home.html
  // The entries below are DOCUMENTATION FOR LATER ROUNDS — they resolve nothing while
  // their slugs are absent from that pattern row's `include_slugs` allowlist, and they
  // exist so the next person enrolling one of these pages doesn't have to re-derive the
  // mapping from the mockup folder.
  "npmrds:route_comparison": "route-comparison.html",
  "npmrds:map_21": "map-21.html",
  "npmrds:lottr": "map-21-lottr.html",
  // The REPORTS OVERVIEW — the `npmrds_sub` nav's Reports item, page 2188366 — was enrolled
  // 2026-09-02 as `converted_reports` (npmrds-reports-page-rev3.md, Phase 5) and the owner
  // renamed its slug to `reports` the same afternoon (rename-converted-reports-url-to-reports.md),
  // which the `npmrds-` prefix rule resolves by convention (reports → npmrds-reports.html), so
  // the `"npmrds:converted_reports"` override that briefly lived here resolved nothing and is
  // gone. The old child 2208581 `converted_reports/reports` (the AVAIL-curated template grid /
  // v0.1 landing page) once held the mapping; it was a different surface with no mockup of its
  // own and was destroyed the same day — two pages must never claim one mockup anyway.
  // The hub's two companions, enrolled 2026-09-21 (Alex, "add back the reports page and the all
  // reports page"): `reports/list` (page 2217965 "All Reports") needs an override because the
  // prefix rule turns its slash into a path (`npmrds-reports/list.html`); the TEMPLATE_PAGES row
  // `npmrds:report` needs none — `npmrds-` + `report` already resolves npmrds-report.html.
  "npmrds:reports/list": "npmrds-reports-list.html",
  // the live page moved /about → /about_the_plan (ticket #107); the mockup kept its old name
  "freightatlas2:about_the_plan": "freight-atlas-about.html",
  "freightatlas2:maps_gallery": "freight-atlas-gallery.html",
  "freightatlas2:freight_atlas": "freight-atlas-map.html",
  "freightatlas2:data_downloads": "freight-atlas-data.html",
  "npmrds2:map_21": "map-21.html",
  "npmrds2:map_21_system_performance": "map-21-system-performance.html",
};
const SHARED_CSS = DESIGN && existsSync(`${PAGES_DIR}/_shared.css`) ? readFileSync(`${PAGES_DIR}/_shared.css`, "utf8") : "";
// The docs mockups layer their own stylesheet ON TOP of the shared one, so both get inlined.
const DOCS_CSS = DESIGN && existsSync(`${PAGES_DIR}/docs/_docs.css`) ? readFileSync(`${PAGES_DIR}/docs/_docs.css`, "utf8") : "";
const resolveDesignFile = (surface, slug, page_key) => {
  if (KEY_FILE_OVERRIDE[page_key]) return KEY_FILE_OVERRIDE[page_key];
  const subdir = SURFACE_SUBDIR[surface];
  // Underscores are KEPT here, unlike the prefix rule below — the docs mockups are named after
  // the slug verbatim, with `/` written as `--`.
  if (subdir) return `${subdir}/${slug.replace(/\//g, "--")}.html`;
  const prefix = SURFACE_PREFIX[surface];
  return prefix ? `${prefix}${slug.replace(/_v\d+$/, "").replace(/_/g, "-")}.html` : "";
};
function ingestDesign(surface, slug, page_key) {
  const file = resolveDesignFile(surface, slug, page_key);
  if (!file || !existsSync(`${PAGES_DIR}/${file}`)) return { design_file: "", design_html: "" };
  let html = readFileSync(`${PAGES_DIR}/${file}`, "utf8");
  // The flat pages link `_shared.css` bare; pages/docs links it as `../_shared.css`. Allowing a
  // leading path keeps both working — the bare-filename pattern silently missed the docs ones,
  // which rendered the Design iframe unstyled rather than failing loudly.
  html = html.replace(/<link\b[^>]*href=["'][^"']*_shared\.css["'][^>]*>/i, SHARED_CSS ? `<style>\n${SHARED_CSS}\n</style>` : "");
  html = html.replace(/<link\b[^>]*href=["'][^"']*_docs\.css["'][^>]*>/i, DOCS_CSS ? `<style>\n${DOCS_CSS}\n</style>` : "");
  // Two dev-only nav widgets, and NEITHER pattern matches the other: `_docs-nav.js` does not
  // contain the substring `ds-nav.js` (it reads `..._do|cs-nav.js`), so it needs its own strip.
  html = html.replace(/<script\b[^>]*src=["'][^"']*ds-nav\.js["'][^>]*>\s*<\/script>/i, "");
  html = html.replace(/<script\b[^>]*src=["'][^"']*_docs-nav\.js["'][^>]*>\s*<\/script>/i, "");
  // INLINE sibling local scripts. design_html renders in a srcDoc iframe with no base URL, so a
  // relative <script src="x.js"> 404s silently and the mockup renders as an empty shell — which is
  // how npmrds-report.html (its 130KB npmrds-report.js draws every chart) reached the Design tab
  // when the single-report template row was enrolled 2026-09-21. CDN tags are left alone.
  //
  // MERGE RESOLUTION 2026-09-22: c08dacc committed this hunk and the `_docs-nav.js` strip above as
  // an unresolved conflict, which made this whole module fail to parse — cr_sync, and with it the
  // QA process's T0 step, could not run at all. Both sides are kept because they do different
  // things, and the strip MUST stay ABOVE this inliner: `_docs-nav.js` is itself a sibling local
  // script, so inlining first would embed the dev-only nav widget into every docs mockup instead
  // of removing it.
  html = html.replace(/<script\b[^>]*src=["']([^"':/][^"':]*\.js)["'][^>]*>\s*<\/script>/gi, (tag, src) =>
    existsSync(`${PAGES_DIR}/${src}`) ? `<script>\n${readFileSync(`${PAGES_DIR}/${src}`, "utf8")}\n</script>` : tag);
  return { design_file: file, design_html: html };
}

// 1) live content pages → desired inventory rows
//
// ── include_slugs: EXPLICIT, DEFAULT-DENY ENROLMENT (Alex 2026-08-12) ──────────────────
// "I don't want to automatically add pages to the QA — only pages we specifically ask for."
// A pattern row may carry a comma-separated `include_slugs` allowlist. When it is NON-EMPTY,
// ONLY those slugs produce inventory rows for that surface; when it is EMPTY (or the column
// is absent, which is how it reads for every pre-existing row) behaviour is byte-identical
// to before — `allow` is null and short-circuits before the `&&`, so tsmo2 / landing /
// 2175436 / npmrds2 keep inventorying every live page exactly as they did.
//
// This exists because `npmrds_sub` holds dozens of live pages, most of them `reports/*`
// (renamed 2026-09-02 from `converted_reports/*`) saved reports that must NOT enter the QA
// pipeline one by one — see TEMPLATE_PAGES below for how they are tracked instead. Excluded
// slugs are collected so that
// (a) the run prints what it skipped, and (b)
// `--prune` cannot delete a page row merely because the allowlist stopped enumerating it —
// see the `allowExcluded` guard at the prune step.
//
// ── DISPLAY-NAME OVERRIDES: what the control room calls a page ────────────────────────
// A page row's `name` is re-read from the LIVE page title on EVERY sync, so renaming a row in the
// control room (or patching the dataset directly) is reverted on the next `--apply`. This map is
// the durable way to give a page a control-room name that differs from its site title, WITHOUT
// touching the live page — the site's own nav keeps the title its visitors see.
//
// `npmrds:reports` is the reports LANDING page (the template catalog at /npmrds/reports), which
// sits beside `npmrds:reports/list` ("All Reports") and the `npmrds:report` template row. Three
// report-ish rows called "Reports", "All Reports" and "Report (single)" are easy to mistake for
// one another in the NPMRDS card, so the landing page says so (Ryan, 2026-09-22).
// ── RETIRED TICKET KEYS → their successor ─────────────────────────────────────────────
// See the re-key step in the ticket-hygiene loop for why this exists. `npmrds:reports/_individual`
// was the hand-made bucket row for the ~64 saved reports; it is superseded by the declared
// TEMPLATE_PAGES row `npmrds:report` (2026-09-22), which is `--prune`-immune and gets design
// ingest. The widget now buckets straight to `report`, so this only catches tickets filed from a
// pre-deploy or cached bundle.
const TICKET_KEY_REMAP = {
  "npmrds:reports/_individual": "npmrds:report",
};
const NAME_OVERRIDE = {
  "npmrds:reports": "Reports Landing",
};
// ── TEMPLATE ROWS: one QA row standing in for a whole family of live pages ────────────
// (Alex 2026-09-21: "I want in QA for them to all refer to one template".) The ~65 pages under
// `npmrds_sub`'s `reports/*` are saved instances of ONE report template — same sections, different
// saved state — so QA tracks the template once instead of enrolling 65 near-identical pages. A
// template row is NOT enrolled through `include_slugs`; it is declared here, and it then behaves
// like any other inventory row (design ingest, counters, stage machine, `--prune` immunity) except
// that its name and route are AUTHORED rather than read off a live page. `exemplar` is the live
// page its control-room link opens and whose published state its `build` follows; `family` is the
// slug prefix the row stands for, reported per run so the count stays honest.
const TEMPLATE_PAGES = [
  { surface: "npmrds", key: "report", name: "Report (single)", route: "/reports/<report>",
    family: "reports/", exemplar: "reports/claude_save_as_frozen_static" },
];
const desired = [];
const allowExcluded = new Set();
for (const { pattern, surface, surface_label, subdomain, base_url, include_slugs } of surfaces) {
  const allowList = String(include_slugs || "").split(",").map((s) => s.trim()).filter(Boolean);
  const allow = allowList.length ? new Set(allowList) : null;
  const pages = listPages(pattern);
  let skipped = 0;
  for (const p of pages) {
    const slug = p.url_slug || p.data?.url_slug; if (!slug) continue;
    if (allow && !allow.has(slug)) { allowExcluded.add(`${surface}:${slug}`); skipped++; continue; }
    const page_key = `${surface}:${slug}`;
    desired.push({ page_key, surface, surface_label,
      name: NAME_OVERRIDE[page_key] || p.title || p.data?.title || slug, route: `/${slug}`, url: pageUrl(subdomain, base_url, slug),
      build: buildOf(p.published ?? p.data?.published),
      ...(DESIGN ? ingestDesign(surface, slug, page_key) : {}) });
  }
  if (allow) {
    const found = new Set(desired.filter((d) => d.surface === surface).map((d) => d.route.slice(1)));
    const missing = allowList.filter((s) => !found.has(s));
    console.log(`  ALLOWLIST ${pattern} → surface '${surface}': ${allowList.length} slug(s) asked for [${allowList.join(", ")}], ${found.size} matched, ${skipped} live page(s) skipped`);
    if (missing.length)
      console.log(`  ⚠ ALLOWLIST MISS ${surface}: [${missing.join(", ")}] not found among the ${pages.length} pages returned` +
        (pages.length >= 50 ? " — `dms page list` defaults to --limit 50, so the list may be TRUNCATED" : " (no such live page yet — it enrolls on the sync after it is created)"));
  }
  // INDEX TIE (read-only). A bare pattern URL resolves "the root page" twice: the server's searchOne
  // (`index='0'` AND no parent, LIMIT 1, no ORDER BY) and the client's defaultSort pick. With several
  // top-level pages at index '0' they can disagree, and the rendered page loses the attributes only
  // the server fetch carries — `/tsmo`'s year selector did nothing on 2026-09-24 (its `filters` were
  // never loaded), `/sitemgmt/edit` showed the wrong Publish state on 2026-09-23. Builders that create
  // pages pass `nextPageIndex` (lib/page_index.mjs); this catches rows created before that, or by hand.
  const roots = pages.filter((p) => !(p.data?.parent ?? p.parent) && String(p.data?.index ?? p.index ?? "") === "0");
  if (roots.length > 1)
    console.log(`  ⚠ INDEX TIE ${pattern}: ${roots.length} top-level pages at index '0' [${roots.map((p) => p.url_slug || p.data?.url_slug).join(", ")}]` +
      ` — the bare pattern URL can render one page with another's row. Give exactly one of them index '0' (see traversing-dms-pages.md).`);
  // template rows last: they are authored, not live, so they must not colour the allowlist tally
  for (const t of TEMPLATE_PAGES.filter((t) => t.surface === surface)) {
    const page_key = `${surface}:${t.key}`;
    // A template key is AUTHORED, so nothing stops it colliding with a live page's slug. Today
    // `npmrds:report` is safe twice over — no live page has the slug `report`, and `report` is not
    // in npmrds_sub's include_slugs — but adding it to the allowlist later would enrol the live
    // page AND this row under one key, giving two `desired` entries and two conflicting UPDATE
    // plans for the same row. Fail loudly instead of writing whichever lands last.
    if (desired.some((d) => d.page_key === page_key)) {
      console.log(`  ⚠ TEMPLATE ${page_key}: COLLIDES with an enrolled live page of the same slug — template row SKIPPED. Rename the template key or drop the slug from include_slugs.`);
      continue;
    }
    const slugOf = (p) => p.url_slug || p.data?.url_slug || "";
    const ex = pages.find((p) => slugOf(p) === t.exemplar);
    // family members = every live page under the prefix EXCEPT the ones enrolled in their own
    // right (the hub `reports` doesn't match `reports/`; `reports/list` does, and is enrolled)
    const members = pages.filter((p) => slugOf(p).startsWith(t.family) && !(allow && allow.has(slugOf(p))));
    if (!ex) console.log(`  ⚠ TEMPLATE ${page_key}: exemplar '${t.exemplar}' is not a live page — the row is still written, but its link will 404`);
    desired.push({ page_key, surface, surface_label, name: t.name, route: t.route,
      url: pageUrl(subdomain, base_url, ex ? t.exemplar : t.family),
      build: buildOf(ex?.published ?? ex?.data?.published),
      ...(DESIGN ? ingestDesign(surface, t.key, page_key) : {}) });
    console.log(`  TEMPLATE ${page_key} → stands for ${surface}:/${t.family}* (${members.length} live instance(s); link opens ${t.exemplar})`);
  }
}
console.log(`live pages across ${surfaces.length} pattern(s): ${desired.length}`);
// ⚠ A pattern that lists ZERO live pages is an EXPIRED/ABSENT TOKEN, not an empty site (the CLI
// returns an empty list rather than an error for an auth-gated pattern; measured 2026-09-03 when
// a 6h-old token quietly turned every npmrds row into "not in live patterns"). With --prune that
// would delete the whole inventory. Refuse unless the caller says the pattern is really empty.
{
  const empty = surfaces.filter((s) => !listPages(s.pattern).length).map((s) => s.pattern);
  if (empty.length && !flag("allow-empty-pattern")) {
    console.error(`\nREFUSING: pattern(s) [${empty.join(", ")}] returned 0 live pages — almost certainly an expired` +
      ` or wrong-account token (unset DMS_AUTH_TOKEN so lib/cr.mjs logs in from .env, or re-mint it). Pass --allow-empty-pattern if a` +
      ` tracked pattern really has no pages.\n`);
    process.exit(1);
  }
}
if (DESIGN) console.log(`design mockups ingested: ${desired.filter((d) => d.design_html).length}/${desired.length}` +
  ` (missing: ${desired.filter((d) => !d.design_html).map((d) => d.page_key).join(", ") || "none"})`);

// 2) existing sitemgmt_pages
const existing = await readRows(PAGES.env, PAGES.view_id, ["id", "page_key", "qa", "data", "owner", "build", "name", "stage", "route"]);
const byKey = new Map(existing.map((r) => [r.page_key, r]));

let updates = 0, creates = 0; const plan = [];
for (const d of desired) {
  const ex = byKey.get(d.page_key);
  if (ex) {
    // always refresh inventory fields; reset process state only when --reset
    const patch = { surface: d.surface, surface_label: d.surface_label, name: d.name, route: d.route, url: d.url, build: d.build, updated: ASOF };
    if (RESET) Object.assign(patch, PROPOSED);
    if (DESIGN) { patch.design_file = d.design_file; patch.design_html = d.design_html; }
    plan.push(`UPDATE ${d.page_key.padEnd(30)} build:${d.build}${RESET ? "  → Proposed" : `  (stage kept: ${ex.stage || "—"})`}`);
    W.edit(PAGES, ex.id, patch, d.page_key);
    updates++;
  } else {
    const row = { page_key: d.page_key, surface: d.surface, surface_label: d.surface_label, name: d.name, route: d.route, url: d.url,
      build: d.build, qa: "Needs QA", data: "Mock", owner: "—", updated: ASOF, ...PROPOSED,
      ...(DESIGN ? { design_file: d.design_file, design_html: d.design_html } : {}) };
    plan.push(`CREATE ${d.page_key.padEnd(30)} build:${d.build}  → Proposed`);
    W.create(PAGES, row, d.page_key);
    creates++;
  }
}
console.log("\n" + plan.join("\n"));
await W.flush();
// A row excluded by an `include_slugs` allowlist is NOT stale — the page is still live, we
// just stopped enrolling it. Keeping it out of `unmatched` is what stops `--prune` from
// deleting (and thereby orphaning its tickets) the moment someone narrows an allowlist.
const unmatched = existing.filter(
  (r) => !desired.find((d) => d.page_key === r.page_key) && !allowExcluded.has(r.page_key)
);
const heldByAllowlist = existing.filter((r) => allowExcluded.has(r.page_key));
console.log(`\nUPDATE ${updates} | CREATE ${creates} | existing rows not in live patterns: ${unmatched.map((r) => r.page_key).join(", ") || "none"}`);
if (heldByAllowlist.length)
  console.log(`held by allowlist (live but not enrolled — NOT pruned): ${heldByAllowlist.map((r) => r.page_key).join(", ")}`);

// 2b) optionally prune stale rows (mirror inventory exactly to the synced patterns)
if (PRUNE && unmatched.length) {
  console.log(`\nPRUNE: ${unmatched.length} stale page row(s) to delete`);
  W.remove(PAGES, unmatched.map((r) => r.id), "prune");
  await W.flush();
  if (APPLY) console.log(`deleted ${unmatched.length} stale page rows`);
}

// 3) optionally clear all tickets (dataset/source stays)
if (CLEAR_TICKETS) {
  const trows = await readRows(TICKETS.env, TICKETS.view_id, ["id"]);
  console.log(`\nCLEAR-TICKETS: ${trows.length} ticket row(s) to delete`);
  W.remove(TICKETS, trows.map((r) => r.id), "clear-tickets");
  await W.flush();
  if (APPLY && trows.length) console.log(`deleted ${trows.length} ticket rows`);
}

// 3b) optionally clear all stories (dataset/source stays) — a ground-up process reset:
// T1 (qa-scope-stories) re-proposes them fresh.
if (CLEAR_STORIES) {
  const STORIES = STORIES_DS;
  const srows = await readRows(STORIES.env, STORIES.view_id, ["id"]);
  console.log(`\nCLEAR-STORIES: ${srows.length} story row(s) to delete`);
  W.remove(STORIES, srows.map((r) => r.id), "clear-stories");
  await W.flush();
  if (APPLY && srows.length) console.log(`deleted ${srows.length} story rows`);
}

// 4) ticket hygiene + target-page denormalize. (a) HEAL form-created tickets (the Page-QA
// add-ticket modal writes only the authored fields): default status to Triage, stamp
// opened/updated with ASOF. NO ticket_id healing (removed 2026-07-15): ticket identity is the
// DMS ROW ID — links/filters key on it and displays fall back to it — and re-numbering a ticket
// after someone has referenced its displayed # would silently rename it. (b) denormalize
// page_key → name/route/stage (name+route fresh from the live pages; stage from sitemgmt_pages
// process state). Idempotent.
if (!CLEAR_TICKETS) {
  const infoOf = new Map(existing.map((r) => [r.page_key, { name: r.name, route: r.route, stage: r.stage }]));
  for (const d of desired) {
    const prev = infoOf.get(d.page_key) || {};
    infoOf.set(d.page_key, { ...prev, name: d.name, route: d.route, ...(RESET ? { stage: "Proposed" } : {}) });
  }
  const trows = await readRows(TICKETS.env, TICKETS.view_id,
    ["id", "ticket_id", "status", "severity", "opened", "updated", "page_key", "page_name", "page_route", "page_stage", "surface"]);
  const patches = [];
  for (const t of trows) {
    const patch = {};
    if (!t.status) { patch.status = "Triage"; t.status = "Triage"; } // heal in-memory too — counters below use it
    if (!t.opened) patch.opened = ASOF;
    if (!t.updated) patch.updated = ASOF;
    // RE-KEY retired page_keys onto their successor, before anything reads the key below.
    // A ticket's page_key is stamped by the DEPLOYED widget (`themes/transportny/ticketRow.js`),
    // so the moment a key is retired every browser still running the old bundle keeps filing
    // against it — and a key with no page row is an ORPHAN, invisible to the board, the counters
    // and T5. This heals those on the next sync instead of stranding them until someone notices.
    // Retire an entry once the widget change has been deployed AND no ticket carries the old key.
    if (t.page_key && TICKET_KEY_REMAP[t.page_key]) {
      patch.page_key = TICKET_KEY_REMAP[t.page_key];
      t.page_key = patch.page_key; // heal in-memory: denorm + counters below must see the new key
    }
    const i = t.page_key && infoOf.get(t.page_key);
    if (i && ((i.name || "") !== (t.page_name || "") || (i.route || "") !== (t.page_route || "") || (i.stage || "") !== (t.page_stage || ""))) {
      patch.page_name = i.name || ""; patch.page_route = i.route || ""; patch.page_stage = i.stage || "";
    }
    const surface = (t.page_key || "").split(":")[0];
    if (surface && (t.surface || "") !== surface) patch.surface = surface;
    if (Object.keys(patch).length) patches.push({ id: t.id, page_key: t.page_key, patch });
  }
  console.log(`\nTICKET hygiene+denormalize: ${trows.length} ticket(s), ${patches.length} to patch` +
    (patches.length ? ` (${patches.map((p) => `#${p.id}`).join(", ")})` : ""));

  // ORPHAN REPORT (read-only). A ticket whose page_key matches no sitemgmt_pages row is invisible
  // everywhere that matters: it is absent from the page board, uncounted in open_bugs/blockers,
  // and can never trigger T5 re-entry. Nothing used to say so, which is how 14 npmrds tickets sat
  // unreachable for three weeks.
  //
  // The page_key is usually RIGHT and the inventory has moved underneath it — a page renamed,
  // retired, or never enrolled (its slug is not in the pattern's include_slugs). So this is not a
  // "bad ticket" list; it is the staleness the URL cannot know about, which is exactly the part
  // worth printing rather than inferring later from a ticket's prose.
  const orphans = trows.filter((t) => t.page_key && !infoOf.has(t.page_key));
  const unattributed = trows.filter((t) => !t.page_key);
  if (orphans.length || unattributed.length) {
    console.log(`\nORPHANED tickets (not captured underneath a page in the control room): ${orphans.length} with a page_key matching no page row` +
      `, ${unattributed.length} with no page_key at all`);
    const byKey = new Map();
    for (const t of orphans) byKey.set(t.page_key, (byKey.get(t.page_key) || 0) + 1);
    for (const [k, n] of [...byKey].sort((a, b) => b[1] - a[1])) {
      const ids = orphans.filter((t) => t.page_key === k).map((t) => `#${t.id}`).join(", ");
      console.log(`  ${String(n).padStart(3)}  ${k}  (${ids})`);
    }
    if (unattributed.length) console.log(`  ${String(unattributed.length).padStart(3)}  (none)  (${unattributed.map((t) => `#${t.id}`).join(", ")})`);
  } else {
    console.log("\nORPHANED tickets: none — every ticket points at a tracked page.");
  }
  for (const p of patches) W.edit(TICKETS, p.id, p.patch, "hygiene");
  await W.flush();

  // 5) recompute per-page ticket COUNTERS onto sitemgmt_pages (open_bugs / blockers / majors +
  // the rag rollup) — the overview's "Open" column and the QA-process orchestrator read these.
  // open = all five open statuses, parked Needs decision / Needs data included (they count on the
  // board even though the agent doesn't work them). The rule lives in lib/cr.mjs `boardCounts`,
  // shared with `qa_state.mjs tickets`'s stale-board check. Idempotent: patch only rows that differ.
  const byPage = new Map();
  for (const t of trows) {
    if (!t.page_key) continue;
    if (!byPage.has(t.page_key)) byPage.set(t.page_key, []);
    byPage.get(t.page_key).push(t);
  }
  // + STAGE-TUPLE RECONCILE: the QA page's editable stage pill (liveEdit) writes ONLY `stage`,
  // leaving stage_order/next_step stale. Reconcile them from the canonical 6-stage model here.
  const STAGE_TUPLE = {
    "Proposed": [1, "Scope & accept the user stories"], "Design": [2, "Review & approve the design mockup"],
    "Implemented": [3, "Run QA"], "QA": [4, "Resolve QA tickets, then dev sign-off"],
    "Dev Acceptance": [5, "Send to client for acceptance"], "Client Acceptance": [6, "Done (reopens on new features)"],
  };
  const prows = await readRows(PAGES.env, PAGES.view_id, ["id", "page_key", "open_bugs", "blockers", "majors", "rag", "stage", "stage_order", "next_step"]);
  const cpatches = [];
  for (const p of prows) {
    const c = boardCounts(byPage.get(p.page_key) || []);
    const rag = c.rag;
    const patch = {};
    if ((+p.open_bugs || 0) !== c.open || (+p.blockers || 0) !== c.blockers || (+p.majors || 0) !== c.majors || (p.rag || "") !== rag) {
      Object.assign(patch, { open_bugs: c.open, blockers: c.blockers, majors: c.majors, rag });
    }
    const tuple = STAGE_TUPLE[p.stage];
    if (tuple && ((+p.stage_order || 0) !== tuple[0] || (p.next_step || "") !== tuple[1])) {
      Object.assign(patch, { stage_order: tuple[0], next_step: tuple[1] });
    }
    if (Object.keys(patch).length) cpatches.push({ id: p.id, page_key: p.page_key, patch });
  }
  console.log(`PAGE counters: ${prows.length} page(s), ${cpatches.length} to patch` +
    (cpatches.length ? ` (${cpatches.map((p) => `${p.page_key}→${Object.keys(p.patch).join("+")}`).join(", ")})` : ""));
  for (const p of cpatches) W.edit(PAGES, p.id, p.patch, "counters");
  await W.flush();
}

W.finish();
if (APPLY) console.log("sync complete.");
