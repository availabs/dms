/**
 * The host a server plugin is given: `register(host)` (plugins/index.js definitionOf).
 *
 * This is the one door from plugin code into the server. A data type reaches the database, DAMA metadata, the
 * task queue, storage and the auth checks through these calls, not through `require('@availabs/dms-server/src/…')`.
 * Task: src/dms/planning/tasks/current/plugin-host-api.md ("option 2": same code, new door).
 *
 * What this does and does not promise (dms-plugin-system.md R4): nothing inside the server process is a security
 * boundary, so this is not a sandbox. It is a versioned, listed API: a plugin's reach is what it calls here, a
 * plugin can be built and loaded outside this source tree, and a later tier can carry the same calls to a plugin
 * running in its own process (each plugin's `host.db` then connecting as its own Postgres role).
 *
 * Every member is loaded on first use, so a plugin that never calls ClickHouse or storage loads neither.
 */

const lazy = (load) => { let v; return () => (v === undefined ? (v = load()) : v); };

const dbMod = lazy(() => require('../db'));
const metadataMod = lazy(() => require('../dama/upload/metadata'));
const deleteMod = lazy(() => require('../dama/delete'));
const lineageMod = lazy(() => require('../dama/lineage'));
const tasksMod = lazy(() => require('../dama/tasks'));
const storageMod = lazy(() => require('../dama/storage'));
const resolverMod = lazy(() => require('../db/table-resolver'));
const requestUserMod = lazy(() => require('../routes/auth/requestUser'));
const authMod = lazy(() => require('../routes/auth'));
const pluginAuthMod = lazy(() => require('../dama/datatypes/auth'));
const uploadAuthMod = lazy(() => require('../dama/upload/auth'));
const udaControllerMod = lazy(() => require('../routes/uda/uda.controller'));
const dmsRouteMod = lazy(() => require('../routes/dms/dms.route'));

/**
 * @param {string} pluginName - the plugin's name (logging; later, its identity as a grantee and its DB role)
 * @param {object} [opts]
 * @param {string} [opts.apiVersion] - the plugin API this server provides
 */
function createHost(pluginName, { apiVersion } = {}) {
  return {
    apiVersion,
    plugin: pluginName,
    log: (...m) => console.log(`[plugin ${pluginName}]`, ...m),

    /** The site's databases. Raw SQL stays allowed for first-party data types (ETL needs it). */
    db: {
      /** The adapter for a pgEnv (Postgres or SQLite): `.query(sql, values)`, `.type`, … */
      get: (pgEnv) => dbMod().getDb(pgEnv),
      /** Resolves once every database the server knows about has finished initialising. */
      ready: () => dbMod().awaitReady(),
      /** The ClickHouse client paired with a pgEnv, or null. */
      clickhouse: (pgEnv) => dbMod().getChDb(pgEnv),
      /**
       * A pgEnv's connection settings, for tools that open their own connection (ogr2ogr, psql, a COPY stream).
       * Listed here so a plugin's use of credentials is visible; a later tier gives each plugin its own role.
       */
      credentials: (pgEnv) => dbMod().getPostgresCredentials(pgEnv),
      /** Which table a DMS row type lives in (split tables). */
      resolveTable: (...a) => resolverMod().resolveTable(...a),
    },

    /** DAMA sources and views: a plugin's data lives here, wherever in the database its tables sit. */
    metadata: {
      createDamaSource: (...a) => metadataMod().createDamaSource(...a),
      createDamaView: (...a) => metadataMod().createDamaView(...a),
      /** Writes to an existing view / source (plugin-host-2b.md): the listed columns only, never identity or access. */
      updateDamaView: (...a) => metadataMod().updateDamaView(...a),
      mergeDamaViewMetadata: (...a) => metadataMod().mergeDamaViewMetadata(...a),
      updateDamaSource: (...a) => metadataMod().updateDamaSource(...a),
      mergeDamaSourceMetadata: (...a) => metadataMod().mergeDamaSourceMetadata(...a),
      cloneViewTable: (...a) => metadataMod().cloneViewTable(...a),
      ensureSchema: (...a) => metadataMod().ensureSchema(...a),
      buildViewTableName: (...a) => metadataMod().buildViewTableName(...a),
      getDefaultNewSourceCategories: (...a) => metadataMod().getDefaultNewSourceCategories(...a),
      deleteDamaView: (...a) => deleteMod().deleteDamaView(...a),
      deleteDamaSource: (...a) => deleteMod().deleteDamaSource(...a),
      /** Mark a source's authoritative view (the same write the datasets admin makes). */
      setAuthoritativeView: (...a) => udaControllerMod().setAuthoritativeView(...a),
    },

    /** Which views a view was built from (metadata.produced_by / dependencies). */
    lineage: {
      parseDependencies: (...a) => lineageMod().parseDependencies(...a),
      getViewLineage: (...a) => lineageMod().getViewLineage(...a),
      getSourceLineage: (...a) => lineageMod().getSourceLineage(...a),
    },

    /** The task queue: background work, progress events, status. */
    tasks: {
      queueTask: (...a) => tasksMod().queueTask(...a),
      getTaskStatus: (...a) => tasksMod().getTaskStatus(...a),
      getTaskEvents: (...a) => tasksMod().getTaskEvents(...a),
      dispatchEvent: (...a) => tasksMod().dispatchEvent(...a),
      updateTaskProgress: (...a) => tasksMod().updateTaskProgress(...a),
    },

    /** File storage (local folder or S3, as the server is configured). */
    get storage() { return storageMod(); },

    /** Who is calling, and the same checks the core routes use. */
    auth: {
      requireUser: (...a) => requestUserMod().requireUser(...a),
      requestUserId: (...a) => requestUserMod().requestUserId(...a),
      requireCan: (...a) => authMod().requireCan(...a),
      authorizeViewAction: (...a) => uploadAuthMod().authorizeViewAction(...a),
      authorizePublish: (...a) => pluginAuthMod().pluginHelpers.authorizePublish(...a),
      authorizeSourceWrite: (...a) => pluginAuthMod().pluginHelpers.authorizeSourceWrite(...a),
      holdsSourcePermission: (...a) => pluginAuthMod().pluginHelpers.holdsSourcePermission(...a),
    },

    /** DMS rows through the same controller the Falcor routes serve from (its writes reach the live tail). */
    dms: {
      get controller() { return dmsRouteMod().controller; },
    },
  };
}

module.exports = { createHost };
