/**
 * Publishing a static app to a hub, or any DMS server (publish-to-the-hub.md P4):
 *
 *   dms signup [--hub <url>]                       the hub's sign-up page (printed; offered to open on a terminal).
 *                                                  The CLI never creates accounts: the person fills the page in.
 *   dms publish [dir] [--name <instance>]          push the folder (its dms-app.json says the app) to the app's
 *               [--base-url <path>] [--note <t>]   working files, with prune, creating the app if it is missing,
 *                                                  then publish them as a new numbered release; prints version + URL
 *   dms releases [--name <instance>]               the app's releases, newest first, and which is live
 *   dms rollback [version] [--name <instance>]     make an older release live again (none: the one before the live one)
 *   dms preview [--name <instance>]                a signed link to the working files (an hour), for the editor
 *
 * The site: `resolveSiteConfig` finds the app from the host when no --app is given (the stored session for that
 * host, else the server's GET /_dms/site: on a hub, a tenant's address is the tenant's app), so
 * `dms login --host https://<you>.<hub>` and then `dms publish` need no other settings.
 * The release endpoints: dms-server src/app_content/releases.js (contracts: packages/dms/docs/static-apps.md).
 */
import { readFileSync, existsSync } from 'fs';
import { basename, join, resolve } from 'path';
import { spawn } from 'child_process';
import { createInterface } from 'readline';
import { readSession, sessionTokenFor } from '../session.js';
import { output, outputError } from '../utils/output.js';
import { nameToSlug, getInstance } from '../utils/types.js';
import {
  findStaticApp, createStaticApp, releaseCall, hostSite, appPageUrl,
} from '../utils/staticApp.js';
import { pushFolder } from './app.js';

const trim = (h) => String(h || '').replace(/\/+$/, '');

/**
 * Fill in the app (and type) from the host when the command line names none, and the token for that app from
 * the stored session when none was given. Mutates and returns `config`.
 *   appGiven: --app was on the command line; tokenGiven: --auth-token or DMS_AUTH_TOKEN.
 */
export async function resolveSiteConfig(config, { appGiven = false, tokenGiven = false } = {}) {
  // No host given: the one `dms login --host` signed in to (publishing.md: `dms publish` after a login needs none)
  if (!config.host) {
    const s = readSession();
    if (!s?.host || (appGiven && config.app && s.app && config.app !== s.app)) return config;
    config.host = s.host;
  }
  const sessionToken = readSession()?.token;
  if (!appGiven) {
    const s = readSession();
    if (s?.host && trim(s.host) === trim(config.host) && s.app) {
      config.app = s.app;
      if (s.type) config.type = s.type;
    } else {
      const site = await hostSite(config.host);
      // a tenant's address names its own app; elsewhere the settings' app stands, unless there is none
      if (site?.app && (site.tenant || !config.app)) {
        config.app = site.app;
        config.type = site.type || config.type;
      }
    }
  }
  if (!tokenGiven && (!config.authToken || config.authToken === sessionToken)) {
    config.authToken = sessionTokenFor({ host: config.host, app: config.app }) || undefined;
  }
  return config;
}

const signInHint = (config) => `Sign in first: dms login --host ${config.host}`;

function needSignIn(config) {
  if (!config.authToken) throw new Error(`Not signed in to ${config.app} at ${config.host}. ${signInHint(config)}`);
}

/** The folder's manifest (dms-app.json), or null. */
function readManifest(dir) {
  const file = join(dir, 'dms-app.json');
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${file} isn't valid JSON: ${e.message}`);
  }
}

/** The instance a command means: --name, else the current folder's dms-app.json name, else the site's only app. */
function instanceFromCwd(options) {
  if (options.name) return options.name;
  const m = (() => { try { return readManifest(process.cwd()); } catch { return null; } })();
  return m?.name ? nameToSlug(m.name) : null;
}

/** Say a refusal plainly; the verification hold gets its own message. */
function explain(e, config) {
  if (e.code === 'email_unverified') {
    return 'Publishing is on hold until you confirm your email address. Open the link in the email the hub sent '
      + 'you when you signed up (check your spam folder), then run dms publish again. Your files were pushed: '
      + 'visitors still see the last published version, if there is one.';
  }
  if (e.status === 401) return `${e.message}. ${signInHint(config)}`;
  return e.message;
}

// ---- signup -------------------------------------------------------------------------------------------------

function openInBrowser(url) {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  } catch { /* nothing to open with */ }
}

async function ask(question) {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  const answer = await new Promise((r) => rl.question(question, r));
  rl.close();
  return answer;
}

export async function signup(config, options = {}) {
  try {
    const hub = trim(options.hub || config.host);
    if (!hub) throw new Error('Name the hub: dms signup --hub https://<hub address>');
    const site = await hostSite(hub);
    let url = site?.signup_url || null;
    let note;
    if (!site) {
      // an older server, or none there: the usual address of the sign-up page
      url = `${hub}/auth/signup`;
      note = `${hub} didn't say where its sign-up page is; this is the usual address.`;
    }
    if (!url) throw new Error(`${hub} doesn't take sign-ups (it isn't a hub). Ask its admin for an account.`);
    const next = 'Fill in the page in your browser: it makes your account and your site. Then sign in from here with '
      + 'dms login --host <your site\'s address>.';
    console.error(`Sign up at ${url}\n${next}`);
    if (note) console.error(note);
    if (process.stdin.isTTY && process.stderr.isTTY && !options.noOpen) {
      const a = (await ask('Open it in your browser? [Y/n] ')).trim().toLowerCase();
      if (a === '' || a === 'y' || a === 'yes') openInBrowser(url);
    }
    output({ signup_url: url, next, ...(note ? { note } : {}) }, options);
  } catch (error) {
    outputError(error);
  }
}

// ---- publish ------------------------------------------------------------------------------------------------

export async function publish(dir = '.', config, options = {}) {
  try {
    const folder = resolve(dir || '.');
    const manifest = readManifest(folder);
    if (!manifest) throw new Error(`${folder} has no dms-app.json. An app needs one: {"name": "...", "entry": "index.html", "kinds": [...]} (docs: dms/docs/static-apps.md).`);
    const instance = nameToSlug(options.name || manifest.name || basename(folder));
    if (!instance) throw new Error('Name the app: --name <name>, or "name" in dms-app.json.');
    needSignIn(config);

    // the app, made when missing (as the admin's Add pattern makes one)
    let pattern = await findStaticApp(config, instance, { optional: true });
    let created = null;
    if (!pattern) {
      created = await createStaticApp(config, { name: manifest.name || instance, instance, base_url: options.baseUrl });
      console.error(`Created the app ${created.name} (${created.instance}) at ${created.base_url}.`);
      pattern = await findStaticApp(config, String(created.id));
    }
    const inst = getInstance(pattern.type);

    // the working files: pushed whole, or nothing is published (a refused write stops here)
    let pushed;
    try {
      pushed = await pushFolder(folder, config, inst, { prune: true });
    } catch (e) {
      throw new Error(`${e.message}\nNothing was published: visitors still see the last published version.`);
    }

    let release;
    try {
      release = await releaseCall(config, inst, 'publish', options.note ? { note: options.note } : {});
    } catch (e) {
      throw new Error(explain(e, config));
    }
    const page_url = appPageUrl(config, pattern);
    console.error(`Published ${pattern.data.name || inst} version ${release.version}: ${page_url}`);
    output({
      app: config.app, instance: inst, ...(created ? { created: true } : {}),
      version: release.version, release_id: release.release_id, files: release.files, new_blobs: release.new_blobs,
      page_url, url: release.url,
      pushed: { created: pushed.created, updated: pushed.updated, deleted: pushed.deleted, unchanged: pushed.unchanged },
    }, options);
  } catch (error) {
    outputError(error);
  }
}

// ---- releases, rollback, preview ----------------------------------------------------------------------------

async function appFor(config, options) {
  needSignIn(config);
  const pattern = await findStaticApp(config, instanceFromCwd(options), { hint: 'dms publish <folder> makes one.' });
  return { pattern, instance: getInstance(pattern.type) };
}

export async function releases(config, options = {}) {
  try {
    const { pattern, instance } = await appFor(config, options);
    const r = await releaseCall(config, instance, 'releases').catch((e) => { throw new Error(explain(e, config)); });
    output({ app: config.app, instance, page_url: appPageUrl(config, pattern), ...r }, options);
  } catch (error) {
    outputError(error);
  }
}

export async function rollback(version, config, options = {}) {
  try {
    const { pattern, instance } = await appFor(config, options);
    const body = version == null || version === '' ? {} : { version: Number(version) };
    if (body.version !== undefined && !Number.isInteger(body.version)) throw new Error(`"${version}" isn't a version number.`);
    const r = await releaseCall(config, instance, 'rollback', body).catch((e) => { throw new Error(explain(e, config)); });
    console.error(`Version ${r.version} of ${pattern.data.name || instance} is live again (was ${r.previous}).`);
    output({ app: config.app, instance, page_url: appPageUrl(config, pattern), ...r }, options);
  } catch (error) {
    outputError(error);
  }
}

export async function preview(config, options = {}) {
  try {
    const { pattern, instance } = await appFor(config, options);
    const r = await releaseCall(config, instance, 'preview').catch((e) => { throw new Error(explain(e, config)); });
    console.error(`Preview of the working files (until ${r.expires_at}): ${r.url}\nOr open ${appPageUrl(config, pattern)}?preview=working signed in.`);
    output({ app: config.app, instance, ...r, page_preview_url: `${appPageUrl(config, pattern)}?preview=working` }, options);
  } catch (error) {
    outputError(error);
  }
}

export default { resolveSiteConfig, signup, publish, releases, rollback, preview };
