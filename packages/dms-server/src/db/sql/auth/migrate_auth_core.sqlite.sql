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

-- `failed_logins.user_email` / `reason` (ITS #2 / #10): the address a failed sign-in tried and why it failed
-- (bad_password, unknown_user, locked_ip, locked_account). See migrate_auth_core.sql.
ALTER TABLE failed_logins ADD COLUMN user_email TEXT;
ALTER TABLE failed_logins ADD COLUMN reason TEXT;
CREATE INDEX IF NOT EXISTS idx_failed_logins_user_email ON failed_logins(user_email);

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

-- OAuth 2.1 for the remote MCP server at /mcp (auth/oauth.js). `oauth_clients`: the connectors that registered
-- themselves (dynamic client registration). Only a hash of a client secret is kept. `oauth_codes`: a sign-in
-- from /oauth/authorize, waiting on the consent page, then its single-use code (stored hashed) until the
-- token exchange. Rows live 10 minutes. `oauth_refresh_tokens`: refresh tokens, stored hashed, replaced at
-- each use, dead once the user's session_version moves. Times are epoch milliseconds.
CREATE TABLE IF NOT EXISTS oauth_clients (
    client_id TEXT PRIMARY KEY NOT NULL,
    client_secret_hash TEXT,
    client_name TEXT,
    redirect_uris TEXT NOT NULL,
    token_endpoint_auth_method TEXT DEFAULT 'none' NOT NULL,
    metadata TEXT,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER
);

CREATE TABLE IF NOT EXISTS oauth_codes (
    request_id TEXT PRIMARY KEY NOT NULL,
    client_id TEXT NOT NULL,
    redirect_uri TEXT NOT NULL,
    code_challenge TEXT NOT NULL,
    client_state TEXT,
    scope TEXT,
    resource TEXT NOT NULL,
    project_name TEXT NOT NULL,
    site_type TEXT NOT NULL,
    status TEXT DEFAULT 'pending' NOT NULL,
    code_hash TEXT UNIQUE,
    user_email TEXT,
    session_version INTEGER,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    used_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_oauth_codes_expires ON oauth_codes(expires_at);

CREATE TABLE IF NOT EXISTS oauth_refresh_tokens (
    token_hash TEXT PRIMARY KEY NOT NULL,
    client_id TEXT NOT NULL,
    grant_id TEXT NOT NULL,
    user_email TEXT NOT NULL,
    project_name TEXT NOT NULL,
    site_type TEXT NOT NULL,
    resource TEXT NOT NULL,
    scope TEXT,
    session_version INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_oauth_refresh_grant ON oauth_refresh_tokens(grant_id);

-- `signup_attempts`: one row per hub sign-up attempt (routes/tenants/signup.js), for its per-address and
-- per-email limits. Rows older than the window are deleted by the next attempt. Times are epoch milliseconds.
CREATE TABLE IF NOT EXISTS signup_attempts (
    ip TEXT NOT NULL,
    email TEXT NOT NULL,
    attempted_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_signup_attempts_ip ON signup_attempts(ip, attempted_at);
CREATE INDEX IF NOT EXISTS idx_signup_attempts_email ON signup_attempts(email, attempted_at);
