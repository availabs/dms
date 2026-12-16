/**
 * The database handle an isolated plugin gets for `host.db.get(pgEnv)`: a pg pool logged in as the plugin's own
 * role (never the server's login, never SET ROLE). The same calls data types use on the server's adapter:
 * `query(sql, values)` → result, `promise(sql, values)` → rows, `withTransaction(fn)`, `type`.
 * Task: src/dms/planning/tasks/current/plugin-isolation-level-2.md (design D).
 */
const { Pool } = require('pg');

function createChildDb(creds, { max = 3 } = {}) {
  const pool = new Pool({ ...creds, max, idleTimeoutMillis: 30000, application_name: creds.user });
  const tx = (client) => {
    const after = [];
    return {
      type: 'postgres',
      query: (sql, values) => client.query(sql, values),
      promise: async (sql, values) => (await client.query(sql, values)).rows,
      withTransaction: async (fn) => fn(tx(client)),
      afterCommit: (cb) => after.push(cb),
      _after: after,
    };
  };
  return {
    type: 'postgres',
    database: creds.database,
    query: (sql, values) => pool.query(sql, values),
    promise: async (sql, values) => (await pool.query(sql, values)).rows,
    async withTransaction(fn) {
      const client = await pool.connect();
      const t = tx(client);
      try {
        await client.query('BEGIN');
        const out = await fn(t);
        await client.query('COMMIT');
        for (const cb of t._after) { try { cb(); } catch {} }
        return out;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally { client.release(); }
    },
    getPool: () => pool,
    end: () => pool.end(),
  };
}

module.exports = { createChildDb };
