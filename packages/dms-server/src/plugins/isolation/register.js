/**
 * Registers an installed isolated (T2) plugin with the server, without loading its code into the server.
 * Task: src/dms/planning/tasks/current/plugin-isolation-level-2.md (P2, P3, P6).
 *
 * The data-type definition registered here is built from the manifest: its routes are the proxy, its workers and
 * schedule hooks are calls into the plugin's process, its open and long routes are what it declared. The process
 * starts the first time any of these is used.
 */

const path = require('path');
const { isolatedSpec } = require('./manifest');
const supervisor = require('./supervisor');
const { proxyFor } = require('./proxy');

/**
 * @param {Function} registerDatatype - dama/datatypes registerDatatype
 * @param {{ name: string, version: string, index: object, releaseDir: string, entry: string, apiVersion: string }} o
 * @returns {string} the data type name it was registered under
 */
function registerIsolatedPlugin(registerDatatype, { index, releaseDir, entry, apiVersion }) {
  const spec = isolatedSpec(index);
  // nothing it declares may already belong to another data type: a compiled-in one registered first, or another
  // plugin (security review finding 4)
  const { getDatatypes } = require('../../dama/datatypes');
  const taken = [];
  for (const [dt, def] of Object.entries(getDatatypes())) {
    if (dt === spec.dataType) taken.push(`data type ${dt}`);
    for (const w of spec.workers) if (def?.workers && Object.hasOwn(def.workers, w)) taken.push(`worker ${w} (${dt})`);
  }
  for (const w of spec.workers) if (!w.startsWith(`${spec.dataType}/`)) taken.push(`worker ${w} is not under ${spec.dataType}/`);
  if (taken.length) throw new Error(`${spec.name}: refused, it claims ${taken.join(', ')}`);
  const sup = new supervisor.IsolatedPlugin(spec, { releaseDir, entry: path.resolve(entry), apiVersion });
  supervisor.running.set(spec.name, sup);

  const workers = {};
  for (const w of spec.workers) {
    // a task runs as long as it runs: no channel timeout; the process counts as busy meanwhile
    workers[w] = (ctx) => sup.call('runWorker', [w, { task: ctx.task, pgEnv: ctx.pgEnv }], { timeout: 0 });
  }
  const schedulables = {};
  for (const [w, meta] of Object.entries(spec.schedulables)) {
    const hook = (name) => ({ schedule, descriptor, pgEnv }) => sup.call('schedule', [w, name, { schedule, descriptor, pgEnv }]);
    schedulables[w] = {
      label: meta.label, defaultCron: meta.defaultCron, params: meta.params,
      buildDescriptor: hook('buildDescriptor'),
      ...(meta.preflight ? { preflight: hook('preflight') } : {}),
    };
  }
  registerDatatype(spec.dataType, {
    routes: (router) => router.use(proxyFor(sup)),
    openRoutes: spec.openRoutes,
    longRoutes: spec.longRoutes,
    workers,
    schedulables,
    stop: () => sup.stop(),
  }, { authMode: 'enforce' });
  supervisor.startWatchdog();
  return spec.dataType;
}

module.exports = { registerIsolatedPlugin };
