# DMS CLI

Command-line interface for DMS data management. Reads, writes, and automates DMS content (sites, patterns, pages, sections, datasets) from the terminal.

## Quick Start

```bash
cd packages/dms-cli
npm install
npm link          # makes `dms` available globally
dms --help
```

## Architecture

```
cli/
├── bin/dms.js              # Entry point (Commander.js command wiring)
├── src/
│   ├── client.js           # Falcor HTTP client (Node-native fetch, POST /graph)
│   ├── config.js           # Config resolution (.dmsrc > env vars > CLI flags)
│   ├── commands/
│   │   ├── raw.js          # Low-level CRUD (get/list/create/update/delete)
│   │   ├── site.js         # Site show/patterns/tree/unshare-sections
│   │   ├── pattern.js      # Pattern list/show/dump
│   │   ├── page.js         # Page list/show/dump/create/update/publish/unpublish/delete
│   │   ├── section.js      # Section list/show/dump/create/update/delete
│   │   ├── dataset.js      # Dataset list/show/views/dump/query/update/grant (a source's grants, internal or pgEnv)
│   │   ├── people.js       # group create/add-user, user create: dms-server's auth routes (POST /group/..., /user/...)
│   │   ├── formats.js      # Format declarations on the server, read-only: list/diff (docs/README.md "Formats")
│   │   ├── plugin.js       # Plugin packages, offline: build (React shared with the host) / validate / pack (the release index.json)
│   │   ├── stack.js        # Preview stacks: diff a stack against production (read-only), apply the diff there (docs/README.md "Stack")
│   │   ├── app.js          # A static app's working files: ls / push (pushFolder) / pull
│   │   └── publish.js      # signup / publish / releases / rollback / preview; the site from the host (GET /_dms/site)
│   ├── formatters/
│   │   ├── json.js         # JSON output (pretty/compact)
│   │   ├── summary.js      # Human-readable summary lines
│   │   └── tree.js         # Box-drawing tree (site hierarchy, page trees)
│   └── utils/
│       ├── data.js         # Shared Falcor helpers (fetchAll, fetchById, resolveIdOrSlug, etc.)
│       ├── output.js       # Output routing (stdout/file, format dispatch)
│       ├── staticApp.js    # Static apps, shared with @availabs/dms-mcp: find/create the pattern, the release endpoints
│       └── room-sync.js    # Syncs a page's live-edit Yjs room after draft_sections writes (WebSocket)
├── test/
│   ├── run.js              # Integration test runner (49 tests; Phases 5 to 7 run a second server as a stack)
│   ├── room-client.js      # Browser stand-in for a page's live-edit room (tests)
│   ├── harness.js          # Test harness (server lifecycle, CLI runner, assertions)
│   ├── seed.js             # Seed script (populates test DB via Falcor HTTP)
│   └── fixtures/           # Test data (site, patterns, pages, sections, datasets)
├── docs/
│   ├── README.md           # Full command reference
│   ├── TYPES.md            # Content type reference (fields, relationships, type strings)
│   └── EXAMPLES.md         # Cookbook and common workflows
└── package.json
```

## Key Concepts

### Configuration

Config is resolved from three sources (highest priority first):
1. CLI flags (`--host`, `--app`, `--type`, `--auth-token`)
2. Environment variables (`DMS_HOST`, `DMS_APP`, `DMS_TYPE`, `DMS_AUTH_TOKEN`)
3. `.dmsrc` file (JSON, searched upward from cwd)

A `.dmsrc` can also name a host app's page-publish hook (`pagePublishHook`) and its own command
modules (`commands`, loaded at the end of `bin/dms.js`; docs/README.md "App commands"). A client's
`via` ('cli' unless set) is sent as `X-DMS-Via`, which marks its writes in a dataset's change history.

### Falcor Client

`client.js` is a standalone HTTP client that speaks the Falcor JSON Graph protocol over `POST /graph`. It maintains an internal cache and supports `get()`, `call()`, `getCache()`, and `invalidate()`. No browser dependencies. It sends the configured app as `X-DMS-App` (the browser's `dms_app`), which is how the server finds the site's env row for a pgEnv source.

### Type Resolution

The modern type scheme is `{parent}:{instance}|{rowKind}` end-to-end
(see `src/dms/CLAUDE.md`). There is no `doc_type` field — every slug
lives in the row's `type` column and is extracted with
`getInstance()` from `utils/type-utils.js`.

Built by the CLI (`src/utils/types.js`):

- **Site:** `{app}+{instance}:site` — the user's `--type` flag accepts either `nhomb` or `nhomb:site`.
- **Pattern:** read directly via `site.data.patterns` refs; the row's `type` column is `{siteInstance}|{patternInstance}:pattern`.
- **Page:** `{app}+{patternInstance}|page` where `patternInstance = getInstance(pattern.type)`.
- **Section (component):** `{app}+{patternInstance}|component`. The older `cms-section` form is no longer in use.
- **dmsEnv:** read directly via `site.data.dms_envs` refs; type is `{siteInstance}|{instance}:dmsenv`.
- **Source:** read via `dmsEnv.data.sources` refs (the pattern's `data.dmsEnvId` points at the dmsEnv); type is `{dmsEnvInstance}|{instance}:source`.
- **View:** read via `source.data.views` refs; type is `{sourceInstance}|{instance}:view`.
- **Dataset data row:** `{app}+{sourceInstance}|{viewId}:data`. The `:data` suffix triggers split-table routing on the server.

The CLI helpers in `src/utils/types.js` (`pageTypeFor`,
`componentTypeFor`, `viewDataTypeFor`, …) encapsulate every type-string
build. Commands never hand-concatenate.

### Update Semantics: `--set` vs `--data`

This is the most important behavioral distinction in the CLI:

**`--set` (partial update — read-modify-write):**
The CLI fetches current data from the server, deep-merges changes client-side using lodash `merge`, and sends the complete result. Sibling keys in nested objects are preserved.

```bash
dms raw update 42 --set theme.layout.options.topNav.size=full
# Fetches current data → merges {theme:{layout:{options:{topNav:{size:"full"}}}}} → sends complete data
```

**`--data` (full replacement — sent as-is):**
Data is sent directly to the server without fetching first. The server does a **shallow merge** (PostgreSQL `||` / SQLite `json_patch`) which replaces entire nested objects at the first nesting level.

```bash
dms raw update 42 --data ./backup.json
# Sends file contents directly — good for restores
```

**Why this matters:** If an item has `{"theme": {"layout": {...}, "navOptions": {...}}}` and you send `--data '{"theme": {"layout": {"new": 1}}}'`, the server replaces the entire `theme` key — `navOptions` is lost. Use `--set` for partial updates to avoid this.

For `page update`, the `--title` and `--slug` convenience flags also trigger read-modify-write (same as `--set`).

The conditional logic lives in each command's `update()` function:
- `raw.js:238` — `if (options.set)`
- `page.js:235` — `if (options.set || options.title || options.slug)`
- `section.js:222` — `if (options.set)`

### Slug/Name Resolution

Pages resolve by `url_slug`, datasets resolve by `name`. Numeric strings are treated as IDs. Resolution uses the Falcor `searchOne` path with a `wildKey` filter.

## Commands

| Group | Commands |
|-------|----------|
| `site` | `show`, `patterns`, `tree`, `set-name` (site_name + the pages patterns' logo title; `utils/site_name.js`, shared with dms-mcp's `site_set_name`), `unshare-sections` (a dry run unless `--apply`) |
| `pattern` | `list`, `show`, `dump` |
| `page` | `list`, `show`, `dump`, `create`, `update`, `publish`, `unpublish`, `delete` |
| `section` | `list`, `show`, `dump`, `create`, `update`, `delete` |
| `dataset` | `list`, `show`, `views`, `dump`, `query`, `update`, `grant` |
| `group`, `user` | `group create`, `group add-user`, `user create` (password from a file or stdin, never a flag): `src/commands/people.js` |
| `raw` | `get`, `list`, `create`, `update`, `delete` |
| `login`, `logout`, `whoami` | the browser-approval sign-in (`src/session.js`, shared with `@availabs/dms-mcp`); the token is kept in `.dms/agent-session.json` and `config.js` uses it when no token is given |
| `plugin` | `build`, `validate`, `pack` — offline, a plugin package folder: build its entry with React shared with the host app, check its manifest, write its release `index.json` (`test/plugin.js`) |
| `signup`, `publish`, `releases`, `rollback`, `preview` | publishing a static app (`src/commands/publish.js`; `test/publish.js` against a throwaway multi-tenant server) |
| `formats` | `list`, `diff` — the site's format declarations on dms-server (auth rules, vocabulary, childRefs), read-only; `dms-server/src/scripts/register-formats.js` is the writer |

## Dependencies

- **commander** — CLI framework
- **lodash-es** — `merge`, `cloneDeep` for deep merge in update commands
- **react-router** — `matchRoutes` used by shared API utils (`_utils-core.js`)

The CLI is its own package (`@availabs/dms-cli`). It shares a few plain, Node-safe files with the web client, imported by package name (`@availabs/dms/src/utils/type-utils.js`, `utils/descendants.js`, `api/datasetRows.js`), never by relative path, so it also runs when installed from npm.

## Testing

```bash
npm test          # Run all 49 integration tests
npm run test:seed # Just run the seed script
```

Tests start a local dms-server with `DMS_DB_ENV=cli-test` (SQLite), seed test data, run CLI commands via `execSync`, and verify JSON output. The test database config lives at `packages/dms-server/src/db/configs/cli-test.config.json`.

## Common Patterns

### Adding a new command

1. Create or edit a file in `src/commands/`
2. Export async functions following the signature `(args..., config, options)`
3. Use `makeClient(config)` to get a Falcor client
4. Use `output(result, options)` for output and `outputError(error)` for errors
5. Wire the command in `bin/dms.js` with Commander

### Adding a new formatter

1. Add a format function in `src/formatters/`
2. Register it in `src/utils/output.js`'s format dispatch

### Section Data Format

Sections store their content inside a nested `data.element` wrapper — **not** at the top level of `data`:

```json
{
  "group": "default",
  "parent": {
    "id": "<page-id>",
    "ref": "<app>+<pattern-name>"
  },
  "element": {
    "element-type": "lexical",
    "element-data": "<JSON string of element content>"
  },
  "trackingId": "<uuid>"
}
```

The `element-data` value is a **JSON string** (not an object). For `lexical` type sections, it contains a Lexical editor state:

```json
{
  "bgColor": "rgba(0,0,0,0)",
  "text": {
    "root": {
      "children": [ ...lexical nodes... ],
      "direction": "ltr",
      "format": "",
      "indent": 0,
      "type": "root",
      "version": 1
    }
  },
  "isCard": ""
}
```

#### Lexical Node Types

| Type | Key fields | Example |
|------|-----------|---------|
| `heading` | `tag`: `"h1"`, `"h2"`, `"h3"` | `{type:"heading", tag:"h2", children:[{type:"text", text:"Title"}]}` |
| `paragraph` | `textFormat`, `textStyle` | `{type:"paragraph", children:[{type:"text", text:"Body"}]}` |
| `code` | `language` | `{type:"code", language:"javascript", children:[{type:"code-highlight", text:"..."}]}` |
| `quote` | — | `{type:"quote", children:[{type:"text", text:"..."}]}` |
| `list` | `listType`: `"bullet"`/`"number"`, `tag`: `"ul"`/`"ol"` | Children are `{type:"listitem", value:1}` nodes |
| `text` | `format` (0=normal, 1=bold, 2=italic), `mode`, `style` | Leaf node inside other blocks |
| `linebreak` | — | Used inside `code` blocks between lines |
| `icon` | `iconName` | `{type:"icon", iconName:"Hurricane"}` |

Code blocks use `code-highlight` children (not `text`) with `linebreak` nodes between lines.

#### Creating Sections via CLI

The `--data` flag on `section create` accepts inline JSON. For large payloads, use shell substitution:

```bash
# Write section data to a file (use a script for nested JSON escaping)
node -e "
  const data = {
    group: 'default',
    parent: { id: '<page-id>', ref: '<app>+<pattern>' },
    element: {
      'element-type': 'lexical',
      'element-data': JSON.stringify({ bgColor:'rgba(0,0,0,0)', text:{root:{children:[...], ...}} })
    },
    trackingId: crypto.randomUUID()
  };
  fs.writeFileSync('/tmp/section.json', JSON.stringify(data));
"

# Create via CLI with shell substitution
dms section create <page-id> --pattern <pattern-id> --data "$(cat /tmp/section.json)"
```

`--element-type` writes `data.element['element-type']`; `--title` and `--level` write `data.title` / `data.level` (the section header reads them there). With `--data` the flags override those keys and keep the rest. A top-level `element-type` / `element-data` in `--data` or `--set` (the old shape, which the renderer never reads) is moved into `element` by `nestElementKeys` in `section.js`; `section update` then sends the section's whole `element`, since the server replaces it whole.

`--anchor` (create and update) writes `data.anchor`, the section's id on the page for `#anchor` links: checked by
`checkAnchor` and refused when another draft section of the page has it (`assertAnchorFree`); both are shared with
`@availabs/dms-mcp`'s `section_add` / `section_update`.

Other element types: `Spreadsheet`, `Card`, `Header`, `Graph`, `Selector`.

## Live-edit room sync (must keep in step with the browser)

Any command that writes a page's `draft_sections` must call `afterDraftSectionsWrite(config, pageId)` (`src/utils/room-sync.js`) after the write. With sync on, the browser treats the page's Yjs room as the source of truth for its section list once the room has content (`packages/dms/src/sync/page-structure-provider.js`, `sectionArray.jsx`); a database-only write leaves the room stale and the next browser section save silently reverts it. `room-sync.js` mirrors that provider's wire protocol — change both together. See `planning/tasks/current/concurrent-page-editing-data-loss.md`, Bug 20.
