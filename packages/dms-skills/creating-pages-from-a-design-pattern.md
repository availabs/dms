# Creating pages from a design pattern via the DMS CLI

How to take a completed design system or design mockups (HTML + Tailwind)
and instantiate the corresponding pages, sections, and components inside
a live DMS pattern using the `dms` CLI ([reference](./examples/documentation/dms-cli/README.md)). The
output is a working set of draft pages that a human user can review,
edit, and publish.

> **Audience:** an engineer or AI that has a target design (e.g.
> Tessera's [`design_system_v2/pages/`](./examples/themes/tessera/design_system_v2/pages/README.md)) and a target
> DMS pattern (e.g. `tessera+main|main:pattern`), and needs to seed
> the pattern with the corresponding pages.
>
> **Inputs:** a design system folder (produced by
> [`designing-a-dms-design-system.md`](./designing-a-dms-design-system.md));
> an app + pattern that already exist on the DMS server.
>
> **Outputs:** pages with **draft sections** populated and ready
> for a human to publish. Nothing here ever publishes
> automatically — that decision belongs to the user.
>
> **Worked example:** the Tessera seed script (`seed-tessera-pages.mjs`, no longer
> kept; §7 describes its structure) seeded the 12 pages of
> [Tessera `design_system_v2/`](./examples/themes/tessera/design_system_v2/README.md)
> into `app=tessera, pattern=main|main:pattern`.

---

## CLI / connector

[§8.4](#84-look-at-the-live-page) and `section_types { pattern }` describe the connector side further.

| Step | CLI (repo or app folder) | Connector tool |
|---|---|---|
| Confirm the pattern ([§3](#3-setting-up-the-pattern)) | `dms site tree`; create one with `dms raw create` ([§3.1](#31-create-a-pattern-if-needed)) | `site_tree`, `pattern_list`; `pattern_create { name, base_url, theme }` (a pages pattern) |
| Name the site (the title beside the logo; a new site shows "Admin") | `dms site set-name "Crumb Bakery" [--logo-link /crumb]` | `site_set_name { name, logo_link? }` (no publish needed) |
| Create the pages ([§4](#4-creating-pages)) | `dms page create --title … --slug … [--parent <id>]` | `page_create { pattern, title, slug, parent, index }` |
| Change a page's title, slug or other fields ([§4.1](#41-update-a-pages-metadata-after-creation)) | `dms page update <id> --set key=val` | `page_update { page, title, slug, index, hide_in_nav, nav_link }` (no publish needed) |
| The top nav's links ([§5.7.4](#574-the-top-nav-through-the-connector)) | `dms page update <id> --set hide_in_nav=true`, `--set nav_link=/#visit`, `--set index=2` | one published top-level page per link, by `index`, labelled by `title`; a link page `page_create { title, nav_link: "/#visit" }` for a link to a section; `hide_in_nav: true` on the home page when the logo links home |
| Plan the bands ([§4.2](#42-section-groups--bands-that-drive-layoutgroup-style)) | `dms page update` / `dms raw update` `draft_section_groups` | made by `section_add` / `section_update`: `group` (`header`, `content`, `footer`, `sidebar` or a new name), `group_style`, `group_position` |
| Add sections ([§5.2](#52-with-initial-content-via---data--the-nested-element-wrapper)) | `dms section create <page> --data` (the nested `element` wrapper) | `section_add`: rich text as Markdown `content` (+ `style`), or `element_type` + `element_data`, or `data` shaped like `--data` |
| Size, padding, height, card ([§4.2.5](#425-per-section-size-padding-and-height-overrides), [§5.6.10](#5610-card-chrome-is-a-section-setting-gap-0--inner-box-not-lexical-content)) | `size`, `padding`, `height`, `bg`, `border`, `radius`, `shadow` in `--data` | `size`, `padding`, `height`, `bg`, `border`, `radius`, `shadow` (checked against the theme) |
| The page's name ([§5.7.5](#575-the-pages-name-is-an-h1)) | a heading node (h1) in the seed's Lexical JSON | in `content`: `# Bread worth getting up for` (one h1 per page; never a `{style=display}` paragraph) |
| Buttons and eyebrows in rich text ([§5.7.2](#572-buttons-and-eyebrows-through-the-connector)) | `button()` / `styled()` nodes in the seed's Lexical JSON (§5.6) | in `content`: `[Order now](/order){button=primary}`, `{style=eyebrow} New this week` |
| Section anchors: a button that goes to a section of the page ([§5.7.3](#573-section-anchors-and-buttons)) | `dms section create <page> --anchor visit` / `dms section update <id> --anchor visit` (`""` clears) | `anchor: "visit"` on `section_add` / `section_update`; the button: `[Visit us](#visit){button=primary}`; every button goes to an anchor, a page or a URL, never `#top` |
| Remove a band the design doesn't have | rewrite `draft_section_groups` with `dms page update` (remove or move its sections first) | `band_remove { page, band, with_sections? }` |
| Edit and reorder ([§5.2.1](#521-editing--ordering-sections-after-creation)) | `dms section update <id> --data`; reorder by rewriting `draft_sections` | `section_update { section, …, position }`; `section_remove` |
| Verify ([§8](#8-verification)) | `dms page dump <slug> --sections`; the parity gates' Playwright scripts | `page_read`; `page_screenshot { path }` ([§8.4](#84-look-at-the-live-page)): a page never published comes back as its draft (`rendered: "draft"`), `draft: true` shows a published page's unpublished changes; the measuring gates (§8.1-§8.3): not through the connector, which can't click, open edit mode or read the DOM |
| Publish (the user's call, [§6](#6-draft-only-discipline)) | `dms page publish <id>` | `page_publish` (ask first); `page_url` |

## Outcome

A DMS pattern populated with one DMS page per design mockup, each
containing a series of draft sections that map the mockup's
sub-sections onto the platform's primitives. Default sections
chosen by element type:

| Mockup content | Section element type |
|---|---|
| Headlines + body copy + bullet lists | `lexical` |
| Tables / row collections rendered as cards | `Card` (data-bound when a Source exists, otherwise a Lexical "table-ish" rendering of the same content) |
| Heroes, marketing bands | `lexical` (the Lexical content lives inside the brand's themed Card LayoutGroup) |
| Section toolbars, diagrams, snapshots | `lexical` with an inline screenshot or a structural diagram of how the live equivalent renders |

When you don't have a real data source for a "data section"
mockup, **shipping a Lexical section that depicts the data is
acceptable**: the goal is for the page to read correctly in the
admin UI and serve as a starting point a human author can swap to
a real Card-bound source later.

---

## The six-step workflow

1. **Confirm the pattern exists.** Run `dms site tree` against
   the target app and pattern. If the pattern isn't there, create
   it with `dms raw create` (see [§3.1](#31-create-a-pattern-if-needed)).
2. **Plan the page inventory.** For each HTML mockup, decide on
   the page title, URL slug, and any parent/child hierarchy.
3. **Plan each page's *bands*.** For each visually distinct
   horizontal band in the mockup — a hero on bone, a boxed
   parchment card, a limestone footer — declare a `section_group`
   with the right `position` and `theme` (LayoutGroup style name).
   This is the step a first pass usually skips, producing a
   single-band page where every section gets the same surface
   treatment. **See [§4.2](#42-section-groups--bands-that-drive-layoutgroup-style).**
4. **Plan each band's sections.** For each `<section>` inside a
   band in the mockup, pick an element type (`lexical` / `Card` /
   `Header`/…) and decide what content goes in `element-data`.
5. **Write a seed script.** Encode the inventory as data, then
   loop: `dms page create` → `dms raw update --set draft_section_groups`
   → for each section, `dms section create --data` with the right
   `group` UUID. **Always create sections without publishing** —
   they land in the page's `draft_sections` automatically.
6. **Verify.** Run `dms site tree`, dump a representative page
   (`dms page dump <slug> --sections`), and open the page in the
   admin UI for a human-eyes pass. Then run the **vertical-rhythm
   parity gate** — measure the mockup's band heights and the live
   ones and compare the numbers, don't eyeball them.
   **See [§8.1](#81-the-vertical-rhythm-parity-gate).**

[**Draft sections only** — see [§6](#6-draft-only-discipline)] is
non-negotiable for this skill.

---

## 1. The DMS hierarchy this skill creates

Recap of the data model relevant here. Every row is identified by
`app` + `type`, and `type` reads `{parent}:{instance}|{rowKind}` (`|` = "belongs
to", `:` = "is named"):

```
app                     ← tessera (the application namespace)
└── site                ← main:site
    └── pattern         ← main|main:pattern (page-pattern, the "/" base)
        └── page        ← main|page (one per mockup HTML file)
            └── component (= section)   ← main|component
                ├── element-type: lexical  → text content
                ├── element-type: Card     → data-bound card grid
                └── element-type: Header   → page header
```

Every page belongs to exactly one pattern; every section belongs
to exactly one page (referenced by the page's `draft_sections` or
`sections` array).

---

## 2. CLI surface (quick reference)

The CLI is the `dms` command (package `@availabs/dms-cli`, entry
`bin/dms.js`). Connection config comes
from `.dmsrc` (searched upward from cwd), env vars
(`DMS_HOST` / `DMS_APP` / `DMS_TYPE` / `DMS_AUTH_TOKEN`), or
inline flags (`--host` / `--app` / `--type`), in that override
order.

| Need | Command |
|---|---|
| Tree the site | `dms site tree` |
| List a pattern's pages | `dms page list` |
| Inspect a page | `dms page show <slug-or-id>`, `dms page dump <slug-or-id> --sections` |
| Create a page (lands as `draft`) | `dms page create --title "…" --slug "…" [--parent <id>]` |
| Update a page | `dms page update <id> --set key=val` (read-modify-write) or `--data ./file.json` (full replace) |
| Create a section on a page (lands in **`draft_sections`**) | `dms section create <page-id-or-slug> --data '<json>'` with the nested `element` wrapper (§5.2). `--element-type` sets `data.element['element-type']` (merged into `--data`); the content still comes from `--data` |
| Update a section | `dms section update <id> --set key=val` or `--data ./file.json` |
| Publish a page (copies `draft_sections` → `sections`) | `dms page publish <id-or-slug>` *(humans only; this skill never calls it)* |
| Low-level rows | `dms raw get <id>`, `dms raw create <app> <type> --data '<json>'`, `dms raw update <id> --set k=v` |

Full surface: `dms --help`, and copies of the CLI docs:
[`README.md`](./examples/documentation/dms-cli/README.md),
[`EXAMPLES.md`](./examples/documentation/dms-cli/EXAMPLES.md), and
[`TYPES.md`](./examples/documentation/dms-cli/TYPES.md).

### Default invocation pattern in this repo

```bash
DMS_HOST=https://dmsserver.availabs.org \
DMS_APP=tessera \
DMS_TYPE=main \
dms <command…>     # or: node <path to dms-cli>/bin/dms.js
```

If you'll issue many commands from a script, set the env vars
once at the top and re-use them — see §7 for a script template.

---

## 3. Setting up the pattern

### 3.1 Create a pattern if needed

The CLI has no dedicated `pattern create`; patterns are created
via `dms raw create`:

```bash
dms raw create tessera 'main|docs:pattern' --data '{
  "name": "docs",
  "pattern_type": "page",
  "base_url": "/docs",
  "subdomain": "*"
}'
```

If the pattern already exists (verify with `dms site tree`),
**don't recreate it** — `raw create` will produce a duplicate type
collision. Move on to page creation.

### 3.2 Pattern types

`pattern_type` is one of:

| Pattern type | Purpose |
|---|---|
| `page` | The standard CMS page pattern. Pages have a URL slug, sections, draft/publish lifecycle. This is what you almost always want. |
| `datasets` | Dataset browser pattern. Pages are dataset descriptors. |
| `auth` | Login / signup pages. |
| `admin` | The admin UI for editing the site itself. |
| `qa` | Tickets: delivery QA and help desk. An app pattern type dms-template registers as a plugin ([copy](./examples/plugins/qa/plugin.js)), not a library built-in. |
| `mapeditor` | Map editor — an app pattern type dms-template registers as a plugin ([copy](./examples/plugins/mapeditor/plugin.js)), not a library built-in. |

For "translate a design system into pages," `pattern_type: page`
is almost always the right answer.

---

## 4. Creating pages

A page lands in `published: "draft"` state by default. It owns:

- A `title` and `url_slug` (URL path).
- An optional `parent` (another page's id) for tree hierarchy.
- Two parallel pairs — a **draft** pair you write and a **published**
  pair you must never write:
  - `draft_sections` + `draft_section_groups` — the editing copy.
    **This is what your CLI commands populate.**
  - `sections` + `section_groups` — the published rendering.
    **Never write either directly from this skill.** `dms page
    publish` is the only thing that updates them (it copies the draft
    pair across). Writing them by hand corrupts the live page — see
    the warning in §4.2.

```bash
# Top-level page
dms page create --title "Marketing — Homepage" --slug marketing-homepage

# Child page under an existing parent
PARENT_ID=$(dms page show marketing-homepage --compact | jq -r '.id')
dms page create --title "Marketing — Theory" --slug marketing-theory --parent "$PARENT_ID"
```

The CLI prints the new page's id; capture it for the next step.

### 4.1 Update a page's metadata after creation

```bash
# Read-modify-write — sibling keys preserved
dms page update marketing-homepage --set title="Marketing — Home"
dms page update 17 --set published=draft
```

### 4.2 Section groups — bands that drive LayoutGroup style

**This is the load-bearing piece most first passes get wrong.** A
page is not a flat list of sections; it's a list of **bands**
(`section_groups`), and each band picks its visual treatment by
naming a `theme.layoutGroup` style. Sections then declare which
band they belong to.

If your mockup mixes boxed and unboxed bands — say a hero on the
bare page background followed by feature cards inside parchment
surfaces followed by a limestone footer — you need a **separate
section_group per visual treatment**. Putting everything under one
group means everything gets that group's LayoutGroup style.

Each section_group on `data.draft_section_groups` has:

| Field | Type | Purpose |
|---|---|---|
| `name` | UUID string | The band's identity. Sections reference it via `data.group`. |
| `index` | integer | Order within `position`. |
| `position` | `'top' \| 'content' \| 'bottom'` | Which Layout slot the band renders in. `top` → the Layout's `headerChildren`; `content` → inside the Layout's `childWrapper`; `bottom` → below the Layout via `footerChildren`. Where `top` goes is the layout option `layout.options.headerPosition`: `'below_nav'` (the library default, so every new site and connector theme) puts top bands directly under the top nav, full width, and with no top nav at the top of the content column beside a side nav; anything else (the dms-template code themes set `'above_nav'`, and so does a pattern that stored its layout options before the option existed) draws them above the whole Layout, nav included. **With `above_nav` and a side nav, `top`/`bottom` bands span the window outside the Layout, so their left edge does not line up with the side-nav-offset content column: use the first/last `content` band there.** |
| `theme` | string | The **name** of a `layoutGroup.styles[]` entry (e.g. `'content'`, `'header'`, `'auth'`, `'footer'` in the Tessera theme). The renderer looks up the named style: `theme.layoutGroup.styles.find(s => s.name === group.theme)`. If the name doesn't match, `styles[0]` is used. |
| `displayName` | string | Shown in the page editor's section-groups pane. |

**Why position and theme are different.** `position` is *where* in
the Layout's chrome the band sits (header / content / footer of
the page). `theme` is *what* the band looks like (boxed parchment /
unboxed bone / limestone full-bleed / etc.). A footer-positioned
band can use the boxed `content` style; a content-positioned band
can use the unboxed `header` style for a hero. They're orthogonal
knobs.

**Worked example — translating the Tessera marketing-homepage
mockup into bands:**

| Band | `position` | `theme` | What it shows |
|---|---|---|---|
| Hero | `content` | `header` | Big title, lede, CTAs — sits on bone, unboxed |
| Surfaces | `content` | `content` | 4-up tile grid inside a parchment card |
| Two doors | `content` | `content` | Side-by-side option cards inside parchment |
| In use | `content` | `content` | Pull quotes inside parchment |
| Theory | `content` | `footer` | Limestone full-bleed band with an essay teaser |
| Site footer | `bottom` | `footer` | Limestone full-bleed band with link columns |

That's six section_groups for one page. Three of them reuse the
`content` LayoutGroup style; two reuse the `footer` style (it
gives the brand its full-bleed limestone treatment, useful for any
band that wants to break the boxed-card rhythm). The hero is the
only band that uses the `header` style.

**Creating section groups via the CLI** (no dedicated command —
use `dms raw update --set`):

```bash
# Build the array, then push it onto the page's draft_section_groups ONLY
GROUPS='[
  {"name":"<uuid-1>","index":0,"theme":"header","position":"content","displayName":"Hero"},
  {"name":"<uuid-2>","index":1,"theme":"content","position":"content","displayName":"Surfaces"},
  {"name":"<uuid-3>","index":2,"theme":"footer","position":"bottom","displayName":"Site footer"}
]'

dms raw update <page-id> --set "draft_section_groups=$GROUPS"
```

> ⚠️ **Write `draft_section_groups` ONLY — never `section_groups`.**
> `section_groups` is the *published* band array, the structural twin
> of `sections`; like `sections` it is owned exclusively by `dms page
> publish` (which copies the draft pair across). Writing it by hand —
> especially with freshly-generated `name` UUIDs, as a re-runnable seed
> script does — silently corrupts an already-published page:
>
> Every **published** `sections` row stores a `group` UUID pointing at
> an entry in `section_groups`. Overwrite `section_groups` with new
> UUIDs and all those published sections are orphaned — each section's
> `group` matches no band, so the live page renders blank/ungrouped
> until the next publish. A re-seed must never touch what's live; only
> `dms page publish` reconciles the draft pair into the published pair
> **together**, keeping their UUIDs consistent. This is the single most
> common way re-running a seed script blanks a previously-published page.

Once the groups exist, each section you create must include a
`group` field whose value is the UUID `name` of its band. See §5.2.

### 4.2.5 Per-section `size`, `padding`, and `height` overrides

Three fields on a section's `data.*` give per-section width, gutter,
and height control without touching the theme:

| Field | Type | What it does |
|---|---|---|
| `size` | string | The column span. Tessera's `pages.sectionArray` ships a 12-col grid (`"1"`..`"12"`); the codebase default ships `"1/3" \| "1/2" \| "2/3" \| "1"`. Omit to take the section's full width. |
| `padding` | **object** (string = legacy) | Per-side padding as **step keys** into `theme.paddings`: `{ top: '6', bottom: '4' }`. See the warning below — a Tailwind class string still *renders*, but the section-settings UI cannot round-trip it. |
| `height` | string | `'fill'` makes the section's grid cell **and** its chrome box `h-full` so it stretches to the row height. **Set `height: 'fill'` on every card in a multi-card row** (KPI strips, mode/feature/tile grids, a tall card beside a short one) so siblings render **equal height** instead of each shrink-wrapping its own content. Leave it **unset (auto)** for a full-width (`size:'12'`) section or any card that's alone in its row — there's nothing to match, and auto is the right default. (`resolveHeight` in the `sectionArray` component; falls back to `h-full flex flex-col` when the theme ships no `heights` map.) |

> ⚠️ **Write `padding` as a per-side OBJECT, not a Tailwind class string.**
> `resolvePadding` (`sectionArray.jsx:68`) returns a string as-is for BC, so a seeded
> `'pt-6 pb-4'` looks right on the page and the bug is invisible until an author opens
> the section's settings. The padding control stores
> `{ top, right, bottom, left }` of **step keys**, and reconstructs a legacy string with
> `parseLegacyPad` (`sectionMenu.jsx:1343`), which only understands `p-N` / `px-N` /
> `py-N` / `p[trbl]-N` **on the theme's own step ladder**. So `'pt-3 pb-1'` reads back as
> nothing (3 and 1 are not steps), the sides it can't parse display as the theme default,
> and **the first click an author makes rewrites the whole value as an object**, silently
> dropping whatever didn't parse.
>
> The addressable steps are the keys of `theme.paddings` — the library default (which
> mny, having no map of its own, inherits) is `'0' | '2' | '4' | '6' | '8'`. Anything else
> is not expressible; snap to the ladder rather than reaching for a literal class. A theme
> with no `defaultPaddingStep` emits nothing for an omitted side (so `{top:'6',bottom:'4'}`
> sets no x-padding, exactly like the string did); a theme that sets one defaults every
> unlisted side to it.
>
> Guard it in the builder so an off-ladder value fails loudly at build time rather than
> quietly at authoring time:
> ```js
> const PAD_STEPS = new Set(['0', '2', '4', '6', '8']);
> const pad = (sides) => { for (const [side, step] of Object.entries(sides))
>     if (!PAD_STEPS.has(String(step))) throw new Error(`padding.${side}: "${step}" is not a theme step`);
>   return sides; };
> ```
> (Found on the MitigateNY LHMP plan home, 2026-09-09 — reported by the owner as
> "the padding settings are malformed and not being read correctly by the UI".)

Seed-script example (from the Tessera seed script):
```js
{
  title: '',
  size: '8',        // 8 of 12 cols ≈ 67% wide
  padding: 'p-0',   // flush left with the LayoutGroup wrapper
  data: lexical([…])
}
```

The seed-loop reads these and passes them through:
```js
payload.size = s.size || '12';            // default full-width
if (s.padding != null) payload.padding = s.padding;   // per-side object of step keys
if (s.height != null) payload.height = s.height;   // 'fill' for equal-height rows
// A clean heuristic that bakes the rule in: any bordered card narrower than
// full-width sits beside siblings, so fill it; full-width singles stay auto.
if (s.border === 'full' && s.size !== '12') payload.height = 'fill';
```

Common patterns:
- **Hero / marketing intro**: `size: '8'`, `padding: 'p-0'` — flush-left
  narrow column, no gutter inside the unboxed `header` LayoutGroup.
- **Two-column data section**: two sections at `size: '6'` each in the
  same band — they sit side-by-side filling the row; add `height: 'fill'`
  to both so they're equal height.
- **Card grid (KPI strip, tile/feature row)**: N cards at the same `size`
  (e.g. four `size: '3'`), each with `border: 'full'` + **`height: 'fill'`** so
  the row reads as a tidy equal-height set, not ragged shrink-wrapped boxes.
- **Sidebar/main split**: `size: '3'` + `size: '9'`.
- **Default for everything else**: omit `size` (defaults to `'12'`,
  full-width) and omit `height` (auto — correct for full-width singles).

### 4.3 If sections look narrow / centred inside the band

If the seeded page renders with content as a thin centred column
inside an oversized parchment box, the problem is the **theme**,
not the seed script. The codebase default
`pages.sectionArray.styles[0].layouts.centered` caps section
content at `max-w-[1020px] mx-auto` — narrower than most brands'
LayoutGroup wrapper. The fix lives in the theme, not in any
section-group setting: see
[`translating-design-system-to-dms-theme.md` §3.1.55](./translating-design-system-to-dms-theme.md#3155-the-make-the-default-look-right-rule).

Don't compensate by flipping `full_width: 'show'` on every group
— that defeats the brand's intended grid constraint and forces
authors to remember the flag every time they add a band.

---

## 4.5 Copy and tokens are part of the design contract

The most common fidelity failure isn't layout — it's **text the design never
shows**. Three rules, learned from the TSMO-home hero (which shipped with ~3×
the design's text before review):

1. **The mockup's copy is the copy.** Transcribe headings, notes, badges, and
   meta lines *verbatim*. Do not invent explanatory text, expand abbreviations,
   add disclaimers, or append "helpful" qualifiers ("· selected year",
   methodology caveats, …). If a clarification feels necessary, it belongs on a
   methodology/about page — flag it in the task doc instead of writing it in.
2. **Strongly prefer existing tokens — match by inspection, not vibes.** For
   every text atom, find the token whose case/size/family matches the mockup
   (e.g. transportny: lowercase mono substat = `metaAccent`/`metaMD`, NOT the
   uppercase `metaSM`; bordered as-of badge = `chip`). Read the brand's
   `textSettings` FIRST and keep the list at hand while transcribing. Only when
   no token matches case+size+family is there a real token gap — add ONE token
   to the theme (with a comment naming the design role) rather than improvising
   with inline styles or the nearest-looking token.
3. **Component chrome must not add text the design doesn't show.** Filter
   attribution (`showAttribution`), column headers (`hideHeader`), section
   `title` labels, pagination info — every component emits optional text;
   default them OFF and enable only what the mockup shows. A data section that
   renders more words than its mockup counterpart is misconfigured, not
   "informative."

Also: **title + description blocks want `size` 6–8, not 12** (the measure
pattern, §5.6.7) — the designs cap ledes at ~640–760px; full-width prose reads
off-brand even with the right tokens.

---

## 5. Creating sections (draft only)

A section is a single editable block; it points at a component
(by `element-type`) and an `element-data` blob the component
renders.

### 5.1 Default invocation

```bash
dms section create marketing-homepage --pattern main \
  --data '{"group":"<section-group-uuid>","element":{"element-type":"lexical","element-data":"<json-string>"}}'
```

This creates a section row of type `main|component` and **adds it
to the target page's `draft_sections`**. Give the content in `--data`
with the nested `element` wrapper (§5.2). `--element-type` writes the
nested `data.element['element-type']` and merges into `--data`, so
`--element-type Card --data '{"element":{"element-data":"…"}}'` works; a
flat `element-type` / `element-data` in `--data` or `--set` is nested by
the CLI too. Without `--data` a section has a type and no content. It does **not** touch
the page's `sections` array — the human user runs
`dms page publish` to do that.

### 5.2 With initial content via `--data` — the nested `element` wrapper

For non-trivial sections, pass the full payload. **The shape
matters:** production sections store `element-type` and
`element-data` inside a nested `element: { ... }` wrapper, not at
the top level. The live `Section` component reads
`value.element['element-data']` — keys at the top level of `data`
are ignored by the renderer.

The minimum viable shape:

```bash
dms section create marketing-homepage --data '{
  "title": "",
  "type": "main|component",
  "group": "<section-group-uuid>",
  "parent": "{\"id\":\"<page-id>\",\"ref\":\"<app>+<pattern>|page\"}",
  "trackingId": "<uuid>",
  "element": {
    "element-type": "lexical",
    "element-data": "{\"bgColor\":\"rgba(0,0,0,0)\",\"text\":{\"root\":{\"children\":[{\"type\":\"heading\",\"tag\":\"h1\",\"children\":[{\"type\":\"text\",\"text\":\"Welcome\",\"version\":1}],\"version\":1}],\"type\":\"root\",\"version\":1}}}"
  }
}'
```

**The five fields the renderer needs at `data.*`:**

| Field | Type | What it is |
|---|---|---|
| `title` | string | **NEVER use the section Title setting. Ever. Always `""`.** (Owner rule, 2026-07-02 — no exceptions.) When non-empty it renders `ViewSectionHeader` (one of the page pattern's section components), a **hardcoded ≥50px uppercase `font-display` band** whose text style comes from `theme.heading[level]` — a map most themes don't define, so you get an unstyled label in a bulky fixed band that lays out badly and can't be themed. The same rule applies to **component-internal titles** (a Graph's `display.title`/`description`, a Card's header chrome): every heading/kicker/subtitle belongs in a **lexical section** — usually a fused header (§5.6.10) — where it stays author-editable text with brand tokens. Worked example: the landbank sold-by-year graphs ship a bare chart (`yAxis: {show: false}`, no `title`) under a fused `displaySM` + `proseXS` lexical header. |
| `type` | string | The component type — usually `{patternInstance}\|component` (e.g. `main\|component`) |
| `group` | string | UUID matching a `name` in the page's `draft_section_groups` |
| `parent` | JSON string | Stringified `{ id, ref }` pointing at the parent page |
| `trackingId` | UUID | Per-section identifier for diffing / cross-references |
| `element` | object | `{ 'element-type': '<lexical\|Card\|…>', 'element-data': '<json-string>' }` |

**Two critical gotchas:**

1. **`element-data` is a JSON *string*, not an object.** The
   server stores it stringified. If you build the payload in a
   script, `JSON.stringify` the inner state before assembling the
   outer payload.
2. **`parent` is also a JSON *string***, not an object — same
   reason.

The CLI flag `--element-type` writes the nested
`data.element['element-type']` and merges with `--data`; a flat
`element-type` / `element-data` given in `--data` or `--set` is nested
for you. `--title` / `--level` write the section's `title` / `level`,
and `title` stays `""` (the row above): leave `--title` out. The
content (`element-data`) still comes from `--data`.

Before creating any sections, ensure the page has at least one
`draft_section_group`. The script template in §7 does this
automatically. If you skip the group, sections will land in the
page's draft array but have no group to render into.

### 5.2.1 Editing & ordering sections AFTER creation

Three mechanics that aren't obvious and will cost you a round-trip each
if you miss them:

**`--set` cannot reach inside `element-data`.** Because `element-data`
is a stringified JSON blob (gotcha #1 above), a dot-path like
`--set element-data.display.yAxis.format=fnum` does **not** edit the
graph's format — it silently writes a *new* top-level
`data.display.yAxis.format` key that the renderer ignores. To change any
nested setting (a graph's `display.yAxis.format`, a Card column's
`type`, a Spreadsheet's column SQL, …) you must **parse → modify →
re-stringify → write the whole `element`**:

```bash
dms section dump <id> | python3 -c "
import json,sys
d=json.load(sys.stdin); data=d['data']
ed=json.loads(data['element']['element-data'])
ed['display']['yAxis']['format']='fnum'        # the real edit
data['element']['element-data']=json.dumps(ed)
open('/tmp/sec.json','w').write(json.dumps(data))
"
dms section update <id> --data "$(cat /tmp/sec.json)"
```

`--set` is only safe for keys that live at the **top level of `data`**
(`title`, `size`, `group`, `bg`, `border`, `padding`, `height`, …) — those
are real object keys, so the read-modify-write merge reaches them.

**`section create` appends to the end of `draft_sections`.** The render
order *within a band* is the order of ids in the page's `draft_sections`
array — not creation time, not `index`. So to **insert or interleave**
new sections (e.g. drop a header lexical *above* an existing data section
and a footnote *below* it), create them (they land at the end), then
**reorder the array** with a full-replace of that one key:

```bash
# fetch order, splice the new ids into place, write it back
dms page update <page-id> --data '{"draft_sections":[
  {"id":"<id-a>","ref":"<app>+<pattern>|component"}, … ]}'
```

`--data` shallow-merges at the top level, so replacing `draft_sections`
preserves every other page key. (Group/band order is separate — that's
`index`/`position` on `draft_section_groups`, §4.2.)

> ⚠️ **Write `draft_sections` (and `draft_section_groups`) with `page update
> --data`, NEVER `--set`.** `--set` does a lodash deep-merge, which merges
> **arrays by index** rather than replacing them — so re-running a build script
> *accumulates* entries (duplicate or stale section refs) instead of replacing
> the list. Duplicate refs → duplicate React keys → the page churns/re-renders →
> a section's UDA data request is invalidated before it resolves → **the cards
> render blank**. This presents *identically* to a data-binding failure and is
> brutal to diagnose. `--data` replaces the whole array cleanly while preserving
> the page's other keys. Idempotent builders should always full-replace
> `draft_sections` (clear → create sections → write the new id list with `--data`).

**Removing a section's rendered title.** A section renders its `title` as
a heading above the component (the section component's `showHeader`). To drop that
heading — e.g. to convert a bare data Spreadsheet into a mockup-faithful
section whose framing comes from sibling lexical header/footnote sections
— clear it: `dms section update <id> --set 'title='` (`title` is
top-level, so `--set` reaches it). Then add the eyebrow/heading/prose as
their own `lexical` sections (§5.6.6) ordered around it via the reorder
above. This "clear title + frame with lexicals" pattern is how the
MAP-21 §04/§05 data tables got their `// 04 · Regional` kicker + question
heading + scoring footnote without baking chrome into the table.

**Removing a section: `section delete` is broken — orphan it instead.**
`dms section delete <id>` currently 500s server-side (`change_log.app`
not-null). You don't need it: a section renders **only** because its id is in
the page's `draft_sections`, so to remove one, **drop its id from
`draft_sections`** (full-replace with `--data`, as above). The orphaned row
stays in the DB but no longer renders — harmless for a draft dev page. This is
also how idempotent builders "wipe": clear `draft_sections` to `[]`, then
recreate. (Don't try to clean up the orphans; there's no working delete.)

### 5.3 Common element types

| `element-type` | Use for | `element-data` shape (top-level keys) |
|---|---|---|
| `lexical` | Prose, headings, bullet lists, code blocks, images. The workhorse. | `{ bgColor, isCard, showToolbar, text: { root: {…lexical state…} } }` |
| `Card` | Data-bound card grid (the most important DMS section). Reads columns from a source/view; configured per-column in the toolbar. | Source binding, columns, cellsGridSize, etc. See [`card-layout.md`](./card-layout.md). |
| `Header` | Page header band (title + breadcrumb + buttons). | `{ title, subtitle, buttons }` |
| `Spreadsheet` | Tabular view of data rows. | Source binding, columns. |
| `Graph` | Chart over a data view. | Source binding, chart type, axes. |
| `Map` | MapLibre map (DAMA-backed). | Source binding, layers, viewport. |
| `Selector` | Filter / selector chrome on a data view. | Source binding, control list. |

For new section types, see [`creating-page-section-components.md`](./creating-page-section-components.md).
For Card configuration depth, see [`card-layout.md`](./card-layout.md).

**Matching a design's spacing.** A Card's default grid spreads cells across equal fractions, so a
transcribed header/meta row reads far airier than the mockup. To reproduce a design's tight spacing,
drive `cellsTracksTemplate` (content-width `max-content` tracks + a trailing `1fr`), `cellsPadding: 0`,
and a small `cellsGridGap` — see the **"Tight inline meta / header row"** recipe in
[`card-layout.md`](./card-layout.md#recipes). When the layoutGroup band already provides the surface
(e.g. a `header` band), give the section a bare extra (`{}`, no `bg`/`border`) so you don't double-box.

#### 5.3.1 Getting the small details right — spacing and type

**This is the step everyone skips, and it is the step that decides whether the page
looks like the design.** A page can have every section present, every source bound and
every column mapped, and still read as obviously-not-the-design. Every time that has
happened on a real build, the cause was the same short list:

| Symptom | Actual cause |
|---|---|
| Everything is airier than the mockup; the page is 1.5–3× too tall | Card cells defaulted to equal fractions + theme cell padding; nothing set `cellsTracksTemplate` / `cellsPadding` / `cellsGridGap` |
| Type is *close* but wrong — weight, tracking, case, or size off by a step | Column left on the theme's ambient default instead of naming a `valueFontStyle` / `headerFontStyle` token |
| A list renders as rows where the design has a **grid of cards** | `cardsGridSize` left at 1; the mockup's repeated unit was read as "a row" rather than "a card" |
| The mockup's number-above-label stat renders label-above-number | `display.reverse` not set |
| Two adjacent cards read as one box, or one box reads as two | Section-level border/radius/bg not coordinated across the fused sides |

None of these are visible from a config diff. They are only visible **side by side**,
which is why the fidelity step is a measurement, not a reading.

**Do this before declaring a page done:**

1. **Shoot the mockup and the live page side by side** with
   a Playwright helper (`card-shot.mjs`, described in
   [`transcribing-a-design-card-to-dms.md`](./transcribing-a-design-card-to-dms.md) Step 4) — it prints
   `height: live is N% of the design's`. That single number is the fastest
   fidelity signal there is: anything outside roughly 90–110% means a
   structural miss (usually rows-vs-grid or distributed slack), not a
   nudge. Fix structure first; never tune padding to close a 50% gap.
2. **Work the per-atom inventory table** in
   [`transcribing-a-design-card-to-dms.md`](./transcribing-a-design-card-to-dms.md).
   That skill is the authority for this layer: it walks design atom → Card
   setting → column type, one row per visual element, and its decision ladder
   (configure the Card → add a column type → enrich the theme → only then a
   component) keeps the fix at the lowest rung that works.
3. **Name the type token explicitly.** A design's card typography is a spec, not
   an accident — mono-uppercase eyebrow at one size, title at another, meta at a
   third. Set `valueFontStyle` / `headerFontStyle` per column to a `textSettings`
   token rather than inheriting whatever the theme's structural keys happen to
   carry. Ambient typography on structural keys collides with per-column tokens
   and resolves by *stylesheet order, not author intent*.
4. **Check the theme is on the v2 card layout model** (`layoutModel: 'v2'` +
   `cellGutter`) before spending time on spacing. Under v1 the grid distributes
   slack between card rows and every cell carries a transparent border, so a
   mockup cannot be reproduced faithfully however carefully you configure the
   section — see the two-model table in [`card-layout.md`](./card-layout.md).
   If the theme is still v1, that is the finding; migrate the theme rather than
   compensating page-by-page.

Budget for this. On a multi-page build the fidelity pass is comparable in size to
the wiring pass, and it is much cheaper to do per-page while the design is fresh
than as one sweep at the end.

### 5.4 Lexical content — the minimum viable JSON

The Lexical editor stores its state as a node tree under
`element-data.text.root`. A simple "heading + paragraph" page
looks like this:

```json
{
  "bgColor": "rgba(0,0,0,0)",
  "isCard": "",
  "showToolbar": false,
  "text": {
    "root": {
      "type": "root",
      "version": 1,
      "direction": null,
      "format": "",
      "indent": 0,
      "children": [
        {
          "type": "heading",
          "tag": "h1",
          "version": 1,
          "direction": null,
          "format": "",
          "indent": 0,
          "children": [
            { "type": "text", "version": 1, "detail": 0, "format": 0, "mode": "normal", "style": "", "text": "Page title" }
          ]
        },
        {
          "type": "paragraph",
          "version": 1,
          "direction": null,
          "format": "",
          "indent": 0,
          "textFormat": 0,
          "textStyle": "",
          "children": [
            { "type": "text", "version": 1, "detail": 0, "format": 0, "mode": "normal", "style": "", "text": "Lead paragraph." }
          ]
        }
      ]
    }
  }
}
```

Node types you'll commonly need: `heading` (with `tag: h1`..`h6`),
`paragraph`, `list` (with `listType: bullet | number`), `listitem`,
`code`, `quote`, `link`, `text` (with optional `format` bits for
bold=1, italic=2, underline=8, etc.). Inspect an existing Lexical
section with `dms section dump <id>` to see a concrete example.

A helper for building these trees is included in the seed script
template (§7).

### 5.5 Card sections — the basic recipe

A Card section needs a Source binding to render anything
meaningful. If your design system pages depict data-card grids
but you don't yet have a Source set up:

1. **Leave a Lexical placeholder** that describes the intended
   Card content. Tag it `[Card placeholder]` so a human can
   easily find it later.
2. **Once the Source exists**, swap the placeholder for a real
   Card section: `dms section create <page> --data
   '{"group":"<uuid>","element":{"element-type":"Card","element-data":"<config-pointing-at-source, as JSON text>"}}'`,
   then delete the placeholder.

For Card configuration knobs (columns, spans, fonts, formatFns,
cardsGridSize, cellsGridSize), see [`card-layout.md`](./card-layout.md).
That skill covers everything authors can do without writing code.

### 5.6 Lexical seed helpers — the full set

The seed-script template (§7) defines a small library of
lexical-state builders. These are the canonical helpers; copy
them to any new seed script. The earlier `text()`/`para()`/`head()`/
`list()`/`quote()` cover the basics; these three are the additions
the recent Tessera work shipped.

| Helper | What it emits | Use for |
|---|---|---|
| `text(t, format?)` | `{ type: 'text', text: t, format }` | A single text run. `format` is the Lexical bitmask: `1`=bold, `2`=italic, `4`=strikethrough, `8`=underline, `16`=code. Combine with `\|` for multiple. |
| `para(...kids)` | `{ type: 'paragraph', children }` | Default paragraph. Inherits the brand's body styling. |
| `head(tag, t)` | `{ type: 'heading', tag, children: [text(t)] }` | h1–h6 heading. The brand's lexical theme maps each tag to a display token (Tessera: h1→displayHero 76px, h6→displayXS 18px). |
| `list(ordered, items)` | `{ type: 'list', listType, tag, children: [{type:'listitem',...}] }` | UL (`ordered=false`) or OL (`ordered=true`). |
| `quote(t)` | `{ type: 'quote', children: [text(t)] }` | Block quote. Brand themes typically map this to `displayItalicMD` (large italic display). |
| **`styled(styleKey, ...kids)`** | `{ type: 'styled-paragraph', styleKey, children }` | A paragraph carrying a brand textSettings token key (`'displayHero'`, `'proseLG'`, `'metaSM'`, etc.). The `StyledParagraphNode` resolves the key → className at render via `theme.textSettings.styles[0]`. See [`translating-design-system-to-dms-theme.md` §3.1.4 Approach B](./translating-design-system-to-dms-theme.md#314-exposing-named-text-styles-to-lexical-authors). |
| **`button(linkText, path, styleName, keepSearchParams)`** | `{ type: 'button', linkText, path, style, keepSearchParams }` | Inline `ButtonNode` whose `style` matches one of the brand's `theme.button.styles[].name` entries (Tessera: `'default'` \| `'plain'` \| `'active'` \| `'danger'`). The node renders via `UI.Button` from `ThemeContext` — view-mode click uses `useNavigate()` for internal paths and `window.open(_, '_blank')` for external URLs. |
| **`layout(templateColumns, columns)`** | `{ type: 'layout-container', templateColumns, children: [layout-items] }` | A column layout (Lexical's LayoutContainerNode). `templateColumns` is a Tailwind grid-cols class string (e.g. `'grid-cols-1 md:grid-cols-2'` or the tighter `'grid-cols-1 md:grid-cols-[max-content_max-content_1fr]'` for side-by-side CTAs). `columns` is a 2D array — outer = one entry per column, inner = the lexical nodes in that column. The helper wraps each column array in a LayoutItem. |

> **A `button` node with empty `linkText` renders the word "submit"**, and its `icon` alone doesn't
> make an icon-only button. For icon rows (social links), give each button a text label. Found
> 2026-11-13 on the Weather & Climate Analytics footer.

### 5.6.5 Side-by-side content: section grid vs. Lexical layout-container

For "two things next to each other," DMS gives you two
mechanisms — pick the right one for the right granularity.

| Mechanism | When to use | What you get |
|---|---|---|
| **Multiple sections at fractional `size`** in the same section_group (band) | Two doors, three quotes, four footer columns, side-by-side cards — each item is its own self-contained, independently-editable thing | Each "column" is a real Section with its own toolbar, drag handle, delete/move affordances. Authors add/remove columns by adding/deleting sections. |
| **Lexical `LayoutContainer` inside one section** | A row of inline elements that belong to one editable block — most commonly a button row at the bottom of a paragraph block | One section, one Lexical state; the columns are nested elements inside the rich-text JSON. |

**Rule of thumb:** if the "columns" are *content-coherent units*
the author would want to move/copy/edit independently, use
multiple sections. If they're *layout-fragments of one block*
(e.g. the buttons under the hero paragraph), use a Lexical layout
container.

#### Section-grid pattern (the recommended default)

Tessera ships a 12-column grid. Any combination of section
`size` values that sums to 12 lays out side-by-side in the same
band:

```js
// Two doors band — intro section spans full, then two columns side-by-side
{
  displayName: 'Two doors',
  theme: 'content',
  position: 'content',
  sections: [
    { title: '', size: '12', data: lexical([
        styled('metaSM', text('Two doors')),
        head('h3', 'Run it yourself, or let us run it.'),
    ])},
    { title: '', size: '6', data: lexical([ /* …Self-host… */ ])},
    { title: '', size: '6', data: lexical([ /* …Hosted…    */ ])},
  ],
},
```

Common splits:
- **6 + 6** → two equal columns (self-host + hosted, image + caption)
- **4 + 4 + 4** → three equal columns (quote grid, KPI strip)
- **3 + 3 + 3 + 3** → four equal columns (footer link lists)
- **8** alone → narrow left-aligned column (theory band where empty
  right space is part of the design — no filler section needed)
- **8 + 4** or **9 + 3** → asymmetric (sidebar + main, lede + meta)

#### Lexical layout-container pattern (inline, within one section)

For inline rows that belong to a single editable block (the
"two CTAs immediately after a paragraph" pattern), use the
seed's `layout()` helper inside a single section's lexical data:

```js
{ title: '', size: '8', data: lexical([
    styled('metaSM', text('Tessera · v0.1 preview')),
    head('h1', 'The shape of your data is the shape of your site.'),
    styled('proseLG', text('One typed row that can be a page…')),
    // CTAs inside the same section as the hero text — they're part
    // of the hero block, not a separate band.
    layout('grid-cols-1 md:grid-cols-[max-content_max-content_1fr]', [
      [para(button('See it run · wcdb.fm →', '#', 'default'))],
      [para(button('Host your own →',          '#', 'plain'))],
      [para(text(''))],
    ]),
])}
```

#### ⚠ A `templateColumns` class only works if the literal exists in a SCANNED source file

`layout()`'s `templateColumns` is a **Tailwind class string**, and Tailwind 4 generates a rule only
for class literals it finds while scanning the project's source — it never sees your DMS content. So
an arbitrary value like `md:grid-cols-[1fr_auto]` that appears **nowhere in a tracked file** produces
no CSS at all, and the container silently falls back to a single column. It fails as a *layout* bug
(the right-hand item drops below the left one), not as an error, and it is invisible in the JSON.

Two things make this easy to get wrong:

- **A seed script under `scratchpad/` does not count.** `scratchpad/` is gitignored and Tailwind
  respects `.gitignore`, so writing the class in your builder does not make it exist.
- **Markdown counts.** Tailwind scans `.md` too, so `md:grid-cols-[max-content_max-content_1fr]`
  works *because this skill file mentions it* — which is a fragile reason for a page to render.

Before using an arbitrary `grid-cols-[…]`, grep for the exact literal:

```bash
grep -rn 'md:grid-cols-\[1fr_auto\]' src/ | grep -v scratchpad
```

If it isn't there, either use a standard utility pair (`grid-cols-1 md:grid-cols-2`,
`grid-cols-2 md:grid-cols-4` — always generated), pick an arbitrary value that a tracked file already
uses, or add the literal to a tracked file (the brand theme is the natural home) in the same change.
Measured on the MitigateNY LHMP plan home, 2026-09-09: `md:grid-cols-[1fr_auto]` on a band header
stacked its right-aligned link under the title; swapping to `md:grid-cols-[1fr_240px]` (present in a
tracked wcdb mockup) fixed it with no other change.

#### Col offset — use an empty filler section

DMS's section-array doesn't support a `col-start` or `offset`
property today; sections fill the grid in source order, left to
right. To **offset** a narrow section so it sits centered or
right-aligned in its band, prepend an empty filler section with
the appropriate size:

```js
// Theory band — narrow centered column
sections: [
  // Empty (2) + content (8) + remaining 2 implicit on the right
  // = visually centered between cols 3-10.
  { title: '', size: '2', data: lexical([para(text(''))])},
  { title: '', size: '8', data: lexical([ /* …theory content… */ ])},
],
```

Common offset patterns (totals always ≤ 12; remaining cols are
implicit empty space on the right):

| Layout | Filler + content | Visual placement |
|---|---|---|
| Left-aligned narrow | nothing + size 8 | Left of band, 4 cols empty on right |
| Slightly offset | size 2 + size 8 | Cols 3-10, 2 empty on each side |
| Centered narrow | size 3 + size 6 + size 3 | Cols 4-9, balanced empty space |
| Right-aligned | size 4 + size 8 | Right of band, 4 empty on left |

The filler section's content is a single empty paragraph
(`lexical([para(text(''))])`). It takes grid space, renders no
visible content, no border, no padding — just an invisible spacer.

#### Section borders — the brand's hairline divider

For side-by-side sections that should read as *distinct cards*
inside the same LayoutGroup (e.g. self-host vs hosted), set
`border: 'full'` on each:

```js
{ title: '', size: '6', border: 'full', data: lexical([ /* …self-host… */ ])},
{ title: '', size: '6', border: 'full', data: lexical([ /* …hosted…    */ ])},
```

The available border keys (from `theme.pages.sectionArray.styles[0].border`):

| Key | Brand effect |
|---|---|
| `'none'` (default) | No border. |
| `'full'` | Hairline frame on all four sides. The default workhorse for cards. |
| `'openLeft'` | Frame on top/right/bottom, open on left. For cards that share an edge with the band's left wall. |
| `'openRight'` | Frame on top/left/bottom, open on right. |
| `'openTop'` / `'openBottom'` | Frame open on top or bottom. |
| `'borderX'` | Vertical borders only — left and right rule. Useful as a column separator. |

Tessera's color palette uses `groutLight` for these. Themes can
extend the map with brand-specific border keys (e.g. accent-colored,
dashed) — see the `border` object in the brand's
`pages.sectionArray.styles[0]` override.

#### Lexical horizontal rules — content separators inside a section

For visual separation *inside* a single section (between a column
group and a colophon, between a section heading and its body, etc.),
use a Lexical horizontal rule. The seed helper:

```js
const hr = () => ({ type: 'horizontalrule', version: 1 });
```

The rule renders as a styled `<hr>` element. Themes control the
look via `theme.lexical.styles[0].hr_base` and `hr_after` — tessera
uses a 1px groutLight line with `my-6` vertical breathing room.

Example — colophon section with a separator above the copyright:

```js
{ title: '', size: '12', data: lexical([
    hr(),
    styled('metaSM', text('© 2026 Tessera contributors · AGPL-3.0 (engine) · MIT (themes)')),
])},
```

If you find yourself wanting a divider *between* two sections (not
inside one), don't use an HR — use a `border` on one of the
neighboring sections instead (`'openTop'` or `'openBottom'`), or
let the LayoutGroup's natural padding/shadow handle it. HRs are
for in-content separation, not for section boundaries.

#### Don't over-use Lexical layout-container

The Lexical layout-container is *only* the right tool when the
content of all columns must live in one section. Otherwise prefer
the section-grid: it's discoverable in the page-editor UI
(authors see + Add section, drag/drop, etc.), each section has
clean drag-and-drop ordering, and the visual grouping in the
LayoutGroup's parchment surface comes for free.

**Worked example: marketing-homepage's six bands use both
patterns.** Hero uses Lexical layout-container for its two
CTAs (one block). Two doors / In use / Site footer use the
section-grid pattern (one section per item). Theory uses neither —
it's just a single narrow section at `size: '8'`, leaving the
right ~33% of the band visibly empty (no filler needed, the
LayoutGroup wrapper absorbs the empty space).

### 5.6.6 Brand-purpose text tokens (e.g. `eyebrow`)

Some design systems' typography ramps don't cleanly cover every
visual role. A common case is the **eyebrow** — the small mono
kicker that sits above section headings (`SURFACES`, `TWO DOORS`,
`IN USE`, `THEORY` in the Tessera mockup). It differs from a
generic small-mono `metaSM` token in three concrete ways:

1. **Lighter color** (e.g. `fog`, not `graphite`).
2. **Tighter bottom margin** (`mb-2`) so the eyebrow sits close
   above its heading instead of leaving a paragraph-default gap.
3. **A small brand mark via `::before`** — the recurring oxide
   square / dot / hairline that appears before the eyebrow text in
   the design. Implemented as Tailwind utility classes on the
   token itself:

   ```js
   eyebrow: `${FONT_MONO} text-[11px] uppercase text-[${c.fog}] mb-2 flex items-center
             before:content-[''] before:inline-block before:w-2 before:h-2 before:bg-[${c.oxide}] before:mr-2`,
   ```

When the design uses a recurring purpose-built treatment like
this, **add a dedicated token** rather than asking authors to
combine `metaSM` + an inline icon + a CSS override. Register it
in `theme.textSettings.styles[0]` and add the key to
`textSettings.options.slashKeys` so it surfaces as `/Style:
eyebrow` in the Lexical menu. Then call `styled('eyebrow', ...)`
in the seed wherever the design has a section eyebrow.

The library's default `textSettings` ships an `eyebrow` key (the `t-metaSM` label in a quieter
colour), so every theme has one to restyle. Through the connector, a paragraph line written
`{style=eyebrow} Fresh from the oven` in `section_add`'s Markdown is that styled paragraph
(§5.7.2); `section_types { pattern }` lists the theme's text styles.

This is the "enrich the platform" move from
the author-empowerment principle (an author with admin access should be able to do almost
everything a developer can, so enrich the shared primitives instead of writing one-off
components):
one new token in the theme, every future page benefits. The
alternative (a custom React component for the eyebrow) would lock
the treatment behind code.

### 5.6.6b Compound band headers — the FLAT shadow-root rule (get it right on the first pass)

Most dashboard pages open each band with a **compound numbered header**: a gold
`// 0N` kicker eyebrow ROW (kicker | descriptor | optional right-aligned link)
stacked **above** a `displaySM`-sized title and a `proseSM` subtitle. The correct
structure is **flat** — one `layout-container` holding the eyebrow's column items,
then the title and subtitle as **root siblings** of that container (NOT inside it):

```js
function numberedHeader(num, descriptor, heading, prose, link) {
  const cols = link ? 'items-center grid-cols-[auto_1fr_auto] gap-x-3'
                    : 'items-center grid-cols-[auto_1fr] gap-x-2';
  const items = [litem(styled('kicker', `// ${num}`)), litem(styled('metaSM', descriptor))];
  if (link) items.push(litem(para(button(link.text, link.path))));
  const kids = [lcontainer(cols, ...items), styled('displaySM', heading)]; // ← container + title are SIBLINGS
  if (prose) kids.push(styled('proseSM', prose));
  return lexEl(...kids);
}
```

**The trap (why this fails on the first pass, every time):** both
`LayoutContainerNode` and `LayoutItemNode` return `isShadowRoot() → true`. If you
**nest** a container inside an item (e.g. an eyebrow row *inside* a column of an
outer container), Lexical's normalization hoists/mangles the nested shadow root at
**render time** — the header paints empty or scrambled, even though the JSON
serialized fine and the build logged success. The bug is invisible until you look at
the live page. Keep the nesting depth at exactly one: **one container, whose items
are leaf `styled(...)`/`para(...)` nodes** — never a container within an item.

The common first-pass mistakes (all observed, all required a redo): kicker placed to
the *right* of the title instead of above it; `head('h2')` (28px) instead of
`styled('displaySM')` (the 22px house band-title); and the nested-shadow-root form
above. Match the verified house convention: **eyebrow row → `displaySM` title →
`proseSM`**, flat.

**Don't re-derive this per build — share it.** This header recipe was rebuilt from
scratch on every dashboard and got it wrong on the first pass each time, because the
corrected helper lived only in one page's build script. Extract `numberedHeader` (and
the `styled`/`litem`/`lcontainer`/`lexEl` primitives, plus any `graphHeader`/footer
helpers) into a **shared module that every page builder imports** — identical code
yields identical, correct output, and the fix lands once for all future pages. A cheap
offline guard catches a regression before it reaches the page:

```js
// throw if any layout-container sits inside another shadow root (the render-time trap)
function assertFlatHeader(el) {
  const SHADOW = new Set(['layout-container', 'layout-item']);
  (function walk(n, underShadow) {
    if (n.type === 'layout-container' && underShadow)
      throw new Error('nested layout-container inside a shadow root — Lexical will mangle it');
    for (const c of (n.children || [])) walk(c, underShadow || SHADOW.has(n.type));
  })(JSON.parse(JSON.stringify(el)).text.root, false);
}
```

### 5.6.7 Narrower-than-full intro sections (the "measure" pattern)

Body paragraphs at the full 12-col width of a band can read as
too wide — long line-lengths break the design's intended measure.
The design mockup for Tessera's "Surfaces" intro shows the body
text at roughly 9/12 of the band width, leaving ~3 cols of
empty space on the right.

The fix is just a smaller `size` on the intro section:

```js
{
  displayName: 'Surfaces',
  sections: [
    // Intro: narrower than the band (9 of 12) → measure-controlled body.
    // The next section's default size 12 forces a row break, so the tile
    // section below renders full-width on its own row.
    { title: '', size: '9', data: lexical([
        styled('eyebrow', text('Surfaces')),
        head('h3', 'One representation. Many renderings.'),
        para(text('A page is a row. A chart is a row. …')),
    ])},
    // Tiles below — full width via the band's defaultSize ('12').
    { title: '', data: lexical([ /* …tiles… */ ])},
  ],
},
```

Use the same pattern for any "lede + supporting content" rhythm
where the lede should sit in a narrower column than the
supporting block below it. Sizes 7–9 are the typical range for
"reads as narrower without looking under-sized." The empty cols
on the right are intentional — don't fill them with a placeholder
section.

### 5.6.8 Mixed inline italic / roman inside one styled heading

The `styled(...)` helper applies a single token (and thus a
single font-style) to the whole paragraph. For a heading that
mixes italic and roman within one line — like the design's

```html
<h2 class="t-displayItalicLG"><em>On placing</em> — an essay on
why a typed row is the right primitive for a data-driven site.</h2>
```

— use **multiple text runs with per-run `format` bits**. Italic
is `format: 2` in Lexical's bitmask:

```js
styled('displayItalicLG',
  text('On placing', 2),                         // italic run
  text(' — an essay on why a typed row…'),       // default-format run
),
```

The paragraph-level token sets the family / size / leading; the
per-run `format` toggles italic on just the spans you want.
Use the same approach for inline bold (`1`), inline code (`16`),
or any combination via bitwise-or (`text(s, 1|2)` = bold italic).

This is also the right call when the design has a wholly roman
heading that needs *one* italic phrase, or vice-versa. Don't reach
for two stacked `styled(...)` paragraphs — that breaks the line
into two visual lines and loses the design's inline reading.

### 5.6.9 `rowspan` — one tall card beside a stacked column

The `size` splits above all assume each row sums to ≤12 and the next row wraps.
But some mockups put **one tall card next to a column of shorter stacked cards**
(e.g. MAP-21 §03: a `col-span-7` "two-prong test" card beside a `col-span-5`
column holding three small cards). A flat row-wrapping grid can't express that —
the right-hand cards would wrap *under* the tall card, not stack beside it.

Sections carry a **`rowspan`** field alongside `size` (read via
`theme.pages.sectionArray.rowspans["N"].className` → `md:row-span-N`). Give the
tall card a `rowspan` equal to the number of cards stacking beside it, and CSS
grid auto-placement fills the rest of the column:

```js
sections: [
  { title:'', size:'12', data: lexical([ /* kicker + h2 */ ]) },          // full-width heading row
  { title:'', size:'7', rowspan:'3', border:'full', data: lexical([…]) }, // tall left card, spans 3 rows
  { title:'', size:'5', border:'full', data: lexical([…]) },              // right card 1 → col 8–12, row 2
  { title:'', size:'5', border:'full', data: lexical([…]) },              // right card 2 → row 3
  { title:'', size:'5', border:'full', data: lexical([…]) },              // right card 3 → row 4
]
```

The left card occupies cols 1–7 across rows 2–4; the three `size:5` cards
auto-flow into cols 8–12, one per row. (Heights won't be pixel-identical to a
hand-nested flex column, but the structure matches and stays fully author-editable.)

### 5.6.10 Card chrome is a section setting (gap-0 + inner box), not Lexical content

A recurring trap when matching a mockup: a Lexical section renders **flowing rich
text** — it has `heading`/`paragraph`/`list`/`quote`/`code`/`image`/`horizontalrule`/
`icon`/`layout-container` nodes and the block-level `StyledParagraphNode` (the
`styled('key', …)` helper), but it has **no inline styled span** (no lettered-badge
node). So don't try to produce a circular "A"/"B" badge from inside Lexical. Instead:

- **Card chrome (border / radius / background)** is a **per-section layout setting**,
  applied by the section on an **inner box** *inside* the section's gutter padding
  (Settings → Layout → Border / Radius / Background). The grid is `gap-0`; the section
  **padding is the gutter**. So ANY component (lexical, graph, spreadsheet) becomes a card
  by setting its section's border/radius/bg — no lexical "card style" needed. See the
  section layout model in
  [`translating-design-system-to-dms-theme.md` §3.1.58](./translating-design-system-to-dms-theme.md#3158-the-section-layout-model--gap-0-padding-gutters-inner-box-chrome).
- **A card shadow is a section setting too**: the section's `shadow` names a key of the theme's
  `pages.sectionArray` `shadows` (the library offers `none`, `sm`, `md`; a design's signature shadow,
  a hard offset say, is a key the theme adds, e.g. `cutout`). Settings → Shadow in the editor,
  `section_add { shadow: "cutout" }` through the connector, `"shadow": "cutout"` in `--data`. Never put
  a shadow class in Lexical content or in the theme's legacy `border` presets, which new sections never read.
- **RULE — border + radius come from the SECTION, and there is ONE radius.** Every card-like unit
  (Card, lexical, graph) takes its border and corner radius from its **section** chrome, at the
  theme's single radius value — transportnyv2's `radiusCorners` is **8px**. Never hardcode a
  different radius on a component: a mockup drawn at `rounded-[10px]` must be brought to **8px** to
  match the theme, and you never add `rounded-*`/`border` inside a section's content to fake a card.
  (The lexical component used to ship its own `rounded-[10px]` view container and the Card its own
  `rounded-[8px] bg-white` shell — both were removed so the section is the single source.)
  **Single- vs multi-card:** the section owns the chrome only when it renders **one** card (the
  section *is* the card). A **multi-card grid** (one section, many cards via data rows /
  `cardsGridSize`) needs **per-card** chrome — the section is a single box *around* the grid and
  can't draw the borders *between* cards. There the per-card border is the Card's `cardBorder`
  flag and the per-card rounding/fill is the Card's too. So: single-card → section `Border`/
  `Radius`/`Background`, no `cardBorder`; multi-card → `cardBorder` + per-card rounding/fill.
- **A lexical card has NO per-cell padding — that's a `Card`-section feature.** Inside a
  lexical card, the *inner* padding is the global `theme.richtext.contentPadding` (default
  `p-4`, not per-section), and the *vertical spacing between text lines* is the global lexical
  `paragraph` margin (transportny: a tight `mb-1`) plus whatever vertical margin the
  `styled('key', …)` token carries. So to space the lines of one lexical card without
  disturbing others, put the margin on a token that's **exclusive to that card** (e.g. a
  `statNum` token used only on stat cards: `… mt-2! mb-2.5!`) — shared tokens (`metaSM`,
  `prose`, …) would shift every other use. When you need true **per-cell** padding
  (`cellPadding`/`cellPaddingTop`/`…`), that only exists on a real **`Card`** section —
  see [`card-layout.md`](./card-layout.md) — which needs a data source (or the blank-row
  fallback for static values); for static marketing stats a lexical card + an exclusive
  token is usually the lighter call.
- **N sections fused into ONE "compact card" (the workhorse compound unit).** This is *the*
  pattern for building a rich card out of heterogeneous parts — a lexical title/hero + a
  **Spreadsheet** of rows + a **Card** stat strip + a **Graph** footer all reading as a single
  bordered card. It's used all over the TSMO pages. Stack the sections adjacent in the band, give
  them all `bg:"white"`, and coordinate the **object-shaped** `border` / `radius` / `padding`
  fields so the inner boxes touch into one continuous card:
  - **Top** section: `border:{top:true,left:true,right:true}`, `radius:{tl:true,tr:true}`, `padding:{bottom:"0"}`.
  - **Middle** section(s): `border:{left:true,right:true}`, `padding:{top:"0",bottom:"0"}` — verticals only, no shared-edge gutters. Repeat for as many middle parts as the card has.
  - **Bottom** section: `border:{left:true,right:true,bottom:true}`, `radius:{bl:true,br:true}`, `padding:{top:"0"}`.

  These are the same `border`/`radius`/`padding`/`bg` keys the §4.2.5 seed-loop already passes
  through (`for (const k of ["border","radius","padding","height","bg"]) …`) — note `border`/
  `radius`/`padding` here are **objects** (per-side / per-corner flags + per-side padding
  overrides), not the string `border:"full"` form. Set any internal section's `title` to `""` so
  no label band breaks the card. Worked examples: TSMO congestion §… (lexical header → Graph →
  lexical footnote, fused); the site-management control room's per-pattern cards (a lexical
  identity header fused to a `Spreadsheet` of that pattern's pages). The earlier two-section
  lexical-`Card`+`Graph` (MAP-21 §02) is just the N=2 case of this.
- **Card titles come from a fused lexical title section — NEVER the section `title` field.** The section
  `title` is deprecated (see §5.2: it renders a bulky, unthemeable ≥50px uppercase band). To give a
  card a title ("Gates", "Work completed"), make it the **top** section of a compound card: a tiny
  `lexical` section holding a `styled('kicker'|'displaySM', …)` title, with `title:""`, `border:{top,
  left,right}`, `radius:{tl,tr}`, `padding:{bottom:"0"}`, `bg:"white"`; then the data section (Card/
  Spreadsheet) below it gets `border:{left,right,bottom}`, `radius:{bl,br}`, `padding:{top:"0"}`,
  `bg:"white"`. Because the band grid is **gap-0**, this also works for **side-by-side** titled cards
  (e.g. an 8-col and a 4-col card in the same row each as a title+body pair) — emit them in row order
  (`titleA8, titleB4, bodyA8, bodyB4`) so each body lands directly under its title. Give the bodies
  `height:"fill"` so paired cards' bottoms align.
- **Colored dots / simple inline marks** → a Lexical text run with an inline `style`
  (`color:#10B981`) on a `●`, or the `icon` node — inline before a label.
- **Icon *chip* (a colored/tinted square holding an SVG, e.g. a product-card icon)** → the
  `icon` node takes an optional **`styleKey`**: `{ type:'icon', iconName:'Activity', styleKey:'productChip' }`.
  It resolves `theme.iconStyles[styleKey] = { box, icon }` and renders the SVG inside the
  `box` span (omit `styleKey` → inline, as before — BC). Define the chip once in the brand
  theme (`iconStyles.productChip: { box:'inline-flex size-12 rounded bg-[…]/10 …', icon:'w-6 h-6' }`);
  `iconName` must be a key in `theme.Icons`. A **text chip** (a brand "NY" box, not an SVG)
  has no node — use an inline-styled text run (`style:'display:inline-flex;width:28px;height:28px;background:#…;border-radius:4px;…'`).
- **Lettered circular badges** → no native inline node; approximate (colored dot + a bold
  `styled` letter), or add a small inline badge node only if pixel parity is required.

The principle: **layout + chrome** are section concerns (`size`/`rowspan`/padding-gutter/
border/radius/bg); **content** is the component's; a component owns its **internal** padding.
Trying to force card chrome into Lexical content is the wrong layer.

### 5.7 Side-by-side CTAs — the column-layout pattern

For two CTAs immediately adjacent (e.g. a marketing hero with
"Get started" + "View docs" sitting flush together), the
50/50 split that the codebase's default `grid-cols-2` template
gives you spreads the buttons apart. The brand's lexical theme
should ship a content-width template (the tessera example uses
`grid-cols-1 md:grid-cols-[max-content_max-content_1fr]` — two
content-width columns then a flexible filler) so the buttons sit
tight together.

Pattern in the seed:
```js
layout('grid-cols-1 md:grid-cols-[max-content_max-content_1fr]', [
  [para(button('See it run · wcdb.fm →', '#', 'default'))],  // primary
  [para(button('Host your own →',          '#', 'plain'))],   // secondary
  [para(text(''))],                                            // filler
]),
```

Three things to know:

1. **Buttons are *inline* lexical nodes.** They must be wrapped in
   a paragraph (`para(button(...))`) inside the layout-item — not
   placed as direct children of a layout-item.
2. **Brand themes should override `theme.lexical.layoutItem`** to
   drop the codebase default's `px-2 py-4` (which adds 32 px of
   vertical empty space inside every column). Tessera ships
   `layoutItem: 'min-w-0 max-w-full'`. Without this, side-by-side
   CTAs sit inside a thick vertical band that breaks the
   visual rhythm with text above.
3. **Brand themes should also declare `theme.lexical.layoutTemplates`**
   so authors using the `/columns` slash command in the editor see
   brand-specific presets in the dropdown (including the
   side-by-side template). The dialog auto-reads from
   `editor._config.theme.layoutTemplates`. See the worked example
   in [Tessera's `tessera-theme.js`](./examples/themes/tessera/tessera-theme.js).
4. **Full-width row (a `1fr` spacer pushing one column to the far edge —
   e.g. a topnav `brand · links · [1fr] · actions`) needs width to flow from
   TWO places, or the `1fr` collapses and the right column lands mid-row:**
   - **The band wrapper must *stretch* the section, not shrink-wrap it.** A
     `layoutGroup` style whose `wrapper2` is a flex **row** (`flex items-center`)
     sizes its section child to content width. Use `flex flex-col justify-center`
     instead (cross-axis stretch fills the band width; `justify-center` still
     centers vertically in a fixed-height bar) — that's what the normal content
     bands do (`flex flex-col gap-…`). This was the real culprit for a topnav bar
     that rendered half-width.
   - **Then the layout-container needs `w-full`.** `LayoutContainerNode.createDOM`
     appends `templateColumns` verbatim as classes alongside
     `theme.lexical.layoutContainer`, which is often just `grid gap-… mt-…` (no
     width) — so even inside a full-width section the grid shrink-wraps. Pass e.g.
     `layout('w-full !mt-0 items-center grid-cols-[max-content_1fr_max-content]', …)`
     (`!mt-0` cancels the container's default top margin when the row must sit flush).
   Verify by measuring band widths in the DOM — a too-narrow band among otherwise
   equal bands points at (a); a full-width band with a narrow grid points at (b).

### 5.7.1 Inline text links that navigate (nav / footer / "View →")

For *text* links that should navigate **client-side** (topnav items, footer link
columns, a card's "View →"), prefer the **`button()` node with a chrome-less style**
over a Lexical `link` node. Two reasons: the `ButtonNode` navigates via `useNavigate`
(SPA, no full reload — the DMS nav convention) and uses `window.open` for external
`http(s)://`/`//` URLs; and its `style` lets each link match the surrounding type
(a Lexical `link` node renders an `<a>` with a single global blue-underline style and
full-page reloads on internal paths). Add brand button styles with no bg/border (e.g.
`navlink`, `footerlink`, `cardlink`) and call `button('Label', '/path', 'navlink')`.
Unbuilt targets → `'#'` is a safe placeholder (the node `preventDefault`s and
`navigate('#')` stays on the page). In view mode the node renders as a `<span>` with the
style's classes, so it reads as text, not a `<button>`.

### 5.7.2 Buttons and eyebrows through the connector

`section_add`'s Markdown `content` has two of the editor's own elements, written in a brace
syntax plain Markdown doesn't use. Both become the nodes the editor makes, so an author edits
them there afterwards (click a button to open its dialog; `/Style:` for a paragraph's style).

| In the design | In `content` | Becomes |
|---|---|---|
| A call-to-action button | `[Order now](/order){button=primary}` | a `button` node in the theme's `button.styles` style `primary` |
| A button in the theme's first style | `[Order now](/order){button}` | the same, with no style named |
| Two buttons side by side | `[Order now](/order){button=primary} [See the menu](/menu){button=action}` | two buttons in one paragraph |
| An eyebrow above a heading | `{style=eyebrow} Fresh from the oven` | a `styled-paragraph` with `styleKey: "eyebrow"` (a `textSettings` key) |

- **Style names come from the theme.** `section_types { pattern }` lists them: `buttons.page_styles`
  (the page button styles: those the theme adds under its own names, any style flagged `page: true`,
  and the library's page styles, `primary`, `action`, `plain`) and `text_styles.named`. An unknown
  name is refused with the list, and so is one of the UI's own (`modalCancel`, `drawerClose`,
  `navMobile`, ...: a theme restyles those for the site's dialogs and menus, not for pages). If the
  design's button or eyebrow isn't one of them, add the style to the theme (`button.styles` with a new
  name, or `page: true` on an existing one; a `textSettings` key) and publish it; don't fake one with
  bold text or a heading.
- **The address** takes the same forms as a link: a site path (`/order`), `https://…`, `mailto:`,
  `#anchor`. Anything else stays text.
- **Put buttons on their own line**, under the copy they belong to: the button style is the
  button's whole look, and a line of their own keeps them out of the paragraph's text flow.
- **`page_read` gives them back** in the same syntax, so a section can be read, changed and written back.

### 5.7.3 Section anchors and buttons

A design's in-page call to action ("Visit us", "See the shows") goes to a section further down the
same page. That section needs a name the link can use: its **anchor**.

- **Name the target section.** `section_add { …, anchor: "visit" }` (or `section_update { section,
  anchor: "visit" }`; CLI `dms section create <page> --anchor visit` / `dms section update <id> --anchor
  visit`). The page renders it as the `id` of the section's outer element; authors see and change it
  in the section's settings in the page editor.
- **Point the button at it:** `[Visit us](#visit){button=primary}`, in the hero or anywhere on the
  page. A plain link works the same: `[our hours](#visit)`.
- **The rules:** lowercase letters, digits, `_` and `-`, with at least one letter; one section per
  anchor on a page (a second is refused, naming the section that has it); `""` clears it. Use the
  design's own words (`visit`, `shows`, `menu`), not `section-3`.
- **Build the target first**, then the button, so you can check the anchor in `page_read` (each
  section lists its `anchor`) before you link to it. A button to an anchor no section has goes
  nowhere: don't remove a design's button for want of a target; add the anchor.
- **Buttons to other pages** keep the site path (`/about`); to a section of another page,
  `/about#team`.
- **Every call to action has a real target**: a section's anchor (`#visit`), another page
  (`/about`, `/about#team`) or a full URL. Never `#top`, `#` or a placeholder: a "Get started" button that
  goes back to the top of the page it is on is a dead button. If the design's button goes somewhere the
  site doesn't have yet, make that section or page first (a draft is enough), then write the button.
  A "Back to top" text link in a footer is not a call to action; it can go to the hero's anchor.

A finished landing page built this way, every call in order:
[`examples/pages/landing_page_through_the_connector.md`](./examples/pages/landing_page_through_the_connector.md).

### 5.7.4 The top nav through the connector

The top nav (`layout.options.topNav.nav: "main"`) is not authored link by link: it lists the pattern's
pages that are **top level** (no `parent`), **published** (a draft is left out) and not
**`hide_in_nav`**, in **`index`** order, each labelled by its **`title`**. So a design's nav with
several links needs that many pages; a site with one page has a nav of one link.

- **A link to another page:** one page per link. Its `title` is the label (keep it as short as the
  design's), `index` its place.
- **A link to a section of a page** ("Menu", "Visit" on a one-page site): a **link page**, a page that
  shows nothing and carries one nav entry: `page_create { pattern, title: "Visit", slug: "visit_link",
  index: 2, nav_link: "/#visit" }`, then `page_publish` it. `nav_link` is site-absolute: the page's
  address plus the section's anchor ([§5.7.3](#573-section-anchors-and-buttons)), so `/#visit` for the
  home page of a pattern at `/`, `/crumb#visit` for one at `/crumb`, `/about#team` for another page.
  `#visit` alone is refused: it works only on the page it is on. A full URL or `/other/pattern/page`
  works too.
- **The home page:** when the logo already links home, give it `hide_in_nav: true` (at `page_create`, or
  `page_update { page, hide_in_nav: true }`), or a short title such as "Home". A home page titled like
  the logo makes the nav read the brand name twice.
- **Change it later** with `page_update { page, title | slug | index | hide_in_nav | nav_link }`: a
  page's own fields take effect at once, with no publish.
- `page_create`, `page_update` and `page_publish` return **`nav`**, the list the top nav will show
  (entries still in draft are marked), so you can check it against the design before looking.
- **In a draft screenshot** (`page_screenshot` of a page never published, or `draft: true`) the nav also
  lists unpublished pages, each with a `*` after its title. Visitors see neither the mark nor those pages
  until `page_publish`.

### 5.7.5 The page's name is an h1

Every page has **one h1**: the page's own name or the hero's headline, written as a Markdown heading,
`# Bread worth getting up for`. Not a `{style=display}` (or other text-style) paragraph, even when the
design draws it in the display face: screen readers, search engines, the editor's outline and the
theme's heading styles all read the h1, and a styled paragraph is none of those.

- **When the h1 looks wrong** (too small, the wrong face), restyle it in the theme, `lexical`'s
  `heading_h1` key ([translating-design-system-to-dms-theme.md](./translating-design-system-to-dms-theme.md)),
  and publish the theme; don't swap
  it for a styled paragraph.
- **The rest of the page** uses `##` for its section headings (`## On the counter`) and `###` inside
  cards, so the outline follows the page.
- An eyebrow above the h1 stays a `{style=eyebrow}` paragraph: it is a label, not a heading.

---

## 6. Draft-only discipline

**This skill never publishes.** Pages and sections produced by
the seed script must land in draft state and stay there until a
human user runs `dms page publish` themselves. The rationale is
the user's explicit request: a designer / engineer can iterate on
content freely without affecting the live site, and the human
who owns the brand gets the final say on what goes public.

What this means in practice:

- ✅ `dms page create` — fine; pages land as `published: "draft"`
  by default.
- ✅ `dms section create` — fine; sections land in the page's
  `draft_sections` array automatically.
- ✅ `dms section update` — fine; you're editing a draft.
- ❌ `dms page publish` — **never call this from the script**.
  Document the publish step for the human reviewer instead.
- ❌ Direct writes to `data.sections` via `raw update` — **never
  do this**. That bypasses the draft lifecycle.

If you need to give a reviewer a one-liner for publishing, put it
in a README next to the script:

```bash
# After review, to publish all draft pages in tessera/main:
for p in $(dms page list --compact | jq -r '.items[].id'); do
  dms page publish "$p"
done
```

---

## 7. Seed script template

Encoding the page inventory as data and looping over it is more
maintainable than hand-typing dozens of CLI commands. A typical
script:

The Tessera seed script (`seed-tessera-pages.mjs`) was the canonical template and
handled every gotcha listed in this skill; it is no longer kept, so build yours from
this structure:

1. **Connection setup** — env vars (`DMS_HOST`, `DMS_APP`,
   `DMS_TYPE`) with the run-script defaults baked in.
2. **CLI runner** — `execFileSync` wrapper around
   the `dms` CLI (`node <dms-cli>/bin/dms.js`).
3. **Lexical builders** — small helpers (`text`, `para`, `head`,
   `list`, `quote`, `lexical`) that produce a Lexical state tree
   and `JSON.stringify` it into the `element-data` shape the
   renderer expects.
4. **`ensureSectionGroup(slug, pageId)`** — checks the page's
   `draft_section_groups`; if empty, writes a single default
   group via `dms raw update --set` and returns its UUID.
5. **`wipeDrafts(slug)`** — deletes all existing draft sections on
   a page; gated behind `WIPE=1` env var so re-runs can be either
   appending or idempotent.
6. **Page inventory** — an array of `{ slug, title, sections: [{ title, data }] }`.
7. **Apply loop** — for each page: reuse-or-create the page,
   optionally wipe drafts, ensure a group, then for each section
   build the full payload (`title`, `type`, `group`, `parent`,
   `trackingId`, `element: { element-type, element-data }`) and
   call `dms section create <pageId> --data '<json>'`.

The page-creation step is **idempotent** (reuses by slug);
section creation is **append-only** by default. To do a clean
re-run on a page, set `WIPE=1` so the script first deletes the
prior draft sections. Pages already published are never touched
— `draft_sections` is the only field the script writes to.

Use this scaffold when seeding a new pattern.

---

## 8. Verification

After running the seed script:

1. **`dms site tree`** — confirms the page hierarchy.
2. **`dms page dump <slug> --sections`** — sanity-check a couple
   of pages' sections.
3. **Open the admin UI** at the configured base URL. Walk the
   draft page in edit mode (`<host>/edit/<slug>`). Confirm Lexical
   renders as expected, Card placeholders are clearly labelled.
   **Draft sections only render in edit mode**, which needs auth —
   point `card-shot.mjs --storage <auth.json>` at the edit URL
   (mint with [`mint-token.mjs`](./examples/scripts/mint-token.mjs)).
4. **Hand off.** Write a short note (or a README beside the script)
   for the reviewer with: which pages exist as drafts, what
   each represents, and the publish command they should run when
   ready.

### 8.1 The vertical-rhythm parity gate

**A band's height is a design decision, not a by-product.** In a good mockup the
components sitting side by side in a band are natural-height-matched *by
construction* — the designer sized the copy, the padding and the row count until
the tall one and the short one land within a few pixels of each other. On the
NPMRDS home page's § 01 the doorway card is 265px and the measures panel beside
it is 261px: that is deliberate, and it is why neither shows a seam.

Transcribe that band into DMS and **one extra wrapped line silently destroys it.**
The taller sibling grows, the shorter one is stretched to match, and 100% of the
new slack surfaces as a blank strip at the bottom of whichever component cannot
absorb it. It never looks like "the text wrapped"; it looks like "this section has
a lot of white space at the bottom".

So: after transcribing a band, **measure both, compare the numbers, and hold a
tolerance.** Do not judge it by screenshot — a 60px drift on a 265px band is easy
to miss and impossible to un-see once someone else spots it.

#### The probe

Read the same three things from the mockup (`file://`) and the live page, at the
same viewport, for the same band:

```js
// probe_vspace.mjs — node probe_vspace.mjs <design|live> <width>
import { chromium } from "playwright";
const mode = process.argv[2], width = +process.argv[3];
const URL = mode === "design"
  ? "file:///…/dms_design_system_v2/pages/<page>.html"
  : "http://<sub>.localhost:<port>/edit/<slug>";       // draft ⇒ /edit, and auth

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width, height: 1200 },
  ...(mode === "live" ? { storageState: "auth.json" } : {}) });
const p = await ctx.newPage();
await p.goto(URL, { waitUntil: "networkidle" });
await p.waitForTimeout(mode === "live" ? 14000 : 2500);   // live sections fetch

console.log(JSON.stringify(await p.evaluate(mode => {
  const H = el => Math.round(el.getBoundingClientRect().height * 10) / 10;
  const T = el => (el.textContent || "").replace(/\s+/g, " ").trim();
  // 1. the band: the mockup's `data-dms-section` wrapper vs the live band grid
  const band = mode === "design"
    ? document.querySelector('[data-dms-section="macro-body"]')
    : (() => { let s = [...document.querySelectorAll("div")]
                 .filter(d => /^go straight to a measure/i.test(T(d))).pop();
               while (s && !/col-span-\d/.test(s.className || "")) s = s.parentElement;
               return s.parentElement; })();
  const cols = [...band.children];
  // 2. every sibling's height — they should all be equal AND equal to the mockup's
  const heights = cols.map(H);
  // 3. the row template of the repeating grid inside the tall sibling
  const grid = [...band.querySelectorAll("div")]
    .filter(d => getComputedStyle(d).display === "grid")
    .sort((a, b) => b.children.length - a.children.length)[0];
  const cs = getComputedStyle(grid);
  return { heights, rows: cs.gridTemplateRows, autoRows: cs.gridAutoRows,
           alignContent: cs.alignContent,
           // 4. the blank strip: card bottom − last painted content bottom
           slack: Math.round(grid.getBoundingClientRect().bottom
                  - [...grid.children].pop().getBoundingClientRect().bottom) };
}, mode)));
await ctx.close(); await b.close();
```

Run it at **1480 and 390** (the two viewports the mockups are composed for), and
**on `/edit/<slug>`** — a draft page renders the *published* sections in view mode,
so view mode measures the wrong content until someone publishes.

#### What to compare, and the tolerance

| Measure | Why | Tolerance |
|---|---|---|
| **Band height** (each sibling's box) | The composition. All siblings should be equal to each other AND to the mockup's. | **±10px** |
| **Repeating row height** (`grid-template-rows`) | Where a wrapped line hides. One row 13px over × 8 rows = 60px on the band. | **±3px per row** |
| **Blank strip** (card bottom − last content bottom) | The symptom a reader actually reports. | **≤24px**; above that, fix or escalate |
| **Position of a pinned rail/CTA** | Mockups pin these to the card's bottom edge with `mt-auto`. | flush ±4px |

Subtract the live band gutter before comparing: in a `gap-0` band the per-section
padding *is* the gutter, so the live **card box** is `section height − 2 × padding`.
Compare card box to mockup column, not section to column.

#### ⚠ Correct the mockup's LINE COUNT before you compare heights

§ 8.2's font-substitution warning is not only a width story: one prose block that
takes 4 lines in the mockup's substitute font and 5 in the real one **is a 19px band
difference that the mockup will never show you**. So before recording a vertical
delta, measure the mockup's own natural text width and re-derive its line count in
the live font:

```js
// on the mockup page: natural (unwrapped) width of the block, in the SUBSTITUTE font
const clone = p.cloneNode(true);
clone.style.cssText = "width:auto;white-space:nowrap;display:inline-block";
probe.appendChild(clone);
const natural = clone.getBoundingClientRect().width;
// live-font line count in the mockup's OWN box (1.066 = the measured Proxima/Source Sans ratio)
Math.ceil(natural * 1.066 / mockupBoxWidth)
```

Worked example — NPMRDS Home § 01's doorway prose (2026-08-14): natural **890px** in
the mockup (Source Sans 3) vs **940px** live (Proxima Nova). In the mockup's own
227.3px box that is `ceil(948.7/227.3)` = **5 lines**, not the 4 it draws, so the
mockup's card is really **283.9px**, not the 264.5 it measures — and the identical
§ 03 doorway beside it, whose copy is 5 lines in both fonts, draws exactly 283.9.
Live measured 281.7: **−2.2 against the corrected baseline, +17.2 against the
as-drawn one.** Quote the corrected number *and* show the derivation; "the mockup
says 264.5" is not a fact about the design, it is a fact about a missing font.

#### Worked example — NPMRDS home, § 01 / § 02 (2026-08-13)

| | mockup | live before | live after |
|---|---|---|---|
| § 01 band (card box) | 264.5 | **328** (+63.5) | **273.7** (+9.2) |
| § 01 measure row | 55.9 | **69** | 55 / 56 |
| § 01 blank strip under the doorway CTA | 0 | **71** | 16.7 (= the card's own bottom padding) |
| § 02 band (card box) | 408.4 | **528** (+120) | **443** (+34.6) |
| § 02 report-row height | 75 | **119.9** | 77 |
| § 02 blank strip under the doorway CTA | 22 | **172** | 87 |

Both regressions were the same failure: the mockup's row description is one line
(`flex-1 min-w-0 truncate`) or two, and live it wrapped to two or four, because
**a link cell's text is laid out at the value div's inherited 24px strut, not at
the token's `leading`** (see `card-layout.md` → "Clamping a cell to N lines"). The
fix was a clamping `valueFontStyle` token, not a layout change. Note the § 02
residual: once the wrapping was fixed, the remaining +34.6 was **horizontal** —
the live card is 24px narrower than the mockup's column, so the eyebrow, one
description and the footer each still pick up a line. Vertical drift is often a
width bug wearing a height costume; decompose before you "fix" the height.

### 8.2 The horizontal-parity gate

§ 8.1's last line — *"vertical drift is often a width bug wearing a height costume"* —
is the reason this section exists. Once the wrapping is fixed, what is left is a
**width** problem, and width has its own failure modes, its own probe and its own
tolerance. Run this gate on any band whose components are columnar (a row list, a
link row, anything with a `max-content` track).

#### The three width failures, in the order they bite

**1. The min-content blowout.** A grid item's automatic minimum size is its
*min-content*, so a bare `max-content` (or `auto`) track **cannot shrink below its
longest child** — and the whole grid, and everything wrapping it, inherits that width.
It does not clip and it does not wrap: it *overflows*, silently, out through the card's
border and into the band gutter. Measured on npmrds-home § 01: a doorway card's two
deep-links in `md:grid-cols-[max-content_max-content_1fr]` had a 269px min-content
inside a **209px** content box, so the card's prose was cut off at the card edge and the
CTA rail hung 30px into the grey. **Always `minmax(0,max-content)`, never bare
`max-content`** — in a lexical `layout-container` template and in a Card's
`cellsTracksTemplate` alike. This is also the default *mobile* overflow bug on these
pages (§ 5.6.5).

**2. The shared-`max-content`-track tax.** A Card's cells grid is ONE grid: every row
shares the same track edges. That is exactly why you convert a row list to a Card
(§ 5.6.5) — but it means a `max-content` track is sized by the **widest** value in the
column and every other row pays for it. The mockup usually does the opposite: its row
is a flex line, so each row's fixed-width span (`shrink-0`) costs only what *that* row
needs. On npmrds-home § 01 the unit column is `ratio / veh-hr / mph / tons/yr`; the
mockup gives the `mph` rows 145px of description and the `tons/yr` row 116px, while the
Card gives all four the same 118px because `TONS/YR` sizes the shared track.
**Consequence to internalise: a design whose clipping is unit-width-driven cannot be
reproduced by a shared track at any width.** Measure it, state it, escalate it — do not
tune the track until one screenshot happens to match.

**3. The reserved-slack tax.** A fixed px track transcribed from the mockup carries the
mockup's *slack* as well as its content. § 01's name track was 76px — the mockup's 64px
`w-16` box scaled from 15px type to the live 12.5px token — for a longest name of 41px.
Every reserved pixel is a pixel the `1fr` beside it does not get, doubled if the grid is
2-across. Set the fixed track to `padding + longest value + 1`, and check the longest
value by measurement, not by eye.

#### The probe

`probe_vspace.mjs` (§ 8.1) answers "how tall"; this answers "how wide, and what got
clipped". Three things it must do that a naive probe gets wrong:

```js
// 1. THE SHELL — where the content column's width actually comes from.
//    live:   contentCol = row − rail − gap   (pages.sectionGroup contentRow)
//    design: contentCol = the mockup's own col-span-N of its outer grid
// 2. RESOLVED TRACKS, not element widths — getComputedStyle(grid).gridTemplateColumns
//    is the only place the tax above is visible.
// 3. "DID IT CLIP" — and this is the trap:
//      · `truncate`      → white-space:nowrap ⇒ scrollWidth > clientWidth
//      · `line-clamp-N`  → the text WRAPS and lines are hidden ⇒ scrollWidth NEVER
//        exceeds clientWidth. Test scrollHeight > clientHeight instead.
//    And for "how much width would it have needed", neither works: measure the
//    natural single-line width by forcing it, then putting it back.
const natural = el => {
  const prev = { ws: el.style.whiteSpace, d: el.style.display, w: el.style.width };
  el.style.whiteSpace = "nowrap"; el.style.display = "inline-block"; el.style.width = "max-content";
  const w = el.getBoundingClientRect().width;
  Object.assign(el.style, { whiteSpace: prev.ws, display: prev.d, width: prev.w });
  return w;
};
```

#### ⚠ The mockup's font is probably not the live font

Before you conclude "live wraps and the design doesn't", check which font each one
actually loaded. A `file://` mockup that names a licensed family first
(`"Proxima Nova", "Source Sans 3", …`) renders in the **substitute**; the live app
loads the real one. Measured on npmrds-home: the same eight strings at the same
12.5px are **~6.6% wider live** than in the mockup, purely from that substitution.
Read `document.fonts` on both surfaces. It does not change what you should build —
the mockup's *intent* is the real family, and re-measuring the mockup's own
allocations against the real font is the honest comparison — but it does explain a
systematic few-percent drift that otherwise looks like a bug.

#### What to compare, and the tolerance

| Measure | Why | Tolerance |
|---|---|---|
| **Content column** (band grid width) | Sets every span. Decompose it: `row − rail − gutter`. | report exactly; ±0 if you can |
| **Card box per span** | `section width − 2 × section padding` in a `gap-0` band | ±12px (one gutter) |
| **Resolved track widths** | Where the two taxes above show up | name/unit tracks ≤ content + padding + 1 |
| **Overflow** | `scrollWidth > clientWidth` anywhere in the card | **must be 0** |
| **Clip count** | "N of M values ellipsise", vs the mockup's N | report the *function*, see below |

Report the clip count as a **function of the track width**, not a single number —
it is the only form that survives review. For § 01: `≥131px → 1 of 8 · [130,131) →
2 · [125,130) → 3 · [118,125) → 4 · <115 → 7`. A target that lives inside a 1px
window is not a target, it is a coin flip; say so and pick the stable side.

#### Worked example — NPMRDS home § 01 (2026-08-14)

| | mockup | live before | live after |
|---|---|---|---|
| content column | 850 | 802 | 802 (structural — see below) |
| description track (text box) | 116–145 (per row) | 105.5 | **118** |
| descriptions ellipsised | 2 of 8 | 7 of 8 | **4 of 8** |
| doorway lexical content vs its box | fits | **269 in 209 → overflows** | **209 in 209** |
| § 01 band (card box) | 264.5 | 273.7 | **272.7** |

The 48px of content column is **not** recoverable from the page: it is
`pages.sectionGroup` styles[0] — rail `w-[302px]` + `contentRow gap-10` where every
mockup with a rail draws `260–262px` + `gap-8`. One line, but a line shared by every
rail page in the brand ⇒ its own task, not a page-local override. Chasing it page-locally
would also make one page's chrome different from its five siblings.

### 8.3 The structural-fidelity gate — run it BEFORE 8.1 and 8.2

§ 8.1 and § 8.2 assume the band is built out of the right *pieces* and only its
pixels are off. Sometimes it isn't, and then tuning heights and tracks is
polishing the wrong object. The tell, in a reader's words, is:

> *"the cards have much more content than the design and are not combined the way
> they are in the design."*

Two distinct failures hide in that sentence, and they usually arrive together.

#### Failure 1 — one box in the design became N sections

**Count the boxes in the mockup, then count the sections.** A `rounded-… border
bg-white` wrapper in the design is ONE box. If it became four sections, no
amount of `rowspan` / spacer / gap work will make them read as one: sections are
siblings in the band grid, each with its own padding and its own border, and
there is no primitive that fuses four of them into a single bordered surface
with internal rules.

The fix is almost always **one Card whose cells grid IS the design's inner
grid** (see `card-layout.md` → "Recipe — a composite KPI panel"). Symptoms that
you are in this case:

- the band needs a `rowspan` **and** an empty spacer section **and** a trailing
  full-width section to line anything up;
- the design draws internal hairlines (`border-r`, `border-b`) *between* the
  things you built as separate sections — a section cannot draw a rule shared
  with its neighbour;
- the design has a `mt-auto` footer strip *inside* the box.

#### Failure 2 — a card was cloned for its DATA and kept its PRESENTATION

Cloning a live card from another page is the right instinct when two surfaces
must not disagree about a number — and the wrong unit of reuse. A report page's
card is sized for a report: a status pill, a 44px figure, a captioned bar, a
delta **and** a margin sentence. A front-door mockup's cell is a name, a figure,
a bar and one footer line. Clone the **SQL**, not the card:

```js
// lift each expression out of the clone BY ALIAS and rename only the alias, so the
// two surfaces provably cannot disagree — then re-house it in the design's own cell
const kpiSql = (id, alias, newAlias) => { … };   // full helper in card-layout.md
```

Then re-derive every atom from the mockup, and for each one either bind it or
escalate it. **Re-examine the atoms the previous pass gave up on** — a "cannot
be bound" verdict is often about the *source card*, not about the data. On
NPMRDS home § 04, one measure's year-over-year delta had been recorded as
impossible because the report card carried no delta column; it was computable
from the same aggregate with the same `lag()` shape the sibling measures used,
and "the report page doesn't show it" is not the same as "the two pages would
disagree".

And where an atom genuinely has no data behind it, **fix the mockup**. That same
band drew a target bar and a target tick for a measure whose target table has no
column for it at all — the design was asserting a target that does not exist.
Removing it from the mockup is not a deviation, it is the mockup catching up.

#### The check

```js
// mockup: how many bordered boxes does this band actually contain?
[...document.querySelectorAll('[data-dms-section="<band>"] div')]
  .filter(d => /rounded-\[?\d/.test(d.className) && /border/.test(d.className)).length
// live: how many sections are in the band row?
bandRow.children.length
```

Then diff, per box, what the mockup's cell contains against what your section
renders — element by element, not by screenshot.

⚠ That selector counts **every** rounded+bordered box, including chrome that is not
a section: a floating tab badge (`absolute -top-3 … rounded-[4px] shadow-md`) reads
as a box and makes the mockup look like it has one more component than it does. On
NPMRDS Home the four doorway bands count `3 · 4 · 3 · 3` boxes against `2 · 3 · 2 · 2`
live sections — the difference is the badge in each, which lives *inside* the live
card (a Card cell cannot render outside its grid area). Subtract the chrome, then
compare; and log the badge as a deviation with the enrichment that would close it
(a section-level "tab" chrome option on `pages.sectionArray`).

#### Worked example — NPMRDS home § 04 (2026-08-14)

| | mockup | live before | live after |
|---|---|---|---|
| sections in the band | 2 boxes (doorway + panel) | **8** (head · doorway `rowspan:2` · 4 KPI cards · spacer · "go to") | **3** (head · doorway · one Card panel) |
| band height, card box | 258 | 767 + 4 × 383 + 2 × 92 | **260.6** (+2.6) |
| header strip / footer row | 36 / 35 | did not exist / own section | **36 / 35** — exact |
| doorway vs panel | equal | — | **equal (260.6)** |
| resolved figure tracks | — | — | 79 / 111 (unaffected by the spanning header + footer cells) |

The whole +2.6px: **+8** for the 1px transparent border every Card cell ships top
and bottom (v1 layout model, 4 rows), **+6** for `target_bar`'s theme-global 8px
track against the mockup's 6px, **−11.4** because the mockup pays for a two-line
caption that the live track fits differently. Note the shape of that
decomposition — after a structural fix the residual is made of *primitive
constants*, not of wrapped lines. That is what "the structure is now right" looks
like in numbers.

### 8.4 Look at the live page

The parity gates measure; this step looks. After building a page (and again after publishing it), screenshot it
at desktop and phone width and judge it against the design system's `DIRECTION.md` and its example page, the
way the design skill looks at its own pages
([`designing-a-dms-design-system.md` §8.2](./designing-a-dms-design-system.md#82-look-at-every-page-and-revise)):

1. **Screenshot the draft.** Through the connector, `page_screenshot { path: "<the page's path>", as_user: true }`
   renders it signed in as you (drafts only show to people who may edit), at both widths. In the repo, point
   `card-shot.mjs --storage <auth.json>` at the edit URL (step 3 of §8).
2. **List what is wrong** against `DIRECTION.md` and the example page before changing anything: the signature
   details (are they there, where the direction says?), the type (the intended faces, or a fallback?), the grid
   rows (does each row add up, §4.2.5; is there a hole?), the phone layout (does it stack, does anything
   overflow sideways?).
3. **Fix it** with the section tools (`dms section update`, or the connector's `section_update`) or, if the
   problem is in every page, the theme.
4. **Screenshot again**, and stop when the list is empty.
5. **After publishing**, screenshot it signed out (`page_screenshot { path }`), at both widths: what a visitor
   sees, with the published theme's chrome, fonts and logo.

If there is no screenshot tool, ask the person to open the page at both widths and tell you what they see.

### Common failures and how to spot them

| Symptom | Cause | Fix |
|---|---|---|
| `dms page create` errors with "duplicate type" | A page with that slug already exists | Use `dms page show <slug>` to verify and `dms page update` instead, or pick a different slug |
| Lexical section renders blank | `element-data` was passed as an object, not a JSON string | `JSON.stringify` the inner value before assembling the outer payload |
| Section appears in admin but not on the live page | Section is in `draft_sections` only (correct). The reviewer needs to run `dms page publish` | No action needed — that's the design |
| A listing names the section `(untitled)` | Its `title` is `""`, as §5.2 requires; listings show an empty title that way | Nothing to fix. Don't set `--title` to name it: a title renders the section's header band on the page (§5.2) |
| Section appears in the admin tree but renders blank on the page | The CLI `--data` payload was flat (`element-type` / `element-data` at top level) instead of wrapped in `element: { … }`. The renderer reads `value.element['element-data']` and ignores top-level keys. | Re-shape the payload per §5.2 and re-create the section. (Today's CLI nests a flat `element-type` / `element-data` for you, so this is a payload written by a script straight to the API, or by an older CLI.) |
| `dms section create` fails with "pattern not found" | Wrong `DMS_APP` / `DMS_TYPE`, or the pattern doesn't exist | Run `dms site tree` to verify; check `.dmsrc` or env vars |
| The page 500s and renders **"You do not have permission to view this page"** right after you added a section | **`section create` was run without `--pattern`.** `resolvePagePattern` then picks the app's **first** pattern and writes the row as `<app>+<that-pattern>\|component`. The row is created *and* attached to `draft_sections`, so nothing errors at create time — the page just dies on load. Reads like an auth failure and isn't. | `dms section delete <id> --pattern <right-one> --page <page>`, then re-create **with `--pattern`**. Always pass it on `section create` and `section list`. Note `section update` / `section delete`… `update` takes a row id and **rejects** `--pattern`; `delete` accepts it. |
| A section renders its **page-level** data (title, published pill) but none of its **authored** data (labels, copy, display settings) | The section mounts through `dataWrapper`, which seeds a fresh default state when `element-data` lacks the `filters` / `columns` / `data` / `externalSource` scaffolding — and takes `display` down with it. This bites components that bind no source at all, where the scaffolding looks like dead weight. | Include it anyway: `{"filters":{"op":"AND","groups":[]},"display":{…},"columns":[],"data":[],"externalSource":{"columns":[]}}`. Copy the shape from a working instance of the same `element-type` (`dms section dump <id>`). |
| A "create it if it isn't there" script makes a **duplicate** every run | The idempotency check looked for `data.element['element-type']`. `dms section list` returns a **summary** row that flattens it onto `data['element-type']` — the nested path is only present on `section dump`. | Check both paths, or key the check off `section dump` for each id. |
| `/edit/<slug>` shows a **different pattern's page** (or your page is unreachable) | **Multiple patterns share `base_url: /`** on the site. A subdomain-specific pattern shadows a `subdomain: null` pattern at `/` (this used to be `npmrds_sub` on the `npmrds` subdomain — as of 2026-09-02 it's a `www`-subdomain, `/npmrds` path-mount instead, so it no longer illustrates this exact shadow; find a currently-subdomained pattern via `dms site tree` if you need a live example). | A `subdomain: null` pattern is the **default/fallback** — reach it on the **bare host**: `http://localhost:5173/edit/<slug>` (mint a token for *that* origin: `mint-token.mjs --origin http://localhost:5173`). Confirm ownership with `dms site tree` (lists every pattern's `base_url`/`subdomain`). Also pass `--pattern <id>` on `section create` so type resolution doesn't pick a sibling `/` pattern. |

---

## 9. What NOT to do in this skill

- ❌ **Don't publish.** Drafts stay drafts. See §6.
- ❌ **Don't invent a new section element type.** If a mockup
  needs something the existing Component Registry doesn't have,
  raise it as a `creating-page-section-components.md` task —
  don't bend the cli into doing it.
- ❌ **Don't write fake data into a Card section to make it look
  real.** If there's no Source, leave a Lexical placeholder; let
  a human author wire up the source later.
- ❌ **Don't use `raw update` on `data.sections`.** That bypasses
  the publish flow. Always go through `dms section create` /
  `dms section update` (which write to `draft_sections`).
- ❌ **Don't hardcode credentials.** If the server requires auth,
  set `DMS_AUTH_TOKEN` in the env, not in the script source.

---

## 10. When to write a different skill

If the work this skill does is too narrow for your case, consider
spinning off:

- **A skill for a specific component type's `element-data` shape**
  (e.g. "Building a Spreadsheet section's column config"). The
  Lexical helper in §7 is the template; do the same for the
  other element types as their `element-data` shapes become
  load-bearing.
- **A skill for bulk-importing dataset rows** to back Card
  sections. The CLI's `raw create` for split-table data types is
  the surface; a thin skill covering the conversion from CSV /
  XLSX would help.
- **A skill for migrating an existing pattern's sections** to a
  new theme — different from this skill because the input is an
  existing pattern, not a fresh design system.

---

## 11. Reading list

Before authoring pages, read in order:

1. **This skill.**
2. **§1 above** — the data model (`app` / `type`, the hierarchy).
3. **[`card-layout.md`](./card-layout.md)** —
   everything an author can do with a Card section without code.
4. **[The CLI `README.md`](./examples/documentation/dms-cli/README.md)**
   and **[`EXAMPLES.md`](./examples/documentation/dms-cli/EXAMPLES.md)**
   — the CLI reference and recipe cookbook.
5. **[`designing-a-dms-design-system.md`](./designing-a-dms-design-system.md)**
   and **[`translating-design-system-to-dms-theme.md`](./translating-design-system-to-dms-theme.md)**
   — the upstream skills that produce the design system this
   skill consumes.
6. **[`creating-page-section-components.md`](./creating-page-section-components.md)**
   — when a mockup needs a primitive that doesn't exist yet.

---

## Appendix — quick reference cheat sheet

```
Env vars:            DMS_HOST  DMS_APP  DMS_TYPE  [DMS_AUTH_TOKEN]
Hierarchy:           app → site → pattern → page → component (section)
Page lands as:       published="draft"
Section lands in:    page.data.draft_sections (NOT .sections)

Common commands:
  dms site tree
  dms page list
  dms page show <slug-or-id> [--compact]
  dms page dump <slug-or-id> --sections
  dms page create --title "…" --slug "…" [--parent <id>]
  dms page update <id> --set key=val
  dms raw update <page-id> --set draft_section_groups='[…]'      ← write the band list (draft ONLY;
                                                                    never --set section_groups — that's
                                                                    published, owned by `page publish`)
  dms section create <page-id-or-slug> --data '<json-with-nested-element>'
  dms section update <id> --data ./file.json
  dms section delete <id> --page <slug>
  dms raw create <app> <type> --data '<json>'     ← patterns / dmsenvs

PAGES HAVE BANDS, NOT JUST SECTIONS
  draft_section_groups[] entries pick LayoutGroup style by name:
    { name: <uuid>, index: N, position: 'top|content|bottom',
      theme: '<layoutGroup style name>', displayName: '...' }
  Each section's `group` field is the UUID of its band.
  A hero on bone vs cards in a parchment box vs a limestone footer
  ⇒ three section_groups, three theme values, one page.

Lexical element-data is a JSON STRING, not an object.

DRAFT-ONLY DISCIPLINE
  ✅ dms section create     (writes draft_sections)
  ✅ dms section update     (edits a draft)
  ❌ dms page publish       (humans only; never call from a seed script)
  ❌ raw write to .sections (bypasses publish; never)

Worked example:  the Tessera seed script (structure in §7)
```

---

## Connector notes (from docs/pages.md)

What the old `dms/docs/pages.md` entry page said about building a page through the connector, kept here when that
page became a pointer to this skill (design_to_live_page_fixes.md P1).

**The pattern.** `pattern_create { name, base_url?, theme? }` adds a pages pattern. `base_url` is its address:
`/` for the site's front page, or `/about`. `theme` names a theme published from this site; it is switched on and
selected, as `site_use_theme` does. To use a pattern the site already has, `pattern_list { pattern_type: "page" }`
lists them.

**The page.** `page_create { pattern, title, slug? }`. The pattern's first page is its **home page**: it shows at
the pattern's address. The slug comes from the title (`Welcome home` → `welcome_home`) unless you give one. The
page starts as a draft.

**The sections.** `section_add { page, content, style?, size?, bg?, border?, radius?, position? }` adds one at the
end of its band; `position` puts it elsewhere (0 is first). `content` is Markdown, stored as the editor's rich
text. `border` is `true` (every side) or a list of sides (`["top"]`). `bg`, `border` and `radius` are the fields the
page editor's section menu sets. `section_update` takes the same fields; `section_remove { section }` deletes one.
Both change the draft, so publish again to show the change. `page_read { page }` gives the sections back as
Markdown, with their ids; `page_url { page }` gives `edit_url`, which the user opens signed in to see the draft.

**What rich text takes (Markdown `content`).**
- Headings `#` to `######`, paragraphs, **bold**, *italic*, ~~strike~~ and `code`.
- Links: `[text](https://…)`, a site path (`/about`), `mailto:` or `tel:`. Other links are kept as plain text.
- Lists with `-` or `1.`, nested by indenting; quotes (`>`), rules (`---`) and fenced code.
- Images by address: `![Harbor at dusk](https://…/harbor.jpg)` or a site path. Upload the image first.
- Raw HTML is shown as text, never as markup. No tables: add those in the page editor.

**Styles.** A `style` is a named entry of the theme's `lexical.styles` (a large `hero`, say); it starts from style
0 and changes only the keys it gives. A `style` the theme lacks is refused. `section_types { pattern }` lists the
theme's styles, sizes and backgrounds. How to write them: `translating-design-system-to-dms-theme.md`
(`lexical.styles`).

**Sizes and rows.** The sizes a theme offers are the keys of its `pages.sectionArray` `sizes`; a size it lacks is
refused. Each row adds up to the grid (on 12 columns: 12, 8 + 4, 4 + 4 + 4, 6 + 6). Sections flow left to right
and wrap, so an 8 followed by three 4s puts the first card beside the 8 and the other two on the next row, with a
hole: plan the rows before adding the sections. A page whose sections are all full width is one column, not the
design.

**A landing page**, laid out as the design system's example page (`pages/*.html`), on a 12-column grid:

| Section | Size | Markdown |
|---|---|---|
| Hero | 12 (or 8) | `# Harbor Health` and one line saying what it is, in a large `style` |
| Intro | 12 | `## What we do` and one or two short paragraphs |
| Features | 4 each, three in a row, as cards | `### Walk-in care` and one line each |
| Call to action | 8, then 4 beside it | `## Book a visit` and a link; hours or contact beside it |

```text
section_add { page: "welcome", content: "# Harbor Health\n\nCare close to home, open every day.", style: "hero", size: "12" }
section_add { page: "welcome", content: "### Walk-in care\n\nOpen every day, 7 to 7.", size: "4", bg: "tint", border: true, radius: true }
section_add { page: "welcome", content: "## Book a visit\n\n[Book online](/book) or call [555-0100](tel:5550100).", size: "8" }
section_add { page: "welcome", content: "### Hours\n\nEvery day, 7am to 7pm.", size: "4" }
```

Write the page in the brand's voice: if the site has a voice guide (the app's `AGENTS.md` names it), follow it;
otherwise keep sentences short and concrete, and leave out claims you can't back up.

**Drafts and publishing.**

| | Draft | Published |
|---|---|---|
| Who sees it | people who may edit the page, at `edit_url` | visitors, at `url` |
| What changes it | `section_add`, `section_update`, `section_remove` | `page_publish` only |

`page_publish` copies the draft's sections into the published page, as the editor's Publish button does; ask the
user first. The published page stays as it is until the next publish. A new pages pattern lets anyone view its
pages, signed out too; an admin can change that in the pattern's Access settings.

**Sections that show a dataset** (Card, Spreadsheet, Graph, Filter) need a dataset bound to them: bind it in the
page editor, or copy `element_data` from a working section of the same type (`page_read` shows it).

**Who may.**

| Step | Needs |
|---|---|
| `pattern_create` | the rights to change the site's pattern list (a site admin) |
| `page_create` | Create Page on the pattern |
| `section_add`, `section_update`, `section_remove` | Edit Page on the page |
| `page_publish` | Publish Page on the page |

A refused call says what was refused and why.
