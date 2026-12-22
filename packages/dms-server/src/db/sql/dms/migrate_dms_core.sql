-- Idempotent migrations for DMS tables (PostgreSQL).
--
-- Unlike dms.sql / change_log.sql / dms_tasks.sql, this file runs on EVERY
-- init for a `role: "dms"` database — not just when the tables are first
-- created — so that long-lived databases are reconciled with the current
-- schema. Every statement must therefore be safe to re-run: use IF EXISTS /
-- IF NOT EXISTS, never bare DDL.
--
-- Runs after initDms + initSync + initDmsTasks, so every table those create is
-- guaranteed to exist here.

-- LOCK ORDER. The whole file is one transaction, and its locks are held to the end. A write takes
-- `data_items` (row update) and then `dms.change_log` (insert), so this file must take them in that
-- order too: the `data_items` indexes (the DO block) before the change_log ALTER. The ALTER first held
-- change_log (ACCESS EXCLUSIVE, even with nothing to add) while the index waited on a write holding
-- data_items, which waited on change_log: 40P01 deadlock (hub.wcdb.fm 2026-12-06, a `docker exec node`
-- script's own init against the running server; platform-patches-wcdb-deploy.md, item 2).

-- Page visit log: one row per page view, written by POST /track/visit.
-- Also declared in change_log.sql for fresh databases; repeated here so
-- databases created before 2026-06-30 pick it up.
CREATE TABLE IF NOT EXISTS dms.page_visits (
    id          BIGSERIAL PRIMARY KEY,
    app         TEXT        NOT NULL,
    page_id     BIGINT,
    url         TEXT,
    action      TEXT,
    ip          TEXT,
    user_agent  TEXT,
    user_id     INTEGER,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_page_visits_app_created
    ON dms.page_visits (app, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_page_visits_page_id
    ON dms.page_visits (page_id);

-- `action` postdates the original page_visits table.
ALTER TABLE dms.page_visits
    ADD COLUMN IF NOT EXISTS action TEXT;

-- Access log (src/access-log/index.js), added 2026-11-02. Also declared in change_log*.sql for fresh
-- databases; repeated here so existing databases pick it up.
CREATE TABLE IF NOT EXISTS dms.access_log (
    id          BIGSERIAL PRIMARY KEY,
    app         TEXT        NOT NULL DEFAULT '',
    guard       TEXT        NOT NULL,
    outcome     TEXT        NOT NULL,
    kind        TEXT        NOT NULL,
    target      TEXT        NOT NULL,
    perms       TEXT        NOT NULL DEFAULT '',
    principal   TEXT        NOT NULL,
    user_id     INTEGER,
    user_email  TEXT,
    groups      TEXT,
    reason      TEXT,
    count       BIGINT      NOT NULL DEFAULT 0,
    first_seen  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (app, guard, outcome, kind, target, perms, principal)
);

CREATE INDEX IF NOT EXISTS idx_access_log_app_last_seen
    ON dms.access_log (app, last_seen DESC);

-- ── trigram index on data_items.type ────────────────────────────────────────
-- Several hot lookups match `type` with a LEADING wildcard, because the type
-- string encodes hierarchy right-to-left (`{site}|{instance}:{kind}`) and the
-- caller usually knows the tail, not the head. The worst offender is
-- getSitePatterns() (routes/uda/utils.js), which every datasets source listing
-- calls twice:
--
--   SELECT id FROM <schema>.data_items
--    WHERE app = $1 AND type LIKE '%|' || $2 || ':pattern'
--
-- A leading-wildcard LIKE cannot be an index condition, and `app` is not
-- selective in a per-app schema (every row matches it), so this is a seq scan:
-- measured on dms_mitigat_ny_prod, 377,807 rows / 5,663 MB / ~96 ms, to find
-- one pattern row.
--
-- A partial index (`... WHERE type LIKE '%:pattern'`) does NOT help — Postgres
-- cannot prove `type LIKE '%|x:pattern'` implies `type LIKE '%:pattern'` (LIKE
-- is not a btree operator), so the planner ignores it; a covering
-- (app, type, id) btree is ignored too. Both were measured on a 377k-row
-- reproduction: still a seq scan, still ~110 ms. A trigram GIN index is the
-- one thing the planner will use for this shape, and it needs no query change:
-- the same query drops to **0.76 ms** (Bitmap Index Scan, Index Cond on the
-- LIKE), and it fixes every other leading-wildcard `type` lookup at once.
--
-- pg_trgm needs elevated privileges to install, so — exactly like the postgis
-- block in sql/dama/migrate_dama_core.sql — failure is downgraded to a warning
-- rather than taking the rest of this file's migrations down with it. The
-- index is per-schema because split mode gives each app its own data_items.
DO $$
DECLARE
    s text;
    have_trgm boolean := false;
BEGIN
    BEGIN
        CREATE EXTENSION IF NOT EXISTS pg_trgm;
        have_trgm := true;
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'Could not install pg_trgm (%). Pattern/type lookups will keep seq-scanning data_items until it is installed manually: CREATE EXTENSION pg_trgm;', SQLERRM;
    END;

    IF have_trgm THEN
        FOR s IN
            SELECT table_schema FROM information_schema.tables
            WHERE table_name = 'data_items' AND table_type = 'BASE TABLE'
        LOOP
            BEGIN
                EXECUTE format(
                    'CREATE INDEX IF NOT EXISTS ix_data_items_type_trgm ON %I.data_items USING gin (type gin_trgm_ops)',
                    s
                );
            EXCEPTION WHEN OTHERS THEN
                RAISE WARNING 'Could not create ix_data_items_type_trgm on %.data_items (%)', s, SQLERRM;
            END;
        END LOOP;
    END IF;
END $$;

-- Format declarations (routes/auth/formats.js), added 2026-11-06: the auth rules, permission
-- vocabulary and childRefs a site's client pushes per format key.
-- Audit columns on change_log, added with the request-tracking work
-- (7e6a9e4c, 2026-06-30).
ALTER TABLE dms.change_log
    ADD COLUMN IF NOT EXISTS ip         TEXT,
    ADD COLUMN IF NOT EXISTS user_agent TEXT,
    ADD COLUMN IF NOT EXISTS auth_state TEXT;

ALTER TABLE dms.formats
    ADD COLUMN IF NOT EXISTS auth_vocabulary jsonb,
    ADD COLUMN IF NOT EXISTS auth_rules      jsonb,
    ADD COLUMN IF NOT EXISTS child_refs      jsonb;

-- ── Telemetry (plat_observability E1, 2026-12-15) ───────────────────────────
-- The schema the telemetry writer (src/telemetry) creates its tables in, plus
-- its jobs' state. The metric and event tables themselves are created by the
-- writer from each defineTable() declaration, so this only holds what every
-- table shares. Its DATA stays out of backups (pg_dump --exclude-table-data
-- 'telemetry.*') and preview-stack seeds (deploy/stacks.mjs).
CREATE SCHEMA IF NOT EXISTS telemetry;

CREATE TABLE IF NOT EXISTS telemetry.job_state (
    name        TEXT PRIMARY KEY,
    value       TEXT,
    owner       TEXT,
    lease_until TIMESTAMPTZ,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
