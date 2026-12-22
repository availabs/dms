#!/usr/bin/env node
/**
 * The checks of test-telemetry-ops.js on Postgres (E9): the DAMA task SQL (LOCALTIMESTAMP, make_interval, EXTRACT),
 * the auth tables' timestamptz, pg_database_size and the catalog, job_state upserts.
 *
 *   npm run test:pg:telemetry-ops      (node tests/postgres-docker.js run tests/test-telemetry-ops-pg.js)
 */
'use strict';
const DMS_DB = 'dms-postgres-test';
process.env.DMS_DB_ENV = DMS_DB;

(async () => {
    const { getDb, awaitReady } = require('../src/db');
    const db = getDb(DMS_DB);
    await awaitReady();
    const fail = await require('./test-telemetry-ops').main(db);
    await db.pool.end().catch(() => {});
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
