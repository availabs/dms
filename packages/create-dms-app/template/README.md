# A DMS app

A site with pages, sign-in, permissions and a database, built on [`@availabs/dms`](https://github.com/availabs/dms).

## Run it

```bash
npm run dev
```

Open the address it prints. The first time, you'll be asked to name the site and create its first admin account.

- Your site: `/`
- Admin (pages, patterns, users, permissions): `/list`
- Sign in: `/auth/login`

## What's here

| | |
|---|---|
| `src/App.jsx` | the app: one `DmsSite`, pointed at this server |
| `src/entry-ssr.jsx` | the same app, for the server to render pages with |
| `src/plugins/` | your own pattern types, page sections and themes |
| `src/plugins/notes/` | an example pattern type to copy or delete: Add pattern → Notes in the admin, then `/notes` |
| `src/themes.js` | themes by name |
| `.env` | the site's name in the database (`VITE_DMS_APP`, `VITE_DMS_TYPE`) |
| `.dms/` | created on first run: the SQLite database, uploaded files, the signing secret. Not in git. Back it up. |

## Commands

| | |
|---|---|
| `npm run dev` | the server, your pages and the API on one port, with hot reload |
| `npm run build` | a production build into `dist/` |
| `npm start` | serve the production build |
| `npm run formats` | show what your `*.format.js` files would change in the database; add `-- --apply` to write it |

`npm run dev` listens on this computer only. `npx dms-server --help` lists the options (`--port`, `--host`).

## Optional features

These need a package the default install leaves out. Install it in this folder when you want the feature:

| Feature | Install |
|---|---|
| Uploading GIS files (shapefiles, GeoPackage, GeoJSON) | `npm install gdal-async` |
| Exporting pages as PDF | `npm install puppeteer-core pdf-lib` |
