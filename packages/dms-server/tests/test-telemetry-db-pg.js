#!/usr/bin/env node
/**
 * The inefficiency checks of test-telemetry-db.js on Postgres (E3): the pool adapter's query / promise and a
 * transaction handle's query timed once each, pg_sleep slow samples, NUMERIC/BIGINT values as strings.
 *
 *   npm run test:pg:telemetry-db      (node tests/postgres-docker.js run tests/test-telemetry-db-pg.js)
 */
'use strict';
const DMS_DB = 'dms-postgres-test';
process.env.DMS_DB_ENV = DMS_DB;

(async () => {
    const { getDb, awaitReady } = require('../src/db');
    const db = getDb(DMS_DB);                 // instrumented by getDb under its config name
    await awaitReady();
    const fail = await require('./test-telemetry-db').main(db, DMS_DB);
    await db.pool.end().catch(() => {});
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
