/**
 * Page commands.
 *
 * Pages are typed `{patternInstance}|page`. The pattern is resolved
 * via `--pattern <name|id>` (specific) or auto-picked among patterns
 * with `pattern_type === 'page'`. The pattern's own `type` column
 * provides the instance via `patternInstance(row)`.
 */

import { merge, cloneDeep } from 'lodash-es';
import {
  makeClient, fetchAll, fetchById, fetchByIds, resolveIdOrSlug,
  resolvePattern, findPatternByKind,
  parseData, parseSetPairs, readFileOrJson,
} from '../utils/data.js';
import { pageTypeFor, componentTypeFor, patternInstance } from '../utils/types.js';
import { pathToFileURL } from 'url';
import { descendantsOf } from '@availabs/dms/src/utils/descendants.js';
import { loadDatasetRows } from '@availabs/dms/src/api/datasetRows.js';
import { output, outputError } from '../utils/output.js';
import { afterDraftSectionsWrite, syncPageRoom } from '../utils/room-sync.js';

/**
 * Resolve which pattern's pages we're operating on.
 * If --pattern is given, use that one; else pick the first
 * page-type pattern under the site.
 */
async function resolvePagePattern(falcor, config, patternFlag) {
  if (patternFlag) {
    return await resolvePattern(falcor, config, patternFlag);
  }
  return await findPatternByKind(falcor, config, 'page');
}

/**
 * List pages.
 */
export async function list(config, options = {}) {
  try {
    const falcor = makeClient(config);
    const pattern = await resolvePagePattern(falcor, config, options.pattern);
    const pageType = pageTypeFor(pattern);
    const pageAppType = `${config.app}+${pageType}`;

    const limit = parseInt(options.limit, 10) || 50;
    const offset = parseInt(options.offset, 10) || 0;

    const { items, total } = await fetchAll(
      falcor, pageAppType,
      ['id', 'app', 'type', 'data'],
      { limit, offset }
    );

    let pages = items.map((p) => {
      const d = parseData(p.data);
      return {
        id: p.id,
        type: p.type,
        data: {
          title: d.title || '(untitled)',
          url_slug: d.url_slug || '',
          parent: d.parent || null,
          index: d.index || '0',
          // '' = published via the UI/CLI; only 'draft' (or absent) means draft
          published: (d.published ?? 'draft') === 'draft' ? 'draft' : 'published',
        },
      };
    });

    if (options.published) {
      pages = pages.filter((p) => p.data.published === 'published');
    } else if (options.draft) {
      pages = pages.filter((p) => p.data.published !== 'published');
    }

    if (options.format === 'tree') {
      const treePages = items.map((p) => ({ id: p.id, data: parseData(p.data) }));
      output(treePages, options);
      return;
    }

    if (options.format === 'summary') {
      output(pages, { ...options, mode: 'list' });
    } else {
      output({ items: pages, total }, options);
    }
  } catch (error) {
    outputError(error);
  }
}

/**
 * Show page details.
 */
export async function show(idOrSlug, config, options = {}) {
  try {
    const falcor = makeClient(config);
    const pattern = await resolvePagePattern(falcor, config, options.pattern);
    const pageAppType = `${config.app}+${pageTypeFor(pattern)}`;

    const id = await resolveIdOrSlug(falcor, pageAppType, idOrSlug);
    const page = await fetchById(falcor, config.app, id, [
      'id', 'app', 'type', 'data', 'created_at', 'updated_at',
    ]);

    if (!page) {
      outputError(`Page not found: ${idOrSlug}`);
      return;
    }

    const d = parseData(page.data);

    output({
      id: page.id,
      title: d.title || '(untitled)',
      url_slug: d.url_slug || '',
      parent: d.parent || null,
      index: d.index || '0',
      published: (d.published ?? 'draft') === 'draft' ? 'draft' : 'published',
      sections_count: (d.sections || []).length,
      draft_sections_count: (d.draft_sections || []).length,
      has_changes: d.has_changes || false,
      created_at: page.created_at,
      updated_at: page.updated_at,
    }, options);
  } catch (error) {
    outputError(error);
  }
}

/**
 * Dump full page data.
 */
export async function dump(idOrSlug, config, options = {}) {
  try {
    const falcor = makeClient(config);
    const pattern = await resolvePagePattern(falcor, config, options.pattern);
    const pageAppType = `${config.app}+${pageTypeFor(pattern)}`;

    const id = await resolveIdOrSlug(falcor, pageAppType, idOrSlug);
    const page = await fetchById(falcor, config.app, id, [
      'id', 'app', 'type', 'data', 'created_at', 'updated_at',
    ]);

    if (!page) {
      outputError(`Page not found: ${idOrSlug}`);
      return;
    }

    page.data = parseData(page.data);

    if (options.sections) {
      const sectionIds = [
        ...(page.data.sections || []).map((s) => s.id || s),
        ...(page.data.draft_sections || []).map((s) => s.id || s),
      ].filter(Boolean);

      const uniqueIds = [...new Set(sectionIds)];

      if (uniqueIds.length > 0) {
        const sections = await fetchByIds(falcor, config.app, uniqueIds, [
          'id', 'app', 'type', 'data',
        ]);
        page._expanded_sections = sections.map((s) => ({
          ...s,
          data: parseData(s.data),
        }));
      }
    }

    output(page, options);
  } catch (error) {
    outputError(error);
  }
}

/**
 * Create a page row of `pattern` (a draft unless `data.published` says otherwise). Returns { id, type }.
 * Shared with @availabs/dms-mcp (page_create).
 */
export async function createPageRow(config, pattern, data, falcor = makeClient(config)) {
  const pageType = pageTypeFor(pattern);
  const row = { ...data };
  if (!row.published) row.published = 'draft';
  if (row.index === undefined || row.index === null) row.index = '0';
  const result = await falcor.call(['dms', 'data', 'create'], [config.app, pageType, row]);
  const byApp = result?.json?.dms?.data?.[config.app]?.byId
    || result?.json?.dms?.data?.byId
    || {};
  const createdId = Object.keys(byApp).find((k) => k !== '$__path');
  return { id: createdId ? parseInt(createdId, 10) : null, type: pageType };
}

/**
 * Create a new page.
 */
export async function create(config, options = {}) {
  try {
    const falcor = makeClient(config);
    const pattern = await resolvePagePattern(falcor, config, options.pattern);

    let data = {};
    if (options.data) {
      try {
        data = JSON.parse(options.data);
      } catch (e) {
        outputError(`Invalid JSON data: ${e.message}`);
        return;
      }
    }

    if (options.title) data.title = options.title;
    if (options.slug) data.url_slug = options.slug;
    if (options.parent) data.parent = options.parent;

    const { id, type } = await createPageRow(config, pattern, data, falcor);

    output({
      id,
      title: data.title,
      url_slug: data.url_slug,
      type,
      message: 'Page created',
    }, options);
  } catch (error) {
    outputError(error);
  }
}

/**
 * Update a page.
 */
export async function update(idOrSlug, config, options = {}) {
  try {
    const falcor = makeClient(config);
    const pattern = await resolvePagePattern(falcor, config, options.pattern);
    const pageAppType = `${config.app}+${pageTypeFor(pattern)}`;

    const id = await resolveIdOrSlug(falcor, pageAppType, idOrSlug);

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

    if (options.title) data.title = options.title;
    if (options.slug) data.url_slug = options.slug;

    if (Object.keys(data).length === 0) {
      outputError('No data to update. Use --data, --set, --title, or --slug');
      return;
    }

    if (options.set || options.title || options.slug) {
      const current = await fetchById(falcor, config.app, id, ['id', 'data']);
      const currentData = current ? parseData(current.data) : {};
      data = merge(cloneDeep(currentData), data);
    }

    await falcor.call(['dms', 'data', 'edit'], [config.app, id, data]);
    const roomSync = 'draft_sections' in data ? await afterDraftSectionsWrite(config, id) : undefined;

    output({ id, updated: data, message: 'Page updated', ...(roomSync && { room_sync: roomSync }) }, options);
  } catch (error) {
    outputError(error);
  }
}

/**
 * Check / repair a page's live-edit (page-structure) room against its
 * database draft_sections. See utils/room-sync.js. Exits 1 on `failed`, and
 * on `stale` with --check, so scripts can detect stuck pages.
 */
export async function syncRoom(idOrSlug, config, options = {}) {
  try {
    const falcor = makeClient(config);
    const pattern = await resolvePagePattern(falcor, config, options.pattern);
    const pageAppType = `${config.app}+${pageTypeFor(pattern)}`;
    const id = await resolveIdOrSlug(falcor, pageAppType, idOrSlug);

    const result = await syncPageRoom(config, id, { check: !!options.check });
    output({ id, room_sync: result }, options);
    if (result.status === 'failed' || result.status === 'stale') process.exitCode = 1;
  } catch (error) {
    outputError(error);
  }
}

/**
 * The host app's page-publish hook, when the config names one (`pagePublishHook` in .dmsrc, or
 * DMS_PAGE_PUBLISH_HOOK): a module whose default export runs after a publish, as each pattern
 * type's onPagePublish runs after the page editor's Publish (e.g. a type that adds published pages
 * to a list). It gets the CLI's own helpers, so it needn't load the library, and the object it
 * returns is added to the command's output. A failure is reported and leaves the publish as it is.
 */
async function runPublishHook(falcor, config, pattern, page) {
  if (!config.pagePublishHook) return {};
  try {
    const { default: onPagePublish } = await import(pathToFileURL(config.pagePublishHook).href);
    const helpers = { resolvePattern, parseData, patternInstance, loadDatasetRows };
    return (await onPagePublish({ falcor, config, pattern, page, helpers })) || {};
  } catch (error) {
    return { publish_hook_error: `${config.pagePublishHook}: ${error.message}` };
  }
}

/**
 * Publish page `id` of `pattern`: copy each draft section row into a fresh component row and point the page's
 * `sections` at the copies, as the editor's Publish does. Throws, leaving the published page untouched, when a
 * draft section is missing or can't be copied. Returns { id, sections } plus the publish hook's output.
 * Shared with @availabs/dms-mcp (page_publish).
 */
export async function publishPageRow(config, pattern, id, falcor = makeClient(config)) {
  const page = await fetchById(falcor, config.app, id, ['id', 'data']);
  if (!page) throw new Error(`Page not found: ${id}`);
  const d = parseData(page.data);

  // COPY each draft section row into a fresh component row and publish refs to
  // the copies — mirroring the UI publish (editFunctions.jsx strips section ids
  // so the save materializes new rows). Publishing the draft REFS verbatim
  // aliases published and draft onto the same rows, and the next draft wipe
  // (owning build scripts rebuild pages that way) deletes the published page's
  // rows out from under it (incident 2026-07-21, sitemgmt/tickets).
  const draftRefs = d.draft_sections || [];
  const publishedRefs = [];
  for (const ref of draftRefs) {
    const row = await fetchById(falcor, config.app, ref.id, ['id', 'app', 'type', 'data']);
    if (!row) throw new Error(`Draft section ${ref.id} not found — aborting publish (published page left untouched)`);
    const rowType = row.type || componentTypeFor(pattern);
    // as the editor's publish: the copy is no draft, and it belongs to this page (updateDMSAttrs' parent claim)
    const copy = { ...parseData(row.data), parent_id: +id };
    delete copy.is_draft;
    const result = await falcor.call(['dms', 'data', 'create'], [config.app, rowType, copy]);
    const byApp = result?.json?.dms?.data?.[config.app]?.byId
      || result?.json?.dms?.data?.byId
      || {};
    const createdId = Object.keys(byApp).find((k) => k !== '$__path');
    if (!createdId) throw new Error(`Failed to copy draft section ${ref.id} — aborting publish (published page left untouched)`);
    publishedRefs.push({ ...ref, id: String(createdId), ref: `${config.app}+${rowType}` });
  }

  const updateData = {
    // The UI publish sets '' (every published page in the wild carries ''), and
    // downstream published checks are `!== 'draft'`.
    published: '',
    has_changes: false,
    sections: publishedRefs,
    section_groups: d.draft_section_groups || d.section_groups || [],
    ...(d.draft_dataSources !== undefined ? { dataSources: d.draft_dataSources } : {}),
  };

  await falcor.call(['dms', 'data', 'edit'], [config.app, id, updateData]);
  const hookOutput = await runPublishHook(falcor, config, pattern, d);
  return { id, sections: publishedRefs.length, ...hookOutput };
}

/**
 * Publish a page (copy draft_sections → sections).
 */
export async function publish(idOrSlug, config, options = {}) {
  try {
    const falcor = makeClient(config);
    const pattern = await resolvePagePattern(falcor, config, options.pattern);
    const pageAppType = `${config.app}+${pageTypeFor(pattern)}`;

    const id = await resolveIdOrSlug(falcor, pageAppType, idOrSlug);
    const { sections, ...rest } = await publishPageRow(config, pattern, id, falcor);

    output({
      ...rest,
      id,
      message: `Page published (${sections} section${sections === 1 ? '' : 's'} copied)`,
    }, options);
  } catch (error) {
    outputError(error);
  }
}

/**
 * Unpublish a page.
 */
export async function unpublish(idOrSlug, config, options = {}) {
  try {
    const falcor = makeClient(config);
    const pattern = await resolvePagePattern(falcor, config, options.pattern);
    const pageAppType = `${config.app}+${pageTypeFor(pattern)}`;

    const id = await resolveIdOrSlug(falcor, pageAppType, idOrSlug);
    await falcor.call(['dms', 'data', 'edit'], [config.app, id, { published: 'draft' }]);

    output({ id, message: 'Page unpublished' }, options);
  } catch (error) {
    outputError(error);
  }
}

/**
 * Delete a page and its child pages, recursively (safe-delete-removes-rows.md, F3), as the editor's Pages pane
 * and the admin Pages tab do. Without `--yes` it only prints the plan: every page that would go, with its
 * section count. With `--yes` the page and its descendants go in ONE `dms.data.delete`, which the server
 * judges row by row and applies all or nothing.
 */
export async function remove(idOrSlug, config, options = {}) {
  try {
    const falcor = makeClient(config);
    const pattern = await resolvePagePattern(falcor, config, options.pattern);
    const pageType = pageTypeFor(pattern);
    const pageAppType = `${config.app}+${pageType}`;

    const id = await resolveIdOrSlug(falcor, pageAppType, idOrSlug);
    const { items } = await fetchAll(falcor, pageAppType, ['id', 'data'], { limit: 1000000 });
    const pages = items.map((p) => ({ ...parseData(p.data), id: p.id }));
    const root = pages.find((p) => String(p.id) === String(id)) || { id };
    const sectionCount = (p) => new Set([...(Array.isArray(p.draft_sections) ? p.draft_sections : []),
      ...(Array.isArray(p.sections) ? p.sections : [])].map((r) => String(r?.id ?? r))).size;
    const plan = [{ row: root, depth: 0 }, ...descendantsOf(id, pages, 'parent')].map(({ row, depth }) => ({
      id: row.id, title: row.title || '(untitled)', depth, sections: sectionCount(row),
    }));

    if (!options.yes) {
      output({
        id,
        willDelete: plan,
        message: `Dry run: ${plan.length} page${plan.length === 1 ? '' : 's'} would be deleted`
          + `${plan.length > 1 ? ` (this page and ${plan.length - 1} descendant${plan.length === 2 ? '' : 's'})` : ''}.`
          + ' Re-run with --yes to delete.',
      }, options);
      return;
    }

    const ids = plan.map((p) => p.id);
    await falcor.call(['dms', 'data', 'delete'], [config.app, pageType, ...ids]);

    output({ id, deleted: plan, message: ids.length === 1 ? 'Page deleted' : `${ids.length} pages deleted (the page and its descendants)` }, options);
  } catch (error) {
    outputError(error);
  }
}

export default { list, show, dump, create, update, syncRoom, publish, unpublish, remove, createPageRow, publishPageRow };
