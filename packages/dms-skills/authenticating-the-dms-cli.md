# Authenticating the DMS CLI (and Playwright) — minting a session token

How to get a session token so the `dms` CLI (the `@availabs/dms-cli` package; its `dms` binary) (and the
Playwright screenshot/diag scripts) can read and write a DMS server. On a local
dev server, **reads of a known row id work without a token**, but `site tree`,
`page list`, and all **writes** (`page create`, `section create/update`,
`raw update`) return `no-access` until you authenticate.

> **TL;DR** — the app stores a JWT it gets from `POST {API_HOST}/login`. Mint one
> with the dev credentials and export it as `DMS_AUTH_TOKEN` for the CLI, or write
> it into a Playwright `storageState` for screenshot scripts. Tokens expire ~6h.

## CLI / connector

Through the connector there is no token to mint: a hosted connector already acts as the person who added it, and a local one signs in with `dms_login`.

| Step | CLI (repo or app folder) | Connector tool |
|---|---|---|
| Sign in | `dms login` (browser approval; the session is kept in `.dms/agent-session.json` and read by every command), or a minted `DMS_AUTH_TOKEN` ([§A](#a-token-for-the-cli-dms_auth_token)) | `dms_login`, then `dms_login_status` (local connector only); a hosted connector is signed in already |
| Check who you are | `dms whoami` | `dms_whoami` |
| Token for Playwright ([§B](#b-token-for-playwright-mint-tokenmjs-ships-with-the-cli)) | `node mint-token.mjs … --out auth.json` | not through the connector: no Playwright; `page_screenshot { as_user: true }` renders as you instead |
| Sign out | `dms logout [--everywhere]` | `dms_logout` (local connector only) |

## The login endpoint

Authentication is a plain POST on the **API host** (not the Vite frontend):

```
POST {API_HOST}/login
Content-Type: application/json
{ "email": "...", "password": "...", "project": "<app>" }
→ 200 { "user": { "token": "<JWT>", ... } }
```

- `API_HOST` is the dms-server, e.g. `http://localhost:3001` locally, or
  `https://dmsserver.availabs.org` for the hosted server.
- `project` is the DMS **app** name (e.g. `npmrdsv5`).
- The JWT's `exp` claim is ~6 hours out. Re-mint when commands start returning
  `no-access` / scripts land on `/auth/login`.
- **Credentials**: a dev account on the server you're hitting, kept in the env as
  `DMS_EMAIL` / `DMS_PASSWORD` (e.g. from a git-ignored `.env`). Never hardcode them
  in committed scripts or skills — pass via flags or env.

## A. Token for the CLI (`DMS_AUTH_TOKEN`)

The CLI reads its token from the `DMS_AUTH_TOKEN` env var. Mint one inline and
export it alongside the other connection vars:

```bash
export DMS_HOST=http://localhost:3001 DMS_APP=npmrdsv5 DMS_TYPE=dev2
export DMS_AUTH_TOKEN=$(node -e '
  fetch(process.env.DMS_HOST + "/login", {
    method: "POST",
    headers: { "Content-type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ email: process.env.DMS_EMAIL, password: process.env.DMS_PASSWORD, project: process.env.DMS_APP }),
  }).then(r => r.json()).then(d => process.stdout.write(d?.user?.token || ""))
')
[ -n "$DMS_AUTH_TOKEN" ] && echo "token ok (${#DMS_AUTH_TOKEN} chars)" || echo "MINT FAILED"

# now reads + writes both work:
dms page list --pattern <pattern>
```

In a seed script (`execFileSync` runner), the child inherits `process.env`, so
exporting `DMS_AUTH_TOKEN` once in the shell before running the script is enough —
per-site seed scripts rely on exactly this (they set `DMS_HOST/APP/TYPE`
explicitly and inherit the token). **Don't bake the token or the credentials into
the script source.**

## B. Token for Playwright (`mint-token.mjs`, ships with the CLI)

The screenshot/diag scripts (`card-shot.mjs`, the `diag_*.mjs` scratchpad scripts)
read auth from a Playwright `storageState` JSON that seeds the app's
`userToken` localStorage key.
[`mint-token.mjs`](./examples/scripts/mint-token.mjs) (a copy of the script in the
`@availabs/dms-cli` package's `bin/`) does the same `/login` call and writes that file — no browser, no manual login:

```bash
node mint-token.mjs \
  --host http://localhost:3001 \
  --email "$DMS_EMAIL" --password "$DMS_PASSWORD" \
  --project npmrdsv5 \
  --origin http://www.localhost:5173/npmrds \
  --out <workdir>/auth.json
```

Flags fall back to the env (`DMS_HOST`, `DMS_APP` as project, `DMS_EMAIL`,
`DMS_PASSWORD`); `--out` requires `--origin`. Without `--out` it prints the raw JWT to stdout, so §A's inline mint can also be:

```bash
export DMS_AUTH_TOKEN=$(node mint-token.mjs \
  --host http://localhost:3001 --project npmrdsv5 \
  --email "$DMS_EMAIL" --password "$DMS_PASSWORD")
```

Then point the screenshot script at it: `card-shot.mjs --storage <workdir>/auth.json …`.

**The `--origin` must match the URL you'll screenshot.** Draft sections only render
in edit mode (`/edit/<slug>`), which needs the token seeded for *that* origin. With
multiple `/`-based patterns on one site, a subdomain or path-mounted pattern (e.g.
`www.localhost:5173/npmrds` — npmrds_sub's own mount as of 2026-09-02, see
`traversing-dms-pages.md`'s subdomain gotcha) shadows a bare-host one — mint for the origin
you actually load (see `creating-pages-from-a-design-pattern.md` §8 "Common failures").

## Gotchas

| Symptom | Cause | Fix |
|---|---|---|
| `Error: Unexpected token 'o', "no-access" is not valid JSON` on `site tree` / `page list` | No (or expired) `DMS_AUTH_TOKEN` | Mint a token (§A). Note bare `raw get <id>` of a known id may still work tokenless — but listing/tree/writes don't. |
| Writes silently rejected / `no-access` | Same — token missing or expired (~6h) | Re-mint. |
| Playwright shot lands on `/auth/login` | `storageState` token expired, or wrong `--origin` | Re-run `mint-token.mjs` with the correct `--origin`. |
| `login failed: HTTP 4xx` | Wrong `project` (app), wrong creds, or hitting the Vite host instead of the API host | Use the API host (`:3001` locally), the app name as `project`, a valid dev account. |

## Connection vars recap

| Var | What | Example |
|---|---|---|
| `DMS_HOST` | API host the CLI talks to | `http://localhost:3001` |
| `DMS_APP` | App namespace | `npmrdsv5` |
| `DMS_TYPE` | Site/type | `dev2` |
| `DMS_AUTH_TOKEN` | Session JWT from `/login` (§A) | `<JWT>` |

These can also live in a `.dmsrc` (searched upward from cwd) or be passed as
`--host`/`--app`/`--type` flags. See
[`creating-pages-from-a-design-pattern.md` §2](./creating-pages-from-a-design-pattern.md#2-cli-surface-quick-reference).
