#!/usr/bin/env node
/**
 * The telemetry checks of test-telemetry.js on Postgres: the `telemetry` schema (from migrate_dms_core.sql),
 * BIGINT[] histogram buckets, TIMESTAMPTZ minutes, ctid batches in retention, the job lease across processes.
 *
 *   npm run test:pg:telemetry      (node tests/postgres-docker.js run tests/test-telemetry-pg.js)
 */
'use strict';
const DMS_DB = 'dms-postgres-test';
process.env.DMS_DB_ENV = DMS_DB;

(async () => {
    const { getDb, awaitReady } = require('../src/db');
    const db = getDb(DMS_DB);
    await awaitReady();
    const fail = await require('./test-telemetry').main(db);
    await db.pool.end().catch(() => {});
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
