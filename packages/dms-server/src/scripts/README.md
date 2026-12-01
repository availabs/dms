# DMS Server Scripts

## copy-db.js

Copy all DMS data from one database to another. Works across database types — PostgreSQL to SQLite, SQLite to PostgreSQL, and same-type copies. Produces a full, exact replica of all `data_items`, `formats`, and split table rows with preserved IDs.

### Usage

```bash
node src/scripts/copy-db.js --source <config> --target <config> [options]

# or via npm
npm run db:copy -- --source <config> --target <config> [options]
```

### Arguments

| Flag | Required | Description |
|------|----------|-------------|
| `--source <config>` | Yes | Source database config name (from `src/db/configs/`) |
| `--target <config>` | Yes | Target database config name (from `src/db/configs/`) |
| `--clear-target` | No | Delete all existing data in target before copying. Without this flag, the script errors if the target already has data. |
| `--app <name>` | No | Copy only data for a specific app (filters by `app` column) |
| `--skip-orphans` | No | Detect and exclude orphaned rows (sections without pages, patterns without sites, etc.) from the copy. Runs the same analysis as `cleanup-db.js` on the source before copying. |
| `--dry-run` | No | Show what would be copied without writing anything |

### Examples

```bash
# Pull production PostgreSQL down to local SQLite
node src/scripts/copy-db.js --source dms-postgres --target dms-sqlite

# Push local SQLite up to PostgreSQL
node src/scripts/copy-db.js --source dms-sqlite --target dms-postgres

# Overwrite an existing target
node src/scripts/copy-db.js --source dms-postgres --target dms-sqlite --clear-target

# Copy only one app's data
node src/scripts/copy-db.js --source dms-postgres --target dms-sqlite --app my-site

# Preview without writing
node src/scripts/copy-db.js --source dms-postgres --target dms-sqlite --dry-run

# Copy without orphaned rows (dead sections, patterns, etc.)
node src/scripts/copy-db.js --source dms-postgres --target dms-sqlite --skip-orphans
```

### Features

- **Cross-database copies** — PostgreSQL to SQLite, SQLite to PostgreSQL, or same-type. Handles `jsonb` vs `TEXT` JSON columns, timestamp type differences, and PostgreSQL identity columns automatically.
- **ID preservation** — All row IDs are copied exactly. Sequences are reset after copy so new inserts continue from the correct value.
- **Split table support** — Discovers `data_items__*` split tables in the source, resolves the correct target table name (accounting for PostgreSQL's 63-char identifier limit), creates the table if needed, and copies all rows.
- **Batch processing** — Reads in batches of 1000 rows using cursor-based pagination (`WHERE id > $lastId`). Each batch is written in a transaction. Progress is printed for large tables.
- **Verification** — After copy, compares row counts between source and target for every table and reports any mismatches.
- **Schema initialization** — If the target database is empty (no DMS tables), the script automatically creates the schema before copying.
- **Orphan exclusion** — `--skip-orphans` runs orphan detection (same as `cleanup-db.js`) on the source and excludes dead rows from the copy. Useful for getting a clean copy without inherited orphans.

### What gets copied

| Table | Contents |
|-------|----------|
| `formats` | A site's format declarations (app, type, attributes, auth_vocabulary, auth_rules, child_refs) — the shared legacy-mode table; a per-app database's `dms_<app>.formats` / `formats__<app>` is not discovered by this script yet |
| `data_items` | All DMS content — sites, patterns, pages, sections, sources, views |
| `data_items__*` | Split tables containing dataset row data |

### Database configs

Config files live in `src/db/configs/<name>.config.json`. Examples:

```json
// SQLite
{ "type": "sqlite", "role": "dms", "filename": "../data/my-db.sqlite" }

// PostgreSQL
{ "type": "postgres", "role": "dms", "host": "localhost", "port": 5432,
  "database": "dms", "user": "postgres", "password": "secret" }
```

### Testing

```bash
npm run test:db-copy    # 61 integration tests (SQLite to SQLite)
```

## sweep-orphans.js

Removes rows nothing in the database can reach. Dry run by default, with counts and sizes per app; `--apply`
backs up and deletes. Task: `planning/tasks/current/orphan-sweeper.md` (library planning).

```bash
node src/scripts/sweep-orphans.js --db <config> [--app <app>]… [--only <category>,…] [--min-age <hours>] [--json]
node src/scripts/sweep-orphans.js --db <config> --apply [--expect '<json>'] [--drop-schemas a,b]
```

- **unlisted_children**: rows of a kind a format declares as a child (`childRefs`: a page's `sections`,
  `draft_sections`, `history`) that no live row lists. A list and a single ref both count.
- **dead_containers**: page-content rows (the kinds `childRefs` names) under a container no live row is: a page
  whose pattern is gone, and its rows.
- **unlisted_patterns**: pattern rows no site lists. `duplicate` (a listed pattern row has the same type: only the
  row goes) or `alone` (its rows go with it).
- **other_kinds**, opt-in (only when `--only` names it): rows of any other kind whose pattern is gone (map
  symbologies), and an unlisted pattern that still holds such rows (counted in `other_kinds` too). Like sources they can be worth keeping with
  nothing pointing at them, so by default they are kept and listed as `held`.
- Rows inside JSON stored as text (a section's `element-data`) are read too.
- Page- and pattern-level candidates are searched for in every `data_items*` table of the database, split tables
  included. A row that names one keeps it (`kept, still referenced`). Another app's row counts only when its
  `{id, ref}` names this app (ids are per app).
- Rows created or updated within `--min-age` hours (default 24) are kept.
- Junk `dms_*` schemas (empty, test runs, no app of their own) are listed. They are dropped only when named with
  `--drop-schemas` on an `--apply`.
- No change_log entries (open clients keep stale copies until they reload). Backup: gzipped NDJSON in `DMS_DELETE_BACKUP_DIR`
  (default `var/delete-backups`). Opens the database directly: no init, no migrations.
- Test: `npm run test:orphan-sweep`.
- The admin **Storage** pages run the same plan and apply through `routes/dms/storageHttp.js`
  (`POST /dms/:app/storage/plan`, `POST /dms/:app/storage/clean` with the plan's `expect`, `GET
  /dms/:app/storage/jobs/:job`), scoped by `parents` (a pattern's instance) and `kinds`, needing the site's
  `manage-storage`. Test: `npm run test:storage-routes`.

## cleanup-db.js

> ⚠ **Do not run with `--delete`** (2026-11-17, `orphan-sweeper.md`). It reads `history` as an array, but pages
> store one `{id, ref}`, so it flags live page history (1,871 of 1,873 on mitigat-ny-prod). Without `--app` it
> also deletes every app's ids from the first app's table. `copy-db.js --skip-orphans` uses the same detectors,
> so a copy made with it loses live page history too. Use `sweep-orphans.js`.

Analyze a DMS database for orphaned rows — content items whose parent no longer exists — and optionally delete them. The DMS schema has no foreign key constraints, so deleting a parent (site, pattern, page, source) silently orphans all its children.

### Usage

```bash
node src/scripts/cleanup-db.js --source <config> [options]

# or via npm
npm run db:cleanup -- --source <config> [options]
```

### Arguments

| Flag | Required | Description |
|------|----------|-------------|
| `--source <config>` | Yes | Database config name (from `src/db/configs/`) |
| `--app <name>` | No | Analyze only a specific app |
| `--type <type>` | No | Only check one orphan type: `patterns`, `pages`, `sections`, `page_edits`, `views`, `sources` |
| `--delete` | No | Actually delete orphaned rows (default: analyze only) |
| `--dry-run` | No | Synonym for default analyze-only mode (explicit) |

### Examples

```bash
# Analyze all apps
node src/scripts/cleanup-db.js --source dms-sqlite

# Analyze a specific app
node src/scripts/cleanup-db.js --source dms-sqlite --app my-site

# Only check for orphaned sections
node src/scripts/cleanup-db.js --source dms-sqlite --type sections

# Delete orphaned rows
node src/scripts/cleanup-db.js --source dms-sqlite --delete

# Delete orphaned sections for one app
node src/scripts/cleanup-db.js --source dms-sqlite --app my-site --type sections --delete
```

### Orphan types detected

| Type | Condition |
|------|-----------|
| **Patterns** | Type ends in `\|pattern`, but no site references this pattern's ID in `data.patterns[]` |
| **Pages** | Type matches a `doc_type` from a page pattern, but no such pattern exists |
| **Sections** | Type ends in `\|cms-section`, but no page references this section's ID in `data.sections[]` or `data.draft_sections[]` |
| **Page edits** | Type ends in `\|page-edit`, but no page references this edit's ID in `data.history[]` |
| **Sources** | Type ends in `\|source` (not `\|source\|view`), but no pattern row (of any `pattern_type`) has a matching `doc_type` |
| **Views** | Type ends in `\|source\|view`, but no source references this view's ID in `data.views[]` |

Dataset data rows (UUID-viewId types) are never flagged.

### Testing

```bash
npm run test:db-cleanup    # 40 integration tests
```

## extract-images.js

Extract base64-encoded images embedded in Lexical editor content from `data_items` rows and save them as files on disk. Replaces inline `data:image/...;base64,...` data URIs in `InlineImageNode` `src` fields with URL paths pointing to the extracted files.

### Usage

```bash
node src/scripts/extract-images.js --source <config> [options]

# or via npm
npm run db:extract-images -- --source <config> [options]
```

### Arguments

| Flag | Required | Description |
|------|----------|-------------|
| `--source <config>` | Yes | Database config name (from `src/db/configs/`) |
| `--output <dir>` | No | Directory to write image files (default: `./extracted-images`) |
| `--url-prefix <path>` | No | URL path prefix for replacement src values (default: `/img/`) |
| `--app <name>` | No | Only process rows for a specific app |
| `--type <type>` | No | Only process rows matching this type (supports SQL LIKE patterns) |
| `--dry-run` | No | Report what would be extracted without writing files or updating DB |
| `--min-size <bytes>` | No | Only extract images larger than this threshold in bytes (default: 0) |

### Examples

```bash
# Preview what would be extracted
node src/scripts/extract-images.js --source dms-sqlite --app my-app --dry-run

# Extract all images for an app
node src/scripts/extract-images.js --source dms-sqlite --app my-app --output ./images

# Extract with custom URL prefix
node src/scripts/extract-images.js --source dms-sqlite --app my-app --url-prefix /static/img/

# Only extract images larger than 100KB
node src/scripts/extract-images.js --source dms-sqlite --app my-app --min-size 102400
```

### How it works

1. Scans all `data_items` rows (filtered by `--app`/`--type`) using streaming iteration (no `LIKE '%data:image%'` full-text scan)
2. For each row, checks if the raw data string contains `data:image` (fast string check)
3. Parses the double-encoded Lexical JSON (`data.element.element-data`) and walks the node tree
4. For each `InlineImageNode` with a data URI `src`, decodes the base64 payload and writes it to disk
5. Replaces the `src` with `{url-prefix}{id}_{index}_{hash}.{ext}` (e.g., `/img/12345_0_a1b2c3d4e5f6.jpg`)
6. Updates the database row with the modified data

### File naming

Files are named `{row_id}_{image_index}_{content_hash}.{ext}` where the content hash is the first 12 characters of the SHA-256 digest. Identical images produce the same hash and are only written once (deduplication).

### After extraction

The extracted images must be served by your web server at the configured `--url-prefix` path:

- **dms-server**: Add `express.static()` middleware for the output directory
- **Netlify/static deploys**: Copy extracted files into the build output
- **Development**: Symlink or copy into Vite's `public/` directory

## setup-app.js

Bring one app's `data_items` to the shape the auth layer reads. Dry run by default.

```bash
node src/scripts/setup-app.js --db <config> --app <app>                 # report only
node src/scripts/setup-app.js --db <config> --app <app> --apply
node src/scripts/setup-app.js --db <config> --app <app> --apply --add-uniqueness-guard [kind|all]
```

1. **The retired `parent_id` and `auth` columns** (added per app by the old `migrate-row-auth.js`): what
   only the column holds is moved into `data` (`data.parent_id`; grants where `data` names no one; `view`;
   the vocabulary / childRefs stamp), the move is verified, and the columns are dropped. A row it cannot
   move by rule is listed and keeps the `auth` column (exit code 2).
2. **Stored `data.parent_id` values** are held to the check a create's claim gets
   (`routes/dms/parentId.js`); `--apply` removes the ones that fail.
3. **The uniqueness guard** (opt-in): one row per `(app, type)` for each container kind (`pattern`,
   `source`, `view`, `dmsenv`, `site`). Never added over duplicates; they are listed.

Idempotent. Quiesce writes for `--apply` on a live app. Tests: `tests/test-setup-app.js` (SQLite, and
Postgres through `tests/postgres-docker.js run tests/test-setup-app.js`).

## attach-pgenv.js

Make sure an app has its one `:dmsenv` row for a pgEnv (`{site}|{name}:dmsenv` with `data.pgEnv`). Dry
run by default.

```bash
node src/scripts/attach-pgenv.js --db <config> --app <app> --pg-env <name> [--apply]
```

The row carries the site's env-level grants and is what `create-source` is asked of. Without it the auth
layer refuses the pgEnv's sources for that site under `enforce` (`not attached`). The pgEnv's sources and
views are read from the pgEnv and get no rows (`dama/pgEnv.js`). The row is found, adopted from a
`:dmsenv` row of the same name, or created under the site row. Idempotent.

## retire-pgenv-mirror.js

Delete the rows the pgEnv mirror (2026-11-05 to 2026-11-12, `dama/mirror.js`, deleted) left in an app.
Dry run by default.

```bash
node src/scripts/retire-pgenv-mirror.js --db <config> --app <app> [--pg-env <name>]
node src/scripts/retire-pgenv-mirror.js --db <config> --app <app> --apply [--grants mirror|pgenv]
```

1. **Grants that differ** between a mirror row and the pgEnv's `auth_permissions` column are listed.
   `--apply` refuses while any differ until `--grants` says which side is right: `mirror` writes the
   mirror's to the column, `pgenv` keeps the column. With `mirror`, a source another app's mirror also
   holds different grants for stops the run (exit code 2).
2. **The app is dropped from the pgEnv's `settings.mirror_apps`** first, so a server still running the
   mirror hooks stops re-creating rows.
3. **The mirror rows are deleted by id** in one transaction, each with a `D` change_log entry: every
   `:source` / `:view` row carrying `data.pgEnv` and the pgEnv's own id. Not through the controller's
   delete, whose cascade finds a source's views by slug and would take a same-named internal source's
   views and data tables. The `:dmsenv` row is kept.

Run it only where every server on the database runs code that no longer reads mirrors, or is at
`DMS_AUTH_MODE=log`. Idempotent. Tests: `tests/test-pgenv-auth.js` (SQLite, and Postgres with
`DAMA_TEST_DB=dama-postgres-test node tests/postgres-docker.js run tests/test-pgenv-auth.js`).

## migrate-row-auth.js (retired)

Refuses to run since 2026-11-10: it filled the `parent_id` and `auth` columns, which the server no
longer reads. Use `setup-app.js`. Its parentage backfill and `--verify-parents` are not ported; the
code is kept for that port.

## audit-db-invariants.js

Read-only counts, per app, of the rows that would violate each database constraint proposed in
`planning/tasks/current/new-app-auth-setup-and-db-constraints.md` (Part B): duplicated container types,
`data.parent_id` that names no row or the row itself, rows of another app in a per-app table, grants or
`parent_id` stored in the wrong JSON type, bare types, env rows per pgEnv, what the connecting role may do
to `formats` and `change_log`, and (with `--auth-db`) the auth tables' foreign keys and orphan links.
Every statement is a SELECT. Postgres and SQLite.

    node src/scripts/audit-db-invariants.js --db <dms config> --app <app> [--app <app>]… [--auth-db <auth config>] [--json]

## setup-app.js: values stored as text, and the shape checks (2026-11-12)

Two more steps in `setup-app.js`, both a report until `--apply`:

- **Values stored as text** (always): grants stored as a JSON string of the object are rewritten as the
  object; a value that names no grants becomes null; a `parent_id` of digits becomes the number.
- **Shape checks** (`--add-shape-checks`): the three CHECK constraints of `db/table-resolver.js shapeChecks`
  (`data_is_object`, `grant_shape`, `parent_id_shape`), each added only when no row violates it. Postgres
  only for an existing table; a new app's table is created with them.

      node src/scripts/setup-app.js --db <dms config> --app <app>                              # report
      node src/scripts/setup-app.js --db <dms config> --app <app> --apply                      # rewrite
      node src/scripts/setup-app.js --db <dms config> --app <app> --apply --add-shape-checks   # then the checks

Add the checks only after every server writing to the database runs the code that stores grants as objects
(`routes/auth/grants.js normaliseGrants`); an older server's permission saves would be refused.

## Writing rows from a script (the stale-write guard)

Browsers keep a local copy of a site's rows and push edits made on it. Since `planning/tasks/current/sync-stale-write-guard.md`
every row the sync routes serve carries a `tag` (a hash of its `data`, `routes/sync/rowTag.js`), and a browser's
edit names the tag it was made on; the server refuses an edit whose row has changed since (409) and the browser
takes the current row. So a script's change is protected from stale browsers with nothing to do for the guard:

- **Through the server** (Falcor `dms.data.edit` / `/sync/push` as a signed-in user, or the dms CLI): nothing to add.
  `dms.data.edit` takes an optional 5th argument `{ base }` to have the server refuse the script's own edit when the
  row changed after the script read it (`rowTag(data)` of what it read).
- **Direct SQL** (copy and migration scripts): the tag changes with the data, so open browsers' edits made on the
  old copy are refused. Still append a `dms.change_log` row per written row (`I`/`U`, the data snapshot, as
  `changeLogData` stores it) so browsers' deltas pick the change up, and restart the server (or have it send a
  change notice) so the server render's route cache drops a changed site, pattern, theme or dmsenv row. Worked
  example: dms-template `src/plugins/wcdb/theme/scripts/copy-site-from-mercury.mjs`.

