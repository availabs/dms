# Working in this app

This is a DMS app: a site built on `@availabs/dms` (the React library) and `@availabs/dms-server` (the API,
database and page rendering). Both are in `node_modules`, with their source.

## Skills: how to do things in DMS

The DMS skills are step-by-step guides (designing a design system, turning it into a theme, building pages
and sections, cards, static apps, permission rules), with worked examples. Read the matching one before
starting such a task. Start at the index.

- In this folder: `node_modules/@availabs/dms-skills/`. The index is its `README.md`; each skill is a `.md` file
  beside it. Links inside a skill are relative and resolve there.
- Through the dms connector: `docs_list` lists every skill, `docs_read` reads one (the index is `skills/README.md`). A link
  `./examples/x` in a skill is the id `skills/examples/x`; `docs_list { folder: "skills/examples/..." }` lists
  an example's files.
- Each skill opens with a **CLI / connector** table: every main step's `dms` command and connector tool, and
  "not through the connector" where a step needs the CLI, the repo or a person.

## Run and check

- `npm run dev` starts everything on one port and prints the address. It listens on this computer only.
- To run it in the background and stop it later, keep its process id: `npm run dev > dev.log 2>&1 & echo $! > .dms/dev.pid`, then
  stop it with `kill $(cat .dms/dev.pid)`. Never stop servers by name (`pkill -f dms-server`, `killall node`):
  that also stops other people's DMS servers on the same computer.
- A new database has no site: the first page is a form that creates the site and its first admin.
- `npm run build` must pass before you call a change done. It builds the browser bundle and the server bundle.

## Where things are

- `src/App.jsx` and `src/entry-ssr.jsx` are the same app for the browser and for the server. Anything
  registered in one (plugins, themes) must be registered in the other, or the server renders a different page.
- `src/plugins/index.js` registers this app's plugins. A plugin adds pattern types, page sections or themes.
- `.env` holds the site's name (`VITE_DMS_APP`, `VITE_DMS_TYPE`). Changing it points the app at a different,
  empty site.
- `.dms/` holds the SQLite database (`.dms/data/dms.sqlite`), uploads and the signing secret. Never commit
  it, and never delete it to "reset": that deletes the site's content and users.

## Adding a pattern type

`src/plugins/notes/` is a working example to copy: a "Notes" pattern with one row kind. To try it, open
`/list`, choose Add pattern, pick Notes, then open `/notes`.

| File | What it is |
|---|---|
| `plugin.js`, `package.json` | the plugin: its name and what it registers |
| `index.js` | the pattern type: label, admin options, theme, formats |
| `notes.format.js` | the row kind: its fields, the permissions an admin can grant, and the rules the server checks |
| `siteConfig.jsx` | the routes: which rows each route loads and which component renders them |
| `NotesList.jsx` | a route component: gets the rows as `dataItems`, writes with `apiUpdate`, asks `can` what to show |
| `defaultTheme.js` | every class the pattern's markup uses, so a site theme can restyle it |

- Every row kind a pattern stores needs a format with `rules`. Without rules a signed-in user can write
  anything of that kind.
- The server checks the rules it has stored, not the file. After changing a `*.format.js` file (rules,
  permissions or fields), run `npm run formats` to see what would change in the database and
  `npm run formats -- --apply` to write it. A running server uses the new rules within 30 seconds. Until the
  first `--apply`, a pattern keeps the rules it had when it was added in the admin.
- Get UI components from `ThemeContext` (`const { UI } = useContext(ThemeContext)`), not by importing files
  from the library. Read and write rows through the `dataItems`, `apiLoad` and `apiUpdate` props.
- Rows have the type `<pattern>|<row kind>`, where `<pattern>` is the pattern's name in lowercase with
  underscores: a pattern named "Reading list" with the row kind `book` stores `reading_list|book`.
- A format's `attributes` describe the fields for the editor and the admin. The server stores what it is sent
  and does not check a value against them (`required`, a list of options): check in the component.
- `UI` has `Button`, `Input`, `Textarea`, `Select`, `Dialog`, `Table`, `Tabs` and more; the list is
  `node_modules/@availabs/dms/src/ui/index.js`.
- While `npm run dev` runs, an edit to a plugin file is picked up without a restart.
- A route's address parameters arrive as the `params` prop (`path: 'sheet/:id'` gives `params.id`).
  `useParams()` from `react-router` returns nothing inside a route component. `Link` works as usual.
- A pattern with a second row kind: write a second format file, list both in the definition's `formats`,
  bind it in `siteConfig.jsx` with `initializePatternFormat(secondFormat, app, getInstance(type) || type)`,
  and hand it to components through a React context. Load its rows with
  `apiLoad({ format, children: [{ type: () => {}, action: 'list', path: '/' }] })` and write them with
  `apiUpdate({ data, config: { format } })`.
- Rows carry `created_by` (the user's id). A signed-in `user` prop has `id`, `email` and `authed`.

## Permissions

Three things decide whether a user may do something to a row, and each lives in one place:

| What | Where | Changed by |
|---|---|---|
| The permissions that exist for a row kind | `permissionDomain` in its `*.format.js` | code, then `npm run formats -- --apply` |
| What each operation needs | `rules` in the same file | code, then `npm run formats -- --apply` |
| Who holds which permission | grants, stored on the pattern row | the admin: `/list`, open the pattern, Access |

A rule cannot say "any signed-in user". It names permissions, and an admin grants a permission to a group.
Two groups always exist: `public` (everyone, signed out included) and `authenticated` (anyone signed in).
So "signed-in users may post" is the rule `create: ['create-note']` plus a grant of `create-note` to
`authenticated`, made on the pattern's Access tab.

### What a rule can say

`rules.<row kind>` in `notes.format.js` is a full example.

- `owner`: whose grants are read. `'ancestor:pattern'` is the pattern's; `'self'` is the row's own;
  a list spreads them in order.
- `escape: { owner: 'site', perms: ['*'] }`: a site admin may always act.
- `ops.read`, `ops.create`, `ops.delete`: what the operation needs, in one of these forms:
  - `['create-note']`: holds this permission (several names: any one of them).
  - `{ perms: ['create-note'], creator: true }`: holds it and created this row.
  - `{ perms: ['create-note'], user: 'player_user_id' }`: holds it and the row's `player_user_id` field holds
    their user id (or a list containing it). Use it when a row's owner can change hands: whoever writes the
    field moves the right, so make that field editable only by someone like a GM (a `byKey` entry).
  - `{ blank: true }`: nobody has been granted anything on the owner yet.
  - `{ anyOf: [ ... ] }`: any one of the forms above.
- `ops.edit` is `{ default: <one of the forms above> }`. To judge some fields differently, add
  `fieldsFrom: 'rule'` and:
  - `byKey: { player_user_id: ['run-game'] }`: changing that field needs this instead of the default.
  - `when: [{ key: 'deleted_at', value: null, perms: ['run-game'] }]`: changing the field TO that value needs
    this. `value: null` means cleared (set to `null` or `''`, or removed); any other value matches exactly.
    `valueNot: x` is the reverse. Example: a player soft-deletes their own character, only the GM restores it.
- `noChange`: what a save that changes no field needs.
- Leave `read` out and every row of the kind is readable by everyone.

One consequence of `{ blank: true }` on `read`: rows are public until the first grant is made. After that,
reading needs the view permission, so granting only `create-note` hides every note from that group, their
own included. Grant `view-note` with it.

A saved grant, like a registered rule, can take up to a minute to reach a running server. Wait before
deciding it did not work.

To make reading need a sign-in: set `read: ['view-note']` in the rule, run `npm run formats -- --apply`, and
grant `view-note` to `authenticated` on the pattern's Access tab. Without the grant nobody but an admin reads.

### Asking in a component

Every route component gets `can(op, row)`, which answers with the same rules and grants the server uses:

```jsx
function NotesList({ dataItems, apiUpdate, can }) {
  // ...
  {can('create') && <NoteForm />}
  {can('edit', note) && <button onClick={() => startEdit(note)}>Edit</button>}
  {can('delete', note) && <button onClick={() => remove(note)}>Delete</button>}
}
```

- `op` is `'read'`, `'create'`, `'edit'` or `'delete'`, or a permission name such as `'edit-note'`
  (a list of names: any one of them).
- Pass the row for anything about one row, so "your own" rules can be judged.
- `can` only decides what to show. The server still checks every write: signed out it answers 401
  "Sign in to do this", signed in without the permission 403 "Not authorized: missing <permission>".
- It is judged on the pattern's grants and the site's, which need no setup. Only a rule that names another
  owner (not `'ancestor:pattern'`, `'self'` or `'site'`) needs `authOwners` returned from `siteConfig.jsx`.

### Rows the user may not read

A list still includes them, as placeholders with `id: 'no-access'` and no content, so a count stays true.
Filter them out before rendering: `dataItems.filter(n => n.id !== 'no-access')`.

### Changing a row

`apiUpdate` creates when the data has no `id`, and changes that row when it has one. Send only the fields
that change:

```jsx
await apiUpdate({ data: { title, body } })                // create
await apiUpdate({ data: { id: note.id, title, body } })   // edit
await apiUpdate({ data: { id: note.id }, requestType: 'delete' })
```

## Rules

- Import the library as `@availabs/dms`. Don't copy code out of `node_modules`.
- Site content (pages, sections, users, permissions) lives in the database and is edited in the admin at
  `/list`, not in code. Code is for what the admin can't express: a new pattern type, section or theme.
- Permissions are enforced by the server. A signed-out visitor sees only what has been made public.
- Names you choose for apps, patterns and types use underscores, not hyphens.

## Reading and changing the site's data

`npx dms` is the command-line tool for the site's content (the `@availabs/dms-cli` package, installed with
`@availabs/dms`; its docs are in `node_modules/@availabs/dms-cli/docs/`). Start the app
first, then point the tool at it:

```bash
export DMS_HOST=http://127.0.0.1:<port> DMS_APP=<VITE_DMS_APP from .env> DMS_TYPE=<VITE_DMS_TYPE from .env>
npx dms site tree               # the site and its patterns
npx dms raw list "notes|note"   # rows of one type
npx dms --help
```

Without a sign-in it sees what a signed-out visitor sees: rows it may not read come back as `no-access`
placeholders. To act as a user, `npx dms login` prints an address and a code for the user to approve in the
browser, then keeps the token in `.dms/agent-session.json` (`npx dms whoami`, `npx dms logout`). A script
that already has a password can sign in and pass the token instead:

```bash
export DMS_AUTH_TOKEN=$(curl -s -X POST "$DMS_HOST/login" -H 'content-type: application/json' \
  -d "{\"email\":\"you@example.com\",\"password\":\"your-password\",\"project\":\"$DMS_APP\"}" \
  | node -pe 'JSON.parse(require("fs").readFileSync(0, "utf8")).user.token')
```

The same token works for a direct request to the server, in the `Authorization` header.

## The dms MCP server

`.mcp.json` configures `dms-mcp` (the `@availabs/dms-mcp` package) for an MCP client started in this folder.
It reads the DMS guides (`docs_list`, `docs_read`), the site (`site_tree`, `pattern_list`), and the files and
data of static apps (`static_app_*`, `rows_list`, `rows_get`). Start the app first (`npm run dev`); the server
uses `http://127.0.0.1:3001` unless `DMS_HOST` (or `PORT` in `.env`) says otherwise.

The running server also serves the same tools at `<this server>/mcp`, for a chat app in a browser (Claude.ai,
ChatGPT): the user adds that address as a connector and signs in on the site's consent page
(`@availabs/dms-mcp` README, "Remote: chat apps").

- To act as a user, call `dms_login` and show the user the address and code it returns. They approve in the
  browser, signed in to the site. You never ask for or send a password.
- `dms_login_status` says when it is approved. The token is kept in `.dms/agent-session.json`, and `npx dms`
  uses it too.
- Writes are judged by the server like the user's own and marked `agent` in change history. A refusal names
  the missing permission: ask the user for the grant rather than working around it.
- A **static app** (plain HTML and JavaScript, no React, no build) is the quickest kind of app to make this way.
  Read `docs_read dms/docs/static-apps.md` first (manifest, bridge, record rules, a full example), create it
  with `static_app_create`, write its files, and run `static_app_check` before saying it works.

## Publishing a static app

Until a static app is first published, visitors see its files as they are written. After that, writes change
only its working files, and visitors keep the published version until the next publish.

- `npx dms publish <folder>` creates the app if it is missing, pushes the folder (removing files the folder no
  longer has) and publishes a new numbered version. If any file can't be pushed, nothing is published.
- `npx dms releases`, `npx dms rollback [version]`, `npx dms preview` list the versions, make an older one live
  again and give a one-hour link to unpublished changes. The MCP tools are `static_app_publish`,
  `static_app_releases`, `static_app_rollback` and `static_app_preview`.
- Ask the user before publishing or rolling back: visitors see the result at once.
- To publish to a hub (a server where anyone can sign up for a site), the user signs up in the browser
  (`npx dms signup --hub <url>` or `hub_signup_link` gives the page; never fill it in for them), then signs in
  with `npx dms login --host https://<their site>.<hub>`. Guide: `docs_read dms/docs/publishing.md`.

## Other users

To test a rule you need a second sign-in. No mail is set up here, so "Add person" and "Forgot password"
in the browser cannot deliver anything. Make the user from the app folder instead:

```bash
npx dms-server user add second@example.com            # shows what it would do
printf '%s\n' 'a-long-password' | npx dms-server user add second@example.com --apply --password-stdin
npx dms-server user password second@example.com --apply   # asks for the new password
```

- The first user has to exist already: sign up in the browser once, which makes the site's groups.
- A password needs at least 10 characters. There is no `--password` option.
- The new user lands in the site's public group. Use `--group "<name>"` for another group of the site,
  or move them in the admin under Access → People.
- What a group can do is set in the admin: Access → Groups, or a pattern's Access tab.

## Reference

- The library's source: `node_modules/@availabs/dms/src/` (entry: `index.js`).
- The server's settings: `node_modules/@availabs/dms-server/docs/` and `npx dms-server --help`.
