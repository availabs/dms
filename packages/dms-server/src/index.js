const express = require('express');
const compression = require('compression')
const falcorExpress = require('./utils/falcor-express');
const falcorRoutes = require('./routes');
const { createRequestLogger, logEntry } = require('./middleware/request-logger');
const { createJwtMiddleware } = require('./auth/jwt');
const { registerAuthRoutes } = require('./auth');
const { registerUploadRoutes } = require('./dama/upload');
const requestIp = require('request-ip');

// Install process-level safety nets before anything else, so nothing can
// escape before they are armed. These deliberately keep the process alive on
// an uncaught exception rather than exiting — see utils/process-safety.js for
// the reasoning and the DMS_EXIT_ON_UNCAUGHT escape hatch.
const { installProcessSafetyNets } = require('./utils/process-safety');
installProcessSafetyNets({ logEntry,
  // uncaught faults are grouped and counted in error telemetry (src/telemetry/errors.js)
  onFault: (kind, err) => require('./telemetry/errors').record(err, { source: 'server', kind }) });

// Heap snapshot for OOM diagnosis — writes a .heapsnapshot file when heap exceeds threshold.
// Run with: node --max-old-space-size=8192 src/index.js
// Then open the .heapsnapshot in Chrome DevTools → Memory tab.
const HEAP_SNAPSHOT_THRESHOLD_MB = parseInt(process.env.DMS_HEAP_SNAPSHOT_MB, 10) || 0;
if (HEAP_SNAPSHOT_THRESHOLD_MB > 0) {
  const v8 = require('v8');
  const { writeFileSync } = require('fs');
  let _snapshotTaken = false;
  setInterval(() => {
    if (_snapshotTaken) return;
    const heapMB = process.memoryUsage().heapUsed / 1048576;
    if (heapMB > HEAP_SNAPSHOT_THRESHOLD_MB) {
      _snapshotTaken = true;
      const file = v8.writeHeapSnapshot();
      console.log(`[heap] Snapshot written to ${file} (heap was ${heapMB.toFixed(0)}MB)`);
    }
  }, 5000).unref();
}

const app = express();
// Telemetry: every request timed, first in line so static files, SSR and the 404 count too (src/telemetry/http.js,
// plat_observability E2). Synchronous and O(1); DMS_TELEMETRY_HTTP=off stops it.
const telemetryHttp = require('./telemetry/http');
app.use(telemetryHttp.middleware());
app.use(compression())

// GET /_dms/health for an external uptime monitor (src/health, plat_observability E7): before the hub redirect, CORS,
// auth and the hosted sites, so every host answers it the same. 200 when the DMS and auth databases answer, else 503.
require('./health').mountHealth(app, {
  databases: () => [
    ['dms', require('./db').getDb(process.env.DMS_DB_ENV || 'dms-sqlite')],
    ['auth', require('./db').getDb(process.env.DMS_AUTH_DB_ENV || 'auth-sqlite')],
  ],
});

// Site hosting: a request for a site's host gets that site's built client files
// and never reaches the API routes, CORS or auth middleware below. Sites live in
// the "<checkout>-sites" folder next to the app checkout (the same root the SSR
// mount uses); without that folder no request matches. See sites/index.js.
// Tenant hub (DMS_ROOT_DOMAIN): a tenant with a primary domain is served there; a page request on
// its other hosts is redirected first (utils/primaryRedirect.js). A no-op on every other server.
app.set('trust proxy', true); // req.protocol from nginx's X-Forwarded-Proto (also set below, for req.ip)
app.use(require('./utils/primaryRedirect').createPrimaryRedirect());

// A verified domain alias of a hub tenant is served by the site that serves the root domain.
const { resolveHost: resolveTenantHost, rootDomain: hubRootDomain } = require('./utils/subdomain');
const { createSitesMiddleware } = require('./sites');

// Per-site CSS compiled by the server (src/dms/planning/tasks/current/server-compiled-site-css.md). Its routes go
// before the hosted sites, whose fallback answers any unknown path with index.html. The candidate manifest is the
// served build's (DMS_DIST_DIR, as SSR uses it), or DMS_CSS_MANIFEST; without one the feature is off and pages
// keep the in-browser compiler.
const siteCss = require('./css/siteCss');
const appRoot = require('path').resolve(__dirname, '../../../../..');
// The build is the app's: DMS_APP_ROOT (the launcher sets it in an app folder that installed this server from npm),
// else the repo layout (dms-template), as the server render finds it below.
const cssManifest = () => process.env.DMS_CSS_MANIFEST
  || (process.env.NODE_ENV === 'production'
    ? require('path').join(require('path').resolve(process.env.DMS_APP_ROOT ? require('path').resolve(process.env.DMS_APP_ROOT) : appRoot, process.env.DMS_DIST_DIR || 'dist'), 'client', '.dms', 'css-candidates.json')
    : null);
const siteType = () => process.env.DMS_TYPE || process.env.VITE_DMS_TYPE;
siteCss.registerRoutes(app, { defaultManifest: cssManifest });
// Installed plugins' files (plugins/routes.js; dms-plugin-system.md P2): public and immutable, before the hosted sites
const pluginRoutes = require('./plugins/routes');
const pluginStore = require('./plugins/store');
pluginRoutes.registerFileRoutes(app);
// The web analytics collector (routes/analytics; platform-web-analytics.md): public, before the hosted sites, so a
// site's tracker posts to its own host as well as to this API host
require('./routes/analytics').registerAnalyticsCollector(app, { sitesDir: `${appRoot}-sites` });
// an activation names an installed version (or gets the current one): checked on every general write of one
require('./routes/dms/write-checks').registerWriteCheck('plugin_activation', pluginStore.activationWriteCheck());
// a site row created with no grants gets a new site's defaults (routes/auth/siteDefaults.js)
require('./routes/dms/write-checks').registerWriteCheck('site', require('./routes/auth/siteDefaults').siteWriteCheck());

// The remote MCP server and its OAuth sign-in (src/mcp; agent-themes-from-chat.md P5), when @availabs/dms-mcp is
// installed: before the hosted sites, so a site's own address serves /mcp and its own consent page. Its routes
// parse their own bodies and set their own CORS. The auth database and port are read at request time.
require('./mcp').mountMcp(app, { getDb: () => getDb(authDbEnv), port: () => PORT });

const sitesMiddleware = createSitesMiddleware({
  sitesDir: `${appRoot}-sites`,
  aliasOf: (host) => (resolveTenantHost(host, hubRootDomain())?.alias ? hubRootDomain() : null),
  // a hosted build's index.html links its site's sheet: the app and type its deploy-info.json was built with,
  // compiled from that build's own candidate manifest
  transformIndex: async ({ dir, html }) => {
    const info = JSON.parse(require('fs').readFileSync(require('path').join(dir, 'deploy-info.json'), 'utf8'));
    const env = info.env || {};
    const sheet = await siteCss.sheetFor({
      app: env.VITE_DMS_APP, type: env.VITE_DMS_TYPE,
      manifestFile: require('path').join(dir, '.dms', 'css-candidates.json'),
    });
    return siteCss.applyToHtml(html, siteCss.headInfo(sheet));
  },
});
app.use(sitesMiddleware);

const PORT = process.env.PORT || 3001;

app.use(express.raw({ limit: "500mb", type: "application/octet-stream" }));
app.use(express.text({ limit: "500mb", type: "text/*" }));
app.use(express.json({ limit: "500mb" })); // to support JSON-encoded bodies
app.use(express.urlencoded({
  limit: "100mb", extended: true,
})); // to support URL-encoded bodies
// CORS (cors.js, ITS plan 1.3): every origin until DMS_CORS_ORIGINS is set; then only this server's own sites, the
// listed origins (sites hosted elsewhere, e.g. Netlify) and, by DMS_CORS_ALLOW_LOCALHOST (on unless
// NODE_ENV=production), localhost may call the API from a browser.
const cors = require('./cors');
app.use(cors.corsMiddleware(cors.createCorsCheck({
  servesHost: (hostname) => sitesMiddleware.servesHost(hostname) || !!resolveTenantHost(hostname, hubRootDomain()),
})));
console.log(cors.describe());

// #################################################################
// #################################################################
// #################################################################
// #################################################################

// THIS SETTING ALLOWS EXPRESS TO CORRECTLY IDENTIFY IP ADDRESSES
// WHILE SITTING BEHIND A REVERSE-PROXY (NGINX)
app.set('trust proxy', true);

// THIS MIDDLEWARE WILL DETECT THE IP ADDRESS OF REQUESTS
// AND SET IT ON THE REQUEST OBJECT AS: req.clientIp
app.use(requestIp.mw());

// #################################################################
// #################################################################
// #################################################################
// #################################################################

// When SSR is not enabled, show a simple status page at /
if (!process.env.DMS_SSR) {
  app.get('/', (req, res) => {
    res.send('DMS Server running. SSR is disabled — set DMS_SSR=1 to enable.');
  });
}

// Request timeout — prevent requests from hanging forever and leaking memory.
// Graph requests get a longer timeout since they can involve recursive ref-following.
const REQUEST_TIMEOUT = 30_000; // 30s default
const GRAPH_TIMEOUT = 120_000;  // 2 min for Falcor graph requests
app.use((req, res, next) => {
  // A data type's declared long routes (its registration's `longRoutes`, e.g. routing's searches, 60 s+) keep
  // no app-level timeout; the core names none of them (dms-plugin-system.md, P0).
  if (require('./dama/datatypes').isLongRoute(req.method, req.path)) { next(); return; }
  const timeout = req.path.startsWith('/graph') ? GRAPH_TIMEOUT : REQUEST_TIMEOUT;
  req.setTimeout(timeout, () => {
    if (!res.headersSent) {
      console.warn(`[timeout] ${req.method} ${req.path} timed out after ${timeout}ms`);
      res.status(408).json({ error: 'Request timeout' });
    }
  });
  next();
});

// Request logging middleware (enable with DMS_LOG_REQUESTS=1)
app.use(createRequestLogger());

// Static file serving — before auth so download links are publicly accessible
const storage = require('./dama/storage');
if (storage.type === 'local' && storage.dataDir) {
  app.use('/files', require('express').static(storage.dataDir));
}

// Auth routes — registered BEFORE JWT middleware (login/signup don't need auth)
const authDbEnv = process.env.DMS_AUTH_DB_ENV || 'auth-sqlite';
const { getDb, awaitReady } = require('./db');
registerAuthRoutes(app, getDb(authDbEnv));
// Sign-in logs and request log files pruned to DMS_LOG_RETENTION_DAYS, daily (auth/retention.js, ITS #9). Off when unset.
require('./auth/retention').startLogRetention({ getAuthDb: () => getDb(authDbEnv), logsDir: require('./utils/var-dir').logsDir() });

// The page host's session cookie (auth/session.js): POST /_session from the page itself; read only by the SSR
// mount below to render pages as the signed-in user. The API never reads it.
const { createSessionRoute, createSessionResolver } = require('./auth/session');
app.post('/_session', createSessionRoute(authDbEnv));

// JWT auth middleware — validates Authorization header, attaches req.availAuthContext
app.use(createJwtMiddleware(authDbEnv));

// Access log — the guards' refusals, counted (GET /dms-admin/:app/access-log, `${app} Admin` or a holder of all-sites)
const { registerAccessLogRoutes } = require('./access-log');
registerAccessLogRoutes(app);

// Telemetry — the observability writer (src/telemetry; plat_observability E1): counted in memory, written once a
// minute into the `telemetry` schema. GET /dms-admin/_telemetry/* needs all-sites. DMS_TELEMETRY=off stops it.
require('./telemetry/routes').registerTelemetryRoutes(app, { authDbEnv });
require('./telemetry').activate();
require('./telemetry/jobs').start();
require('./telemetry/process').start();     // the 10 s saturation sampler (E2); DMS_TELEMETRY_PROCESS=off stops it
require('./telemetry/alerts').start();      // E8: email to DMS_ALERT_EMAILS on thresholds over the telemetry; off without it
// E9: this start and its release, for the Ops page's release markers (after the tables exist; never blocks startup)
setTimeout(() => require('./telemetry/releases').noteStart(), 5000).unref();

// Format declarations — what scripts/register-formats.js registered for a site, read-only (routes/auth/formats.js)
require('./routes/auth/formats').registerFormatRoutes(app);

// Who a row's own grants name (users, and the members of the groups named), for anyone who may read
// the row: GET /dms/:app/rows/:id/grantees (routes/auth/grantees.js)
require('./routes/auth/grantees').registerGranteeRoutes(app, { authDbEnv });

// Tenant domain aliases — the hub only (routes/domains; tenant-external-domains.md, Phase B)
require('./routes/domains').registerDomainRoutes(app);

// Static apps (the static_app pattern): where the page frames them from, and the check on their file rows.
// Their files are served by a listener of their own on DMS_APP_CONTENT_PORT, another origin (src/app_content).
require('./app_content').mount(app);

// Which site a host shows, and the hub's sign-up page: GET /_dms/site (routes/hostSite.js; dms login / publish)
require('./routes/hostSite').registerHostSiteRoutes(app);

// Deleting a tenant of the hub, with a backup first (routes/tenants; tenant-subdomain-uniqueness.md)
require('./routes/tenants').registerTenantRoutes(app);

// Installing a plugin release (plugins/routes.js): hub staff holding install-plugins, judged whatever DMS_AUTH_MODE says
pluginRoutes.registerAdminRoutes(app, {
  controller: require('./routes/dms/dms.route').controller,
  siteCan: require('./routes/auth').siteCan,
  requireUser: require('./routes/auth/requestUser').requireUser,
});

// Theme drafts built into plugin releases by this server (plugins/themeRoutes.js; agent-themes-from-chat.md P3):
// manage-themes on the site row, judged whatever DMS_AUTH_MODE says; and the check on every `theme_draft` write
require('./plugins/themeRoutes').registerThemeRoutes(app);
require('./plugins/themeRoutes').registerDraftWriteCheck();

// Files into a static app or a theme draft from outside an agent (file_intake; agent-design-systems-full-method.md
// P7): upload links for the signed-in person, and an https import guarded against this server's own network
require('./file_intake').registerFileIntakeRoutes(app);

// Screenshots of the site's own pages and its static apps, for an agent to look at what it made (screenshot;
// agent-design-systems-full-method.md P8): headless Chromium when playwright-core is installed, only this site's origins
require('./screenshot').registerScreenshotRoutes(app, { port: () => PORT });

// A site's icon, app name and colours; its manifest, icons and service worker by Host (routes/appSettings;
// site-app-settings-pwa.md)
require('./routes/appSettings').registerAppSettingsRoutes(app);

// An app's Analytics settings page, and the hourly copy into DataManagers that asked for one (routes/analytics;
// platform-web-analytics.md)
require('./routes/analytics').registerAnalyticsRoutes(app);
require('./routes/analytics/expose').startCopyJob();

// Deleting a pattern or a theme with what it owns, plan first, backup first (routes/dms/ownerDeleteHttp.js;
// safe-delete-removes-rows.md)
require('./routes/dms/ownerDeleteHttp').registerOwnerDeleteRoutes(app);

// The Storage pages: usage, and cleaning up rows nothing can reach, plan first, backup first
// (routes/dms/storageHttp.js; orphan-sweeper.md)
require('./routes/dms/storageHttp').registerStorageRoutes(app);

// Upload routes — DAMA-compatible file upload endpoints (after JWT so uploads are authenticated)
registerUploadRoutes(app);

// Schedule routes — cron schedules for data-type loaders (after JWT; mutations require auth)
const { registerScheduleRoutes } = require('./dama/tasks/schedule-routes');
registerScheduleRoutes(app);

// PDF export — renders site pages to one PDF as a background job (needs no permission; see src/pdf/index.js)
const { registerPdfRoutes } = require('./pdf');
registerPdfRoutes(app);

// Performance runs from a pattern's Performance tab: the perf engine as a background job (edit-pattern; src/perf/index.js)
const { registerPerfRoutes } = require('./perf');
registerPerfRoutes(app);

// The dataset result cache (routes/uda/resultCache.js): its counters, and a way to empty it. Signed in only.
app.get('/admin/uda-cache', (req, res) => {
  if (!require('./routes/auth/requestUser').requireUser(req, res)) return;
  res.json(require('./routes/uda/resultCache').resultCache().stats());
});
app.post('/admin/uda-cache/clear', (req, res) => {
  if (!require('./routes/auth/requestUser').requireUser(req, res)) return;
  require('./routes/uda/resultCache').resultCache().clear();
  res.json({ ok: true });
});

// The `lookup` column type's search: a signed-in user's GET of an outside JSON API, to hosts in DMS_LOOKUP_HOSTS
// only (routes/lookup; lookup-field-row-reorder-owner-rows.md)
require('./routes/lookup').registerLookupRoutes(app);

// Page visit tracking — fire-and-forget from the client on every page navigation.
// No auth required; user_id extracted from JWT if present.
app.post('/track/visit', async (req, res) => {
  try {
    const { app: visitApp, pageId, url, action } = req.body || {};
    if (!visitApp) return res.status(400).json({ error: 'app is required' });
    req.telemetryApp = visitApp;   // the site it counts under in http_metrics (telemetry/http.js appOf)
    const userId = req.availAuthContext?.user?.id || null;
    const { getDb } = require('./db');
    const db = getDb(process.env.DMS_DB_ENV || 'dms-sqlite');
    const tbl = db.type === 'postgres' ? 'dms.page_visits' : 'page_visits';
    await db.promise(
      `INSERT INTO ${tbl} (app, page_id, url, action, ip, user_agent, user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [visitApp, pageId || null, url || null, action || null, req.clientIp || null, req.headers['user-agent'] || null, userId]
    );
    res.status(204).end();
  } catch (e) {
    console.error('[track/visit]', e.message);
    res.status(500).json({ error: e.message });
  }
});

// Log graph requests to console, with DMS_LOG_GRAPH=1 only: telemetry's falcor_metrics and slow_queries hold what
// this line was read for (plat_observability E3 D-E3-2, owner 2026-12-16; ~1 KB of log a second per visitor). Uses
// res.on('finish') so the parsed Falcor context (set by falcor-express on req._falcorContext) is always available,
// avoiding body-parser timing issues with URL-encoded POST bodies.
if (process.env.DMS_LOG_GRAPH === '1') app.use('/graph', (req, res, next) => {
  res.on('finish', () => {
    const ctx = req._falcorContext;
    let method, detail = '';
    try {
      if (ctx?.method) {
        method = ctx.method.toUpperCase();
        if (ctx.callPath) {
          const cp = Array.isArray(ctx.callPath) ? ctx.callPath : JSON.parse(ctx.callPath);
          detail = cp.join('.');
          if (ctx.arguments) {
            const args = Array.isArray(ctx.arguments) ? ctx.arguments : JSON.parse(ctx.arguments);
            const preview = args.map(a => typeof a === 'string' ? a : Array.isArray(a) ? `[${a.length}]` : typeof a === 'object' ? `{${Object.keys(a || {}).slice(0,3).join(',')}}` : String(a));
            detail += ` [${preview.join(', ')}]`;
          }
        } else if (ctx.paths) {
          const paths = Array.isArray(ctx.paths) ? ctx.paths : JSON.parse(ctx.paths);
          detail = paths.slice(0, 3).map(p => Array.isArray(p) ? p.slice(0, 4).join('.') : String(p)).join(' | ');
          if (paths.length > 3) detail += ` (+${paths.length - 3} more)`;
        }
      } else {
        // Fallback: falcor-express didn't parse the request (bad payload, preflight, etc.)
        // Log HTTP method so GET vs POST unknowns are distinguishable.
        const params = req.method === 'POST' ? req.body : req.query;
        method = `${req.method}:${(params?.method || 'unknown').toUpperCase()}`;
      }
    } catch {}
    console.log(`[graph] ${method || 'UNKNOWN'} ${detail || '(no path info)'}`);
  });
  next();
});

const { getSubdomain } = require('./utils/subdomain');
const { requestApp } = require('./routes/auth/requestUser');

app.use(
  '/graph',
  falcorExpress.dataSourceRoute(function (req, res) {
    try {
      const { user = null } = req.availAuthContext || {};
      const subdomain = getSubdomain(req);
      const reqMeta = {
        ip: req.clientIp || null,
        userAgent: req.headers['user-agent'] || null,
        authState: user ? 'authenticated' : 'unauthenticated',
        // how the write arrived, for change history rows: the CLI sends 'cli', a browser nothing
        via: req.headers['x-dms-via'] || null,
      };
      return falcorRoutes({ user, subdomain, reqMeta, requestApp: requestApp(req) });
    } catch (e) {
      console.error('[graph] Error creating data source:', e);
      throw e;
    }
  })
);

// Sync routes — REST endpoints for bootstrap/delta/push
const { createSyncRoutes, startCompaction } = require('./routes/sync/sync');
const syncDbEnv = process.env.DMS_DB_ENV || 'dms-sqlite';
app.use(createSyncRoutes(syncDbEnv));

async function setupAndListen() {
  const secretIssue = require('./auth/utils/crypto').secretProblem();
  if (secretIssue) console.warn(`[auth] WARNING: ${secretIssue}. Set a private one before anyone else can reach this server (everyone signs in again).`);
  await awaitReady();

  // Register workers and plugins — always, so handlers are available
  // even when tasks are queued against arbitrary pgEnvs via upload routes
  const { registerUploadWorkers } = require('./dama/upload/workers');
  registerUploadWorkers();

  const { registerDatatype, mountDatatypeRoutes } = require('./dama/datatypes');
  registerDatatype('pmtiles', require('./dama/datatypes/pmtiles'));

  // App-owned datatype plugins — load via DMS_EXTRA_DATATYPES if set.
  // Resolved against cwd so relative paths (e.g. `./server/register-datatypes.js`)
  // work in dev without depending on dms-server's own location.
  const extraDatatypes = process.env.DMS_EXTRA_DATATYPES;

  if (extraDatatypes) {
    try {
      const registerExtra = require(require('path').resolve(extraDatatypes));
      registerExtra({ registerDatatype });
    } catch (e) {
      console.error(`[datatypes] Failed to load DMS_EXTRA_DATATYPES=${extraDatatypes}:`, e.message);
    }
  }

  // Installed plugins with server code (plugins/store.js): their current version, registered at start (code
  // installed since takes the next restart, D2), routes judged under enforce. A compiled-in data type wins.
  const { isDatatypeRegistered } = require('./dama/datatypes');
  const installedServer = pluginStore.registerInstalledServerPlugins(registerDatatype, { isRegistered: isDatatypeRegistered });
  if (installedServer.length) console.log(`[plugins] installed plugins with server code: ${installedServer.join(', ')}`);
  // An app's own plugin folders (DMS_LOCAL_PLUGINS): registered from source, isolated ones still sandboxed.
  const localServer = pluginStore.registerLocalPlugins(registerDatatype, { isRegistered: isDatatypeRegistered });
  if (localServer.length) console.log(`[plugins] local plugins with server code: ${localServer.join(', ')}`);

  // Optional app-owned page-delete side effect — load via DMS_PAGE_DELETE_HOOK
  // if set. Same shape as DMS_EXTRA_DATATYPES above: an env var pointing at a
  // CommonJS module, resolved against cwd. The module's default export is a
  // single async function called by dms.controller.js's cascadePageDelete for
  // every deleted page row on every app this server hosts.
  const pageDeleteHookPath = process.env.DMS_PAGE_DELETE_HOOK;

  if (pageDeleteHookPath) {
    try {
      const onPageDeleted = require(require('path').resolve(pageDeleteHookPath));
      require('./routes/dms/dms.controller').setPageDeleteHook(onPageDeleted);
    } catch (e) {
      console.error(`[page-delete-hook] Failed to load DMS_PAGE_DELETE_HOOK=${pageDeleteHookPath}:`, e.message);
    }
  }

  // Optional app-owned after-write side effect — load via DMS_WRITE_HOOK if set (writeHook.js). Same shape
  // again: a CommonJS module resolved against cwd whose default export is one async function, called after
  // every committed row write with ({ action, app, type, id, data, revision }, ctx). Never blocks a write.
  const writeHookPath = process.env.DMS_WRITE_HOOK;

  if (writeHookPath) {
    try {
      const onWrite = require(require('path').resolve(writeHookPath));
      require('./writeHook').setWriteHook(onWrite, {
        controller: require('./routes/dms/dms.route').controller,
        authDb: require('./db').getDb(authDbEnv),   // (the getDb below is declared later in this function)
        push: require('./push'),
      });
      console.log(`[write-hook] loaded ${writeHookPath}`);
    } catch (e) {
      console.error(`[write-hook] Failed to load DMS_WRITE_HOOK=${writeHookPath}:`, e.message);
    }
  }

  // Mount plugin routes with shared helpers
  const tasks = require('./dama/tasks');
  const metadata = require('./dama/upload/metadata');
  const lineage = require('./dama/lineage');
  const damaDelete = require('./dama/delete');
  const { requireUser, requestUserId } = require('./routes/auth/requestUser');
  const { requireCan } = require('./routes/auth');
  const { authorizeViewAction } = require('./dama/upload/auth');
  const { getDb, loadConfig } = require('./db');
  // Plugin writes need a signed-in user (writeGate, mounted per plugin) and then the route's own permission.
  // Each helper answers the request itself (401 / 403) and returns null when the caller is refused.
  // For routes that used to answer anyone: authorizePublish(req, res, sourceId) (new source: create-source
  // on the named pattern; new version: create-view / update-source) and authorizeSourceWrite(req, res,
  // { sourceId, viewId }, perms) — both follow DMS_AUTH_MODE (dama/datatypes/auth.js).
  // Strict ones (login always): requireCan(req, res, { source: sourceId, perms: perms }) reads the pgEnv from
  // req.params.pgEnv; authorizeViewAction(req, res, viewId, perms, bodySourceId) checks the view's own source.
  // holdsSourcePermission(req, sourceId, perms) answers nothing: for what a reply carries (a secret only an
  // editor sees), judged as reads are (DMS_AUTH_MODE).
  mountDatatypeRoutes(app, {
    queueTask: tasks.queueTask,
    getTaskStatus: tasks.getTaskStatus,
    getTaskEvents: tasks.getTaskEvents,
    dispatchEvent: tasks.dispatchEvent,
    createDamaSource: metadata.createDamaSource,
    createDamaView: metadata.createDamaView,
    ensureSchema: metadata.ensureSchema,
    deleteDamaView: damaDelete.deleteDamaView,
    getViewLineage: lineage.getViewLineage,
    getSourceLineage: lineage.getSourceLineage,
    requireUser,
    // ONE guard per transport since 2026-11-03: name the subject with `source` or `pattern`.
    // `requireSourcePermission` / `requirePatternPermission` were the same question twice.
    requireCan,
    authorizeViewAction,
    ...require('./dama/datatypes/auth').pluginHelpers,
    requestUserId,
    getDb,
    loadConfig,
    storage: require('./dama/storage'),
  });

  // Task system — recover stalled tasks and start polling for all dama-role databases.
  const { findConfigsByRole, isReadOnly } = require('./db/config');
  const damaEnvs = new Set(findConfigsByRole('dama'));
  if (process.env.DAMA_DB_ENV) damaEnvs.add(process.env.DAMA_DB_ENV);

  if (damaEnvs.size > 0) {
    console.log(`[tasks] Initializing for dama envs: ${[...damaEnvs].join(', ')}`);
    for (const env of damaEnvs) {
      try {
        getDb(env); // ensure connection + table init is queued
      } catch (err) {
        console.warn(`[tasks] Could not load db for ${env}: ${err.message}`);
      }
    }
    await awaitReady(); // wait for all inits to complete

    // A read-only database never gets this server's jobs: recovering, claiming or firing them would write it.
    const readOnlyEnvs = [...damaEnvs].filter(env => isReadOnly(env));
    if (readOnlyEnvs.length) console.log(`[tasks] No task recovery, polling or schedules for read-only: ${readOnlyEnvs.join(', ')}`);

    const schedules = require('./dama/tasks/schedules');
    for (const env of damaEnvs) {
      if (readOnlyEnvs.includes(env)) continue;
      try {
        await tasks.recoverStalledTasks(env);
        tasks.startPolling(env);
        schedules.startScheduleSweep(env);
      } catch (err) {
        console.warn(`[tasks] Could not start polling for ${env}: ${err.message}`);
      }
    }
  }

  // DMS task system — parallel to DAMA's, but targeting the DMS db so DMS-
  // native workers (internal_table publish) don't depend on a DAMA pgEnv.
  try {
    const dmsTasks = require('./dms/tasks');
    await dmsTasks.recoverStalledTasks();
    // startPolling is a no-op until a handler is registered — safe to call.
    dmsTasks.startPolling();
  } catch (err) {
    console.warn(`[dms-tasks] Could not initialize: ${err.message}`);
  }

  // SSR: opt-in via DMS_SSR env var. `ssrHandle` also hears every change notice (notifyAll, below).
  let ssrHandle = null;
  if (process.env.DMS_SSR) {
    const path = require('path');
    // The app's folder: DMS_APP_ROOT (the launcher sets it to the working folder), else the repo layout
    // where this package sits five folders under the app (dms-template).
    const root = process.env.DMS_APP_ROOT ? path.resolve(process.env.DMS_APP_ROOT) : path.resolve(__dirname, '../../../../..');
    // The render setup: the sibling package in the repo. With DMS_APP_ROOT (an app that installed this server
    // from npm) it comes from the app's own copy of @availabs/dms, so the server and the page run one copy.
    let ssrSetup = '../../dms/src/render/ssr2/express/setup.mjs';
    if (process.env.DMS_APP_ROOT) {
      const fromApp = require('module').createRequire(path.join(root, 'package.json'));
      ssrSetup = require('url').pathToFileURL(fromApp.resolve('@availabs/dms/src/render/ssr2/express/setup.mjs')).href;
    }
    const { mountSSR } = await import(ssrSetup);
    // Everything still unanswered from here on is server-rendered (or its static assets): telemetry's kind `ssr`
    app.use(telemetryHttp.mark('ssr'));
    // Pages answer GET and HEAD. Any other method that no API route took (a POST to /auth/login, meant for
    // POST /login) is refused here rather than answered 200 with the app shell. No route has a server action.
    app.use((req, res, next) => {
      if (req.method === 'GET' || req.method === 'HEAD') return next();
      res.set('Allow', 'GET, HEAD').status(405).json({ error: `${req.method} ${req.path}: this address is a page and answers GET only` });
    });
    const pgEnvStr = process.env.DMS_PG_ENVS || process.env.VITE_DMS_PG_ENVS || '';
    const pgEnvs = pgEnvStr.split(',').filter(Boolean);

    // Where a production build lives: DMS_DIST_DIR (absolute, or relative to the project root; default
    // dist), holding client/ and server/entry-ssr.js as `vite build` writes them. A local production run
    // can keep its build in dist-ssr/, away from the dist/ the Netlify scripts upload (deploy/build_ssr.mjs
    // builds into the same setting). Dev mode (NODE_ENV not production) ignores it and serves from src/.
    const distDir = path.resolve(root, process.env.DMS_DIST_DIR || 'dist');
    const ssr = await mountSSR(app, {
      root,
      serverEntry: '/src/entry-ssr.jsx',
      clientDir: path.join(distDir, 'client'),
      serverBundle: path.join(distDir, 'server', 'entry-ssr.js'),
      // the site's manifest, icons and service worker in the page head (routes/appSettings)
      // and the analytics tracker's app and type (routes/analytics)
      getHeadTags: async (req) => (await require('./routes/appSettings').headTags(req)) + (await require('./routes/analytics').headTag(req).catch(() => '')),
      // the site's server-compiled sheet (css/siteCss.js), for the build's <link data-dms-site-css>
      getSiteCss: async (req) => siteCss.headInfo(await siteCss.sheetFor({
        app: await require('./routes/appSettings/store').appForHost(req.headers.host),
        type: siteType(),
        manifestFile: cssManifest(),
      })),
      // who is asking for a page: the session cookie (rsc-view-pages.md phase 1)
      resolveSession: createSessionResolver(authDbEnv),
      handlerConfig: {
        apiHost: `http://localhost:${PORT}`,
        siteConfig: {
          app: process.env.DMS_APP || process.env.VITE_DMS_APP,
          type: process.env.DMS_TYPE || process.env.VITE_DMS_TYPE,
          baseUrl: process.env.DMS_BASE_URL || process.env.VITE_DMS_BASE_URL || '/list',
          authPath: process.env.DMS_AUTH_PATH || process.env.VITE_DMS_AUTH_PATH || '/auth',
        },
        pgEnvs,
        isMultiTenant: (process.env.DMS_MULTI_TENANT || process.env.VITE_DMS_MULTI_TENANT) === '1',
        rootDomain: process.env.DMS_ROOT_DOMAIN || process.env.VITE_DMS_ROOT_DOMAIN || '',
        // installed plugins a site turns on are imported from their version folder (plugins/store.js)
        resolvePluginUrl: (name, version) => pluginStore.ssrEntryUrl(name, version),
        // the longest a route's shared page data is kept without a change notice (render/ssr2/dataVersions.js)
        ...(process.env.DMS_SSR_DATA_MAX_AGE_MS !== undefined && Number.isFinite(Number(process.env.DMS_SSR_DATA_MAX_AGE_MS))
          ? { dataMaxAgeMs: Number(process.env.DMS_SSR_DATA_MAX_AGE_MS) } : {}),
      },
    });
    ssrHandle = ssr;
    // The hub: a tenant or domain change (alias verified / removed, primary moved, tenant added) changes
    // what a host renders, so the SSR handler's per-host route cache starts over (tenant-external-domains.md).
    if (ssr && ssr.invalidateRoutes) {
      require('./routes/domains/store').onChange(() => ssr.invalidateRoutes());
    }
  }

  // 404 catch-all — must be last middleware (after SSR if enabled)
  app.use((req, res, next) => {
    res.status(404).send("Invalid Request.");
  });
  // Errors passed to next(), SSR's included: grouped in error telemetry, then on to Express's handler unchanged
  app.use(require('./telemetry/errors').middleware());

  // HOST unset: every interface, as always. The dms-server launcher sets 127.0.0.1 (bin/dms-server.js).
  const server = app.listen(...(process.env.HOST ? [PORT, process.env.HOST] : [PORT]), () => {
    console.log(`DMS Server running on port ${PORT}`);
    try {
      console.log(`  Split mode: ${loadConfig(syncDbEnv).splitMode} (${syncDbEnv}; per-app unless the config or DMS_SPLIT_MODE says legacy)`);
    } catch (err) {
      console.log(`  Split mode: unknown (${syncDbEnv}: ${err.message})`);
    }
    const envEntries = Object.entries(process.env)
      .filter(([key]) => key.startsWith('DMS'));

    if (envEntries.length) {
      console.log('\nEnvironment:');
      for (const [key, value] of envEntries) {
        console.log(`  ${key}=${value}`);
      }
    }
    console.log('');
  });

  // A deploy's restart sends SIGTERM: write what telemetry and the access log hold in memory first (3 s cap),
  // so the last minute isn't lost. A second signal takes the default action (exit at once).
  const flushAndExit = (signal) => {
    console.log(`[shutdown] ${signal}: flushing telemetry and access log`);
    const cap = new Promise(r => setTimeout(r, 3000));
    Promise.race([Promise.allSettled([require('./telemetry').flushNow(3000), require('./access-log').flush(),
      require('./telemetry/alerts').markStopped()]), cap])   // a clean stop: the next start isn't alerted as a crash
      .finally(() => process.exit(0));
  };
  process.once('SIGTERM', () => flushAndExit('SIGTERM'));
  process.once('SIGINT', () => flushAndExit('SIGINT'));

  // the app content origin: static apps' files, on their own port (src/app_content)
  require('./app_content').listen();

  // WebSocket for sync — attach after server is listening
  const { initWebSocket, notifyChange } = require('./routes/sync/ws');
  const syncDb = getDb(syncDbEnv);
  const { userForToken } = require('./auth/jwt');
  initWebSocket(server, syncDb, { userFor: (token) => userForToken(token, getDb(authDbEnv)) });
  startCompaction(syncDb, syncDb.type);

  // Wire change notifications: controller → WS broadcast, push endpoint → WS broadcast.
  //
  // This must be set on the instance dms.route.js serves its routes from, which it exports
  // as `.controller`. dms.controller.js's module default is a DIFFERENT instance (created at
  // import time, never used to serve a request) — and `_notifyChange` is private to each
  // controller closure, so setting it there silently leaves the Falcor path unnotified:
  // change_log rows get written, nothing is ever broadcast. That was the bug from sync's
  // first commit until 2026-10-21; see falcor-writes-not-broadcast.md.
  //
  // Still unwired, same cause: the per-dbEnv controller dama/upload/index.js:34 builds for
  // the file-upload publish handlers.
  //
  // Both also feed the per-site CSS: a saved row's new classes go into its app's sheet (css/siteCss.js), and the
  // server render: the app's pages are read again rather than served from its cache (ssr-logged-in-render-and-
  // stale-cache.md, issue 3).
  const notifyAll = (app, msg) => {
    notifyChange(app, msg);
    require('./writeHook').runWriteHook(app, msg);   // the app's DMS_WRITE_HOOK, after the same commit
    try { siteCss.noteChange(app, msg); } catch (e) { console.warn('[site-css] change not applied:', e.message); }
    try { ssrHandle?.noteChange?.(app, msg); } catch (e) { console.warn('[ssr] change not applied:', e.message); }
  };
  const dmsRoutes = require('./routes/dms/dms.route');
  dmsRoutes.controller.setNotifyChange(notifyAll);

  // Also wire the push endpoint's broadcast callback
  createSyncRoutes._notifyChange = notifyAll;
}

setupAndListen();
