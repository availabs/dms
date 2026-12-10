# Working in this app

This is a DMS app: a site built on `@availabs/dms` (the React library) and `@availabs/dms-server` (the API,
database and page rendering). Both are in `node_modules`, with their source.

## Run and check

- `npm run dev` starts everything on one port and prints the address. It listens on this computer only.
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
| `NotesList.jsx` | a route component: gets the rows as `dataItems`, writes with `apiUpdate` |
| `defaultTheme.js` | every class the pattern's markup uses, so a site theme can restyle it |

- Every row kind a pattern stores needs a format with `rules`. Without rules a signed-in user can write
  anything of that kind.
- The server checks the rules it has stored, not the file. After changing a `*.format.js` file (rules,
  permissions or fields), run `npm run formats` to see what would change in the database and
  `npm run formats -- --apply` to write it. A running server uses the new rules within 30 seconds. Until the
  first `--apply`, a pattern keeps the rules it had when it was added in the admin.
- Get UI components from `ThemeContext` (`const { UI } = useContext(ThemeContext)`), not by importing files
  from the library. Read and write rows through the `dataItems`, `apiLoad` and `apiUpdate` props.
- Rows of a pattern named `notes` have the type `notes|note`.

## Rules

- Import the library as `@availabs/dms`. Don't copy code out of `node_modules`.
- Site content (pages, sections, users, permissions) lives in the database and is edited in the admin at
  `/list`, not in code. Code is for what the admin can't express: a new pattern type, section or theme.
- Permissions are enforced by the server. A signed-out visitor sees only what has been made public.
- Names you choose for apps, patterns and types use underscores, not hyphens.

## Reading and changing the site's data

`npx dms` is the command-line tool for the site's content (it comes with `@availabs/dms`). Start the app
first, then point the tool at it:

```bash
export DMS_HOST=http://127.0.0.1:<port> DMS_APP=<VITE_DMS_APP from .env> DMS_TYPE=site
npx dms site tree               # the site and its patterns
npx dms raw list "notes|note"   # rows of one type
npx dms --help
```

Without a sign-in it sees what a signed-out visitor sees.

## Reference

- The library's source: `node_modules/@availabs/dms/src/` (entry: `index.js`).
- The server's settings: `node_modules/@availabs/dms-server/docs/` and `npx dms-server --help`.
