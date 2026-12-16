/**
 * What an isolated (T2) plugin declares in its manifest, and what it may therefore be given.
 *
 * Task: src/dms/planning/tasks/current/plugin-isolation-level-2.md (design A, phase P1).
 *
 * In a package.json under `dms`, or at the top of a release index.json:
 *
 *   "isolation": "process",
 *   "permissions": {
 *     "capabilities": ["sources", "tasks", "storage", "sql"],   // host members it gets; anything else is absent
 *     "sourcesRead": ["counties"],                               // other sources it may read, by source name
 *     "openRoutes": ["POST /webhook"],                           // routes anyone may call: listed at consent
 *     "egress": ["api.example.com"],                             // outbound hosts (network); none = no network
 *     "activeContent": ["html"]                                  // may answer HTML on the site's origin
 *   },
 *   "server": {
 *     "dataType": "probe",                                       // mounted at /dama-admin/:pgEnv/probe
 *     "workers": ["probe/load"],                                 // task workers it registers
 *     "schedulables": { "probe/load": { "label": "Load", "defaultCron": "0 3 * * *" } },
 *     "openRoutes": ["POST /webhook"], "longRoutes": ["POST /upload"]
 *   },
 *   "resources": { "memoryMb": 256, "cpuPercent": 50, "connections": 3 }
 *
 * Permissions are what the site's admin accepts (`plugin_activation.permissions`, store.js activationWriteCheck):
 * so a new capability, read, open route or host in an update needs a new consent, and the old version keeps
 * running until it is given. The server reads `server` from the manifest instead of running the plugin's code;
 * the plugin's process reports what it registered, and anything it did not declare is refused.
 */

const CAPABILITIES = {
  metadata: 'create and change its own sources and views',
  sources: 'read and write rows of its own sources, and read the sources it lists',
  tables: 'create tables for its sources and adopt tables it built',
  sql: 'run its own SQL on the database, as its own login (only on its own tables and the sources it lists)',
  tasks: 'queue background tasks and report their progress',
  storage: 'keep files in its own folder',
  auth: 'check what the signed-in user may do',
  lineage: 'read which views a view was built from',
};
const ROUTE = /^(GET|POST|PUT|PATCH|DELETE) \/[A-Za-z0-9_\-/:.]*$/;
const NAME = /^[a-z][a-z0-9_]*$/;
// names whose Postgres role or schemas would collide with the owner role or another plugin's scratch schema (pg.js)
const RESERVED = (n) => n === 'owner' || /_scratch$/.test(n);
const WORKER = /^[a-z][a-z0-9_]*(\/[a-z0-9_\-]+)+$/;
const HOST = /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?$/i;
const ACTIVE = ['html', 'svg', 'javascript'];
const LIMITS = { memoryMb: [64, 4096], cpuPercent: [5, 400], connections: [1, 20] };

/** Problems with the isolation part of a manifest (`dms` of a package.json, or a release index.json). */
function validateIsolation(dms, { name } = {}) {
  const errors = [];
  if (dms.isolation === undefined) return errors;
  if (dms.isolation !== 'process') return [`isolation must be "process"`];
  if (name && RESERVED(name)) errors.push(`name "${name}" is reserved for isolated plugins (owner, or ending in _scratch)`);
  const perms = dms.permissions || {};
  for (const c of perms.capabilities || []) if (!CAPABILITIES[c]) errors.push(`permissions.capabilities: unknown "${c}" (${Object.keys(CAPABILITIES).join(', ')})`);
  for (const s of perms.sourcesRead || []) if (typeof s !== 'string' || !s.trim()) errors.push('permissions.sourcesRead: source names');
  for (const r of perms.openRoutes || []) if (!ROUTE.test(r)) errors.push(`permissions.openRoutes: "${r}" is not "METHOD /path"`);
  for (const h of perms.egress || []) if (!HOST.test(h)) errors.push(`permissions.egress: "${h}" is not a host name`);
  for (const a of perms.activeContent || []) if (!ACTIVE.includes(a)) errors.push(`permissions.activeContent: "${a}" (${ACTIVE.join(', ')})`);
  if (perms.schemas?.length) errors.push('permissions.schemas: an isolated plugin keeps its data in sources (capability "tables"), not schemas of its own');
  const server = dms.server;
  if (!server || typeof server !== 'object') errors.push('server: an isolated plugin declares what its server entry registers');
  else {
    // its routes, workers and schedules live under its own name, so it cannot claim another data type's
    // (security review finding 4)
    if (server.dataType !== undefined && server.dataType !== name) errors.push(`server.dataType: an isolated plugin's data type is its own name ("${name}")`);
    for (const w of server.workers || []) {
      if (!WORKER.test(w)) errors.push(`server.workers: "${w}" is not "type/name"`);
      else if (name && !w.startsWith(`${name}/`)) errors.push(`server.workers: "${w}" must start with "${name}/"`);
    }
    for (const [w, s] of Object.entries(server.schedulables || {})) {
      if (!(server.workers || []).includes(w)) errors.push(`server.schedulables.${w}: not among server.workers`);
      if (!s || typeof s.label !== 'string') errors.push(`server.schedulables.${w}: a label`);
    }
    for (const k of ['openRoutes', 'longRoutes']) for (const r of server[k] || []) if (!ROUTE.test(r)) errors.push(`server.${k}: "${r}" is not "METHOD /path"`);
    for (const r of server.openRoutes || []) {
      if (!(perms.openRoutes || []).includes(r)) errors.push(`server.openRoutes: "${r}" must also be in permissions.openRoutes, so the admin sees it`);
    }
    if ((server.workers || []).length && !(perms.capabilities || []).includes('tasks')) errors.push('server.workers: needs the "tasks" capability');
    if (!(dms.entries || {}).server) errors.push('entries.server: an isolated plugin needs a server entry');
  }
  for (const [k, v] of Object.entries(dms.resources || {})) {
    if (!LIMITS[k]) errors.push(`resources.${k}: unknown (${Object.keys(LIMITS).join(', ')})`);
    else if (!Number.isFinite(v) || v < LIMITS[k][0] || v > LIMITS[k][1]) errors.push(`resources.${k}: between ${LIMITS[k][0]} and ${LIMITS[k][1]}`);
  }
  return errors;
}

/**
 * The isolated plugin's declared shape from a release index.json, normalised, or null when it is not isolated.
 * Operator caps (DMS_PLUGIN_MAX_MEMORY_MB, DMS_PLUGIN_MAX_CONNECTIONS) bound what it asks for.
 */
function isolatedSpec(index, { env = process.env } = {}) {
  if (!index || index.isolation !== 'process') return null;
  const perms = index.permissions || {};
  const server = index.server || {};
  const cap = (k, dflt, max) => Math.min(Number(index.resources?.[k]) || dflt, Number(env[max]) || Infinity);
  return {
    name: index.name,
    version: index.version,
    dataType: index.name,
    workers: [...(server.workers || [])],
    schedulables: { ...(server.schedulables || {}) },
    openRoutes: [...(server.openRoutes || [])],
    longRoutes: [...(server.longRoutes || [])],
    capabilities: new Set(perms.capabilities || []),
    sourcesRead: [...(perms.sourcesRead || [])],
    egress: [...(perms.egress || [])],
    activeContent: new Set(perms.activeContent || []),
    resources: {
      memoryMb: cap('memoryMb', 256, 'DMS_PLUGIN_MAX_MEMORY_MB'),
      cpuPercent: cap('cpuPercent', 50, 'DMS_PLUGIN_MAX_CPU_PERCENT'),
      connections: cap('connections', 3, 'DMS_PLUGIN_MAX_CONNECTIONS'),
    },
  };
}

/** A permission in words, for the consent list ("capabilities:sql" → what it lets the plugin do). */
function describePermission(p) {
  const [kind, ...rest] = String(p).split(':');
  const v = rest.join(':');
  switch (kind) {
    case 'capabilities': return CAPABILITIES[v] ? `${CAPABILITIES[v]}${v === 'sql' ? ' (raw SQL, and the whole network to reach the database)' : ''}` : p;
    case 'sourcesRead': return `read the source "${v}"`;
    case 'openRoutes': return `answer ${v} for anyone, signed in or not`;
    // until egress is filtered, a declared host opens the whole network (security review finding 11)
    case 'egress': return `connect to ${v} (for now: the whole network, not only that host)`;
    case 'isolation': return 'runs its server code in its own sandboxed process';
    case 'server': return 'runs its server code INSIDE the server, with full access to its data and secrets';
    case 'workers': return `run the background task ${v}`;
    case 'longRoutes': return `requests to ${v} with no size or time limit`;
    case 'resources': return `resources: ${v.replace('=', ' ')}`;
    case 'activeContent': return `serve ${v} on this site's address`;
    case 'schemas': return `its own database schema "${v}"`;
    case 'taskTypes': return `run tasks of type ${v}`;
    case 'requires': return `needs the plugin ${v}`;
    default: return p;
  }
}

module.exports = { CAPABILITIES, validateIsolation, isolatedSpec, describePermission };
