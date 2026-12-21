-- Idempotent migrations for auth tables (PostgreSQL). See CLAUDE.md's
-- "Schema migrations" section for the contract this file follows.
--
-- Every statement here must be safe to re-run — this executes on every init.

-- `failed_logins` was missing from auth_tables.sql entirely (not just this
-- migration file) — checkIfIpIsLocked/insertFailedLoginAttempt in
-- auth/utils/queries.js have always assumed it exists, so any pgEnv created
-- before this fix has no table backing the login-lockout check and every
-- login attempt fails. See auth_tables.sql for the matching create-script fix
-- (covers fresh databases; this covers existing ones).
CREATE TABLE IF NOT EXISTS public.failed_logins (
    ip text NOT NULL,
    attempted_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_failed_logins_ip ON public.failed_logins(ip);

-- `failed_logins.user_email` / `reason` (ITS #2 / #10): the address a failed sign-in tried (whether or not the
-- account exists) and why it failed (bad_password, unknown_user, locked_ip, locked_account), so one account attacked from many
-- addresses is locked and visible (auth/handlers/auth.js login).
ALTER TABLE public.failed_logins ADD COLUMN IF NOT EXISTS user_email text;
ALTER TABLE public.failed_logins ADD COLUMN IF NOT EXISTS reason text;
CREATE INDEX IF NOT EXISTS idx_failed_logins_user_email ON public.failed_logins(user_email);

-- `users.session_version`: folded into the stamp every login token carries
-- (auth/utils/crypto.js passwordStamp). Bumping it signs the user out of every
-- device. 0 gives the same stamp as before the column existed.
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS session_version integer DEFAULT 0 NOT NULL;

-- `push_subscriptions`: one row per device per topic (src/push/index.js). A browser's Web Push
-- subscription (endpoint + keys), stored under the user who made it.
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
    endpoint text NOT NULL,
    topic text NOT NULL,
    user_email text NOT NULL,
    p256dh text NOT NULL,
    auth text NOT NULL,
    url text,
    label text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    PRIMARY KEY (endpoint, topic)
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON public.push_subscriptions(user_email, topic);

-- `device_codes`: browser-approval sign-ins waiting for an answer (auth/handlers/device.js). A program
-- (the dms MCP server, `dms login`) starts one, a signed-in person approves or denies it, the program
-- polls for its token. Only a hash of the device code is kept. Rows live 10 minutes and are deleted once used.
-- Times are epoch milliseconds.
CREATE TABLE IF NOT EXISTS public.device_codes (
    device_code_hash text PRIMARY KEY NOT NULL,
    user_code text NOT NULL UNIQUE,
    project_name text NOT NULL,
    client_name text,
    state text DEFAULT 'pending' NOT NULL,
    user_email text,
    session_version integer,
    poll_interval integer DEFAULT 5 NOT NULL,
    last_poll_at bigint,
    created_at bigint NOT NULL,
    expires_at bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_device_codes_expires ON public.device_codes(expires_at);

-- OAuth 2.1 for the remote MCP server at /mcp (auth/oauth.js). `oauth_clients`: the connectors that registered
-- themselves (dynamic client registration). Only a hash of a client secret is kept. `oauth_codes`: a sign-in
-- from /oauth/authorize, waiting on the consent page, then its single-use code (stored hashed) until the
-- token exchange. Rows live 10 minutes. `oauth_refresh_tokens`: refresh tokens, stored hashed, replaced at
-- each use, dead once the user's session_version moves. Times are epoch milliseconds.
CREATE TABLE IF NOT EXISTS public.oauth_clients (
    client_id text PRIMARY KEY NOT NULL,
    client_secret_hash text,
    client_name text,
    redirect_uris text NOT NULL,
    token_endpoint_auth_method text DEFAULT 'none' NOT NULL,
    metadata text,
    created_at bigint NOT NULL,
    last_used_at bigint
);

CREATE TABLE IF NOT EXISTS public.oauth_codes (
    request_id text PRIMARY KEY NOT NULL,
    client_id text NOT NULL,
    redirect_uri text NOT NULL,
    code_challenge text NOT NULL,
    client_state text,
    scope text,
    resource text NOT NULL,
    project_name text NOT NULL,
    site_type text NOT NULL,
    status text DEFAULT 'pending' NOT NULL,
    code_hash text UNIQUE,
    user_email text,
    session_version integer,
    created_at bigint NOT NULL,
    expires_at bigint NOT NULL,
    used_at bigint
);

CREATE INDEX IF NOT EXISTS idx_oauth_codes_expires ON public.oauth_codes(expires_at);

CREATE TABLE IF NOT EXISTS public.oauth_refresh_tokens (
    token_hash text PRIMARY KEY NOT NULL,
    client_id text NOT NULL,
    grant_id text NOT NULL,
    user_email text NOT NULL,
    project_name text NOT NULL,
    site_type text NOT NULL,
    resource text NOT NULL,
    scope text,
    session_version integer NOT NULL,
    created_at bigint NOT NULL,
    expires_at bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_oauth_refresh_grant ON public.oauth_refresh_tokens(grant_id);

-- `signup_attempts`: one row per hub sign-up attempt (routes/tenants/signup.js), for its per-address and
-- per-email limits. Rows older than the window are deleted by the next attempt. Times are epoch milliseconds.
CREATE TABLE IF NOT EXISTS public.signup_attempts (
    ip text NOT NULL,
    email text NOT NULL,
    attempted_at bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_signup_attempts_ip ON public.signup_attempts(ip, attempted_at);
CREATE INDEX IF NOT EXISTS idx_signup_attempts_email ON public.signup_attempts(email, attempted_at);
