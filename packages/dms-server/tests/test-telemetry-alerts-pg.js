#!/usr/bin/env node
/**
 * The alert checks of test-telemetry-alerts.js on Postgres (E8): TIMESTAMPTZ windows, BIGINT started_ms,
 * job_state upserts.
 *
 *   npm run test:pg:telemetry-alerts      (node tests/postgres-docker.js run tests/test-telemetry-alerts-pg.js)
 */
'use strict';
const DMS_DB = 'dms-postgres-test';
process.env.DMS_DB_ENV = DMS_DB;

(async () => {
    const { getDb, awaitReady } = require('../src/db');
    const db = getDb(DMS_DB);
    await awaitReady();
    const fail = await require('./test-telemetry-alerts').main(db);
    await db.pool.end().catch(() => {});
    process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
