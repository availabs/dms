/**
 * The agent session: a sign-in made by browser approval (dms-server /device/*), kept in a file so the CLI
 * (`dms login`) and the MCP server (`@availabs/dms-mcp`) act as the user who approved it. Neither ever
 * handles a password.
 *
 * The file is `.dms/agent-session.json` in the app folder (the nearest folder above the working folder
 * that has a `.dms/` folder, else one with a `package.json`, else the working folder), mode 0600, or the
 * path in `DMS_MCP_SESSION`. It holds { host, app, type?, email, user_id, project, token, created_at }.
 *
 * Nothing here writes to stdout: the MCP server speaks its protocol there.
 * Task: dms planning/tasks/current/dms-mcp-server.md.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync, chmodSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fetchAll, fetchByIds, parseData } from './utils/data.js';
import { createFalcorClient } from './client.js';
import { siteTypeFor } from './utils/types.js';

function appFolder(start = process.cwd()) {
  let dir = resolve(start);
  let withPackage = null;
  while (true) {
    if (existsSync(join(dir, '.dms'))) return dir;
    if (!withPackage && existsSync(join(dir, 'package.json'))) withPackage = dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return withPackage || resolve(start);
}

/** Where the session file is. */
export function sessionPath() {
  if (process.env.DMS_MCP_SESSION) return resolve(process.env.DMS_MCP_SESSION);
  return join(appFolder(), '.dms', 'agent-session.json');
}

/** The stored session, or null. */
export function readSession(path = sessionPath()) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

/** Keep a session, readable by this user only. */
export function writeSession(session, path = sessionPath()) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(session, null, 2) + '\n', { mode: 0o600 });
  chmodSync(path, 0o600);
  return path;
}

/** Forget the stored session. True if there was one. */
export function clearSession(path = sessionPath()) {
  if (!existsSync(path)) return false;
  unlinkSync(path);
  return true;
}

/** The session's token if it was made for this host and app (a token is only good for its own project). */
export function sessionTokenFor({ host, app } = {}, path = sessionPath()) {
  const s = readSession(path);
  if (!s?.token) return null;
  if (host && s.host && s.host.replace(/\/+$/, '') !== String(host).replace(/\/+$/, '')) return null;
  if (app && s.app && s.app !== app) return null;
  return s.token;
}

async function authCall(host, path, body) {
  const res = await fetch(`${String(host).replace(/\/+$/, '')}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} answered HTTP ${res.status}`);
  return res.json();
}

/**
 * Where the site serves its auth pattern: the base_url of its `auth` pattern, else '/auth'.
 * Reads as a signed-out visitor; a site that hides its pattern list gets the default.
 */
export async function authBaseFor({ host, app, type }) {
  try {
    const falcor = createFalcorClient(host, null);
    const { items } = await fetchAll(falcor, `${app}+${siteTypeFor(type)}`, ['id', 'data'], { limit: 1 });
    const ids = (parseData(items[0]?.data).patterns || []).map((r) => (typeof r === 'object' ? r.id : r)).filter(Boolean);
    const patterns = await fetchByIds(falcor, app, ids, ['id', 'data']);
    const auth = patterns.map((p) => parseData(p.data)).find((d) => d.pattern_type === 'auth');
    const base = auth?.base_url;
    if (base) return base.startsWith('/') ? base.replace(/\/+$/, '') : `/${base.replace(/\/+$/, '')}`;
  } catch { /* the default */ }
  return '/auth';
}

/**
 * Step 1: ask the server for codes. Returns the server's answer with `verification_url` filled in:
 * the page the person opens, signed in, to approve.
 */
export async function startDeviceLogin({ host, app, type, clientName = 'dms' }) {
  if (!host || !app) throw new Error('A host and an app are needed to sign in (DMS_HOST, DMS_APP or .dmsrc).');
  const authBase = await authBaseFor({ host, app, type });
  const verificationBase = `${String(host).replace(/\/+$/, '')}${authBase}/device`;
  const res = await authCall(host, '/device/start', { project: app, app, client_name: clientName, verification_base: verificationBase });
  if (res.error) throw new Error(res.error);
  return { ...res, verification_url: res.verification_url || `${verificationBase}?code=${res.user_code}`, started_at: Date.now() };
}

/** One poll: { state: 'pending' | 'slow_down' | 'denied' | 'expired' } or { state: 'approved', token, user }. */
export async function pollDeviceLogin({ host, device_code }) {
  const res = await authCall(host, '/device/token', { device_code });
  if (res.error) throw new Error(res.error);
  return res;
}

/**
 * Poll until the person answers or the codes expire; on approval the session is written.
 * @returns {Promise<{ state, session?, path? }>}
 */
export async function waitForDeviceLogin({ host, app, type, start, onTick, path = sessionPath() }) {
  let interval = start.interval || 5;
  const until = (start.started_at || Date.now()) + (start.expires_in || 600) * 1000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, interval * 1000));
    const res = await pollDeviceLogin({ host, device_code: start.device_code });
    if (res.state === 'slow_down') { interval = res.interval || interval + 5; continue; }
    if (res.state === 'pending') { onTick?.(res); continue; }
    if (res.state === 'approved') return { state: 'approved', ...saveApproved({ host, app, type, res, path }) };
    return { state: res.state };
  }
  return { state: 'expired' };
}

/** Write the session for an approved poll answer. */
export function saveApproved({ host, app, type, res, path = sessionPath() }) {
  const session = {
    host: String(host).replace(/\/+$/, ''),
    app,
    ...(type ? { type } : {}),
    project: res.user?.project || app,
    email: res.user?.email,
    user_id: res.user?.id,
    token: res.token,
    created_at: new Date().toISOString(),
  };
  return { session, path: writeSession(session, path) };
}

/** Who a token signs in as, from the server (POST /auth); throws when the server refuses it. */
export async function whoami({ host, token, project }) {
  const res = await authCall(host, '/auth', { token, project });
  if (res.error) throw Object.assign(new Error(res.error), { code: res.code });
  const u = res.user || {};
  return { id: u.id, email: u.email, project: u.project, groups: u.groups || [] };
}

/** Sign out: forget the session; with `everywhere`, first end every session of the user (session_version). */
export async function logout({ everywhere = false, path = sessionPath() } = {}) {
  const s = readSession(path);
  let revoked = false;
  if (everywhere && s?.token) {
    const res = await authCall(s.host, '/sessions/revoke', { token: s.token });
    if (res.error) throw new Error(res.error);
    revoked = true;
  }
  const removed = clearSession(path);
  return { removed, revoked, email: s?.email || null, path };
}
