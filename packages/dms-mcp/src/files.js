/**
 * Files into a static app or a theme draft from outside the agent (dms planning/tasks/current/
 * agent-design-systems-full-method.md, P7). An agent in a chat app can't read the person's disk or download a
 * font; the server does both for it (dms-server src/file_intake):
 *
 *   upload link   POST /_dms/files/<app>/upload_links { into, note?, folder? } → a page on the site where the
 *                 signed-in person drops files; they arrive as the target's files
 *   import        POST /_dms/files/<app>/import { url, into, path? } → the server fetches an https file (or a font
 *                 stylesheet's font files) into the target, guarded against private addresses
 *   copy          between a static app and a theme draft, through the ordinary row writes (here, no route)
 *
 * `into` as the tools take it: { app: "<static app name, slug or id>" } or { theme_draft: "<draft name>" }.
 * Every call is the signed-in user's; the server judges each.
 */
import { getInstance } from '@availabs/dms/src/utils/type-utils.js';
import { findStaticApp, listFiles, writeFile } from './site.js';
import { api, readDraftRow, writeDraft } from './themes.js';

const publicHost = (config) => String(config.publicHost || config.host).replace(/\/+$/, '');

/** The server's target for `into`, and a name to show. */
async function resolveInto(config, into) {
  const i = into && typeof into === 'object' ? into : {};
  if (i.app != null && i.theme_draft != null) throw new Error('into: one of app or theme_draft, not both.');
  if (i.app != null) {
    const pattern = await findStaticApp(config, String(i.app));
    return { server: { static_app: getInstance(pattern.type) }, kind: 'static_app', pattern, name: pattern.data.name };
  }
  if (i.theme_draft != null) {
    const row = await readDraftRow(config, String(i.theme_draft));
    return { server: { theme_draft: row.id }, kind: 'theme_draft', row, name: row.data.name };
  }
  throw new Error('into: { app: "<static app>" } or { theme_draft: "<draft name>" }.');
}

const listTool = (t) => (t.kind === 'static_app'
  ? `static_app_list_files { app: "${t.name}" }`
  : `theme_draft_read { name: "${t.name}" }`);

/** A link for the person to upload files into the target. */
export async function uploadLink(config, { into, note, folder }) {
  const t = await resolveInto(config, into);
  const r = await api(config, 'POST', `/_dms/files/${encodeURIComponent(config.app)}/upload_links`, {
    into: t.server, ...(note ? { note } : {}), ...(folder ? { folder } : {}),
  });
  const url = `${publicHost(config)}${r.path}`;
  const minutes = Math.max(1, Math.round((Date.parse(r.expires_at) - Date.now()) / 60000));
  return {
    url, expires_at: r.expires_at, target: r.target, accepts: r.accepts, max_bytes: r.max_bytes,
    tell_the_user: `Open ${url} in a browser where you are signed in to the site, and drop your files there `
      + `(${r.accepts.join(', ')}; up to ${Math.round(r.max_bytes / 104857.6) / 10} MB each). The link works for you only, for ${minutes} minutes.`,
    then: `When they say they are done, ${listTool(t)} shows what arrived (images go in images/, fonts in fonts/${folder ? `, or in ${folder}/` : ''}).`,
  };
}

/** Fetch an https file (or a font stylesheet's fonts) into the target, on the server. */
export async function importFile(config, { url, into, path }) {
  if (typeof url !== 'string' || !/^https:\/\//i.test(url)) throw new Error('url: an https:// address.');
  const t = await resolveInto(config, into);
  return api(config, 'POST', `/_dms/files/${encodeURIComponent(config.app)}/import`, { url, into: t.server, ...(path ? { path } : {}) });
}

/** The files of a target: Map(path → Buffer). */
async function filesOf(config, t) {
  if (t.kind === 'static_app') {
    const all = await listFiles(config, t.pattern, { withContent: true });
    return new Map(all.map((f) => [f.path, f.encoding === 'base64' ? Buffer.from(f.content || '', 'base64') : Buffer.from(String(f.content || ''), 'utf8')]));
  }
  const files = t.row.data.files || {};
  return new Map(Object.entries(files).map(([p, f]) => [p, Buffer.from((f && f.content) || '', 'base64')]));
}

/**
 * Copy files from one target to another (a design system's static app ↔ a theme draft). `paths`: files or
 * folders ("fonts/"); none means every font and image. A theme draft takes fonts and images only.
 */
export async function copyFiles(config, { from, to, paths }) {
  const src = await resolveInto(config, from);
  const dst = await resolveInto(config, to);
  if (src.kind === dst.kind && src.name === dst.name) throw new Error('from and to are the same.');
  const have = await filesOf(config, src);
  const want = Array.isArray(paths) && paths.length ? paths.map(String) : null;
  const MEDIA = /\.(woff2?|ttf|otf|png|jpe?g|gif|webp|avif|svg|ico)$/i;
  const picked = [...have.keys()].filter((p) => (want
    ? want.some((w) => (w.endsWith('/') ? p.startsWith(w) : p === w.replace(/^\.\//, '')))
    : MEDIA.test(p)));
  if (want) {
    const missing = want.filter((w) => !picked.some((p) => (w.endsWith('/') ? p.startsWith(w) : p === w.replace(/^\.\//, ''))));
    if (missing.length) throw new Error(`Not in ${src.name}: ${missing.join(', ')}. ${listTool(src)} lists its files.`);
  }
  if (!picked.length) throw new Error(`${src.name} has no fonts or images to copy.`);
  if (dst.kind === 'theme_draft') {
    const notMedia = picked.filter((p) => !MEDIA.test(p) || /\.ico$/i.test(p));
    if (notMedia.length) throw new Error(`A theme draft takes fonts and images only (woff2, woff, ttf, otf, png, jpg, gif, webp, avif, svg): ${notMedia.join(', ')}.`);
    const files = Object.fromEntries(picked.map((p) => [p, have.get(p).toString('base64')]));
    const r = await writeDraft(config, { name: dst.name, files });
    return {
      copied: picked, to: { theme_draft: dst.name },
      note: `The theme names each as "./<path>", e.g. "./${picked[0]}".`, publish_blockers: r.publish_blockers, warnings: r.warnings,
    };
  }
  const out = [];
  for (const p of picked) out.push(await writeFile(config, dst.pattern, p, have.get(p), 'base64'));
  return { copied: out.map((r) => r.path), to: { app: dst.name }, files: out };
}
