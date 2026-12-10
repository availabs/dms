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

## Rules

- Import the library as `@availabs/dms`. Don't copy code out of `node_modules`.
- Site content (pages, sections, users, permissions) lives in the database and is edited in the admin at
  `/list`, not in code. Code is for what the admin can't express: a new pattern type, section or theme.
- Permissions are enforced by the server. A signed-out visitor sees only what has been made public.
- Names you choose for apps, patterns and types use underscores, not hyphens.

## Reference

- The library's source: `node_modules/@availabs/dms/src/` (entry: `index.js`).
- The server's settings: `node_modules/@availabs/dms-server/docs/` and `npx dms-server --help`.
