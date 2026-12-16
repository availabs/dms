/**
 * Static apps (the `static_app` pattern), shared by the CLI (`dms app`, `dms publish`, `dms releases`, ...) and
 * the MCP server (@availabs/dms-mcp src/site.js): the site's patterns, adding an app, and its releases.
 *
 *   siteAndPatterns(config)                  the site row and its pattern rows (data parsed)
 *   findStaticApp(config, name, { hint })    the static_app pattern named (name, instance slug or id), or the only one
 *   createStaticApp(config, { name, instance?, base_url? })   a new static_app pattern, stamped as the admin's Add pattern
 *   releaseCall(config, instance, op, body?) the release endpoints (dms-server src/app_content/releases.js):
 *                                            publish, releases, rollback, preview, live
 *   hostSite(host)                           which site a host shows and the hub's sign-up page (GET /_dms/site)
 *
 * Release contracts: packages/dms/docs/static-apps.md, "The endpoints". Task: publish-to-the-hub.md P4 / P5.
 */
import { makeClient, fetchAll, fetchByIds, parseData } from './data.js';
import { siteTypeFor, getInstance, nameToSlug } from './types.js';

/** The site row and its pattern rows. */
export async function siteAndPatterns(config) {
  const falcor = makeClient(config);
  const { items } = await fetchAll(falcor, `${config.app}+${siteTypeFor(config.type)}`, ['id', 'type', 'data'], { limit: 1 });
  if (!items.length) throw new Error(`No site ${config.app}+${siteTypeFor(config.type)} at ${config.host}.`);
  const site = { ...items[0], data: parseData(items[0].data) };
  const ids = (site.data.patterns || []).map((r) => (typeof r === 'object' ? r.id : r)).filter(Boolean);
  const patterns = (await fetchByIds(falcor, config.app, ids, ['id', 'type', 'data']))
    .map((p) => ({ ...p, data: parseData(p.data) }))
    .filter((p) => p.type);
  return { site, patterns };
}

const matches = (p, want) => String(p.id) === want || p.data.name === want
  || getInstance(p.type) === want || getInstance(p.type) === nameToSlug(want);

/**
 * The static_app pattern named (by name, instance slug or id); the only one when none is named.
 * `hint` ends the "no static app" message (how to add one, in the caller's words). With `optional`, null
 * instead of an error when the named app doesn't exist.
 */
export async function findStaticApp(config, name, { hint = '', optional = false } = {}) {
  const { patterns } = await siteAndPatterns(config);
  const apps = patterns.filter((p) => p.data.pattern_type === 'static_app');
  const want = name == null || name === '' ? null : String(name);
  if (want) {
    const match = apps.find((p) => matches(p, want));
    if (match) return match;
    if (optional) return null;
    if (!apps.length) throw new Error(`This site has no static app "${want}".${hint ? ` ${hint}` : ''}`);
    throw new Error(`No static app "${want}". There are: ${apps.map((p) => p.data.name).join(', ')}.`);
  }
  if (apps.length === 1) return apps[0];
  if (!apps.length) throw new Error(`This site has no static_app pattern.${hint ? ` ${hint}` : ''}`);
  throw new Error(`Name the app: ${apps.map((p) => `${p.data.name} (${getInstance(p.type)})`).join(', ')}.`);
}

/** The id a `dms.data.create` answer names. */
export function createdId(result, app) {
  const byId = result?.json?.dms?.data?.[app]?.byId || result?.json?.dms?.data?.byId || {};
  const id = Object.keys(byId).find((k) => k !== '$__path');
  return id ? +id : null;
}

/**
 * Add a static_app pattern to the site: its pattern row (stamped as the admin's Add pattern stamps one: the
 * type's vocabulary and rules derived from its formats, the pattern row's own format included, and the
 * starting grants) and its ref on the site row. Needs the rights to change the site's pattern list.
 * `instance` (optional) is the slug the app is stored under; default: the name as a slug.
 */
export async function createStaticApp(config, { name, instance, base_url }) {
  const slug = nameToSlug(instance || name || '');
  if (!slug) throw new Error('Give the app a name.');
  const { site, patterns } = await siteAndPatterns(config);
  if (patterns.some((p) => getInstance(p.type) === slug)) throw new Error(`The site already has a pattern "${slug}".`);
  const siteInstance = getInstance(site.type) || site.type;

  let row = { name: name || slug, pattern_type: 'static_app', base_url: base_url || `/${slug}`, subdomain: '*' };
  try {
    const { deriveAuthVocabulary } = await import('@availabs/dms/src/patterns/deriveAuthVocabulary.js');
    const { deriveAuthRules } = await import('@availabs/dms/src/patterns/deriveAuthRules.js');
    const { PATTERN_ROW_DOMAIN } = await import('@availabs/dms/src/patterns/patternRow.domain.js');
    // the definition's formats (static_app/index.js): the file format, whose registerFormats brings the record's
    const { fileFormat } = await import('@availabs/dms/src/patterns/static_app/static_app.format.js');
    // the pattern row's own field, live_release, claimed for edit-app (an older package has no such file)
    let instanceFormat = null;
    try { instanceFormat = (await import('@availabs/dms/src/patterns/static_app/appInstance.format.js')).default; } catch { /* older */ }
    const formats = [fileFormat];
    row = {
      ...row,
      authVocabulary: deriveAuthVocabulary({ self: PATTERN_ROW_DOMAIN, instance: instanceFormat, formats }),
      authRules: deriveAuthRules({ instance: instanceFormat, formats }),
    };
  } catch { /* an older @availabs/dms: the server's registered formats decide */ }
  // the definition's defaultGrants (static_app/index.js, which can't be imported here: it loads JSX);
  // the site's admins act through the site escape
  row.authPermissions = { groups: { public: ['view-app'], authenticated: ['use-app'] }, users: {} };

  const falcor = makeClient(config);
  const patternType = `${siteInstance}|${slug}:pattern`;
  const res = await falcor.call(['dms', 'data', 'create'], [config.app, patternType, row]);
  const id = createdId(res, config.app);
  if (!id) throw new Error('The server did not create the pattern.');
  const refs = [...(site.data.patterns || []), { ref: `${config.app}+${patternType}`, id }];
  try {
    await falcor.call(['dms', 'data', 'edit'], [config.app, +site.id, { patterns: refs }]);
  } catch (e) {
    // not listed on the site: don't leave the pattern row behind
    await falcor.call(['dms', 'data', 'delete'], [config.app, patternType, id]).catch(() => {});
    throw e;
  }
  return { id, name: row.name, instance: slug, base_url: row.base_url, type: patternType };
}

/** The page of the site that shows the app. */
export function appPageUrl(config, pattern) {
  const instance = getInstance(pattern.type);
  const base = pattern.data?.base_url ? `/${String(pattern.data.base_url).replace(/^\/+/, '')}` : `/${instance}`;
  return `${config.publicHost || config.host}${base}`;
}

const RELEASE_OPS = {
  publish: 'POST', releases: 'GET', rollback: 'POST', preview: 'POST', live: 'GET',
};

/**
 * One release endpoint: `/_dms/apps/<app>/static/<instance>/<op>` as the signed-in user. Throws an Error with
 * `status` and `code` (e.g. `email_unverified`) on a refusal. In remote mode (config.publicHost) the call says
 * the public host, so the addresses the server builds (url) are the ones the user reaches.
 */
export async function releaseCall(config, instance, op, body) {
  const method = RELEASE_OPS[op];
  if (!method) throw new Error(`Unknown release call ${op}`);
  const headers = { Accept: 'application/json', 'X-DMS-Via': config.via || 'cli' };
  if (config.authToken) headers.Authorization = `Bearer ${config.authToken}`;
  if (method === 'POST') headers['Content-Type'] = 'application/json';
  if (config.publicHost) {
    const pub = new URL(config.publicHost);
    headers['X-Forwarded-Host'] = pub.host;
    headers['X-Forwarded-Proto'] = pub.protocol.slice(0, -1);
  }
  const url = `${String(config.host).replace(/\/+$/, '')}/_dms/apps/${encodeURIComponent(config.app)}/static/${encodeURIComponent(instance)}/${op}`;
  const res = await fetch(url, { method, headers, body: method === 'POST' ? JSON.stringify(body || {}) : undefined });
  let json = null;
  try { json = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) {
    // `{ error: "message", code? }`, or `{ error: { code, message } }`
    const err = json?.error;
    const message = (typeof err === 'object' ? err?.message : err) || `HTTP ${res.status}`;
    const code = (typeof err === 'object' ? err?.code : null) || json?.code || null;
    throw Object.assign(new Error(message), { status: res.status, code });
  }
  return json;
}

/**
 * Which site `host` shows and the hub's sign-up page: `{ app, type, tenant, multi_tenant, signup_url }`
 * (GET /_dms/site), or null when the server doesn't say (an older server, or no site there; then
 * `signup_url` may still come back on a 404 as `{ app: null, signup_url }`).
 */
export async function hostSite(host, { publicHost } = {}) {
  const headers = { Accept: 'application/json' };
  if (publicHost) {
    const pub = new URL(publicHost);
    headers['X-Forwarded-Host'] = pub.host;
    headers['X-Forwarded-Proto'] = pub.protocol.slice(0, -1);
  }
  try {
    const res = await fetch(`${String(host).replace(/\/+$/, '')}/_dms/site`, { headers });
    const json = await res.json().catch(() => null);
    if (res.ok && json?.app) return json;
    if (json && 'signup_url' in json) return { app: null, type: null, tenant: false, signup_url: json.signup_url, missing: true };
    return null;
  } catch {
    return null;
  }
}
