#!/usr/bin/env node
/**
 * The server-health checks of test-telemetry-http.js on Postgres (E2): TIMESTAMPTZ windows, BIGINT[] buckets,
 * the hourly rollup read, NUMERIC/BIGINT values as strings.
 *
 *   npm run test:pg:telemetry-http      (node tests/postgres-docker.js run test./test-telemetry-http-http-pg.js)
 */
'use strict';
const DMS_DB = 'dms-postgres-test';
process.env.DMS_DB_ENV = DMS_DB;

(async () => {
    const { getDb, awaitReady } = require('../src/db');
    const db = getDb(DMS_DB);
    await awaitReady();
    const fail = await require('./test-telemetry-http').main(db);
    await db.pool.end().catch(() => {});
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
