# @availabs/dms-mcp

An MCP server that lets an agent work on a DMS app as a signed-in user: it reads the guides the
DMS packages ship, reads the site, writes the files and reads the data of `static_app` patterns, publishes themes
and builds pages in pages patterns. Every
write is an ordinary row write, judged by the server like the user's own, and marked `agent` in change
history.

Two ways to reach it: over stdio, run from the app folder by a local agent (below), or over HTTP at
`<server>/mcp`, served by dms-server itself for chat apps in a browser ("Remote: chat apps", below).

## Configure

In the app folder (an app made with `create-dms-app` has this already), `.mcp.json`:

```json
{
  "mcpServers": {
    "dms": { "command": "npx", "args": ["dms-mcp"] }
  }
}
```

The server works on the site the app folder names:

| Setting | From | Default |
|---|---|---|
| host | `DMS_HOST`, `.dmsrc` `host` | `http://127.0.0.1:<PORT from .env, else 3001>` |
| app | `DMS_APP`, `.dmsrc` `app` | `VITE_DMS_APP` in `.env` |
| site type | `DMS_TYPE`, `.dmsrc` `type` | `VITE_DMS_TYPE` in `.env`, else `site` |
| token | `DMS_AUTH_TOKEN` | the session file below |

To point it elsewhere, add `"env": { "DMS_HOST": "http://127.0.0.1:4892" }` to the server's entry.

## Sign-in

The agent never handles a password. `dms_login` returns an address and a code; the user opens the address
in a browser where they are signed in to the site (the auth pattern's `/auth/device` page), checks the code
and approves. `dms_login_status` then reports `approved`, and the token is kept in
`.dms/agent-session.json` in the app folder (mode 0600; `DMS_MCP_SESSION` names another file). The token
is an ordinary session token: it lasts like a browser sign-in, and "Sign out of all devices" ends it.
`dms login` in the CLI uses the same flow and file, and the CLI uses that token when `DMS_AUTH_TOKEN` is
not set.

## Remote: chat apps (Claude.ai, ChatGPT, any MCP client)

dms-server serves the same tools at `/mcp` over Streamable HTTP when this package is installed beside it
(an app made with `create-dms-app` has it). Nothing runs on the user's machine and nothing is written to its
disk. The connector signs the user in with OAuth 2.1: the chat app registers itself, sends the user to the
site's consent page (the auth pattern's `/auth/device` page: "*app* wants to work on *site* as *you*"), and
gets an ordinary session token for that site, good for an hour and renewed with a refresh token for 30
days. "Sign out of all devices" on the site ends both.

The connector URL:

| URL | Site |
|---|---|
| `https://<server>/mcp` | the site the address shows: on a hub, a tenant's address (`https://<you>.<hub>/mcp`) is that tenant's site; elsewhere the server's own (`DMS_APP`, `DMS_TYPE`; the starter's) |
| `https://<server>/mcp/<app>` or `/mcp/<app>/<type>` | another site on the same server |

The server must be reachable from the chat app's servers over https. Behind a proxy that does not pass the
original host, set `DMS_PUBLIC_URL` (the server's settings: `documentation/dms-server-env.md`, "Remote MCP").

Not offered remotely: `dms_login`, `dms_login_status`, `dms_logout` (the connector signs in) and
`static_app_push_dir` (it reads a local folder, which would be the server's).

**Add it in Claude.ai** (untested in the app itself; checked with the MCP SDK's own client): Settings →
Connectors → Add custom connector, paste the connector URL, then Connect. A browser tab opens the site's
consent page; sign in there if asked and choose Approve.

**Add it in ChatGPT** (untested in the app itself): turn on developer mode (Settings → Apps & Connectors →
Advanced), then Create a connector with the connector URL and OAuth authentication, and approve on the
site's consent page when ChatGPT opens it.

What the server implements, for other clients: protected-resource metadata
(`/.well-known/oauth-protected-resource/mcp[/<app>[/<type>]]`), authorization-server metadata
(`/.well-known/oauth-authorization-server`), dynamic client registration (`POST /oauth/register`) and
client ID metadata documents (an https `client_id`), the authorization code flow with PKCE (S256 only),
`resource` indicators, refresh tokens (`POST /oauth/token`), revocation (`POST /oauth/revoke`), and a 401
with `WWW-Authenticate: Bearer resource_metadata=…` on `/mcp`. Redirect URIs match exactly and must be
https or loopback http. Tokens are taken from the `Authorization` header only.

## Tools

| Tool | What |
|---|---|
| `dms_login`, `dms_login_status`, `dms_logout`, `dms_whoami` | the browser-approval sign-in (only `dms_whoami` remotely) |
| `docs_list`, `docs_read` | the guides in the installed `@availabs/*` packages, the app's `AGENTS.md`, and the skills (`@availabs/dms-skills`): every skill as `skills/<name>.md`, any text file of their examples as `skills/examples/<path>` (a skill's link `./examples/x`); `docs_list { folder }` lists a folder, binaries listed only |
| `site_tree`, `pattern_list` | the site and its patterns |
| `static_app_create` | add a `static_app` pattern (needs a site admin's rights) |
| `static_app_list_files`, `static_app_read_file`, `static_app_write_file`, `static_app_delete_file` | one file row |
| `static_app_push_dir` | make an app's files match a local folder (stdio only) |
| `static_app_url` | where to open the app |
| `static_app_check` | check an app before calling it done: manifest, entry, bridge, declared kinds, served |
| `static_app_publish` | publish an app's working files as a new numbered version visitors see (needs Edit App; held on a hub until the account's email is confirmed) |
| `static_app_releases`, `static_app_rollback` | an app's versions and which is live; make an older one live again |
| `static_app_preview` | a link to an app's working files (unpublished changes), good for an hour |
| `hub_signup_link` | the hub's sign-up page, for the person to fill in (an agent never creates accounts) |
| `design_create` | start a design system from a direction the user agreed to: `DIRECTION.md` and a grey wireframe of every page and control to redesign (needs a site admin's rights; refuses without a direction) |
| `design_check` | the design system's mechanical done criteria (files, scripts, navigation, tokens, primitives, grid, made for the brand, the direction's signature details), and which pages weren't looked at since they changed. Like `theme_publish` and `site_use_theme`, it ends with `read_next`: the pages skill and a finished page built with these tools |
| `page_screenshot` | look at a page: the server renders a site page or a static app's file in headless Chromium and returns images at 1280 and 390 px (only the site's own pages; needs `playwright-core` and a Chromium on the server). A page never published is shown from its draft, signed in as the caller, when they may edit it (`rendered: "draft"`; `draft: true` for a published page's unpublished changes) |
| `upload_link` | a short-lived link to an upload page on the site, where the signed-in user drops logos, photos or font files into a static app or theme draft |
| `file_import` | the server fetches an https file (or a Google Fonts / Fontsource / Bunny stylesheet's fonts) into a static app or theme draft; private addresses refused |
| `file_copy` | copy fonts and images between a design system's static app and a theme draft, either way |
| `theme_draft_write` | create or change a theme draft: the theme object and its font and image files (needs Manage Themes) |
| `theme_draft_read` | one theme draft (theme, file list), or the site's drafts |
| `theme_check` | what a publish would refuse, the version it would make, the versions published |
| `theme_preview` | a link to a page showing the draft, for the signed-in user only |
| `theme_publish` | publish the draft as a new, unchangeable version of its theme plugin, built by the server; with a design system, a key the design shows left at the default needs a reason in `keep_default: { key: reason }` |
| `site_use_theme` | switch the site to a published version and select the theme on a page pattern (needs Activate Plugins and Edit Pattern); returns once the site's CSS is rebuilt with it (`site_css`), so the first visit is styled |
| `site_set_name` | the site's name: the site row's `site_name` and the logo title on each pages pattern (what Pattern Editor → Theme → logo → title writes), so the nav shows it instead of "Admin"; `logo_link` sets where the logo goes |
| `pattern_create` | add a pages pattern, as the admin's Add pattern does; `theme` switches on and selects a theme (needs a site admin's rights) |
| `section_types` | the section types an agent can add (rich text, Card, Spreadsheet, Graph, Filter, and types the theme names or the pattern already uses) with each one's data, the page's bands (groups) and the section options; with `pattern`, the theme's sizes, padding steps, heights, card fills, band styles and rich-text styles |
| `page_create` | add a page to a pages pattern, as a draft; the pattern's first page is its home page; `hide_in_nav`, and `nav_link` for a link page (a nav entry to `/#visit`); returns the top nav as it will read (needs Create Page) |
| `page_update` | a page's own fields: `title` (its nav label), `url_slug`, `index` (its place in the nav), `hide_in_nav`, `nav_link`; no publish needed (needs Edit Page) |
| `page_read` | a page: its state, addresses and draft sections, rich text as Markdown |
| `section_add`, `section_update`, `section_remove` | a section on a page's draft as `dms section create --data` writes it: rich text from Markdown, or any offered type by `element_type` + `element_data` (or `data`); its band (`group`: header, content, footer, sidebar or a named band, made as the page editor makes it), place in the band, `size`, `padding`, `height`, `bg`, `border`, `radius`, `shadow`, `anchor` (its id on the page, for `#anchor` links; unique on the page); in rich text, buttons in the theme's page button styles (`[Order](/order){button=primary}`, `[Visit](#visit){button}`) and text styles (`{style=eyebrow} New`) (needs Edit Page) |
| `band_remove` | a band off a page's draft; refused while it holds sections unless `with_sections: true` (needs Edit Page) |
| `page_publish` | publish a page's draft, as the editor's Publish does (needs Publish Page) |
| `page_url` | a page's address for visitors and in the page editor |
| `rows_list`, `rows_get` | an app's `record` rows, as the user may read them |

A file is the row `{app instance}|file` with `data = { path, content, encoding, mime, size, sha256 }`;
app data is `{app instance}|record`. A refused write comes back as an error naming the missing permission.

## Device sign-in endpoints (dms-server)

| Route | Body | Answer |
|---|---|---|
| `POST /device/start` | `{ project, client_name?, verification_base? }` | `{ device_code, user_code, verification_url?, verification_path, interval, expires_in }` |
| `POST /device/show` | `{ token, user_code }` | `{ client_name, project, user_code, state, expires_in }` |
| `POST /device/approve` | `{ token, user_code }` | `{ message }` |
| `POST /device/deny` | `{ token, user_code }` | `{ message }` |
| `POST /device/token` | `{ device_code }` | `{ state: 'pending' \| 'slow_down' \| 'denied' \| 'expired' }` or `{ state: 'approved', token, user }` |

Codes last 10 minutes and work once; only a hash of the device code is stored; approve, show and deny need
the user's own session token for the same project.

## Writing a static app

Read `docs_read dms/docs/static-apps.md` first: the manifest (`dms-app.json`), the bridge
(`/_app/_dms/bridge.js`, `dms.rows(kind)`), who may change which records, and a complete example.
Finish with `static_app_check`. Once an app has been published, writes change only its working files:
`static_app_publish` makes them the version visitors see (`docs_read dms/docs/publishing.md`).

## Writing a theme

Read `docs_read skills/translating-design-system-to-dms-theme.md` first: the theme object, fonts and images, what
the server refuses, and the steps from draft to a published theme the site uses (section map:
`docs_read dms/docs/themes.md`).

## Building pages

Read `docs_read skills/creating-pages-from-a-design-pattern.md`: bands and sections, a section's shape, a landing
page from rich-text sections, the Markdown it takes, theme styles for rich text, drafts and publishing, and looking
at the page (section map: `docs_read dms/docs/pages.md`). What an agent writes is what the
page editor writes, so an author keeps editing the page there.

## Writing a design system

Read `docs_read dms/docs/design-systems.md`: the direction first (shown to the user before anything is made),
`design_create`, the tokens a theme is made from, fonts as uploaded files, Tailwind from `/_app/_dms/tailwind.js`,
looking at each page with `page_screenshot` and revising, and the review loop with the user.

## Getting files in

Read `docs_read dms/docs/files-in.md`: `upload_link` for the user's own files (a page on the site they open signed
in), `file_import` for an https file or a Google Font (fetched by the server, private addresses refused),
`file_copy` between the design system and a theme draft, and what SVG is allowed.
