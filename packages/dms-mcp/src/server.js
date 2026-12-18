/**
 * The dms MCP server: its tools, for an agent working on one DMS app as the user who approved it.
 * Task: dms planning/tasks/current/dms-mcp-server.md (the Tools table is the spec).
 *
 * Every tool reads the config fresh (./config.js), so a sign-in or a changed .env takes effect at once.
 * Nothing here may write to stdout: that is the protocol's channel.
 */
import { readFileSync } from 'fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  startDeviceLogin, waitForDeviceLogin, whoami, logout, readSession, sessionPath,
} from '@availabs/dms-cli/src/session.js';
import { currentConfig } from './config.js';
import { listDocs, readDoc, NEXT_PAGES } from './docs.js';
import {
  siteAndPatterns, describePattern, findStaticApp, listFiles, readFile, writeFile, deleteFile, pushDir,
  appUrls, checkApp, listRecords, getRecord, createStaticApp, releaseCall, hostSite,
} from './site.js';
import { getInstance } from '@availabs/dms/src/utils/type-utils.js';
import { createDesignSystem } from './site.js';
import { checkDesign } from './design_check.js';
import { writeDraft, readDraft, checkDraft, previewDraft, publishDraft, useTheme, setSiteName } from './themes.js';
import { uploadLink, importFile, copyFiles } from './files.js';
import { pageScreenshot } from './screenshot.js';
import {
  createPagePattern, sectionTypes, createPage, updatePage, readPage, addSection, updateSection, removeSection, removeBand, publishPage, pageUrl,
} from './pages.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const ok = (value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] });
const failed = (e, remote) => ({ isError: true, content: [{ type: 'text', text: refusalText(e, remote) }] });

// The server's refusals arrive as "Falcor request failed (403): {json}": say them plainly.
function refusalText(e, remote = false) {
  const msg = e?.message || String(e);
  const m = /Falcor request failed \((\d+)\): ([\s\S]*)$/.exec(msg);
  if (!m) return msg;
  let detail = m[2];
  try { const j = JSON.parse(detail); detail = j.error || j.message || detail; } catch { /* text */ }
  if (m[1] === '401') return `Not signed in: ${detail}. ${remote ? 'Reconnect the DMS connector to sign in again.' : 'Use dms_login.'}`;
  if (m[1] === '403') return `Refused by the server: ${detail}`;
  return `The server answered ${m[1]}: ${detail}`;
}

/**
 * @param {object} [options]
 * @param {() => object} [options.getConfig] the config for one tool call (default: ./config.js, for stdio)
 * @param {boolean} [options.remote] served over HTTP by dms-server (./http.js): the connector signs the user
 *   in with OAuth, so the stdio sign-in tools (dms_login, dms_login_status, dms_logout) are not offered, nor
 *   any tool that reads or writes a local folder (static_app_push_dir): there it would be the server's disk.
 *   Register such a tool with `local.registerTool`. In remote mode `config.host` is the API on the server's
 *   own machine; a URL shown to the user is built on `config.publicHost || config.host`.
 * @returns {McpServer}
 */
export function createDmsMcpServer({ getConfig = currentConfig, remote = false } = {}) {
  const server = new McpServer({ name: 'dms', version });
  // every tool below is wrapped in this: the call's config, and the server's refusals said plainly
  const tool = (fn) => async (args) => {
    try { return ok(await fn(args || {}, await getConfig())); } catch (e) { return failed(e, remote); }
  };
  // the stdio-only tools register here: a no-op when remote
  const local = remote ? { registerTool() {} } : server;
  // the sign-in this process started, until it is answered
  let pending = null;

  // ---- sign-in ------------------------------------------------------------------------------------------

  local.registerTool('dms_login', {
    title: 'Sign in by browser approval',
    description: 'Start a sign-in to the DMS site. Returns a URL and a code: show both to the user, who opens the URL '
      + 'in a browser where they are signed in to the site and approves. You never see or send a password. '
      + 'Then call dms_login_status until it says approved. The token is kept in .dms/agent-session.json.',
    inputSchema: { force: z.boolean().optional().describe('Start a new sign-in even if one is stored') },
  }, tool(async ({ force }, config) => {
    if (!config.app) throw new Error('No app: set DMS_APP (or VITE_DMS_APP in the app\'s .env).');
    if (!force && config.authToken) {
      try {
        const who = await whoami({ host: config.host, token: config.authToken, project: config.app });
        return { state: 'already_signed_in', email: who.email, project: who.project, note: 'Pass force: true to sign in again.' };
      } catch { /* a dead token: sign in again */ }
    }
    const start = await startDeviceLogin({ host: config.host, app: config.app, type: config.type, clientName: 'dms-mcp (agent)' });
    const entry = { start, state: 'pending', host: config.host, app: config.app };
    entry.done = waitForDeviceLogin({ host: config.host, app: config.app, start })
      .then((r) => { entry.state = r.state; entry.session = r.session; entry.path = r.path; })
      .catch((e) => { entry.state = 'error'; entry.error = e.message; });
    pending = entry;
    return {
      state: 'pending',
      verification_url: start.verification_url,
      user_code: start.user_code,
      expires_in: start.expires_in,
      tell_the_user: `Open ${start.verification_url} and approve code ${start.user_code} (valid ${Math.round(start.expires_in / 60)} minutes).`,
    };
  }));

  local.registerTool('dms_login_status', {
    title: 'Sign-in status',
    description: 'Whether the sign-in started by dms_login was approved, denied or expired. Pass wait_seconds to wait for an answer.',
    inputSchema: { wait_seconds: z.number().int().min(0).max(120).optional() },
  }, tool(async ({ wait_seconds }) => {
    if (!pending) {
      const s = readSession();
      return s?.token ? { state: 'signed_in', email: s.email, project: s.project, session_file: sessionPath() } : { state: 'none' };
    }
    if (pending.state === 'pending' && wait_seconds) {
      await Promise.race([pending.done, new Promise((r) => setTimeout(r, wait_seconds * 1000))]);
    }
    const out = { state: pending.state };
    if (pending.state === 'pending') Object.assign(out, { verification_url: pending.start.verification_url, user_code: pending.start.user_code });
    if (pending.state === 'approved') Object.assign(out, { email: pending.session.email, project: pending.session.project, session_file: pending.path });
    if (pending.error) out.error = pending.error;
    if (pending.state !== 'pending') pending = null;
    return out;
  }));

  server.registerTool('dms_whoami', {
    title: 'Who the agent acts as',
    description: 'The signed-in user (checked with the server), the site and app the tools work on.',
    inputSchema: {},
  }, tool(async (_args, config) => {
    const where = { host: config.publicHost || config.host, app: config.app, site_type: config.type };
    if (!config.authToken) return { signed_in: false, ...where };
    try {
      return { signed_in: true, ...where, ...(await whoami({ host: config.host, token: config.authToken, project: config.app })) };
    } catch (e) {
      return { signed_in: false, ...where, problem: e.message };
    }
  }));

  local.registerTool('dms_logout', {
    title: 'Sign out',
    description: 'Forget the stored sign-in. everywhere: also end every session of this user on every device, '
      + 'their browser included (ask the user first).',
    inputSchema: { everywhere: z.boolean().optional() },
  }, tool(async ({ everywhere }) => logout({ everywhere: !!everywhere })));

  // ---- guides -------------------------------------------------------------------------------------------

  server.registerTool('docs_list', {
    title: 'List the DMS guides',
    description: 'The guides the installed DMS packages ship (READMEs, docs/), the app\'s AGENTS.md, and the skills: '
      + 'the step-by-step how-to guides (skills/<name>.md; start at skills/README.md, the index) and the index of their '
      + 'worked examples (skills/examples/README.md). The example files are too many to list here: pass folder '
      + '(e.g. "skills/examples/themes") to list the files under it, images and fonts marked binary. Read one with docs_read.',
    inputSchema: {
      folder: z.string().optional().describe('A folder under the skills, e.g. "skills/examples/themes/wcdb": list its files instead'),
    },
  }, tool(async ({ folder }) => {
    const r = listDocs({ folder });
    return Array.isArray(r) ? r.map(({ id, title, bytes }) => ({ id, title, bytes })) : r;
  }));

  server.registerTool('docs_read', {
    title: 'Read a DMS guide',
    description: 'One guide by its id from docs_list, in lines from offset (400 at a time by default). Any text file '
      + 'under the skills reads by skills/<path>: a link a skill writes as ./examples/themes/x.js is the id '
      + 'skills/examples/themes/x.js (or pass the link as id with from: the skill it is in, e.g. a link ../card-layout.md '
      + 'from skills/examples/README.md). Binary files (images, fonts, map tiles) are listed by docs_list, not read.',
    inputSchema: {
      id: z.string(),
      from: z.string().optional().describe('The skill a relative link (./x, ../x) was found in, e.g. "skills/card-layout.md"'),
      offset: z.number().int().min(0).optional(),
      limit: z.number().int().min(1).max(2000).optional(),
    },
  }, tool(async ({ id, from, offset, limit }) => readDoc(id, { offset, limit, from })));

  // ---- site reads ---------------------------------------------------------------------------------------

  server.registerTool('site_tree', {
    title: 'The site and its patterns',
    description: 'The site row and each pattern on it (name, type, address), as the signed-in user sees them.',
    inputSchema: {},
  }, tool(async (_args, config) => {
    const { site, patterns } = await siteAndPatterns(config);
    return {
      host: config.publicHost || config.host, app: config.app,
      site: { id: +site.id, type: site.type, name: site.data.site_name || site.data.name },
      patterns: patterns.map(describePattern),
    };
  }));

  server.registerTool('pattern_list', {
    title: 'List patterns',
    description: 'The site\'s patterns, optionally only one pattern_type (page, datasets, static_app, ...).',
    inputSchema: { pattern_type: z.string().optional() },
  }, tool(async ({ pattern_type }, config) => {
    const { patterns } = await siteAndPatterns(config);
    return patterns.map(describePattern).filter((p) => !pattern_type || p.pattern_type === pattern_type);
  }));

  // ---- static apps --------------------------------------------------------------------------------------

  const appArg = z.string().optional().describe('The static app (pattern name, slug or id); optional when the site has one');

  server.registerTool('static_app_create', {
    title: 'Add a static app',
    description: 'Add a static_app pattern to the site: an app made of files (index.html, scripts, styles) '
      + 'served in a sandboxed frame. Needs the rights to change the site\'s pattern list (a site admin).'
      + ' How to write one (manifest, bridge, record rules, a full example): docs_read dms/docs/static-apps.md.',
    inputSchema: { name: z.string(), base_url: z.string().optional().describe('Its address on the site, e.g. /tasks') },
  }, tool(async ({ name, base_url }, config) => createStaticApp(config, { name, base_url })));

  server.registerTool('static_app_list_files', {
    title: 'List an app\'s files',
    description: 'Each file of a static app: path, type, size, sha256.',
    inputSchema: { app: appArg },
  }, tool(async ({ app }, config) => listFiles(config, await findStaticApp(config, app))));

  server.registerTool('static_app_read_file', {
    title: 'Read an app file',
    description: 'One file of a static app. Text files come back as text; others as base64.',
    inputSchema: { app: appArg, path: z.string() },
  }, tool(async ({ app, path }, config) => readFile(config, await findStaticApp(config, app), path)));

  // what a write changes, once an app has been published (releases: publish-to-the-hub.md D4)
  const workingCopy = ' Writes go to the app\'s working files. Until the app is first published, visitors see the working '
    + 'files as they are written; once it has been published, visitors see the last published version and your '
    + 'changes stay private until static_app_publish.';

  server.registerTool('static_app_write_file', {
    title: 'Write an app file',
    description: 'Create or replace one file of a static app. encoding: utf8 (default) or base64 for binary files.' + workingCopy + ' '
      + 'An app needs dms-app.json (name, entry, kinds) and an entry HTML that loads /_app/_dms/bridge.js. How to write one (manifest, bridge, record rules, a full example): docs_read dms/docs/static-apps.md.',
    inputSchema: { app: appArg, path: z.string(), content: z.string(), encoding: z.enum(['utf8', 'base64']).optional() },
  }, tool(async ({ app, path, content, encoding }, config) => writeFile(config, await findStaticApp(config, app), path, content, encoding)));

  server.registerTool('static_app_delete_file', {
    title: 'Delete an app file',
    description: 'Delete one file of a static app.' + workingCopy,
    inputSchema: { app: appArg, path: z.string() },
  }, tool(async ({ app, path }, config) => deleteFile(config, await findStaticApp(config, app), path)));

  local.registerTool('static_app_push_dir', { // reads a local folder: never over HTTP, where it would be the server's disk
    title: 'Push a folder to an app',
    description: 'Make a static app\'s files match a local folder: adds new files, changes changed ones and removes '
      + 'files the folder no longer has (keep_missing: true to keep them). Dotfiles and node_modules are skipped.' + workingCopy,
    inputSchema: { app: appArg, dir: z.string(), keep_missing: z.boolean().optional(), dry_run: z.boolean().optional() },
  }, tool(async ({ app, dir, keep_missing, dry_run }, config) =>
    pushDir(config, await findStaticApp(config, app), dir, { keepMissing: !!keep_missing, dryRun: !!dry_run })));

  server.registerTool('static_app_url', {
    title: 'Where to open an app',
    description: 'The site address that shows the app, and where its files are served.',
    inputSchema: { app: appArg },
  }, tool(async ({ app }, config) => appUrls(config, await findStaticApp(config, app))));

  server.registerTool('static_app_check', {
    title: 'Check an app',
    description: 'Check a static app before calling it done: the manifest, the entry file and the bridge, files the '
      + 'HTML references, record kinds used but not declared, and that the entry is served from the content origin. '
      + 'Returns ok, problems (must fix) and warnings. It doesn\'t run the app\'s scripts. It checks the working files; '
      + 'once the app has been published, visitors see the last published version until static_app_publish.',
    inputSchema: { app: appArg },
  }, tool(async ({ app }, config) => checkApp(config, await findStaticApp(config, app))));


  // ---- publishing (releases: publish-to-the-hub.md P5; endpoints in dms/docs/static-apps.md) ---------------------

  const nameArg = z.string().optional().describe('The static app (pattern name, slug or id); optional when the site has one');
  const publishGuide = ' How publishing works: docs_read dms/docs/publishing.md.';
  // the app and its instance; a refusal said plainly (the email hold has its own words)
  const releaseOf = async (config, name, op, body) => {
    const pattern = await findStaticApp(config, name);
    const instance = getInstance(pattern.type);
    try {
      return { pattern, instance, result: await releaseCall(config, instance, op, body) };
    } catch (e) {
      if (e.code === 'email_unverified') {
        throw new Error('Publishing is on hold until the account\'s email address is confirmed. Tell the user to open the '
          + 'link in the email the hub sent when they signed up (and check spam), then try again. The working files are kept.');
      }
      throw e;
    }
  };
  const pageUrlOf = (config, pattern) => {
    const base = pattern.data.base_url ? `/${String(pattern.data.base_url).replace(/^\/+/, '')}` : `/${getInstance(pattern.type)}`;
    return `${config.publicHost || config.host}${base}`;
  };

  server.registerTool('static_app_publish', {
    title: 'Publish an app',
    description: 'Publish a static app\'s working files as a new numbered version and make it the one visitors see, '
      + 'signed out too. Versions never change; static_app_rollback makes an older one live again. Run static_app_check '
      + 'first, and ask the user before publishing. note: a short description kept with the version. Needs edit-app on '
      + 'the app. On a hub, an account whose email isn\'t confirmed yet is held.' + publishGuide,
    inputSchema: { name: nameArg, note: z.string().max(500).optional() },
  }, tool(async ({ name, note }, config) => {
    const { pattern, instance, result } = await releaseOf(config, name, 'publish', note ? { note } : {});
    return { instance, ...result, page_url: pageUrlOf(config, pattern) };
  }));

  server.registerTool('static_app_releases', {
    title: 'An app\'s versions',
    description: 'A static app\'s published versions, newest first (version, note, who, when, file count), and which '
      + 'one is live (null: never published, so visitors see the working files).',
    inputSchema: { name: nameArg },
  }, tool(async ({ name }, config) => {
    const { instance, result } = await releaseOf(config, name, 'releases');
    return { instance, ...result };
  }));

  server.registerTool('static_app_rollback', {
    title: 'Roll an app back',
    description: 'Make an older published version of a static app live again (version omitted: the one before the live '
      + 'one). Nothing is deleted; the working files are unchanged. Ask the user first.',
    inputSchema: { name: nameArg, version: z.number().int().min(1).optional() },
  }, tool(async ({ name, version }, config) => {
    const { pattern, instance, result } = await releaseOf(config, name, 'rollback', version ? { version } : {});
    return { instance, ...result, page_url: pageUrlOf(config, pattern) };
  }));

  server.registerTool('static_app_preview', {
    title: 'Preview an app\'s working files',
    description: 'A link to a static app\'s working files (changes not yet published), good for an hour. Whoever has the '
      + 'link can open it until then: give it only to the user. The site page with ?preview=working shows the same to a '
      + 'signed-in editor.',
    inputSchema: { name: nameArg },
  }, tool(async ({ name }, config) => {
    const { pattern, instance, result } = await releaseOf(config, name, 'preview');
    return { instance, ...result, page_preview_url: `${pageUrlOf(config, pattern)}?preview=working` };
  }));

  server.registerTool('hub_signup_link', {
    title: 'Where to sign up',
    description: 'The sign-up page of the hub this server belongs to, where a person makes an account and their own '
      + 'site. Give the link to the user: they must open it and fill it in themselves. An agent never creates '
      + 'accounts or types passwords.' + publishGuide,
    inputSchema: {},
  }, tool(async (_args, config) => {
    const site = await hostSite(config.host, { publicHost: config.publicHost });
    if (!site) throw new Error(`${config.publicHost || config.host} didn't say where to sign up (an older server, or not a hub).`);
    if (!site.signup_url) return { signup_url: null, note: 'This server takes no sign-ups (it isn\'t a hub). The site\'s admin adds accounts.' };
    return {
      signup_url: site.signup_url,
      tell_the_user: `Open ${site.signup_url} and fill in the form yourself: it makes your account and your site. `
        + 'Then connect to your site\'s address (or run dms login --host <that address>) and I can publish to it.',
    };
  }));

  // ---- design systems -----------------------------------------------------------------------------------

  const directionShape = z.union([
    z.string().describe('Markdown with the headings ## Central idea, ## Signature details, ## Type and color, ## References, ## What it is not'),
    z.object({
      central_idea: z.string().describe('The one sentence the whole brand hangs on'),
      signature_details: z.array(z.union([z.string(), z.object({
        name: z.string(), slug: z.string().optional().describe('Its marker name: lowercase and underscores, e.g. "torn_edge"'),
        what: z.string().describe('What it is and how it carries the idea'), where: z.string().optional(), theme: z.string().optional().describe('How the theme carries it: classes, tokens, a font, an image'),
      })])).describe('Three to five'),
      type_and_color: z.string().optional(), type: z.string().optional(), color: z.string().optional(),
      references: z.array(z.string()).describe('Two or three sites, styles or objects, and what to take from each'),
      not: z.array(z.string()).describe('What the brand is not'),
    }),
  ]);

  server.registerTool('design_create', {
    title: 'Start a design system',
    description: 'Add a static app holding a design system: DIRECTION.md (from `direction`, required) and a full '
      + 'wireframe starter laid out as the lab\'s method: index.html (overview), README.md, tokens.js (one @theme block), '
      + '_shared.css, ds-nav.js (the one navigation), design-system/theme.html, layouts.html, grid.html, components.html '
      + '(every UI primitive, each marked data-primitive="<Name>"), patterns.html, and pages/home.html. Every page is shaped '
      + 'as a DMS page (Layout, LayoutGroups, sections on the column grid) but drawn as a grey wireframe with neutral copy: '
      + 'a skeleton to redesign from the direction, not a look to recolor. Before calling it, write the direction (the central '
      + 'idea in one sentence, three to five signature details, type and color intent, two or three references, what the brand '
      + 'is not), show it to the user and wait for their reply: docs_read skills/designing-a-dms-design-system.md (§0.5). It refuses '
      + 'without one. Then change files with static_app_write_file, mark each signature detail where it shows '
      + '(data-signature="<slug>"), look at each page with page_screenshot and fix what is wrong, get fonts and the logo in with '
      + 'file_import or upload_link, and run design_check before calling it done. Needs the rights to change the site\'s '
      + 'pattern list. How to write one: docs_read skills/designing-a-dms-design-system.md.',
    inputSchema: {
      name: z.string().describe('The brand or design system name, e.g. "Harbor"'),
      base_url: z.string().optional().describe('Its address on the site, e.g. /design'),
      direction: directionShape.optional().describe('Required: the direction the user agreed to (markdown or fields)'),
    },
  }, tool(async ({ name, base_url, direction }, config) => createDesignSystem(config, { name, base_url, direction })));

  server.registerTool('design_check', {
    title: 'Check a design system',
    description: 'Check a design system\'s files against the done criteria a script can judge: every contract file '
      + 'exists; every page loads tokens.js, /_app/_dms/tailwind.js, ds-nav.js in that order; every link resolves; '
      + 'ds-nav.js lists every page once, so exactly one link is active on each; classes use tokens (no bg-[#...], '
      + 'text-[13px] or hex colors); every UI primitive appears in components.html (data-primitive markers); TopNav '
      + 'and SideNav show an active level-2 item and their indicator; layouts.html has the variants and both tables; '
      + 'pages/ sections sit on the grid grid.html documents; no page left as the scaffold or the wireframe (data-wireframe, '
      + 'the grey tokens); DIRECTION.md is complete, each signature detail shows on a page (data-signature) and the README '
      + 'cites it. Returns pass or fail per criterion, each failure with the file and the fix, plus one advisory criterion, '
      + 'looked_at: which pages were not screenshotted (page_screenshot, both widths) since their last change. It doesn\'t '
      + 'judge how the design looks: screenshot every page and review it with the user too.',
    inputSchema: { app: appArg },
  }, tool(async ({ app }, config) => checkDesign(config, await findStaticApp(config, app))));

  server.registerTool('page_screenshot', {
    title: 'Look at a page',
    description: 'Render a page in a browser on the server and return what it looks like, as images: at desktop width '
      + '(1280 px) and on a phone (390 px) by default. path: a page of the site ("/home", "/bakery/about"); or app (a static '
      + 'app, e.g. the design system) with file ("design-system/components.html"; default its entry). A static app shows '
      + 'its working files (what you just wrote) when you may edit it; source "live" shows what visitors see. Signed out by '
      + 'default (what a visitor sees); as_user: true renders a site page as you. A page never published is rendered from its '
      + 'draft, signed in as you, when you may edit it (rendered: "draft" in the result; the editor\'s own controls may show); '
      + 'draft: true renders a published page\'s unpublished changes the same way, draft: false what visitors see. full_page: the whole page, cut at a few '
      + 'thousand px (tall pages come back small: look at the top with the default window, and lower parts with y). Use '
      + 'it after building each design page and the live page: list what is wrong against DIRECTION.md, fix it, and '
      + 'screenshot again (docs_read skills/designing-a-dms-design-system.md (§8.2)). Only this site\'s own pages; a few per minute.',
    inputSchema: {
      path: z.string().optional().describe('A page of the site, e.g. "/home"'),
      app: z.string().optional().describe('A static app (name, slug or id) instead of path'),
      file: z.string().optional().describe('With app: the file, e.g. "pages/home.html"'),
      source: z.enum(['working', 'live']).optional(),
      width: z.enum(['desktop', 'mobile', 'both']).optional().describe('Default both'),
      full_page: z.boolean().optional(),
      y: z.number().int().min(0).optional().describe('Without full_page: px from the top of the page to start the window at'),
      as_user: z.boolean().optional().describe('A site page rendered signed in as you'),
      draft: z.boolean().optional().describe('A site page\'s draft (default: only for a page never published)'),
    },
  }, async (args, extra) => {
    try {
      const { summary, images } = await pageScreenshot(await getConfig(), args || {});
      return { content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }, ...images.map((i) => ({ type: 'image', data: i.data, mimeType: i.mimeType }))] };
    } catch (e) { return failed(e, remote); }
  });

  // ---- themes (agent-themes-from-chat.md, P4) -------------------------------------------------------------

  const themeName = z.string().describe('The theme\'s name: lowercase letters, digits and underscores, e.g. "harbor"');
  const themeGuide = ' How to write a theme (shape, class strings, fonts, the publish steps): docs_read skills/translating-design-system-to-dms-theme.md.';

  server.registerTool('theme_draft_write', {
    title: 'Write a theme draft',
    description: 'Create or change a theme draft on the site: the theme object (Tailwind class strings by component, '
      + 'e.g. layout, topnav, sidenav, button, fonts: the library\'s key names, spelled exactly) and the fonts and images it uses. theme replaces the whole theme; files adds '
      + 'files ("fonts/brand.woff2": "<base64>") or removes them (null). The theme names a file as "./fonts/brand.woff2"; '
      + 'file_copy brings the design system\'s fonts and logo across (an SVG only as a plain drawing). '
      + 'A draft the server can\'t accept is refused with the reason. Returns what still blocks publishing (publish_blockers) '
      + 'and warnings. Needs Manage Themes on the site.' + themeGuide,
    inputSchema: {
      name: themeName,
      theme: z.any().optional().describe('The theme object (or its JSON text)'),
      files: z.record(z.string(), z.string().nullable()).optional().describe('"<path>": base64 bytes, or null to remove'),
    },
  }, tool(async ({ name, theme, files }, config) => writeDraft(config, { name, theme, files })));

  server.registerTool('theme_draft_read', {
    title: 'Read a theme draft',
    description: 'One theme draft: its theme and its files (path and size). Without a name, the site\'s drafts.',
    inputSchema: { name: themeName.optional() },
  }, tool(async ({ name }, config) => readDraft(config, { name })));

  server.registerTool('theme_check', {
    title: 'Check a theme draft',
    description: 'Check a draft before publishing: problems (must fix), warnings, the version a publish would make, '
      + 'the versions already published and how many classes the per-site CSS will get. With a design system (design, '
      + 'or the site\'s only static app with design-system/components.html), it also warns about each theme key the '
      + 'design covers but the theme leaves at the library default (layout, layoutGroup, topnav, sidenav, '
      + 'pages.sectionArray, the primitives in components.html), naming each key.',
    inputSchema: { name: themeName, design: z.string().optional().describe('The design system\'s static app (name, slug or id)') },
  }, tool(async ({ name, design }, config) => checkDraft(config, { name, design })));

  server.registerTool('theme_preview', {
    title: 'Preview a theme draft',
    description: 'A link to a page of the site with the draft applied, for the signed-in user only. Give it to the user. '
      + 'pattern: the page pattern to show it on (optional when the site has one); page: a page address within it.',
    inputSchema: { name: themeName, pattern: z.string().optional(), page: z.string().optional() },
  }, tool(async ({ name, pattern, page }, config) => previewDraft(config, { name, pattern, page })));

  server.registerTool('theme_publish', {
    title: 'Publish a theme',
    description: 'Publish a draft as a new version of its theme (a plugin release the server builds: data only, no code). '
      + 'Versions never change; sites already on the theme keep their version until site_use_theme switches them. '
      + 'version: optional x.y.z, else the next one. With a design system on the site (design, or the only one), it '
      + 'refuses while the theme leaves a key the design shows at the library default (theme_check lists them): write '
      + 'them, or name in keep_default each one whose default you checked, with the reason: what in the design matches '
      + 'the default, or why the site never shows it. The reasons come back in the result: tell the user. Needs manage-themes on the site.',
    inputSchema: {
      name: themeName,
      version: z.string().optional(),
      design: z.string().optional().describe('The design system\'s static app (name, slug or id)'),
      keep_default: z.union([z.record(z.string(), z.string()), z.array(z.string())]).optional()
        .describe('Theme keys left at the library default on purpose, each with its reason, e.g. { "map": "the site has no map sections" }'),
    },
  }, tool(async (args, config) => publishDraft(config, args)));

  server.registerTool('site_use_theme', {
    title: 'Use a published theme',
    description: 'Switch the site to a published version of a theme (latest when no version) and select it on a page '
      + 'pattern. Visitors then see it, signed out too. Needs activate-plugins on the site and edit-pattern on the pattern.',
    inputSchema: { name: themeName, version: z.string().optional(), pattern: z.string().optional() },
  }, tool(async ({ name, version, pattern }, config) => useTheme(config, { name, version, pattern })));

  server.registerTool('site_set_name', {
    title: 'Name the site',
    description: 'Set the site\'s name: the title beside the logo in the nav (a new site shows "Admin" there, the library '
      + 'logo\'s default) and the site\'s own name in the admin. Writes what the admin does: the site\'s site_name, and '
      + 'the logo title on each pages pattern (Pattern Editor → Theme → logo → title), so it shows whatever theme the '
      + 'pattern uses. logo_link: where the logo goes (default "/"; e.g. "/crumb" for a pattern at /crumb). Takes effect '
      + 'at once, with no publish. Needs the rights to edit the site and the patterns (a site admin).',
    inputSchema: {
      name: z.string().describe('The site\'s name, as visitors should read it ("Crumb Bakery")'),
      pattern: z.string().optional().describe('Only this pages pattern\'s logo (name, slug or id); default: every pages pattern'),
      logo_link: z.string().optional().describe('Where the logo links: a site path ("/crumb") or a full URL'),
    },
  }, tool(async ({ name, pattern, logo_link }, config) => setSiteName(config, { name, pattern, logo_link })));

  // ---- files in: uploads, imports, copies (agent-design-systems-full-method.md, P7) ------------------------

  const intoArg = z.object({
    app: z.string().optional().describe('A static app (name, slug or id), e.g. the design system'),
    theme_draft: z.string().optional().describe('A theme draft\'s name'),
  }).describe('Where the files go: { app } or { theme_draft }');
  const filesGuide = ' Which route to use when: docs_read dms/docs/files-in.md.';

  server.registerTool('upload_link', {
    title: 'Ask the user for files',
    description: 'You can\'t read the user\'s files or take an attachment into a tool; this gets them in. Returns a '
      + 'short-lived link to an upload page on the site: give it to the user, who opens it signed in to the site (as '
      + 'the account you work as) and drops logos, photos or font files. They are stored in the static app or theme '
      + 'draft named by into (images in images/, fonts in fonts/, unless folder says where). Only fonts (woff2, woff, '
      + 'ttf, otf) and images (png, jpg, webp, gif, svg, ico); an SVG only as a plain drawing (no script, nothing '
      + 'loaded from elsewhere). A theme draft must exist first (theme_draft_write). When the user says they are done, '
      + 'static_app_list_files or theme_draft_read shows what arrived. Needs the right to change the target.' + filesGuide,
    inputSchema: {
      into: intoArg,
      note: z.string().optional().describe('One line the page shows the user, e.g. "Your logo (SVG or PNG)"'),
      folder: z.string().optional().describe('Put the files in this folder instead, e.g. "brand"'),
    },
  }, tool(async ({ into, note, folder }, config) => uploadLink(config, { into, note, folder })));

  server.registerTool('file_import', {
    title: 'Fetch a file from the web',
    description: 'The server fetches an https file into a static app or theme draft: a font file, an image the user '
      + 'linked, or a font stylesheet. A Google Fonts CSS URL (https://fonts.googleapis.com/css2?family=Fraunces:wght@400;700&display=swap), '
      + 'or a Fontsource or Bunny stylesheet, is read for its @font-face rules: its latin woff2 files are stored under fonts/ '
      + 'and the answer gives font_face_css (a static app: paste it into _shared.css) or theme_fonts (a theme draft: '
      + 'put it in the theme\'s fonts list). Use this rather than linking fonts from another site: design-system pages '
      + 'can load only their own files. Only public https addresses; fonts and images only (svg only as a plain '
      + 'drawing); size-capped. path: where to store a single file (its extension follows the bytes), or a folder ending in "/".' + filesGuide,
    inputSchema: {
      url: z.string().describe('An https:// address'),
      into: intoArg,
      path: z.string().optional().describe('e.g. "images/logo.png", or a folder "brand/"'),
    },
  }, tool(async ({ url, into, path }, config) => importFile(config, { url, into, path })));

  server.registerTool('file_copy', {
    title: 'Copy files between a design system and a theme',
    description: 'Copy fonts and images between a static app (the design system) and a theme draft, either way, so a '
      + 'font or logo stored once serves both. paths: files or folders ("fonts/"); none copies every font and image. '
      + 'Files keep their paths; a theme names one as "./<path>" (e.g. logo.img: "./images/logo.svg").' + filesGuide,
    inputSchema: {
      from: intoArg,
      to: intoArg,
      paths: z.array(z.string()).optional(),
    },
  }, tool(async ({ from, to, paths }, config) => copyFiles(config, { from, to, paths })));

  // ---- pages (agent-themes-from-chat.md, P4b) -------------------------------------------------------------

  const pagesGuide = ' How to build a page (bands, sections, a landing page, drafts and publishing): docs_read skills/creating-pages-from-a-design-pattern.md.';
  // section_add's own: the pages skill and a finished page to copy from, before the first section (round 2, P7)
  const pagesFirst = ` Before your first section, read the pages skill first (docs_read ${NEXT_PAGES.skill}, §2 and §5.7.2-§5.7.5: bands, `
    + `buttons and their targets, eyebrows, anchors, the nav, the page's h1), then a finished landing page built with these tools (docs_read ${NEXT_PAGES.example}).`;
  const patternArg = z.string().optional().describe('The pages pattern (name, slug or id); optional when the site has one');
  const pageArg = z.union([z.string(), z.number()]).describe('The page: its id, or its url_slug within the pattern');

  server.registerTool('pattern_create', {
    title: 'Add a pages pattern',
    description: 'Add a pages pattern to the site, as the admin\'s Add pattern does: a set of pages at an address '
      + '(base_url) that authors edit in the page editor. theme: a theme published from this site (switched on and '
      + 'selected, as site_use_theme does) or another theme\'s name. Needs the rights to change the site\'s pattern list '
      + '(a site admin).' + pagesGuide,
    inputSchema: {
      name: z.string().describe('The pattern\'s name, e.g. "Harbor site"'),
      base_url: z.string().optional().describe('Its address on the site, e.g. / or /about. Default: /<name as a slug>'),
      theme: z.string().optional().describe('The theme to use, e.g. "harbor"'),
    },
  }, tool(async ({ name, base_url, theme }, config) => createPagePattern(config, { name, base_url, theme })));

  server.registerTool('section_types', {
    title: 'Section types for pages',
    description: 'The section types an agent can add to a page (rich text, Card, Spreadsheet, Graph, Filter, and those the '
      + 'app or theme adds) with the shape of each one\'s element_data, the bands (groups) a page has and how to add one, '
      + 'and each section\'s options. With pattern: the sizes, padding steps, heights, card fills, band styles and rich-text '
      + 'styles its theme offers, and the types already in use on it.' + pagesGuide,
    inputSchema: { pattern: patternArg },
  }, tool(async ({ pattern }, config) => sectionTypes(config, { pattern })));

  server.registerTool('page_create', {
    title: 'Add a page',
    description: 'Add a page to a pages pattern, as a draft: only editors see it until page_publish. The pattern\'s '
      + 'first page is its home page (shown at the pattern\'s address). The top nav lists the top-level pages that are '
      + 'published and not hide_in_nav, by index, labelled by title: one page per nav link, or a link page (nav_link) for a '
      + 'link to a section ("/#visit"). Returns its id, url_slug, addresses and the nav as it will read. '
      + 'Needs Create Page on the pattern.' + pagesGuide,
    inputSchema: {
      pattern: patternArg,
      title: z.string().describe('Its title, which is also its label in the nav'),
      slug: z.string().optional().describe('Its url_slug; default: from the title (welcome_home)'),
      index: z.number().int().min(0).optional().describe('Its place among its siblings, and in the nav; 0 is the home page'),
      parent: z.union([z.string(), z.number()]).optional().describe('A page to put it under (id or url_slug); only top-level pages are in the top nav'),
      hide_in_nav: z.boolean().optional().describe('Leave it out of the nav (e.g. the home page when the logo links home)'),
      nav_link: z.string().optional().describe('Makes it a link page: it shows nothing, its nav entry goes here. Site-absolute: '
        + '"/#visit" (a section of the home page, by its anchor), "/menu", "/<url_slug>#<anchor>"; or a full URL'),
    },
  }, tool(async (args, config) => createPage(config, args)));

  server.registerTool('page_update', {
    title: 'Change a page\'s own fields',
    description: 'A page\'s title (its nav label), url_slug, index (its place in the nav), hide_in_nav and nav_link. '
      + 'Takes effect at once (no page_publish). Returns the nav as it will read. Give the home page hide_in_nav: true, '
      + 'or a short title such as "Home", when the logo already links home. Needs Edit Page.',
    inputSchema: {
      page: pageArg, pattern: patternArg,
      title: z.string().optional(),
      slug: z.string().optional(),
      index: z.number().int().min(0).optional(),
      hide_in_nav: z.boolean().optional(),
      nav_link: z.string().optional().describe('As page_create; "" clears it'),
    },
  }, tool(async (args, config) => updatePage(config, args)));

  server.registerTool('page_read', {
    title: 'Read a page',
    description: 'A page: title, address, draft or published, its bands (groups), and its draft sections in order (id, '
      + 'element type, band and place in it, size, padding, height, card; rich text as Markdown, buttons and text styles in '
      + 'section_add\'s syntax, any other type\'s element_data).',
    inputSchema: { page: pageArg, pattern: patternArg },
  }, tool(async ({ page, pattern }, config) => readPage(config, { page, pattern })));

  const sectionChrome = {
    size: z.string().optional().describe('The columns it spans: a size from section_types { pattern } (e.g. "4" of 12). Default: the theme\'s defaultSize'),
    padding: z.union([z.string(), z.object({ top: z.string().optional(), right: z.string().optional(), bottom: z.string().optional(), left: z.string().optional() })])
      .optional().describe('A padding step for every side (e.g. "0"), or per side { top: "6", bottom: "4" }; steps from section_types { pattern }'),
    height: z.string().optional().describe('auto, or fill: as tall as its row (every card in a row of cards)'),
    bg: z.string().optional().describe('Its card fill: a background from section_types { pattern } (e.g. "tint")'),
    border: z.union([z.boolean(), z.array(z.enum(['top', 'right', 'bottom', 'left']))]).optional().describe('true, or the sides'),
    radius: z.boolean().optional().describe('true to round its card'),
    shadow: z.string().optional().describe('Its card shadow: a shadow from section_types { pattern } (the theme\'s pages.sectionArray shadows, e.g. "md"); "none" clears it'),
    anchor: z.string().optional().describe('A name a link can go to on the page: "visit" makes [Visit us](#visit){button} scroll to this section (its id). Lowercase letters, digits, _ and -; one section per anchor on a page; "" clears it'),
  };
  const sectionShape = {
    element_type: z.string().optional().describe('The section type: rich_text (default), Card, Spreadsheet, Graph, Filter, or another section_types { pattern } lists'),
    element_data: z.union([z.record(z.string(), z.any()), z.string()]).optional()
      .describe('The type\'s own settings (stored as element-data): an object, or its JSON text. section_types shows each type\'s shape'),
    data: z.union([z.record(z.string(), z.any()), z.string()]).optional()
      .describe('The whole section as dms section create --data writes it: { group, size, padding, height, bg, border, radius, shadow, anchor, element: { "element-type", "element-data" } }. Named options override it'),
    group: z.string().optional().describe('Its band: "header" (top, full width: a hero), "content" (default), "footer" (bottom), "sidebar", or a band\'s name or displayName; a new name makes a new band'),
    group_style: z.string().optional().describe('The band\'s style (a layoutGroup style of the theme, from section_types { pattern }); sets it on the band'),
    group_position: z.enum(['top', 'content', 'bottom']).optional().describe('Where a NEW named band goes; default content'),
    position: z.number().int().min(0).optional().describe('0-based place among the sections of its band; default last'),
    ...sectionChrome,
  };
  const sectionHow = ' A page is bands (groups): group "header" puts a hero in a full-width top band, "footer" a bottom band, '
    + 'a new name a new content band; a band the page lacks is made as the page editor makes it. size: the columns it spans '
    + 'on the theme\'s grid, so sections sit side by side (three of a third make a row); padding and height (fill: equal-height '
    + 'cards in a row); bg, border, radius, shadow: its card, as the editor\'s section menu sets them. Each is checked against the theme. '
    + 'In rich text, [Order now](/order){button=primary} is a button in one of the theme\'s page button styles and {style=eyebrow} Text a paragraph '
    + 'in a theme text style (section_types { pattern } lists both). anchor names the section, so a button on the page can go to it: '
    + 'anchor "visit" on the Visit section, [Visit us](#visit){button=primary} in the hero.';

  server.registerTool('section_add', {
    title: 'Add a section',
    description: 'Add a section to a page\'s draft. Rich text: content as Markdown (with style, a rich-text style of the '
      + 'theme), stored as the page editor\'s rich text so authors can edit it there. Any other section type (a Card of '
      + 'static cells: images, links, buttons; a Spreadsheet or Graph over a dataset): element_type + element_data, or data '
      + 'shaped like dms section create --data. section_types { pattern } lists the types, bands, sizes and styles.'
      + sectionHow + ' Needs Edit Page on the page.' + pagesFirst,
    inputSchema: {
      page: pageArg,
      pattern: patternArg,
      type: z.string().optional().describe('Same as element_type (rich_text by default)'),
      content: z.any().optional().describe('Markdown text, for a rich_text section'),
      style: z.string().optional().describe('A rich-text style of the theme (rich_text only)'),
      ...sectionShape,
    },
  }, tool(async (args, config) => addSection(config, args)));

  server.registerTool('section_update', {
    title: 'Change a section',
    description: 'Change a draft section: its content (Markdown) or style, its element (element_type, element_data, or data '
      + 'shaped like dms section update --data), its band (group: moves it there, making the band if the page lacks it) and '
      + 'place in the band (position), its size, padding, height or card (bg, border, radius, shadow), its anchor. Only sections on a page\'s '
      + 'draft; publish to show the change.',
    inputSchema: {
      section: z.union([z.number().int(), z.string()]),
      content: z.any().optional(),
      style: z.string().optional(),
      ...sectionShape,
    },
  }, tool(async (args, config) => updateSection(config, args)));

  server.registerTool('section_remove', {
    title: 'Remove a section',
    description: 'Take a section off a page\'s draft and delete it. Publish to take it off the published page.',
    inputSchema: { section: z.union([z.number().int(), z.string()]) },
  }, tool(async ({ section }, config) => removeSection(config, { section })));

  server.registerTool('band_remove', {
    title: 'Remove a band',
    description: 'Take a band (one of the page\'s groups, page_read lists them) off a page\'s draft. A band that still holds '
      + 'sections is refused, naming them, unless with_sections: true, which deletes them too. Don\'t fill a band the '
      + 'design doesn\'t have: remove it. Publish to take it off the published page. Needs Edit Page on the page.',
    inputSchema: {
      page: pageArg,
      pattern: patternArg,
      band: z.string().describe('The band\'s name or displayName, or header, footer, sidebar, content for the page\'s top, bottom, sidebar or main band'),
      with_sections: z.boolean().optional().describe('Delete the band\'s sections too (default: refuse while it has any)'),
    },
  }, tool(async (args, config) => removeBand(config, args)));

  server.registerTool('page_publish', {
    title: 'Publish a page',
    description: 'Publish a page\'s draft, as the page editor\'s Publish does: visitors then see it, signed out too '
      + 'when the pattern lets the public view pages. Ask the user before publishing. Needs Publish Page.',
    inputSchema: { page: pageArg, pattern: patternArg },
  }, tool(async ({ page, pattern }, config) => publishPage(config, { page, pattern })));

  server.registerTool('page_url', {
    title: 'Where a page is',
    description: 'A page\'s address for visitors (url; home_url too for a home page) and in the page editor (edit_url), '
      + 'and whether it is a draft.',
    inputSchema: { page: pageArg, pattern: patternArg },
  }, tool(async ({ page, pattern }, config) => pageUrl(config, { page, pattern })));

  // ---- app data -----------------------------------------------------------------------------------------

  server.registerTool('rows_list', {
    title: 'List an app\'s records',
    description: 'A static app\'s data rows (record rows), as the signed-in user may read them. kind filters.',
    inputSchema: { app: appArg, kind: z.string().optional(), limit: z.number().int().min(1).max(1000).optional() },
  }, tool(async ({ app, kind, limit }, config) => listRecords(config, await findStaticApp(config, app), { kind, limit })));

  server.registerTool('rows_get', {
    title: 'Get one record',
    description: 'One data row of a static app by id.',
    inputSchema: { app: appArg, id: z.number().int() },
  }, tool(async ({ app, id }, config) => getRecord(config, await findStaticApp(config, app), id)));

  return server;
}
