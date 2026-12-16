# Design system, step 10: done criteria, the check, the review

## `design_check`

`design_check { app? }` reads every file of the design system and returns pass or fail per criterion (`id`,
`ok`, and each problem with its file and fix). `app` is the static app's name, slug or id; leave it out when the
site has one. Run it after each page you finish and before every review round. `static_app_check` still
checks the app itself (manifest, entry, nothing loaded from another origin); run both.

## The criteria

A design system is done when every one holds. The first twelve are `design_check`'s, by the `id` it reports; the
rest you judge, then the user does in review. `design_check` also reports one advisory criterion, `looked_at`.

### What `design_check` tests

| `id` | Criterion |
|---|---|
| `contract_files` | **Every file in the contract exists**: `index.html`, `README.md`, `tokens.js`, `_shared.css`, `ds-nav.js`, the five `design-system/` pages, and at least one `pages/*.html` ([files.md](./files.md)). |
| `script_order` | **Every page loads `tokens.js`, `/_app/_dms/tailwind.js`, `ds-nav.js`, in that order.** One `@theme` block, in `tokens.js`, in the style element with id `dms-tokens`; no page has its own. |
| `navigation` | **`ds-nav.js` lists every page once** in a plain `SECTIONS` list, so exactly one link is active on each page; every listed page exists; no page writes `aria-current` or the widget's markup itself ([navigation.md](./navigation.md)). |
| `links_resolve` | **Every relative link and file reference resolves** to a file of the app, `url(...)` in CSS included. Nothing from another site, no absolute paths (except `/_app/_dms/`). |
| `token_classes` | **Classes use tokens**: no arbitrary colors, fonts, shadows or type sizes (`bg-[#...]`, `font-['...']`, `shadow-[...]`, `text-[13px]`), no hex anywhere in a class, no inline `style` colors, no leading-zero opacity (`/05`). The class strings in `ds-nav.js` too. |
| `primitives` | **Every primitive is on `components.html`**: a section marked `data-primitive` for each key in [components_page.md](./components_page.md). |
| `nav_levels` | **Both navs show an active sub-level**: the `topnav` and `sidenav` demos each have a `data-level="2"` item marked `data-active`, and a `data-indicator`. |
| `page_shape` | **Every page is shaped as a DMS page**: a `data-layout` that is one of the `data-layout-variant` samples on `layouts.html`; bands marked `data-layout-group`, each one of the `data-group-variant` samples; no section outside a band ([hierarchy.md](./hierarchy.md)). |
| `layouts` | **`layouts.html` shows the chrome**: at least two `data-layout-variant` and two `data-group-variant` samples, a `data-wrapper-table` and a `data-section-width` table ([layouts_page.md](./layouts_page.md)). |
| `made_for_brand` | **Every page is made for this brand**: no page is left as `design_create` wrote it (`index.html`, `README.md`, `tokens.js`, `theme.html`, `layouts.html`, `components.html`, `patterns.html`, every `pages/*.html`; `grid.html`, `ds-nav.js` and `_shared.css` may keep their structure), none of the scaffold's placeholder copy is left (the brief lines, the `Brand` wordmark), and nothing of the wireframe: no `data-wireframe` element (the WIREFRAME line on every page, the dashed logo and image boxes) and no WIREFRAME comment in `tokens.js` (its grey values). Changing only `tokens.js` recolors the wireframe; it doesn't make a design system. |
| `direction` | **The pages follow the direction**: `DIRECTION.md` has its five sections and three to five signature details ([direction.md](./direction.md)); every signature detail shows on at least one page, marked `data-signature="<marker name>"`; every `data-signature` names a detail; `README.md` cites `DIRECTION.md`. |
| `grid` | **Example pages sit on the grid** that `grid.html`'s `data-grid` documents: every section in `pages/` is in a `data-section-grid` of `grid-cols-<size>`, has a `data-size` from `data-grid-spans` and the matching `col-span` classes, and sets no width of its own ([grid_page.md](./grid_page.md)). |

### Advisory: `looked_at`

Every page screenshotted with `page_screenshot` at both widths since its last change (or since `tokens.js`,
`_shared.css` or `ds-nav.js` changed). Reported with each page that is due, never counted as a failure
([looking.md](./looking.md)).

### What you judge

| Criterion |
|---|
| **The direction shows on every page**: you can see the central idea at a glance, and the signature details read as intended at desktop and phone width (look at the screenshots, not the markup). |
| **The brand shows on every page**: the brief's colors, faces and mood, and the voice in the copy. |
| **Every primitive is brand-skinned**, not just present: nothing on `components.html` looks like the library default. |
| **No smuggling**: every primitive on an example page is on `components.html`, every composition on `patterns.html`, every text style on `theme.html`. |
| **The alignment is decided**: product bands use `mr-auto`, only `auth` uses `mx-auto` (or `README.md` says why the brand centers). |
| **Recurring patterns are kept**: anything on three or more handoff pages is on `patterns.html` and on every page that should have it. |
| **`README.md` says what the theme is and isn't designed for**, which pages prove it, and which `_shared.css` rules won't carry to the site. |

A failing `design_check` criterion is a fact; fix it before review. When all twelve pass, the check has judged only
what a script can: look at every page yourself (`page_screenshot`, [looking.md](./looking.md)), then ask the user.

## Review with the user

1. **Give the link.** `page_url` from `design_create` (or `static_app_url { app }`) shows the design system on the
   site; `content_url` shows the pages alone. Start them at `index.html` and point out the navigation button.
2. **Ask what to change.** Name what you'd like their eye on: the colors, the type, the navigation, one example
   page. One round of changes at a time.
3. **Make the changes,** run `design_check` and `static_app_check`, and ask them to reload.
4. **When they are happy,** make the theme: [theme/index.md](../theme/index.md).

If the app has been published (`static_app_publish`), visitors see the published version; your edits show at
the preview address until you publish again ([static-apps.md](../static-apps.md)).

## What a design system can't do

- **No other origins.** CDNs, web fonts and images from other sites are all refused.
- **No build step.** Tailwind compiles in the browser, so a long page may take a moment to style.
- **It doesn't style the site.** The site changes only when a theme made from it is published and in use.
