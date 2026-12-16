# Themes from a chat agent: remote MCP, design systems in `static_app`, themes published as plugins

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) · **Status:** doing (P1–P7 done 2026-12-14; follow-ups listed) · **Created by:** amuro@albany.edu · **Edited by:** amuro@albany.edu

## Goal

Someone using an ordinary chat agent (Claude.ai, ChatGPT, Gemini) in a browser, with no local disk and no build
tools, can:

1. connect the agent to a DMS server and sign in;
2. have it write a design system and review it in the browser;
3. have it turn that into a theme, **published as a plugin release** rather than saved as a theme row;
4. install that theme on a site and use it for a pages pattern, with full CSS for signed-out visitors.

Owner's direction (2026-12-14): "I want the agent to be able to build the theme without touching the local drive
and build it directly into the static html pattern… users who use regular chat agents like claude, Gemini and chat
gpt to be able to do it directly in the browser / app… Ideally instead of writing the theme to the db they write it
to a plugin that gets published."

Companion docs: the how-to guide "Build a DMS site with your agent" and "What it takes to make the
site-design-theme-page guide real" (Claude Docs artifacts, 2026-12-14).

## What already exists

| Piece | Where |
|---|---|
| Files stored as rows, written over the API | `static_app` pattern (`static-app-pattern.md`) |
| Agent sign-in by browser approval, revocable session tokens | `dms-server/src/auth/handlers/device.js`, `patterns/auth/pages/authDevice.jsx` |
| MCP tools (stdio only) | `packages/dms-mcp/` (`dms-mcp-server.md`) |
| Plugin release format (`index.json` + files, `entries.classes`), install by URL, store, per-site activation | `dms-server/src/plugins/` (`dms-plugin-system.md`) |
| Per-site CSS compiled by the server from theme rows, content rows and plugin `classes.txt` | `dms-server/src/css/siteCss.js` (`server-compiled-site-css.md`) |
| The build-time class list that per-site CSS needs | `vite-plugins/dmsCssCandidates.js` **in dms-template only**: the starter doesn't have it |

## Decisions

- **D1. Declarative theme plugins.** A theme plugin published from an agent holds no hand-written JavaScript: theme
  JSON, fonts and images. The server validates it, generates the client entry from the JSON (`JSON.stringify`, never
  string concatenation of user text into code), writes `classes.txt` and the release `index.json` itself. No bundler.
  With no code in it, a stranger can publish one without a trust tier. Themes with custom components stay with
  `dms plugin build` and trusted publishers.
- **D2. Server-built releases are trusted by origin.** The server built the release from data, so it goes straight
  into the local plugin store; no download, no signature fetch. Shipping releases to *other* servers (hub-signed
  releases) is out of scope here.
- **D3. Versions are immutable.** Each publish is a new version; a site keeps the version it was switched to until it
  is switched again (the existing store rule).
- **D4. Drafts are rows.** A theme draft is stored like `static_app` files, so the agent writes it over the API with
  no disk, and the same write rules apply.
- **D5. The remote MCP server is the same tools over a different transport.** Streamable HTTP at `/mcp` on
  dms-server, OAuth 2.1 sign-in (authorization-server metadata, dynamic client registration, PKCE), with the existing
  device-approval page reused as the consent screen. The access token is an ordinary DMS session token.
- **D6. Design systems live in a `static_app`.** The content origin serves a pinned copy of Tailwind's browser
  runtime beside `bridge.js`, so design-system pages work under the content origin's security policy; fonts are
  uploaded as files.

## Phases

- [x] **P1. Per-site CSS for any app.** Move the class-list Vite plugin into `@availabs/dms`'s Vite preset (MIT) so a
  starter app writes `.dms/css-candidates.json` and gets server-compiled CSS. dms-template keeps working (its own copy
  may stay or switch to the library's). Check: a theme row's new class gets CSS for a signed-out visitor in a fresh
  starter app.
  - DONE 2026-12-14. `packages/dms/vite-css.js` (the plugin, generalized: `input`, `themes`, `themesDir`,
    `wrapTheme`, `plugins`, `apiHost`, `buildDir`), `vite.js` (`dms({ css })` returns `[preset, dmsCssCandidates]`;
    `css: false` turns it off; `dmsCssCandidates` also exported), `package.json` `files`. dms-template's
    `vite-plugins/dmsCssCandidates.js` is now a wrapper calling the library's with its own folders and `withLegacyUi`.
    Starter: `src/index.css` `@source "../.dms-build/theme-classes.txt"`, `.dms-build` in its gitignore.
    dms-server `index.js`: the manifest path uses `DMS_APP_ROOT` (it used the repo layout, five folders above
    `src/`, which in an npm-installed app is the app's parent folder, so a starter never found its manifest).
  - How the page gets its sheet: the build writes `<link rel="stylesheet" data-dms-site-css
    href="<api>/_dms/css/site/<app>/<type>.css">` (app/type from `VITE_DMS_*`; the starter's `.env` has them;
    no API host in the starter, so the href is relative); dms-server's SSR (`getSiteCss` → middleware) swaps it for the
    hashed `/_dms/css/<app>/<type>/<hash>.css`; a statically served build keeps the by-name link.
  - Checks: dms-template `vite build` before and after into scratch folders: `css-candidates.json` identical
    (3219 core, 31 themes, every theme's list equal), `theme-classes.txt` byte-identical, same link tag. Fresh
    starter from `npm pack` tarballs, production build + `dms-server` on 4900: the manifest is written (2111 core);
    a theme row written with `dms raw create` (classes `bg-[#0a7b3e] text-[13.37px]`), added to the site's
    `theme_refs` and selected on the page pattern; a signed-out request of `/` then links a new hashed sheet holding
    both rules; in headless Chrome, signed out, the linked sheet styles an element with those classes (computed
    `rgb(10, 123, 62)`, `13.37px`) and no in-browser compiler is on the page. Starter dev mode still starts
    (themes evaluated, in-browser compiler in the head).
- [x] **P2. Design systems in `static_app`.** Tailwind runtime on the content origin (`/_app/_dms/tailwind.js`),
  font files allowed, a `design_create` MCP tool that makes a design-system app from a small template, guide
  `packages/dms/docs/design-systems.md`.
  - DONE 2026-12-14. `@tailwindcss/browser` pinned `4.3.5` in dms-server's dependencies (the package that serves
    it); content origin `GET /_app/_dms/tailwind.js` (`app_content/index.js`): `Cache-Control: public,
    max-age=86400`, ETag `"tailwindcss-browser-<version>"` (304), `X-Tailwind-Version`, the same CSP. Fonts needed no
    fix: woff/woff2/ttf/otf already map to `font/*` on write and on serve, and `font-src 'self'` covers the app's own
    files. MCP: `design_create { name, base_url }` (`dms-mcp/src/server.js`), `createDesignSystem` in `site.js`, the
    starter files in `src/design_starter.js` (one `index.html`: tokens in `<style type="text/tailwindcss"
    id="dms-tokens">` `@theme`, colors / type scale / spacing / shape, samples of buttons, input, card, pills, table).
    Guide `packages/dms/docs/design-systems.md` (the token contract table, more than one page via `tokens.js`, fonts,
    review); linked from `static-apps.md` and the dms-mcp README.
  - Token names the theme step can rely on: `--color-{primary,primary-hover,on-primary,accent,surface,surface-alt,
    ink,ink-muted,line,success,warning,danger}`, `--font-{display,body,mono}`, `--text-{display,h1,h2,h3,body,small,
    caption}` (+ `--line-height`), `--spacing`, `--radius-{control,card}`, `--shadow-card`. The block is read from
    `index.html`'s `#dms-tokens`, or from `tokens.js` when a multi-page system moved it there.
  - Checks: `test-app-content.js` 22/22 (new: tailwind.js pinned/cached/304/CSP; a base64 woff2 row served as
    `font/woff2`). Fresh starter, MCP server over stdio with the SDK `Client`, device sign-in approved in headless
    Chrome: `design_create` → `page_url` `/design`, `content_url` on the content origin; a woff2 uploaded base64;
    `index.html` edited to declare it and name it in `--font-display`; `static_app_check` ok with no problems or
    warnings. In Chrome: `.bg-primary` `rgb(31, 78, 121)`, `rounded-control` 6px, `.bg-accent` `rgb(224, 165, 38)`,
    `text-display` 48px, the font `loaded` and used by the h1; a second page sharing the tokens through `tokens.js`
    styled the same; no CSP messages, no failed requests; the site page `/design` frames it styled. 15/15
    (scratch `themes_p12/scripts/e2e.mjs`).
- [x] **P3. Theme drafts and the declarative release builder.** Draft storage (rows), validation (theme shape, class
  strings, font and image files, size caps), building a release into the plugin store, publishing a version,
  switching a site to it. Server routes, judged like the existing `/_dms/plugins` routes.
  - DONE 2026-12-14. **Drafts** are rows `{site}|theme_draft` under the site row (`data.parent_id`), data
    `{ name, theme, files: { "<path>": { content (base64), size, sha256 } } }`. The rule, in the site format
    (`admin.format.js themeDraftFormat`, and the built-in copy in `routes/auth/rules.js`):
    `{ owner: 'site', ops: { read: ['manage-themes'], '*': ['manage-themes'] } }`. Themes are a site verb (ownership
    rule 3), and drafts are read-protected because a preview is judged by that read. A write check
    (`registerWriteCheck('theme_draft')`, `plugins/themeRelease.js draftWriteCheck`) refuses a draft with problems, and
    a second draft of the same name.
  - **Check** (`checkDraft`): name `^[a-z][a-z0-9_]{1,47}$`. It refuses:
    - `<`, `javascript:` / `vbscript:` / non-image `data:` URLs, and `expression(`;
    - `__proto__` / `constructor` / `prototype` keys;
    - strings over 8,000 characters, nesting over 24, a theme over 1 MB;
    - files outside woff2/woff/ttf/otf/png/jpg/gif/webp/avif, judged by their magic bytes (no SVG);
    - over 1 MB a file, 40 files or 4 MB in all;
    - font stylesheets anywhere but fonts.googleapis.com / fonts.bunny.net, faces anywhere but a draft file,
      fonts.gstatic.com or fonts.bunny.net, and `tailwind` font blocks (literal values instead).

    A `./` reference to a missing file is a warning on a draft and a problem at publish.
  - **Builder** (`buildRelease`): `theme.mjs`, one fixed template whose only inputs are four
    JSON.stringify literals (with `<`, `>`, U+2028/9 escaped); `./` references resolve to the release's `files/`
    (a path on the page's own origin, the API host's URL otherwise, and the served path in the server render).
    Also writes `theme.json`, `classes.txt` (every class) and `index.json` with each file's size and sha512, checked
    by `validateManifest`, plus `declarative: 'theme'`.
  - **Publish** (`publishDraft`): a temp folder renamed into the store, never over an existing version (409). The
    marker records `builtFrom { kind: 'theme_draft', app, draftId }` and who built it. The name belongs to the site
    that first built it: a name another site or a URL install owns is refused. Versions 1.0.0, then a minor bump.
    The new version becomes current but is not followed (`followCurrent` not called), so sites keep their version
    (D3). It is recorded on the hub's `plugin` row when the server has one (non-fatal).
  - **Routes** (`plugins/themeRoutes.js`):
    - `GET /_dms/themes/:app/drafts/:id/check`
    - `POST /_dms/themes/:app/drafts/:id/publish`
    - `GET /_dms/themes/:app/releases`

    All need `manage-themes` on the app's site row, whatever `DMS_AUTH_MODE` says.
    **Who publishes: `manage-themes`, not the hub's `install-plugins`**: the release has no code (D1), and themes are
    a site verb. Switching stays on the existing path, `POST /_dms/apps/:app/plugins/set` (`activate-plugins`). The
    URL installer is unchanged (an unsigned remote release is still refused).
  - Fixed on the way:
    - Starter apps never resolved plugin themes for a plain theme map: `resolveThemes`; the starter's
      `main.jsx` loads the site's plugins and their themes before hydrating, `App.jsx` takes a loader.
    - The server render loaded one version of a plugin per process, so a switch needed a restart. A plugin of
      themes only now switches in place (`plugins/load.js`, `registerPlugin(def, { replaceThemes })`).
    - A version switch never reached the server render or the per-site CSS: `activations.setActivation` wrote
      through its own controller, which sent no change notices (now wired to the server's), and the render's
      `ROUTE_KINDS` didn't count `plugin_activation` (`render/ssr2/dataVersions.js`). Pre-existing, so it also
      affected wcdb and every installed plugin.
- [x] **P4. MCP theme tools.** `theme_draft_write`, `theme_draft_read`, `theme_check`, `theme_preview`,
  `theme_publish`, `site_use_theme` (install on the site and select it on a pattern). Guide
  `packages/dms/docs/themes.md`.
  - DONE 2026-12-14. `dms-mcp/src/themes.js`, registered in `server.js` with `tool(...)` (in remote mode too).
    - `theme_draft_write` writes the row over `/graph` and returns `publish_blockers` and `warnings`; a refused
      draft reads "Refused by the server: <reason>".
    - `theme_check` and `theme_publish` call the routes above.
    - `site_use_theme` (latest version unless given) calls `plugins/set`, then sets the pattern's
      `theme.selectedTheme`. That needs `activate-plugins` and the pattern's edit.
  - **Preview:** `theme_preview` gives `<page>?theme_preview=<draft id>&theme_preview_pattern=<pattern id>`. The
    browser (`render/spa/utils/index.js resolveThemePreview`) reads the draft as the signed-in user: only a holder
    of `manage-themes` gets it, and for anyone else the link shows the site as it is. Its classes are in the site
    sheet already (siteCss scans every row). Not shown before publishing: the draft's own `./` files.
  - Docs: `packages/dms/docs/themes.md` (in `docs_list`), dms-mcp README rows, `documentation/extension-points.md`
    (theme plugin from a draft; the `theme_draft` write check). No new environment variables.
  - Checks:
    - `test-theme-release.js` 22/22: a hostile theme with `</script>`, `${}`, backticks, U+2028/9 and `*/` is
      imported and gives the theme back, running nothing, and its entry text differs only in the data lines.
    - `test-theme-drafts.js` 8/8 (enforce, through `/graph`).
    - `test-site-css.js` section 8: classes.txt of the pinned version in the sheet, the switched version's after
      the switch.
    - `pluginLoad.test.js` (switch in place), `ssrDataVersions.test.js`.
    - End to end, 34/34: a fresh starter from `npm pack` tarballs (scratch `themes_p34/`, production build, port
      4910), the SDK's stdio `Client`, sign-in by device flow approved in headless Chrome.
      - Refusals: signed out, markup, SVG.
      - Drafting: draft with publish blockers, files added, read, list, check ok.
      - Preview: the admin sees `bg-[#0b3d5c]` as `rgb(11, 61, 92)`; signed out, nothing.
      - Reader: can't read or write drafts, `site_use_theme` refused.
      - Publish and use: publish 1.0.0, `site_use_theme`. A signed-out visitor sees the class styled; the server
        HTML carries it, the site sheet has it, the logo points at the release file.
      - Version 1.1.0: published; the site still shows 1.0.0; re-publishing 1.0.0 is refused. Switched: 1.1.0
        shows, in the server render too, with no restart. No console errors (the only 404 is `/favicon.ico`).
- [x] **P4b. MCP page tools** (found missing 2026-12-14, before P6). An agent with only the MCP connector makes a
  pages pattern and a landing page from standard sections, which an author keeps editing in the page editor.
  Guide `packages/dms/docs/pages.md`.
  - DONE 2026-12-14. `dms-mcp/src/pages.js`, registered in `server.js` with `tool(...)` (remote too):
    - `pattern_create { name, base_url?, theme? }`: the admin's Add pattern (`patternList.jsx addNewValue`) over
      the API: `{ pattern_type: 'page', name, base_url }` stamped with `stampPatternRow` (vocabulary, childRefs,
      rules, `defaultGrants` → `public: view-page`), created as `{site}|{slug}:pattern`, appended to the site's
      `patterns` (the row is deleted if that edit is refused). Refuses a taken slug or base_url. `theme`: a theme
      published from this site goes through `useTheme` (activation + `selectedTheme`); any other name is only
      selected, with a note.
    - `section_types { pattern? }`: rich text only (Markdown content, `style` = a name from the theme's
      `lexical.styles`). Card, Spreadsheet, Graph and Filter are left out: they need a dataset (said in the answer
      and the guide).
    - `page_create { pattern, title, slug?, index?, parent? }`: as the editor's `newPage` (draft, slug from the
      title by the editor's `toSnakeCase`, index = siblings' highest + 1; the pattern's first page gets 0 = its
      home), with the `draft_section_groups` the editor's backfill gives (`default` + `sidebar`, the theme's
      `pages.sectionGroup.defaultStyle` or `content`).
    - `section_add { page, content, style?, position?, type? }`, `section_update { section, content?, style? }`,
      `section_remove { section }`: a `lexical` section as the editor stores it (`trackingId`, `group: default`,
      `is_draft`, `parent_id` = the page, `element-data` = `{ bgColor, isCard: style, showToolbar, text }`), in
      `draft_sections`, the live-edit room synced. Update/remove only touch sections on a page's draft (a
      published copy is refused with the reason).
    - `page_read`, `page_publish` (the editor's Publish), `page_url` (`url`, `edit_url`, `home_url` for index 0;
      on `publicHost || host`).
  - Reuse: the writes are the CLI's, refactored into functions that return instead of printing:
    `createPageRow`, `publishPageRow` (`commands/page.js`), `createSectionRow` (with `position`),
    `removeSectionRow` (`commands/section.js`). `publishPageRow` now drops `is_draft` and sets `parent_id` on the
    copies, as the editor's publish does (the CLI copied them verbatim).
  - Markdown: `packages/dms/src/ui/components/lexical/markdownToLexical.js` (MIT, Node-safe). The library had
    a Markdown path only inside the editor (`MarkdownTransformers`, TSX nodes Node can't load), so this runs
    Lexical headless with the stock transformers plus stand-ins for the editor's `image` and `horizontalrule`
    nodes that serialize to the same JSON. Two-space nested lists are re-indented for Lexical; links and image
    sources other than http(s), site paths, `mailto:`, `tel:`, `#` become text; HTML stays text.
    `lexicalToMarkdown` (a JSON walk, reads editor-only nodes too) backs `page_read`.
  - The stamp outside the browser: `packages/dms/scripts/format-entries.mjs` (split out of `emit-formats.mjs`,
    which now imports it; exported from the package): `builtInEntries`, `extraEntries`, `stampPatternRow`. A new
    `declarations.test.js` case checks its stamp equals the registry's for page and static_app rows.
  - Fixed on the way: a starter's production build had no `/images/icons/*.svg`, so the rich-text toolbar
    404'd 20+ times when an author edited a section (the per-site CSS keeps `url(/images/icons/…)`; the Vite
    alias only covers CSS Vite compiles). The preset (`packages/dms/vite.js`) now copies the editor's icons into
    the client build (an app's own `public/images/icons/` file wins).
  - Docs: `packages/dms/docs/pages.md` (in `docs_list`; steps, a landing page, what rich text takes, styles and
    the index-1 `Dark` gotcha, drafts vs published, who may), linked from `themes.md`; dms-mcp README rows and
    "Building pages"; `documentation/pattern-registry.md` (format-entries); dms-cli README (publish copies). No
    new environment variables or extension points.
  - Checks:
    - End to end over the remote `/mcp`, 51/51 (`themes_p4b/scripts/e2e.mjs`, log `e2e.log`, screenshots
      `landing.png`, `editor.png`): a fresh starter from `npm pack` tarballs, production build, `dms-server --port
      4940`, the SDK's `StreamableHTTPClientTransport` + OAuth, consent approved in headless Chrome.
      - Theme `harbor` drafted (layout background, a logo file, `lexical.styles` with `hero` at index 2) and
        published 1.0.0; `pattern_create { theme: 'harbor' }` at `/harbor`, switched on and selected. The stored
        row equals the admin's stamp (vocabulary, childRefs, rules, `public: view-page`) and is on the site's list.
      - `section_types` lists `hero`. `page_create` makes the home page (index 0, draft). Four `section_add`
        (hero in `hero`, intro with an image by site path, features with a nested list, call to action with
        links); a bad style, an unoffered type refused; an extra section at position 0 then `section_remove`d;
        `section_update`; `page_read` gives it all back as Markdown, the `javascript:` link gone.
      - Before publishing a signed-out visitor sees none of it. `page_publish` (4 sections). Signed out, at
        `/harbor/welcome` and `/harbor`: hero h1 61px `rgb(11, 61, 92)`, lede 23px, h2 30px, layout background
        `rgb(244, 239, 230)`, list, nested item, link, image loaded; no console errors or failed requests; the
        server render carries the text.
      - Signed in as the admin: the page editor shows the sections; one opens in edit mode, typing works, Save
        stores the author's text in the agent's section (`page_read`), the page shows unpublished changes; no
        console errors or failed requests.
      - A reader is refused each of `pattern_create`, `page_create`, `section_add`, `section_update`,
        `section_remove`, `page_publish` ("Refused by the server: Not authorized: missing create-page; …"), and
        the page is unchanged.
    - stdio: the same app's `npx dms-mcp` lists 34 tools; `page_create`, `section_add`, `page_read`,
      `section_types` answer (`themes_p4b/stdio.log`).
    - `markdownToLexical.test.js` 8/8; `declarations.test.js` 11/11 (the stamp case new).
- [x] **P5. Remote MCP.** `/mcp` on dms-server with OAuth 2.1, the consent page, tokens revocable like other sessions.
  Check with the MCP SDK's own client and the OAuth flow driven in a headless browser.
  - DONE 2026-12-14. dms-mcp: `createDmsMcpServer({ getConfig, remote })` (the `tool()` wrapper reads `getConfig()`;
    remote mode skips `dms_login`, `dms_login_status`, `dms_logout` and `static_app_push_dir`, registered through
    `local.registerTool`, a no-op remotely); `src/http.js` `handleMcpHttp(req, res, { config })`: stateless
    Streamable HTTP, JSON answers, one server per POST. `config.publicHost` is the address the user reaches
    (`site.js appUrls`, `dms_whoami`, `site_tree`; `themes.js` already used it); `config.host` the API on the same
    machine. dms-server: `src/auth/oauth.js` (the authorization server, CJS, no SDK code), `src/mcp/index.js`
    (the routes and the `/mcp` mount, before the hosted sites), `auth/routes/oauth.routes.js` (consent calls),
    `createUserToken(..., expiresIn)`. Auth DB: `oauth_clients`, `oauth_codes`, `oauth_refresh_tokens` in
    `auth_tables*.sql` and `migrate_auth_core*.sql`. Consent page: `authDevice.jsx` answers `?request=<id>`
    ("Connect an app": "*client* wants to work on *site* as *email*. It returns to *host*.", Approve / Deny).
  - Decisions. **URL shape:** the connector URL names the site: `/mcp` (the server's own `DMS_APP`/`DMS_TYPE`),
    `/mcp/<app>`, `/mcp/<app>/<type>`; one protected-resource metadata document per URL; one issuer, the server's
    public origin (`DMS_PUBLIC_URL` or the request's). The client's `resource` says which site; none means the
    server's own. A token for one app is refused at another's URL. **Consent** is the site's own auth page
    (`<public URL>/auth/device?request=`, or `DMS_OAUTH_CONSENT_URL`), so the user approves where they are signed
    in. **Dependency direction:** dms-server does not depend on dms-mcp; it imports it when resolvable (the app's
    install via `DMS_APP_ROOT`, its own, or the sibling package in this repo when that has its `node_modules`) and
    otherwise every OAuth/MCP path falls through. The starter now lists `@availabs/dms-mcp` in `dependencies` (was
    dev), so `npm start` installs keep `/mcp`. dms-template's server (the hub) gets `/mcp` only where
    `packages/dms-mcp` has had `npm install`. **Tokens:** access token = an ordinary session token for the site's
    project, 1 hour (`DMS_OAUTH_ACCESS_TTL_S`); refresh token 30 days (`DMS_OAUTH_REFRESH_TTL_S`), stored hashed,
    replaced at each use; both die with `session_version`; `/mcp` checks the token fresh on every call (no cache).
    Codes are single use (2 min), reuse revokes the refresh tokens of that grant. **Clients:** dynamic registration
    (public or `client_secret_post/basic`) and client ID metadata documents (https URL, 5 s, 64 KB, no redirects,
    never a private address). Redirect URIs exact match, https or loopback http. PKCE S256 only. Tokens only from
    the `Authorization` header (a `?access_token=` is a 400). `/mcp` refuses a browser `Origin` that is not the
    server's own or in `DMS_MCP_ALLOWED_ORIGINS` (default claude.ai, chatgpt.com). Rate limits per IP, in memory:
    register 20/h, authorize 100/15 min, token 120/15 min. Env vars in `documentation/dms-server-env.md` ("Remote
    MCP and its OAuth sign-in"); how to add the connector in Claude.ai and ChatGPT in the dms-mcp README (untested
    in those apps).
  - Checks. `tests/test-oauth.js` 26/26 (in `npm test`): metadata, registration rules and limit, authorize →
    consent → code → tokens, consent for another project refused, deny, exact redirect URI, PKCE required and
    S256 only, wrong verifier, code reuse (and its refresh token revoked), code bound to client/redirect/resource,
    expired code, foreign or unknown resource, the bare `/mcp` site, confidential clients, refresh rotation and
    revocation, sign-out-everywhere killing access and refresh tokens (also between approval and exchange),
    metadata documents (good, wrong client_id, secret asked, private address never fetched); over HTTP: 401 with
    `WWW-Authenticate: Bearer resource_metadata=…`, `invalid_token`, query token 400, foreign origin 403, CORS
    preflight, register 201, the remote tool list, GET 405. The schema is loaded as `runSchemaScript` does (comments
    kept): a `;` in a comment had broken auth init on a fresh database, caught by the starter run. End to end on a
    fresh starter from `npm pack` tarballs (scratch `themes_p5/`, production build, `dms-server --port 4920`), the
    MCP SDK's `Client` + `StreamableHTTPClientTransport` with an `OAuthClientProvider`, connector URL
    `http://127.0.0.1:4920/mcp`: 401 + metadata → registration → `/oauth/authorize` → consent page in headless
    Chrome (sent to sign in first, then the request shown, Approve) → code at the loopback redirect → tokens; tools
    listed (no stdio-only tools; P2's `design_create` there); `dms_whoami`, `site_tree`, `static_app_create`, two
    `static_app_write_file`, `static_app_list_files`, `static_app_url` (public page URL; the content origin serves
    the file); refresh grant rotates; `/mcp/p5_app/site` accepts the token, `/mcp/other_app` 401; after
    `POST /sessions/revoke` `/mcp` answers 401 `invalid_token`, the refresh token is refused, the SDK client's call
    fails. 16/16 (`themes_p5/scripts/e2e.mjs`, log `e2e.log`, screenshot `consent.png`). stdio unchanged: the same
    starter's `npx dms-mcp` lists all 19 tools with `dms_login` and `static_app_push_dir`, `dms_whoami` and
    `site_tree` answer (`themes_p5/stdio.log`).
  - Not tested: the Claude.ai and ChatGPT apps themselves (no accounts here; they need the server on public https);
    a Postgres auth database (the migration is written for it; the drift test checks it statically); several server
    processes behind one address (the state is in the auth DB, but the rate limits are per process).
- [x] **P6. End to end.** Done 2026-12-14. A fresh starter (`create-dms-app` from `npm pack` tarballs of the
  combined tree, production build, port 4950) and a fresh `claude -p --model sonnet` whose only tools were the remote
  connector (`/mcp` with a bearer token from the OAuth flow, consent approved in headless Chrome), given a plain bakery
  brief (scratch `themes_p6/agent/brief.txt`). 27 calls in about 65 s, one refusal (a pattern name taken by its own
  design system), which it recovered from. It read the three guides, ran `design_create`, rewrote `index.html`,
  `static_app_check`, `theme_draft_write`/`theme_check`/`theme_publish`, `pattern_create` with the theme,
  `page_create`, four `section_add` (hero style on the first), `page_publish`, `theme_preview`, and answered with the
  three links and what it could not check. Signed out in headless Chrome: `/bakery` 200, the server HTML carries the
  text, h1 64px serif `rgb(58, 35, 21)`, cream background `rgb(251, 243, 228)`; the design system renders in its frame
  (screenshots `themes_p6/landing.png`, `themes_p6/design.png`).
  Found:
  - The theme reached the page content but the site chrome (side nav, "Admin" title) stayed the library default.
  - The design system is public by default (the `static_app` starting grant), so visitors can open `/design`.
  - Design-system pages can't use Google Fonts (content-origin CSP) though themes may; the agent fell back to a system
    serif stack and said so.
  - The library's default logo requests `/themes/tessera/tessera-mark-v6.svg`, which a starter doesn't have (404).
- [x] **P7. Docs.** Done 2026-12-14. The how-to guide (claude.ai/artifact/9pKPcgFpV4qKgU1VrJCXCU) now follows the
  tools as built: a chat-app connector at `/mcp`, `design_create`, the `theme_*` tools, `pattern_create` and the page
  tools. The companion doc (claude.ai/artifact/2qTmFPXzv4w1oW7nDU5umH) now says which steps work, what P6 found, and
  the work left.

## Follow-ups (from P6 and the agents' reports)

1. Hub sign-up for Step 1 (Stage 6).
2. Try the connector in Claude and ChatGPT; find out whether Gemini takes custom connectors.
3. `/mcp` on the hub: install `@availabs/dms-mcp` where dms-server runs.
4. Let a theme style the site frame (navigation, layout): guide + `theme_check`.
5. Google Fonts on the content origin, or served by the server.
6. A private-by-default option for design systems.
7. No default logo, or a neutral one in the package (the Tessera mark 404s in starters).
8. A draft's own files in the preview.
9. Refused draft writes answer 403, not 500.
10. Two sites pinned to different versions of one theme in one server render.
11. Data sections (Card, Spreadsheet) from the agent.
12. Postgres runs of the OAuth tables and theme drafts.

## Out of scope

- Hub-signed releases installed on other servers.
- Theme plugins with JavaScript components from untrusted publishers.
- Testing in the ChatGPT and Gemini apps themselves (no accounts here); P5 is checked against the MCP spec and SDK.

## Progress log

- 2026-12-14: plan written.
- 2026-12-14: P1 and P2 done (details under each phase). dms-template's manifest unchanged by the move; tests:
  dms-server `test-app-content` 22/22, `test-site-css` 37/37, `test-launcher` 11/11; create-dms-app ok; dms client
  vitest 20 failed / 1173 passed (the 20 known).
- 2026-12-14: P5 done (details under the phase). dms-server `npm test` passes in full (rc 0, no failures; `test-oauth`
  26/26); create-dms-app `test.js` ok; P5 end to end 16/16 and the stdio smoke on a fresh starter.
- 2026-12-14: P3 and P4 done (details under each phase). dms-server `npm test` passes in full (rc 0); dms client vitest
  20 failed / 1173 passed (the 20 known); end to end 34/34 (`themes_p34/scripts/e2e.mjs`).
- 2026-12-14: P4b done (details under the phase). End to end over the remote `/mcp` 51/51 and the stdio smoke
  (`themes_p4b/`); dms-server `npm test` passes in full (rc 0); dms-cli `npm test` 42/42; dms client vitest 20 failed /
  1182 passed (the same 20 known files and counts).
- 2026-12-14: P6 done: a fresh agent over the remote connector built the bakery design system, theme and landing page
  (`themes_p6/`). Four gaps logged under P6.
- 2026-12-14: P7 done: both companion docs brought up to date; follow-ups listed.
