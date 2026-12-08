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
