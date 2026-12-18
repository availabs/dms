#!/usr/bin/env node
/**
 * The error-tracking checks of test-telemetry-errors.js on Postgres (E4): TIMESTAMPTZ windows, BIGINT user ids,
 * NUMERIC/BIGINT values as strings.
 *
 *   npm run test:pg:telemetry-errors      (node tests/postgres-docker.js run tests/test-telemetry-errors-pg.js)
 */
'use strict';
const DMS_DB = 'dms-postgres-test';
process.env.DMS_DB_ENV = DMS_DB;

(async () => {
    const { getDb, awaitReady } = require('../src/db');
    const db = getDb(DMS_DB);
    await awaitReady();
    const fail = await require('./test-telemetry-errors').main(db);
    await db.pool.end().catch(() => {});
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
