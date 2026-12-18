# Agent design systems: the full method through the connector

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) · **Status:** done · **Created by:** amuro@albany.edu · **Edited by:** amuro@albany.edu

Follows [agent-themes-from-chat.md](./agent-themes-from-chat.md), whose test showed the gap.

## Goal

An agent with only the DMS connector (no repo, no disk) produces a design system to the same standard as the lab's
own method, and a theme that follows it, including the site chrome. The test is the bakery brief rerun by a fresh
agent: a multi-page design system that meets the done criteria, and a site whose navigation, layout and sections
all wear the brand.

## Why

The bakery run (2026-12-14, `scratchpad/themes_p6`) made one `index.html`, then wrote a theme straight from its
tokens. The agent did what the shipped docs said:

| | Lab skill | Shipped to agents |
|---|---|---|
| Design method | `skills/designing-a-dms-design-system.md`, 1,597 lines | `packages/dms/docs/design-systems.md`, 135 lines |
| Pages | five (`theme`, `layouts`, `grid`, `components`, `patterns`) plus `pages/` examples | one; more optional |
| Navigation | one shared `ds-nav.js`, every link checked | none |
| Coverage | every UI primitive, both navs with active sub-levels, Layout/LayoutGroup variants, the grid | a few controls |
| Done criteria | 12 | none |
| Theme step | `skills/translating-design-system-to-dms-theme.md`, 2,195 lines | `packages/dms/docs/themes.md`, 124 lines |

Result: side navigation and site title in the default look, sections in one column with no grid.

## The design system's files (the contract between the docs, the scaffold and the check)

A static app, laid out like the lab skill's deliverable:

```
index.html                  # overview: brand summary, links to every page (the static app's entry)
README.md                   # brief, what the theme is and isn't designed for, which pages prove it
tokens.js                   # the ONE @theme block (<style type="text/tailwindcss" id="dms-tokens">)
_shared.css                 # @font-face and rules Tailwind can't express
ds-nav.js                   # the ONE navigation widget; every page loads it
design-system/theme.html    # color, type, icons, spacing tokens
design-system/layouts.html  # Layout + LayoutGroup variants, wrapper-class table, section widths
design-system/grid.html     # the section column grid (gridSize, sizes)
design-system/components.html # every UI primitive, brand-skinned
design-system/patterns.html # composed patterns
pages/<name>.html           # one or more example pages on the grid
fonts/*.woff2               # optional
```

Every page loads `tokens.js`, then `/_app/_dms/tailwind.js`, then `ds-nav.js`.

## Phases

- [x] **P1. The design method as package docs.** Port `designing-a-dms-design-system.md` into
  `packages/dms/docs/design-system/` as several short docs, one per step, read in order from an index.
  - No dms-template paths. Where the skill points at `src/ui/`, give the primitive's name, what it draws and its
    theme keys in the doc itself.
  - Keep: the five pages, the shared nav, pages as documentation, the grid, Layout and LayoutGroup variants, both
    navs with an active sub-level, "every primitive skinned", the 12 done criteria (adapted).
  - Adapt to a static app: the file contract above, the content origin's Tailwind, fonts as app files.
  - `design-systems.md` becomes the short entry that points into it.
  - Done 2026-12-15: `docs/design-system/` = `index.md` (reading order, contract, steps) + `hierarchy.md`,
    `files.md`, `navigation.md`, `theme_page.md`, `layouts_page.md`, `grid_page.md`, `components_page.md`,
    `patterns_page.md`, `done.md` (each 50–172 lines). Static-app adaptations: content-origin Tailwind,
    fonts as app files in `_shared.css`, icons limited to the library's registry names (a JSON theme can't add
    icons). **Markers for `design_check`** are defined in `files.md`: `data-layout`, `data-layout-group`,
    `data-section-grid`, `data-section` + `data-size`, `data-primitive="<theme key>"`, `data-level`,
    `data-active`, `data-indicator`; `ds-nav.js` marks the current link `aria-current="page"` and declares
    `SECTIONS` (`dir`, `pages: [{f, t}]`). The ds-nav reference script was run against stubbed paths for all 8
    contract pages: every href resolves, exactly one active. Done criteria are 14 (the skill's 12 adapted, plus
    contract files / script order / token-only split out), each marked M (design_check) or R (review).
    Dropped: the per-section footer link block, Play-CDN/Google-Fonts rules, `icons-audit`/`icons-sync` scripts,
    `index.css.additions`, the annotation overlay, the typeset role+size naming (`displayXL`) in favor of
    `--text-<role>` tokens.
- [x] **P2. The translation method as package docs.** Port `translating-design-system-to-dms-theme.md` into
  `packages/dms/docs/theme/` the same way: which design page feeds which theme keys, the key reference for each
  primitive, layout/nav/sectionArray, what to check. `themes.md` becomes the entry.
  - Done 2026-12-15: `docs/theme/` = `index.md` (shape, merge rules, design page → keys table) +
    `tokens_to_classes.md`, `layout.md`, `navigation.md`, `primitives.md`, `text.md`, `checking.md`. Every key
    checked against the built default theme (`ui/defaultTheme.js` + `pages.sectionArray`, bundled and dumped).
    `themes.md` and `design-systems.md` are now short entries into the folders. Found while porting: the old
    `themes.md` example and dms-mcp's `theme_draft_write` description used `topNav` (the component reads
    `topnav`), which alone leaves the TopNav at the default. Skill keys that no longer match src/ui are listed in
    the progress log.
- [x] **P3. `design_create` scaffolds the full set.** Every file in the contract, each page shaped as a real DMS
  page, every primitive already present in a neutral style, so the agent restyles rather than invents. One example
  page in `pages/`.
  - `packages/dms-mcp/src/design_starter/` (`design_starter.js` re-exports it): `spec.js` (contract, markers,
    primitive list, grid 12 / sizes 12 9 8 6 4 3), `chrome.js` (page shell: tokens.js → tailwind.js → (bridge on
    index only) → ds-nav.js last; Layout > LayoutGroup > `data-section-grid` > `data-section data-size`),
    `pages.js` (index, theme, layouts, grid, patterns, `pages/home.html`), `components.js` (27 required primitives
    by theme key plus nestable, fileInput, colorPicker, themeToggle, Popup), `ds_nav.js` (one `SECTIONS` list;
    fills `data-ds-nav` topnav / sidenav / counter / footer slots with token classes and `data-active`; the
    floating panel's link is the one `aria-current="page"`).
  - Markers match `docs/design-system/files.md`: `data-primitive="<theme key>"`, nav demos `data-level` /
    `data-active` / `data-indicator`, no `aria-current` in page markup. Added for the check: `data-layout-variant`,
    `data-group-variant`, `data-wrapper-table`, `data-section-width` (layouts.html), `data-grid data-grid-size
    data-grid-spans` (grid.html).
  - `design_create` keeps its input and output (name, base_url → page_url, content_url, files: the 12 paths).
- [x] **P4. `design_check`.** Mechanical done criteria: every contract file exists; every page loads the three
  scripts in order; every nav link resolves and exactly one is active per page; classes use tokens (no arbitrary
  colors); every primitive the theme needs appears in `components.html`; both navs show an active sub-level;
  `pages/` sections sit on the documented grid. Returns pass/fail per criterion with the file and the fix.
  - `packages/dms-mcp/src/design_check.js`, tool `design_check { app }` (server.registerTool: remote too). Ten
    criteria: contract_files, script_order (+ one `@theme`, in tokens.js), navigation (SECTIONS read as data, not
    run: JS-literal parser; every page listed once; no page marks aria-current), links_resolve, token_classes
    (arbitrary colors / fonts / shadows / type sizes, hex, inline style colors, `/05`; arbitrary sizes allowed),
    primitives, nav_levels (scoped to the topnav / sidenav sections), page_shape, layouts, grid (pages/: inside a
    grid, `data-size` from grid.html's spans, matching `col-span`, no own width).
- [x] **P5. `theme_check` follows the design.** Warns when the theme leaves at their defaults the keys a design page
  covers (layout, topnav, sidenav, sectionArray, the primitives in `components.html`), naming each.
  - `themes.js` `designWarnings` + `checkDraft({ name, design? })`: the named static app, else the only one with
    `design-system/components.html`. Warns per key left absent or empty (layout, layoutGroup, pages.sectionArray,
    topnav, sidenav, every `data-primitive` key) and per key the library doesn't read (`topNav`, `sideNav`,
    `layoutgroup`, top-level `sectionArray`). Result gains `design_system { app, keys_left_at_default }`.
  - `theme_draft_write`'s description said `topNav`; now `topnav` (the key TopNav reads).
- [x] **P6. Rerun.** A fresh agent with only the connector gets the bakery brief. Judge its design system against
  the done criteria and against a lab-made design system; screenshot every design page and the live site, signed
  out. Record what it still gets wrong and fix the docs or tools, then run again.
  - Done 2026-12-15, three fresh `claude -p --model sonnet` runs (only the remote `/mcp`, the same brief as
    `themes_p6`), each from a new starter packed from the working tree, production, enforce (scratch
    `design_rerun/`: round 1 on 4960, round 2 `r2/` on 4970, round 3 `r3/` on 4990). Transcripts
    `*/agent/run.jsonl`, checks `*/judge/`, screenshots `shots/r1/`, `r2/shots/`, `r3/shots/`.
  - **Round 1** (33 calls, 0 errors, 88 s): rewrote only `tokens.js` and `pages/home.html`; every other page was the
    scaffold recoloured (`index.html` still said "Replace this with the brief"). `design_check` 10/10 anyway. The
    theme left 27 design keys at the default (`theme_check` warned; it published regardless). The chrome now wore
    the brand (cream TopNav, "Rye & Rise" title, no default SideNav), but the landing page was four full-width
    sections: `section_add` had no way to set a size.
  - **Fixes after round 1:** `design_check` criterion 11 `made_for_brand` (a page byte-identical to the scaffold, or
    a scaffold placeholder left, fails; `grid.html`, `ds-nav.js`, `_shared.css` may stay); `theme_publish` refuses
    while a key the design shows is at the default, unless named in `keep_default` (misnamed keys never pass),
    `theme_check` returns the same as `publish`; `section_add` / `section_update` take `size`, `bg`, `border`,
    `radius` (the section menu's fields, checked against the theme's `pages.sectionArray`), `section_types` lists
    the sizes and backgrounds; docs `done.md`, `design-system/index.md` step 4, `theme/checking.md`, `themes.md`,
    `theme/index.md`, `pages.md` (landing page on the grid).
  - **Round 2** (52 calls, 0 errors, 322 s): every page rewritten for the bakery, 11/11, theme with no key left
    at the default, landing on the grid with cards. Two faults, both from the docs: my `pages.md` example put an
    8-wide intro before three 4s, so the first card sat beside the intro and left a hole; and its `navMobile`
    lacked `lg:hidden`, so the phone menu button showed on the desktop.
  - **Fixes after round 2:** `pages.md` (intro 12; "each row adds up to the grid"), `theme/navigation.md` and
    `theme/checking.md` (`navMobile` must hide itself on wide screens).
  - **Round 3** (56 calls, 1 error, 364 s; the error was the agent asking `static_app_read_file` for its own
    harness's offloaded tool-result path, not a DMS fault): `design_check` 11/11, `theme_check` 0 problems,
    0 warnings, `keys_left_at_default: []`, theme 27 KB covering 32 keys. Five design pages, one example page,
    each in the bakery's voice (palette by role, a decided Layout with a "which variant where" table, logo mark,
    bakery patterns, states, forms). Live `/bakery/home` signed out: cream TopNav with the serif title, no
    default SideNav or "Admin", a tinted hero, intro at 12, three bake cards in a row, Visit us 8 + Hours 4;
    at 390 px everything stacks and the menu button shows.
  - **Against the lab's `aerth/design_system_v1`:** the same five pages, shared nav and markers; the lab has eight
    example pages, its own font files, an annotation overlay and a denser token set. The agent's has one example
    page and system font stacks (no way to get a font file through the connector).
  - **Still short** (none fixable in docs/dms-mcp alone): the hero and footer the design draws as header/footer
    bands are a tinted section in the main band, because the page tools add sections only to the main band; the
    logo is the title only (the design's "R" mark needs an image file, which the agent has none of); the TopNav
    sign-in button renders as a rust block with a dark, hard-to-see icon; `/design` on the site is framed by the
    static_app pattern's default chrome ("Admin", default side nav); the tessera mark 404s there; design_create's
    neutral scaffold uses bakery sample copy (Sourdough, Brioche, "Three new loaves"), which flatters this brief.

- [x] **P7. Files through the connector: logos, images, fonts.** Static-app files and theme drafts already
  store bytes (base64); the gap is getting bytes to the agent, which in a chat app can't read the user's disk or
  pass an attachment to a tool, and has no way to download a font.
  - **Upload link for the person:** a tool returns a signed, short-lived browser page where the signed-in user
    drops files (logo, photos, font files) into a named static app or theme draft. The agent polls or lists to
    see what arrived. Same approval style as the device sign-in.
  - **Import by URL, on the server:** `file_import { url, into, path }` fetches an https file (a Google Fonts /
    Fontsource woff2, an image the user links) with SSRF guards (no private, loopback or link-local addresses,
    after DNS and on every redirect), a size cap, a mime allowlist (woff2/woff/ttf/otf, png/jpg/webp/gif/svg,
    ico), and a timeout. For Google Fonts CSS URLs, resolve the woff2 files the CSS names.
  - **Share between design and theme:** copy files from the design system's static app into a theme draft (or
    back), so a font uploaded once serves both.
  - **Agent-made SVG:** say plainly that a logo mark can be written as SVG text; check it is served with the
    right type and is safe (no scripts) where it's shown.
  - **Docs:** design-system fonts and images, theme `logo.img` and `fonts`, and which route to use when.
  - **Check:** a fresh agent run where the brief names a Google Font and the user uploads a logo through the
    link (scripted browser), and the live site shows both, signed out.
  - **Built (2026-12-15):**
    - dms-server `src/file_intake/`: `guard.js` (`guardedFetch`: https and port 443 only; every address a name
      resolves to must be public, checked before connecting and pinned into the connection; IPv4 and IPv6 lists
      kept apart, because one `net.BlockList` matches IPv4 against the `::ffff:0:0/96` rule; IPv6 only inside
      2000::/3 minus NAT64, 6to4, Teredo, documentation and ORCHID; 5 redirects, each hop re-checked; 15 s
      deadline; byte cap after gzip/br/deflate), `fileTypes.js` (type by magic bytes, never by the name or the
      server's header; SVG must be a "plain drawing": no script, foreignObject, iframe/embed/object, handlers,
      external href/src, CSS `url()` to anything but `#id`, `@import`, DOCTYPE/ENTITY), `fonts.js` (a stylesheet's
      `@font-face` rules, the `/* latin */` faces when labelled, values cleaned; theme `fonts` entries), `index.js`
      (routes below). Mounted in `src/index.js`.
    - Routes: `POST /_dms/files/:app/upload_links` (needs the right to write the target: a create on a file row of
      the app, judged fresh, or `manage-themes` for a draft) → an HMAC-signed link (key from JWT_SECRET) naming
      app, user, target, note, expiry; `GET|POST /_dms/files/uploads/:link` (signed in as that same user, not
      expired, and the grant re-judged on every file; raw body per file); `POST /_dms/files/:app/import`
      (`{url, into, path?}`; a font stylesheet brings its woff2 files and returns `font_face_css` with
      app-relative paths, or `theme_fonts` for a draft; 60 imports / 10 min per user). Rows are written through
      the caller's own Falcor router, so the `file` and `theme_draft` write checks run as for any write. Limits:
      `DMS_FILE_IN_MAX_BYTES` (5 MB; a draft file 1 MB), `DMS_UPLOAD_LINK_MINUTES` (30, at most 1440).
    - SVG safety: theme releases accept `svg` only as a plain drawing (`themeRelease.js`); the content origin and
      the plugin file route send `image/svg+xml` with `Content-Security-Policy: default-src 'none'; … ; sandbox`;
      `logo.img` renders as `<img>` (Logo.jsx), which never runs script.
    - Upload page: `patterns/auth/pages/authUpload.jsx` at `/auth/upload?link=…` (beside the device-approval
      page), theme keys `uploadList` / `uploadItem` / `uploadItemFailed` in the auth `defaultTheme.js`.
    - dms-mcp `src/files.js`: tools `upload_link`, `file_import`, `file_copy` (`{app}` ↔ `{theme_draft}`, both
      ways); `design_create` and `theme_draft_write` descriptions point at them. README "Getting files in".
    - Docs: new `docs/files-in.md`; `design-system/files.md` (fonts, images and the logo), `design-systems.md`,
      `themes.md`, `theme/tokens_to_classes.md`, `theme/navigation.md`, `static-apps.md`. Env rows in
      `documentation/dms-server-env.md` and dms-template `.env.example`.
    - Tests: dms-server `tests/test-file-intake.js` (23, in `npm test`; a local server the guard is told to
      allow, nothing reaches the internet), `test-theme-release.js` / `test-theme-drafts.js` SVG cases; dms-mcp
      `test/files.test.js` (a real dms-server, two tenants).
  - **Live check** (`scratchpad/uploads_p7/`, packed working tree, fresh starter, production build, ports
    5010/5011): fresh Sonnet with only the connector, the P6 bakery brief plus "Use the Google Font Fraunces for
    headings. I'll upload our logo when you give me a link." Run 1: 61 calls, 0 errors, 480 s; one real
    `file_import` of the Fraunces stylesheet (one woff2, a variable font for 400 and 700), `file_copy` fonts into
    the draft, theme published, landing page published, `upload_link` given in its reply. The person's side,
    scripted in headless Chrome, opened the link, signed in, dropped a 641-byte SVG logo. Run 2 (resumed,
    "I've uploaded the logo"): 7 calls, 0 errors, 113 s: listed the app's files, `file_copy` the logo into the
    draft, `logo.img` set, theme 1.1.0 published. Signed out, `/bakery` shows the logo in the nav and every
    h1/h2 in Fraunces (`shots/landing.png`, looked at).
  - **Fixed after the run:** a variable font file named for its first weight only (`fraunces-400.woff2` used by
    the 700 face too); it is now named for its range (`fraunces-400-700.woff2`). Run 1's agent flagged this as
    "the browser may thicken it artificially", which was wrong but understandable from the name.
  - **Still short:** the design system's own pages keep the scaffold's placeholder "R" mark after the upload
    (the agent offered to swap it in; that is a rewrite of each page); the upload is a separate step, so the
    agent needs the person to come back and say it's done.

- [x] **P8. A screenshot tool, and a look-and-revise round.** The agent designs blind today; every lab design
  system was made by looking at pages and revising.
  - `page_screenshot { url | app + path, width? }`: the server renders the page in headless Chromium and returns
    the image to the agent (MCP image content), at desktop width and at 390px. Works in remote mode.
  - Only pages on the site itself or its content origin; the caller's own rights apply (a signed-out render
    unless the page needs the user, then the user's session, never a broader one).
  - The browser is an optional dependency (`playwright-core` plus a Chromium the operator installs), like the
    other heavy opt-ins; without it the tool says what to install. Concurrency and time limits.
  - Docs: after building each design page and the live page, screenshot it, list what's wrong against the
    direction (P9), fix, and screenshot again. `design_check` records whether each page was screenshotted
    after its last change (a judged criterion, reported, not a hard fail).
  - **Built (2026-12-15).** dms-server `src/screenshot/` (`origins.js` pure host rules, `render.js` the browser,
    `index.js` the routes), registered in `src/index.js` after the file intake routes.
    - `POST /_dms/screenshot/:app` `{ path | static_app + file + source, widths, full_page, y, as_user,
      site_origin }` → PNGs as base64; `GET /_dms/screenshot/:app/shots?static_app=` → per-file shot times
      (`varDir('screenshots')/<app>.json`). dms-mcp `src/screenshot.js` + tool `page_screenshot`
      (`registerTool`, so remote mode too): text summary + MCP image content `{type:'image', data, mimeType}`.
    - **Host guard:** allowed origins come from config only, never the `Host` header: the server's own loopback
      (PORT/HOST), `DMS_PUBLIC_URL`, `DMS_SCREENSHOT_SITE_ORIGINS`, and on a hub `<tenant>.<root>` whose
      `appForHost` is this app; alias domains excluded (tenant-controlled DNS). Content origins derived from
      those. Every request in the browser goes through `requestPolicy`: allowed origins fetched with
      `maxRedirects: 0` and each `Location` checked; public https GET sub-resources proxied through the file
      intake's `guardedFetch` (public addresses only); navigations, frames, non-GET and http elsewhere refused
      and listed as `blocked`; WebSockets only to allowed origins; service workers blocked, pop-ups closed,
      downloads off; the final URL must be allowed (`left_site`).
    - **Who:** a signed-in user; signed out by default. `as_user` mints a 5-minute token for the caller only,
      given to the site origin only (cookie + `localStorage` behind an origin check), never returned or logged.
      Static apps always render signed out; working files need `edit-app` and go through the preview token
      (redacted as `/_app_preview/…/` in answers); live needs read.
    - **Limits** (env, rows in `dms-server-env.md`, `.env.example`): `DMS_SCREENSHOT_CONCURRENCY` 2 (queue 4×,
      then 503), `_PER_USER` 30 per 10 min (429), `_TIMEOUT_MS` 45000, `_MAX_HEIGHT` 4000, `_MAX_BYTES` 3 MB
      (downscaled, then JPEG). `DMS_SCREENSHOT_CHROME`, else `PUPPETEER_EXECUTABLE_PATH`, system Chromium/Chrome,
      Playwright's cache. `playwright-core` is the optional peer dependency perf already uses; without it, 501
      `no_browser` with the install line.
    - `design_check`: advisory `looked_at` (not counted in ok/failed): each page shot at both widths at or after
      max(its `updated_at`, `tokens.js`/`_shared.css`/`ds-nav.js`). Docs: `design-system/looking.md` (the loop),
      `pages.md` step 4/5, `index.md`, `done.md`, `design-systems.md`, dms-mcp README.
    - Fixed during the live check: a signed-out site render took 16 s because the session sync's fire-and-forget
      `POST /_session` never gets a "finished" event in Chrome (its body is never read); a request now counts
      at most 1.5 s past its response (`BODY_MS`). 16 s → 3 s.
- [x] **P9. A direction step before the scaffold.** The connector teaches structure, not taste; the lab's
  systems started from an idea.
  - Before `design_create`, the agent writes a short direction: the central idea in one sentence, three to five
    signature details that carry it, type and color intent, two or three reference sites or styles, and what
    the brand is not. It shows the person and waits for their reply in the chat.
  - `design_create` takes the direction and writes it to `DIRECTION.md` in the app; it refuses without one.
  - The scaffold reads as a wireframe (grey boxes, neutral sample copy, no bakery words), so it is a skeleton
    to redesign rather than a look to recolor.
  - Docs: a "direction" step first in `design-system/index.md`, with a worked example and what makes a good
    signature detail that a theme can carry (and what it can't yet).
  - `design_check`: `DIRECTION.md` exists and every signature detail it names appears on at least one page
    (by a `data-signature="<name>"` marker); `README.md` cites it.
  - **Built (2026-12-15).** `docs/design-system/direction.md` is step 1 (the other steps renumbered 2-10), with
    the five parts, show-and-wait, a worked example (Ridgeline Trails, a trail-map brand), a table of what a theme
    carries today (fonts, tokens as classes, borders/radius/shadow, band `decorations`, section cards, nav
    classes, rich-text styles, arbitrary Tailwind values, the logo) and what it can't (stylesheet rules, an image
    inside a class, new markup, new icons, per-page art direction).
    - dms-mcp `design_starter/direction.js`: `directionMarkdown` (fields or markdown) and `readDirection`
      (five headings, 3-5 details with unique marker slugs, 2-3 references). `design_create` refuses without a
      direction (pointing at the doc) before creating anything, writes `DIRECTION.md`, and returns each detail's
      `data-signature` marker.
    - The scaffold is a grey wireframe: grey tokens with a `WIREFRAME` comment, system sans, a
      `data-wireframe="banner"` line on every page, dashed `data-wireframe` logo and image boxes, neutral copy
      (no food words; checked by a test). Every file, marker and the check contract kept. Its TopNav now hides
      the links under `md` with a menu button (seen overflowing at 390 px in the first screenshot).
    - `design_check`: `made_for_brand` also fails any `data-wireframe` left and the `WIREFRAME` comment in
      `tokens.js`; new criterion 12 `direction`: `DIRECTION.md` readable, every detail on some page as
      `data-signature`, no marker naming no detail, `README.md` cites `DIRECTION.md`.
- [x] **P10. Rerun and compare.** (2026-12-15, then rerun twice more under `design_to_live_page_fixes.md` and `design_to_live_page_round_2.md`, which carry the follow-ups.) A fresh agent with the bakery brief (and a second, different brief) through
  direction → design → screenshots → theme → page. Compare with r3 and with a lab design system, by eye.
  - **Run 2026-12-15** (`scratchpad/p10/`: working tree packed, two fresh starters, production, enforce, OAuth
    bearer to the remote `/mcp`, `claude -p --model sonnet` with only the connector; `playwright-core` in each app,
    system Chrome). A = the bakery brief + "Use the Google Font Fraunces for headings." on 5030/5031; B = a new
    community-radio brief (WKRL 91.3, "late-night, rough, handmade, zine-like, high contrast", same four steps and
    the same "connector only" line) on 5040/5041. Transcripts `{A,B}/agent/run*.jsonl`, checks
    `{A,B}/design_check.txt`, `theme_check.txt`, screenshots `{A,B}/shots/`, lab references `ref/`.
  - **Numbers.** A: 3 calls / 11 s / $0.10 to the direction, then (resumed with "Looks good, go ahead.") 72 calls,
    0 errors, 482 s, $2.37. B: 75 calls, 0 errors, 537 s, $2.30. Both `design_check` 12/12 with `looked_at` clean;
    both `theme_check` 0 problems, 0 warnings, `keys_left_at_default: []` (A 319 classes, 3 files; B 377, 7).
    Fonts by `file_import` (A Fraunces + Hanken Grotesk; B Anton, Barlow, Space Mono), an agent-written SVG mark each.
  - **Direction step.** A stopped and waited, as the doc says. **B did not wait**: it read `direction.md` and went
    straight to `design_create`, saying afterwards "you asked for everything in one go". B's direction was the
    stronger one: "a photocopied gig flyer taped to a lamppost at 2am", with hard yellow offset shadows,
    marker-tape headings, typewriter labels and tilted stickers. A's ("a handwritten price card in a bakery
    window") named a stamp bar, kraft cards with a brown border, a double crust rule, and Fraunces with eyebrows.
    There is nothing handwritten in A's result, so its idea is a palette note more than a concept.
  - **Screenshots: looked, never revised.** A took 12 shots, B 15, at both widths. In both, every design-page shot
    came after that page's last write, and **no file was rewritten after its own screenshot**. The only rewrite
    after a shot was B's `pages/home.html` over the wireframe. The live-page shots confirmed and didn't fix:
    B saw its signed-in user menu overflowing and reported it without fixing it; A reported that the design pages
    are cramped at 390 and left them. `looked_at` passes because one shot after the last change is all it asks.
  - **By eye, A against r3:** better. The real Fraunces and a logo mark are on the live page, and so are the
    signature details the theme can carry: the rust bar before headings, rust eyebrows, kraft cards with a 2px
    brown border, an 8 + 4 hero with a "Today" card. Still a tidy template: no imagery, nothing handwritten. The
    double crust rule, the tinted hero band, the hero buttons and the footer are on `pages/home.html` and not on
    the live page.
  - **By eye, B against WCDB / Tessera v6:** the skin closed much of the gap. The live `/wkrl` is unmistakably
    one brand: black ground, yellow offset shadows on every card, Anton slab headings, mono yellow day/time
    labels and a tilted red ON AIR sticker, all carried by the theme. The structure didn't close it. WCDB's page
    is built on a layout idea (a sticky now-playing rail with a notched photo card beside a scrolling column, an
    "on now & up next" list with a LIVE row, stat numerals, a light footer card), and Tessera has the graph-paper
    ground and hand annotations. A, B and r3 are all one shape: hero, intro, three cards, then 8 + 4. Lost between
    design and live: the tilted logo art in the hero, the one-word tape highlight (the whole heading becomes the
    slab), the header/footer bands, the CTA buttons.
  - **Platform limits** (not docs): the page tools add only `rich_text` and only to the content group
    (`pages.js addSection`), so header and footer bands, hero art and buttons can't reach the live page.
    Lexical's theme has no inline `highlight` text format, so a one-word marker can't be set. On `/design` the
    static_app pattern's default chrome (the "Admin" side nav) still frames the design system, and the tessera
    mark still 404s.
  - **Docs/tool problems:** the scaffold's bands use `mr-auto` ("hug the side nav"), and both agents copied it
    into their public layouts, so the landing page sits left with a ~160 px empty strip on the right at 1280.
    The scaffold's `index.html` nav shows only "Overview" (1 / 1). B's `components.html` is 486 px wide at 390.
    B's TopNav sign-in button wraps to two lines at 390.
  - **Verdict:** better than r3 on identity: the direction step gave B a real idea that survives into the theme
    and the live site. The look-and-revise loop didn't happen, and page structure is still the scaffold's every
    time. Not ticked: the gap narrowed on surface, not on layout or iteration. Proposed fixes are ranked in the
    progress log.

## Checks

- dms-mcp tests, dms-server `npm test`, client tests (no new failures beyond the known 20).
- P6 by screenshot, looked at, not only by script.

## Progress log

- 2026-12-15: task written from the bakery run's findings.
- 2026-12-15: P1 and P2 written (docs above). Skill keys that don't match src/ui today: `topnav.mobileButton` →
  `mobileButtonStyle` (a button style name; `mobileButtonContainer` is read but not in the default); `modal` is
  now named styles with `panel/backdrop/overlay/scroller/positioner`, and `closeButton` → `closeButtonStyle`;
  `input` is now named styles, not flat; `drawer` and `deleteModal` are registered keys; `filters.settingLabel` →
  `settingLabelStyle`/`settingLabelCell`, and `placement`/`controlStyle` are not in the default (read when given);
  legacy `graph` is not registered (only `avlGraph`); `lexical` is named styles (the skill's lookup table says
  flat); sidenav gained `navitemSide_level_2..4`, `navitemSideActive_level_2..4`, `navItemRow`,
  `indicatorWrapper`, `navLabel`, `subMenuActivate` and mobile keys; topnav gained `navLabel`, `mobileNavOpen`;
  `layoutGroup` styles carry `decorations` (the default `content` has two, cleared only with `_replace`);
  `textSettings` has a `button` key; `auth.login`/`auth.signup` are read by nothing (skill already says so).
- 2026-12-15: P3–P5 built. `docs.js` already listed subfolders (depth 2): `docs/design-system/*` and `docs/theme/*`
  show in docs_list with ids like `dms/docs/design-system/done.md`; no change. Checks: dms-mcp `npm test` (new:
  `node --test test/*.test.js`, `test/design.test.js`) 11/11 pass, including ds-nav.js run in a vm from every page
  path (every link resolves, exactly one aria-current, to the page itself) and the docs' own ds-nav.js style.
  dms-server unchanged, so its suite not run. Live: the repo's dms-server over the static_app_test app (4890/4891),
  `design_create` → 12 files, `design_check` all 10 pass on the untouched scaffold; a broken copy fails 9 of 10
  with file and fix; every page screenshotted signed out (`scratchpad/design_full/shots/`), Tailwind compiled from
  tokens.js, one aria-current per page, the side-nav link navigates, the site page frames the app.
- 2026-12-15: P1/P2 docs aligned with the built `design_create` / `design_check` / `theme_check`: marker table in
  `files.md` adds `data-layout-variant`, `data-group-variant`, `data-wrapper-table`, `data-section-width`,
  `data-grid` (+ size/spans), `data-ds-nav` slots, `data-dms` chrome; ds-nav.js loads last in `<body>`; arbitrary
  type sizes fail `token_classes`; `navigation.md` starts from the scaffolded ds-nav.js (slots get `data-active`,
  only the floating panel gets `aria-current`); `done.md` maps the ten check ids; `theme/checking.md` documents
  `theme_check { name, design? }`, `design_system { app, keys_left_at_default }` and the misnamed-key warnings.
  Every `class="..."` example in `docs/design-system/` passes `classProblems`.
- 2026-12-15: P6 run in three rounds with two fix rounds between (details under P6). dms-mcp `npm test` 13/13
  (new: `made_for_brand` on the starter and on a made copy; `publishGate`). Final server left running:
  `design_rerun/r3`, port 4990 (content 4991). Status stays `doing` until the user has looked at the result.
- 2026-12-15: P7 built and run live (details under P7). dms-server `npm test` rc 0 (test-file-intake 23/23 after
  the variable-font fix), dms-mcp `npm test` 18/18, client vitest 20 failed / 1184 passed (the known 20, in 9
  files none of which P7 touched). Final server left running: `uploads_p7`, port 5010 (content 5011).
- 2026-12-15: P8 and P9 built (details under each). dms-mcp `npm test` 22/22; dms-server `npm test` rc 0 (new
  `tests/test-screenshot.js` 17/17: origins, request policy, routes with an injected renderer incl. a spoofed
  `Host`, `as_user`, static app, the shot record, rate limit, no-browser 501, and a real Chrome run: a second
  server on 127.0.0.2 never reached, an off-site redirect refused, downscale). Live (`scratchpad/p8_p9/`, packed
  working tree, fresh starter, production build, `playwright-core` installed in the app, ports 5020/5021, MCP over
  OAuth): `design_create` without a direction refused, with one wrote `DIRECTION.md` + the wireframe;
  `page_screenshot` of `pages/home.html` (both widths), `components.html` full page (truncated at 4000), `/design`
  and `/` signed out, `/list` as the user (the admin list, signed in as the owner), an off-site URL refused;
  `design_check` 2 of 12 fail on the untouched wireframe (`made_for_brand`, `direction`) and `looked_at` drops
  `pages/home.html` after it was shot at both widths. Images looked at in `scratchpad/p8_p9/shots/`. Server
  stopped. A site-path screenshot of a static app doesn't record a shot (only `{ app, file }` does).
- 2026-12-15: P10 run (details under P10), no code changed. Servers left running: A `scratchpad/p10/A` 5030
  (content 5031), B `scratchpad/p10/B` 5040 (5041). Proposed fixes, ranked:
  1. `section_add` takes `group` (header / content / footer, from the page's `draft_section_groups` and the theme's
     layoutGroup variants), so hero and footer bands reach the live page as designed.
  2. Make the look loop produce something: `page_screenshot` returns a short "compare against DIRECTION.md, name
     three mismatches" request, and `design_check.looked_at` asks for a `REVIEW.md` line per page (what was wrong,
     what changed), not just one shot after the last change. Say in `looking.md` that a shot with nothing to fix
     is rare on a first pass.
  3. Structure in the direction: add a "page idea" part (the layout move that carries the central idea, e.g. a
     sticky rail or a split hero) to `direction.md`, with the WCDB rail as a worked example. Then the scaffold's
     hero / intro / three cards / 8 + 4 shape stops being the default answer.
  4. Scaffold bands: `mx-auto` for a site without a side nav (keep `mr-auto` only beside a SideNav), and say so
     in `layouts_page.md` and `theme/layout.md`.
  5. The wait: `design_create` can't see the chat. Ask for confirmation through MCP elicitation where the client
     supports it; otherwise say plainly in the tool result that the direction hasn't been confirmed.
  6. Small: a Lexical `highlight` text class in the theme (one-word tape); an image section (or a markdown image)
     in `section_add`; `index.html` ds-nav showing every page; 390 overflow checked by `page_screenshot`
     (`scrollWidth > width` reported).
