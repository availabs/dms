/**
 * Section commands.
 *
 * Sections (page components) are typed `{patternInstance}|component`.
 * Today's data uses `component`; the older `cms-section` form is gone
 * with the type-system refactor.
 */

import { merge, cloneDeep } from 'lodash-es';
import {
  makeClient, fetchAll, fetchById, fetchByIds, resolveIdOrSlug,
  resolvePattern, findPatternByKind,
  parseData, parseSetPairs, readFileOrJson,
} from '../utils/data.js';
import { pageTypeFor, componentTypeFor } from '../utils/types.js';
import { output, outputError } from '../utils/output.js';
import { afterDraftSectionsWrite } from '../utils/room-sync.js';

async function resolvePagePattern(falcor, config, patternFlag) {
  if (patternFlag) {
    return await resolvePattern(falcor, config, patternFlag);
  }
  return await findPatternByKind(falcor, config, 'page');
}

/**
 * List sections for a page.
 */
export async function list(pageIdOrSlug, config, options = {}) {
  try {
    const falcor = makeClient(config);
    const pattern = await resolvePagePattern(falcor, config, options.pattern);
    const pageAppType = `${config.app}+${pageTypeFor(pattern)}`;

    const pageId = await resolveIdOrSlug(falcor, pageAppType, pageIdOrSlug);
    const page = await fetchById(falcor, config.app, pageId, ['id', 'data']);

    if (!page) {
      outputError(`Page not found: ${pageIdOrSlug}`);
      return;
    }

    const d = parseData(page.data);

    const sectionRefs = options.draft
      ? (d.draft_sections || [])
      : (d.sections || d.draft_sections || []);

    const sectionIds = sectionRefs
      .map((s) => (typeof s === 'object' ? s.id : s))
      .filter(Boolean);

    if (sectionIds.length === 0) {
      output([], { ...options, mode: 'list' });
      return;
    }

    const sections = await fetchByIds(falcor, config.app, sectionIds, [
      'id', 'app', 'type', 'data',
    ]);

    const result = sections.map((s) => {
      const sd = parseData(s.data);
      return {
        id: s.id,
        type: s.type,
        data: {
          title: sd.title || '(untitled)',
          level: sd.level || null,
          'element-type': sd['element-type'] || sd.element?.['element-type'] || '?',
        },
      };
    });

    if (options.format === 'summary') {
      output(result, { ...options, mode: 'list' });
    } else {
      output(result, options);
    }
  } catch (error) {
    outputError(error);
  }
}

/**
 * Show section details.
 */
export async function show(sectionId, config, options = {}) {
  try {
    const falcor = makeClient(config);
    const section = await fetchById(falcor, config.app, sectionId, [
      'id', 'app', 'type', 'data',
    ]);

    if (!section) {
      outputError(`Section not found: ${sectionId}`);
      return;
    }

    const d = parseData(section.data);

    output({
      id: section.id,
      type: section.type,
      title: d.title || '(untitled)',
      level: d.level || null,
      'element-type': d['element-type'] || d.element?.['element-type'] || '?',
      tags: d.tags || [],
    }, options);
  } catch (error) {
    outputError(error);
  }
}

/**
 * Dump full section data.
 */
export async function dump(sectionId, config, options = {}) {
  try {
    const falcor = makeClient(config);
    const section = await fetchById(falcor, config.app, sectionId, [
      'id', 'app', 'type', 'data', 'created_at', 'updated_at',
    ]);

    if (!section) {
      outputError(`Section not found: ${sectionId}`);
      return;
    }

    section.data = parseData(section.data);
    output(section, options);
  } catch (error) {
    outputError(error);
  }
}

/**
 * Create a component row for page `pageId` of `pattern` and put it in the page's `draft_sections`, at `position`
 * (0-based; the end when omitted). Syncs the page's live-edit room. Returns { id, page_id, type, room_sync? }.
 * Shared with @availabs/dms-mcp (section_add).
 */
export async function createSectionRow(config, pattern, pageId, data, { position } = {}, falcor = makeClient(config)) {
  const sectionType = componentTypeFor(pattern);
  const result = await falcor.call(['dms', 'data', 'create'], [config.app, sectionType, data]);
  const byApp = result?.json?.dms?.data?.[config.app]?.byId
    || result?.json?.dms?.data?.byId
    || {};
  const createdId = Object.keys(byApp).find((k) => k !== '$__path');
  if (!createdId) throw new Error('Failed to create section');
  const sectionId = parseInt(createdId, 10);

  // Attach to the page's draft_sections. A fresh client: this one's cache may hold the page as it was.
  const page = await fetchById(makeClient(config), config.app, pageId, ['id', 'data']);
  const pageData = parseData(page?.data);
  const draftSections = Array.isArray(pageData.draft_sections) ? [...pageData.draft_sections] : [];
  const stub = { id: String(sectionId), ref: `${config.app}+${sectionType}` };
  const at = Number.isInteger(position) ? Math.min(Math.max(position, 0), draftSections.length) : draftSections.length;
  draftSections.splice(at, 0, stub);

  await falcor.call(['dms', 'data', 'edit'], [config.app, pageId, {
    draft_sections: draftSections,
    has_changes: true,
  }]);
  const roomSync = await afterDraftSectionsWrite(config, pageId);
  return { id: sectionId, page_id: pageId, type: sectionType, position: at, ...(roomSync && { room_sync: roomSync }) };
}

/**
 * The page renders a section from `data.element` (`{ 'element-type', 'element-data': <JSON text> }`); an
 * `element-type` or `element-data` at the top level of `data` is never read (design_to_live_page_fixes.md P2).
 * Move any such keys into `element`, over `base` (the element the section has now, for an update) and the
 * `element` already in `data`. `element-data` given as an object is stored as its JSON text, as the editor
 * stores it. `title` and `level` stay at the top level: the section header reads them there. Returns new data.
 */
export function nestElementKeys(data, base) {
  const out = { ...data };
  const flat = {};
  for (const key of ['element-type', 'element-data']) {
    if (out[key] !== undefined) { flat[key] = out[key]; delete out[key]; }
  }
  if (!Object.keys(flat).length && out.element === undefined) return out;
  const element = { ...(base && typeof base === 'object' ? base : {}), ...(out.element && typeof out.element === 'object' ? out.element : {}), ...flat };
  if (element['element-data'] !== undefined && typeof element['element-data'] !== 'string') {
    element['element-data'] = JSON.stringify(element['element-data']);
  }
  out.element = element;
  return out;
}

// ---- section anchors (design_to_live_page_round_2.md, P3) --------------------------------------------------------
//
// `data.anchor` names a section so a link can point at it: the page renders it as the id of the section's outer
// element, so `[Visit us](#visit){button}` scrolls there. Lowercase letters, digits, `_` and `-`; unique among the
// sections of the page's draft. Shared with @availabs/dms-mcp (section_add / section_update).

export const ANCHOR = /^[a-z0-9_-]+$/;

/**
 * The anchor as stored: a checked string, or null to clear it ('' or null given). Throws with the rule and a
 * suggestion (the name lowercased, other characters as `-`) when it doesn't fit.
 */
export function checkAnchor(anchor) {
  if (anchor == null || anchor === '') return null;
  const a = String(anchor).trim().replace(/^#/, '');
  if (!a) return null;
  // as the page editor's check (@availabs/dms utils/sectionAnchor.js): a section without an anchor has its row id as
  // its id, so an anchor of digits only could take another section's
  if (/^\d+$/.test(a)) throw new Error(`anchor: add a letter ("${a}" is digits only, which can clash with a section's id; e.g. "s${a}").`);
  if (ANCHOR.test(a)) return a;
  const suggest = a.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  throw new Error(`anchor: lowercase letters, digits, _ and - only (not "${anchor}")${suggest ? `; e.g. "${suggest}"` : ''}.`);
}

/**
 * Refuse `anchor` when another section of the page's draft (`pageData.draft_sections`) already has it. `exceptId`:
 * the section being changed. Reads the sections with `falcor`.
 */
export async function assertAnchorFree(config, pageData, anchor, exceptId, falcor = makeClient(config)) {
  if (!anchor) return;
  const ids = (Array.isArray(pageData?.draft_sections) ? pageData.draft_sections : [])
    .map(sectionIdOf).filter((id) => Number.isFinite(id) && String(id) !== String(exceptId));
  if (!ids.length) return;
  const rows = await fetchByIds(falcor, config.app, ids, ['id', 'data']);
  const taken = rows.find((r) => r && r.data != null && parseData(r.data)?.anchor === anchor);
  if (taken) {
    throw new Error(`anchor: "${anchor}" is already section ${taken.id}'s on this page. An anchor names one section; give this one another.`);
  }
}

/**
 * The page whose draft lists section `id`: { id, data }, or null. Its `data.parent_id` names it when stamped; else
 * the pages of the section's pattern (`{pattern}|component` → `{pattern}|page`) are searched.
 */
async function pageOfSection(config, id) {
  const row = await fetchById(makeClient(config), config.app, id, ['id', 'type', 'data']);
  if (!row) return null;
  const lists = (d) => (Array.isArray(d?.draft_sections) ? d.draft_sections : []).some((s) => String(sectionIdOf(s)) === String(id));
  const parentId = parseData(row.data)?.parent_id;
  if (parentId) {
    const page = await fetchById(makeClient(config), config.app, parentId, ['id', 'data']);
    const d = parseData(page?.data);
    if (lists(d)) return { id: +parentId, data: d };
  }
  const m = /^(.*)\|component$/.exec(String(row.type || ''));
  if (!m) return null;
  const falcor = makeClient(config);
  for (let offset = 0; ; offset += 500) {
    const { items, total } = await fetchAll(falcor, `${config.app}+${m[1]}|page`, ['id', 'data'], { limit: 500, offset });
    const hit = items.find((p) => p && lists(parseData(p.data)));
    if (hit) return { id: +hit.id, data: parseData(hit.data) };
    if (!items.length || offset + items.length >= total) return null;
  }
}

/**
 * Create a section and attach it to a page's `draft_sections`. `--element-type` sets `data.element['element-type']`,
 * `--title` and `--level` the top-level `title` and `level`; each overrides the same key in `--data`.
 */
export async function create(pageIdOrSlug, config, options = {}) {
  try {
    const falcor = makeClient(config);
    const pattern = await resolvePagePattern(falcor, config, options.pattern);
    const pageAppType = `${config.app}+${pageTypeFor(pattern)}`;

    const pageId = await resolveIdOrSlug(falcor, pageAppType, pageIdOrSlug);

    let data = {};
    if (options.data) {
      try {
        // file path / '-' (stdin) / inline JSON — same as `section update`. Large section
        // payloads (e.g. map symbology configs) exceed the OS argv limit as inline JSON.
        data = await readFileOrJson(options.data);
      } catch (e) {
        outputError(`Invalid JSON data: ${e.message}`);
        return;
      }
    }

    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      outputError('--data: a JSON object (a section: { element: { "element-type", "element-data" }, group, title, ... })');
      return;
    }
    if (options.elementType) data['element-type'] = options.elementType;
    data = nestElementKeys(data);
    if (options.title !== undefined) data.title = options.title;
    if (options.level !== undefined) data.level = options.level;
    if (!data.trackingId) data.trackingId = crypto.randomUUID();
    if (options.anchor !== undefined) data.anchor = options.anchor;
    if (data.anchor !== undefined) {
      data.anchor = checkAnchor(data.anchor);
      if (data.anchor === null) delete data.anchor;
      else {
        const page = await fetchById(makeClient(config), config.app, pageId, ['id', 'data']);
        await assertAnchorFree(config, parseData(page?.data), data.anchor);
      }
    }

    const { position, ...created } = await createSectionRow(config, pattern, pageId, data, {}, falcor);

    output({
      ...created,
      message: 'Section created and attached to page',
    }, options);
  } catch (error) {
    outputError(error);
  }
}

/**
 * Update a section.
 */
export async function update(sectionId, config, options = {}) {
  try {
    const falcor = makeClient(config);

    let data = {};
    if (options.data) {
      try {
        data = await readFileOrJson(options.data);
      } catch (e) {
        outputError(`Invalid JSON data: ${e.message}`);
        return;
      }
    }

    const setPairs = parseSetPairs(options.set);
    data = { ...data, ...setPairs };
    if (options.anchor !== undefined) data.anchor = options.anchor;

    if (Object.keys(data).length === 0) {
      outputError('No data to update. Use --data, --set or --anchor');
      return;
    }

    const numId = parseInt(sectionId, 10);
    // an anchor is checked, and refused when another section of the section's page has it ("" clears it)
    if (data.anchor !== undefined) {
      data.anchor = checkAnchor(data.anchor);
      if (data.anchor) {
        const page = await pageOfSection(config, numId);
        if (page) await assertAnchorFree(config, page.data, data.anchor, numId);
      }
    }
    // `element-type` / `element-data` at the top level (`--set element-type=Card`) go into `element`, over the
    // element the section has: the server replaces `element` whole, so it is sent complete.
    const flatElement = data['element-type'] !== undefined || data['element-data'] !== undefined;

    let currentData;
    if (options.set || flatElement) {
      const current = await fetchById(falcor, config.app, numId, ['id', 'data']);
      currentData = current ? parseData(current.data) : {};
    }
    if (flatElement) data = nestElementKeys(data, currentData.element);
    if (options.set) data = merge(cloneDeep(currentData), data);

    await falcor.call(['dms', 'data', 'edit'], [config.app, numId, data]);

    output({ id: numId, updated: data, message: 'Section updated' }, options);
  } catch (error) {
    outputError(error);
  }
}

/**
 * Delete a section.
 *
 * The section's id leaves BOTH of a page's lists, `sections` (published) and `draft_sections`, before the
 * row is deleted, so no page is left pointing at a missing row (safe-delete-removes-rows.md F10). With
 * `--page <id|slug>` that one page is edited; without it, every page of the site that lists it, in any
 * pattern (a section can be listed by several pages, and by pages of another pattern).
 * The server's child sweep may already delete the row when its page drops it; the delete then finds
 * nothing left to do.
 */
const sectionIdOf = (s) => parseInt(typeof s === 'object' && s !== null ? s.id : s, 10);

/**
 * Take section `numId` out of `pages` (rows { id, data }) — both lists — and delete its row; sync the live-edit
 * room of each page whose draft list changed. Returns { id, pages: [{ id, lists }], room_sync? }. Throws when
 * there is no such section. Shared with @availabs/dms-mcp (section_remove).
 */
export async function removeSectionRow(config, numId, pages, falcor = makeClient(config)) {
  const section = await fetchById(falcor, config.app, numId, ['id', 'app', 'type']);
  if (!section?.type) throw new Error(`Section not found: ${numId}`);

  const edited = [];
  for (const page of pages) {
    const d = parseData(page.data);
    const patch = {};
    for (const key of ['sections', 'draft_sections']) {
      const list = Array.isArray(d[key]) ? d[key] : [];
      const kept = list.filter((s) => sectionIdOf(s) !== numId);
      if (kept.length !== list.length) patch[key] = kept;
    }
    if (!Object.keys(patch).length) continue;
    if (patch.draft_sections) patch.has_changes = true;
    await falcor.call(['dms', 'data', 'edit'], [config.app, page.id, patch]);
    edited.push({ id: page.id, lists: Object.keys(patch).filter((k) => k !== 'has_changes') });
  }

  // A fresh client: the edit above may have swept the row, and this one's cache still holds it.
  const still = await fetchById(makeClient(config), config.app, numId, ['id', 'type']);
  if (still?.type) await falcor.call(['dms', 'data', 'delete'], [section.app, section.type, numId]);

  const roomSync = [];
  for (const e of edited) {
    if (!e.lists.includes('draft_sections')) continue;
    const r = await afterDraftSectionsWrite(config, e.id);
    if (r) roomSync.push(r);
  }
  return { id: numId, pages: edited, ...(roomSync.length && { room_sync: roomSync.length === 1 ? roomSync[0] : roomSync }) };
}

export async function remove(sectionId, config, options = {}) {
  try {
    const falcor = makeClient(config);
    const numId = parseInt(sectionId, 10);

    const section = await fetchById(falcor, config.app, numId, ['id', 'app', 'type']);
    if (!section?.type) {
      outputError(`Section not found: ${sectionId}`);
      return;
    }

    let pages;
    if (options.page) {
      const pattern = await resolvePagePattern(falcor, config, options.pattern);
      const pageAppType = `${config.app}+${pageTypeFor(pattern)}`;
      const pageId = await resolveIdOrSlug(falcor, pageAppType, options.page);
      pages = [await fetchById(falcor, config.app, pageId, ['id', 'data'])];
    } else {
      // Every pattern of the site, not only the section's own: a copied pattern's pages can list the
      // source pattern's rows (seen on mitigat-ny-prod, 2026-11-16 audit). A pattern with no pages
      // costs one length read.
      pages = [];
      const pageTypes = new Set((await resolvePattern(falcor, config)).map((p) => pageTypeFor(p)));
      for (const pageType of pageTypes) {
        const { items } = await fetchAll(falcor, `${config.app}+${pageType}`, ['id', 'data'], { limit: 100000 });
        pages.push(...items);
      }
    }

    const { id, pages: edited, room_sync } = await removeSectionRow(config, numId, pages, falcor);
    output({
      id,
      message: 'Section deleted',
      pages: edited,
      ...(room_sync && { room_sync }),
    }, options);
  } catch (error) {
    outputError(error);
  }
}

export default { list, show, dump, create, update, remove, createSectionRow, removeSectionRow, nestElementKeys };
