/**
 * Groups and users of a site, through dms-server's auth routes (POST /group/..., /user/...): what the
 * admin's People and Groups pages do. The server judges each call on the site row's grants for the
 * caller (`auth-groups`, `auth-users`, `create-user`), so these need a signed-in token (`dms login`).
 * The site is `--app`.
 */
import { readFileSync } from 'fs';
import { readStdin } from '../utils/data.js';
import { output, outputError } from '../utils/output.js';

async function authPost(config, path, body) {
  if (!config.authToken) throw new Error('Sign in first (dms login, or --auth-token)');
  const res = await fetch(`${String(config.host).replace(/\/+$/, '')}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ token: config.authToken, app: config.app, project: config.app, ...body }),
  });
  if (!res.ok) throw new Error(`${path} answered HTTP ${res.status}`);
  const json = await res.json();
  if (json && json.error) throw new Error(json.error);
  return json;
}

/** A new group, linked to the site (`/group/create/project/assign`). */
export async function groupCreate(name, config, options = {}) {
  try {
    const res = await authPost(config, '/group/create/project/assign', {
      group_name: name, project_name: config.app, auth_level: parseInt(options.level ?? '0', 10) || 0,
    });
    output({ group: name, site: config.app, message: res.message || 'Group created' }, options);
  } catch (error) {
    outputError(error);
  }
}

/** Adds an existing user to a group of the site (`/user/group/assign`). */
export async function groupAddUser(group, email, config, options = {}) {
  try {
    const res = await authPost(config, '/user/group/assign', { group_name: group, user_email: email });
    output({ group, email, message: res.message || 'User added' }, options);
  } catch (error) {
    outputError(error);
  }
}

/**
 * A new account with a password, in a group of the site (`/user/create`). The password comes from a file
 * (`--password-file`, keep it 0600) or stdin (`--password-file -`), never the command line.
 */
export async function userCreate(email, config, options = {}) {
  try {
    if (!options.group) throw new Error('Name the group the user joins: --group <name>');
    if (!options.passwordFile) throw new Error('Give the password in a file: --password-file <file> (or - for stdin)');
    const raw = options.passwordFile === '-' ? await readStdin() : readFileSync(options.passwordFile, 'utf-8');
    const password = raw.replace(/\r?\n$/, '');
    const res = await authPost(config, '/user/create', { email, password, group: options.group });
    output({ email: res.email || email, group: options.group, message: res.message || 'User created' }, options);
  } catch (error) {
    outputError(error);
  }
}

export default { groupCreate, groupAddUser, userCreate };
