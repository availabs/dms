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
import { listDocs, readDoc } from './docs.js';
import {
  siteAndPatterns, describePattern, findStaticApp, listFiles, readFile, writeFile, deleteFile, pushDir,
  appUrls, checkApp, listRecords, getRecord, createStaticApp,
} from './site.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const ok = (value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] });
const failed = (e) => ({ isError: true, content: [{ type: 'text', text: refusalText(e) }] });

// The server's refusals arrive as "Falcor request failed (403): {json}": say them plainly.
function refusalText(e) {
  const msg = e?.message || String(e);
  const m = /Falcor request failed \((\d+)\): ([\s\S]*)$/.exec(msg);
  if (!m) return msg;
  let detail = m[2];
  try { const j = JSON.parse(detail); detail = j.error || j.message || detail; } catch { /* text */ }
  if (m[1] === '401') return `Not signed in: ${detail}. Use dms_login.`;
  if (m[1] === '403') return `Refused by the server: ${detail}`;
  return `The server answered ${m[1]}: ${detail}`;
}

const tool = (fn) => async (args) => {
  try { return ok(await fn(args || {}, currentConfig())); } catch (e) { return failed(e); }
};

/** @returns {McpServer} */
export function createDmsMcpServer() {
  const server = new McpServer({ name: 'dms', version });
  // the sign-in this process started, until it is answered
  let pending = null;

  // ---- sign-in ------------------------------------------------------------------------------------------

  server.registerTool('dms_login', {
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

  server.registerTool('dms_login_status', {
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
    const where = { host: config.host, app: config.app, site_type: config.type };
    if (!config.authToken) return { signed_in: false, ...where };
    try {
      return { signed_in: true, ...where, ...(await whoami({ host: config.host, token: config.authToken, project: config.app })) };
    } catch (e) {
      return { signed_in: false, ...where, problem: e.message };
    }
  }));

  server.registerTool('dms_logout', {
    title: 'Sign out',
    description: 'Forget the stored sign-in. everywhere: also end every session of this user on every device, '
      + 'their browser included (ask the user first).',
    inputSchema: { everywhere: z.boolean().optional() },
  }, tool(async ({ everywhere }) => logout({ everywhere: !!everywhere })));

  // ---- guides -------------------------------------------------------------------------------------------

  server.registerTool('docs_list', {
    title: 'List the DMS guides',
    description: 'The guides the installed DMS packages ship (READMEs, docs/), and the app\'s AGENTS.md. Read one with docs_read.',
    inputSchema: {},
  }, tool(async () => listDocs().map(({ id, title, bytes }) => ({ id, title, bytes }))));

  server.registerTool('docs_read', {
    title: 'Read a DMS guide',
    description: 'One guide by its id from docs_list, in lines from offset (400 at a time by default).',
    inputSchema: { id: z.string(), offset: z.number().int().min(0).optional(), limit: z.number().int().min(1).max(2000).optional() },
  }, tool(async ({ id, offset, limit }) => readDoc(id, { offset, limit })));

  // ---- site reads ---------------------------------------------------------------------------------------

  server.registerTool('site_tree', {
    title: 'The site and its patterns',
    description: 'The site row and each pattern on it (name, type, address), as the signed-in user sees them.',
    inputSchema: {},
  }, tool(async (_args, config) => {
    const { site, patterns } = await siteAndPatterns(config);
    return {
      host: config.host, app: config.app,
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

  server.registerTool('static_app_write_file', {
    title: 'Write an app file',
    description: 'Create or replace one file of a static app. encoding: utf8 (default) or base64 for binary files. '
      + 'An app needs dms-app.json (name, entry, kinds) and an entry HTML that loads /_app/_dms/bridge.js. How to write one (manifest, bridge, record rules, a full example): docs_read dms/docs/static-apps.md.',
    inputSchema: { app: appArg, path: z.string(), content: z.string(), encoding: z.enum(['utf8', 'base64']).optional() },
  }, tool(async ({ app, path, content, encoding }, config) => writeFile(config, await findStaticApp(config, app), path, content, encoding)));

  server.registerTool('static_app_delete_file', {
    title: 'Delete an app file',
    description: 'Delete one file of a static app.',
    inputSchema: { app: appArg, path: z.string() },
  }, tool(async ({ app, path }, config) => deleteFile(config, await findStaticApp(config, app), path)));

  server.registerTool('static_app_push_dir', {
    title: 'Push a folder to an app',
    description: 'Make a static app\'s files match a local folder: adds new files, changes changed ones and removes '
      + 'files the folder no longer has (keep_missing: true to keep them). Dotfiles and node_modules are skipped.',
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
      + 'Returns ok, problems (must fix) and warnings. It doesn\'t run the app\'s scripts.',
    inputSchema: { app: appArg },
  }, tool(async ({ app }, config) => checkApp(config, await findStaticApp(config, app))));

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
