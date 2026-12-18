# @availabs/dms-server

The server for [`@availabs/dms`](https://www.npmjs.com/package/@availabs/dms) apps: the data API, sign-in and
permissions, on SQLite or Postgres. In an app folder it also builds and renders the app's pages, so one
command runs the whole app.

**Pre-release.** Versions under the `next` tag change without notice.

## Run

```bash
npx dms-server            # in an app made by `npm create dms-app@next`
npx dms-server --help     # --port, --host, --dir, --no-ssr, --production
npx dms-server formats    # what the app's *.format.js files would change in the database; --apply writes it
npx dms-server user add <email>       # a user with a password, in this folder's database; --apply writes it
npx dms-server user password <email>  # set a user's password; --apply writes it (typed at a prompt, or --password-stdin)
```

With nothing configured it:

- keeps everything in `.dms/` in the current folder: a SQLite database, uploaded files, a signing secret
- listens on this computer only (`--host 0.0.0.0` opens it to the network)
- refuses requests the site's permissions don't allow

Settings come from `.env` in the current folder; `.env.example` in this package lists them.

Needs Node 22.12 or newer. When `better-sqlite3` has no prebuilt binary for your Node version, `npm install`
compiles it, which needs Python, `make` and a C++ compiler.

## Optional features

These need a library that is not installed by default:

| Feature | Install |
|---|---|
| GIS file uploads (shapefile, GeoPackage, ...) | `npm install gdal-async` |
| PDF export | `npm install puppeteer-core pdf-lib` |
| Performance runner | `npm install playwright-core` |

## Licence

MIT
