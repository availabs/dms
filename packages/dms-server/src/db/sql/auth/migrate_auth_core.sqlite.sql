-- Idempotent migrations for auth tables (SQLite). See migrate_auth_core.sql
-- for the contract; this is the SQLite dialect of the same migrations.

-- `failed_logins` was missing from auth_tables.sqlite.sql entirely (not just
-- this migration file) — checkIfIpIsLocked/insertFailedLoginAttempt in
-- auth/utils/queries.js have always assumed it exists, so any SQLite auth
-- database created before this fix has no table backing the login-lockout
-- check and every login attempt fails with "no such table: failed_logins".
-- See auth_tables.sqlite.sql for the matching create-script fix (covers
-- fresh databases; this covers existing ones).
CREATE TABLE IF NOT EXISTS failed_logins (
    ip TEXT NOT NULL,
    attempted_at TEXT DEFAULT (datetime('now')) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_failed_logins_ip ON failed_logins(ip);

-- `users.session_version`: folded into the stamp every login token carries
-- (auth/utils/crypto.js passwordStamp). Bumping it signs the user out of every
-- device. 0 gives the same stamp as before the column existed.
ALTER TABLE users ADD COLUMN session_version INTEGER DEFAULT 0 NOT NULL;

-- `push_subscriptions`: one row per device per topic (src/push/index.js). A browser's Web Push
-- subscription (endpoint + keys), stored under the user who made it.
CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint TEXT NOT NULL,
    topic TEXT NOT NULL,
    user_email TEXT NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    url TEXT,
    label TEXT,
    created_at TEXT DEFAULT (datetime('now')) NOT NULL,
    PRIMARY KEY (endpoint, topic)
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions(user_email, topic);

-- `device_codes`: browser-approval sign-ins waiting for an answer (auth/handlers/device.js). A program
-- (the dms MCP server, `dms login`) starts one, a signed-in person approves or denies it, the program
-- polls for its token. Only a hash of the device code is kept. Rows live 10 minutes and are deleted once used.
CREATE TABLE IF NOT EXISTS device_codes (
    device_code_hash TEXT PRIMARY KEY NOT NULL,
    user_code TEXT NOT NULL UNIQUE,
    project_name TEXT NOT NULL,
    client_name TEXT,
    state TEXT DEFAULT 'pending' NOT NULL,
    user_email TEXT,
    session_version INTEGER,
    poll_interval INTEGER DEFAULT 5 NOT NULL,
    last_poll_at INTEGER,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_device_codes_expires ON device_codes(expires_at);
