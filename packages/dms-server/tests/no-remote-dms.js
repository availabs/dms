'use strict';
/**
 * Preloaded by `npm test` (NODE_OPTIONS=--require): refuses any DMS or auth database config that points at
 * a Postgres server other than this machine. The auth role joined 2026-12-19: on a dev machine the untracked
 * `auth-sqlite` (src/index.js's default auth config) can name the production auth database too. On a dev machine the untracked `dms-sqlite` config can name
 * a production server; tests that once defaulted to it wrote test-run schemas into prod (2026-11-18).
 * Tests default to `dms-sqlite-test` (a local SQLite file) and Postgres tests use the Docker test
 * server on localhost. DMS_TEST_ALLOW_REMOTE=1 lifts the check for a deliberate run.
 */
const config = require('../src/db/config');

const GUARDED = ['dms', 'auth'];   // not dama: server startup scans those, and they hold source data, not DMS rows
const LOCAL = new Set(['localhost', '127.0.0.1', '::1', '']);
const original = config.loadConfig;

config.loadConfig = function loadConfig(envName, ...rest) {
  const c = original(envName, ...rest);   // pass options (`{ dirs }`) through
  const roles = [].concat(c.role || []);
  if (c.type === 'postgres' && roles.some(r => GUARDED.includes(r)) && !LOCAL.has(String(c.host || '')) && process.env.DMS_TEST_ALLOW_REMOTE !== '1') {
    throw new Error(`tests refuse ${roles.join('/')} config "${envName}": it points at ${c.host}, not this machine. Use dms-sqlite-test or a local Postgres (DMS_TEST_ALLOW_REMOTE=1 to override)`);
  }
  return c;
};
