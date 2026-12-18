# Designing a DMS-compatible design system (HTML + Tailwind)

How to produce a complete **design system** for a DMS site as a folder
of plain HTML + Tailwind CDN mockups. The output of this skill is the
visual / structural source-of-truth for a brand — it is **not** the
JS theme overlay. Pair this skill with its sibling,
[`translating-design-system-to-dms-theme.md`](./translating-design-system-to-dms-theme.md),
which takes a completed design system and produces the runnable
`theme/theme.js` artifact.

> **Audience:** a designer (human or AI) producing v0.1 brand mockups
> that fit the DMS rendering contract. Pair this skill with a brand
> brief (e.g. [`brand-tessera.md`](./examples/research/dms%20product/brand-tessera.md)) — this
> document is the structural grammar, the brief is the aesthetic
> decisions.
>
> **Worked examples:**
> - [TransportNY `dms_design_system_v2/`](./examples/themes/transportny/TransportNY%20Design%20System/dms_design_system_v2/README.md) — copied in part: `README.md`, `ds-nav.js`, `theme/`, `design-system/`, and from `pages/` only `_shared.css`, `freight-atlas-home.html`, `login.html` and `map-21-system-performance.html`. The full folder (90 MB, mostly report screenshots) stays in the TransportNY theme.
> - [Tessera `design_system_v2/`](./examples/themes/tessera/design_system_v2/README.md) — complete; its `design-system/` and `pages/` subfolders are the deliverable shape this skill produces.

### Two ways to build it: a folder in the repo, or a static app through the connector

The method is the same both ways; where the files live and how they are checked differ.

| | In the repo (Claude Code) | Through the connector (`dms-mcp`) |
|---|---|---|
| Where the files live | a folder on disk (`src/themes/<brand>/design/` or the brand's design folder) | a **static app** on the site ([`building-a-static-app.md`](./building-a-static-app.md)): `design_create { name, base_url, direction }` writes every file as a grey wireframe; `static_app_write_file` / `static_app_read_file` change and read them |
| Tailwind | the Play CDN, or the site's served compiler | `/_app/_dms/tailwind.js`, served by the site. The content origin refuses every other origin: no CDN, no Google Fonts |
| Brand tokens | `tailwind.config` / `@theme` in the page, `_shared.css` | `tokens.js`, the **one** `@theme` block ([§8.0.6](#806-tokensjs--the-one-theme-block)) |
| Checks | your own scripts (the ds-nav check in §7.0.2, the icons audit) | `design_check` (the mechanical criteria, [§10.1](#101-what-design_check-tests)) and `static_app_check` (manifest, entry, other origins) |
| Looking at it | a browser, `card-shot.mjs` | `page_screenshot` ([§8.2](#82-look-at-every-page-and-revise)) |
| Fonts, images | files in the repo, or Google Fonts | files of the app: `file_import`, `upload_link`, `static_app_write_file` with `encoding: "base64"` ([§8.0.7](#807-fonts-images-and-the-logo-as-files-of-the-app)) |

Both start from a written **direction** ([§0.5](#05-the-direction-comes-first)) and both mark their structure
with the `data-` attributes in [§8.0.8](#808-markers-what-the-checks-read); through the connector the checks
fail without them. Where this skill says "Play CDN" or "Google Fonts CDN", a connector design system uses
`/_app/_dms/tailwind.js` and font files of the app instead.

### CLI / connector, step by step

| Step | CLI (repo or app folder) | Connector tool |
|---|---|---|
| Write the direction, agree it with the user ([§0.5](#05-the-direction-comes-first)) | `DIRECTION.md` in the folder | `design_create { name, base_url, direction }` (refuses without one) |
| Lay out the files ([§7](#7-the-deliverable--folder-structure-and-pages-as-documentation)) | a folder on disk; `dms app push <dir> --pattern <p>` to serve it as a static app | `design_create` writes the wireframe starter; `static_app_write_file` / `static_app_read_file` |
| Tokens ([§8.0.6](#806-tokensjs--the-one-theme-block)) | `@theme` in the page, `_shared.css` | `tokens.js` via `static_app_write_file` |
| Fonts, images, logo ([§8.0.7](#807-fonts-images-and-the-logo-as-files-of-the-app)) | files in the folder | `file_import { url, into: { app } }`, `upload_link { into: { app } }` |
| Look and revise ([§8.2](#82-look-at-every-page-and-revise)) | a browser, `card-shot.mjs` | `page_screenshot { app, file }` at both widths |
| Check ([§10](#10-done-criteria)) | your own scripts (§7.0.2), the icons audit | `design_check`, `static_app_check` |
| Show the user ([§10.4](#104-review-with-the-user)) | a local server | `static_app_url`, `static_app_preview` |

---

## Outcome

You ship a folder shaped like this:

```
brand-output/
├── README.md
├── _shared.css                 # @font-face + brand surface utilities
├── design-system/              # FIVE pages documenting the brand
│   ├── theme.html                  · color, type, icons, spacing tokens
│   ├── layouts.html                · Layout + LayoutGroup variants (the page chrome)
│   ├── grid.html                   · the page-content column grid (sectionArray)
│   ├── components.html             · every UI primitive THIS theme uses
│   └── patterns.html               · composed multi-primitive patterns
└── pages/                      # one or more theme-chosen example pages
    └── <one or more>               · show this theme's intended use
```

Every `.html` file is a **plain HTML page** that loads Tailwind from
the CDN and the brand's surface utilities from `_shared.css`. No build
step. No JSX. No React, Vue, or any framework. No JavaScript bundler.

The point of this deliverable is to give a downstream engineer (or
the [translation skill](./translating-design-system-to-dms-theme.md))
everything needed to write the `theme/theme.js` overlay without going
back to the designer for clarifications: every primitive the brand
uses appears at least once in `components.html`; every multi-primitive
composition appears in `patterns.html`; every Layout / LayoutGroup
variant the brand ships appears in `layouts.html`; the page-content
column grid and the column-span vocabulary appear in `grid.html`;
every foundational token appears in `theme.html`.

**Note on naming (changed from earlier passes):** what is now
`layouts.html` was previously called `grid.html` in older versions of
this skill. The name was misleading — that page documents *page chrome
shapes* (Layout + LayoutGroup variants), not the column grid that
sections live on. The actual page-content grid (the `sectionArray`
column system that all sections render against inside any LayoutGroup)
now gets its own dedicated page named `grid.html`. Both pages are
required. If you are updating an older design system, rename the old
`grid.html` to `layouts.html` and add a new `grid.html` per §7.4.

---

## The workflow

1. **Read the brand brief** for the aesthetic decisions
   ([`brand-tessera.md`](./examples/research/dms%20product/brand-tessera.md) /
   [`brand-lingua.md`](./examples/research/dms%20product/brand-lingua.md)).
   If the user has a handoff (mockups, an existing site), it is the contract: copy its content and structure
   (§7.7.1).
   **Then write the direction and show it to the person** ([§0.5](#05-the-direction-comes-first)): the central
   idea, three to five signature details, type and color intent, references, what the brand is not. Wait for
   their reply before making any file. Through the connector, `design_create` takes it and saves it as
   `DIRECTION.md`.
2. **Read [§1–§9 below](#0-why-this-document-exists)** for the
   structural grammar — what surfaces exist, how they nest, what
   knobs the theme system exposes.
3. **Know the primitive catalogue (§2)** — the actual primitives that
   will need themed mockups (`Button`, `MultiSelect`, `Card`, `Tabs`, …).
   Each has a theme block (its key list is in the translation skill's
   §3.2) that the translation skill will fill — your mockups become the
   visual brief that drives those theme overlays.
4. **Produce `_shared.css`** — `@font-face` declarations and any
   brand surface utilities (`.tny-pane`, hover/press effects) that
   cannot be expressed as Tailwind utilities.
5. **Produce `design-system/`** — five DMS-shaped HTML pages
   (`theme`, `layouts`, `grid`, `components`, `patterns`).
6. **Produce `pages/`** — one or more theme-chosen example pages.
   **Every section on every example page must be laid out on the
   column grid documented in `grid.html`** — see §7.4.
7. **Look at each page after you build it** ([§8.2](#82-look-at-every-page-and-revise)): screenshot it at
   desktop and phone width, list what is wrong against the direction, fix it, look again.
8. **Check it** ([§10](#10-done-criteria)): `design_check` and `static_app_check` through the connector, then
   review with the user one round at a time ([§10.4](#104-review-with-the-user)). Then make the theme with
   [`translating-design-system-to-dms-theme.md`](./translating-design-system-to-dms-theme.md).

[**Implementation rules** (§8)](#8-implementation-rules-for-mockup-pages)
are non-negotiable: **plain HTML + Tailwind CDN + the brand's
`_shared.css`, nothing else**. If you find yourself reaching for
React or a build step, stop — the constraint is the feature.

---

## 0. Why this document exists

DMS is not a blank canvas. It is a **constrained composition system**:
every UI in the product is built from a small set of themed primitives
arranged inside a fixed hierarchy. The constraint is the feature —
authors compose pages without writing code precisely because the
primitives and the hierarchy are fixed.

A designer given only a brand brief will inevitably produce designs
DMS can't render — custom heroes with absolutely-positioned art,
novel nav patterns, bespoke layouts per page. **Don't.**

The deliverable for a DMS design system is not "new components." It
is a brand's chosen styling for the existing primitives, shown
inside the platform's existing layout shapes, rendered against real
content.

**Each entry under `design-system/` and `pages/` is a *DMS-shaped
page***, not a flat HTML mockup. It is laid out as a Layout
containing LayoutGroups containing Sections — the same structure
the brand has to render in real DMS sites. This means the design
system **documents itself using the platform it documents**.

---

## 0.5 The direction comes first

Before any file exists, decide what the brand looks like and why. The structure this skill describes (and the
grey wireframe `design_create` writes) gives you everything a DMS design system needs **except a look**. The
look comes from the direction. A design system made without one comes out generic: the scaffold with new
colors. (The connector's P10 runs passed every mechanical check and still came out generic for this reason.)

Through the connector, `design_create` refuses to start without a direction, saves it as `DIRECTION.md`, and
`design_check` holds the pages to it (the `direction` criterion, §10.1). In the repo, write `DIRECTION.md` at
the root of the design-system folder yourself, with the same five headings.

### What a direction says

Five parts, short. A page of text at most.

1. **The central idea, in one sentence.** What the brand is like, put as an image someone can see. Not a list
   of adjectives ("modern, clean, friendly" fits every brand). A good one rules things out: "A trail map you can
   trust in the rain" says high contrast, sturdy type, no faint grey text, nothing decorative that hides the
   route.
2. **Three to five signature details.** The few visual moves that carry the idea, so that a page with them
   could only be this brand. Each has a name, a **marker name** in backticks (lowercase and underscores), what
   it is, where it shows, and how the theme will carry it (below).
3. **Type and color intent.** Which kind of face for headings and for text, and why; which colors do which jobs
   (the action color, the surfaces, the one accent). Intent, not hex values: those come in the tokens.
4. **Two or three references.** Sites, printed things or styles to learn from, each with what to take from it.
   "Like Stripe" says nothing; "Ordnance Survey maps: the contour-brown rules and the dense, legible labels"
   does.
5. **What it is not.** The looks a reader might expect and the brand refuses. The generic default gets ruled
   out here by name.

### Show it to the person, and wait

Write the direction in the chat, as the five parts, and ask whether it is right. **Wait for their reply before
making any file** (before `design_create` through the connector). Change what they change. A direction they
haven't seen is a guess, and every page after it inherits the guess.

Then save it. Through the connector, pass it to `design_create` as markdown with the five `##` headings, or as
fields:

```json
{
  "name": "Ridgeline Trails",
  "base_url": "/design",
  "direction": {
    "central_idea": "A trail map you can trust in the rain: plain, sturdy, and readable at a glance.",
    "signature_details": [
      { "name": "Contour rules", "slug": "contour_rules", "what": "thin brown double rules between bands, like contour lines", "where": "under every band header", "theme": "a layoutGroup decorations class: border-y-2 border-double" },
      { "name": "Blaze tabs", "slug": "blaze_tabs", "what": "a short painted bar before each section title, in the trail's blaze color", "where": "section titles, the active nav item", "theme": "rich-text heading classes and the nav's active class: border-l-8" },
      { "name": "Mile markers", "slug": "mile_markers", "what": "numbers set large in a condensed face, as on a trail post", "where": "stats, card numbers, the page counter", "theme": "a fonts entry for the condensed face, and a textSettings style" },
      { "name": "Field-guide cards", "slug": "field_guide_cards", "what": "square-cornered cards with a heavy top edge and no shadow", "where": "every card and dialog", "theme": "dataCard and dialog classes: rounded-none border-t-4 shadow-none" }
    ],
    "type_and_color": "Headings in a sturdy slab serif, text in a plain humanist sans at a generous size; a condensed face only for numbers. Forest green for actions, map-paper cream surfaces, contour brown for lines, one blaze orange accent used sparingly.",
    "references": [
      "USGS topographic maps: the contour browns and the dense, legible labels",
      "National Park Service signs: the routed letters and the brown-and-cream palette",
      "Field guides (Peterson): plain cards, one specimen per card, a heavy rule on top"
    ],
    "not": ["outdoor-gear marketing: no full-bleed hero photos with white text", "rustic: no wood textures or hand-drawn fonts", "an app dashboard: no pastel cards with soft shadows"]
  }
}
```

`DIRECTION.md` comes out as:

```markdown
# Direction: Ridgeline Trails

## Central idea

A trail map you can trust in the rain: plain, sturdy, and readable at a glance.

## Signature details

- **Contour rules** (`contour_rules`): thin brown double rules between bands, like contour lines. Where: under every band header. The theme carries it by a layoutGroup decorations class: border-y-2 border-double.
- **Blaze tabs** (`blaze_tabs`): ...

## Type and color
...
## References
...
## What it is not
...
```

What `design_check` reads back: the five `##` headings (`Central idea`, `Signature details`, `Type and color`,
`References`, `What it is not`), each non-empty; three to five signature details, one list item each, each
with a usable marker name (the first `code` span, else the bold name made lowercase with underscores; at most
40 characters, starting with a letter), no two the same; two or three references, one list item each. If the
person later changes the direction, edit `DIRECTION.md`.

### Signature details a theme can carry

A design system is HTML you write freely; the live site is drawn by the library's components, styled by the
theme's class strings. A signature detail is only worth choosing if the site can show it. Prefer details made of
what a theme has today:

| A theme carries | So a detail can be |
|---|---|
| **Fonts** (`fonts`: font files stored with the theme) | a distinctive heading face, a face for numbers only, small caps for labels |
| **Colors**, as class strings on every primitive | a color doing one job everywhere (the action color, one accent used only on the current item) |
| **Borders, radius, shadow** on cards, sections, dialogs, inputs | square corners with a heavy top edge; double rules; no shadows at all; a thick focus ring |
| **Band backgrounds and `decorations`** (each LayoutGroup band can draw extra elements with their own classes) | a rule, a stripe or a corner mark on every band; a tinted header band |
| **Section cards** (`pages.sectionArray`: backgrounds, borders, radius per section) | a card treatment authors can switch on per section |
| **Navigation classes** (TopNav, SideNav: every item, level and state) | an active item marked with a bar, a tab or an underline in the accent |
| **Rich-text styles** (`textSettings`, the `lexical` keys) | a heading with a bar before it, an uppercase tracked eyebrow, a pull quote |
| **Arbitrary Tailwind values and properties** in any class string | gradients (`[background:linear-gradient(...)]`), a clipped edge (`[clip-path:polygon(...)]`), letter spacing |
| **The logo** (`logo.img`: an image file of the theme; an SVG you write is fine) | the mark, in the nav, on every page |

What a theme published through the connector **can't** carry. Don't build a direction on these; if one matters
to the brand, say so plainly in `DIRECTION.md` and `README.md` instead of promising it:

- **Stylesheet rules.** No custom CSS beyond fonts: no `::before` content, no keyframe animations, no `@media`
  rules of your own. `_shared.css` rules stay in the design system. (A theme registered in code can inject CSS
  through a `fonts` `style` entry, translation skill §6.1; a published theme can't.)
- **An image as a background inside a class.** A theme names its files as `"./images/x.png"` only as a whole
  value (the logo, a font source); `bg-[url(./images/x.png)]` doesn't resolve. Photos belong in the page's
  content, added by authors.
- **New markup.** Every component's elements are fixed: no extra element inside a button, no ornament inside a
  card beyond what its classes draw. Band `decorations` are the one place to add an element.
- **New icons.** Only the library's icon names (§7.2.2).
- **Per-page art direction.** The theme styles every page the same way; a different look for one page is the
  author's choice of sections, not the theme's.

### What makes a good signature detail

- **It carries the idea.** Read the central idea, then the detail: you should see why one leads to the other.
- **It repeats.** It shows on most pages, in the same place, so a visitor learns it. A one-off flourish on the
  home page isn't a signature.
- **It survives the phone.** At 390 px it still shows (a double rule does; a wide two-column flourish doesn't).
- **It is specific.** "Rounded cards" is a default. "Square cards with a 4 px top edge in the accent" is a
  decision.
- **It is cheap for the theme.** One class string on one key beats a detail that needs ten keys to agree.

### Mark where each one shows

On every page that shows a signature detail, put `data-signature="<marker name>"` on the element that carries it
(one element can carry several: `data-signature="contour_rules blaze_tabs"`). Each detail must show on at least
one page; `design_check` fails the `direction` criterion otherwise, and fails a marker that names no detail.
`README.md` says the system starts from `DIRECTION.md` and links it (`design_check` looks for the file name).

---

## 1. The five-layer hierarchy

Every DMS surface lives somewhere inside this nest:

```
Site
└── Layout                  ← every page is wrapped in one
    ├── (TopNav)            ← optional, configured per layout
    ├── (SideNav)           ← optional, configured per layout
    └── childWrapper
        └── LayoutGroup     ← one per "band" (header / content / footer)
            └── LayoutGroup wrapper
                └── Section ← one per content unit (the editable block)
                    └── Component (from the registry)
                        ├── Card / Spreadsheet / Graph / Map /
                        │   Lexical / Header / Footer / Filter / …
                        └── (inside data sections) UI primitives:
                            Table, Input, MultiSelect, Switch, Button,
                            Icon, Pill, Tabs, Modal, Drawer, Popup, …
```

The same hierarchy renders a marketing homepage, a dataset admin
page, an analytics dashboard, and a map viewer. The differences are
configuration of which Sections appear in which LayoutGroups under
which Layout — not different code paths, not custom layouts per use
case.

### The five layers, named and described

| Layer | Component | Owns | What the designer styles |
|---|---|---|---|
| **Site** | `DmsSite` | Routing, theme resolution, the `ThemeContext` | Nothing directly — supplies the theme that everything else reads. |
| **Layout** | `Layout` | Page chrome: outer wrapper, optional TopNav, optional SideNav, content area. | Wrapper class stack (5 keys); whether/how TopNav and SideNav render; widget slots in those navs. |
| **LayoutGroup** | `LayoutGroup` | A band of content within a page. Three positions: `header` / `content` / `footer`. | Wrapper class stack (3 keys); named variants per use case (default `"content"`, `"header"`, `"auth"`). |
| **Section** | the page pattern's section component | A single editable block — title, group membership, the component instance it wraps. | Section chrome (titles, menus, group dividers — mostly via the pattern theme). |
| **Component / Primitive** | Component-registry entries (Card, Spreadsheet, Graph, Map, Lexical, etc.) + UI primitives (Button, Input, MultiSelect, …) | The actual content rendering. | Each primitive's design treatment. |

Two cross-cutting concerns:

- **textSettings** — the global type scale. Heading sizes, body
  sizes, named font roles. Consumed by Card, Lexical, Header, and
  any column type that renders text. The brand should document this
  on `theme.html`.
- **Icons** — a name → SVG-component map. Components reference icons
  by name, never by import. The brand ships an icon set and its
  registry of names; document on `theme.html` (the `#icons` catalog).
  **The icon set is a first-class deliverable: every `<svg>` in a design
  page must be a *named* registry icon**, tagged `<!-- icon: Name -->`
  (or `<!-- decorative -->` for inline art that isn't an icon). The set
  must cover every icon the pages use, or those glyphs can't be
  referenced when the design becomes live DMS pages (an unregistered
  name renders nothing). Keep it honest with an icons-audit script,
  and generate the runtime registry with an icons-sync script — full
  lifecycle (and copies of both scripts) in [`managing-design-system-icons.md`](./managing-design-system-icons.md).
  A theme published through the connector can't add icons at all: it can only **name** icons the library
  already has (§7.2.2).

### The section grid between the band and the section

Inside each LayoutGroup band, sections sit on one column grid (`pages.sectionArray`, §7.4): Layout →
LayoutGroup → **section grid** → Section → Component → primitives. The design pages write the three
structural layers as plain HTML with the wrapper names as their roles, and mark them so the checks can read
them (§8.0.8):

```html
<div data-layout="app" class="outerWrapper…">              <!-- Layout: outerWrapper > wrapper > wrapper2 > wrapper3 > childWrapper -->
  …
  <div data-layout-group="content" class="wrapper1…">      <!-- the full-width band: its background -->
    <div class="wrapper2…">                                 <!-- the inner container: max width, alignment, padding -->
      <div data-section-grid class="w-full grid grid-cols-12 gap-0 max-w-[1200px] mr-auto">  <!-- container + content width -->
        <div data-section data-size="8" class="col-span-12 md:col-span-8 p-3">              <!-- a section: span + gutter -->
          <div class="border border-line rounded-card bg-surface">                          <!-- its inner box: border, radius, fill -->
            <!-- the component -->
          </div>
        </div>
      </div>
    </div>
  </div>
</div>
```

---

## 2. The primitives catalogue — the library's `ui/components`

The primitive set is fixed by the library. Its UI components are the
authoritative list:

```
Button ButtonSelect Card CardColumnPicker Colorpicker DeleteModal Dialog
DialogActions DndList DraggableList Drawer FieldLabel FieldSet FileInput
Icon Input Label Layout LayoutGroup List Logo Modal MultiSelect Pagination
Permissions Pill Popup Select SideNav Switch Tabs Textarea ThemeToggle
TopNav draggableNav (Nestable)
graph_new (avlGraph)  lexical  map  navigableMenu  nestableInHouse  table
```

Each is a primitive your mockups will need to depict at least once on
`components.html` (unless this theme is explicit about not supporting
it). Each has a theme block (a `.theme.js`/`.theme.jsx` sibling in the
library) that is the contract the translation skill will fill in — your
design decisions become that block's class strings.

For this skill, the primitive list matters because **you can't
design what you don't show**. The translation skill can only fill in
keys for primitives whose visual treatment you committed to.

### Finding the canonical theme keys for any primitive

Every primitive ships a theme block (a `.theme.{js,jsx}` sibling next
to its source). That block **is the contract** — its default object
lists every key the component reads. When you're deciding what states /
sub-elements / depths to depict in `components.html`, let its key set
tell you what the primitive can be skinned on. The full key list for
each primitive is in
[`translating-design-system-to-dms-theme.md` §3.2](./translating-design-system-to-dms-theme.md#32-the-lookup-table);
the top-level theme key each lives under:

| Primitive | Theme key |
|---|---|
| Layout | `layout` |
| LayoutGroup | `layoutGroup` |
| TopNav | `topnav` |
| SideNav | `sidenav` |
| Button | `button` |
| Input / Textarea | `input`, `textarea` |
| MultiSelect | `multiselect` |
| Tabs | `tabs` |
| Switch | `switch` |
| FieldSet | `field` |
| Dialog | `dialog` |
| Modal | `modal` |
| Drawer | `drawer` |
| DeleteModal | `deleteModal` |
| Card (data) | `dataCard` |
| Pill | `pill` |
| Icon | `icon` (+ the `Icons` name→component map) |
| Logo | `logo` |
| Table | `table` |
| Lexical | `lexical` |
| avlGraph | `avlGraph` |
| Map | `map` |
| NavigableMenu | `navigableMenu` |

Pattern-level keys sit under the pattern's name: `pages.*`,
`datasets.*`, `auth.*`.

**Why this matters for *this* skill:** a primitive whose theme
exposes `navitem_level_2` / `navitem_level_3` / `subMenuWrapper_2`
expects you to show level-2 navitems, level-3 navitems, and the
flyout submenu somewhere. If your mockup only depicts a flat menu,
the translation skill won't know what those keys should look like
and will have to invent (or worse, leave the platform default
showing through). **Mockup coverage drives theme completeness.**

### Navigation primitives

- **`TopNav`** — horizontal page chrome. Logo + menu + utility
  widgets. Multi-level (max-depth configurable). Has a mobile
  toggle and submenu flyouts.
- **`SideNav`** — vertical page chrome. Logo at top + menu
  + bottom widgets. Up to 4 nesting levels with `_level_N` styling.
- **`navigableMenu/`** — keyboard-navigable popover menu used
  inside other components (section menus, column-config toolbars).
- **`draggableNav`** — drag-to-nest lists used in the side-nav
  editor and page tree.

### Form & interaction primitives

- **`Button`** — the action primitive. Multiple named styles
  encouraged: `default`, `plain`, `active`, `danger`, `ghost`.
- **`Input`**, **`Textarea`** — text inputs.
- **`MultiSelect`** — the canonical selection primitive (also
  used as the single-select trigger via `singleSelectOnly: true`).
  ~25 theme keys — design its trigger, token chips, menu shell,
  search input, smart-menu mode, tabular mode, and error states.
- **`Tabs`** — horizontal tab strip.
- **`Switch`** — boolean toggle.
- **`FieldSet`** — container for form fields with label and
  help text.
- **`Label`** — plain text label primitive.

### Overlay primitives

- **`Dialog`** — modal with sized variants `xs`..`5xl`.
- **`Modal`** — larger persistent overlay.
- **`Drawer`** — slide-in panel.
- **`Popup`** — floating tooltip/popover base.
- **`DeleteModal`** — destructive-action confirmation.

### Container & atom primitives

- **`Card`** — the workhorse Card section. The single most
  important primitive in DMS: authors compose pages by picking
  columns from a data source, setting spans, choosing fonts,
  hiding/showing parts. Design its cards-grid, cells-grid, per-cell
  wrappers, header/value, image cells, link cells, and full-bleed
  variants. **Budget real time for this.** See the themes-layer
  guide ([copy](./examples/themes/CLAUDE.md)).
- The Card's theme block (`dataCard`) is the source of truth for its
  key set.
- **`Pill`** — inline status / badge / chip. Multiple colour
  variants matching the brand's accent system.
- **`Pagination`** — page nav for tables.
- **`Icon`** — icon wrapper that looks names up in the registry.
- **`Logo`** — the brand-mark widget.
- **`table/`** — the spreadsheet / data-grid. Header, sortable,
  alternating rows, paginated, editing state.

### Rich content primitives

- **`lexical/`** — rich-text editor. Headings, paragraph, lists,
  code, quote, link, image. Inherits headings from `textSettings`.
- **`graph_new/`** (`avlGraph`) — the chart component (the legacy
  `graph/` has been removed).
  Container, title, axis, grid, tooltip + color palette.
- **`map/`** — MapLibre wrapper. Container, controls, legend,
  popover.

### Cross-cutting / less-common primitives

- **`attribution`**, **`filters`** — page-pattern chrome.
- **`DndList`**, **`DraggableList`** — drag handles,
  drop zones, ghost styles.
- **`ButtonSelect`**, **`Colorpicker`** — specialised
  inputs.

### Pattern-level components

These live in the library's pattern folders (page, datasets, auth,
admin) rather than in `ui/components` — they're tied to a specific pattern (page,
datasets, auth, admin):

- **`pages.attribution`** — data-source attribution chip.
- **`pages.complexFilters`** — filter-tree editor inside data
  sections.
- **`pages.sectionGroupsPane`** — group-layout editor (admin).
- **`pages.search*`** — site-wide search.
- **`datasets.datasetsList`** — dataset index page chrome.
- **`datasets.metadataComp`** — dataset column-config UI.
- **`auth.login`** / **`auth.signup`** — auth pages.

Show these on `patterns.html` so the translation skill knows their
intended treatment.

---

## 3. The Layout component

Every page is wrapped in a `<Layout>`. The Layout owns the page's
chrome: an outer wrapper, optional TopNav, optional SideNav, and
the content area where LayoutGroups live.

### 3.1 Markup tree

```jsx
<div className={theme.outerWrapper}>
  {headerChildren}                           // optional, e.g. a top banner
  <div className={theme.wrapper}>
    <div className={theme.wrapper2}>
      {topNav.size !== 'none' && <TopNav … />}
      <div className={theme.wrapper3}>
        {sideNav.size !== 'none' && <SideNav … />}
        <div className={theme.childWrapper}>
          {children}                         // ← LayoutGroups go here
        </div>
      </div>
    </div>
  </div>
  {footerChildren}                           // optional, e.g. a footer band
</div>
```

### 3.2 What the brand decides per Layout style

| Key | What it controls |
|---|---|
| `outerWrapper` | Page background fill, top-level isolation. |
| `wrapper` | Flex direction of the full page, min-height, responsive breakpoint behaviour for the nav row. |
| `wrapper2` | The column containing TopNav + content. Controls max-width, alignment, content stretching. |
| `wrapper3` | The row containing SideNav + content. Controls flex direction, alignment between nav and content. |
| `childWrapper` | The content area itself. Parent of LayoutGroups. |

### 3.3 Recommended Layout variants

A typical brand should ship at least three named Layout styles:

| Name | When | Characteristics |
|---|---|---|
| `default` | Marketing site, public-facing pages | Both navs may be absent; generous max-width content area; light background. |
| `app` | Authoring / admin / dashboard surfaces | SideNav visible (compact), narrower content gutters, denser. |
| `bare` | Auth pages, embedded views, print | No navs, no chrome, content fills the viewport. |

These names are conventions only — the system doesn't require them.
But shipping multiple Layout styles is a clear way to signal "the
system is themable per context."

`layouts.html` is where these variants get rendered — one per Card on
that page, with a mini-mockup of the chrome each variant produces.

---

## 4. The LayoutGroup component

A LayoutGroup is a **band of content** within a Layout's content
area. A page may have several — a `header` group, one or more
`content` groups, a `footer` group. Each group hosts one or more
Sections.

### 4.1 Markup tree

```jsx
<div className={theme.wrapper1}>           // outer band (full-width)
  {outerChildren}                          // optional band-prefix content
  <div className={theme.wrapper2}>         // inner container (often max-width + bg)
    <div className={theme.wrapper3}>       // content alignment (often unused)
      {children}                           // ← Sections render here
    </div>
  </div>
</div>
```

### 4.2 Recommended LayoutGroup variants

| Style | Use | Differentiating treatment |
|---|---|---|
| `content` (default) | Main page body | Boxed: shadow, rounded corners, surface card, generous padding. |
| `header` | Top of page (hero, title band) | Unboxed: no shadow, no rounded corners, content sits on the Layout background. |
| `auth` | Sign-in / sign-up pages | Boxed and centred vertically (`place-content-center`). |
| `footer` *(optional)* | Bottom band | Full-bleed, distinct contrast, no shadow. |
| `workbench` *(optional)* | Maps, wide tables, tools | Full width, no max width, no padding (§7.3.2). |
| `feature` *(optional)* | Highlight band | Brand's choice. |

Keep these names. The page editor offers band variants **by name**, a new band gets `content`, and a band whose
name the theme lacks falls back to the theme's first style. Add the brand's own (`feature`, `content_tint`) when
pages use them.

`layouts.html` is where these get rendered — one Card per named style,
showing the surface recipe (boxed vs. unboxed, shadow vs. flat,
padding density).

---

## 5. Sections (briefly)

A Section is a single editable block on a page. From the designer's
perspective:

- Sections don't have a meaningfully designable wrapper of their
  own beyond what the pattern theme provides (titles, group
  dividers, edit-mode chrome).
- The interesting design surface is the **component the Section
  wraps**: Card, Spreadsheet, Graph, Map, Lexical, Header, Footer,
  Filter, etc. Style those.
- Section chrome (titles, drag handles, the section menu in edit
  mode) lives under the page-pattern theme — show it on
  `patterns.html` under "section toolbar" / "pattern-editor chrome."

The designer mostly does not need to design Section chrome
directly. Style the *components* sections wrap and the *LayoutGroup*
sections sit inside; the Section chrome will compose around them
coherently.

---

## 6. What "design" actually changes — and what it doesn't

DMS does not use CSS variables or design tokens in the modern sense.
Everything that the brand ships becomes Tailwind utility classes
inside the JS theme (handled by the translation skill). This means
the design has to be **expressible as Tailwind utility classes plus
a small amount of `@font-face` / brand surface CSS**.

### Tailwind-first, with the Play CDN

**Use Tailwind utilities for every styling decision you can.** That
includes spacing, layout, colour, type, borders, radii, shadows,
hover/focus/active states, responsive variants — anything Tailwind
covers. The mockups load Tailwind from the Play CDN
(`https://cdn.tailwindcss.com`) in `<head>`, which keeps the
deliverable build-step-free: a designer opens any `.html` file in a
browser and the styles just resolve.

If a styling need genuinely cannot be expressed as a Tailwind class
(custom `@font-face`, a complex multi-property hover transition, a
brand surface like `.tny-pane` that mixes blend modes with
gradients), drop it into `_shared.css` next to the mockups. Keep
`_shared.css` small — every rule in there is something the
translation skill will have to mirror into
`theme/index.css.additions` later.

**Through the connector there is no CDN.** A static app's pages are served from a content origin that refuses
every other origin, so the Play CDN and Google Fonts don't load there. Every page loads `tokens.js` (the brand's
one `@theme` block, §8.0.6), then `/_app/_dms/tailwind.js` (Tailwind's in-browser compiler, served by the DMS
server beside the bridge), then `ds-nav.js`. The brand's colors, faces and sizes are `@theme` tokens, not a
`tailwind.config` block, and the pages use them as classes (`bg-primary`, `font-display`, `text-h2`).

**Don't reach for vanilla CSS just because it's a few characters
shorter.** The build-step-free constraint and the Tailwind-first
constraint pull in the same direction: a brand whose mockups are
98% Tailwind utility classes is a brand whose theme overlay is
99% Tailwind utility classes.

### In scope

- **Tailwind utilities** on every primitive's wrapper / child /
  state classes (via the Play CDN — no install, no build).
- **Brand-extended Tailwind config**, expressed inside the page's
  `<head>` via the Play CDN's inline config block (so the brand's
  named colours and font families work in arbitrary mockups):
  ```html
  <script>
    tailwind.config = {
      theme: {
        extend: {
          colors: { bone: '#F4F1EA', slate: '#2A2F36', oxide: '#B5532C' },
          fontFamily: { display: ['Newsreader','serif'], sans: ['IBM Plex Sans','sans-serif'] },
        }
      }
    }
  </script>
  ```
- **Webfonts** loaded via `@font-face` in `_shared.css` (mirrored
  later into `theme/index.css.additions`).
- **Brand surface utilities** in `_shared.css` (e.g. `.tny-pane`,
  `.tny-card`) when an effect can't be expressed as a Tailwind
  utility.

### Out of scope

- **Custom DOM structure.** The components have fixed markup. If a
  design needs a different markup tree, that's a request to change
  a *component*, not a theme.
- **Custom JavaScript behaviour.** The mockups can't introduce
  interactions the live primitive doesn't have.
- **Per-page anything custom.** If a design idea only works for
  one page, it doesn't belong in a DMS theme.

---

## 7. The deliverable — folder structure and "pages as documentation"

```
brand-output/
├── README.md             # date, version, one-paragraph brand summary
├── _shared.css           # @font-face + surface utilities
├── ds-nav.js             # THE nav widget — one shared file, every page includes it
├── design-system/        # FIVE pages that document the brand
│   ├── theme.html            # color, type, icons, spacing tokens
│   ├── layouts.html          # Layout + LayoutGroup variants (page chrome shapes)
│   ├── grid.html             # the page-content column grid (sectionArray)
│   ├── components.html       # every UI primitive
│   └── patterns.html         # composed multi-primitive patterns
└── pages/                # one or more theme-chosen example pages
    └── <descriptive-name>.html
```

Through the connector the deliverable is a static app with a fixed file contract. `design_create` writes every
file below; keep the names, because `design_check` and `theme_check` look for them (`contract_files`, §10.1):

```
DIRECTION.md                  the direction (§0.5)
index.html                    overview: brand summary, a link to every page (the app's entry)
README.md                     the brief; what the theme is and isn't designed for; which pages prove it; cites DIRECTION.md
dms-app.json                  {"name": "Harbor design system", "entry": "index.html", "kinds": []}
tokens.js                     the ONE @theme block (§8.0.6)
_shared.css                   @font-face, and the few rules Tailwind can't express
ds-nav.js                     the ONE navigation widget; every page loads it (§7.0.2)
design-system/theme.html      color, type, icon and spacing tokens
design-system/layouts.html    Layout and LayoutGroup variants, the wrapper-class table, section widths
design-system/grid.html       the section column grid
design-system/components.html every UI primitive, brand-skinned
design-system/patterns.html   composed patterns
pages/<name>.html             one or more example pages, on the grid (at least one)
fonts/*.woff2, images/*       optional: the brand's font files, logo and images (§8.0.7)
```

`README.md` is one short file: that the system starts from `DIRECTION.md` (link it); the brand in a paragraph;
the brief or handoff it follows; the primitives and layouts the theme is designed for and those it is not;
which example pages prove it; every rule in `_shared.css` that will not carry over to the site; anything in the
brief you decided against, and why.

### 7.0 Every page must navigate to every other page

A reviewer (designer, engineer, prospective customer) opens any
single HTML file and needs to be able to **reach every other page
in the deliverable** — the pages beside it in one click, anything
else in two. The five `design-system/` pages and every `pages/`
example must include two navigation mechanisms:

#### 7.0.1 TopNav integration

The TopNav on `design-system/` pages doubles as the design system
navigation. Instead of showing placeholder product nav items, it
shows the brand logo, a "Design System" label, and direct links to
all five `design-system/` pages. The current page is highlighted
with the brand accent color. A subtle page counter (e.g. "3 / 5")
sits at the far right.

This keeps the TopNav functional rather than decorative, while
still demonstrating the brand's TopNav styling (floating, rounded,
shadow, etc.). The product-style TopNav with real site navigation
items is documented as a pattern on `layouts.html`.

On `pages/` examples the TopNav should show the product navigation
(not the design system links) — those pages demonstrate real
product surfaces.

#### 7.0.2 Floating navigation widget — one shared, section-contextual `ds-nav.js`

Every page must include a **floating navigation widget**: a compact
icon button fixed to the bottom-right of the viewport that opens a
panel of links. Two rules govern it, and both matter:

**Rule 1 — it is ONE shared file, not per-page HTML.** Write
`ds-nav.js` once at the deliverable root; every page includes it as
its last line before `</body>`:

```html
<script src="../ds-nav.js"></script>       <!-- ../../ from a nested page folder -->
```

Never paste widget markup into a page. A deliverable grows to 30–40
pages; a per-page copy means every new page is an N-file edit,
which is why inline widgets always end up listing different pages
on different pages of the same deliverable. Adding a page must be
**one line in `ds-nav.js` plus the script tag** — nothing else.

**Rule 2 — it navigates by SECTION, not as one flat list.** The
widget mirrors how a real DMS site navigates: you are somewhere,
you see that section's pages, and you switch sections deliberately.
`ds-nav.js` declares the deliverable's sections, detects which one
owns the current page from `location.pathname`, and renders:

1. **The current section, expanded** — its pages in flow order,
   numbered, the current page highlighted in the brand accent (an
   accent-tint row background reads better than color alone).
2. **A `jump to section` group** — one link per *other* section,
   pointing at that section's **landing page**, with its page count
   and a `→` affordance.

A section is a product area, not a folder — `design-system/` is one
section, but `pages/` usually holds several (a public site, an
admin area, one linked workflow). Nested folders are fine and a
linked multi-page workflow should be its own section.

Why sections: a flat panel listing 22+ links is a wall of text that
tells the reviewer nothing about where they are, and it stops
scaling exactly when the deliverable gets interesting. Sectioned,
the panel stays ~10 links, states the current context in its
header, and every page is at most two hops away. It also
**dogfoods the platform's own IA** — the widget navigates the way
the DMS SideNav/TopNav navigates a real site, so reviewing the
mockups rehearses using the product.

The mechanics:

```js
/* ds-nav.js — dev scaffolding only, never ships on a live DMS site. */
(function () {
  var SECTIONS = [
    { key: 'ds', label: 'Design System', dir: 'design-system', landing: 'theme.html', pages: [
      { f: 'theme.html', t: 'theme tokens' }, { f: 'layouts.html', t: 'layouts' },
      { f: 'grid.html', t: 'grid' }, { f: 'components.html', t: 'components' },
      { f: 'patterns.html', t: 'patterns' },
    ]},
    { key: 'public', label: 'Public Site', dir: 'pages', landing: 'home.html', pages: [
      { f: 'home.html', t: 'home' }, { f: 'section-landing.html', t: 'section landing' },
    ]},
    { key: 'wf', label: 'County Actions Workflow', dir: 'pages/county-actions',
      landing: 'dashboard.html', pages: [ /* one linked flow = its own section */ ]},
  ];

  var path = location.pathname.toLowerCase();
  var curFile = path.split('/').pop() || 'index.html';

  // Match dir+file first, so a filename reused across folders
  // (dashboard.html) resolves to the right section; then file alone.
  var current = null, currentPage = null;
  function scan(withDir) { /* ...sets current + currentPage... */ }
  scan(true); if (!current) scan(false); if (!current) current = SECTIONS[0];

  // Depth comes from the SECTION TABLE, not the URL — so the links hold
  // whether design/ is the server root, a subpath, or opened via file://.
  var up = new Array(current.dir.split('/').length + 1).join('../');
  function href(dir, file) { return up + dir + '/' + file; }

  // ...build: header · current.pages (active = accent + tint) · 'jump to
  // section' · other sections' landing pages · mount fixed bottom-right...
})();
```

Styling requirements, unchanged from a per-page widget:

- Compact 40×40px rounded button, brand-dark background, white
  hamburger icon; white panel above it, brand radius and shadow.
- `position: fixed`, `z-index: 9999`, opacity + transform
  transition on open/close, `max-height: 72vh; overflow-y: auto`
  so a long section still fits.
- **Inline styles only** — build the style strings in JS from brand
  color/font constants. Never depend on the page's stylesheet: the
  widget must render correctly regardless of CSS load order or
  MIME-type issues.
- Wire `aria-expanded` on the button, close on outside-click and on
  `Escape`. It's a real navigation control; make it behave like one.

**Verify it, don't eyeball it.** Once the widget is written, run
every page's path through it and assert that (a) every `href`
resolves to a file that exists, and (b) exactly one link is marked
active and it is the current page. A ~30-line Node script with a
stub `location`/`document` does this for the whole deliverable in
one pass and catches the two failure modes that actually happen:
a page missing from `SECTIONS`, and a wrong relative depth in a
nested folder.

Reference implementation to copy from:
[MitigateNY's `ds-nav.js`](./examples/themes/mny/design/ds-nav.js) (7 sections, 29 pages, one nested
folder). The earlier
[TransportNY `ds-nav.js`](./examples/themes/transportny/TransportNY%20Design%20System/dms_design_system_v2/ds-nav.js) is the
same design but resolves hrefs by assuming all page folders are
siblings one level below the root, so it mis-links nested folders.

**Through the connector: edit the one `design_create` wrote; don't write your own.**
`static_app_read_file { app, path: "ds-nav.js" }`, then change only:

- `TITLE`, the name in the panel;
- `SECTIONS`, one `{ f, t }` line per page you add;
- `CLASSES`, the token classes of the links it puts in the page's slots, so they match the TopNav and SideNav
  demos on `components.html`.

What `design_check` holds it to (the `navigation` criterion, §10.1):

- **`SECTIONS` is a plain list**, `var SECTIONS = [{ label, dir, pages: [{ f, t }] }]`: objects, arrays,
  strings, numbers, no code and no `${…}` in it. `design_check` reads it as data, without running the script.
  Extra plain keys (a `key`, a `landing`) are allowed; a section opens on its **first** page. The root folder is
  `dir: ''` (the starter lists `index.html` there as "Overview"), and the href builder has to handle it.
- **Every HTML file of the app is listed exactly once**, `index.html` included: a page not listed has no active
  link; a page listed twice has two. Every listed page must be a file of the app.
- **Only the script marks the current page**, with `aria-current="page"` on one link in its floating panel. No
  page writes `aria-current` itself, and no page carries the widget's markup (`id="ds_nav"` or
  `id="ds_nav_panel"`). Mark the active item of a nav demo `data-active` instead.
- **Its class strings use tokens** (`token_classes`); the floating widget styles itself inline from the token
  variables (`var(--color-primary)`), so it shows whatever the page's CSS does.

The starter's script also **fills slots** in a page's own chrome, so the brand's TopNav and SideNav are used,
not just shown:

| Slot | Gets |
|---|---|
| `<nav data-ds-nav="topnav">` | the current section's pages, the current one marked `data-active` |
| `<span data-ds-nav="counter">` | "3 / 5" |
| `<nav data-ds-nav="sidenav">` | every section; the current one open with its pages, the current page marked `data-active` |
| `<nav data-ds-nav="footer">` | previous and next in the current section (the footer block of §7.0.3) |

The design pages' own TopNav and SideNav carry these slots. An example page in `pages/` shows the product's
navigation instead, and needs no slots. Under `links_resolve`, `design_check` also reports any relative link or
file reference on any page that isn't a file of the app, so run it after every page you add.

#### 7.0.3 Footer link block

A **footer link block** at the bottom of the page content, so a
long-scroll page is navigable from the bottom too. Scope it the same
way the widget does: **the current section's pages**, not the whole
deliverable. On a linked workflow this is the flow index ("2 of 5 ·
next: workspace →"), which is more useful than a page dump and
keeps the footer from going stale as sections are added.

#### Why two mechanisms?

The TopNav links are visible immediately but scroll out of view on
long pages. The floating widget stays accessible at all scroll
positions but is small and requires a click. Together they ensure
a reviewer can always navigate, whether they're at the top of a
page or deep into a 900-line components reference.

The widget is documentation scaffolding, not Layout chrome. It
never appears on a live DMS site. Keep its styling out of
`theme.js` — it lives in `ds-nav.js` only, and that file is not
part of the theme handoff.

### 7.1 The "pages as documentation" principle

Every file in `design-system/` and `pages/` is structured as a real
DMS page would be — a Layout containing one or more LayoutGroups
containing Sections. This is **non-negotiable** and is the single
most important constraint on the deliverable.

Why:

- **It dogfoods the platform.** The design system documents itself
  using the platform it documents. If the brand can't render its
  own design system as a DMS site, it can't render anything.
- **It enforces the constraint.** A "components" page that listed
  19 primitives in a flat HTML grid would inevitably use grid
  tricks DMS can't produce. A "components" page laid out as actual
  Sections inside actual LayoutGroups can only show what DMS can
  actually render.
- **It's portable.** Each mockup is one Layout + LayoutGroup +
  Section stack — the same data shape as a real DMS row. The
  mockups can be ported to live DMS pages later by an engineer (or
  a follow-up agent) by translating the mockup HTML into DMS row
  JSON.
- **It looks like the product.** A potential customer browsing the
  design system sees what the product actually produces.

**Which Layout do the design-system pages themselves use?** The
brand's *product* Layout — the one a real authored page would use.
For a theme whose product surfaces ship a persistent SideNav
(Layout `app`), the design-system pages should also render inside
Layout `app` with that SideNav. The brand documents itself **as the
brand**, not in a generic documentation chrome. If a reviewer can't
tell the design-system pages apart from product pages at a glance
(modulo content), you've got it right.

### 7.2 `design-system/theme.html` — the tokens page

A single DMS-shaped page that documents the **foundational tokens**
the rest of the system inherits from. Read it as: "here is the
brand's vocabulary, before it is composed into anything."

**Recommended page structure** (Layout: `default`):

| LayoutGroup | Section | Shows |
|---|---|---|
| `header` | Lexical | Brand title + one-line summary |
| `content` | Card | **Color tokens** — every brand colour as a swatch with its Tailwind class name and role label (surface / ink / accent / divider) |
| `content` | Card | **Type specimen** — every distinct font specification used anywhere in `pages/` or any `design-system/` page, grouped by role. See §7.2.1 — this is the hard rule. |
| `content` | Card | **Icon set** — every icon in the registry, rendered at 16 / 24 / 32px, with its name underneath. The icon names are the API; this is where they're documented. |
| `content` | Lexical | **Spacing & radius** — visual swatches showing the spacing scale and the radius scale, with token names labelled |
| `content` | Lexical | **Typography pairings** — the display / sans / mono families called out by name with a sample paragraph each |

**What this page proves:** the brand's foundational layer is
complete. If a token is missing here, it'll be missing everywhere
that consumes it.

#### 7.2.1 The Type section — every variation must be declared here, with balance

**Hard rule:** every text variation used anywhere in `pages/*.html`
or any `design-system/*.html` mockup must reference a token
declared in the Type section of `theme.html`. If a mockup needs a
treatment that isn't on the Type page, *either* add the token
there first *or* fold the variation into an existing one — the
type system is the contract between design and theme.

The two failure modes this rule is balanced between:

| Failure mode | What goes wrong | How it shows up |
|---|---|---|
| **Too few tokens** (4–6 specs) | Designers can't express the brand's voice within the system; pages cheat with one-off inline styles; the system feels cookie-cutter | "I had to override `text-3xl` everywhere because `h1` was too generic" |
| **Too many tokens** (30+ specs) | Authors can't navigate the `valueFontStyle` dropdown; near-duplicates drift apart; the brand loses coherence | "We have three 11px-uppercase-tracked mono variants and nobody remembers which to use" |

**Target: 12–18 tokens** for most brands. Smaller for stripped-down
brands; larger only if you can defend each one with the rule below.

##### Universal naming pattern

Use the same role + size-token vocabulary across every theme. New
designers reading any DMS theme see familiar names; cross-theme
moves don't require relearning the API.

```
{role}{Size}[{Variant}]
```

- **role** — small set, universal across themes:
  - `display` — the brand's display family for headlines
  - `displayItalic` — the italic variant if the brand uses italic display
    for distinct moments (pull quotes, essay heads)
  - `prose` — the brand's body family for paragraphs and captions
  - `meta` — the brand's mono (or condensed sans) for labels, eyebrows,
    chrome, codes
  - (rare) — a fourth role only if the brand has a genuinely fourth
    voice (e.g. a `condensed` for ultra-narrow KPI numbers)
- **Size** — t-shirt scale, anchored to brand-specific px values:
  `Hero · XL · LG · MD · SM · XS`
- **Variant** — optional, used sparingly: `Num` for an explicit tabular
  variant when used heavily (most tabular needs handle via the
  modifier axis below instead).

##### Modifier axes — orthogonal to the token, not new tokens

These vary across uses of the same token and should NOT spawn new
tokens:

| Axis | How it's applied | Example |
|---|---|---|
| **Color** | Brand color tokens (`color-primary` / `color-secondary` / `color-tertiary`) applied at the call site | `prose` in slate (default) vs `prose` in graphite (secondary) — both are `prose`, not `body` vs `body-card` |
| **Tabular numerals** | `font-variant-numeric: tabular-nums` applied where needed (tables, KPI rows) | `proseSM` cell with tabular-nums on the table; `displayMD` rendered as a tabular KPI value — no separate `proseSMNum` or `displayKPI` token |
| **Italic-on-prose** | A style attribute applied at the call site | A 20px italic proof quote is `prose` (or `proseLG`) + italic — not `prose-italic` |
| **Uppercase + tracking** | Only earns its own role (`meta`) when consistent across many uses; otherwise an inline modifier | Don't ship `display-uppercase`; do ship `metaSM` if the brand has a uniform 11px-uppercase-tracked label voice |
| **Surface / background** | A surface class applied at the call site | A bone-background code block is `metaMD` + `bg-bone`, not `mono-code` |

The principle: **type tokens encode shape; color and emphasis are
separate axes.** If two specimens differ only in color or
text-transform, they're the same token used in two contexts.

##### Earn-a-token rule

A potential new token must visibly differ from its closest
neighbor by at least one of:

- **≥ 2px size**
- **One weight step** (400 → 500, 500 → 600)
- **Family change** (display ↔ sans ↔ mono)
- **Style change** (roman ↔ italic ↔ small-caps)
- **Role change** (display → prose, prose → meta)

A 22px header next to a 24px header? Pick one. A `body-card` that
differs from `body` only in color? Use `body` + color-graphite.
Two 11px mono variants whose only difference is tracking by
0.02em? Pick one tracking value and use it for both.

##### Why this rule exists

The translation skill maps every token in the Type section to one
key on
[`textSettings.styles[0]`](./translating-design-system-to-dms-theme.md#316-textsettings--the-global-type-scale).
A variation that lives in `pages/` but isn't in the Type section
becomes a one-off Tailwind class string inside a mockup — it
renders, but it has no name, no theme key, no Card
`valueFontStyle` option for authors, and no place to re-tune
across the brand. The next page re-invents a near-duplicate,
drift creeps in.

Conversely, a Type section with 37 ad-hoc rows where 14 would do
hides the brand's shape, overwhelms the `valueFontStyle`
dropdown, and lets near-duplicates drift across the catalog.

##### What each token row should have

- **A token name** in the universal pattern — `displayHero`,
  `displayItalicMD`, `proseSM`, `metaXS`. Maps 1:1 to a key on
  `textSettings.styles[0]`.
- **A spec line** — `Newsreader 76 / 1.04 · 500 · −0.02em`.
  Compact, scannable.
- **A rendered specimen** — real copy at the actual size, in the
  brand's primary ink. Lorem ipsum hides the spec.
- **(Below the role group) a one-paragraph note** listing any
  variations that *could* have become tokens but were folded back
  into the parent. Helps a future reader see what was considered
  and rejected (e.g. "Code blocks at 13px use `metaMD` at the
  inline scale with bone-surface modifier; not a separate
  `mono-code` token.").

##### Audit cadence

Every time you add or substantially edit a mockup in `pages/`,
grep its inline styles and `<style>` blocks for
`font-family|font-size|font-weight|font-style|letter-spacing|line-height|text-transform`. For each unique spec, decide: does
this match an existing token (with or without a modifier axis)?
If yes, normalise the mockup to use the token. If no, run the
earn-a-token rule — add the token or fold the variation.

Cheap if done every iteration; expensive if you save it for a
"type audit" at the end. The first Tessera pass shipped 9
declared rows while the 12 pages used 37 distinct specs (75%
undeclared); the second pass overcorrected to 37 declared rows;
the third pass landed at 14 with modifiers — the proper balance.

##### A page in `pages/` is "done" when:

Every visible piece of text on it references one of the tokens
in the Type section (possibly with a modifier axis applied).

##### Worked example

See [Tessera's `design-system/theme.html`](./examples/themes/tessera/design_system_v2/design-system/theme.html)
— Type section organised into 4 roles (display, displayItalic,
prose, meta) with 15 tokens total, each role followed by a short
note listing the variations that were folded in as modifier
applications rather than new tokens. The base body size drops the
size suffix: `prose` alone is the 16px default, matching
Tailwind's `text-base` convention.

**Through the connector,** each type style is a `--text-<name>` token in `tokens.js`, with its own
`--text-<name>--line-height`, used as `text-<name>`. The starter's seven (`display`, `h1`, `h2`, `h3`, `body`,
`small`, `caption`) keep their names; add the brand's own beside them, by role (`eyebrow`, `lede`, `figure`) or
in the role + size pattern above (`metaSM`, `proseLG`). An arbitrary type size in a class (`text-[13px]`) fails
`design_check`'s `token_classes`: a size you need is a token.

```css
--text-eyebrow: 0.75rem;   --text-eyebrow--line-height: 1.4;
--text-lede: 1.25rem;      --text-lede--line-height: 1.55;
```

Each row: a name, a spec line, a specimen in real copy:

```html
<div class="flex items-baseline gap-6 py-3 border-b border-line">
  <p class="w-40 shrink-0 text-caption font-mono text-ink-muted">h2<br>Harbor Serif 32/1.2 · 600</p>
  <p class="text-h2 font-display font-semibold text-ink">Care close to home, open every day</p>
</div>
```

#### 7.2.2 Colors, icons, spacing, faces

**Colors.** One swatch per color token, showing its class, its role and its value. The swatch's fill uses the
token class (`bg-primary`), never an inline value: the value is text, for the reader. (Through the connector an
inline `style="background:#…"` fails `token_classes`.) Show text on each fill it will sit on (`text-on-primary`
on `bg-primary`, `text-ink` on `bg-surface` and `bg-surface-alt`), check the contrast (4.5:1 for body text, 3:1
for large text) and say so on the swatch.

```html
<div data-section data-size="3" class="col-span-12 md:col-span-3 p-3">
  <div class="rounded-card border border-line bg-surface overflow-hidden">
    <div class="h-20 bg-primary"></div>
    <div class="p-3">
      <p class="text-small font-mono text-ink">bg-primary</p>
      <p class="text-caption text-ink-muted">Main action · #1F4E79 · 7.1:1 with on-primary</p>
    </div>
  </div>
</div>
```

**Icons.** Components name their icons; a theme published through the connector can only **name** icons the
library already has. A design page that draws an icon the library lacks shows something the site can't. So use
library icons by name, draw each as an inline `<svg>` with `<!-- icon: ChevronDown -->` (decorative art gets
`<!-- decorative -->`), show every icon the pages use on this page with its name, and match the brand with size
and color classes, not new shapes. The names the library has (the ones navigation and controls use most first):

`Menu`, `XMark`, `X`, `ChevronDown`, `ChevronUp`, `ChevronRight`, `ChevronLeft`, `ArrowDown`, `ArrowUp`,
`ArrowRight`, `ArrowLeft`, `ArrowUpRight`, `CaretDown`, `CaretUp`, `Plus`, `Minus`, `Check`, `Search`,
`Filter`, `Settings`, `Sliders`, `Home`, `User`, `UserCircle`, `Users`, `Login`, `Logout`, `Lock`, `Key`,
`Pencil`, `PencilSquare`, `Trash`, `TrashCan`, `Copy`, `Paste`, `Link`, `LinkSquare`, `Download`, `Upload`,
`Refresh`, `Eye`, `EyeOff`, `Info`, `InfoCircle`, `Alert`, `CircleCheck`, `CircleX`, `Star`, `Zap`, `Globe`,
`Map`, `MapLayers`, `Layers`, `Table`, `TableColumns`, `Grid`, `Columns`, `ListView`, `ListBullet`,
`ListNumbered`, `File`, `Folder`, `Page`, `Pages`, `Section`, `Sections`, `Database`, `Tags`, `Ellipsis`,
`EllipsisVertical`, `MenuDots`, `GripVertical`, `Maximize`, `Spinner`, `Sun`, `Moon`, `Printer`, `PDF`,
`Paperclip`, `Publish`, `History`, `Bold`, `Italic`, `Underline`, `Quote`, `Code`.

A theme registered in code can ship its own icon registry ([`managing-design-system-icons.md`](./managing-design-system-icons.md)).

**Spacing, radius, shadow.** Show the spacing steps the pages actually use (`p-2`, `p-3`, `p-4`, `p-6` …) as
labeled bars; keep the set small, with the section gutter one of them. One tile with `rounded-control`, one
with `rounded-card`, labeled with their values (one radius for cards and sections; don't mix). One card with
`shadow-card` and one without.

**Faces.** One sample paragraph per family (`font-display`, `font-body`, `font-mono`) with its name, the
weights in use and where it is used. If you stored font files, this is where the reader sees them load.

**`theme.html` is done when** every color token has a swatch with its role and contrast pairing; every text
treatment on any page is a style here (12 to 18); every icon on any page is shown here by its library name; the
spacing steps, both radii and the shadow are shown.

### 7.3 `design-system/layouts.html` — the page-chrome specs page

> **Renamed from earlier passes:** older versions of this skill called
> this page `grid.html`. The name was misleading — this page is about
> *page chrome shapes* (which Layout variant a page uses, and how its
> bands of LayoutGroups stack), **not** about the column grid that
> sections lay on. The actual column grid now has its own page,
> `grid.html` (§7.4). If you are updating an older design system,
> rename the old `grid.html` to `layouts.html` and add a new
> `grid.html` per §7.4.

A single DMS-shaped page that documents Layout and LayoutGroup —
the structural primitives that don't have a "normal" component
gallery treatment because they're invisible chrome.

**Recommended page structure** (mixes Layout styles to demonstrate
them — see §3.3 for the recommended `default` / `app` / `bare` set):

| LayoutGroup | Section | Shows |
|---|---|---|
| `header` | Lexical | Title + explanation that this page demonstrates the structural layer |
| `header` | Lexical (annotated) | Visual diagram of the Site → Layout → LayoutGroup → Section → Component hierarchy from §1 |
| `content` | Card or Lexical | **Layout variants** — one Card per named Layout style (`default`, `app`, `bare`, plus any brand additions). Each card shows a mini-mockup of the layout chrome (outer wrapper, TopNav presence, SideNav presence, content area) annotated with which wrapper key drives which surface |
| `content` | Card | **LayoutGroup variants** — one Card per named LayoutGroup style (`content`, `header`, `auth`, plus any brand additions), showing the surface recipe (boxed vs. unboxed, shadow vs. flat, padding density) with annotations. **Required**, not optional — every brand-shipped variant needs a card here so a reviewer can scan the catalogue. |
| `content` | Card | **LayoutGroup wrapper class reference** — a literal table with one row per named variant, columns for `wrapper1` / `wrapper2` / **alignment**. The `wrapper2` column holds the class string verbatim; the alignment column states the intent (`left-aligned · cap`, `centred · cap`, `full-bleed · no cap`). **Required.** See §7.3.1. |
| `content` | Card | **Section width — regular vs full-width groups** — documents how `sectionArray.layouts.centered` / `layouts.fullwidth` nest inside the LayoutGroup wrapper, and how the `group.full_width: 'show'` editor flag picks between them. **Required.** See §7.3.2. |
| `content` | Lexical | **Nesting example** — a single visual showing Layout with multiple LayoutGroups stacked, illustrating band composition |
| `content` | Lexical | **Naming reference** — table listing which Layout / LayoutGroup variant should be used for which kind of page |

**What this page proves:** every page in `pages/` uses one of the
Layouts documented here and stacks LayoutGroups documented here,
with their wrapper class strings reading consistently across the
catalogue.

**Mark each sample.** Each Layout variant's card carries `data-layout-variant="<name>"`, each LayoutGroup
variant's card `data-group-variant="<name>"`; the wrapper-class table is a real `<table data-wrapper-table>`
(§7.3.1) and the section-width table is marked `data-section-width` (§7.3.2). Every page's `data-layout` must
name one of the Layout samples and every band's `data-layout-group` one of the band samples, or `design_check`
fails that page (`page_shape`); `layouts.html` itself needs at least two of each and both tables (`layouts`).

A Layout variant drawn as a mockup inside its card, each part labeled with the wrapper it is:

```html
<div data-section data-size="4" class="col-span-12 md:col-span-4 p-3">
  <div data-layout-variant="app" class="rounded-card border border-line bg-surface p-4">
    <p class="text-h3 font-display text-ink">app</p>
    <div class="mt-3 h-40 flex rounded-control overflow-hidden border border-line bg-surface-alt">
      <div class="w-12 bg-ink"></div>                                   <!-- SideNav -->
      <div class="flex-1 p-2"><div class="h-full rounded-control bg-surface"></div></div>
    </div>
    <p class="mt-2 text-caption text-ink-muted">SideNav shown · TopNav hidden · content left-aligned</p>
  </div>
</div>
```

A Layout style has five wrappers (§3.2) plus two switches, **TopNav** shown or hidden and **SideNav** shown or
hidden; the navs shown are site-wide options in the theme (`layout.options.topNav` / `sideNav`), so the variants
differ mostly in their wrappers.

#### 7.3.1 The LayoutGroup wrapper class reference table (required)

The visual variant cards convey shape but not the actual class
strings on `wrapper1` / `wrapper2`. The brand's `mx-auto` /
`mr-auto` decisions hide inside those strings — without a literal
side-by-side reference, alignment drift slips in and stays
invisible until a reviewer notices on screenshots.

Ship a Card with this table on every `layouts.html`:

| Variant | wrapper1 | wrapper2 | Alignment |
|---|---|---|---|
| `content` | `w-full bg-<pane> py-12` | `mr-auto w-full max-w-[<cap>] pl-12 pr-8 …` | left-aligned · cap |
| `content_tint` | `w-full bg-<pane-tint> py-12` | `mr-auto w-full max-w-[<cap>] pl-12 pr-8 …` | left-aligned · cap |
| `header` | `w-full bg-white border-b` | `mr-auto w-full max-w-[<cap>] pl-12 pr-8 py-10` | left-aligned · cap |
| `hero` | `w-full <topo-bg> border-b` | `mr-auto w-full max-w-[<cap>] pl-12 pr-8 py-14` | left-aligned · cap |
| `tone_bar` | `w-full bg-<accent>` | `mr-auto w-full max-w-[<cap>] pl-12 pr-8 h-12` | left-aligned · cap |
| `footer` | `w-full bg-white border-t` | `mr-auto w-full max-w-[<cap>] pl-12 pr-8 py-4` | left-aligned · cap |
| `auth` | `w-full flex-1 flex p-6 bg-<pane>` | `mx-auto w-full max-w-md flex flex-col …` | centred (intentional) |
| `workbench` | `w-full bg-<pane> py-6` | `w-full px-0` | full-bleed · no cap |

The asymmetric `pl-12 pr-8` (48px left, 32px right) gives the band
breathing room from the SideNav's right edge without expanding the
right side — the right side already has unlimited viewport because
`mr-auto` consumes any excess width. Symmetric `px-8` looks cramped
on the left, especially on dense product pages where content butts
right up against the SideNav.

Under the table, add a callout rule: *Product LayoutGroups use
`mr-auto`, not `mx-auto`. The codebase default (sectionArray.theme.jsx
ships `max-w-[1020px] mx-auto`) centres content on wide monitors and
drifts it away from the sidebar's right edge — looks "marketing-y."
Use `mr-auto` so the band hugs the sidebar with `px-8` for breathing
room. Only `auth` keeps `mx-auto`; sign-in forms are the one
intentional centred surface.* See §10 done criteria #8.

#### 7.3.2 Section width — regular vs full-width groups (required)

Inside any LayoutGroup, the sectionArray applies one of two layout
classes to its grid container, picked by `group.full_width`. The
literal code (from the page pattern's `sectionArray` component) is:

```js
className={`
  ${theme.container}
  ${theme.layouts[group.full_width === 'show' ? 'fullwidth' : 'centered']}
`}
```

Ship a Card with this table:

| `group.full_width` | Class applied | Result |
|---|---|---|
| `'off'` (default) | `layouts.centered` (`'max-w-[<cap>] mr-auto'`) | Sections capped at brand width, left-aligned |
| `'show'` | `layouts.fullwidth` (`''`) | Sections fill the parent — for map workbenches, dense canvases |

The toggle lives in the page editor's section-groups pane
as a two-item menu (*Full Width: off / show*) the author flips
per-group. Developers don't intervene.

**Pair with the LayoutGroup variant.** Setting
`group.full_width: 'show'` on a `content` group still constrains
the section to the parent's max-width because `wrapper2` itself
caps at the brand width. For a true edge-to-edge map workbench, use
the `workbench` LayoutGroup variant (which drops `max-w` from
`wrapper2`) **and** set `group.full_width: 'show'` so the inner
sectionArray also drops its cap.

**When to use `workbench`:** any time a Section needs edge-to-edge
canvas — map workbenches, dense data tables that need horizontal
scroll, code editors, chart canvases that benefit from extra
width. Don't reach for it for ordinary content — the 1480-cap
content variant is correct for almost every band.

### 7.4 `design-system/grid.html` — the page-content column grid

A single DMS-shaped page that documents the **column grid every
section is laid out on** inside any LayoutGroup. This is the
`sectionArray` grid of the page pattern —
the inner grid that holds individual Sections. It is **not** the same
thing as the page chrome (Layout / LayoutGroup, §7.3).

**Scope of "the grid":**

- The grid covers **the page content area only** — everything *inside*
  the LayoutGroup's wrapper. The TopNav, SideNav, and any
  layout-level chrome are excluded; the grid begins where Sections
  begin.
- Within a LayoutGroup, every Section picks a `size` from the grid's
  column-span vocabulary (e.g. `1` = full row, `1/2` = half,
  `1/3` = third, or in 12-col themes a raw `12`, `6`, `4`, `3`).
- **The grid is usually the same across every LayoutGroup on every
  page** in the system. Theming a *different* grid per page is rare;
  it makes the system harder to author against. Pick one grid for
  the brand and stick with it.

**The default vs. the modern recommendation:**

| Setting | Codebase default | Modern theme recommendation |
|---|---|---|
| `gridSize` | 6 | **12** |
| `sizes` keys | `1/3` `1/2` `2/3` `1` | `12` `8` `6` `4` `3` (and/or the fractional keys, freely composed) |
| `defaultSize` | `"1"` | `"12"` |
| `layouts.centered` max-width | `max-w-[1020px] mx-auto` | brand-specific (often `max-w-[1280px]`) |
| `sectionPadding` | `p-4` | brand-specific (often tighter, `p-2`/`p-3`, to give the LayoutGroup's wrapper padding room) |

The 12-column grid gives authors finer-grained span control (1/12 ≈
8.3% increments) and matches the contemporary web-design grid
vocabulary. New themes should default to 12 unless they have a
deliberate reason to stay on 6.

**The gap-0 / padding-gutter / inner-box-chrome model (mockups must follow this).**
The sectionArray grid is **`gap-0`**; the gutter between sections is **per-section
padding**, and a section's **border / radius / background render on an inner box** inside
that padding. This is what lets distinct sections either sit apart *or* fuse into one
visual card. So when authoring the HTML mockups in `pages/`:
- Build the section grid as `grid grid-cols-12 gap-0` (no grid `gap`); express the gutter as
  **padding on each section wrapper** (e.g. `p-3`). Component-internal flex gaps
  (`gap-2/3/4` inside a card) are fine — only the *section* grid is gap-0.
- A bordered "card" = a section whose **inner** element carries `border + rounded + bg`,
  with the section padding *outside* it as the gutter.
- A **compound card** (header + chart as one card, etc.) = two adjacent sections with the
  **shared-edge padding zeroed** and borders/corners coordinated (top piece: border
  top/sides + rounded-t; bottom piece: border sides/bottom + rounded-b). Author it that way
  so it maps 1:1 to two DMS sections.
- **Content padding inside a card is the component's**, not the section gutter — don't
  conflate them.

Document this on `grid.html` (the spec table should list `gap-0`, `defaultPaddingStep`, the
curated `paddings` steps, `borderSides`, `radiusCorners`, `backgrounds`) with a worked
compound-card example. See
[`translating-design-system-to-dms-theme.md` §3.1.58](./translating-design-system-to-dms-theme.md#3158-the-section-layout-model--gap-0-padding-gutters-inner-box-chrome).

**Themes that constrain the page differently** (the WCDB case):
some brands split the page into a *higher-level layout grid* via the
Layout's `childWrapper` (e.g. `md:grid md:grid-cols-2` to produce a
sticky-left / scrolling-right pair, with one LayoutGroup per column).
This is a Layout decision — it lives in `layouts.html` (§7.3) — but
the consequences for the sectionArray grid live here:

- Each LayoutGroup that sits inside the higher-level layout grid
  still hosts its **own** sectionArray grid for its sections.
- The sectionArray grid inside a narrower column may use a smaller
  `gridSize` (e.g. 4 instead of 12) or the same `gridSize` with
  authors sticking to small-span sections.
- Document both layers on `grid.html`: the layout-level split (with
  a small diagram), and the inner sectionArray grid inside each
  column.

**Recommended page structure** (Layout: `default`):

| LayoutGroup | Section | Shows |
|---|---|---|
| `header` | Lexical | Title + explanation: "this page documents the column grid every section sits on" |
| `content` | Lexical | **The grid spec** — one short table giving the brand's chosen `gridSize`, `defaultSize`, `sizes` map, `centered` max-width, `sectionPadding`, and `gridviewItem` (the "show grid" overlay style authors see in edit mode) |
| `content` | Card | **Column-span vocabulary** — render a faux grid (a row of N empty columns at the chosen `gridSize`) with the column ruler labelled `1 · 2 · 3 …`. Below it, show every named span as a labelled tile (e.g. a `12` tile spanning the full row; a `6 · 6` pair; a `4 · 4 · 4` trio; a `3 · 6 · 3` asymmetric). Use real content placeholders, not lorem boxes — a hero band, a two-column intro, a three-up feature grid |
| `content` | Card | **Per-section span examples** — small previews of `1/3`, `1/2`, `2/3`, `1` (or the brand's 12-col equivalents), each labelled with its `size` key so authors learn the vocabulary by sight |
| `content` | Card | **Row-span (`rowspan`) vocabulary** — if the brand uses row-spans (most do not), show the `rowspans` examples here with `1` / `2` / `3` / etc. blocks. Skip the section if the brand doesn't ship row-spans |
| `content` | Card | **Layout-level grid (advanced)** — only include if the brand uses a higher-level layout grid (WCDB-style sticky-left + scrolling-right, multi-column childWrapper). Show the layout-grid diagram and how the sectionArray grid nests inside each column |
| `content` | Lexical | **In-editor grid view** — a screenshot/mockup of what the `gridviewGrid` overlay looks like in the page editor when authors toggle "show grid". This is what authors see; document the styling treatment |
| `content` | Lexical | **Rules for picking spans** — short guidance for authors: "default to full-row", "favor 6+6 or 4+4+4 over asymmetric splits unless the data justifies it", "row-spans only for visual hierarchy moments, not as a default" |

**What this page proves:** every Section on every page in `pages/`
sits on this grid. There are no "freehand" sections that ignore the
column system. **This is enforced** — when laying out an example
page in `pages/`, every Section's CSS width should derive from a
column-span in this grid's vocabulary, not from an arbitrary `width`
declaration.

**Mockup rule for `pages/*.html` (new in this version):** every
content area on every example page must visibly align to the
documented grid. Use a wrapper element with the same grid class
(`grid grid-cols-12` or whatever the brand uses), and give every
Section inside it a span class drawn from the grid's vocabulary.
A reviewer should be able to imagine the column ruler under any
page and see that every Section snaps to it.

**The spec, and how the check reads it.** Fill in this table with the brand's values (the recommended ones are
what `design_create`'s starter documents):

| Setting | Recommended | Meaning |
|---|---|---|
| `gridSize` | **12** | columns in the grid (the library default is 6) |
| sizes | `12`, `9`, `8`, `6`, `4`, `3` | the spans a section may take; each is a number of columns |
| `defaultSize` | `12` | what a new section gets: full width |
| content width | `max-w-[1200px] mr-auto` | the grid's cap when the band is not Full Width |
| grid gap | **0** | no gap; the gutter is section padding |
| section gutter | `p-3` | padding on every side of every section, by default |
| padding steps | `0`, `2`, `3`, `4`, `6` | the few steps an author may pick per side |
| border | one line color, `border-line` | the line a section's border draws in |
| radius | `rounded-card` | the one radius for section boxes |
| fills | none, `bg-surface`, `bg-surface-alt` | the backgrounds an author may pick for a section |
| edit overlay | dashed column lines in `border-line` | the "show grid" view |

On a phone every section takes the full row; the spans apply from the `md` breakpoint. Put the spec in an
element marked with the grid's size and spans; `design_check` reads the sizes from it:

```html
<div data-grid data-grid-size="12" data-grid-spans="12 9 8 6 4 3"> ...the spec table... </div>
```

If you add a size (say `2`), add it to `data-grid-spans` and to the table. Then every section grid is marked
`data-section-grid` (class `grid grid-cols-12 gap-0`), and every section `data-section data-size="<size>"` with
the class `col-span-12 md:col-span-<size>` (`col-span-12` alone for 12):

```html
<div data-section-grid class="w-full grid grid-cols-12 gap-0 max-w-[1200px] mr-auto">
  <div data-section data-size="8" class="col-span-12 md:col-span-8 p-3">
    <div class="h-full border border-line rounded-card bg-surface p-5"> <!-- the component --> </div>
  </div>
  <div data-section data-size="4" class="col-span-12 md:col-span-4 p-3">
    <div class="h-full border border-line rounded-card bg-surface p-5"> ... </div>
  </div>
</div>
```

The compound card (two sections reading as one) is the same markup with the shared edge zeroed:

```html
<div data-section data-size="12" class="col-span-12 p-3 pb-0">
  <div class="border-x border-t border-line rounded-t-card bg-surface p-5"> ... title, figures ... </div>
</div>
<div data-section data-size="12" class="col-span-12 p-3 pt-0">
  <div class="border-x border-b border-line rounded-b-card bg-surface p-5"> ... the chart ... </div>
</div>
```

`design_check`'s `grid` criterion holds every section in `pages/` to this: each sits in a `data-section-grid`
of `grid-cols-<gridSize>` (and no other `grid-cols-`), has a `data-size` from `data-grid-spans` with the
matching `col-span` classes, and sets no width of its own (`w-…`, `min-w-…`, `basis-…`). Never `w-[640px]`,
never `w-2/3`, never a flex row of fixed widths.

### 7.5 `design-system/components.html` — the primitive gallery page

A single DMS-shaped page that demonstrates every UI primitive
listed in §2. One LayoutGroup per primitive category; within each
LayoutGroup, one Section per primitive showing it in its default
style, every named-style variant, and every relevant state.

**Every primitive in §2 gets a brand-skinned treatment.** Don't ship
codebase defaults for primitives the brand brief doesn't explicitly
discuss — translate them as best as possible from the brand's
chosen tokens (palette, type ladder, spacing scale, surface
treatment). A Drawer, a Popup, a DeleteModal, a ButtonSelect — each
should appear in the brand's voice even when the brief is silent
about them, because an author will eventually drop one on a page
and the live render shouldn't look like Catalyst leaked through.
The brand README can still note primitives the theme isn't designed
*for* (e.g., a long-form magazine theme that doesn't expect Maps),
but those primitives should still be themed sensibly — not skipped.

**Recommended page structure** (Layout: `app`):

| LayoutGroup | Sections within |
|---|---|
| `header` | Page title + explanation |
| `content` (Navigation primitives) | **TopNav** (full), **SideNav** (compact + expanded, **including ≥2 nesting levels** with active and hover states), **NavigableMenu** (closed + open), Nestable list |
| `content` (Form & interaction) | Button (all named styles × default/hover/focus/active/disabled states), Input (single-line + textarea + edit-buttons), MultiSelect (closed trigger / open menu / single-select / multi-select with tokens / tabular mode), Switch (off/on/disabled), Tabs, FieldSet, Label |
| `content` (Overlays) | Dialog (every `sizes` variant), Modal, Drawer, Popup, DeleteModal — captured as static snapshots, since live overlays don't fit inline |
| `content` (Containers & atoms) | Card (generic), dataCard (the workhorse — cells in grid mode and row mode, with image / link / text / formatted-number / full-bleed columns), Pill (all colour variants), Pagination, Icon, Logo (all lockups) |
| `content` (Rich content) | Lexical (all heading levels, paragraph, bold/italic, list, code, blockquote, link, image), Table (header + sortable + alternating rows + empty + paginated), Graph (bar / line / pie / scatter / grid with brand palette), Map |

> **TopNav and SideNav are easy to underspecify.** Both are large
> primitives with many keys (mobile-toggle button, multi-level
> navitems, submenu flyouts, depth-specific styling). The
> translation skill maps every key from this page into the theme —
> if a nav state isn't shown here, the translation skill won't know
> to theme it and the live nav will fall back to the default
> Catalyst look in that state. Show **at minimum**: the wrapper +
> background, logo area, primary menu in level-1 default + active
> + hover states, level-2 indent or flyout, level-3 if your tree
> goes that deep, the indicator icon for expandable items, and any
> bottom-menu / utility-widget slot.

**What this page proves:** every primitive in §2 has been styled.
The page can be a long scroll; the LayoutGroup-per-category
structure makes it navigable. **This page is the contract for the
primitive layer** — an engineer comparing live primitive renders
against this page should see them match exactly.

**Mark each primitive's section with its theme key.** One section per primitive, marked
`data-primitive="<key>"`; overlays (dialogs, drawers, menus) drawn **open, as static snapshots** inside their
section:

```html
<div data-section data-size="6" data-primitive="switch" class="col-span-12 md:col-span-6 p-3">
  <div class="border border-line rounded-card bg-surface p-5">
    <p class="text-caption uppercase tracking-wide text-ink-muted">Switch</p>
    <!-- off, on, disabled, focused, side by side, each captioned -->
  </div>
</div>
```

`design_check`'s `primitives` criterion requires a section for each of these keys, and `theme_check` later
warns about every one the theme leaves at the library default:

| Group | Keys (`data-primitive`) | States to show |
|---|---|---|
| Navigation | `topnav`, `sidenav`, `logo`, `navigableMenu` | see the nav checklist below; the menu behind a "⋯" button with items, a submenu and a separator |
| Forms and actions | `button`, `input`, `textarea`, `multiselect`, `buttonSelect`, `switch`, `tabs`, `field`, `fieldLabel`, `label` | `button`: at least `default`, `plain`, `active` and `danger`, each at rest, hover, focus, disabled, with and without an icon. `input`: empty with placeholder, filled, focus, error, disabled. `multiselect`: closed with a value and with a placeholder, open with a hovered and a selected option, several values as chips, error. `switch`: off, on, disabled, focus. `tabs`: three, one selected, one hovered. `field`: label + input + description |
| Overlays | `dialog`, `modal`, `drawer`, `deleteModal` | `dialog` at two sizes with title, text and actions; `modal` with its title row and close button; `drawer` open; `deleteModal` with icon, title, message, Cancel and Delete |
| Containers and atoms | `dataCard`, `pill`, `icon`, `table`, `attribution` | `dataCard`: a grid of three cards (header + value cells, an image cell, a link cell, a big figure), one card as label/value rows, a full-bleed image card. `pill`: default and one per status and brand color. `table`: a sorted header, striped rows, a selected cell, an empty state, pagination with the current page. `attribution`: one "Source: …" line with a link |
| Rich content and data | `lexical`, `avlGraph`, `map`, `filters` | `lexical`: `h1`–`h6`, paragraph, bold, italic, link, both lists, quote, inline code, code block, rule, image with caption. `avlGraph`: a bar and a line chart in the brand's series colors, with axes and a tooltip. `map`: zoom buttons, a legend, a popup. `filters`: a stacked and an inline filter |

The starter also shows `nestable`, `fileInput`, `colorPicker` and `themeToggle` the same way; the check doesn't
require them. Every primitive any page in `pages/` uses must be on this page.

**The nav checklist** (both navs; `design_check`'s `nav_levels` criterion reads the markers):

- the nav's surface (background, border, height or width) and the **logo** area with the site title;
- level-1 items at rest, **hover** and **active**;
- **a level-2 item that is active**, under an expanded parent, with the parent's **indicator icon** open; a
  collapsed parent with its indicator closed; level 3 if the site's menu goes that deep;
- a section heading or divider inside the menu, if the brand uses them;
- the widget slots: the right side of the TopNav (search, user menu), the bottom of the SideNav;
- the **mobile** state: the menu button, and the opened menu or drawer.

Mark each demo item `data-level="1"` / `"2"` / `"3"`, the active ones `data-active`, and the expand icons
`data-indicator`. Each of the `topnav` and `sidenav` demos must hold a `data-level="2"` item marked
`data-active`, and a `data-indicator`. Demos never use `aria-current` (§7.0.2).

### 7.6 `design-system/patterns.html` — the composed patterns page

A single DMS-shaped page demonstrating **multi-primitive
compositions** that recur across the product. Each Section is one
pattern composed of multiple primitives.

**Recommended page structure** (Layout: `app`):

| LayoutGroup | Section | Pattern |
|---|---|---|
| `header` | Lexical | Page title + explanation |
| `content` | Card | **Empty state** — a data section with no rows: icon, message, call-to-action |
| `content` | Card | **Loading state** — a data section mid-load: skeleton or spinner |
| `content` | Card | **Error state** — a data section that failed: error message, retry button |
| `content` | Card | **Data section with filters** — header, filter chrome, table, pagination, all themed together |
| `content` | Card | **Card-grid section** — a Card section rendering multiple cards in a grid layout |
| `content` | Card | **Form layout** — a multi-field form: FieldSets, Inputs, MultiSelects, Switch, Submit/Cancel buttons |
| `content` | Card | **Modal-with-form** — captured snapshot of a Modal containing a form-layout pattern |
| `content` | Card | **Dataset overview** — the `datasets.datasetsList` chrome: category nav + dataset cards |
| `content` | Card | **Auth login** — the `bare` Layout and an `auth` band with the form, as it would appear on the sign-in page: email and password fields, a primary button, a link |
| `content` | Card | **Page header** — breadcrumbs, the title, a status line, a primary and a secondary button on the right |
| `content` | Card | **Section toolbar** — the in-edit-mode chrome around a section: title, drag handle, section menu, column toolbar |
| `content` | Card | **Pattern-editor chrome** — admin pattern-editor surfaces (the page tree, the section menu, the column-config toolbar) |

**What this page proves:** the primitives compose coherently. The
data-section pattern, the form pattern, the auth pattern — these
are the moments where individual themed primitives have to look
right together, not just individually.

#### 7.6.5 Brand-recurring patterns to transcribe from the handoff

When translating a handoff design system into the DMS deliverable,
watch for *recurring* patterns that appear across multiple pages.
These aren't covered by primitives in §2 or page archetypes in
§7.6 — they're brand conventions the handoff applies to every page
of a certain type, and they're easy to drop because they read as
"per-page decoration" until you notice they're on six pages.

Catalogue these recurring patterns explicitly during the handoff
read, before producing pages. **The simplest test:** if you see a
UI element on 3+ pages in the handoff, it's a pattern, not a
one-off. Common ones:

- **Sticky right-rail TOC** — anchored to section heads. Appears
  on documentation pages, multi-section catalogs, design-system
  reference pages, "getting started"-style catalogs. Implement as
  a `[1fr_240px]` two-column wrapper inside the content
  LayoutGroup with the right column `position: sticky`. The DMS
  contract doesn't ship a native TOC primitive, so this is
  documentation-time wrapping — note it on the design system's
  `patterns.html` so it's discoverable.
- **Breadcrumbs** — almost always present on product pages above
  the page header. Note the separator character (slash, chevron,
  pipe) and whether it sits above or beside the page-header
  metadata.
- **Metadata strip** (refresh timestamp, status dot, data
  currency). Appears on dashboards near the page header. Easy to
  drop because it looks like one-off chrome but is the brand's
  consistent "freshness signal."
- **Page-header actions** — the right-aligned primary + secondary
  button pair next to the page title. Document the button styles
  used.

Add to §10 done criteria: *every recurring pattern depicted on 3+
handoff pages is preserved on every page that should have it.*

### 7.7 `pages/` — optional example pages (theme's choice)

One or more DMS-shaped pages that demonstrate **what this theme is
for** — chosen by the brand, not mandated by the platform.

Themes are deliberate choices, not universal renderers. A theme is
allowed to:

- **Have exclusive functionality.** A theme can ship column types,
  page components, or named-style variants that only make sense in
  its context.
- **Decline to render contexts it isn't for.** A theme designed
  for long-form magazine-style content doesn't need to prove it
  also works as a heavy analytics dashboard.
- **Ship zero, one, or many example pages.** Pick the number that
  honestly demonstrates the theme's intent. One well-chosen example
  beats four perfunctory ones.

**No new primitives or patterns are allowed here.** Anything the
example pages render must also appear in `components.html` or
`patterns.html`. The example pages exercise the system; they don't
extend it.

**File naming:** descriptive, lowercase with underscores, no fixed list —
`radio_station_home.html`, `county_overview.html`, `plan_a_visit.html` (the lab's naming rule for new
identifiers; older design systems, including the worked examples, use hyphens). Add each page to `SECTIONS`
in `ds-nav.js` (§7.0.2). A workflow of linked pages (sign-up, then a form, then a confirmation) is its own
section in its own folder (`dir: 'pages/signup'`).

Each example page shows **the product navigation**, not the design-system links: the TopNav or SideNav the
live site will have, with the current page active (`data-active`). A page, sketched:

```html
<div data-layout="default" class="min-h-svh bg-surface">
  <header class="w-full bg-surface border-b border-line"> <!-- TopNav: logo, four links, the current one active --> </header>

  <div data-layout-group="header" class="w-full bg-surface-alt">
    <div class="mr-auto w-full max-w-[1200px] pl-12 pr-8 py-12">
      <div data-section-grid class="w-full grid grid-cols-12 gap-0">
        <div data-section data-size="8" class="col-span-12 md:col-span-8 p-3">
          <h1 class="text-display font-display text-ink">Care close to home, open every day</h1>
          <p class="mt-4 text-lede text-ink-muted">Three clinics on the waterfront. Walk in, 7 to 7.</p>
        </div>
      </div>
    </div>
  </div>

  <div data-layout-group="content" class="w-full bg-surface py-10">
    <div class="mr-auto w-full max-w-[1200px] pl-12 pr-8">
      <div data-section-grid class="w-full grid grid-cols-12 gap-0">
        <div data-section data-size="4" class="col-span-12 md:col-span-4 p-3"> ... </div>
        <div data-section data-size="4" class="col-span-12 md:col-span-4 p-3"> ... </div>
        <div data-section data-size="4" class="col-span-12 md:col-span-4 p-3"> ... </div>
      </div>
    </div>
  </div>

  <div data-layout-group="footer" class="w-full bg-ink"> ... </div>
</div>
```

Through the connector, `design_check`'s `made_for_brand` criterion fails a `pages/*.html` still as
`design_create` wrote it: replace the starter's `pages/home.html` with a page of this brand.

### 7.7.1 Transcription discipline — when a handoff exists

If the brand ships a high-fidelity handoff (HTML/JSX prototypes,
Figma frames, a rendered prototype site), your `pages/` mockups are
**transcriptions** of those designs, not redesigns. Specifically:

- **Content** — every visible element on the handoff page appears in
  your transcription. Same eyebrows, same h2 titles, same chips,
  same KPI metric cards, same charts. No "improvements" that drop
  content the handoff includes.
- **Structure** — same sections in the same order, with the same
  relative widths and the same primitives in the same roles. The
  handoff is the layout contract.
- **Primitives** — pick the closest theme primitive for each
  handoff element. The *role* matches even if a single class string
  or weight value has to change to use the theme's tokens. The
  theme's primitives are the building blocks; the handoff is the
  spec for what to assemble out of them.
- **Tokens** — every text class on every transcribed page resolves
  to a `textSettings` token. See §8 MUST list.

**Two specific deviation traps:**

1. **Token-first invention.** When the brand brief says one thing
   and the handoff does another, **follow the handoff**. The brief
   documents intent; the handoff is the contract. (E.g. the brief
   may say "status is a dot, never a background" but the handoff's
   compliance KPI cards use bordered colored-bg pills. The pills
   win; reconcile the brief later.) Note the disagreement in the
   brand README so the brief can be updated, but don't redesign the
   page to follow the brief.

2. **Class-string copying.** When the handoff uses
   `font-oswald font-semibold text-[22px]` and the theme ships
   `displaySM` (`font-display font-medium text-[22px]`), use
   `displaySM` even if the weight differs. The token represents the
   brand's intended size+family role across the catalogue; tweaking
   600 → 500 may feel like a regression on that one element but
   keeps the brand consistent everywhere.

The discipline is: **handoff for content + structure + primitive
selection; theme tokens for implementation.** Both halves matter —
verbatim handoff transcription drifts from the brand's tokens; pure
token-first translation drifts from the design.

---

## 8. Implementation rules for mockup pages

The four `design-system/` pages and every `pages/` page are
**plain HTML files**. The rules are tight and intentional:

**MUST:**

- ✅ **Plain HTML5.** `<!doctype html>`, `<html>`, `<head>`,
  `<body>`. No JSX. No templating engine.
- ✅ **Tailwind via CDN.** `<script src="https://cdn.tailwindcss.com"></script>`
  in `<head>`. No PostCSS, no `tailwindcss` npm install, no
  build pipeline. The CDN script is the toolchain. **Through the
  connector:** `<script src="tokens.js">` then
  `<script src="/_app/_dms/tailwind.js">` in `<head>`, and
  `<script src="ds-nav.js">` last in `<body>` (relative paths, `../`
  from a page in a folder), in that order (§8.0.6). The order is what
  `design_check`'s `script_order` criterion tests.
- ✅ **Brand surface utilities in `_shared.css`.** `@font-face`
  declarations, brand surface classes, any hover/press effects
  that can't be Tailwind-expressed. Each page links it:
  `<link rel="stylesheet" href="../_shared.css"/>`.
- ✅ **Brand font-family classes defined as plain CSS in
  `_shared.css`.** Every brand font-family class referenced by
  mockups (`.font-display`, `.font-proxima`, `.font-oswald`, etc.)
  must be a literal CSS rule, not relied on from an inline
  `tailwind.config` block:
  ```css
  .font-display, .font-oswald { font-family: "Oswald", "Bebas Neue", sans-serif; }
  .font-proxima               { font-family: "Proxima Nova", "Source Sans 3", system-ui, sans-serif; }
  ```
  The inline `tailwind.config` block is per-page and easy to forget
  on the N-th page; the CSS rule covers every mockup that links the
  stylesheet. (The inline config is for the *production runtime*
  via Tailwind v4 `@theme`, not for the static mockups — see the
  translation skill's `fonts` array entry.)
- ✅ **Every text class string on every mockup page resolves to a
  `textSettings` token.** Orthogonal modifier axes — color
  (`text-emerald-700`), family (`font-display` / `font-proxima` /
  `font-mono`), `italic`, `tabular-nums`, `uppercase`,
  `tracking-…` — are applied at the call site as additional
  classes; that's not "inventing a token", that's using the token
  correctly. But `text-[19px]`, `font-medium text-[37px]`, inline
  `style="font-family: …"`, and any other invented size/weight
  combination are out — pick the nearest token or earn a new one
  in `theme.html`'s Type section first (§7.2.1 earn-a-token rule).
  This is what populates the live DMS Card section's
  `valueFontStyle` dropdown — invented inline classes are
  unreachable to authors.
- ✅ **Brand typefaces via Google Fonts CDN** in every mockup's
  `<head>`, not local woff2 files:
  ```html
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Oswald:wght@400;500;600;700&family=Source+Sans+3:wght@400;500;600;700&display=swap">
  ```
  Don't bundle local woff2 into the mockup folders. `_shared.css`
  lives in multiple subdirectories and relative `./fonts/` paths
  drift; `file://` previewing has woff2 CORS quirks; and copies
  duplicate every kilobyte. Local fonts belong in the *production*
  theme (`theme/fonts/`) consumed by `theme.js`'s `fonts` array —
  that's an orthogonal concern. **Through the connector this is
  reversed:** the content origin loads nothing from another origin, so
  fonts are files of the app, declared in `_shared.css` (§8.0.7).
- ✅ **DMS hierarchy in HTML.** Each page is a real
  `<div class="…outerWrapper…">` (Layout) containing
  `<div class="…wrapper1…">` (LayoutGroup) containing
  `<div data-section …>` (Section) containing the actual primitive
  markup. The class strings on each wrapper match what the brand
  intends to ship as Layout / LayoutGroup theme values.
- ✅ **Inline icons as raw `<svg>`.** Each icon SVG is pasted
  inline. Add an HTML comment with the registry name
  (`<!-- icon: CaretDown -->`) so a reader can trace back.
- ✅ **Real content.** Real names, real numbers, real copy.

**MUST NOT:**

- ❌ **No JavaScript framework.** No React, no Vue, no Svelte,
  no Alpine.
- ❌ **No JSX, no Babel.** Mockups must be readable to a designer
  who does not know JavaScript.
- ❌ **No build step.** No Vite, no Webpack, no esbuild, no
  bundler. The page loads in a browser served by
  `python -m http.server` from the project root.
- ❌ **No vanilla JavaScript either,** except a single optional
  `<script>` block per page that flips static "open" / "closed"
  states of popovers if absolutely needed.
- ❌ **No inline `style="…"`** unless the value can't be expressed
  as a Tailwind class (`style="margin-top: 12px"` is not — use
  `mt-3`). A color swatch uses the token class (`bg-primary`), not
  `style="background:#1F3F8F"`: an inline color can't change with the
  brand, and through the connector it fails `token_classes` (§8.0.6).

**Why this constraint matters:**

- A designer who knows HTML and Tailwind can open any mockup,
  edit it directly in a text editor, and see the change on reload.
- The mockup HTML is the same shape the live DMS render produces.
- The constraint forces honesty: if a primitive needs a build step
  to demo, it can't be themed by Tailwind classes — and the theme
  system is Tailwind classes, full stop.

### 8.0.5 `_shared.css` — one canonical source

`theme/index.css.additions` is the canonical source. Earlier
versions of this skill suggested copying it into
`design-system/_shared.css` and `pages/_shared.css`. **Don't** —
the copies drift the moment a token changes and the
documentation-vs-production rules disagree.

Both `design-system/*.html` and `pages/*.html` should link the
canonical file via relative path:

```html
<!-- from design-system/*.html -->
<link rel="stylesheet" href="../theme/index.css.additions"/>

<!-- from pages/*.html -->
<link rel="stylesheet" href="../theme/index.css.additions"/>
```

The Play CDN doesn't care about the `.additions` extension; it's
plain CSS. If your editor needs `.css` for syntax highlighting,
make `_shared.css` a one-line `@import "../theme/index.css.additions";`
shim rather than a content copy.

The same rule governs the nav widget: one `ds-nav.js` at the root,
linked by every page, never copied into the pages (§7.0.2). Any
shared thing duplicated per page drifts — that is the lesson both
of these encode.

Through the connector there is no `theme/` folder yet: `_shared.css` at the app's root is the one copy, linked
by every page (`<link rel="stylesheet" href="../_shared.css">`, no `../` from `index.html`). It holds two
things only: the `@font-face` rules (§8.0.7), and a rule Tailwind can't express if you can't live without it.
A published theme is class strings only, so such a rule will **not** reach the site: note each one in
`README.md` with what the theme will do instead.

### 8.0.6 `tokens.js` — the one `@theme` block

Through the connector, the tokens are the design system's contract with the theme step, and there is exactly
one copy, in `tokens.js` at the app's root:

```js
// The brand's tokens, for every page. Load it before /_app/_dms/tailwind.js.
(function () {
  var s = document.createElement('style');
  s.type = 'text/tailwindcss';
  s.id = 'dms-tokens';
  s.textContent = `@theme {
  --color-primary: #1f4e79;
  --color-primary-hover: #163a5c;
  --color-on-primary: #ffffff;
  --font-display: "Harbor Serif", Georgia, serif;
  --text-h1: 2.75rem;
  --text-h1--line-height: 1.1;
  /* ... every token below ... */
}`;
  document.head.appendChild(s);
})();
```

The page skeleton every page has (`design_create` writes every page this way; a page in a folder goes up one
level with `../`):

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Layouts · Harbor design system</title>
  <script src="../tokens.js"></script>
  <script src="/_app/_dms/tailwind.js"></script>
  <link rel="stylesheet" href="../_shared.css">
</head>
<body class="bg-surface text-ink font-body">
  <div data-layout="app" class="..."> ... </div>
  <script src="../ds-nav.js"></script>
</body>
</html>
```

- **The order is fixed** (`script_order`): Tailwind must find the tokens when it starts, and the nav runs once
  the page's slots exist. `/_app/_dms/tailwind.js` is the one absolute path.
- **One `@theme` block**, in the `<style type="text/tailwindcss" id="dms-tokens">` the script adds. No page has
  its own `@theme` block; a new token goes into `tokens.js`.
- **No framework, no build step,** at most one small inline script per page to flip a static open/closed state.
  The bridge (`/_app/_dms/bridge.js`) isn't needed: a design system reads no records.
- **`made_for_brand`:** the starter's `tokens.js` is a grey wireframe marked with a `WIREFRAME` comment. Set
  every value from the direction, then delete the comment.

Keep the token names; change the values. Add more with the same prefixes (`--color-`, `--font-`, `--text-`,
`--radius-`, `--shadow-`):

| Token | Tailwind classes | What it is |
|---|---|---|
| `--color-primary` | `bg-primary`, `text-primary`, `border-primary` | the main action color |
| `--color-primary-hover` | `hover:bg-primary-hover` | primary, hovered or pressed |
| `--color-on-primary` | `text-on-primary` | text on primary, success, warning and danger |
| `--color-accent` | `bg-accent`, `text-accent` | the second brand color: labels, highlights |
| `--color-surface` | `bg-surface` | the page background |
| `--color-surface-alt` | `bg-surface-alt` | raised or banded areas: headers, table heads |
| `--color-ink` | `text-ink` | body text |
| `--color-ink-muted` | `text-ink-muted` | secondary text, labels |
| `--color-line` | `border-line` | borders and rules |
| `--color-success`, `--color-warning`, `--color-danger` | `bg-success`, `text-danger`, ... | status |
| `--font-display`, `--font-body`, `--font-mono` | `font-display`, `font-body`, `font-mono` | headings; everything else; code and figures |
| `--text-display`, `--text-h1`, `--text-h2`, `--text-h3`, `--text-body`, `--text-small`, `--text-caption` | `text-h1`, ... | the type scale; each has a `--text-<name>--line-height` (§7.2.1) |
| `--spacing` | `p-4`, `gap-6`, ... | the spacing unit: every spacing class is a multiple of it |
| `--radius-control`, `--radius-card` | `rounded-control`, `rounded-card` | corner radius of controls and of cards |
| `--shadow-card` | `shadow-card` | the card shadow |

- **Font stacks end in a generic family:** `"Harbor Sans", system-ui, sans-serif`.
- **Leave `--spacing` at `0.25rem`** unless the brand truly needs another unit. The live site's `p-4` is always
  1rem; a different unit means every spacing class has to be converted in the theme step.

**Every class uses a token** (`token_classes`). Write `bg-primary`, `text-ink-muted`, `font-display`, `text-h2`,
`rounded-card`. Plain utilities that aren't brand choices are fine (`flex`, `grid-cols-12`, `gap-2`, `w-full`,
`md:col-span-6`), and so is an arbitrary **length** where no token fits (`max-w-[1200px]`, `h-[72px]`). What
fails: an arbitrary **color** in any utility (`bg-[#1f4e79]`, `border-[rgb(…)]`, `text-[var(--color-…)]`), an
arbitrary **font** or **shadow** (`font-['Inter']`, `shadow-[0_1px_2px_…]`), an arbitrary **type size**
(`text-[13px]`), a hex anywhere in a class, an inline `style` color (`color`, `background`, `border`, `fill`,
`stroke`, `outline-color` with a hex, `rgb()`, `hsl()` or `oklch()`), and a leading-zero opacity (`/05`; write
`/5`). Tailwind opacity on a token is fine (`bg-primary/10`). The class strings in `ds-nav.js` are checked too.
In the repo the same rule holds by discipline: a value written inline can't change with the brand, and the
theme step can't tell which token it meant.

### 8.0.7 Fonts, images and the logo as files of the app

Through the connector, the content origin loads fonts and images only from the app's own files.

1. **Get the files.**
   - A Google Fonts, Fontsource or Bunny font: `file_import` with the stylesheet's address
     (`https://fonts.googleapis.com/css2?family=Fraunces:wght@400;700&display=swap`). The server stores the
     latin woff2 files under `fonts/` and answers with `font_face_css`, ready for step 3.
   - The user's own font files: `upload_link`, and the user drops them on the page it gives.
   - Files you already have as bytes: `static_app_write_file` with `encoding: "base64"`, as
     `fonts/<name>.woff2`.

   Use `.woff2` where you can (`.woff`, `.ttf`, `.otf` work too), and check the license allows web use.
2. **Check they arrived:** `static_app_list_files`.
3. **Declare them in `_shared.css`**, by a path relative to `_shared.css`:

   ```css
   @font-face { font-family: "Harbor Sans"; src: url("fonts/harbor-sans-regular.woff2") format("woff2");
                font-weight: 400; font-display: swap; }
   ```

4. **Name it in the tokens:** `--font-body: "Harbor Sans", system-ui, sans-serif;`.

If the brief names no font and the user has none, use system stacks. The theme step copies the same files into
the theme with `file_copy`.

**Images and the logo.** The user's logo or photos: `upload_link { into: { app }, note: "Your logo (SVG or PNG)" }`
(they arrive in `images/`). An image at a public address: `file_import`. A simple mark you draw yourself: SVG
text written with `static_app_write_file` as `images/mark.svg` (shapes, paths, gradients and text only: no
script, no event attributes, nothing loaded from elsewhere). Show images by a relative path
(`<img src="../images/logo.svg">`), never pasted into the page. The logo goes in the page's own logo slot
(`data-dms="logo"`) on every page, and the theme uses the same file. The starter's grey logo and image boxes
are `data-wireframe` placeholders: replace every one (`made_for_brand`).

### 8.0.8 Markers: what the checks read

Mark the structure with `data-` attributes. They cost nothing on screen and let `design_check` and
`theme_check` test the pages. `design_create` writes them; keep them when you restyle. In the repo they are
just as useful to a reviewer or a script.

| Attribute | On | Meaning |
|---|---|---|
| `data-layout="<variant>"` | the Layout's outer element, on every page | the Layout variant this page uses; one of the `data-layout-variant` samples |
| `data-layout-group="<variant>"` | each band's `wrapper1` | the LayoutGroup variant; one of the `data-group-variant` samples |
| `data-section-grid` | each section grid container | the grid sections sit on: `grid grid-cols-12 gap-0` |
| `data-section` and `data-size="<size>"` | each section | a section, and its size from `grid.html`; class `col-span-12 md:col-span-<size>` (`col-span-12` alone for 12) |
| `data-primitive="<key>"` | the section showing a primitive, on `components.html` | which theme key it documents (§7.5) |
| `data-level="<n>"` | each item of a TopNav or SideNav demo | its depth: 1, 2, 3 |
| `data-active` | the active item of a nav demo, at every level that has one | the active state |
| `data-indicator` | the expand/collapse icon of a nav item with children | the indicator state |
| `data-dms="topnav"`, `"sidenav"`, `"logo"` | the page's own TopNav, SideNav and logo | the page's live chrome; a page showing `topnav` or `sidenav` makes `theme_check` expect the theme to style it |
| `data-layout-variant="<name>"` | each Layout sample on `layouts.html` | a Layout variant the brand ships |
| `data-group-variant="<name>"` | each LayoutGroup sample on `layouts.html` | a band variant the brand ships |
| `data-wrapper-table` | the wrapper-class table on `layouts.html` | |
| `data-section-width` | the regular / full-width table on `layouts.html` | |
| `data-grid data-grid-size="12" data-grid-spans="12 9 8 6 4 3"` | the spec on `grid.html` | the grid's columns and sizes |
| `data-ds-nav="topnav"`, `"sidenav"`, `"counter"`, `"footer"` | empty slots in a page's chrome | `ds-nav.js` fills them (§7.0.2) |
| `data-signature="<marker name>"` | the element carrying a signature detail, on any page; several names space-separated | each detail must show on at least one page (§0.5) |
| `data-wireframe="banner"`, `"logo"`, `"image"` | the starter's WIREFRAME line and its placeholder boxes | put there by `design_create`; **remove every one** as you redesign |

Only `ds-nav.js` marks a link `aria-current="page"`, one per page, in its floating panel. Never write
`aria-current` in a page; mark an active demo item `data-active`.

### 8.1 Annotation overlay (optional)

A small CSS rule on `_shared.css` can reveal structural badges
(`LAYOUT · GROUP · SECTION`) when `<body class="dms-annotated">` is
set. Useful on `layouts.html`, `grid.html`, and `theme.html`. Default
off on `pages/` so example pages look like the real product.

### 8.2 Look at every page, and revise

You can't judge a design by its markup. Every design system the lab made well was made by looking at the pages
and changing them, many times. Run this loop **after each design page you build**, and again **after the live
site's pages** are built from the theme
([`creating-pages-from-a-design-pattern.md` §8.4](./creating-pages-from-a-design-pattern.md#84-look-at-the-live-page)):

1. **Screenshot it at both widths**, desktop (1280 px) and phone (390 px). Through the connector:
   `page_screenshot { app, file: "design-system/components.html" }` for a design page (your working files, as
   you just wrote them); `page_screenshot { path: "/home" }` for a page of the live site, signed out, as a
   visitor sees it. In the repo: a browser at both widths, or `card-shot.mjs`.
2. **List what is wrong**, against `DIRECTION.md`, before changing anything. Write the list down:
   - Does the central idea show at a glance, or does the page look like any site?
   - Is every signature detail there, where `DIRECTION.md` says it shows? Does it read as intended at this size?
   - Type: is the heading face the intended one (a fallback face means the font didn't load)? Are sizes and
     weights doing different jobs, or is everything the same?
   - Color: does each color do its one job? Is any text faint on its background?
   - Space: is anything cramped or floating? Do rows line up on the grid?
   - Leftovers: grey wireframe boxes, the WIREFRAME line, "Brand", sample copy.
   - At 390 px: does everything stack, does nothing overflow sideways, is the menu button there?
3. **Fix the list** (`static_app_write_file`, or the theme and the page tools for the live site).
4. **Screenshot again**, and compare with the list. Stop when the list is empty, not when you have made changes.

Two or three rounds per page is normal. The first screenshot of a page you wrote blind almost always has
something wrong.

`page_screenshot`'s fields:

| Field | What it does |
|---|---|
| `path` | a page of the site: `"/home"`, `"/bakery/about"` (this site's own pages only) |
| `app`, `file` | a file of a static app (the design system): `"pages/home.html"`; no `file` is its entry |
| `source` | `"working"` (your current files; the default when you may edit the app) or `"live"` (what visitors see once the app is published) |
| `width` | `"desktop"`, `"mobile"` or `"both"` (the default) |
| `full_page` | the whole page, cut at a few thousand px. A tall page comes back shrunk, so details are hard to read: use it for the overall composition |
| `y` | without `full_page`: start the window this many px down the page, to look at a lower part at full size |
| `as_user` | render a site page signed in as you (for drafts and pages only signed-in people see). Signed out is the default |

The answer has a short summary (each image's size, the page's full height, requests the browser refused) and
the images. A `blocked` list names what the page tried to load from elsewhere and didn't get: on a design page
that is usually a font or an image to store as a file of the app (§8.0.7).

**What `design_check` records.** Each screenshot of a design page at a width is recorded with its time.
`design_check` reports `looked_at`, an advisory criterion: every page not screenshotted at both widths since
its last change, or since `tokens.js`, `_shared.css` or `ds-nav.js` last changed (they change every page). It
never fails the check; it tells you which pages you haven't looked at.

**When there is no screenshot tool.** `page_screenshot` needs a browser on the server (an older server has no
screenshot route, and says so). Then ask the person to open each page at desktop and phone width and tell you
what they see, and work from their list the same way.

---

## 9. What NOT to design

A list of things you'll be tempted to produce that don't fit:

- ❌ **Custom layouts per page.** Every page goes through Layout →
  LayoutGroup → Section.
- ❌ **Absolutely-positioned hero art.** Heroes live inside a
  `header`-style LayoutGroup with Sections inside.
- ❌ **Carousels, marquees, scroll-jacked sections.** Not in the
  Component Registry.
- ❌ **Per-page navigation patterns.** Nav is at the Layout level.
- ❌ **New top-level UI primitives.** If a design needs a primitive
  not in §2 (an audio player, a video player, a calendar), that's
  a developer task — extending the Component Registry — not a
  theme decision.
- ❌ **Breaking the markup tree of an existing primitive.** If the
  Layout's markup is `outerWrapper > wrapper > wrapper2 > wrapper3 >
  childWrapper`, the design has to fit that.

---

## 10. Done criteria

A design system is **done** when:

1. The brand brief's aesthetic decisions are reflected in every
   `design-system/` page.
2. All five pages in `design-system/` render correctly, each shaped
   as a real DMS page.
3. Any example pages in `pages/` render correctly, demonstrating
   the theme's primary use case.
4. Every primitive that appears in `pages/` also appears in
   `design-system/components.html`; every pattern that appears in
   `pages/` also appears in `design-system/patterns.html`. No
   smuggling.
5. TopNav and SideNav are shown with **at least one active
   sub-level and the indicator-icon state** — see §7.5 callout.
   Translating navs is where every previous pass underspecified.
6. **Every Section on every page in `pages/` is laid out on the
   column grid documented in `grid.html`** — same `gridSize`, spans
   drawn from the documented `sizes` vocabulary, no freehand widths.
   See §7.4.
7. The brand README states which primitives the theme is and
   isn't designed for, and which example pages prove it.
8. **Product LayoutGroups use `mr-auto`, not `mx-auto`** on
   `wrapper2`, and `sectionArray.styles[0].layouts.centered` is
   `'max-w-[<cap>] mr-auto'`. Only the `auth` variant retains
   `mx-auto`. See §7.3.1.
9. **`layouts.html` ships the LayoutGroup variants Card AND the
   wrapper-class reference table AND the section-width section.**
   All three are required — variants alone don't surface the
   `mx-auto` / `mr-auto` decision. See §7.3.
10. **Every recurring pattern depicted on 3+ handoff pages is
    preserved on every page that should have it.** Sticky right-rail
    TOCs, breadcrumbs, metadata strips, page-header action pairs —
    see §7.6.5.
11. **Every primitive in §2 has a brand-skinned treatment in
    `components.html`** (best-effort from brand tokens, even when
    the brief is silent about that primitive). No codebase-default
    Catalyst chrome leaking through.
12. **Navigation is one shared `ds-nav.js`, sectioned, and
    verified.** Every page carries the script tag and no page
    carries inline widget markup; the panel shows the current
    section's pages plus jump links to the other sections; and a
    run over every page's path confirms all hrefs resolve and
    exactly one link — the current page — is marked active.
    See §7.0.2.
13. **The direction shows on every page.** `DIRECTION.md` has its
    five parts; every signature detail is marked `data-signature`
    where it shows; looking at the screenshots (not the markup), the
    central idea reads at a glance at desktop and phone width. See
    §0.5 and §8.2.
14. **Every page is made for this brand**: nothing of the starter or
    the wireframe is left (§8.0.6, §8.0.7), and every page was looked
    at since it last changed (§8.2).

What the design system is **not** required to do:

- Render every possible kind of site the platform supports.
- Match what other themes do.

### 10.1 What `design_check` tests

Through the connector, `design_check { app? }` reads every file of the design system and returns pass or fail
per criterion (`id`, `ok`, and each problem with its file and fix). `app` is the static app's name, slug or id;
leave it out when the site has one. Run it after each page you finish and before every review round, and run
`static_app_check` too (manifest, entry, nothing loaded from another origin). In the repo, the same criteria are
a checklist; the ones about markers apply as soon as you use them.

| `id` | Criterion |
|---|---|
| `contract_files` | Every file of the contract exists: `index.html`, `README.md`, `tokens.js`, `_shared.css`, `ds-nav.js`, the five `design-system/` pages, and at least one `pages/*.html` (§7). |
| `script_order` | Every page loads `tokens.js`, `/_app/_dms/tailwind.js`, `ds-nav.js`, in that order. One `@theme` block, in `tokens.js`, in the style element with id `dms-tokens`; no page has its own (§8.0.6). |
| `navigation` | `ds-nav.js` lists every page once in a plain `SECTIONS` list, so exactly one link is active on each page; every listed page exists; no page writes `aria-current` or the widget's markup itself (§7.0.2). |
| `links_resolve` | Every relative link and file reference resolves to a file of the app, `url(...)` in CSS included. Nothing from another site, no absolute paths (except `/_app/_dms/`). |
| `token_classes` | Classes use tokens: no arbitrary colors, fonts, shadows or type sizes, no hex anywhere in a class, no inline `style` colors, no leading-zero opacity. The class strings in `ds-nav.js` too (§8.0.6). |
| `primitives` | Every primitive is on `components.html`: a section marked `data-primitive` for each key in §7.5. |
| `nav_levels` | The `topnav` and `sidenav` demos each have a `data-level="2"` item marked `data-active`, and a `data-indicator` (§7.5). |
| `page_shape` | Every page has a `data-layout` that is one of the `data-layout-variant` samples on `layouts.html`; bands marked `data-layout-group`, each one of the `data-group-variant` samples; no section outside a band (§7.3). |
| `layouts` | `layouts.html` has at least two `data-layout-variant` and two `data-group-variant` samples, a `data-wrapper-table` and a `data-section-width` table (§7.3). |
| `grid` | Every section in `pages/` sits in a `data-section-grid` of `grid-cols-<size>`, has a `data-size` from `data-grid-spans` and the matching `col-span` classes, and sets no width of its own (§7.4). |
| `made_for_brand` | No page left as `design_create` wrote it (`index.html`, `README.md`, `tokens.js`, `theme.html`, `layouts.html`, `components.html`, `patterns.html`, every `pages/*.html`; `grid.html`, `ds-nav.js` and `_shared.css` may keep their structure), none of the scaffold's placeholder copy (the brief lines, the `Brand` wordmark), no `data-wireframe` element and no `WIREFRAME` comment in `tokens.js`. Changing only `tokens.js` recolors the wireframe; it doesn't make a design system. |
| `direction` | `DIRECTION.md` has its five sections and three to five signature details; every detail shows on at least one page as `data-signature="<marker name>"`; every `data-signature` names a detail; `README.md` cites `DIRECTION.md` (§0.5). |

### 10.2 Advisory: `looked_at`

Every page screenshotted with `page_screenshot` at both widths since its last change (or since `tokens.js`,
`_shared.css` or `ds-nav.js` changed). Reported with each page that is due, never counted as a failure (§8.2).

### 10.3 What you judge

A failing `design_check` criterion is a fact; fix it before review. When all twelve pass, the check has judged
only what a script can. Then judge the rest yourself, from the screenshots: the direction shows on every page;
the brand (colors, faces, mood, voice) shows on every page; every primitive is brand-skinned, not just present;
no smuggling (criterion 4); the alignment is decided (criterion 8); recurring patterns are kept (criterion 10);
`README.md` says what the theme is and isn't for, which pages prove it, and which `_shared.css` rules won't
carry to the site.

### 10.4 Review with the user

1. **Give the link.** Through the connector, `page_url` from `design_create` (or `static_app_url { app }`) shows
   the design system on the site, and `content_url` shows the pages alone. Start them at `index.html` and point
   out the navigation button.
2. **Ask what to change.** Name what you'd like their eye on: the colors, the type, the navigation, one example
   page. One round of changes at a time.
3. **Make the changes,** run `design_check` and `static_app_check`, look again (§8.2), and ask them to reload.
4. **When they are happy,** make the theme:
   [`translating-design-system-to-dms-theme.md`](./translating-design-system-to-dms-theme.md).

If the app has been published (`static_app_publish`), visitors see the published version; your edits show at
the preview address until you publish again ([`building-a-static-app.md`](./building-a-static-app.md)). A
design system doesn't style the site: the site changes only when a theme made from it is published and in use.

---

## 11. Hand-off to the translation skill

The output of this skill is the **input** to
[`translating-design-system-to-dms-theme.md`](./translating-design-system-to-dms-theme.md).
That skill's job is to take your completed `design-system/` and
`pages/` and produce a `theme/theme.js` overlay that, when dropped
into a DMS site, renders pages that match your mockups.

For that hand-off to work cleanly:

- Every primitive the brand uses must appear at least once in
  `design-system/components.html` with all its visible states.
- The Layout and LayoutGroup variants the brand ships must each
  have a mini-mockup in `design-system/layouts.html`.
- The page-content column grid (sectionArray) must be documented
  fully in `design-system/grid.html` — `gridSize`, `defaultSize`,
  the `sizes` vocabulary, the `centered` max-width, `sectionPadding`,
  and any layout-level higher grid (WCDB-style).
- Multi-primitive compositions belong in `design-system/patterns.html`.
- TopNav and SideNav must be shown with **multi-level
  navigation, active states, hover states, and indicator
  icons** — the live `TopNav` / `SideNav` components consume many
  more theme keys than a single static mockup conveys; the more
  states you show, the fewer keys the translation skill has to
  invent.

---

## 12. Reading list

Before designing for DMS, read in order:

1. **The handoff design** if one exists (HTML/JSX prototypes,
   Figma frames, rendered prototype site) — the canonical
   approved design you'll be transcribing. **This is the
   contract**, not the brief. When transcribing a brand that ships
   a handoff, the handoff is read first because every transcription
   decision flows from it.
2. **The chosen brand brief** ([`brand-tessera.md`](./examples/research/dms%20product/brand-tessera.md)
   / [`brand-lingua.md`](./examples/research/dms%20product/brand-lingua.md)) — documentation of the aesthetic intent
   the handoff implements. Read second; useful when reconciling
   the handoff against tokens.
3. **This document** — the structural grammar.
3. **§2's primitives catalogue** — know what exists; you don't need
   to read the components themselves.
4. **The themes-layer guide** ([copy](./examples/themes/CLAUDE.md)) — the "configure the Card, don't write
   a new component" philosophy. Important for understanding why the
   Card primitive is the workhorse and gets the most design attention.
5. **[`card-layout.md`](./card-layout.md)** — the full surface of
   Card-section authoring knobs (cellsGridSize, cellSpan, formatFn,
   cardHints, etc.). Read before deciding how a dataCard variant is
   themed — the Card is the workhorse primitive and most of its
   visual personality is configurable, not themed.
6. **[AVAIL's `theme.js`](./examples/themes/avail/theme.js)** and **[the WCDB theme folder](./examples/plugins/wcdb/theme/wcdb_theme.js)** — two
   existing themes, very different in tone, that demonstrate how
   the platform supports a wide visual range.
7. **[TransportNY `dms_design_system_v2/`](./examples/themes/transportny/TransportNY%20Design%20System/dms_design_system_v2/README.md)** (partial copy)
   and **[Tessera `design_system_v2/`](./examples/themes/tessera/design_system_v2/README.md)** — two completed
   design systems shaped by this skill.
8. **[`creating-page-section-components.md`](./creating-page-section-components.md)**
   — when a primitive genuinely doesn't exist and a new page-section
   component is justified. Bar is high; read this skill before
   reaching for it.
9. **[`translating-design-system-to-dms-theme.md`](./translating-design-system-to-dms-theme.md)**
   — the next step: how your output becomes a runnable theme.

---

## Appendix — quick reference cheat sheet

```
First:        DIRECTION.md (central idea, 3-5 signature details, type and
              color, references, what it is not), shown to the person
              and agreed before any file; data-signature where each shows
Hierarchy:    Site → Layout → LayoutGroup → Section → Component/Primitive
Connector:    design_create → static_app_write_file per page →
              page_screenshot (both widths) → design_check +
              static_app_check → review; tokens.js → /_app/_dms/tailwind.js
              → ds-nav.js on every page; no CDN; markers in §8.0.8
Primitives:   the library's ui/components (catalogue in §2)
Deliverable:  brand-output/
              ├── README.md
              ├── _shared.css
              ├── design-system/   5 DMS-shaped docs pages
              │     theme · layouts · grid · components · patterns
              └── pages/           one or more theme-chosen example page(s)

Each entry in design-system/ and pages/ is structured as a real
DMS page (Layout > LayoutGroup > Section), built as plain HTML +
Tailwind CDN, no JSX, no JS framework, no build step.

Every Section on every page in pages/ sits on the column grid
documented in grid.html (typically 12 columns). No freehand widths.

The biggest single primitive to get right:  dataCard (Card)
The most far-reaching single artifact:      textSettings
The primitive that's hardest to do well:    TopNav / SideNav
                                            (many keys; show all states)
The thing that breaks if you don't ship it: icons + names
The constraint that keeps it honest:        plain HTML + Tailwind, nothing else
The honest difference between layouts & grid:
  layouts.html → page chrome shapes (Layout + LayoutGroup variants)
  grid.html    → column grid sections lay on (sectionArray, typ. 12-col)
Themes are choices:  may have exclusive features; need not be
                     cross-compatible with other themes.
```
