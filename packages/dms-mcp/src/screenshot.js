/**
 * page_screenshot (dms planning/tasks/current/agent-design-systems-full-method.md, P8): the server renders a page of
 * the site, or a file of a static app, in headless Chromium and returns the images (dms-server src/screenshot), so
 * the agent can look at what it made. Works the same over stdio and remote MCP: the server does the rendering.
 *
 *   POST /_dms/screenshot/<app> { path | static_app + file, widths, full_page, y, as_user, source, site_origin }
 */
import { getInstance } from '@availabs/dms/src/utils/type-utils.js';
import { findStaticApp } from './site.js';
import { api } from './themes.js';

const WIDTHS = { desktop: [1280], mobile: [390], both: [1280, 390] };

/**
 * @returns {Promise<{ summary: object, images: { data: string, mimeType: string }[] }>}
 */
export async function pageScreenshot(config, { path, app, file, source, width = 'both', full_page, y, as_user }) {
  if ((path == null || path === '') === (app == null || app === '')) throw new Error('Give path (a page of the site, e.g. "/home") or app (a static app, with file).');
  const widths = WIDTHS[width];
  if (!widths) throw new Error('width: "desktop" (1280 px), "mobile" (390 px) or "both".');
  const body = { widths, ...(full_page ? { full_page: true } : {}), ...(y ? { y } : {}), ...(as_user ? { as_user: true } : {}) };
  if (app != null && app !== '') {
    const pattern = await findStaticApp(config, String(app));
    Object.assign(body, { static_app: getInstance(pattern.type), ...(file ? { file: String(file) } : {}), ...(source ? { source } : {}) });
  } else {
    Object.assign(body, { path: String(path), site_origin: String(config.publicHost || config.host) });
  }
  let r;
  try {
    r = await api(config, 'POST', `/_dms/screenshot/${encodeURIComponent(config.app)}`, body);
  } catch (e) {
    if (e.status === 404 && /Cannot POST/i.test(e.message)) throw new Error('This server has no screenshot route (an older dms-server). Ask the person to look at the page and describe it.');
    throw e;
  }
  const images = r.images.map((i) => ({ data: i.data, mimeType: i.mime }));
  const summary = {
    url: r.url, rendered_as: r.rendered_as, ...(r.source ? { source: r.source } : {}),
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
