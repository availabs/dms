#!/usr/bin/env node
/**
 * County Prioritization (actions pattern 2265530, page 2333807, slug actions_workspace):
 * add the Prioritization Guide modal designed in
 * src/themes/mny/design/pages/county-actions/workspace.html (#guideModal).
 * Task: planning/mitigateny/tasks/current/county-prioritization-guidance-modal-live-build.md
 *
 * Why a patch and not scratchpad/mitigat-ny-prod-prod/build_worklists.mjs: that builder is
 * STALE. The live sections were rebound to Actions Cleaned 13526 (2026-09-14/29) and the
 * owner added geoid_juris filters on 2026-10-14. A rebuild would revert both. Owner
 * decision 2026-10-14: additive patch, other sections untouched.
 *
 * DRAFT-only writes (nothing is published):
 *   1. draft_section_groups: + an isModal group (modalParamKey 'guide', size 4xl, theme 'modal')
 *   2. header 2448133: size '2' → '2/3' (its lexical is untouched)
 *   3. NEW 'guide-cta' lexical (1/3, right of the header): a pillWhite setParam button
 *   4. tier strip 2448134: the rules-lede cell opens the guide too. It gets a click_publish
 *      provider plus a "How to choose a tier ›" subline (subValueCol). Read-modify-write of the
 *      CURRENT draft, so the owner's 2026-10-14 edits are kept.
 *   5. NEW 4 lexical sections in the modal group: head, purpose, considerations, tiers.
 *      The text is the client's Quick Guide verbatim
 *      (references/actions/County Action Prioritization - Quick Guide.docx).
 * The other four draft sections (2448135-2448138) and every page field except
 * draft_section_groups / draft_sections / has_changes are asserted unchanged.
 *
 * Idempotent: the new sections carry fixed trackingIds. A re-run UPDATES them in place
 * (no orphans), and skips the header/tier edits if they're already applied.
 *
 * Needs these mny theme additions (src/themes/mny/theme.js). They render only once that
 * theme is deployed:
 *   lexical styles 'Reference Table' + 'Reference Callout', pages.sectionGroup style
 *   'modal', dataCard token 'statCardLink'.
 *
 * usage:
 *   DMS_HOST=https://dmsserver.availabs.org DMS_APP=mitigat-ny-prod DMS_TYPE=prod \
 *   DMS_AUTH_TOKEN=… node src/themes/mny/scripts/patch_county_prioritization_guide.mjs [--apply]
 * Dry run by default.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const DMS = path.join(ROOT, 'src/dms/packages/dms-cli/bin/dms.js');
const SCRATCH = path.join(ROOT, 'scratchpad/mitigat-ny-prod-prod');
const APPLY = process.argv.includes('--apply');

const APP = 'mitigat-ny-prod';
const PATTERN_ID = '2265530';
const PAGE_ID = '2333807';
const HEADER_ID = '2448133';
const TIER_ID = '2448134';
const UNTOUCHED = ['2448135', '2448136', '2448137', '2448138'];
const BASE_DRAFTS = [HEADER_ID, TIER_ID, ...UNTOUCHED];
const MODAL_KEY = 'guide';

const dms = (...args) => execFileSync(process.execPath, [DMS, ...args],
  { encoding: 'utf8', env: process.env, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 });
const rawGet = (id) => JSON.parse(dms('raw', 'get', String(id)));
for (const k of ['DMS_HOST', 'DMS_APP', 'DMS_TYPE', 'DMS_AUTH_TOKEN']) {
  if (!process.env[k]) throw new Error(`missing env ${k}`);
}

// ── lexical helpers (node shapes as build_worklists.mjs / build_guide_docs_pages.mjs) ──
const BOLD = 1, CODE = 16;
const t = (text, style = '', format = 0) => ({ type: 'text', version: 1, detail: 0, mode: 'normal', text, style, format });
const el = (type, children, extra = {}) => ({ type, version: 1, direction: 'ltr', format: '', indent: 0, children, ...extra });
const p = (children, format = '') => el('paragraph', children, { format, textFormat: 0, textStyle: '' });
const h = (tag, children) => el('heading', children, { tag });
const btn = (o) => ({ type: 'button', version: 1, keepSearchParams: false, path: '', actionType: 'navigate', ...o });
const cell = (children, header = false) => el('tablecell', children, { headerState: header ? 1 : 0, colSpan: 1, rowSpan: 1, backgroundColor: null });
const row = (cells) => el('tablerow', cells);
const table = (rows) => el('table', rows, { rowStriping: false });   // no colWidths: they break phones
const lex = (nodes, { isCard = '', bgColor = 'rgba(0,0,0,0)' } = {}) => JSON.stringify({
  bgColor, isCard, showToolbar: true,
  text: { root: { children: nodes, direction: 'ltr', format: '', indent: 0, type: 'root', version: 1 } },
});

// ── content ─────────────────────────────────────────────────────────────────
const INK = 'color:#2D3E4C';
const NAME = 'font-size:14px;color:#2D3E4C';                // bold row name
const SQUARE = 'background-color:#F3F8F9;border:1px solid #C5D7E0;border-radius:6px;color:#37576B;font-size:12px';
const TIER_MARK = {                                        // the page's tier circles (workspace.html)
  1: 'background-color:#EAAD43;color:#2D3E4C',
  2: 'background-color:#37576B;color:#FFFFFF',
  3: 'background-color:#6D96AE;color:#FFFFFF',
  4: 'background-color:#C5D7E0;color:#37576B',
  5: 'background-color:transparent;border:1px dashed #C5D7E0;color:#6D96AE',   // Not Prioritized
  na: 'background-color:#E0EBF0;color:#6D96AE',
};
const NOTE = 'font-size:12px';

const headLex = lex([
  p([t('County Prioritization', 'font-size:12px;font-weight:600;letter-spacing:0.05em;text-transform:uppercase;color:#6D96AE')]),
  h('h2', [t('County Action Prioritization: Quick Guide', 'text-transform:uppercase')]),
  // No rule under the header (design note, 2026-10-14). The mockup's rule separated a FIXED
  // header from a scrolling body, but the live modal card scrolls as a whole. Neither way of
  // drawing it worked: a section border hugs the title (it's inside the padding), and the
  // lexical <hr> renders with no theme class at all.
]);

const purposeLex = lex([
  p([t('Purpose:', INK, BOLD), t(' County prioritization provides a consistent way to identify which mitigation actions across participating jurisdictions are best positioned and highest priority to advance. Review each action using the considerations below, then assign one county priority tier.')]),
  p([t('This matrix is intended as a guide, not a formula. County representatives should use judgment informed by their broader understanding of the planning area, participating jurisdictions, and local needs and priorities. The county-level priority is intended to provide additional portfolio level perspective and does not replace or override priorities established by individual jurisdictions.')]),
], { isCard: 'Reference Callout', bgColor: '#F3F8F9' });

const CONSIDERATIONS = [
  ['Risk Reduction Value', 'Does the action address a documented hazard or problem and meaningfully reduce risk, damage, disruption, or loss?'],
  ['County / Regional Significance', 'Does it benefit multiple jurisdictions, a significant population, a critical facility or system, or a broader county/regional priority?'],
  ['Urgency', 'Could a delay increase risk, cost, exposure, or consequences - or cause an important implementation opportunity to be missed?'],
  ['Readiness', 'Are the problem and proposed action sufficiently defined, with a lead entity and enough information to reasonably advance it?'],
  ['Feasibility & Capacity', 'Can technical, administrative, legal, staffing, partnership, and other implementation needs reasonably be met?'],
  ['Funding Potential', 'Is there a plausible funding or financing pathway, even if funding has not yet been secured?'],
  ['Community & Stakeholder Support', 'Do relevant jurisdictions, agencies, partners, property owners, or other stakeholders support - or appear likely to support - the action?'],
  ['Net Benefits / Limited Adverse Impacts', 'Are expected benefits substantial relative to costs, with foreseeable adverse impacts limited, acceptable, or reasonably addressable?'],
];
const considerationsLex = lex([
  h('h3', [t('Consider the action’s characteristics')]),
  table([
    row([cell([p([])], true), cell([p([t('Consideration')])], true), cell([p([t('What to consider')])], true)]),
    ...CONSIDERATIONS.map(([name, q], i) => row([
      cell([p([t(String(i + 1), SQUARE, CODE)])]),
      cell([p([t(name, NAME, BOLD)])]),
      cell([p([t(q)])]),
    ])),
  ]),
], { isCard: 'Reference Table' });

const TIERS = [
  [1, 'Top Implementation Priority', ['Generally demonstrates 6-8 strong characteristics, including strong risk-reduction value and readiness, with no major unresolved feasibility or adverse-impact concern. These are the actions the county most wants to advance.'],
    [t('Completed Actions', INK, BOLD), t(' inherited into the system are automatically assigned '), t('Tier 1.', INK, BOLD)]],
  [2, 'Significant Priority', ['Generally demonstrates 4-6 strong characteristics. The action has substantial value but may have barriers, dependencies, funding issues, or additional development/readiness needs.']],
  [3, 'Important but Secondary', ['Generally demonstrates 2-4 strong characteristics. The action is worthwhile but may have lower urgency, more limited countywide significance, or substantial development needs.']],
  [4, 'Long-Term / Opportunistic', ['Few characteristics are currently strong, or advancement depends substantially on future funding, studies, partnerships, policy changes, triggering events, or other conditions.']],
  [5, 'Not Prioritized', ['The county is not able to assign a meaningful priority at this time. This may include actions that are not sufficiently defined, consist primarily of a problem or need statement, require additional local input or clarification, or otherwise do not fit the prioritization framework. This designation should not be interpreted as a determination that the action is unimportant.']],
  ['na', 'Not Applicable', ['Used only when an action is no longer part of the active portfolio, such as a discontinued or superseded action.'],
    [t('Discontinued Actions', INK, BOLD), t(' inherited into the system are automatically assigned '), t('Not Applicable.', INK, BOLD)]],
];
const tiersLex = lex([
  h('h3', [t('Assign county priority tier')]),
  table([
    row([cell([p([t('Tier')])], true), cell([p([t('County priority')])], true), cell([p([t('Justification')])], true)]),
    ...TIERS.map(([k, name, texts, note]) => row([
      cell([p([t(k === 'na' ? '—' : String(k), TIER_MARK[k], CODE)])]),
      cell([p([t(name, NAME, BOLD)])]),
      cell([...texts.map((s) => p([t(s)])), ...(note ? [p(note.map((n) => ({ ...n, style: `${n.style ? n.style + ';' : ''}${NOTE}` })))] : [])]),
    ])),
  ]),
], { isCard: 'Reference Table' });

const ctaLex = lex([
  p([btn({ linkText: 'Prioritization guide', style: 'pillWhite', icon: 'Information', actionType: 'setParam', paramKey: MODAL_KEY, paramValue: '1' })], 'right'),
]);

// new sections: fixed trackingIds make re-runs update in place
const NEW = [
  { key: 'guide-cta', trackingId: '3f6c0e1a-5b2d-4a8e-9c71-2d4f8b6a0c01', grp: 'content', size: '1/3',
    padding: { top: '6', right: '0', bottom: '0' }, ed: ctaLex },
  { key: 'guide-head', trackingId: '3f6c0e1a-5b2d-4a8e-9c71-2d4f8b6a0c02', grp: 'modal', size: '2',
    padding: { top: '6', left: '6', right: '6', bottom: '0' }, ed: headLex },
  { key: 'guide-purpose', trackingId: '3f6c0e1a-5b2d-4a8e-9c71-2d4f8b6a0c03', grp: 'modal', size: '2',
    padding: { top: '4', left: '6', right: '6', bottom: '0' }, ed: purposeLex },
  { key: 'guide-considerations', trackingId: '3f6c0e1a-5b2d-4a8e-9c71-2d4f8b6a0c04', grp: 'modal', size: '2',
    padding: { top: '6', left: '6', right: '6', bottom: '0' }, ed: considerationsLex },
  { key: 'guide-tiers', trackingId: '3f6c0e1a-5b2d-4a8e-9c71-2d4f8b6a0c05', grp: 'modal', size: '2',
    padding: { top: '6', left: '6', right: '6', bottom: '6' }, ed: tiersLex },
];
const OUR_TRACKING = new Set(NEW.map((s) => s.trackingId));

// ── read + pre-flight ────────────────────────────────────────────────────────
const page = rawGet(PAGE_ID);
const pd = page.data;
if (pd.url_slug !== 'actions_workspace') throw new Error(`page ${PAGE_ID} slug is ${pd.url_slug}`);
const drafts = pd.draft_sections.map((s) => s.id);
const missing = BASE_DRAFTS.filter((id) => !drafts.includes(id));
if (missing.length) throw new Error(`base draft sections missing: ${missing.join(' ')} (draft: ${drafts.join(' ')})`);
const extras = drafts.filter((id) => !BASE_DRAFTS.includes(id));
const existingByTracking = {};
for (const id of extras) {
  const tid = rawGet(id).data.trackingId;
  if (!OUR_TRACKING.has(tid)) throw new Error(`draft section ${id} is not part of this patch (trackingId ${tid}); refusing`);
  existingByTracking[tid] = id;
}

const groups = pd.draft_section_groups || [];
const content = groups.find((g) => !g.isModal);
if (!content) throw new Error('no content group');
let modal = groups.find((g) => g.isModal && g.modalParamKey === MODAL_KEY);
const modalGroup = {
  ...(modal || { name: randomUUID() }),
  index: modal?.index ?? Math.max(0, ...groups.map((g) => g.index ?? 0)) + 1,
  theme: 'modal', position: 'content', displayName: 'Prioritization guide modal',
  isModal: true, modalParamKey: MODAL_KEY, modalSize: '4xl',
  // as the content group: without it the section grid takes the 'centered' layout
  // (max-w-1020 + lg:px-56), which insets the modal content 80px from the card edge
  full_width: 'show',
};
const newGroups = modal
  ? groups.map((g) => (g === modal ? modalGroup : g))
  : [...groups, modalGroup];

// header: size only
const header = rawGet(HEADER_ID);
const headerEd = JSON.parse(header.data.element['element-data']);
const h1 = headerEd.text?.root?.children?.find((n) => n.type === 'heading' && n.tag === 'h1');
if (h1?.children?.[0]?.text !== 'County Prioritization') throw new Error('header 2448133 is not the County Prioritization header');
const headerNeeds = header.data.size !== '2/3';

// tier strip: read-modify-write of the current draft
const tier = rawGet(TIER_ID);
const tierEd = JSON.parse(tier.data.element['element-data']);
const lede = tierEd.columns.find((c) => c.name === 'cp_lede');
if (!lede) throw new Error('tier strip has no cp_lede column');
const GUIDE_TXT = {
  name: "max('How to choose a tier ›') as cp_guide_txt",   // comma-free: the SELECT list is comma-split
  normalName: 'cp_guide_txt', display_name: 'cp_guide_txt', customName: 'cp_guide_txt',
  type: 'calculated', display: 'calculated', origin: 'calculated-column',
  fn: 'exempt', show: true, selectOnly: true,
};
const CLICK = { functionId: 'click_publish', enabled: true, paramKey: MODAL_KEY, args: { column: 'cp_lede' } };
const providers = tierEd.display?._functions?.providers || [];
const tierNeeds = lede.subValueCol !== 'cp_guide_txt'
  || !tierEd.columns.some((c) => c.normalName === 'cp_guide_txt')
  || !providers.some((x) => x.functionId === 'click_publish' && x.paramKey === MODAL_KEY && x.args?.column === 'cp_lede');
if (tierNeeds) {
  Object.assign(lede, { subValueCol: 'cp_guide_txt', subValueFontStyle: 'statCardLink' });
  tierEd.columns = [...tierEd.columns.filter((c) => c.normalName !== 'cp_guide_txt'), GUIDE_TXT];
  tierEd.display = {
    ...tierEd.display,
    _functions: {
      ...(tierEd.display?._functions || {}),
      providers: [...providers.filter((x) => x.functionId !== 'click_publish'), CLICK],
    },
  };
}

const sectionData = (s) => ({
  title: '', is_draft: true, trackingId: s.trackingId,
  group: s.grp === 'modal' ? modalGroup.name : content.name,
  // explicit null: `section update` merges keys, so a dropped border must be cleared
  size: s.size, padding: s.padding, border: s.border || null,
  element: { 'element-type': 'lexical', 'element-data': s.ed },
});

console.log(`page ${PAGE_ID} "${pd.title}" · draft ${drafts.join(' ')}`);
console.log(`group: ${modal ? 'update' : 'create'} modal group ${modalGroup.name} (key ${MODAL_KEY}, 4xl, theme modal)`);
console.log(`header ${HEADER_ID}: ${headerNeeds ? `size ${header.data.size} → 2/3` : 'already 2/3'}`);
console.log(`tier strip ${TIER_ID}: ${tierNeeds ? 'add cp_guide_txt subline + click_publish(guide) on cp_lede' : 'already patched'}`);
for (const s of NEW) console.log(`${s.key}: ${existingByTracking[s.trackingId] ? `update ${existingByTracking[s.trackingId]}` : 'create'} (${s.grp}, ${s.size}, ${s.ed.length} chars)`);
if (!APPLY) { console.log('\nDRY RUN — re-run with --apply to write.'); process.exit(0); }

// ── backup + concurrency guard ───────────────────────────────────────────────
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const before = Object.fromEntries([PAGE_ID, ...drafts].map((id) => [id, rawGet(id)]));
fs.writeFileSync(path.join(SCRATCH, `_backup_guide_patch_${stamp}.json`), JSON.stringify(before));
if (before[PAGE_ID].updated_at !== page.updated_at) throw new Error('page changed during pre-flight; re-run');

// ── write ────────────────────────────────────────────────────────────────────
const tmp = path.join(SCRATCH, `_guide_patch_${Date.now()}`);
fs.mkdirSync(tmp, { recursive: true });
const write = (name, obj) => { const f = path.join(tmp, name); fs.writeFileSync(f, JSON.stringify(obj)); return f; };

dms('page', 'update', PAGE_ID, '--data', write('groups.json', { draft_section_groups: newGroups }));
if (headerNeeds) dms('section', 'update', HEADER_ID, '--data', write('header.json', { size: '2/3' }));
if (tierNeeds) {
  dms('section', 'update', TIER_ID, '--data', write('tier.json',
    { element: { ...tier.data.element, 'element-data': JSON.stringify(tierEd) } }));
}
const ids = {};
for (const s of NEW) {
  const existing = existingByTracking[s.trackingId];
  const f = write(`${s.key}.json`, sectionData(s));
  if (existing) { dms('section', 'update', existing, '--data', f); ids[s.key] = existing; }
  else ids[s.key] = String(JSON.parse(dms('section', 'create', PAGE_ID, '--pattern', PATTERN_ID, '--data', f)).id);
}

// order: header, cta, the 5 untouched/tier sections, then the modal group's 4
const after = rawGet(PAGE_ID).data.draft_sections;
const ref = (id) => after.find((s) => s.id === id);
const order = [HEADER_ID, ids['guide-cta'], TIER_ID, ...UNTOUCHED,
  ids['guide-head'], ids['guide-purpose'], ids['guide-considerations'], ids['guide-tiers']];
if (order.some((id) => !ref(id))) throw new Error(`draft_sections lost a ref: ${after.map((s) => s.id).join(' ')}`);
dms('page', 'update', PAGE_ID, '--data', write('order.json', { draft_sections: order.map(ref), has_changes: true }));
fs.rmSync(tmp, { recursive: true, force: true });

// ── post-check ───────────────────────────────────────────────────────────────
const final = rawGet(PAGE_ID);
for (const id of UNTOUCHED) {
  if (JSON.stringify(rawGet(id).data) !== JSON.stringify(before[id].data)) throw new Error(`section ${id} changed!`);
}
const keep = (d) => { const { draft_section_groups, draft_sections, has_changes, ...rest } = d; return JSON.stringify(rest); };
if (keep(final.data) !== keep(before[PAGE_ID].data)) throw new Error('a page field other than the draft lists changed!');
console.log(`\nwrote. draft_sections: ${final.data.draft_sections.map((s) => s.id).join(' ')}`);
console.log(`groups: ${final.data.draft_section_groups.map((g) => `${g.name}${g.isModal ? `[modal:${g.modalParamKey}]` : ''}`).join(' ')}`);
console.log('untouched sections + page fields verified unchanged. Draft only; not published.');
