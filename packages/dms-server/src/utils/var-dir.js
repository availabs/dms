/**
 * Where the server keeps the files it writes while running: uploads, installed plugins, compiled site CSS, PDF
 * exports, backups, the task host id, perf reports, request logs.
 *
 * DMS_VAR_DIR unset: `<this package>/var` (and `<this package>/logs` for request logs), as it always was. A
 * checkout and the Docker image (VOLUME /app/var) rely on that.
 * DMS_VAR_DIR set (relative to the working folder): everything goes under it, logs in `<DMS_VAR_DIR>/logs`.
 * The `dms-server` launcher (bin/dms-server.js) sets it to `.dms/var`, because a server installed from npm
 * has its package folder inside node_modules, which an `npm install` may delete.
 *
 * A folder's own variable (DMS_PLUGINS_DIR, DMS_CSS_DIR, …) is read by its caller and still wins.
 */
const path = require('path');

const PACKAGE_DIR = path.resolve(__dirname, '../..');

/** @returns {string} the absolute root of the runtime folders */
function varRoot() {
  return process.env.DMS_VAR_DIR ? path.resolve(process.env.DMS_VAR_DIR) : path.join(PACKAGE_DIR, 'var');
}

/** @param {...string} parts - a folder or file under the root, e.g. 'plugins' @returns {string} absolute path */
function varDir(...parts) {
  return path.join(varRoot(), ...parts);
}

/** @returns {string} the request-log folder */
function logsDir() {
  return process.env.DMS_VAR_DIR ? varDir('logs') : path.join(PACKAGE_DIR, 'logs');
}

module.exports = { varRoot, varDir, logsDir };
