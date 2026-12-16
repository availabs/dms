'use strict';
/**
 * A site's plugin activations, as the hub's admin sets them (dms-plugin-system.md, P2 step 5).
 *
 *     describe(app)                           { installed: [{ name, versions, current, permissions: { <version>: [..] } }],
 *                                               activations: [{ id, plugin, enabled, version, permissions }] }
 *     activePlugins(app)                      [{ name, version }]: the plugins turned on, a version-less activation
 *                                             resolved to the current version (the per-site CSS reads their classes)
 *     setActivation({ app, plugin, enabled, version, acceptPermissions, user })
 *                                             make sure the site has its one `plugin_activation` row for the
 *                                             plugin, with these values, listed on its site row. A version asking
 *                                             for permissions the row hasn't accepted is refused (409,
 *                                             `newPermissions`) unless `acceptPermissions` is true
 *     followCurrent({ plugin, version, user })
 *                                             a version made current (installed, or picked on the Plugins page):
 *                                             every site's activation of the plugin switches to it. A site the
 *                                             version asks new permissions of is held, not switched: its admin
 *                                             accepts them in Settings → Plugins. → { switched, held, failed }
 *
 * An activation is `{site}|{plugin}:plugin_activation` under the app's site row (`parent_id`), listed in the site
 * row's `plugin_activations` (what the site load reads, dmsSiteFactory). The values go through the same write
 * check as the general write path (an installed version, or the current one; the config against the version's
 * settings; no permission the site hasn't accepted: store.js activationWriteCheck).
 * The routes (routes/tenants) judge the caller; nothing here does.
 */
const { getDb } = require('../db');
const { resolveTable } = require('../db/table-resolver');
const { nameToSlug, getInstance } = require('../db/type-utils');
const { checkWrite } = require('../routes/dms/write-checks');
const store = require('./store');

const refuse = (status, message) => Object.assign(new Error(message), { status });
const parseJson = (v) => { if (v == null) return null; if (typeof v === 'string') { try { return JSON.parse(v); } catch { return null; } } return v; };
const dmsDbEnv = () => process.env.DMS_DB_ENV || 'dms-sqlite';
const dmsDb = () => getDb(dmsDbEnv());
const splitModeOf = () => { try { return require('../db').loadConfig(dmsDbEnv()).splitMode; } catch { return require('../db/table-resolver').resolveSplitMode(); } };
const table = (app) => resolveTable(app, '', dmsDb().type, splitModeOf()).fullName;

async function select(sql, params) {
  try { return (await dmsDb().query(sql, params)).rows; }
  catch (e) { if (/no such table|does not exist/i.test(e.message)) return []; throw e; }
}

async function activationRows(app) {
  const rows = await select(`SELECT id, type, data FROM ${table(app)} WHERE app = $1 AND type LIKE '%:plugin_activation' ORDER BY id`, [app]);
  return rows.map(r => ({ id: +r.id, type: r.type, data: parseJson(r.data) || {} }));
}

const isOn = (raw) => !(raw === false || raw === 'false' || raw === 0 || raw === '0');

async function describe(app, { dir } = {}) {
  return {
    installed: store.listInstalled(dir || store.pluginsDir()).map(p => ({
      ...p, permissions: Object.fromEntries(p.versions.map(v => [v, store.releasePermissions(p.name, v, dir || store.pluginsDir())])),
    })),
    activations: (await activationRows(app)).map(r => ({
      id: r.id, plugin: r.data.plugin || '', enabled: isOn(r.data.enabled), version: r.data.version || '',
      permissions: Array.isArray(r.data.permissions) ? r.data.permissions : [],
    })),
  };
}

/** The plugins a site has turned on, as [{ name, version }]: an activation with no version takes the current one. */
async function activePlugins(app, { dir = store.pluginsDir() } = {}) {
  return (await activationRows(app))
    .filter(r => r.data.plugin && isOn(r.data.enabled))
    .map(r => ({ name: r.data.plugin, version: r.data.version || store.currentVersion(r.data.plugin, dir) }))
    .filter(p => p.version);
}

async function setActivation({ app, plugin, enabled, version, acceptPermissions = false, user = null, dir = store.pluginsDir() }) {
  const name = `${plugin || ''}`.trim();
  if (!/^[a-z][a-z0-9_]*$/.test(name)) throw refuse(400, 'Name the plugin (lowercase letters, digits, underscores)');
  // a fresh process (a `docker exec node -e` script) starts its database init on first use: let it finish
  // before writing, so this write never runs beside the init's DDL (db/sql/dms/migrate_dms_core.sql, LOCK ORDER)
  dmsDb();
  await require('../db').awaitReady();
  const ctl = require('../routes/dms/dms.controller').createController(dmsDbEnv());
  // send the server's change notices from this controller too (index.js notifyAll, once the server listens), so
  // the per-site CSS and the server render hear of a version switch as they do of a write through /graph
  const { createSyncRoutes } = require('../routes/sync/sync');
  if (createSyncRoutes._notifyChange) ctl.setNotifyChange(createSyncRoutes._notifyChange);
  const patch = {};
  if (enabled !== undefined) patch.enabled = isOn(enabled);
  if (version !== undefined) patch.version = `${version || ''}`.trim();

  const existing = (await activationRows(app)).find(r => r.data.plugin === name);
  if (acceptPermissions === true) {
    // the caller has seen and accepts what the target version asks for
    const target = patch.version || existing?.data.version || store.currentVersion(name, dir);
    if (target) patch.permissions = store.releasePermissions(name, target, dir);
  }
  let id;
  if (existing) {
    const data = await checkWrite('edit', { app, type: existing.type, data: patch, stored: existing.data });
    if (Object.keys(data).length) await ctl.setDataById(existing.id, data, user, app, existing.type);
    id = existing.id;
  } else {
    const sites = await select(`SELECT id, type, data FROM ${table(app)} WHERE app = $1 AND type LIKE '%:site' ORDER BY id`, [app]);
    if (sites.length !== 1) throw refuse(409, `${app}: expected one :site row to put the activation under, found ${sites.length}`);
    const site = sites[0];
    const type = `${getInstance(site.type)}|${nameToSlug(name) || name}:plugin_activation`;
    const data = await checkWrite('create', { app, type, data: { plugin: name, enabled: true, config: {}, ...patch, parent_id: +site.id } });
    const [row] = await ctl.createData([app, type, data], user);
    id = +row.id;
    const list = Array.isArray(parseJson(site.data)?.plugin_activations) ? parseJson(site.data).plugin_activations : [];
    if (!list.some(e => `${e && e.id}` === `${id}`)) {
      await ctl.setDataById(+site.id, { plugin_activations: [...list, { id: String(id), ref: `${app}+${type}` }] }, user, app, site.type);
    }
  }
  // the app's auth snapshot predates the row: without this, reads of it keep missing until it ages out
  require('../routes/auth/owners').clearSnapshots();
  return { id };
}

// Every app in the DMS database whose activation of `plugin` names another version. Owner, 2026-12-09:
// "installing a plugin version should switch to it" (platform-patches-wcdb-deploy.md, item 2); before, a
// site stayed on the version it was turned on with and nothing said so.
async function followCurrent({ plugin, version, user = null, dir = store.pluginsDir() }) {
  const out = { switched: [], held: [], failed: [] };
  if (!plugin || !version) return out;
  dmsDb();
  await require('../db').awaitReady();
  const { listApps } = require('../routes/dms/orphanSweep');
  for (const app of await listApps(dmsDb(), splitModeOf())) {
    const row = (await activationRows(app)).find(r => r.data.plugin === plugin);
    if (!row || (row.data.version || '') === version) continue;
    const from = row.data.version || '';
    try {
      await setActivation({ app, plugin, version, user, dir });
      out.switched.push({ app, from });
    } catch (e) {
      if (e.status === 409 && e.newPermissions) out.held.push({ app, from, newPermissions: e.newPermissions });
      else out.failed.push({ app, from, error: e.message });
    }
  }
  return out;
}

/** One line per outcome of followCurrent, for a log or the installer's output. */
function describeFollow(plugin, version, { switched, held, failed }) {
  return [
    ...switched.map(s => `${s.app}: ${plugin} ${s.from || '(no version)'} → ${version}`),
    ...held.map(h => `${h.app}: stays on ${plugin} ${h.from || '(no version)'}: ${version} asks for permissions it hasn't accepted (${h.newPermissions.join(', ')}); accept them in its Settings → Plugins`),
    ...failed.map(f => `${f.app}: not switched to ${plugin} ${version}: ${f.error}`),
  ];
}

module.exports = { describe, activePlugins, setActivation, followCurrent, describeFollow };
