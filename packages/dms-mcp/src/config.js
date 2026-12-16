/**
 * Which site the MCP server works on, and as whom.
 *
 * The dms CLI's own resolution (`@availabs/dms-cli/src/config.js`): DMS_HOST, DMS_APP, DMS_TYPE,
 * DMS_AUTH_TOKEN, a `.dmsrc` above the working folder, and the agent session file for the token. What is
 * still missing comes from the app folder's `.env` as the starter writes it (VITE_DMS_APP, VITE_DMS_TYPE,
 * PORT), so an app made with create-dms-app needs no settings: the host is http://127.0.0.1:<PORT or 3001>.
 */
import { existsSync, readFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { resolveConfig } from '@availabs/dms-cli/src/config.js';
import { sessionTokenFor } from '@availabs/dms-cli/src/session.js';

/** The nearest folder at or above `start` with a package.json (the app folder), else `start`. */
export function appFolder(start = process.cwd()) {
  let dir = resolve(start);
  while (true) {
    if (existsSync(join(dir, 'package.json'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return resolve(start);
    dir = parent;
  }
}

function readDotEnv(dir) {
  const out = {};
  for (const name of ['.env', '.env.local']) {
    const file = join(dir, name);
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  return out;
}

/** The config for one tool call: read fresh each time, so a sign-in takes effect at once. */
export function currentConfig() {
  const config = resolveConfig({});
  const env = readDotEnv(appFolder());
  if (!config.app && env.VITE_DMS_APP) config.app = env.VITE_DMS_APP;
  if (!config.type && env.VITE_DMS_TYPE) config.type = env.VITE_DMS_TYPE;
  if (!config.host) config.host = `http://127.0.0.1:${process.env.PORT || env.PORT || 3001}`;
  config.host = String(config.host).replace(/\/+$/, '');
  if (!config.type) config.type = 'site';
  // the session file is matched to host and app, which may only be known now
  if (!config.authToken) config.authToken = sessionTokenFor({ host: config.host, app: config.app }) || undefined;
  // the static app content origin's port, where the dms-server launcher reads it (static-app-pattern.md)
  config.appContentPort = process.env.DMS_APP_CONTENT_PORT || env.DMS_APP_CONTENT_PORT || null;
  // every write this server makes is marked `agent` in change history (X-DMS-Via)
  config.via = 'agent';
  return config;
}
