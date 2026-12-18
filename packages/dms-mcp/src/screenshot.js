/**
 * page_screenshot (dms planning/tasks/completed/agent-design-systems-full-method.md, P8): the server renders a page of
 * the site, or a file of a static app, in headless Chromium and returns the images (dms-server src/screenshot), so
 * the agent can look at what it made. Works the same over stdio and remote MCP: the server does the rendering.
 *
 *   POST /_dms/screenshot/<app> { path | static_app + file, widths, full_page, y, as_user, draft, source, site_origin }
 *
 * A site page never published has nothing for visitors, so it is rendered from its draft: its edit route, signed in
 * as the caller (design_to_live_page_round_2.md, P4). `draft: true` does the same for a published page's unpublished
 * changes, `draft: false` never. The summary says which it showed: `rendered: "draft" | "published"`.
 */
import { getInstance } from '@availabs/dms/src/utils/type-utils.js';
import { findStaticApp } from './site.js';
import { pageAtPath } from './pages.js';
import { api } from './themes.js';

const WIDTHS = { desktop: [1280], mobile: [390], both: [1280, 390] };

/**
 * @returns {Promise<{ summary: object, images: { data: string, mimeType: string }[] }>}
 */
export async function pageScreenshot(config, { path, app, file, source, width = 'both', full_page, y, as_user, draft }) {
  if ((path == null || path === '') === (app == null || app === '')) throw new Error('Give path (a page of the site, e.g. "/home") or app (a static app, with file).');
  const widths = WIDTHS[width];
  if (!widths) throw new Error('width: "desktop" (1280 px), "mobile" (390 px) or "both".');
  const body = { widths, ...(full_page ? { full_page: true } : {}), ...(y ? { y } : {}), ...(as_user ? { as_user: true } : {}) };
  let page = null;
  let asDraft = false;
  if (app != null && app !== '') {
    if (draft) throw new Error('draft: a site page only; a static app shows its working files (source "working").');
    const pattern = await findStaticApp(config, String(app));
    Object.assign(body, { static_app: getInstance(pattern.type), ...(file ? { file: String(file) } : {}), ...(source ? { source } : {}) });
  } else {
    page = await pageAtPath(config, String(path)).catch(() => null);
    if (draft === true && !page) throw new Error(`draft: ${path} isn't a page of a pages pattern here (page_read gives a page's url).`);
    asDraft = !!page && draft !== false && (draft === true || page.state === 'draft');
    if (asDraft && /^[a-z][a-z0-9+.-]*:|^\/\//i.test(String(path))) {
      // a full URL: keep its origin, swap the path for the editor's
      const u = new URL(String(path));
      u.pathname = page.edit_path;
      body.path = u.href;
    } else body.path = asDraft ? page.edit_path : String(path);
    if (asDraft) Object.assign(body, { as_user: true, draft: true });
    body.site_origin = String(config.publicHost || config.host);
  }
  let r;
  try {
    r = await api(config, 'POST', `/_dms/screenshot/${encodeURIComponent(config.app)}`, body);
  } catch (e) {
    if (e.status === 404 && /Cannot POST/i.test(e.message)) throw new Error('This server has no screenshot route (an older dms-server). Ask the person to look at the page and describe it.');
    throw e;
  }
  const images = r.images.map((i) => ({ data: i.data, mimeType: i.mime }));
  // which the shot shows: the draft (the editor stayed on its route) or the published page
  let rendered = null;
  if (page) {
    if (!asDraft) rendered = 'published';
    else if (r.rendered) rendered = r.rendered;
    else rendered = r.images.every((i) => /\/edit\//.test(new URL(i.final_url || r.url, 'http://x').pathname)) ? 'draft' : 'published';
  }
  const chromeShown = asDraft && rendered === 'draft' && !r.images.some((i) => i.edit_chrome_hidden > 0);
  const summary = {
    url: r.url, rendered_as: r.rendered_as, ...(rendered ? { rendered } : {}), ...(r.source ? { source: r.source } : {}),
    ...(asDraft && rendered === 'draft' ? {
      note: `The draft of ${page.title || 'the page'}${page.state === 'draft' ? ', never published: visitors see nothing at its address until page_publish' : ': page_publish shows these changes to visitors'}.`
        + (chromeShown ? ' Rendered through the page editor: its bar at the bottom and its + rows between bands are the editor\'s, not the page\'s.' : '')
        + ' In the draft view the nav lists unpublished pages too, each marked with a * after its title: visitors see '
        + 'neither the mark nor those pages until page_publish.',
    } : {}),
    ...(asDraft && rendered === 'published' ? {
      note: page.state === 'draft'
        ? 'This page was never published, and you may not edit it: you see what visitors see, nothing but the site around it.'
        : 'You may not edit this page, so this is the published page, not its draft.',
    } : {}),
    ...(!asDraft && page && page.state === 'draft' ? { note: 'This page was never published: visitors see nothing but the site around it (leave draft out to see its draft).' } : {}),
    ...(!asDraft && page && page.state !== 'draft' && page.has_unpublished_changes ? { note: 'The published page; it has unpublished changes (draft: true shows them).' } : {}),
    images: r.images.map((i) => ({
      width: i.width, height: i.height, page_height: i.page_height, status: i.status,
      ...(i.truncated ? { truncated: true } : {}), ...(i.scaled ? { scaled_to_width: i.image_width } : {}),
      ...(i.blocked && i.blocked.length ? { blocked: i.blocked } : {}),
    })),
    look_for: 'Compare each image with DIRECTION.md: is the central idea visible at a glance, does every signature detail show, '
      + 'does the 390 px one stack and read well? List what is wrong, fix it, and screenshot again.',
  };
  return { summary, images };
}
