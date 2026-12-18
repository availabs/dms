# Translating a design system into a DMS theme

How to take a completed HTML/CSS design system (produced by
[`designing-a-dms-design-system.md`](./designing-a-dms-design-system.md))
and turn it into a runnable DMS theme overlay — `theme/theme.js`,
`theme/icons.js`, `theme/tailwind.additions.js`,
`theme/index.css.additions` — that, when dropped into a DMS site,
renders pages matching the mockups.

> **Audience:** an engineer or AI translating a completed
> `design-system/` + `pages/` folder into the shipped theme code
> artifact.
>
> **Input:** a `brand-output/` folder with `_shared.css`,
> `design-system/{theme,grid,components,patterns}.html`, and
> `pages/*.html` — produced by the sibling design-system skill.
>
> **Output:** a `theme/` folder ready to drop into the site's
> themes folder (one folder per brand) and register in
> the site's themes index.
>
> **Worked examples:**
> [Tessera's `tessera-theme.js`](./examples/themes/tessera/tessera-theme.js) (target output of this skill, given [Tessera `design_system_v2/`](./examples/themes/tessera/design_system_v2/README.md) as input),
> and TransportNY's [`themev2.js`](./examples/themes/transportny/themev2.js) with its
> [design system](./examples/themes/transportny/TransportNY%20Design%20System/dms_design_system_v2/README.md) (partial copy) and generated [`icons.jsx`](./examples/themes/transportny/icons.jsx).

### Two ways to ship it: a theme folder in the repo, or a published theme through the connector

The keys, the merge and the traps below are the same both ways. What differs is where the theme lives and what
it may contain.

| | In the repo (Claude Code) | Through the connector (`dms-mcp`) |
|---|---|---|
| The theme | `theme/theme.js` and friends, registered in the site's themes index | a **draft** on the site, a JSON object: `theme_draft_write { name, theme, files? }`, read back with `theme_draft_read { name }` |
| The input | the design-system folder on disk | the design system's static app: `static_app_read_file` each page, `tokens.js` first |
| Class values | token classes may work through `tailwind.additions.js`; arbitrary values always do | **literal values only** (§5.1): the site's CSS is compiled from the class strings themselves, so `bg-primary` styles nothing for visitors |
| Fonts | any `fonts` entry, `index.css.additions` | `google` / `css` / `face` entries only; `tailwind` and `style` entries are refused (§6.1.3) |
| Icons | the theme's own registry (§4) | names of the library's icons only |
| Checking | walk a local site (§9) | `theme_check`, then `theme_preview` with the user, then `theme_publish` (§9.1) |
| Using it | import it in the site's themes | `theme_publish` makes a versioned theme plugin; `site_use_theme { name, pattern? }` switches the site to it |

**The connector steps**, in order:

1. **Read the design system.** `static_app_read_file` each page: `tokens.js` first (make a table of every token
   and its value), then `layouts.html`, `grid.html`, `components.html`, `patterns.html`, an example page. Note
   every variant and state.
2. **Write the draft**, key by key (§3.3's table says which design page feeds which keys):
   `theme_draft_write { name, theme, files }`.
   - `name` is the theme's name for good: lowercase letters, digits and `_` (`harbor`, `city_parks`).
   - `theme` replaces the whole draft each time. Keep the full object and send it whole.
   - `files` holds fonts and images as base64 under a path (`"fonts/harbor-sans.woff2": "<base64>"`), named in
     the theme as `"./fonts/harbor-sans.woff2"`; `null` for a path removes it. `file_copy` brings them over from
     the design system (§6.1.3).
   - A draft the server can't accept is refused with the reason, and nothing is stored. The answer lists
     `publish_blockers` (a `./` file not added yet, say) and `warnings`.
3. **Check it.** `theme_check { name, design? }` (§9.1).
4. **Preview it.** `theme_preview { name, pattern?, page? }` returns a link; walk it with the user (§9.1).
5. **Publish and use it.** `theme_publish { name, keep_default? }` builds `1.0.0`, then `1.1.0`, and so on; a
   version never changes once published. Then `site_use_theme { name, pattern? }` switches the site to the latest
   version (or the `version` you give) and selects the theme on the page pattern. `pattern_create { theme }`
   makes a pages pattern with the theme already on.

To change a theme later: edit the draft, preview it, publish again, then `site_use_theme`. Until you switch, the
site keeps the version it has. Writing, checking, previewing and publishing need Manage Themes on the site;
`site_use_theme` needs Activate Plugins on the site and Edit Pattern on the pattern (a site admin has all).

**What the server refuses in a draft** (a theme is data, never code): `<` anywhere; a `javascript:` or
`vbscript:` URL, or a `data:` URL that isn't an image; `__proto__`, `constructor` or `prototype` as a key; a
string over 8,000 characters or a theme over 1 MB. Files: woff2, woff, ttf, otf fonts; png, jpg, gif, webp,
avif, svg images; at most 1 MB a file, 40 files and 4 MB a draft; an SVG must be a plain drawing (no script, no
`on…` attributes, nothing loaded from elsewhere). The name belongs to the site that first published it: another
site's draft with the same name is refused, so rename it.

**How publishing works.** The server builds the release itself from the draft, as a plugin with
`contributes.themes: [<name>]`: `theme.mjs` (a fixed module carrying the theme only as JSON text), `classes.txt`
(every class in the theme, which the site's CSS is compiled from) and `index.json` (every file with its size and
sha512). Visitors who aren't signed in get its CSS too.

**What a published theme can't do:** run code (no JSX, no scripts); carry stylesheet rules beyond fonts (a
`_shared.css` rule that isn't a font must become classes or be dropped, and the user told what the site shows
instead); add icons; change a component's markup.

### CLI / connector, step by step

The dms CLI has no theme commands: in the repo a theme is files.

| Step | CLI (repo or app folder) | Connector tool |
|---|---|---|
| Read the design system | the folder on disk | `static_app_read_file` (`tokens.js` first) |
| Write the theme ([§3.3](#33-the-per-primitive-workflow-repeat-for-each)) | `theme/theme.js`, registered in the site's themes index | `theme_draft_write { name, theme, files }`; `theme_draft_read` |
| Fonts and logo ([§6.1](#61-fonts--the-theme-owned-font-loader)) | `fonts` entries, `index.css.additions` | `file_copy { from: { app }, to: { theme_draft } }`, `file_import`, `upload_link` |
| Icons ([§4](#4-iconsjs--the-registry)) | `theme/icons.js` | not through the connector: a published theme names library icons only |
| Check and preview ([§9](#9-verification), [§9.1](#91-checking-previewing-and-publishing-through-the-connector)) | walk a local site | `theme_check { name, design }`, `theme_preview` (a link for the user) |
| Publish and use it | import it in the site's themes (the user releases the app) | `theme_publish { name, keep_default? }`, then `site_use_theme { name, pattern }` or `pattern_create { theme }` |

---

## If you take nothing else from this skill

Nine gotchas every theme translation hits, in order of how often
they bite. Each one looks like a one-character config detail and is
actually load-bearing. Skip to the linked sections; the rest of this
doc is reference material organized around the per-primitive checklist.

1. **TopNav / SideNav keys** — see [§3.1](#31-the-topnav--sidenav-gap--invented-keys-silently-no-op).
   Take the key set from the §3.2 table (or the component's
   `.theme.{js,jsx}` file) verbatim; don't invent keys from your mockup's div structure.
   Invented keys silently no-op and the live nav falls back to Catalyst.
2. **`pages.sectionArray.styles[0]` overrides** —
   see [§3.1.55](#3155-the-make-the-default-look-right-rule).
   Without `_replace: ['sizes']`, your 12-col `sizes` map deep-merges
   with the codebase's 6-col defaults and you get half a grid. And
   `layouts.centered` ships as `'max-w-[1020px] mx-auto'` by default —
   product LayoutGroups need `'max-w-[<your-cap>] mr-auto'` (left-
   aligned, not centred) or content drifts away from the SideNav's
   right edge.
3. **Edit-mode chrome — hover outline + Add Section button** —
   see [§3.1.56](#3156-edit-mode-chrome--the-load-bearing-structure-for-hover--add-section).
   `sectionEditHover` / `sectionEditing` / `sectionHighlight` are
   *absolutely-positioned overlay divs* — they MUST start
   `absolute inset-0 …` or they paint at zero size and nothing
   appears on hover. `addSectionButton` needs `hidden group-hover:flex
   absolute -top-5` and its wrapper needs `relative group`.
   `addSectionIcon` is a className string (the icon name `"Plus"` is
   hardcoded in the JSX) — overriding it with `"Plus"` makes the icon
   render unstyled. `rowspans` must be `{ "N": { className: "…" } }`
   objects, not flat strings.
4. **`lexical.heading_h1..h6` must be set explicitly** —
   see [§3.1.5](#315-the-lexical--textsettings-trap)
   Quirk 2. The textSettings backfill only fires when these keys are
   falsy, and the codebase ships them set. Without explicit override,
   the codebase default's `font-display` rule shadows your brand
   tokens and headings render in the wrong family inside Lexical.
5. **Ship a `textSettings` block even if your type tokens already live
   on `dataCard`** — see [§3.1.6](#316-textsettings--the-global-type-scale).
   The Card toolbar's Value / Header font dropdowns are built from
   `textSettings` alone, so a brand without one gives authors **empty
   dropdowns** while the page still renders correctly (Card merges
   `{...textSettings, ...dataCard}` at render time). Correct output,
   unauthorable type — no error, no visual tell. `grep -c textSettings
   theme/theme.js` → `0` means you have this bug.
6. **A Tailwind arbitrary value may not contain a literal space** —
   `font-[Proxima Nova]` is parsed as the two junk classes
   `font-[Proxima` and `Nova]`, so **no `font-family` rule is emitted
   at all** and text silently falls back to the app default. Use
   underscores: `font-['Proxima_Nova',_system-ui,_sans-serif]`. The
   failure is invisible in review — the text renders, just in the
   wrong face, reading heavier and wider at the same px. Found on 29
   keys of a shipped brand theme. Check with
   `grep -n "\[[^]]* [^]]*\]" theme/theme.js`.
7. **Lexical's `<hr>` is themed by FLAT keys — `hr_base` / `hr_after` /
   `hr_selected` on `theme.lexical.styles[0]`, NOT a nested `hr: {}`**
   (`buildLexicalInternalTheme` assembles the nested object from them,
   so a nested override silently no-ops — and neither does it live on
   `theme.richtext`, which themes the editor chrome). The library
   default is a **2px `#ccc`** bar: unbranded and double most brands'
   rule weight, on every horizontal rule an author inserts anywhere on
   the site. Override it when you define your divider scale.
8. **Define `cellBorderSides` for any brand whose cells are rounded** —
   `cellBorderBelow` composes from `theme.dataCard.cellBorderSides`,
   NOT from `headerValueWrapperBorderBelow` (a legacy key nothing
   reads). Without it a brand inherits `border-b-zinc-950/15`, which
   is both off-brand ink and keeps the cell's own `rounded-[…]`, so
   every divider draws as a curved grey hairline. Ship the four sides
   with your hairline colour and `rounded-none!`.
9. **Leading-zero Tailwind opacity (`/05`, `/06`) is invalid in
   Tailwind v4** — see [§3.1.57](#3157-leading-zero-opacity-classes-are-invalid-in-tailwind-v4).
   `border-zinc-950/05` compiles fine under the mockup's Tailwind Play
   CDN but generates **no rule** in the live v4 build, so the border
   falls back to a dark default (currentColor). Copy-pasting opacities
   straight from a mockup silently ships near-black hairlines. Use `/5`,
   `/6` — single-digit, no leading zero.

Nine sentences at the top of this skill save every brand half a day
of debugging.

---

## Outcome

You ship a folder shaped like this — and an engineer can drop it
into a DMS site without writing new components:

```
theme/
├── README.md                  # one-paragraph brand summary + variant catalog
├── theme.js                   # the complete theme overlay (default export)
├── icons.js                   # name → SVG-component map
├── icons/                     # the raw SVG sources (24px grid)
├── tailwind.additions.js      # snippets to merge into the consuming project's tailwind.config.js
└── index.css.additions        # @font-face + brand surface utilities
```

A site picks this theme up by importing the default export from
`theme.js` and wiring it into `DmsSite`'s `themes` prop. The
`Icons` field on the theme is then read by every `<Icon>` instance
in the product.

---

## The seven-step workflow

1. **Read the input.** Open `brand-output/README.md` and skim
   `design-system/theme.html`, `grid.html`, `components.html`,
   `patterns.html`, and every `pages/*.html`. Note which
   primitives the brand has chosen to style and which it has
   declined to.
2. **Read the codebase's contract** — [§2 below](#2-the-theme-grammar-optionsstyles--extended-notes).
   The theme is a JS object whose values are Tailwind class
   strings. The shape is `{ options: {...}, styles: [...] }` for
   most primitives, flat for a few legacy ones.
3. **For each primitive the brand uses, take its key set** from the
   [§3.2 lookup table](#32-the-lookup-table) (in the library, each
   component's `.theme.{js,jsx}` sibling).
   The keys in the codebase's default theme **are the API**. If
   you ship a key the component doesn't read, it's silently
   no-rendered. (This is the topnav/sidenav gap that the first
   pass of Tessera hit — see [§3.1](#31-the-topnav--sidenav-gap--invented-keys-silently-no-op).)
4. **Translate the mockup HTML → class strings.** For each
   primitive, copy the Tailwind classes off the mockup element
   into the corresponding theme key. Where the mockup used a
   surface utility from `_shared.css` (`.tny-pane`, `.tny-hero-topo`,
   `.tny-press`, etc.), the class is still a literal string in the
   theme; the CSS rule moves to `index.css.additions`.
   > **Gotcha — the CSS rule must actually be *injected*, or the class
   > silently no-ops.** A `wrapper1: "… tny-hero-topo"` renders a plain
   > background until the `.tny-hero-topo` rule exists in the running app.
   > The self-contained way (no consumer `index.css` edit) is a
   > `fonts: [{ type: 'style', id: '<brand>-surfaces', content: '…raw CSS…' }]`
   > entry on the theme — `getPatternTheme` injects it into `<head>` once.
   > This is required for any rule that can't be a Tailwind class: stacked
   > gradients (`tny-hero-topo`/`tny-map`), `:active` margin-shift (`tny-press`),
   > `@font-face`. Symptom of forgetting it: the hero/buttons look unstyled
   > even though the theme key is correct.
5. **Wire up the icons.** The mockups' inline SVGs become named entries
   in the design-system registry `theme/icons.js` (`{ Name: <Component /> }`),
   and the **live** `icons.jsx` is **generated** from it — don't hand-maintain
   two copies. Run the design system's `icons-audit.mjs` to confirm every
   page svg is a named, registered icon (fill any gaps in `theme/icons.js` +
   the `theme.html` catalog), then its `icons-sync.mjs` to
   regenerate `icons.jsx` (CI: `--check`). The runtime reads `theme.Icons` from
   the generated file. Full lifecycle:
   [`managing-design-system-icons.md`](./managing-design-system-icons.md).
6. **Produce `tailwind.additions.js` and `index.css.additions`.**
   Brand colours, font families, custom scales → Tailwind config.
   `@font-face`, surface utilities → CSS additions.
7. **Verify in a real site.** Wire the theme into a local DMS site
   and walk a real page that uses every primitive. Any place the
   render diverges from the mockup is a theme key you missed or
   wrote on the wrong path.

---

## 1. Theme grammar — the `options/styles` convention

DMS does not use CSS variables or design tokens. **A theme is a
plain JavaScript object whose values are Tailwind class strings.**
That object is provided via React context; every primitive reads
it via a single helper (`getComponentTheme`).

Don't fight this. The whole authoring story depends on themes
being serialisable to JSON and editable through an admin UI; CSS
variables and runtime style objects would break that.

### 1.1 The shape of a primitive's theme

Most primitive themes follow this shape:

```js
export const fooTheme = {
  options: { activeStyle: 0 },
  styles: [
    {
      name: "default",
      wrapper:   "flex flex-col p-4 bg-white",
      title:     "text-lg font-semibold text-zinc-900",
      content:   "mt-2 text-sm text-zinc-600",
      button:    "px-3 py-2 bg-blue-500 text-white rounded-md hover:bg-blue-600",
      icon:      "Menu",   // ← icon NAME, not classes
    },
    {
      name: "dark",
      wrapper: "flex flex-col p-4 bg-zinc-900",
      title:   "text-lg font-semibold text-white",
      // 'content' and 'button' inherit from styles[0]
    },
  ],
};
```

The conventions you must follow:

- **`styles[0]` is the complete default.** Every renderable key the
  component reads must exist here. This is the single biggest
  deliverable of the translation skill.
- **`styles[1..n]` are sparse overrides.** They only specify keys
  that differ from `styles[0]`. Missing keys are filled in from
  `styles[0]` automatically by `getComponentTheme`.
- **`options.activeStyle`** selects which style is active by
  default. A site can override per-component by passing
  `activeStyle` as a prop, or per-Layout via `layout.options.{topNav,sideNav}.activeStyle`.
- **`name`** on a style is what the admin theme-editor dropdown
  shows; pick stable kebab-or-camel-case identifiers
  (`default`, `compact`, `dark`, `hero`, `auth`).

Each style is also the unit of variation an author can swap from
the admin UI. If the brand mockup shows three different button
treatments, ship them as `button.styles[0..2]` — don't bake the
variation into the markup.

### 1.2 Flat themes (legacy)

Some older primitives are **flat** — no `options`/`styles`, just
keys directly:

```js
export const inputTheme = {
  input:          "relative w-full block …",
  inputContainer: "group flex relative …",
  textarea:       "relative block h-full …",
};
```

Both shapes are supported. **Prefer the `options/styles` shape for
new or rebuilt themes** — it's the format the theme editor knows
about and it supports named variants. Flat themes work but can't be
re-skinned from the admin UI.

When the codebase's default is flat (as `field`, `label`, `dialog`,
`dialogActions`, `drawer`, `logo`, `icon`, `attribution`,
`themeToggle` and `filters` currently are), ship a flat overlay so
your overlay merges cleanly. (`input` and `modal` were flat once;
both are `options/styles` now, with named styles. §3.2 gives each
key's shape.) **Don't unilaterally promote a flat theme
to `options/styles` shape** — that's a codebase change, not a
theme decision. Mention it in the brand README if you want it on
the roadmap.

**The one documented exception is `filters`** — its consuming
components were enriched to handle both shapes *and* to expose the
named styles as an author dropdown, so promoting it is a supported
theme decision. See [§3.1.7](#317-filters--author-selectable-whole-filter-designs-a-flat-theme-you-should-promote).

### 1.3 How a component reads its theme (so you know what merging
does)

A themed component always has the same three lines at the top:

```jsx
const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {};
const t = {
  ...fooTheme.styles[0],                            // local default fallback
  ...getComponentTheme(themeFromContext, 'foo', activeStyle),
};
// Then: <div className={t.wrapper}>…
```

`getComponentTheme(theme, 'foo', activeStyle?)`:

- Resolves the named style (by index *or* by name string).
- Honours `activeStyle` argument first, then the theme's own
  `options.activeStyle`, then `0`.
- Fills in missing keys on the active style from `styles[0]`, so
  sparse overrides work.
- For flat themes, returns the object as-is.
- Always returns `{}` if the path is missing.

What this means for you:
- Spell keys exactly. `wrapper` and `Wrapper` are different keys;
  the component reads only one.
- Don't worry about styles[1..n] keys missing — they inherit.
- Do worry about styles[0] keys missing — those defaults are the
  only thing the component has to render with.

### 1.4 Merging across sites

A site provides a partial theme that merges into the DMS default
theme via `mergeTheme()`:

- **`styles[0]` is deep-merged.** Your overlay's `styles[0]` keys
  override the codebase default's `styles[0]` keys one-by-one. You
  *can* leave a key out and inherit the codebase default — but
  it's safer to specify every key your design depends on. The
  codebase default is the tessera look (since 2026-09-22; Catalyst
  before that); inheriting it leaks tessera aesthetics into your brand.
- **`styles[1..n]` are matched by name, not index.** Your "dark"
  style at index 1 does not merge with the codebase's style at index
  1. It replaces a codebase style of the same name, and inherits
  missing keys from *your* `styles[0]`. Your styles keep your indices.
  Codebase-only named styles (e.g. sidenav `admin`, multiselect
  `accent`) are appended after yours, so pick those by name, never by
  index. Page settings and theme editors store numeric indices, which
  is why your own order must not shift (2026-09-24 fix in
  `mergeComponentStyles`).

- **Objects merge deeply; lists merge by position.** To replace a
  sub-object or a list outright, name it in `_replace` on the same
  style (`"_replace": ["sizes"]`, `"_replace": ["decorations"]`):
  §3.1.55, §3.1.59.

**Rule of thumb:** produce a **complete** `styles[0]` for every
primitive the brand uses. Don't rely on inherited keys from the
default theme unless you've verified they match the brand.

**A "complete" theme goes stale when the library adds keys.** When a
component turns a hard-coded class into a theme key, a theme written
before that change has no value for it and silently picks up the new
default. The 2026-09-22 tessera port did this across several
components. TransportNY hit it three times: the auth `bare*` frame
([implementing-an-auth-login-page.md](./implementing-an-auth-login-page.md) §4);
SideNav `navItemRow`, whose default `gap-2.5` stacked on the brand's
icon `mr-3`; and the injected `dms-default-tokens` style's
`:root { color-scheme: light }`, which forced a light page scrollbar
(overridden with `html:root { color-scheme: normal }` in a theme
`fonts` style block). If a brand looks different locally than on an
older deployed build, diff the component's `.theme` file around the
deploy date for newly added keys, then restate the old value on the
brand theme. `navitemSide_level_N` / `menuIconSide_level_N` came in
the same commit and outrank the unleveled key for nested items.

---

## 2. The theme grammar (options/styles) — extended notes

A few subtleties that come up every time:

- **The icon registry is global to the theme**, not per-primitive.
  Set `theme.Icons = { Menu: <MenuIcon/>, ChevronDown: <…/>, … }`
  once. Primitives reference icons by name (a string in the theme,
  not a JSX import).
- **`textSettings` is also a single top-level entry**, not per-
  primitive. Card, Lexical, Header, and any column type that renders
  text all read from it. It uses `options/styles`, but you'll
  almost always ship a single `styles[0]` covering every named
  text key.
- **Some primitives carry `options` beyond `activeStyle`.** Layout
  carries `options.sideNav` / `options.topNav` configuration
  (size, nav, widget slots). TopNav carries `options.maxDepth`.
  Read each primitive's `.theme.{js,jsx}` to see what `options`
  fields it expects.
- **Pattern-level themes live under namespace keys**
  (`pages.attribution`, `pages.complexFilters`,
  `datasets.datasetsList`, etc.). They're styled the same way as
  primitives; they're just read via a dotted path:
  `getComponentTheme(theme, 'pages.searchButton', activeStyle)`.

---

## 3. The per-primitive key checklist

**For every primitive you ship, open the matching
`.theme.{js,jsx}` source file and copy its key list as your work
target.** The keys in the codebase default theme **are the API**
the component reads — no more, no less. Keys you invent silently
no-op; keys you misspell silently no-op; keys you ship on the
wrong path silently no-op.

### 3.1 The TopNav / SideNav gap — invented keys silently no-op

The first Tessera pass illustrates the failure mode this skill
exists to prevent. The translation produced `topnav.styles[0]` and
`sidenav.styles[0]` with keys like `wrapper`, `inner`, `menu`,
`menuItem`, `menuItemActive`, `leftMenu`, `rightMenu` —
**none of which the `TopNav` or `SideNav` components actually read**.
The styles were there, but on keys nothing consumes. The live nav
fell through to the Catalyst defaults.

The actual key sets live in the components' theme siblings
(`TopNav.theme.jsx`, `SideNav.theme.jsx` in the library) and are
listed in full in the [§3.2 table](#32-the-lookup-table).

For TopNav, the real keys are (non-exhaustive):
`layoutContainer1`, `layoutContainer2`, `topnavWrapper`,
`topnavContent`, `leftMenuContainer`, `centerMenuContainer`,
`rightMenuContainer`, `mobileNavContainer`, `mobileNavOpen`,
`mobileButtonContainer`, `mobileButtonStyle` (a `button` style name; it
replaced the old `mobileButton` class key), `menuOpenIcon`, `menuCloseIcon`, `navitemWrapper`,
`navitemWrapper_level_2`, `navitemWrapper_level_3`, `navitem`,
`navitemActive`, `navIcon`, `navIconActive`, `navitemContent`,
`navitemName`, `navitemName_level_2`, `navitemName_level_3`,
`navitemDescription`, `navitemDescription_level_2`,
`navitemDescription_level_3`, `indicatorIconWrapper`,
`indicatorIcon`, `indicatorIconOpen`, `subMenuWrapper`,
`subMenuWrapper2`, `subMenuWrapper_level_2`,
`subMenuWrapper2_level_2`, `subMenuItemsWrapper`,
`subMenuItemsWrapperParent`, `subMenuParentWrapper`,
`subMenuParentContent`, `subMenuParentName`, `subMenuParentDesc`,
`subMenuParentLink`.

For SideNav: `layoutContainer1`, `layoutContainer2`, `logoWrapper`,
`sidenavWrapper`, `menuItemWrapper`, `menuItemWrapper_level_1..4`,
`navitemSide`, `navitemSideActive`, `menuIconSide`,
`menuIconSideActive`, `forcedIcon`, `forcedIcon_level_1..4`,
`itemsWrapper`, `navItemContent`, `navItemContent_level_1..4`,
`indicatorIcon`, `indicatorIconOpen`, `indicatorIconWrapper`,
`subMenuWrapper_1..3`, `subMenuOuterWrapper`, `subMenuParentWrapper`,
`subMenuTitle`, `bottomMenuWrapper`, `sectionDivider`,
`sectionHeading`, plus a few mobile-toggle topnav-ish keys
(`topnavWrapper`, `topnavContent`, `topnavMenu`,
`topmenuRightNavContainer`, `topnavMobileContainer`).

**Lesson:** for every primitive, *open the .theme file first* and
copy its key set as your work target. Don't invent keys from the
mockup's div structure — match the codebase's contract exactly.
The top-level keys are **`topnav`** and **`sidenav`**, all lowercase:
`topNav` / `TopNav` / `sideNav` / `SideNav` are read by nothing (through
the connector, `theme_check` names them and `theme_publish` refuses
them, §9.1). Which nav shows, and the widgets in it, are set on
`layout.options` (§3.1.59).

#### 3.1.1 What the nav keys don't tell you

**SideNav: how an item renders.**

```html
<div class="subMenuParentWrapper">
  <div class="navitemSide | navitemSideActive">             <!-- _level_2.._4 variants for deeper items -->
    <div class="menuItemWrapper">                            <!-- or menuItemWrapper_level_N -->
      <div class="navItemRow">
        <svg class="menuIconSide | menuIconSideActive"/>     <!-- the item's icon, if any -->
        <a class="navItemContent navItemContent_level_N">Name</a>
        <div class="indicatorWrapper"><svg class="indicatorIconWrapper"/></div>  <!-- only with children -->
      </div>
      <div class="subMenuOuterWrapper">
        <div class="subMenuWrapper_1"> ...child items... </div>   <!-- _2, _3 for deeper menus -->
      </div>
    </div>
  </div>
</div>
```

- `navitemSide` sits on the item **and its children**, so a background on it paints the whole open group. To
  style just the item's own row, target it from there as the library does (`[&>div>div:first-child]:bg-…`), or
  put the row's look on `navItemRow` and keep `navitemSide` for text color and font.
- **Set the level-2 keys** (`navitemSide_level_2`, `navitemSideActive_level_2`, and deeper as the menu goes):
  they outrank `navitemSide` for nested items, so leaving them out leaves nested items in the default look.
- `layoutContainer1` is the space the rail takes beside the content (`lg:pl-64`); `layoutContainer2` the rail's
  position (`fixed inset-y-0 left-0 w-64 max-lg:hidden`); `sidenavWrapper` the rail itself.
- `forcedIcon` / `forcedIcon_level_N` take an icon **name** to show on every item that has none (an icon-only
  rail); `indicatorIcon` / `indicatorIconOpen` take icon names for a closed and an open parent (`ChevronRight`,
  `ChevronDown`); `indicatorIconWrapper` / `indicatorWrapper` size and color it.
- `subMenuActivate`: `"onClick"` (the default) or `"onHover"`, what opens a parent.
- `mobileBar` / `mobileBarMenu` is the bar shown instead of the rail on small screens; `mobileDrawer`,
  `mobileBackdrop`, `mobileDrawerPanel`, `mobileCloseWrapper` the opened mobile menu; `menuOpenIcon` /
  `menuCloseIcon` icon names for its button.
- The library has more `sidenav` styles (`admin`, `icon rail`); they stay and are chosen by name.

**TopNav.**

- `navitem` / `navitemActive` style an item **at every level**: keep them free of level-1-only looks, or set the
  dropdown look on `navitemName_level_2`.
- `subMenuWrapper` / `subMenuWrapper2` are the level-1 dropdown's position, then its panel (fill, border,
  radius, shadow); `subMenuWrapper_level_2` / `subMenuWrapper2_level_2` the flyout from a level-2 item.
- `centerMenuContainer`'s breakpoint (`hidden lg:flex`) decides when the menu collapses; `mobileNavOpen` (default
  `md:hidden`) is the opened mobile menu's breakpoint: match the two.
- `options.maxDepth` is how many levels of dropdown show (2 = one dropdown and one flyout).

**The buttons the navs use are `button` named styles.** `mobileButtonStyle` (both navs; default `navMobile`),
the theme toggle (`themeToggle`) and the "⋯" menu (`menuTrigger`) are styles in `button.styles`: restyle them by
name, or the default look shows in the brand's nav. **The `navMobile` style must hide itself on wide screens**
(`lg:hidden`, or the breakpoint `mobileNavOpen` uses); a `navMobile` rewritten without it shows the menu button
beside the TopNav on the desktop too.

```json
{ "name": "navMobile", "button": "inline-flex items-center justify-center w-10 h-10 rounded-[6px] text-white hover:bg-white/10 lg:hidden" }
```

**The logo and the user menu.**

- `logo` sits in either nav. Set `title`, `titleWrapper`, `logoWrapper`, and `img` with `imgClass`. The default
  title is "Admin" in the library's face, so set `title` and `titleWrapper` even with an image. Without an image,
  set `logoAltImg` to `"hidden"`, or the library's own mark shows next to your title. Through the connector,
  `img` is a draft file such as `"./images/logo.svg"` (`file_copy` it from the design system); PNG, JPG, WebP or
  a plain SVG all work, since the logo is drawn with `<img>`.
  The site's name can also be set without a theme change: `site_set_name { name, logo_link? }` writes the logo
  title on the site's pages patterns (Pattern Editor → Theme → logo → title) and the site's `site_name`; CLI
  `dms site set-name "<name>" [--logo-link /crumb]`.

  ```json
  "logo": {
    "img": "./images/harbor-logo.png", "imgClass": "h-8 w-auto",
    "title": "Harbor Health",
    "titleWrapper": "font-['Harbor_Serif',Georgia,serif] text-[20px] text-[#0b3d5c]",
    "logoWrapper": "flex w-full items-center gap-3 h-16 px-5", "linkPath": "/"
  }
  ```

- `pages.userMenu` styles the `UserMenu` widget: `userMenuContainer`, `userMenuWrapper`, `avatarWrapper`,
  `avatar`, `avatarIcon`, `infoWrapper`, `emailText`, `groupText`, `loginWrapper`, `loginLink`, `loginText`,
  `loginIcon`. Signed out, the login link shows; check both states.

**Check it** (in the preview or a local site), with a menu that has a parent and children: the rail or bar wears
the brand; the current page is active at level 1 **and** at level 2 under an open parent; the indicator turns
when the parent opens; the TopNav dropdown panel is the brand's; at a phone width the menu button and the
opened menu are the brand's; the logo shows the site's name, not "Admin".

### 3.1.4 Exposing named text styles to Lexical authors

The brand may declare 12–18 text tokens, but a Lexical author's
*native* vocabulary is much narrower: paragraph, headings 1–6,
quote, code, list, bold, italic. Bridging this gap matters because
all the rich brand styles are useless if authors can't reach them
in the editor.

The DMS codebase now ships **the full Approach B implementation**
described below: a `StyledParagraphNode` plus a slash-menu
auto-generation step that lists every brand textSettings key as a
`/Style: <key>` option. Themes opt in by populating
`textSettings.styles[0]` with their named tokens; they get author
access for free. Themes can further filter the menu by listing
which keys should appear (see Approach B steps below).

There are three working approaches; the right move is usually a
combination. **Approach B is the recommended default for new
themes**; A is the necessary first step (heading mapping); C is
the historical lighter-weight alternative.

#### Approach A — Stretch `h1..h6` across your display ladder (easiest)

`getLexicalTheme()` backfills `heading_h1..h6` from
`textSettings.h1..h6` when the lexical theme doesn't define them
explicitly, AND the codebase's slash menu already offers
"Heading 1..4" out of the box. So:

1. Map `textSettings.h1..h6` to your display tokens (1 = biggest,
   6 = smallest), e.g. for Tessera:
   ```js
   textSettings.styles[0] = {
     ...allTokens,
     h1: T.displayHero,   //  76px — page hero only
     h2: T.displayXL,     //  48
     h3: T.displayLG,     //  36
     h4: T.displayMD,     //  28
     h5: T.displaySM,     //  22
     h6: T.displayXS,     //  18
   }
   ```
2. Mirror those into `lexical.styles[0].heading_h1..h6` so the
   token strings win in the merge (textSettings is only a
   backfill — see §3.1.5 for the merge gotcha).
3. **Lift the codebase slash menu's heading range** to 1–6 if
   you want authors to reach h5/h6 via `/heading 5`:
   ```diff
   // the library's lexical ComponentPickerPlugin (the slash menu)
   - ...([1, 2, 3, 4] as const).map(
   + ...([1, 2, 3, 4, 5, 6] as const).map(
   ```
   This is one line in the codebase (theme-neutral; every brand
   benefits).

After this, an author types `/heading 1` and gets your 76px
display moment; `/heading 6` gets your 18px small display title.
That alone covers the brand's six display sizes with **zero new
Lexical nodes**.

What this does NOT cover: the prose ladder (`proseLG`/`proseSM`/
`proseXS`), the display italic ladder (`displayItalicHero`/`LG`/
`SM`), and the meta ladder (`metaMD`/`metaSM`/`metaXS`). Those
need Approach B or C.

#### Approach B — `/Style:` slash auto-menu (the shipped path)

The codebase implements this end-to-end. Every key in the active
theme's `textSettings.styles[0]` automatically becomes a
`/Style: <key>` option in Lexical's slash menu. Selecting one
converts the current paragraph to a `StyledParagraphNode` carrying
that key; at render time the node resolves the key to its Tailwind
class string via the brand's textSettings.

**The four moving parts:**

| Library piece (lexical editor) | Role |
|---|---|
| `StyledParagraphNode` (editor node) | Subclass of `ParagraphNode` with `__styleKey: string`. Reads className from `editor._config.theme.brandTextStyles[styleKey]` at createDOM/updateDOM. Serialises as `{ type: 'styled-paragraph', styleKey: '<key>' }`. |
| `PlaygroundNodes` (node list) | Registers the node so the editor knows about it. |
| the editor entry | Mirrors the active theme's `textSettings.styles[0]` onto `nestedLexicalTheme.brandTextStyles` and the slash allow-list onto `brandTextStyleSlashKeys`. |
| `ComponentPickerPlugin` (slash menu) | `buildStyleOptions(editor)` reads `editor._config.theme.brandTextStyles` and emits one `Style: <key>` option per key (optionally filtered by `brandTextStyleSlashKeys`). |

**Theme side: what you need to ship.**

1. **Brand tokens on textSettings.styles[0]** — the 12–18 named
   tokens (e.g. `displayHero`, `proseLG`, `metaSM`) as full
   Tailwind class strings. See §3.1.6.
2. **An optional slash allow-list** — `textSettings.options.slashKeys`.
   Without it, *every* textSettings key (including the generic
   `textXS`..`text8XL` ladder) shows up in the slash menu, which
   is noisy. With it, only the listed keys appear:
   ```js
   textSettings: {
     options: {
       activeStyle: 0,
       slashKeys: [
         'displayHero','displayXL','displayLG','displayMD','displaySM','displayXS',
         'displayItalicHero','displayItalicLG','displayItalicMD','displayItalicSM',
         'proseLG','prose','proseSM','proseXS',
         'metaMD','metaSM','metaXS',
       ],
     },
     styles: [{ /* … the 17 tokens here … */ }],
   }
   ```

**Author UX in the editor.** Type `/` to open the slash menu, then
`Style` or any token name (e.g. `prose` or `metaSM`) — fuzzy
search across both the title and keywords. Pick the option; the
current block becomes a `StyledParagraphNode` rendering at the
brand's chosen treatment. The chosen key persists in the
section's lexical state JSON, so reopening the editor shows the
same selection.

**Seed-script side: a `styled()` helper** mirrors what the editor
produces so seeded content can use named tokens too. From the Tessera
page seed script (`seed-tessera-pages.mjs`, no longer kept):
```js
const styled = (styleKey, ...kids) => ({
  type: 'styled-paragraph', version: 1, direction: null, format: '',
  indent: 0, textFormat: 0, textStyle: '',
  styleKey,
  children: kids.flat(),
});
```
Use it alongside `para()`, `head()`, `quote()`:
```js
lexical([
  styled('metaSM', text('TESSERA · v0.1 PREVIEW')),
  head('h1', 'The shape of your data is the shape of your site.'),  // → displayHero
  styled('proseLG', text('One typed row that can be a page, a section, …')),
  styled('metaSM', text('Open-source. Self-host or use the hosted service.')),
])
```

**Backwards compatibility.** Themes that don't populate
`brandTextStyles` get no `/Style:` options (the menu falls back to
the existing slash entries — `/heading 1`, `/paragraph`, `/quote`,
etc.). Existing Lexical sections that don't use
`styled-paragraph` continue to round-trip unchanged. The node
itself is registered in PlaygroundNodes for every editor; themes
opt in by populating textSettings.

#### Approach C — Custom keyword routes (lightest)

The simplest patch for the most common non-heading tokens: hand-
register a small set of ComponentPickerOptions that target
*existing* Lexical nodes with brand class names. Tessera-style:

| Slash | Behaviour |
|---|---|
| `/lede` | Paragraph with className `proseLG` |
| `/caption` | Paragraph with className `proseXS ink-graphite` |
| `/eyebrow` | Paragraph with className `metaXS upper ink-fog` |
| `/pull-quote` | Already covered by `/quote` → maps to `displayItalicMD` |

This costs ~30 lines in ComponentPickerPlugin and avoids the
custom node type. It's not extensible (every new style needs a
codebase edit) but it's the right v0.x trade.

#### Inline modifiers (italic-on-prose, ink colour, tabular)

Lexical's `TextFormat` is bitmask-based (bold=1, italic=2, …) and
not extensible without a custom `TextNode` subclass. Author access
to the brand's inline modifier axes (`ink-graphite`, `tabular`,
`case-normal`) currently requires either:

- A custom inline `TextStyleNode` with a `className` attribute, OR
- A FloatingTextFormatToolbar entry that wraps the selection in a
  `<span class="ink-graphite">…</span>` via a Lexical mark.

Both are bigger lifts than the block-level approaches above. For
v1, accept that ink colour and tabular numerals are author-
inaccessible inside Lexical — they're applied automatically by
the token (e.g. `metaMD` ships tabular-nums by default) or
authored at the Card-cell level where the `valueFontStyle`
dropdown gives full token access.

#### Recommended sequence for any new theme

1. **Phase 1** (mandatory): Map `h1..h6` to your display ladder
   (Approach A). Verify with `/heading 1` rendering at the brand's
   biggest title.
2. **Phase 2** (recommended): Lift the codebase slash menu's
   heading range to 1–6 so authors can reach the full ladder.
3. **Phase 3** (when authors ask for it): Add the `/lede` /
   `/caption` / `/eyebrow` custom routes (Approach C) for the
   most-used non-heading tokens.
4. **Phase 4** (only if author demand sustains): Build the full
   `StyledParagraphNode` + auto-generated submenu (Approach B)
   so every textSettings key is reachable.

Skipping Phase 1 means your hero title can never be 76px through
Lexical; it'll cap at whatever h1 the codebase default sets.
Skipping later phases is fine — the brand's voice degrades
gracefully through the default headings.

### 3.1.45 Other Lexical knobs the theme controls

Beyond the textSettings tokens that drive `/Style:` slash options,
the theme also controls four other Lexical surfaces. Every brand
should audit these because the codebase defaults are generic.

#### `theme.button.styles` — the inline button vocabulary

The `/Button` slash command opens a dialog whose **style dropdown
is auto-generated from `theme.button.styles[].name`**. Whatever
named variants the brand ships there become the author-pickable
button styles. The rendered `ButtonNode` then renders via
`UI.Button activeStyle={name}` — so the brand's button skin
(`text-`, `bg-`, `border-`, `hover:`, `focus-visible:` classes
already declared in `theme.button.styles[N].button`) is what shows
up in the editor and on the live page.

For Tessera that gives authors `default | plain | active | danger`
in the dropdown — the same four button looks every other surface
of the site renders. No per-Lexical-button styling needed.

**Legacy compatibility.** Stored ButtonNode `__style` strings from
the pre-theme-integration era (`'primary' | 'secondary' | 'primarySmall' | …`)
auto-fall-back to `theme.button.styles[0].name` with a one-time
deduped console warning. Existing content keeps rendering; the
warning surfaces the migration path in devtools.

#### `theme.modal.{panel,header,title,body,closeButtonStyle}` — dialog chrome

Every Lexical plugin dialog (`/Image`, `/Table`, `/Layout`,
`/Button`, etc.) renders inside `UI.Modal` via the
`useModal` hook. `UI.Modal` reads `panel`, `backdrop`, `overlay`,
`scroller` and `positioner` from the active `modal` style. The shared
`useModal` hook also wraps content with a header that reads `header`,
`title` and `body`, and draws its close button as the **button style**
named by `closeButtonStyle` (default `lexModalClose`). So a brand that
ships those keys gets fully-themed plugin dialogs across the editor; a
brand that doesn't still gets a usable header with generic chrome.

Minimum brand modal keys for a coherent editor:
```js
// theme.modal — options/styles (it has named styles: wide, large, settings, aboveMenu, …)
modal: {
  options: { activeStyle: 0 },
  styles: [{
    name: 'default',
    backdrop:   `fixed inset-0 bg-[${c.slate}]/40`,
    panel:      `relative bg-[${c.parchment}] border border-[${c.groutLight}] shadow-[…] rounded-none p-6 max-w-lg w-full max-h-[90vh] overflow-y-auto`,
    header:     `flex items-center justify-between mb-4 pb-4 border-b border-[${c.groutLight}]`,
    title:      `${FONT_DISPLAY} text-xl font-medium text-[${c.slate}]`,
    body:       ``,
    closeButtonStyle: 'lexModalClose',   // a theme.button style NAME — restyle that style for the close button
  }],
}
```

(Older guidance had `modal` as a flat object with `wrapper` and `closeButton` class keys. Neither is read now:
`closeButton` classes were lifted into the `lexModalClose` button style.)

#### `theme.lexical.layoutTemplates` — column layout presets

The `/Columns` slash command shows a dropdown of column-layout
templates. The codebase ships 6 generic Tailwind presets
(`grid-cols-2`, `[1fr_3fr]`, etc.). Themes can replace them with
brand-appropriate templates via `theme.lexical.layoutTemplates`:

```js
// inside the theme's lexical export
layoutTemplates: [
  { label: '2 buttons side-by-side', value: 'grid-cols-1 md:grid-cols-[max-content_max-content_1fr]', count: 3 },
  { label: '2 columns (equal)',     value: 'grid-cols-1 md:grid-cols-2',            count: 2 },
  { label: '2 columns (1/3 + 2/3)', value: 'grid-cols-1 md:grid-cols-[1fr_2fr]',    count: 2 },
  { label: '2 columns (2/3 + 1/3)', value: 'grid-cols-1 md:grid-cols-[2fr_1fr]',    count: 2 },
  { label: '3 columns (equal)',     value: 'grid-cols-1 md:grid-cols-3',            count: 3 },
  { label: '4 columns (equal)',     value: 'grid-cols-1 md:grid-cols-2 lg:grid-cols-4', count: 4 },
],
```

The `value` is the Tailwind classes applied to the layout
container. The brand-specific `2 buttons side-by-side` template
above (two content-width columns + a filler) is what Tessera's
marketing hero uses for its CTA row — the side-by-side buttons
sit tight to one another rather than 50/50-split across the row.

The `count` field tells the InsertLayoutPlugin how many
LayoutItems to create when the user picks that template.

Themes that don't declare `layoutTemplates` fall back to the
codebase's hardcoded 6 presets.

#### `theme.lexical.layoutContainer` + `layoutItem`

The codebase default `layoutItem` ships `px-2 py-4` — 32 px of
vertical padding INSIDE each column. That's appropriate for a
documentation grid where columns hold prose blocks; it's terrible
for a tight side-by-side CTA row where it adds a thick vertical
band of empty space.

Brands should override both:
```js
// inside theme.lexical.styles[0]
layoutContainer: 'grid gap-3 mt-2',           // smaller gap, small top margin
layoutItem:      'min-w-0 max-w-full',         // drop the default px-2 py-4
layoutItemEditable: `border border-dashed border-[${c.groutLight}]`,  // edit-mode dashed outline in brand color
```

`mt-2` (8 px) on the container is small enough that the layout
sits close to the paragraph above without crashing into it; the
codebase default has no `mt` at all, which combined with a
preceding paragraph's `mb-4` (16 px) is fine for prose but feels
detached for a CTA row.

#### Summary — the four Lexical hooks every brand should declare

| Hook | Codebase default | What to ship |
|---|---|---|
| `textSettings.styles[0]` brand tokens + `textSettings.options.slashKeys` | None | 12–18 brand tokens; opt-in slash allow-list (see §3.1.4). |
| `button.styles[].name` | `default Buttons` / `plain` / `active` (3 generic) | Brand's named button variants (Tessera: 4 — `default` / `plain` / `active` / `danger`). |
| `modal.{panel,header,title,body,closeButtonStyle}` | Only the overlay keys are set | All five, plus the `lexModalClose` button style, so every editor dialog gets brand chrome. |
| `lexical.layoutTemplates` + `lexical.layoutItem` + `lexical.layoutContainer` | 6 generic Tailwind presets + heavy `px-2 py-4` item padding | Brand-grid-aligned templates + minimal item padding + sensible container gap. |

### 3.1.5 The Lexical / textSettings trap

**The second failure mode the Tessera pass hit twice.** Lexical
has two quirks that combine to silently swallow your overrides
unless you know about them.

**Quirk 1 — flat keys, not nested.** Lexical's theme uses
underscore-separated flat keys, not nested objects:

```js
// WRONG — Lexical will not see these
lexical: {
  heading: { h1: '…', h2: '…' },
  text:    { bold: '…', italic: '…' },
  list:    { ol: '…', ul: '…' },
}

// RIGHT — what Lexical actually reads
lexical: {
  options: { activeStyle: 0 },
  styles: [{
    name: 'default',
    heading_h1: '…',
    heading_h2: '…',
    text_bold: '…',
    text_italic: '…',
    list_ol: '…',
    list_ul: '…',
    list_listitem: '…',
    list_nested_listitem: 'list-none',
  }],
}
```

The mapping is `nested.path.key → nested_path_key`. The key families
are summarized in the [§3.2 table](#32-the-lookup-table) (Lexical row).

**Quirk 2 — textSettings only backfills missing headings.**
`getLexicalTheme()` merges `textSettings.h1..h6` into
`heading_h1..h6` **only when `lexicalStyles.heading_h1` is
falsy**. The codebase's default `lexicalTheme.styles[0]` already
sets `heading_h1: "font-semibold text-3xl scroll-mt-36 font-display"`.
So unless your brand's `lexical` overlay explicitly sets
`heading_h1..h6`, the default's `font-display` rule wins and the
backfill from `textSettings.h1` never fires.

Three working patterns, pick one:

| Pattern | When |
|---|---|
| **Set `heading_h1..h6` directly in the lexical overlay** (preferred) | You want headings to look the same in Lexical and elsewhere. Most themes. |
| **Set `textSettings.h1..h6` AND leave `lexical.heading_*` undefined in your overlay** | You want one source of truth for heading styles AND you're willing to take the codebase default's lexical headings as `null` (you'd need to actively unset them — non-trivial since the merge layers your overlay on top). |
| **Both** — set them in lexical AND in textSettings, with matching strings | Belt-and-braces. The lexical entry wins; the textSettings entry is a fallback for other components (Card, Header) that read `textSettings.h1` directly. |

### 3.1.55 The "make the default look right" rule

When a brand author opens the section-groups pane and adds a new
band, they pick **one configuration**. They should not have to flip
five toggles to make that band look like the rest of the brand.
Translate this in two ways:

1. **Override the codebase defaults so the most common case ships
   correct.** Anything authors will hit on every new group — page
   width, section padding, edit-mode chrome colour, the "add
   section" button — should ship with the brand's intended value
   in `styles[0]`. Don't expect authors to discover and override.
2. **Treat named variants as the rare cases.** A second LayoutGroup
   style for a limestone band, a `full_width: 'show'` flag for a
   genuinely full-bleed section — these are the *exceptions*. The
   default is what the author starts with on every group; the
   variants are for the few that need to break the rhythm.

**The single most common trap:** `pages.sectionArray.styles[0].layouts.centered`
defaults to `max-w-[1020px] mx-auto`. Almost every brand's
LayoutGroup wrapper has a wider max-width (Tessera's is 1280px;
TransportNY's is 1480px), so the codebase default ends up showing
content as a narrow centered column inside an oversized parchment
box. Reading is "left-aligned in a thin column" rather than
"filling the surface."

**There are *two* swaps to make**, both easy to miss:

1. **The max-width** — bump from 1020 to your brand's data
   container (typically 1280 or 1480).
2. **`mx-auto` → `mr-auto`** — for any product theme with a
   persistent SideNav, the codebase's `mx-auto` centres content
   between the SideNav and the right viewport edge, which drifts
   content away from the SideNav on wide monitors. Switch to
   `mr-auto` so the sectionArray hugs the SideNav with the
   LayoutGroup's `px-8` padding for breathing room. Only the
   `auth` LayoutGroup keeps `mx-auto` (sign-in forms are the one
   intentional centred surface).

Apply the same `mr-auto` to every product LayoutGroup's
`wrapper2` while you're at it (see the design skill §7.3.1's
wrapper-class reference table) — they all share the centering
reflex.

**A theme whose layouts may have no side nav** (a public site with a top nav only, or a theme a
connector agent writes) adds `in-data-[dms-sidenav=none]:ml-auto` beside `mr-auto`, in
`layouts.centered` and every product band's `wrapper2`: `mr-auto in-data-[dms-sidenav=none]:ml-auto
max-w-[<cap>]`. The Layout marks its root `data-dms-sidenav="shown|none"`, so the band hugs the side
nav when there is one and centres when there isn't (`mr-auto` alone leaves an empty strip on the right
of a top-nav-only page). The connector's design starter (`design-system/layouts.html`) writes it so.
New sites also draw header (`top`) bands directly under the top nav: `layout.options.headerPosition:
"below_nav"`, the library default, which a theme's `layout.options` keep unless they name another.

The fix is a two-line theme override:

```js
// tessera-theme.js — under pagesTheme
sectionArray: {
  options: { activeStyle: 0 },
  styles: [{
    name: 'default',
    layouts: {
      centered: 'max-w-[1280px] mr-auto',   // brand cap + left-align (NOT mx-auto)
      fullwidth: '',                          // rare full-bleed bands only
    },
  }],
},
```

##### Switching to a 12-column grid (and the `_replace` merge trick)

The codebase default sectionArray uses a 6-column grid with sizes
keyed `"1/3" | "1/2" | "2/3" | "1"`. For brands that want
finer-grained section widths (Tessera uses a 12-col grid so
authors can place a hero at 7/12 ≈ 58% or 8/12 ≈ 67%), the
override needs to swap **both** the grid container's
`grid-cols-N` class **and** the entire `sizes` map. There's a
gotcha:

`mergeTheme` deep-merges `styles[0]` keys, so if you provide a
new `sizes` map with `"1"`..`"12"`, the codebase's old `"1/3"` /
`"1/2"` / `"2/3"` keys leak through and — worse — your `"1"` key
overwrites the codebase's `"1"` which used to mean *full width
in a 6-col grid* (now it means *1/12 of width* — and every
section that has no explicit size defaults to `"1"`, so the
entire page shrinks).

The fix is the `_replace` mechanism on `mergeComponentStyles`.
Listing a key in `_replace` tells the merge to **swap the key
wholesale from the override** rather than deep-merging it:

```js
// tessera-theme.js — pagesTheme.sectionArray
sectionArray: {
  options: { activeStyle: 0 },
  styles: [{
    name: 'default',
    _replace: ['sizes'],                    // ← critical: replace sizes wholesale
    container: 'w-full grid grid-cols-12 gap-0',  // matches the new grid width; gap-0, §3.1.58
    gridSize: 12,
    sizes: {
      "1":  { className: 'col-span-12 md:col-span-1',  iconSize: 8.3 },
      "2":  { className: 'col-span-12 md:col-span-2',  iconSize: 16.7 },
      // … through "12" …
      "12": { className: 'col-span-12 md:col-span-12', iconSize: 100 },
    },
    layouts: { centered: 'max-w-[1280px] mr-auto', fullwidth: '' },
  }],
},
```

`_replace` lives at the same level as the keys it controls. The
merger looks at `_replace` and removes the listed keys from
deep-merge, copying the override's version verbatim. Without
`_replace`, the merged `sizes` map contains both old and new keys
side by side.

**Then update the seed**: every section without an explicit width
needs `size: "12"` (full width in the new 12-col grid). The
seed-loop default makes this safe:
```js
payload.size = s.size || '12';
```
Set `size: "8"` (or "7", "9", whatever matches the design) on
specific narrower sections like the marketing hero.

##### `defaultSize` — what the editor's "+ Add" button creates

There's a second hardcoded `"1"` to override: the section-array
renderer's fallback for sections with no explicit `size` field.
This bites when an author clicks "+ Add section" in the editor —
the new section appears at the legacy `"1"` (which under a 12-col
grid means 1/12 = ~8% width) instead of full-width.

Themes set their own default via `theme.defaultSize`. The
codebase reads it with a "1" fallback so existing themes are
unaffected:
```js
const defaultSize = theme?.defaultSize || "1";
const size = v?.size || defaultSize;
```

For a 12-col grid theme like Tessera, declare `defaultSize: '12'`
in the sectionArray override:
```js
sectionArray: {
  options: { activeStyle: 0 },
  styles: [{
    name: 'default',
    _replace: ['sizes'],
    container: 'w-full grid grid-cols-12 gap-0',
    gridSize: 12,
    defaultSize: '12',  // ← new sections start full-width
    sizes: { "1": …, "2": …, …, "12": … },
    layouts: { centered: 'max-w-[1280px] mr-auto', fullwidth: '' },
  }],
},
```

This is the right pair: the seed script defaults sections to
`size: "12"` *and* the editor creates new sections at `size:
defaultSize` (also `"12"` for tessera). Authors never see a
broken-width new section, never have to remember to set a size
manually.

While you're in there, re-skin the edit-mode chrome
(`sectionEditHover`, `sectionEditing`, `addSectionIcon`,
`addSectionText`) and the section border palette (`border.full`,
`border.openLeft`, etc.) — those default to blue/orange and stick
out badly against any brand that isn't catalyst.

**Other defaults to audit at the same time:**

| Key | Codebase default | Why audit |
|---|---|---|
| `pages.sectionArray.styles[0].layouts.centered` | `max-w-[1020px] mx-auto` | Almost always too narrow for the brand grid. |
| `pages.sectionArray.styles[0].sectionPadding` | `p-4` | Brand spacing scales may need `p-6` / `p-8`. |
| `pages.sectionArray.styles[0].border.full` | `border-[#E0EBF0] rounded-lg` | Hardcoded blue-gray + 8px radius — fights any brand that's square-cornered. |
| `pages.sectionArray.styles[0].sectionEditHover` | blue-900 border | Edit-mode chrome inherits brand identity too. |
| `pages.sectionArray.styles[0].addSectionIcon` / `addSectionText` | blue-900 bg, white text | Same. |
| `layoutGroup.styles[0]` (the `content` variant) | shadow + rounded-lg + p-4 | If your brand is square-cornered or flat, the default LayoutGroup is the most common surface — set it right. |

The principle generalises: **for every primitive's `styles[0]`,
ask "does this look right out of the box?" Don't leave a key
inherited from the codebase default unless you've verified it
matches your brand.**

### 3.1.56 Edit-mode chrome — the load-bearing structure for hover + add-section

`pages.sectionArray.styles[0]` carries eleven keys that together make
editing a page feel discoverable: hovering a section paints a dashed
outline, the section being edited paints a solid outline, deep-linked
sections flash highlight, and an "Add" pill appears between sections
on hover so authors can insert a new band. **Every theme overlay must
re-skin all eleven** — overriding only a subset, or substituting
non-overlay-shaped classes, silently breaks the UX.

Source: the page pattern's `sectionArray` component and its theme (`pages.sectionArray`). Keys of
its default style: `wrapper`, `gridOverlay`, `container`, `gridSize`, `layouts`, `sectionEditWrapper`,
`sectionEditHover`, `sectionEditing`, `sectionHighlight`, `sectionViewWrapper`, `sectionPadding`,
`defaultPaddingStep`, `gridviewGrid`, `gridviewItem`, `defaultOffset`, `addSectionButton`, `spacer`,
`addSectionIconWrapper`, `addSectionIcon`, `addSectionTextWrapper`, `addSectionText`,
`addSectionEndWrapper`, `addSectionEndButton`, `sizes`, `rowspans`, `border`, `borderSides`,
`radiusCorners`, `borderWidths`, `borderColors`, `backgrounds`, `paddings`.

#### How the structure actually renders

Each section in edit mode renders as:

```jsx
<div className={theme?.sectionEditWrapper /* "relative group" */}>
  <div className={theme?.sectionEditHover  /* absolute inset-0 overlay */} />
  {/* hover-only: Add Section button just above each section */}
  <div className={theme?.addSectionButton /* "hidden group-hover:flex absolute -top-5" */}>
    <div className={theme?.spacer}/>
    <div className={theme?.addSectionIconWrapper /* "group/icon" */}>
      <Icon icon="Plus" className={theme?.addSectionIcon /* class string */} />
      <div className={theme?.addSectionTextWrapper}>
        <div className={theme?.addSectionText}>Add</div>
      </div>
    </div>
    <div className={theme?.spacer}/>
  </div>
  <SectionEditOrView … />
</div>
```

Two structural rules that are *not* obvious from reading the theme keys:

1. **`sectionEditWrapper` must include the `group` class** (alongside
   `relative`). Every `group-hover:*` utility on the overlay and the
   add-section button depends on it. Drop `group` → no hover effect
   anywhere. Same for `sectionViewWrapper` in view mode.
2. **`sectionEditHover` / `sectionEditing` / `sectionHighlight` are
   absolutely-positioned full-bleed overlay divs**, not classes on the
   section itself. They MUST start with `absolute inset-0 …`
   (plus `pointer-events-none z-10` so they don't block clicks).
   Without absolute positioning the div has zero size and the styling
   never paints anywhere — the most common failure mode.

#### The icon-then-text expansion on Add

The Add button uses a nested `group/icon` so the pill grows from "+"
into "Add" on its own hover, separately from the section group:

```
addSectionIconWrapper    flex items-center group/icon
  ├─ addSectionIcon      size-6 ... group-hover/icon:hidden       ← swaps out
  └─ addSectionTextWrapper  hidden group-hover/icon:flex          ← swaps in
       └─ addSectionText  px-2.5 py-1 ... rounded-full
```

Two things to remember:

- **`addSectionIcon` is a className string**, not an icon name. The
  Icon name `"Plus"` is hardcoded in the JSX. Setting
  `addSectionIcon: "Plus"` makes the icon's className be the literal
  string `"Plus"` (invalid Tailwind) — the icon renders unstyled and
  invisible. The key takes Tailwind classes like
  `size-6 p-1.5 text-white bg-[#brand] rounded-full group-hover/icon:hidden`.
- **There is no `addSectionIconClass` key.** It looks like there
  should be one (mirroring the `Icon className` prop pattern used
  elsewhere), but the source reads `addSectionIcon` directly as the
  className. Inventing `addSectionIconClass` silently no-ops.

#### `rowspans` shape — flat strings vs `{className}` objects

The codebase reads `theme?.rowspans?.["1"]?.className`, so rowspans
must be a map of objects, not a map of strings:

```js
// WRONG — silently no-ops, sections never span rows
rowspans: {
  "1": "row-span-1",
  "2": "row-span-2",
}

// RIGHT
rowspans: {
  "1": { className: "" },
  "2": { className: "md:row-span-2" },
  "3": { className: "md:row-span-3" },
  // … through 8
}
```

`sizes` uses the same `{ className, iconSize }` shape — straightforward
to get right because the existing v1 themes show that pattern. The
trap is rowspans, which a quick scan can read as "just a list of row-
span utilities."

#### The eleven keys, brand-fit

Drop these into `pages.sectionArray.styles[0]` and re-skin the
literal classes to your brand. The structural classes (`absolute
inset-0`, `pointer-events-none z-10`, `relative group`,
`hidden group-hover:flex absolute -top-5`, `group/icon`,
`group-hover/icon:hidden`, `group-hover/icon:flex`) are
load-bearing — keep them.

```js
// Brand-fit template (TransportNY shown — swap the colours)
sectionEditWrapper: "relative group",
sectionViewWrapper: "relative group",

sectionEditHover:   "absolute inset-0 border-2 border-transparent group-hover:border-[#FACC15] border-dashed pointer-events-none z-10 rounded-[8px] transition-colors",
sectionEditing:     "absolute inset-0 border-2 border-[#FACC15] border-dashed pointer-events-none z-10 rounded-[8px]",
sectionHighlight:   "absolute inset-0 border-2 border-[#EAAD43] border-dashed pointer-events-none z-10 rounded-[8px]",

addSectionButton:      "cursor-pointer flex items-center w-full -ml-4 my-2 hidden group-hover:flex absolute -top-5 z-20",
spacer:                "flex-1",
addSectionIconWrapper: "flex items-center group/icon cursor-pointer",
addSectionIcon:        "size-6 p-1.5 text-white bg-[#1F3F8F] rounded-full group-hover/icon:hidden",
addSectionTextWrapper: "hidden group-hover/icon:flex items-center",
addSectionText:        "px-2.5 py-1 text-white text-[12px] font-display uppercase tracking-wide bg-[#1F3F8F] rounded-full",
```

#### Verification — what to click in the live editor

Open a page with the theme applied and put it in edit mode:

1. **Hover any section.** A dashed brand-coloured outline should
   appear over the section (`sectionEditHover` firing on group-hover).
   If nothing appears: either the wrapper lost its `group`, or your
   `sectionEditHover` is missing `absolute inset-0`.
2. **Hover the area just above a section.** An "Add" pill should
   fade in just above (`addSectionButton` group-hover:flex). If the
   pill never shows: same wrapper-`group` issue, or your
   `addSectionButton` is missing `hidden group-hover:flex absolute -top-5`.
3. **Hover the "+" pill itself.** It should expand into an "Add" text
   pill (`addSectionIcon` swaps out, `addSectionTextWrapper` swaps
   in via the nested `group/icon`). If it doesn't: your
   `addSectionIconWrapper` is missing `group/icon`, or you've
   overridden `addSectionIcon` with something that lacks
   `group-hover/icon:hidden`.
4. **Click "+" to insert.** The section editor opens (this is
   `addSectionButton`'s `onClick` wiring, not theme — but it confirms
   the pill is interactive and not blocked by the overlay).
5. **Click into a section to edit it.** The section's overlay should
   switch from dashed-hover to dashed-solid (`sectionEditing`).
6. **Click a TOC link / deep-link a section.** That section's overlay
   should switch to a static dashed-amber highlight
   (`sectionHighlight`).

Steps 1–3 cover the bug class this section exists to prevent.

### 3.1.6 textSettings — the global type scale

`textSettings` is **not** a primitive; it's a top-level theme key
holding **named text styles** that several components read by name.
Source of truth: the library's textSettings theme (keys in the [§3.2 table](#32-the-lookup-table)).

> ⚠ **A brand with NO `textSettings` block looks fine and is silently
> unauthorable.** Ship one even if the type tokens already live
> somewhere else.
>
> The Card section config's `buildFontStyleOptions` builds the toolbar's
> **Value** and **Header** font-style dropdowns from
> `getComponentTheme(theme, 'textSettings')`. With no such key that
> returns `{}`, so both dropdowns render **empty** — an author cannot
> pick a type token at all, and the only way to set one is to hand-edit
> `element-data`. Meanwhile the *page* still renders correctly, because
> the Card component builds its theme as
> `{ ...textSettings, ...dataCard }` — so tokens parked on `dataCard`
> resolve at render time. Correct output, broken authoring: nothing in
> the UI tells you, and a screenshot pass will never catch it.
>
> The same key also feeds Lexical's `/Style:` slash menu (§3.1.4
> Approach B), so a missing block costs you that too.
>
> **Check it in one line** before trusting any brand's type layer:
> ```bash
> grep -c "textSettings" theme/theme.js   # 0 ⇒ empty dropdowns
> ```
> Found in the wild: the mny theme carried a full 22-key ladder
> (`textXS…text8XL`) on `dataCard` and no `textSettings` at all. The fix
> is purely **additive** — add `textSettings` with the design system's
> named tokens and leave the legacy `dataCard` keys alone; since the two
> key sets don't collide, the merge can only add, so every existing page
> renders byte-identically. Verify with a collision check:
> ```bash
> # must print nothing
> comm -12 <(textSettings keys | sort) <(dataCard keys | sort)
> ```

**What reads textSettings:**

| Consumer | What it reads |
|---|---|
| Lexical (`getLexicalTheme`) | `h1..h6` — backfills `heading_h1..h6` (see Quirk 2 above) |
| `Card` cells (`valueFontStyle` toolbar dropdown) | Every `textXS..text8XL` size key + the semantic aliases (`body`, `bodySmall`, `caption`, `label`) |
| `Header` section | `h1..h6` + `body` |
| Pattern themes (search results, attribution chips, etc.) | The semantic aliases (`label`, `caption`, `bodySmall`) |
| Any column type that renders text | Whatever key it asks for |

**Shape:**

```js
textSettings: {
  options: { activeStyle: 0 },
  styles: [{
    name: 'default',

    // ----- Heading roles -----
    // Used by Lexical (only when lexical.heading_hN is unset) AND Header.
    h1: '<your serif/display class string + size + weight + leading + tracking + color>',
    h2: '…',
    h3: '…',
    h4: '…',
    h5: '…',
    h6: '…',

    // ----- Size + weight scale -----
    // Used by Card's valueFontStyle dropdown — the user picks one of these per
    // column. Each entry must exist or the dropdown shows an empty option.
    textXS: '…',  textXSReg: '…',  textXSBold: '…',
    textSM: '…',  textSMReg: '…',  textSMBold: '…',  textSMSemiBold: '…',
    textBase: '…',  textBaseMedium: '…',  textBaseBold: '…',
    textLG: '…',  textLGReg: '…',  textLGBold: '…',
    textXL: '…',  textXLReg: '…',  textXLSemiBold: '…',  textXLBold: '…',
    text2XL: '…', text2XLReg: '…', text2XLSemiBold: '…', text2XLBold: '…',
    text3XL: '…', text3XLReg: '…', text3XLSemiBold: '…', text3XLBold: '…',
    text4XL: '…', text4XLBold: '…',
    text5XL: '…', text5XLBold: '…',
    text6XL: '…', text7XL: '…', text8XL: '…',

    // ----- Semantic aliases -----
    body:      '<sans, base size, normal weight, brand ink color>',
    bodySmall: '<sans, sm size, normal weight, brand ink color>',
    caption:   '<sans, xs size, secondary ink color>',
    label:     '<sans, sm size, medium weight>',

    // Optional brand-specific keys — show up automatically in
    // valueFontStyle dropdown so authors can use them per-cell.
    designator: '<small caps, wide tracking, secondary ink>',
    pullQuote:  '<display serif, italic, large, hanging>',
  }],
}
```

**Brand tokens use the universal role + size naming pattern.** A
well-balanced theme adds ~12–18 brand-specific tokens beyond the
generic `textXS..text8XL` ladder, named `{role}{Size}[{Variant}]`
where role is `display | displayItalic | prose | meta` and size is
`Hero | XL | LG | MD | SM | XS`. See the design-system skill's
[§7.2.1 "The Type section — every variation must be declared
here, with balance"](./designing-a-dms-design-system.md#721-the-type-section--every-variation-must-be-declared-here-with-balance)
for the full pattern and the "earn-a-token" rule.

Example brand tokens to add alongside the generic ladder (Tessera):

```js
// Display ladder (5 tokens)
displayHero:        `${FONT_DISPLAY} text-[76px] leading-[1.04] tracking-[-0.02em] font-medium`,
displayXL:          `${FONT_DISPLAY} text-5xl  leading-[1.08] tracking-[-0.012em] font-medium`,
displayLG:          `${FONT_DISPLAY} text-4xl  leading-[1.08] tracking-[-0.012em] font-medium`,
displayMD:          `${FONT_DISPLAY} text-[28px] leading-[1.2] tracking-[-0.012em] font-medium`,
displaySM:          `${FONT_DISPLAY} text-[22px] leading-[1.2] tracking-[-0.008em] font-medium`,

// Display italic ladder (3 tokens — only the sizes the brand actually uses italic)
displayItalicHero:  `${FONT_DISPLAY} italic text-[64px] leading-[1.05] tracking-[-0.018em] font-normal`,
displayItalicLG:    `${FONT_DISPLAY} italic text-4xl  leading-[1.18] tracking-[-0.012em] font-normal`,
displayItalicMD:    `${FONT_DISPLAY} italic text-[26px] leading-[1.35] font-normal`,

// Prose ladder (4 tokens)
proseLG:            `${FONT_SANS} text-xl   leading-[1.55] font-normal`,
prose:              `${FONT_SANS} text-base leading-[1.55] font-normal`,
proseSM:            `${FONT_SANS} text-sm   leading-[1.5]  font-normal`,
proseXS:            `${FONT_SANS} text-xs   leading-[1.45] font-normal`,

// Meta ladder (3 tokens)
metaMD:             `${FONT_MONO} text-sm   leading-[1.45] font-normal tabular-nums`,
metaSM:             `${FONT_MONO} text-[11px] leading-[1.4] tracking-[0.06em] uppercase font-normal`,
metaXS:             `${FONT_MONO} text-[10px] leading-[1.4] tracking-[0.08em] uppercase font-normal`,
```

**These do not replace the codebase's generic ladder** — keep
`textXS..text8XL`, `body`, `bodySmall`, `caption`, `label`,
`designator` for backward compatibility with Card cells that
already reference them. The brand tokens are *additions* that show
up alongside in the `valueFontStyle` dropdown.

**Three rules when writing textSettings:**

1. **Every key in the codebase default must exist in your styles[0].**
   The Card toolbar dropdown is populated from `Object.keys(styles[0])`
   — missing keys become missing options. The set above is the
   minimum.
2. **Apply your brand's typeface to the right keys.** Display serifs
   on `h1..h6` and the big sizes (`text4XL`+); brand sans on the
   working sizes (`textXS..text2XL`); brand mono on numeric and
   monospace-natural keys (you can add custom keys like
   `textSMMono`, `text2XLMono` for tabular figures).
3. **For numbers, include `tabular-nums` on the key.** Card cells
   that render numbers (formatFn: 'comma', 'abbreviate', etc.)
   look uniform only if the font has tabular figures *and* the
   class string asks for them.

**Tabular numerals example** — common addition for any theme:

```js
textSMNum:    `${FONT_MONO} text-sm  tabular-nums`,
textBaseNum:  `${FONT_MONO} text-base tabular-nums`,
text2XLNum:   `${FONT_MONO} text-2xl tabular-nums font-medium`,
```

After adding these, the Card column toolbar's `valueFontStyle`
dropdown gains `textSMNum`, `textBaseNum`, `text2XLNum` as
selectable options — authors can pick them per column without
touching code.

**From a connector design system's tokens.** Its type styles are `--text-<name>` tokens in `tokens.js`. Map
them, each written in full (family, size, line height, weight, tracking, color, all literal, §5.1):

| Design style (`--text-...`) | `textSettings` key |
|---|---|
| `display` | `h1` (and a brand `display` key if the hero is bigger than `h1`) |
| `h1`, `h2`, `h3` | `h1`, `h2`, `h3`; then `h4`, `h5`, `h6` stepping down |
| `body` | `body` |
| `small` | `bodySmall` |
| `caption` | `caption` |
| a label voice | `label` |
| each brand style (`eyebrow`, `lede`, `figure`, `metaSM`) | a key of the same name |

```json
"textSettings": {
  "options": { "activeStyle": 0, "slashKeys": ["eyebrow", "lede", "figure", "quote"] },
  "styles": [{
    "name": "default",
    "h1": "font-['Harbor_Serif',Georgia,serif] text-[2.75rem] leading-[1.1] font-semibold text-[#1d2a33]",
    "body": "font-['Harbor_Sans',system-ui,sans-serif] text-[1rem] leading-[1.6] text-[#1d2a33]",
    "eyebrow": "font-['Harbor_Sans',system-ui,sans-serif] text-[0.75rem] leading-[1.4] uppercase tracking-[0.08em] text-[#5b6770]",
    "textLGBold": "font-['Harbor_Sans',system-ui,sans-serif] text-lg font-bold text-[#1d2a33]"
  }]
}
```

Restate the whole size ladder (`textXS` … `text8XL`) in the brand's family and ink, not just the brand keys:
their default values are in the library's faces, and a Card cell an author styles with one shows that face.

**More rich-text looks are named `lexical` styles.** A large `hero` look for a header band's text is one more
style that changes only the keys it gives:

```json
{ "name": "hero",
  "heading_h1": "font-['Harbor_Serif',Georgia,serif] text-[4rem] leading-[1.05] font-semibold text-[#0b3d5c]",
  "paragraph": "text-[1.375rem] leading-[1.5] text-[#33505f] mb-6" }
```

The library already has a `lexical` style named `Dark` (light text for dark bands). Give your own styles other
names, or name one `Dark` to restyle it in the brand's colors. Keep your styles' order fixed once pages use them:
a section stores its style. Also set the `lexical` keys the design's type page shows: `editorShell` /
`contentEditable` / `editorViewContainer` (base font and ink, no radius or border: the section's box draws
those), `paragraph`, all six `heading_h*`, the `text_*` inline formats, `link`, the `list_*` keys, `quote`,
`code`, `hr_base` / `hr_after` / `hr_selected`, `image` / `inlineImage` / `editor_image_captionContainer`, and
`table` / `tableCell` / `tableCellHeader` for tables inside rich text.

**Check it:** a page with a rich-text section holding every heading level, a list, a quote, a link and a rule
renders as the design's type page shows; a Card cell's type picker lists the brand's styles; typing `/Style` in
rich text offers the `slashKeys` styles.

### 3.1.7 `filters` — author-selectable whole-filter designs (a flat theme you SHOULD promote)

`theme.filters` styles the **Filter section** and the external
(viewer-facing) filter controls a `dataWrapper` section renders — the
page-variable selectors (e.g. a Year picker) that drive the rest of a
page. Source of truth: the dataWrapper filters theme (`RenderFilters.theme.js`
in the page pattern). The codebase
default is **flat** (a single `{ key: classString }` map).

**This is the one flat theme you should promote to `options/styles`**
— and it's an exception to the §1.2 "don't unilaterally promote a flat
theme" rule, because the consuming components were enriched to support
it. When you ship `theme.filters` as a named-styles block, a site
author can pick a **whole filter DESIGN** from the Filter section's
toolbar — not just recolour the inner select. Each named style bundles
the wrapper, label, condition-row, `placement` (`stacked` | `inline`),
**and** a `controlStyle` that names which `multiselect` style the value
control renders with. Worked example:
[TransportNY's `themev2.js`](./examples/themes/transportny/themev2.js)
ships `panel` / `chip` / `labeled` / `tone_bar`.

```js
// theme.filters — promoted to options/styles
filters: {
  options: { activeStyle: 0 },
  styles: [
    { // styles[0] = the complete default; later styles inherit its keys
      name: "panel", placement: "stacked",
      controlStyle: "default",                 // ← a theme.multiselect style name
      filterLabel: "uppercase text-[11px] …",
      labelWrapperStacked: "w-full …", conditionRowStacked: "flex flex-col gap-1",
      filterSettingsWrapperStacked: "w-full", conditionsGrid: "grid",
      filtersWrapper: "w-full p-3 flex flex-col gap-2 rounded-[6px] bg-slate-50/60",
      input: "w-full … border rounded-[6px] bg-white p-2",
      settingPillsWrapper: "…", settingPill: "…", settingLabel: "…",
      toggleButton: "hidden", toggleIcon: "hidden",   // hide the round Filter pill
    },
    { name: "chip", placement: "inline",
      controlStyle: "filter_chip",             // a borderless multiselect style
      // label sits INSIDE a bordered chip; control is borderless
      conditionRowInline: "inline-flex items-center gap-1.5 h-8 pl-2.5 pr-1.5 rounded-[6px] border bg-white w-fit",
      labelWrapperInline: "shrink-0 inline-flex items-center gap-1",
      filtersWrapper: "w-full flex flex-wrap items-start gap-2" },
    // … labeled, tone_bar (sparse — inherit the rest from styles[0])
  ],
},
```

**How it wires up (so you know which keys are load-bearing):**

- **The author control is auto-generated.** The Filter section config's
  toolbar **"Filter style"** select is populated from
  `theme.filters.styles[].name` — exactly like the `/Button` dialog
  reads `theme.button.styles[].name`. The author's pick is stored on the
  section as `display.filterStyle`; a separate "Placement (override)"
  (`display.placement`) wins over the style's own `placement`.
- **The design is resolved with `getComponentTheme`.** Both
  `ExternalFilters` (the viewer-visible control) and
  `RenderFilters` (edit/internal) call
  `getComponentTheme(theme, 'filters', display.filterStyle)` — so named
  styles, index/name resolution, and styles[0] inheritance all work the
  standard way. A brand that leaves `filters` flat still renders fine
  (getComponentTheme returns the flat block as-is).
- **`controlStyle` is the bridge to the value control.** It must name a
  real `theme.multiselect.styles[].name`. The filter passes it down as
  the multiselect's `activeStyle`, so the inner select adopts the
  matching look (e.g. a borderless `filter_chip` inside a chip wrapper).
  This is why you usually ship a paired `multiselect` style alongside
  each filter style.
- **No className passthroughs.** The whole point is that the *design*
  is named and theme-resolved — don't widen the Filter/MultiSelect API
  with a `className` prop to achieve a look. Add a named style instead
  (see the author-empowerment rule in the themes-layer guide, [copy](./examples/themes/CLAUDE.md)).

**Key set for `filters.styles[0]` (the complete default):**
`placement`, `controlStyle`, `filterLabel`, `loadingText`,
`filterSettingsWrapperInline`, `filterSettingsWrapperStacked`,
`labelWrapperInline`, `labelWrapperStacked`, `conditionRowInline`,
`conditionRowStacked`, `conditionsGrid`, `input`,
`settingPillsWrapper`, `settingPill`, `settingLabel`, `filtersWrapper`,
`toggleButton`, `toggleIcon` (set the last two to `"hidden"` to suppress
the round Filter toggle pill, or set the section's
`display.hideExternalToggle: true`).

### 3.1.57 Leading-zero opacity classes are invalid in Tailwind v4

Mockups built on the **Tailwind Play CDN** happily render
`border-zinc-950/05`, `bg-zinc-950/06`, etc. — the CDN's JIT tolerates the
leading zero. The **live site runs Tailwind v4 via the Vite plugin**, which does
**not**: `/05` is not a valid opacity modifier (the valid forms are `/5`, `/6`,
… or arbitrary `/[5%]`), so the utility **generates no CSS rule at all**. The
property then falls back — and because Tailwind v4 changed the default border
color to `currentColor`, an unstyled `border-b` paints a **near-black hairline**
instead of the intended 5% tint. The bug is invisible in the mockup and only
appears on the live page.

This bit the MAP-21 spreadsheet: `theme.table` shipped `border-zinc-950/05` on
every row, and the live rows drew solid black dividers (computed
`border-bottom-color: rgb(0,0,0)`) until the classes were normalized to `/5`.

**Rule:** when you copy a color/opacity straight from a mockup's class list,
strip any leading zero on the opacity modifier — `/05 → /5`, `/06 → /6`. Grep the
finished theme for the pattern before shipping:

```bash
grep -nE '/(0[0-9])\b' theme/theme*.js   # any leading-zero opacity → fix to single digit
```

(The same applies to `bg-…/0N`, `stroke-…/0N`, `text-…/0N`, `divide-…/0N`, etc.,
not just borders.)

### 3.1.58 The section layout model — gap-0, padding gutters, inner-box chrome

The page-content grid (`pages.sectionArray`) follows a **padding-only, gap-0** model so that
distinct sections can either sit apart *or* fuse into one visual card — without margins (which
fight grid/flex). Three rules every brand's `sectionArray` style must honor:

1. **`container` is `gap-0`.** The inter-section gutter is **per-section padding**, not grid gap
   — so a section can zero one edge's padding and sit flush against its neighbour.
2. **Spacing comes from a curated step scale.** Set `defaultPaddingStep` (the gutter applied to
   every side by default) and `paddings: { top|right|bottom|left: { <step>: '<literal class>' } }`
   (literal `pt-3` etc. so Tailwind generates them; keep the set small — ~5 steps — so the
   per-side picker's buttons stay usable). The section menu's Padding picker reads these.
3. **The section's chrome renders on an INNER box, inside the gutter padding.** `border` /
   `radius` / `bg` do NOT go on the outer (gutter) box — the `sectionArray` component puts them on an inner
   box so the padding is a true gutter that *separates* bordered cards. Provide:
   - `borderSides: { top|right|bottom|left: 'border-t border-<color>' }` (per-side toggles draw
     against this single line; legacy `border` preset keys still resolve for BC),
   - `radiusCorners: { tl|tr|bl|br: 'rounded-tl-<size>' }` (per-corner toggles),
   - `backgrounds: { none:'', white:'bg-white', tint:'<brand tint>' }`,
   - `shadows: { none:'', sm:'shadow-sm', md:'shadow-md', <name>:'<classes>' }` — the card shadows a
     section picks by name (below).

**A design's card shadow goes in `shadows`.** It is one more named key of the active
`pages.sectionArray` style, beside `backgrounds`:

```js
pages: { sectionArray: { styles: [{
  name: 'default',
  shadows: { none: '', cutout: 'shadow-[6px_6px_0_0_var(--brand-ink)]' },
  _replace: ['shadows'],   // offer only the brand's (else the library's sm / md stay offered too)
}] } }
```

A section stores the name (`shadow: 'cutout'`); the section draws the classes on its inner card
box, with its border, radius and background. Authors pick it in the section menu (Shadow), agents
with `section_add { shadow: "cutout" }`, which refuses a name the theme doesn't have. **Not in
`border`:** `border: { full: '…' }` is the legacy preset map, read only by sections saved long ago
with a preset name; a section made today (by the editor or the connector) never reads it, so a
shadow written there never shows. `theme_check` warns about it (§9.1).

**Content padding INSIDE a card is the component's job, not the section's.** The section only
owns the gutter + the inner card's border/radius/bg. A component that renders into a card
(lexical, graph, …) is responsible for its own sensible internal padding (the lexical component
ships a fixed `p-4`). Don't add an "inner content padding" to the sectionArray theme.

4. **Border + radius are the section's ALONE — and there is ONE radius.** No component default may
   impose its own border-radius or border; `radiusCorners` / `borderSides` on the section are the
   single source, so a Card and a Lexical section side-by-side round identically. Pick **one** radius
   value and express it only in `radiusCorners` (transportnyv2 = **8px**). When porting/auditing a
   theme, strip component self-chrome that fights this:
   - **Lexical** — the default `editorViewContainer` / `editorContainer` (in
     the library's lexical theme) must NOT carry `rounded-*`; it shipped `rounded-[10px]`, which
     clashed with the section's 8px. (Removed.)
   - **Card** — `dataCard.subWrapperCompactView` must carry no `rounded-*` / `bg-*`; it shipped
     `rounded-[8px] bg-white`, which painted over the section's per-corner radius. (Removed.)
   - **`cardBorder`** — this is the **per-card** border for **multi-card grids** (a section is one
     box *around* the grid, so it can't draw the lines *between* cards). For a **single-card**
     section it's redundant with the section border and draws a **square** box on the card's inner
     wrapper — disable it there (at the card call-site; emptying `theme.cardBorder` triggers
     the Card component's `'border shadow'` fallback) and use the section `Border`.

   **The single- vs multi-card rule.** "Border/radius via section" holds when the section renders
   **one** card (section = card). A **multi-card grid** needs **per-card** chrome — border
   (`cardBorder`) *and* rounding/fill. Note the trap this creates: emptying `subWrapperCompactView`
   (above) also stripped multi-card grids' per-card rounding/fill, so they'd render square +
   transparent. The robust shape is for the Card component to apply its per-card chrome
   (`subWrapperCompactView` + `cardBorder`) **only when it renders >1 card**, and defer to the
   section for a single card. This is a hard rule for design pages too — see
   [`creating-pages-from-a-design-pattern.md` §5.6.10](./creating-pages-from-a-design-pattern.md).

**Composing a flush compound card** (e.g. a header/hero card + a chart as one card): two adjacent
full-width sections, the upper with `border` top+left+right + `radius` tl+tr + `padding.bottom=0`,
the lower with `border` left+right+bottom + `radius` bl+br + `padding.top=0`. Their inner boxes
touch at the zeroed edge → one continuous card. (Worked example: MAP-21 §02 interstate trend.)

### 3.1.59 `layout`, `layoutGroup` and the whole grid, as JSON

From `layouts.html` and `grid.html`. Leave any of these three keys at the default and the site keeps the
library's page shape: its background, its band lines, a six-column grid centered at 1020 px. The values below
are literal (the connector's draft form, §5.1); in a `theme.js` the same keys take the same strings.

**`layout`**:

```json
"layout": {
  "options": {
    "activeStyle": 0,
    "sideNav": { "size": "compact", "nav": "main", "activeStyle": 0,
                 "topMenu": [{ "type": "Logo" }], "bottomMenu": [{ "type": "UserMenu" }] },
    "topNav":  { "size": "none", "nav": "none", "activeStyle": 0, "leftMenu": [], "rightMenu": [] }
  },
  "styles": [
    { "name": "app",
      "outerWrapper": "bg-[#f6f3ee] text-[#1d2a33] font-['Harbor_Sans',system-ui,sans-serif]",
      "wrapper": "relative isolate flex min-h-svh w-full max-lg:flex-col",
      "wrapper2": "flex-1 flex flex-col items-stretch max-w-full min-h-screen",
      "wrapper3": "flex flex-1 items-start",
      "childWrapper": "flex-1 flex flex-col h-full min-w-0" }
  ]
}
```

- **Always set `outerWrapper`**: it is the page's fill, ink and body font (put the body face here so everything
  inherits it); the default adds the library's paper color and grain. Keep `min-w-0` on `childWrapper`, or a
  wide table pushes the page past the screen.
- **`options.sideNav` / `options.topNav`** say which navs show and what sits in them: `size` (`"none"` hides the
  nav, `"compact"` shows it), `nav` (`"main"`, `"secondary"` or `"none"`), `activeStyle` (which `sidenav` /
  `topnav` style, by index or name), and the widget lists, in order: `topMenu` / `bottomMenu` (SideNav),
  `leftMenu` / `rightMenu` (TopNav), each of `Logo`, `UserMenu`, `SearchButton`, `ThemeToggle`. **The widget
  lists replace the default's wholesale.** The default SideNav bottom is `ThemeToggle` then `UserMenu`; leave
  `ThemeToggle` out if the brand has no dark look. A TopNav-only site:
  `"topNav": { "size": "compact", "nav": "main", "leftMenu": [{ "type": "Logo" }], "rightMenu": [{ "type": "UserMenu" }] }`
  and `"sideNav": { "size": "none" }`.
- **One style per Layout variant** on `layouts.html` (`app`, `default`, `bare`). The navs shown are site-wide
  options, so a variant changes the wrappers; `bare` is mostly a plain `outerWrapper`.

**`layoutGroup`**: one style per band variant on `layouts.html`, with the **same names** (the editor lists them
by name, a new band is `content`, a name the theme lacks falls back to `styles[0]`). Put `content` first.

```json
"layoutGroup": {
  "options": { "activeStyle": 0 },
  "styles": [
    { "name": "content", "_replace": ["decorations"], "decorations": [],
      "wrapper1": "w-full bg-[#f6f3ee] py-10",
      "wrapper2": "mr-auto in-data-[dms-sidenav=none]:ml-auto w-full max-w-[1200px] pl-12 pr-8 flex flex-col", "wrapper3": "" },
    { "name": "header",
      "wrapper1": "w-full bg-[#e9eef2] border-b border-[#d9dee2]",
      "wrapper2": "mr-auto in-data-[dms-sidenav=none]:ml-auto w-full max-w-[1200px] pl-12 pr-8 py-12 flex flex-col", "wrapper3": "" },
    { "name": "footer",
      "wrapper1": "w-full bg-[#1d2a33] text-[#f6f3ee]",
      "wrapper2": "mr-auto in-data-[dms-sidenav=none]:ml-auto w-full max-w-[1200px] pl-12 pr-8 py-6 flex flex-col", "wrapper3": "" },
    { "name": "auth",
      "wrapper1": "w-full flex-1 flex p-6 bg-[#e9eef2]",
      "wrapper2": "mx-auto w-full max-w-md bg-white rounded-[12px] shadow-[0_1px_2px_rgb(0_0_0_/_.08)] p-8 flex flex-col place-content-center",
      "wrapper3": "" },
    { "name": "workbench", "wrapper1": "w-full", "wrapper2": "w-full", "wrapper3": "" }
  ]
}
```

- Copy `wrapper1` and `wrapper2` from the design's wrapper-class table, token classes converted (§5.1).
- **`decorations`** is a list of extra classes drawn as empty spans inside the band. The library's `content`
  style has two (its corner marks). Clear them with `"_replace": ["decorations"], "decorations": []`: an empty
  list alone merges by position and keeps them. A brand's band ornament (a rule, a corner mark) goes here.
- `mr-auto in-data-[dms-sidenav=none]:ml-auto` for product bands (beside the side nav; centred when a layout has none), `mx-auto` for `auth` only (§3.1.55). The library also has `adminContent` (admin
  pages); you may leave it.

**`pages.sectionArray`, whole:**

```json
"pages": { "sectionArray": { "options": { "activeStyle": 0 }, "styles": [{
  "name": "default",
  "_replace": ["sizes"],
  "container": "w-full grid grid-cols-12 gap-0",
  "gridSize": 12,
  "defaultSize": "12",
  "sizes": {
    "3":  { "className": "col-span-12 md:col-span-3",  "iconSize": 25 },
    "4":  { "className": "col-span-12 md:col-span-4",  "iconSize": 33 },
    "6":  { "className": "col-span-12 md:col-span-6",  "iconSize": 50 },
    "8":  { "className": "col-span-12 md:col-span-8",  "iconSize": 67 },
    "9":  { "className": "col-span-12 md:col-span-9",  "iconSize": 75 },
    "12": { "className": "col-span-12 md:col-span-12", "iconSize": 100 }
  },
  "layouts": { "centered": "max-w-[1200px] mr-auto in-data-[dms-sidenav=none]:ml-auto", "fullwidth": "" },
  "sectionPadding": "p-3",
  "defaultPaddingStep": "3",
  "paddings": {
    "top":    { "0": "pt-0", "2": "pt-2", "3": "pt-3", "4": "pt-4", "6": "pt-6" },
    "right":  { "0": "pr-0", "2": "pr-2", "3": "pr-3", "4": "pr-4", "6": "pr-6" },
    "bottom": { "0": "pb-0", "2": "pb-2", "3": "pb-3", "4": "pb-4", "6": "pb-6" },
    "left":   { "0": "pl-0", "2": "pl-2", "3": "pl-3", "4": "pl-4", "6": "pl-6" }
  },
  "borderSides": { "top": "border-t border-[#d9dee2]", "right": "border-r border-[#d9dee2]",
                   "bottom": "border-b border-[#d9dee2]", "left": "border-l border-[#d9dee2]" },
  "radiusCorners": { "tl": "rounded-tl-[12px]", "tr": "rounded-tr-[12px]", "bl": "rounded-bl-[12px]", "br": "rounded-br-[12px]" },
  "backgrounds": { "none": "", "white": "bg-white", "tint": "bg-[#e9eef2]" },
  "gridviewItem": "h-full border-x border-dashed border-[#d9dee2] bg-[#e9eef2] opacity-50"
}] } }
```

The sizes a theme offers here are the sizes the page tools accept (`section_add { size }` refuses one the theme
lacks), so match them to `grid.html`'s `data-grid-spans`. Restate the legacy `border` presets (`full`,
`openLeft`, …) in the brand's line and radius too (`"full": "border border-[#d9dee2] rounded-[12px]"`), and
re-skin the edit-mode chrome (§3.1.56).

**Check it:** the page fill and font are the brand's; bands show the design's surfaces; content sits beside the
SideNav, not centered away from it; a new section in the editor spans the full width; the hover outline and the
Add pill appear in brand colors.

### 3.2 The lookup table

| Primitive | Top-level key in theme | Theme shape | Keys of the default (`styles[0]`, or the flat object) |
|---|---|---|---|
| Layout | `layout` | options/styles (options: `activeStyle`, `sideNav`, `topNav`) | `outerWrapper`, `wrapper`, `wrapper2`, `wrapper3`, `childWrapper` |
| LayoutGroup | `layoutGroup` | options/styles | `wrapper1`, `wrapper2`, `wrapper3`, `decorations` |
| TopNav | `topnav` | options/styles (options: `activeStyle`, `maxDepth`) | `layoutContainer1`, `layoutContainer2`, `topnavWrapper`, `topnavContent`, `leftMenuContainer`, `centerMenuContainer`, `rightMenuContainer`, `mobileNavContainer`, `mobileNavOpen`, `mobileButtonStyle`, `menuOpenIcon`, `menuCloseIcon`, `navitemWrapper`, `navitemWrapper_level_2`, `navitemWrapper_level_3`, `navitem`, `navitemActive`, `navIcon`, `navIconActive`, `navitemContent`, `navLabel`, `navitemName`, `navitemName_level_2`, `navitemName_level_3`, `navitemDescription`, `navitemDescription_level_2`, `navitemDescription_level_3`, `indicatorIconWrapper`, `indicatorIcon`, `indicatorIconOpen`, `subMenuWrapper`, `subMenuWrapper2`, `subMenuWrapper_level_2`, `subMenuWrapper2_level_2`, `subMenuItemsWrapper`, `subMenuItemsWrapperParent`, `subMenuParentWrapper`, `subMenuParentContent`, `subMenuParentName`, `subMenuParentDesc`, `subMenuParentLink` |
| SideNav | `sidenav` | options/styles | per-level families `menuItemWrapper_level_1..4`, `navitemSide[Active]_level_2..4`, `menuIconSide[_level_N]`, `forcedIcon_level_N`, `navItemContent_level_N`, `subMenuWrapper_1..3`, plus `layoutContainer1`, `layoutContainer2`, `logoWrapper`, `sidenavWrapper`, `menuItemWrapper`, `navitemSide`, `navitemSideActive`, `menuIconSide`, `menuIconSideActive`, `forcedIcon`, `itemsWrapper`, `navItemRow`, `navItemContent`, `indicatorIcon`, `indicatorIconOpen`, `indicatorIconWrapper`, `indicatorWrapper`, `subMenuOuterWrapper`, `subMenuParentWrapper`, `subMenuTitle`, `bottomMenuWrapper`, `sectionDivider`, `sectionHeading`, `mobileBar`, `mobileBarMenu`, `mobileButtonStyle`, `menuOpenIcon`, `menuCloseIcon`, `mobileDrawer`, `mobileBackdrop`, `mobileDrawerPanel`, `mobileCloseWrapper`, `topnavWrapper`, `topnavContent`, `topnavMenu`, `topmenuRightNavContainer`, `topnavMobileContainer` |
| NavigableMenu | `navigableMenu` | options/styles | `buttonStyle`, `buttonHidden`, `icon`, `iconWrapper`, `menuWrapper`, `menuHeaderWrapper`, `menuHeaderContent`, `menuTitle`, `backIcon`, `backIconWrapper`, `menuCloseIcon`, `menuCloseIconWrapper`, `menuItemsWrapper`, `menuItem`, `menuItemHover`, `menuItemIconLabelWrapper`, `menuItemIconWrapper`, `menuItemDefaultIcon`, `menuItemDefaultIconToggle`, `menuItemDefaultIconAction`, `menuItemDefaultIconLink`, `menuItemLabel`, `menuItemLabelLink`, `subMenuIcon`, `subMenuIconWrapper`, `valueSubmenuIconWrapper`, `valueWrapper`, `separator`, `breadcrumbWrapper`, `breadcrumbItem`, `breadcrumbItemActive`, `breadcrumbSeparator` |
| Nestable | `nestable`, `nestableInHouse` | options/styles | `container`, `navListContainer`, `navItemContainer`, `navItemContainerActive`, `navLink`, `subList`, `collapseIcon`, `dragBefore` |
| Logo | `logo` | flat | `logoWrapper`, `logoAltImg`, `imgWrapper`, `img`, `imgClass`, `titleWrapper`, `title`, `linkPath` |
| Button | `button` | options/styles | `button` (one class string per named style; ship several named styles) |
| Input | `input` | options/styles | `input`, `inputContainer`, `textarea`, `confirmButtonContainer`, `editButton`, `cancelButton`, `confirmButton` |
| Textarea | `textarea` | options/styles | `textAreaContainer`, `textarea`, `confirmButtonContainer`, `editButton`, `cancelButton`, `confirmButton` |
| MultiSelect | `multiselect` | options/styles | `view`, `mainWrapper`, `disabled`, `inputWrapper`, `caretWrapper`, `caretIcon`, `input`, `statusWrapper`, `singleValue`, `singlePlaceholder`, `singleClearWrapper`, `tokenWrapper`, `removeIcon`, `removeIconName`, `removeIconClass`, `menuWrapper`, `alwaysOpenMenuWrapper`, `tabularMenuWrapper`, `optionsWrapper`, `groupHeading`, `menuItem`, `smartMenuWrapper`, `smartMenuItem`, `error`, `selectedValueIconName`, `selectedValueIcon` |
| Filter (data-wrapper / external filters) | `filters` | flat by default — **promote to options/styles** (see §3.1.7) | see §3.1.7 |
| Tabs | `tabs` | options/styles | `tabGroup`, `tablist`, `tab` (the chosen tab has `aria-selected="true"`: style it with `aria-selected:` variants), `tabpanels`, `tabpanel`, `tabTitle` |
| ButtonSelect | `buttonSelect` | options/styles | `wrapper`, `buttonStyle`, `buttonActiveStyle` (both `button` style names) |
| FieldLabel | `fieldLabel` | options/styles | `text`, `wrapper` (named styles in use: `inline`, `row`, `fieldSetLabel`) |
| FileInput | `fileInput` | options/styles | `nativeInput`, `wrapper`, `buttonStyle`, `icon`, `iconClass`, `fileName`, `fileNameEmpty`, `dropzone`, `dropzoneDragging`, `dropzoneDisabled`, `dropzoneIcon`, `dropzoneIconClass`, `dropzoneTitle`, `dropzoneTitleBold`, `dropzoneHint`, `loadingText` |
| DialogActions | `dialogActions` | flat | `wrapper` (the row of buttons at a dialog's foot) |
| ThemeToggle | `themeToggle` | flat | `buttonStyle` (a `button` style name), `icon` |
| Attribution | `attribution` | flat | `wrapper`, `label`, `link`, `divider` |
| Switch | `switch` | options/styles | `trackOn`, `trackOff`, `knob`, `disabled`, `focus` |
| FieldSet | `field` | flat | `field`, `labelRow`, `labelStyle`, `description` |
| Label | `label` | flat | `labelWrapper`, `label` |
| Icon | `icon` + global `Icons` map | flat + map | `iconWrapper`, `icon` |
| Dialog | `dialog` | flat | `dialogContainer`, `backdrop`, `dialogContainer2`, `dialogPanel`, `sizes` (`sizes`: `xs`…`5xl`) |
| Modal | `modal` | options/styles | `panel`, `backdrop`, `overlay`, `scroller`, `positioner`; for editor dialogs (`useModal`) also `header`, `title`, `body`, `closeButtonStyle` (a `button` style name, default `lexModalClose`), §3.1.45 |
| Drawer | `drawer` | flat | `panel`, `closeButtonStyle` |
| DeleteModal | `deleteModal` | options/styles | `content`, `iconWrap`, `icon`, `iconClass`, `textWrap`, `title`, `body`, `actions`, `cancelButtonStyle`, `deleteButtonStyle`, `listTitle`, `list`, `listItem`, `listItemBlocked`, `listItemLabel`, `listItemDetail`, `listItemReason`, `blockedNote`, `note`, `error` |
| dataCard (Card section) | `dataCard` | options/styles | `header`, `value`, `valueWrapper`, `description`, `columnControlWrapper`, `columnControlHeaderWrapper`, `mainWrapperCompactView`, `mainWrapperSimpleView`, `subWrapper`, `subWrapperCompactView`, `subWrapperSimpleView`, `headerValueWrapper`, `headerValueWrapperCompactView`, `headerValueWrapperSimpleView`, `headerValueWrapperFullBleed`, `componentWrapper`, `headerValueWrapperBorderBelow`, `cellBorderSides`, `itemBorder`, `cardBorder`, `itemFlexCol`, `itemFlexRow`, `itemFlexColReverse`, `itemFlexRowReverse`, `iconAndColorValues`, `formEditButtonsWrapper`, `formAddNewItemWrapper`, `reorderRow`, `reorderItem`, `reorderControls`, `reorderHandle`, `reorderDragging`, `reorderDropTarget`, `justifyTextLeft`, `justifyTextRight`, `justifyTextCenter`, `linkColValue`, `cellActive`, `imgXS`, `imgSM`, … (55 keys) — the rest are `img*` size classes and image-edit states |
| Pill | `pill` | options/styles | `wrapper` |
| Table | `table` | options/styles | `tableContainer`, `tableContainerNoPagination`, `headerContainer`, `headerLeftGutter`, `headerWrapper`, `stickyHeader`, `stickyBottom`, `headerCellContainer`, `headerCellContainerBgSelected`, `headerCellContainerBg`, `colResizer`, `colResizerHit`, `wrapText`, `cell`, `cellInner`, `cellBgOdd`, `cellBgEven`, `cellBg`, `cellBgSelected`, `selectionColor`, `totalCell`, `cellEditableTextBox`, `cellFrozenCol`, `cellInvalid`, `gutterCellWrapper`, `gutterCellWrapperNotSelected`, `gutterCellWrapperSelected`, `paginationInfoContainer`, `paginationPagesInfo`, `paginationRowsInfo`, `paginationContainer`, `paginationControlsContainer`, `pageRangeItem`, `pageRangeItemInactive`, `pageRangeItemActive`, `totalRow`, `stripedRow`, `emptyRow`, `addRowGrid`, `addRowGutterCell`, `addRowButtonCell`, `addRowButtonStyle`, `addRowButtonIcon`, `addRowCell`, `addRowInput`, … (97 keys) — the rest are the header-cell menu, open-out panel and inline-add keys |
| Lexical | `lexical` | options/styles (flat `nested_path_key` names, see §3.1.5) | `editorScroller`, `viewScroller`, `editorContainer`, `editorShell`, `editorFrame`, `editorViewContainer`, `card`, `paragraph`, `contentEditable`, `quote`, `heading_h1`…`heading_h6`, `text_*`, `list_*`, `link`, `code`, `codeHighlight_*`, `table*`, `hr_base`/`hr_after`/`hr_selected`, `image`, `inlineImage`, plus editor chrome families (`toolbar_*`, `dropdown_*`, `linkEditor_*`, `floatingTextFormatPopup_*`, `typeaheadPopover_*`, `collapsible_*`, `icon_*`, …) — ~500 keys in all |
| avlGraph | `avlGraph` | options/styles | `bgColor`, `textColor`, `padding`, `chartDefaults`, `text`, `headerWrapper`, `columnControlWrapper`, `scaleWrapper`, `scaleItem` |
| Map | `map` | options/styles | `zoomInIcon`, `zoomOutIcon`, `compassIcon`, `mapStyleIcon`, `homeIcon`, `loadingIcon`, `settingsIcon`, `closeIcon`, `legend`, `popup`, `hover` |
| textSettings | `textSettings` | options/styles | `textXS`, `textXSReg`, `textXSBold`, `textSM`, `textSMReg`, `textSMBold`, `textSMSemiBold`, `textBase`, `textBaseMedium`, `textBaseBold`, `textLG`, `textLGReg`, `textLGBold`, `textXL`, `textXLReg`, `textXLSemiBold`, `textXLBold`, `text2XL`, `text2XLReg`, `text2XLSemiBold`, `text2XLBold`, `text3XL`, `text3XLReg`, `text3XLSemiBold`, `text3XLBold`, `text4XL`, `text4XLBold`, `text5XL`, `text5XLBold`, `text6XL`, `text7XL`, `text8XL`, `h1`, `h2`, `h3`, `h4`, `h5`, `h6`, `body`, `bodySmall`, `caption`, `label`, `button` |

**Keys that hold names, not classes.** Keys ending in `Style` (`closeButtonStyle`, `buttonStyle`,
`mobileButtonStyle`, `cancelButtonStyle`, `deleteButtonStyle`) hold the **name of a `button` style**. Keys
ending in `Icon` or `IconName` that the library sets to a word (`XMark`, `Check`, `ChevronDown`) hold an **icon
name**. `field.labelStyle` names a `fieldLabel` style; `filters` styles' `controlStyle` names a `multiselect`
style.

**`button` named styles.** `styles[0]` (named `default Buttons` in the library) is the primary action and every
button that names no style. The look is chosen by style **name** all over the site: `plain` (quiet),
`active` (pressed or selected), `primary`, `action`, `danger`, `dangerSolid`, `small`, `smallDanger` (roles
pages and editors ask for), `chip`, `chipOn`, `segment`, `segmentOn` (chip toggles, segmented controls),
`modalCancel`, `modalDelete` (the delete confirmation), `drawerClose`, `lexModalClose` (close buttons),
`navMobile`, `themeToggle`, `menuTrigger` (nav chrome, §3.1.1), `linkProse`, `linkMeta` (buttons that look like
links). Restyle at least `styles[0]`, `plain`, `active`, `primary`, `action`, `danger` and the chrome six
(`modalCancel`, `modalDelete`, `drawerClose`, `navMobile`, `themeToggle`, `menuTrigger`). The library has many
more for editor tools; those you leave keep the library look inside the editor only.

**`pill` named styles:** restyle `default`, `gray`, `blue`, `green`, `orange`, `red`, `status_good`,
`status_warn`, `status_bad`, `status_na`, `count`, `tag`.

**`avlGraph.chartDefaults.colors`** is the series palette: `{ "type": "palette", "value": ["#1f4e79", "#f2b134", …] }`.
**`map`** takes icon names (`zoomInIcon`, `zoomOutIcon`, `homeIcon`, `closeIcon`, …) and the objects `legend`
(`panel`, `header`, `headerTitle`, `row`, `label`, …), `popup` (`panel`, `infoPanel`, `listItem`, …) and `hover`.

**A key this table doesn't list:** leave it. The library has more keys (editor panels, admin pages, column
types) that draw the editing tools. If a live page shows a default-looking part that isn't here, tell the user
what it is rather than guessing a key.

Legacy `graph` (the old chart theme) has been removed from the library; `avlGraph` is the chart.
`attribution` (`wrapper`, `label`, `link`, `divider`) and `filters` are top-level keys too, though
their components live in the page pattern.

That is the library's top-level registration (`defaultTheme`), plus pattern-level entries, each
under the pattern's name:

| Pattern key | Keys |
|---|---|
| `pages.*` (page pattern) | `sectionGroup`, `sectionArray`, `section`, `userMenu`, `searchButton`, `searchPallet`, `sectionGroupsPane`, `complexFilters`, `templateManager`, `timePicker`, `pageTemplatePicker`, `linkPageNotice`, `editPane`, `editPanes`, `columnManager`, `actionControls`, `sectionMenu`, `errorPage`; `attribution` and `filters` are top-level (`theme.attribution`: `wrapper`, `label`, `link`, `divider`) |
| `datasets.*` | `breadcrumbs`, `datasetsList`, `categories`, `metadataComp`, `validateComp`, `externalVersionControls`, `upload`, `sourceOverview`, `version`, `internalPages`, `datasetsAdmin`, `sourcePage`, `createPage`, `settingsPage`, `udaTaskPage`, `udaTaskList`, `errorPage`, `fileUploadCreate`, `gisCreate`, `gisMap`, `gisPages`, `uploads`, `changeHistoryEditor`, `rulesPage`, `indexesPage`, `runsPage`, `schedulePage` |
| `auth.*` | `viewAsBar`, `accessPages`, `emailTheme`, `authPages`, `userMenu`, `field`; `auth.authPages`: `container`, `wrapper1`, `wrapper2`, `wrapper3`, `iconWrapper`, `icon`, `bareWrapper`, `bareBand`, `bareContent`, `formStatus`, `formLink`, `uploadList`, `uploadItem`, `uploadItemFailed`, `sectionGroup`, `landing`, `manageLayoutStyle`, `manageLayoutGroupStyle`, `manage`, `access`, `account` |
| `auth.authPages.sectionGroup.default.*` | `wrapper1`, `wrapper2`, `wrapper3`, `iconWrapper`, `icon`, `sideNavContainer1`, `sideNavContainer2`, `formWrapper`, `iconMarkWrapper`, `iconMark`, `pageWrapper`, `pageTitle`, `headingBlock`, `heading`, `headingAccent`, `subtitle`, `headingText`, `subtitleText`, `forgotPasswordText`, `actionText`, `prompt`, `error`, `disabledNotice`, `status` |

> **Auth gotcha — style `auth.authPages.sectionGroup.default.*`, NOT `auth.login`.**
> The login/signup pages are fixed components (the auth pattern's `authLogin` and
> `authSignup` pages) that read `theme.auth.authPages.sectionGroup.default.*`
> (`pageWrapper`/`pageTitle`/`forgotPasswordText`/`actionButton`/`actionText`/`prompt`
> + the `wrapper3`/`wrapper4` layout slots). A drafted `auth.login`/`auth.signup` block
> (with `divider`/`ssoButton`/`fieldStack` keys) is **read by nothing** — verify with
> `grep "auth?.login"` before styling, then fold its design into `authPages.*`. The
> login inputs/labels come from the **global** `field`/`input` themes, not `auth.*`.
> And the form renders the auth **base defaults** until the auth pattern's
> `selectedTheme` points at your brand theme. Full recipe + the theme-vs-component
> boundary: [`implementing-an-auth-login-page.md`](./implementing-an-auth-login-page.md).

### 3.3 The per-primitive workflow (repeat for each)

1. **Take the key list from §3.2** (or the component's `.theme.{js,jsx}`
   file, if you have the library source). Read the default theme's keys. This is your target list for `styles[0]` (or for
   the flat top level).
2. **Find the matching mockup** in `design-system/components.html`
   (or `patterns.html` for pattern-level themes).
3. **Map mockup element → theme key.** For each key in the
   source-of-truth list, find the corresponding element in the
   mockup and copy the Tailwind classes off it. If the mockup
   used a custom class from `_shared.css`, the class string still
   goes into the theme as-is — only the CSS rule moves to
   `index.css.additions`.
4. **Add named variants.** If the mockup shows multiple visual
   treatments of the same primitive (e.g., 4 button styles, 2
   Layout variants), add them as `styles[1..n]` with sparse
   overrides.
5. **For any source-of-truth key not represented in the mockup**,
   either:
   - **Style it conservatively** in the brand's palette (so it
     looks "of-a-piece" even though the brand didn't explicitly
     spec it), and note in the brand README that the key was
     filled in implicitly; OR
   - **Inherit by omission** (leave it out of your overlay so the
     codebase default fills it in) — only if the codebase default
     is visually compatible with the brand.
6. **Check the component source** (with the library at hand) if a key's name doesn't make
   sense to you. The component's render code (e.g., `Button`)
   tells you which DOM element each key lands on and what role it
   plays.

**Which design page feeds which keys.** The design system's markers (design skill §8.0.8) point at the keys:

| Design page | Theme keys |
|---|---|
| `tokens.js`, `_shared.css` | the values behind every class (§5.1); `fonts` (§6.1.3) |
| `theme.html` (type) | `textSettings`, `lexical` headings and paragraph (§3.1.6) |
| `theme.html` (icons) | the icon names set on `topnav`, `sidenav`, `multiselect`, `navigableMenu`, `map` |
| `layouts.html` (Layout variants) | `layout.styles`, `layout.options.topNav`, `layout.options.sideNav` (§3.1.59) |
| `layouts.html` (LayoutGroup variants, the wrapper table) | `layoutGroup.styles`: `content`, `header`, `auth`, `footer`, `workbench`, … |
| `layouts.html` (section width) | `pages.sectionArray.styles[0].layouts` |
| `grid.html` | `pages.sectionArray.styles[0]`: `container`, `gridSize`, `defaultSize`, `sizes`, `sectionPadding`, `defaultPaddingStep`, `paddings`, `borderSides`, `radiusCorners`, `backgrounds`, `gridviewItem` |
| `components.html` (navigation) | `topnav`, `sidenav`, `logo`, `navigableMenu`, and the `button` styles the navs use (§3.1.1) |
| `components.html` (each `data-primitive`) | the key of the same name |
| `patterns.html` | the same primitives together; `filters`, `attribution`, `table` pagination, `dialog` |
| example pages | nothing new: they show whether the keys above are right |

---

## 4. icons.js — the registry

Icons are referenced **by name**, never by import. The theme
provides the registry:

```js
// theme/icons.js
import React from 'react';

export const Menu       = (props) => <svg {...props} viewBox="0 0 24 24">…</svg>;
export const ChevronDown = (props) => <svg {...props} viewBox="0 0 24 24">…</svg>;
// … one per name

const icons = { Menu, ChevronDown, /* … */ };
export default icons;
```

Then in `theme.js`:

```js
import icons from './icons';
const brandTheme = {
  // … other component themes
  Icons: icons,
};
```

Each `.theme.{js,jsx}` source file shows you which icon names that
primitive uses (e.g., TopNav: `Menu`, `XMark`; SideNav:
`ArrowRight`, `ArrowDown`; MultiSelect: `Check`, `XMark`).
**Every name referenced anywhere in your `theme.js` must exist as
a key in `Icons`** — a missing icon name silently renders nothing.

Source the inline SVGs from your mockups. Each SVG should be a 24px
grid component with the brand's stroke weight. Lucide and Phosphor
are common starting points; a custom drawn set works too — but
provide one coherent style throughout. Standard names you'll
almost always need: `Menu`, `XMark`, `ChevronDown`, `ChevronRight`,
`ArrowDown`, `ArrowRight`, `ArrowLeft`, `Plus`, `Pencil`, `Trash`,
`Check`, `Search`, `Settings`, `User`, `Logo`.

---

## 5. tailwind.additions.js

Snippets that get merged into the consuming project's
`tailwind.config.js`:

```js
// theme/tailwind.additions.js
export default {
  theme: {
    extend: {
      colors: {
        bone:      '#F4F1EA',
        limestone: '#E8E2D5',
        slate:     '#2A2F36',
        oxide:     '#B5532C',
        // … the brand palette
      },
      fontFamily: {
        display: ['Newsreader', 'serif'],
        sans:    ['IBM Plex Sans', 'sans-serif'],
        mono:    ['IBM Plex Mono', 'monospace'],
      },
      // optional: spacing scales, fontSize scales the brand extends
    },
  },
};
```

This is what lets your theme use named colour classes
(`bg-bone`, `text-oxide`) instead of arbitrary values
(`bg-[#F4F1EA]`, `text-[#B5532C]`). For v0.1 themes it's also fine
to use arbitrary values directly in `theme.js` and skip the
Tailwind config additions; a follow-up pass can promote them to
named colors.

The brand README should note whether the theme uses named colors
(requiring the `tailwind.additions.js` to be merged in) or
arbitrary values (no Tailwind config changes needed).

### 5.1 Through the connector: token classes become literal values

A theme published through the connector has no `tailwind.additions.js`: the site's CSS is compiled from the
class strings themselves (the release's `classes.txt`), and knows nothing of the design system's `@theme` block.
So the design writes `bg-primary` and the theme writes `bg-[#1f4e79]`. Read `tokens.js`
(`static_app_read_file { app, path: "tokens.js" }`), make a table of every token and its value before you write
a single key, and rewrite every token class as the value it stands for. Everything else in a class string
(`flex`, `gap-2`, `md:col-span-6`, `hover:`, `focus-visible:`) is copied as it is.

| Design class | Token | Theme class |
|---|---|---|
| `bg-primary`, `text-primary`, `border-primary` | `--color-primary: #1f4e79` | `bg-[#1f4e79]`, `text-[#1f4e79]`, `border-[#1f4e79]` |
| `hover:bg-primary-hover` | `--color-primary-hover: #163a5c` | `hover:bg-[#163a5c]` |
| `bg-primary/10` | `--color-primary` | `bg-[#1f4e79]/10` |
| `text-ink`, `text-ink-muted` | `--color-ink`, `--color-ink-muted` | `text-[#1d2a33]`, `text-[#5b6770]` |
| `border-line` | `--color-line: #d9dee2` | `border-[#d9dee2]` |
| `font-display` | `--font-display: "Harbor Serif", Georgia, serif` | `font-['Harbor_Serif',Georgia,serif]` |
| `text-h2` | `--text-h2: 2rem`, `--text-h2--line-height: 1.2` | `text-[2rem] leading-[1.2]` |
| `rounded-card`, `rounded-t-card` | `--radius-card: 12px` | `rounded-[12px]`, `rounded-t-[12px]` |
| `shadow-card` | `--shadow-card: 0 1px 2px rgb(0 0 0 / .08)` | `shadow-[0_1px_2px_rgb(0_0_0_/_.08)]` |
| `p-4`, `gap-6` | `--spacing: 0.25rem` (the default) | `p-4`, `gap-6`, unchanged |

Rules that bite (gotchas 6 and 9 above, in this form):

- **No spaces inside `[...]`.** Write spaces as `_`: `font-['Harbor_Serif',Georgia,serif]`.
- **No leading zero in an opacity:** `/5`, never `/05` (§3.1.57).
- **Never build a class from parts.** Every class must appear whole in the theme: the CSS is compiled from the
  text of the theme, not from what the page assembles.
- **If `--spacing` is not `0.25rem`,** convert each spacing class: with `--spacing: 0.3rem`, `p-4` becomes
  `p-[1.2rem]`.
- **Tokens from a `@theme` block style nothing for visitors**, and a `fonts` entry of type `tailwind` is
  refused (§6.1.3).

---

## 6. index.css.additions

This file holds anything that must be in a CSS rule rather than a
class string, and that the theme can't declare via the
[`fonts` field](#61-fonts--the-theme-owned-font-loader) (covered
below):

- **Brand surface utilities** the theme references by class name
  (`.tny-pane`, `.tessera-card`, etc.) — these mirror the
  `_shared.css` from the design system folder.
- **Minimal global resets** the brand requires.

Keep it small. Every rule here is something a consuming site has
to remember to load. Anything expressible in Tailwind belongs in
the theme.js class strings instead.

### 6.1 `fonts` — the theme-owned font loader

The theme can declare its fonts on a top-level `fonts` array.
When a site selects the theme, the DMS runtime calls
`loadThemeFonts(theme.fonts)` from `getPatternTheme` (the library's `useTheme` module)
to inject the corresponding `<link>` / `<style>` nodes into
`document.head` exactly once. **No per-site `index.css` edits
needed.**

Entry shapes:

```js
// theme.js
const fonts = [
  // Google Fonts — single stylesheet request for all families and weights
  { type: 'google', href: 'https://fonts.googleapis.com/css2?family=Newsreader:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600&display=swap' },

  // An external CSS file (your own _shared.css served from the public folder)
  { type: 'css', href: '/themes/tessera/_shared.css' },

  // A self-hosted webfont with one or more sources
  {
    type: 'face',
    family: 'IBM Plex Sans',
    weight: 400,
    style: 'normal',
    display: 'swap',
    sources: [
      { url: '/themes/tessera/fonts/IBMPlexSans-Regular.woff2', format: 'woff2' },
    ],
  },

  // Legacy single-source shorthand
  { type: 'face', family: 'Newsreader', weight: 400,
    src: '/themes/tessera/fonts/Newsreader-Roman.woff2', format: 'woff2' },

  // Raw CSS — required for Tailwind 4 themes; see §6.1.1 below.
  { type: 'style', id: 'tessera-font-stacks', content: `
      html, body { font-family: "IBM Plex Sans", ui-sans-serif, system-ui, sans-serif; }
      .font-serif { font-family: "Newsreader", ui-serif, Georgia, serif; }
      .font-sans  { font-family: "IBM Plex Sans", ui-sans-serif, system-ui, sans-serif; }
      .font-mono  { font-family: "IBM Plex Mono", ui-monospace, monospace; }
    ` },
];

export default { /* …other theme fields… */, fonts };
```

The loader is idempotent (each font is added at most once per
page lifetime) and SSR-safe (no-op when `document` is undefined).

To diagnose font issues at runtime, open the browser console and
set `window.__DMS_DEBUG_FONTS__ = true`, then refresh — the loader
logs every theme resolution, every font key it considered, and
whether each one was injected or skipped.

#### 6.1.1 Tailwind 4 — register fonts via `@theme`, not via class overrides

**This is the failure mode the first Tessera pass hit twice.**
Loading Newsreader from Google Fonts puts the typeface on the page,
but it doesn't make any element *use* it. And on Tailwind 4 the
*idiomatic* way to register a font family is its `@theme` directive
— literal `.font-serif { font-family: … }` overrides work but
fight the cascade and don't generate utility classes for new
families.

In this project, Tailwind 4 runs **at runtime in the browser** via
`<script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4">`.
That runtime scans the DOM for `<style type="text/tailwindcss">`
blocks and processes their `@theme { … }` directives as if they
were in a build-time CSS file. The loader's `{ type: 'tailwind' }`
entry uses this hook: it injects a `<style type="text/tailwindcss">`
with your `@theme` declarations and Tailwind 4 picks them up.

Minimum viable theme registration:

```js
fonts: [
  // 1. Load the typefaces themselves (uses @import-in-<style> internally —
  //    Chromium sometimes drops dynamically-inserted <link rel="stylesheet">
  //    requests, but @import inside a <style> always fires the fetch).
  {
    type: 'google',
    href: 'https://fonts.googleapis.com/css2?family=Newsreader:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap',
  },

  // 2. Register the families with Tailwind 4 so .font-serif / .font-sans /
  //    .font-mono utilities resolve correctly AND the body picks up the
  //    brand sans via --default-font-family. This is the canonical
  //    Tailwind 4 mechanism (CSS-only — no JS config file in v4).
  {
    type: 'tailwind',
    id: '<brand>-tw-theme',
    content: `
      @theme {
        --font-sans: "<your sans>", ui-sans-serif, system-ui, sans-serif;
        --font-serif: "<your serif>", ui-serif, Georgia, serif;
        --font-mono: "<your mono>", ui-monospace, SFMono-Regular, Menlo, monospace;
        --default-font-family: "<your sans>", ui-sans-serif, system-ui, sans-serif;
      }
    `,
  },

  // 3. Belt-and-braces. The project loads Tailwind 4 twice (once at
  //    build via @tailwindcss/vite, once at runtime via the browser
  //    CDN); the build-time bundle sets its own :root variables that
  //    can shadow runtime @theme on first paint. This raw-CSS block
  //    re-pins the variables at :root so the runtime stack always wins.
  {
    type: 'style',
    id: '<brand>-font-stacks',
    content: `
      :root, :host {
        --font-sans: "<your sans>", ui-sans-serif, system-ui, sans-serif;
        --font-serif: "<your serif>", ui-serif, Georgia, serif;
        --font-mono: "<your mono>", ui-monospace, SFMono-Regular, Menlo, monospace;
        --default-font-family: "<your sans>", ui-sans-serif, system-ui, sans-serif;
      }
      html, body { font-family: var(--font-sans); }
      .font-serif { font-family: var(--font-serif); }
      .font-sans  { font-family: var(--font-sans); }
      .font-mono  { font-family: var(--font-mono); }
    `,
  },
],
```

The combination of entries 2 and 3 is what made the Tessera pass
work. Either alone failed: entry 2 alone left a window where the
build-time Tailwind's defaults still applied; entry 3 alone didn't
register utility classes for new families (e.g. a brand-specific
`.font-display`) that the runtime Tailwind would otherwise emit.

How to verify (after refresh):

- DevTools Network panel — you should see `200` responses from
  `fonts.googleapis.com/css2?...` and `fonts.gstatic.com/...woff2`
  matching your families.
- DevTools console: `document.fonts.forEach(f => f.family.includes('YourFont') && console.log(f.family, f.status))` — at least one weight should show `status: loaded`.
- `getComputedStyle(document.body).fontFamily` — starts with your
  sans family, not Geist or the system default.
- A test `<div class="font-serif">` — `getComputedStyle` starts
  with your serif family.
- `document.getElementById('<brand>-tw-theme')` and
  `document.getElementById('<brand>-font-stacks')` — both return
  `<style>` elements.

If `getComputedStyle` looks right but glyphs still show as
fallback, the font *file* isn't being downloaded. Check the
Network tab for failed `fonts.gstatic.com` requests (CSP /
ad-blocker / offline). The loader uses `@import` inside `<style>`
rather than `<link>` exactly to avoid one bug where Chromium drops
dynamically-inserted stylesheet links — if the request still
isn't being made, the cause is upstream of the loader.

#### 6.1.15 Self-hosted commercial fonts (Tiempos, Söhne, Recoleta, etc.)

For brands using a commercial typeface that isn't on Google
Fonts, the workflow is: put the font files directly in
`public/fonts/<brand>/<family>/`, then register one
`{ type: 'face' }` entry per weight/style in the theme's `fonts`
array pointing at `/fonts/<brand>/<family>/<file>`.

**Step 1 — Move the font files into `public/`.** Vite serves
`public/` at the site root, so anything under
`public/fonts/<brand>/<family>/` is reachable at the matching
URL:

```bash
mkdir -p public/fonts/<brand>
mv <wherever-the-foundry-shipped-them>/<family> public/fonts/<brand>/<family>
# Files are now at /fonts/<brand>/<family>/<file>
```

Don't symlink from inside the theme's own `fonts/` folder to
`public/` — symlinks break on Windows, get forgotten, and add a
mental layer between "where do these files live" and the deploy
artifact. A direct copy/move is dumber and more durable.

`.woff2` is the production target — it's ~50% smaller than `.otf`
and ~30% smaller than `.woff`. If the foundry only ships `.otf`,
move them as `.otf` for v0 and convert to `.woff2` for production
(`fonttools` or `woff2_compress`).

**Step 2 — `@font-face` entries.** Each weight × italic gets its
own entry. A small helper keeps the theme readable:

```js
const FONT_DIR = '/fonts/<brand>/<family>';
const face = (family, weight, italic, file, format='woff2') => ({
  type: 'face',
  family,
  weight,
  style: italic ? 'italic' : 'normal',
  display: 'swap',
  sources: [{ url: `${FONT_DIR}/${file}`, format }],
});

const fonts = [
  face('My Display', 400, false, 'MyDisplay-Regular.woff2'),
  face('My Display', 400, true,  'MyDisplay-RegularItalic.woff2'),
  face('My Display', 500, false, 'MyDisplay-Medium.woff2'),
  face('My Display', 500, true,  'MyDisplay-MediumItalic.woff2'),
  face('My Display', 600, false, 'MyDisplay-Semibold.woff2'),
  face('My Display', 600, true,  'MyDisplay-SemiboldItalic.woff2'),
  // … any other families …
];
```

**Step 3 — Put the new family first in the font stacks.** Both
the `tailwind` `@theme` entry and the `style` runtime override
need it. Fall back to your prior choice (a Google Fonts family
or system serif) for the moment between `font-display: swap`
firing and the woff2 finishing:

```js
// Inside the `tailwind` entry's @theme block
--font-serif: "My Display", "Newsreader", ui-serif, Georgia, serif;
--font-display: "My Display", "Newsreader", ui-serif, Georgia, serif;
```

**Step 4 (optional) — Multiple optical-size cuts.** Foundries
that ship distinct optical-size masters (Tiempos: Fine /
Headline / Text · Söhne: Halbfett / Buch) register each as its
own font-family name and override the appropriate display tokens
to use the right one. Tessera does this with `Tiempos Fine` for
hero-scale display (60+px) and `Tiempos Headline` for the rest:

```js
const FONT_DISPLAY = 'font-serif';   // Tiempos Headline (default)
const FONT_FINE    = 'font-fine';    // Tiempos Fine — hero-scale only

const T = {
  displayHero: `${FONT_FINE}    font-medium text-[76px] …`,
  displayXL:   `${FONT_DISPLAY} font-medium text-5xl   …`,
  // …
};
```

With matching `--font-fine` registered in `@theme` and a
`.font-fine { font-family: var(--font-fine); }` rule in the
runtime CSS override.

**Worked example:**
[Tessera's `tessera-theme.js`](./examples/themes/tessera/tessera-theme.js) registers 12 Tiempos faces
(6 Headline + 6 Fine, weights 400/500/600 × roman/italic) backed
by font files directly in `public/fonts/tessera/tiempos/`. The 17
brand tokens use Tiempos Headline by default; `displayHero` and
`displayItalicHero` are overridden to use Tiempos Fine.

#### 6.1.2 Variable fonts and the `opsz` (optical size) axis

If the design system uses a **variable** display font (Newsreader,
Source Serif 4, Recursive, Inter, etc.) and the rendered headings
look thinner / more spread than the design at large sizes (76px,
60px, 48px), the cause is almost always the optical-size axis.
Variable fonts ship multiple **optical-size masters** — different
glyph designs optimized for different rendering sizes — exposed
on an `opsz` variation axis (typically 6..72).

The design mockup, when it loads the woff2 file directly
(`format("woff2-variations")`), pulls the full variable font and
the browser auto-switches glyphs by rendered size. Google Fonts'
default CSS query *does not* include the opsz axis — you get one
master, stretched up to whatever px the heading is.

The fix is in the Google Fonts URL:

```text
// WRONG — no opsz axis; all sizes use the same baseline master
?family=Newsreader:wght@400;500;600

// RIGHT — explicit opsz range alongside wght (and ital for italic faces)
?family=Newsreader:ital,opsz,wght@0,6..72,400..700;1,6..72,400..700
```

Pair the URL change with a CSS rule that tells the browser to
auto-pick the optical size from the rendered text size (most
modern browsers default to this, but stating it explicitly avoids
regression):

```css
:where(.font-serif, .font-display) { font-optical-sizing: auto; font-synthesis: none; }
```

How to detect this in the wild:
- Hero headings at 60–80px look "thinner / more spread" than the
  design mockup.
- Lowercase letters in body text look slightly heavier or
  narrower than expected — same axis, in the other direction.
- Different rendered sizes look like the *same* glyph design just
  scaled — a sure sign opsz is missing.

This gotcha shows up only for fonts that ship optical-size
masters. Static fonts (Inter, IBM Plex Sans, IBM Plex Mono, most
sans families) don't have an opsz axis; for those the simpler
`wght@400;500;600` URL is correct. Check the font's variable-font
documentation: if it lists an `opsz` axis, request it.

What this lets you cut from `index.css.additions`:

- `@font-face` declarations — move to `fonts: [{ type: 'face', … }]`.
- Google Fonts `<link>` tags in the consuming site's `index.html`
  — move to `fonts: [{ type: 'google', href }]`.
- Tailwind `@theme` font-family extensions in the site's CSS —
  move to `fonts: [{ type: 'tailwind', content }]`.

What remains in `index.css.additions`:

- Brand surface utilities that can't be Tailwind classes.
- Global resets the brand requires.
- Any CSS that must apply *before* React mounts (rare).

#### 6.1.3 Fonts in a theme published through the connector

A published theme's `fonts` list is loaded on the site for signed-in and signed-out visitors alike, but the
server accepts only three entry types, and **refuses `tailwind` and `style` entries**: a `@theme` block or raw
CSS would not reach signed-out visitors. So §6.1.1's `tailwind` + `style` pair is for themes registered in code
only; a published theme names its families directly in classes (`font-['Harbor_Sans',system-ui,sans-serif]`).

| Type | Allowed |
|---|---|
| `google`, `css` | a stylesheet `href` on `https://fonts.googleapis.com` or `https://fonts.bunny.net` |
| `face` | `family` (letters, digits, spaces, `-`, `_`), `weight` (`400`, `"100 900"`, `normal`, `bold`), `style`, `display` (set it: a face with no `display` gets a warning; `swap` shows text while the font loads), and `sources` of `{ url, format }`, each url a draft file (`"./fonts/x.woff2"`) or https on `fonts.gstatic.com` or `fonts.bunny.net`, format `woff2`, `woff`, `truetype` or `opentype` |

1. **Copy the files from the design system:**
   `file_copy { from: { app: "<design system>" }, to: { theme_draft: "<name>" }, paths: ["fonts/"] }`. The paths
   stay the same. A font the design system doesn't have: `file_import` with its Google Fonts address and
   `into: { theme_draft }` stores the files and returns the `fonts` entries ready to paste; `upload_link` asks
   the user for their own.
2. **Declare a face per file**, naming the file as `./<path>`:

   ```json
   "fonts": [
     { "type": "face", "family": "Harbor Sans", "weight": 400, "display": "swap",
       "sources": [{ "url": "./fonts/harbor-sans-regular.woff2", "format": "woff2" }] },
     { "type": "face", "family": "Harbor Sans", "weight": 700, "display": "swap",
       "sources": [{ "url": "./fonts/harbor-sans-bold.woff2", "format": "woff2" }] }
   ]
   ```

3. **Use the family by name** in classes, and put the body face on `layout.styles[0].outerWrapper` (and on each
   layout variant) so everything inherits it (§3.1.59).

A preview doesn't show the draft's own files (fonts, the logo image): they are served once the theme is
published, so check them after `theme_publish` and `site_use_theme`, signed out too.

---

## 7. README.md

One paragraph for the brand identity at a glance, plus a catalog of
named variants:

```markdown
# <Brand> theme

<One-paragraph summary of the brand: surfaces, ink, accents, vibe.>

## Variants

- `layout.styles`: `default` · `app` · `bare`
- `layoutGroup.styles`: `content` · `header` · `auth` · `footer`
- `button.styles`: `default` · `plain` · `active` · `danger`
- `dataCard.styles`: `default` · `compact` · `hero`
- `pill` colors: `default`, `zinc`, `blue`, `green`, `amber`, `red`, `slate`

## Primitives this theme styles

<list of primitives with non-default treatments>

## Primitives this theme does NOT style

<list of primitives the brand declined; live sites inherit the codebase default for these>

## Custom additions

- `columnTypes.<name>` (if any)
- `pageComponents.<name>` (if any)
- `_shared.css` surface utilities required: `.tny-pane`, `.tny-card`
- Tailwind config additions: brand colors, fontFamily.display / .sans / .mono
```

---

## 8. theme.js skeleton

```js
// theme/theme.js
import icons from './icons';
// import pageComponents from './components';   // optional, only if the brand ships custom section components

const brandTheme = {
  // ----- Foundation -----
  textSettings: { options: { activeStyle: 0 }, styles: [ /* keys: §3.2 */ ] },
  Icons: icons,

  // ----- Composition -----
  layout:      { options: { activeStyle: 0, sideNav: {...}, topNav: {...} }, styles: [ /* default, app, bare, … */ ] },
  layoutGroup: { options: { activeStyle: 0 }, styles: [ /* content, header, auth, footer, … */ ] },

  // ----- Navigation -----
  topnav:        { options: { activeStyle: 0, maxDepth: 2 }, styles: [ /* keys: §3.2 */ ] },
  sidenav:       { options: { activeStyle: 0 },               styles: [ /* keys: §3.2 */ ] },
  navigableMenu: { options: { activeStyle: 0 }, styles: [ /* keys: §3.2 */ ] },
  nestable:      { options: { activeStyle: 0 }, styles: [ /* keys: §3.2 */ ] },
  logo:          { /* flat: keys in §3.2 */ },

  // ----- Interaction -----
  button:      { options: { activeStyle: 0 }, styles: [ /* default, plain, active, danger, … */ ] },
  input:       { options: { activeStyle: 0 }, styles: [ /* keys: §3.2 */ ] },
  multiselect: { options: { activeStyle: 0 }, styles: [ /* keys: §3.2 */ ] },
  tabs:        { options: { activeStyle: 0 }, styles: [ /* keys: §3.2 */ ] },
  switch:      { options: { activeStyle: 0 }, styles: [ /* keys: §3.2 */ ] },
  field:       { /* flat: keys in §3.2 */ },
  label:       { /* flat: keys in §3.2 */ },

  // ----- Overlays -----
  dialog: { /* flat: keys in §3.2 */ },
  modal:  { options: { activeStyle: 0 }, styles: [ /* keys: §3.2, §3.1.45 */ ] },

  // ----- Containers / atoms -----
  dataCard: { options: { activeStyle: 0 }, styles: [ /* keys: §3.2 */ ] },
  card:     { /* flat */ },
  pill:     { options: { activeStyle: 0 }, styles: [ /* keys: §3.2 */ ] },
  icon:     { /* flat: keys in §3.2 */ },

  // ----- Rich content / data -----
  lexical:  { options: { activeStyle: 0 }, styles: [ /* keys: §3.2 */ ] },
  avlGraph: { options: { activeStyle: 0 }, styles: [ /* keys: §3.2 */ ] },
  map:      { options: { activeStyle: 0 }, styles: [ /* keys: §3.2 */ ] },
  table:    { options: { activeStyle: 0 }, styles: [ /* keys: §3.2 */ ] },

  // ----- Pattern-level -----
  pages: {
    complexFilters:    { /* … */ },
    searchButton:      { /* … */ },
    searchPallet:      { /* … */ },
    sectionGroupsPane: { /* … */ },
  },
  datasets: {
    datasetsList: { /* … */ },
    metadataComp: { /* … */ },
  },
  auth: {
    authPages: { /* … — NOT auth.login / auth.signup, which nothing reads (see the §3.2 auth gotcha) */ },
  },

  // ----- Optional brand extensions -----
  columnTypes:    {},   // theme-registered column types (e.g. portrait_banner, stream_player)
  pageComponents: {},   // theme-registered page components
};

export default brandTheme;
```

The actual file,
[Tessera's `tessera-theme.js`](./examples/themes/tessera/tessera-theme.js),
is the worked example — open it side-by-side with this skeleton.

---

## 9. Verification

Translation is *done* when:

1. Every primitive the design system depicted on
   `components.html` has a matching `styles[0]` (or flat overlay)
   in `theme.js`, and **every key in the codebase
   `.theme.{js,jsx}` source for that primitive is present**.
2. Every variant the design system depicted (multiple button
   styles, multiple LayoutGroup recipes, etc.) has a corresponding
   `styles[1..n]` entry.
3. Every pattern-level theme depicted on `patterns.html` has a
   matching entry under `pages.*` / `datasets.*` / `auth.*`.
4. `theme/icons.js` exports a component for every icon name
   referenced in `theme/theme.js`.
5. `theme/tailwind.additions.js` declares every brand color / font
   family referenced by name (or the theme uses arbitrary values
   throughout and the README says so).
6. `theme/index.css.additions` declares every `@font-face` and
   every brand surface utility class string used in the theme.
7. A live DMS site loading the theme renders every primitive in a
   way that matches the design system's `components.html`. Walk a
   real page that uses each primitive and confirm visually.

### A common-failure checklist

If a live page looks off:

- **Element renders with the platform default colours.** A key
  you shipped doesn't match the component's API. Grep the source
  `.theme.{js,jsx}` for the expected key and rename.
- **TopNav / SideNav looks like Catalyst.** You shipped invented
  keys (`wrapper`, `inner`, `menu`, …) instead of the actual ones
  (`topnavWrapper`, `topnavContent`, `navitem`, `navitemActive`,
  …). See [§3.1](#31-the-topnav--sidenav-gap--invented-keys-silently-no-op).
- **Icon doesn't render.** The icon name in the theme isn't a key
  in `Icons`. Check capitalisation; React component or function
  expected.
- **A nested style appears with the wrong colour.** A `styles[N>0]`
  for `name: "dark"` didn't override the key, so it's inheriting
  from `styles[0]`. Add the missing key to the override.
- **Auth / dataset / pattern UI looks generic.** You didn't ship
  the `pages.*` / `datasets.*` / `auth.*` overlay. Check
  `patterns.html` for the matching mockup and produce the overlay.
- **Edit-mode hover outline never appears.** Your
  `sectionEditHover` / `sectionEditing` / `sectionHighlight` is
  missing `absolute inset-0` (or the parent `sectionEditWrapper` lost
  its `group` class). These keys are overlay divs, not classes on the
  section itself. See [§3.1.56](#3156-edit-mode-chrome--the-load-bearing-structure-for-hover--add-section).
- **Add Section button doesn't appear on hover between sections.**
  Same root cause — `sectionEditWrapper` needs `relative group` and
  `addSectionButton` needs `hidden group-hover:flex absolute -top-5`.
  If the pill appears but doesn't expand into "Add" text on hover,
  `addSectionIconWrapper` lost its nested `group/icon`. See §3.1.56.
- **Sections don't span multiple rows.** Your `rowspans` map is
  `{ "1": "row-span-1", … }` (flat strings) but the codebase reads
  `theme?.rowspans?.["1"]?.className` — needs
  `{ "1": { className: "" }, "2": { className: "md:row-span-2" }, … }`
  shape. Sizes already use that shape; rowspans is easy to overlook.
- **The library's look leaks through.** The most common failure, and
  silent: a key left out keeps the default, and the default is
  another brand (its paper color and grain, its band rules, its
  monospace nav labels, its cobalt links). In particular:
  `layout.outerWrapper` left out (the library's fill and grain);
  `layoutGroup` `content` without `"_replace": ["decorations"],
  "decorations": []` (its corner marks on every band); `logo` left
  out (the site is titled "Admin", with the library's mark); the
  `button` chrome styles (`navMobile`, `modalCancel`, `modalDelete`,
  `drawerClose`, `menuTrigger`, `themeToggle`) left out; `navMobile`
  written without `lg:hidden` (the menu button on the desktop); the
  `textSettings` size ladder left out (Card cells in the library's
  faces).
- **No grid.** Sections stack in one column, or sit in a narrow
  centered column: `pages.sectionArray` left out; `sizes` without
  `"_replace": ["sizes"]`; `defaultSize` missing (new sections one
  column wide); `container` and `gridSize` disagreeing (§3.1.55).
- **A class does nothing.** A space inside `[...]`; a leading-zero
  opacity; a class built from parts; a design-system token class
  (`bg-primary`) copied into a published theme without converting
  (§5.1).
- **Rich-text headings are in the wrong face.**
  `lexical.heading_h1..h6` not set (§3.1.5).

### 9.1 Checking, previewing and publishing through the connector

A theme is done when the live site looks like the design system: navigation, layout, bands, grid, sections and
controls. Through the connector, check it three ways: the server's check, a walk through the preview, and the
failure list above.

**`theme_check { name, design? }`** compares the draft with the design system. `design` is the design system's
static app (name, slug or id); leave it out when the site has one static app holding
`design-system/components.html` (with several, it checks the first and says so). It returns:

- **`problems`**: what a publish would refuse (a `<` in a value, a font host that isn't allowed, a `./` file
  the draft doesn't have, a name another site owns). Fix every one.
- **`warnings`**: the server's (a face with no `display`, say), and two kinds from the design system:
  - **a key the library doesn't read**: `topNav`, `TopNav` (it reads `topnav`), `sideNav`, `SideNav`
    (`sidenav`), `layoutgroup`, `LayoutGroup` (`layoutGroup`), `Layout` (`layout`), a top-level `sectionArray`
    (`pages.sectionArray`). Move it; as written it styles nothing.
- **warnings about keys nothing reads**, with or without a design system: in a `pages.sectionArray` style, the
  legacy `border` presets (only old sections read them: a card's shadow goes in `shadows`, §3.1.58), a
  singular `shadow`, and any key the section grid doesn't know; and keys written flat beside `styles` (or with
  no `styles` list) in `pages.sectionArray`, `button` and `textSettings`, which the library never reads.
  - **a key the design covers but the theme leaves at the library default**: `layout` and `layoutGroup` (when
    the design has `layouts.html`), `pages.sectionArray` (when it has `grid.html`), `topnav` and `sidenav`
    (from the nav demos, and from any page's chrome marked `data-dms="topnav"` / `"sidenav"`), and every
    `data-primitive` on `components.html`. A key counts as left at the default when it is missing, empty, or
    only has styles with nothing but a `name`.
- **`design_system`**: `{ app, checked: true, keys_left_at_default: [...] }`, the design system it compared with
  and the keys named in those warnings; or `{ note }` saying why none was checked. With design warnings, a
  `publish` field says what a publish would refuse.
- the version a publish would make, the versions already published, and how many classes the site's CSS gets.

Treat every design warning as a problem unless you looked at the default and it matches the brand. The check
only sees whether a key is set, not whether it is right: the preview walk is still needed.

**`theme_publish` enforces it.** While a key the design shows is left at the default, it refuses, naming the
keys. Write them. A key you keep at the default goes in `keep_default` **with its reason**:

```json
theme_publish { "name": "harbor", "keep_default": {
  "map": "the site has no map sections",
  "tabs": "components.html shows the library's underline tabs in the brand's ink: same look"
} }
```

The list form (`["map"]`) is refused, and so is a reason that says nothing. What counts as a reason:

- **The design shows the default's look**, and you compared them: name what you compared ("components.html's
  select is the library's grey outline select").
- **The site never shows it**: no map sections, no tabs on any page the design plans. Say which.

Not a reason: "ok", "fine", "default", "not needed", the key's own name, "ran out of time", "close enough"
(close isn't the design: write the key). The reasons come back in the publish result (`kept_default`,
`tell_the_user`): pass them on to the user. A key the library doesn't read (`topNav`) can't be kept: move it.

**`theme_preview { name, pattern?, page? }`** returns a link that shows a page of the site with the draft in
place of its theme, for the signed-in user only. Give it to the user; if you can open pages yourself, open it
too, and look at it the design skill's way
([`designing-a-dms-design-system.md` §8.2](./designing-a-dms-design-system.md#82-look-at-every-page-and-revise)):
`page_screenshot { path, as_user: true }` at both widths. Pick a page that exercises the theme (a header band,
content bands, several sections side by side, rich text with headings and a list, and, if the site has data, a
Card and a table); if none does, build one first
([`creating-pages-from-a-design-pattern.md`](./creating-pages-from-a-design-pattern.md)) or ask the user for one.
Then walk it:

| Look at | It should | If not, see |
|---|---|---|
| The page fill and body font | the brand's surface and face | `layout.outerWrapper` (§3.1.59) |
| The SideNav or TopNav | the brand's fill, items, active item | §3.1, §3.1.1 |
| An item under an open parent, when you are on its page | active at level 2; the parent's indicator open | `navitemSideActive_level_2`, `indicatorIconOpen` |
| The logo area | the site's name and mark, not "Admin" or the library's mark | `logo` |
| The phone width | the brand's menu button and menu | `mobileButtonStyle` and the `navMobile` button style |
| The bands | the design's surfaces; content beside the SideNav, not centered away | `layoutGroup`, `mr-auto` |
| Sections side by side | on the 12-column grid, with the brand's gutter | `pages.sectionArray` |
| A new section added in the editor | full width | `defaultSize` |
| Hovering a section in the editor | a brand-colored outline and Add pill | the edit-mode chrome keys (§3.1.56) |
| Rich text | headings, lists, quotes, links, rules as `theme.html` shows | `lexical` (§3.1.5, §3.1.6) |
| Buttons, selects, tabs, switches, dialogs | as `components.html` shows | §3.2 |

A preview doesn't show the draft's own files (fonts, logo image): check them after `theme_publish` and
`site_use_theme`, signed out too.

**Done, through the connector, when:**

1. `theme_check` reports no problems, and no warnings you haven't checked.
2. Every key the design system covers is set: `layout`, `layoutGroup` (every variant on `layouts.html`),
   `pages.sectionArray`, `topnav` and `sidenav` with their level-2 keys, `logo`, `textSettings`, `lexical`, and
   every `data-primitive` on `components.html`.
3. Every variant the design shows (button styles, band variants, Layout variants) is a named style.
4. The preview walk passes, with the user.
5. After `theme_publish` and `site_use_theme`, a signed-out visit (`page_screenshot { path }`) shows the fonts
   and the logo.

---

## 10. Reading list

Before translating, read in order:

1. **`brand-output/README.md`** — the brand's stated intent.
2. **[`designing-a-dms-design-system.md`](./designing-a-dms-design-system.md)**
   — the sibling skill that produced your input. Its §2 lists the
   primitive catalogue and each primitive's top-level theme key.
3. **This document** — the translation grammar.
4. **The [§3.2 lookup table](#32-the-lookup-table)** — the library's
   top-level theme registration (`defaultTheme`): which top-level key each
   primitive lives under, its keys, and the pattern-level entries
   (`pages.*`, `datasets.*`, `auth.*`).
5. **The library's theming guide** ([copy](./examples/documentation/THEMING_GUIDE.md)) — the
   canonical theming reference inside the codebase. More
   mechanical than this skill; covers the conversion process for
   adding a *new* primitive to the theme system. Useful for
   understanding the contract from the component-author's side.
6. **The themes-layer guide** ([copy](./examples/themes/CLAUDE.md)) — the "configure the Card, don't
   write a new component" philosophy. Important for understanding
   why the Card primitive is the workhorse and gets the most theme
   attention.
7. **[AVAIL's `theme.js`](./examples/themes/avail/theme.js)** and **[the WCDB theme folder](./examples/plugins/wcdb/theme/wcdb_theme.js)** —
   two existing themes that demonstrate full theme overlays.
8. **[Tessera's `tessera-theme.js`](./examples/themes/tessera/tessera-theme.js)** — the worked example
   for this skill, paired with [Tessera `design_system_v2/`](./examples/themes/tessera/design_system_v2/README.md)
   as input.

---

## Appendix — quick reference cheat sheet

```
Theme shape:  { options: { activeStyle }, styles: [{ name, …classKeys }] }
              (or flat object for legacy primitives)
Style 0:      Complete default. Every key the component reads must exist here.
Styles 1+:    Sparse overrides. Missing keys inherit from styles[0].
Read via:     getComponentTheme(theme, 'foo.bar', activeStyle)
Values are:   Tailwind class strings (or icon-name strings, or sub-objects)

Where the keys come from:
  §3.2 of this skill (copied from the library's defaults:
  each component's <Foo>.theme.{js,jsx}, the defaultTheme registration
  map, textSettings, and each pattern's defaultTheme)

Through the connector:
  theme_draft_write { name, theme, files } → theme_check { name, design? }
  → theme_preview (walk it, page_screenshot) → theme_publish { name, keep_default? }
  → site_use_theme { name, pattern? }. Literal values only (§5.1); fonts are
  google / css / face entries, draft files via file_copy (§6.1.3).

Ships in (repo):
  theme/
  ├── README.md
  ├── theme.js                ← the complete overlay
  ├── icons.js
  ├── icons/
  ├── tailwind.additions.js
  └── index.css.additions

The biggest single primitive to translate:    dataCard (largest key set)
The most far-reaching single artifact:        textSettings.styles[0]
The two primitives that bit Tessera v1:       TopNav, SideNav
                                              (invented keys silently no-op)
The thing that breaks if you forget it:       Icons map
The rule that keeps it honest:                read the .theme file first
```
