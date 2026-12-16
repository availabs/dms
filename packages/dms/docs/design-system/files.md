# Design system, step 3: the files

A design system is a static app ([static-apps.md](../static-apps.md)). `design_create` writes every file below
as a grey wireframe, and `DIRECTION.md` from the direction you give it ([direction.md](./direction.md)); you change them with `static_app_write_file { app, path, content }` and read them back with
`static_app_read_file`. Keep the names: the check and the theme step look for them.

```
DIRECTION.md                  the direction: central idea, signature details, type and color, references, what it is not
index.html                    overview: brand summary, a link to every page (the app's entry)
README.md                     the brief; what the theme is and isn't designed for; which pages prove it
dms-app.json                  {"name": "Harbor design system", "entry": "index.html", "kinds": []}
tokens.js                     the ONE @theme block
_shared.css                   @font-face, and the few rules Tailwind can't express
ds-nav.js                     the ONE navigation widget; every page loads it
design-system/theme.html      color, type, icon and spacing tokens
design-system/layouts.html    Layout and LayoutGroup variants, the wrapper-class table, section widths
design-system/grid.html       the section column grid
design-system/components.html every UI primitive, brand-skinned
design-system/patterns.html   composed patterns
pages/<name>.html             one or more example pages, on the grid
fonts/*.woff2                 optional: the brand's font files
```

## The page skeleton

Every HTML page has this shape; `design_create` writes every page this way. Paths are relative; a page in a
folder goes up one level with `../`.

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

- **The order is fixed:** `tokens.js` and `/_app/_dms/tailwind.js` in `<head>`, `ds-nav.js` last in `<body>`.
  Tailwind must find the tokens when it starts; the nav runs once the page's slots exist.
- **Tailwind comes from the site.** `/_app/_dms/tailwind.js` is Tailwind's in-browser compiler, served by the
  DMS server beside the bridge. It is the one absolute path. Don't load Tailwind, fonts or anything else from a
  CDN: the content origin refuses other origins.
- **No framework, no build step.** Plain HTML. The only scripts are the three above, plus at most one small
  inline script per page to flip a static open/closed state.
- **Real content.** Real names, numbers and sentences, in the brand's voice. Lorem ipsum hides how the type
  really behaves.
- **The bridge is not needed.** A design system reads no records. Leave `/_app/_dms/bridge.js` out unless a page
  really shows data.

## `tokens.js`: the one `@theme` block

The tokens are the design system's contract with the theme step. Keep exactly one copy, in `tokens.js`:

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

Keep these names; change only the values. Add more tokens if the brand needs them, with the same prefixes
(`--color-`, `--font-`, `--text-`, `--radius-`, `--shadow-`).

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
| `--font-display` | `font-display` | headings |
| `--font-body` | `font-body` | everything else |
| `--font-mono` | `font-mono` | code and figures |
| `--text-display`, `--text-h1`, `--text-h2`, `--text-h3`, `--text-body`, `--text-small`, `--text-caption` | `text-h1`, ... | the type scale; each has a `--text-<name>--line-height` |
| `--spacing` | `p-4`, `gap-6`, `mt-2`, ... | the spacing unit: every spacing class is a multiple of it |
| `--radius-control`, `--radius-card` | `rounded-control`, `rounded-card` | corner radius of controls and of cards |
| `--shadow-card` | `shadow-card` | the card shadow |

- **Font stacks end in a generic family:** `"Harbor Sans", system-ui, sans-serif`.
- **Leave `--spacing` at `0.25rem`** unless the brand truly needs another unit. The live site's `p-4` is always
  1rem; a different unit means every spacing class has to be converted in the theme step.
- **More type styles** (an eyebrow, a lede, a big figure) go in as more `--text-<name>` tokens. See
  [theme_page.md](./theme_page.md) for how many is right.

### Every class uses a token

Write `bg-primary`, `text-ink-muted`, `font-display`, `text-h2`, `rounded-card`. Don't write `bg-[#1f4e79]`,
`text-[#555]` or `style="color: ..."`: a value written inline can't change with the brand, and the theme step
can't tell which token it meant. Plain Tailwind utilities that are not brand choices are fine: `flex`,
`grid-cols-12`, `gap-2`, `w-full`, `hidden`, `md:col-span-6`. An arbitrary **length** is fine where no
token fits (`max-w-[1200px]`, `h-[72px]`). An arbitrary **color, font, shadow or type size** is not:
`bg-[#1f4e79]`, `font-['Inter']`, `shadow-[0_1px_2px_...]` and `text-[13px]` all fail `design_check`. A type
size you need is a `--text-<name>` token ([theme_page.md](./theme_page.md)).

Tailwind opacity on a token is fine (`bg-primary/10`). Write it without a leading zero: `/5`, never `/05`.

## `_shared.css`

Two things only:

1. **`@font-face`** for the brand's fonts (below).
2. **A rule Tailwind can't express**, if you can't live without it. The live theme is class strings only, so
   such a rule will **not** reach the site. Note each one in `README.md` with what the theme will do instead.

Every page links it: `<link rel="stylesheet" href="../_shared.css">` (no `../` from `index.html`).

## Fonts

The content origin loads fonts only from the app's own files. A page can't link Google Fonts or any other host.
Store the font files in the app instead ([files-in.md](../files-in.md)):

1. **Get the files.**
   - **A Google Fonts, Fontsource or Bunny font:** `file_import` with the stylesheet's address
     (`https://fonts.googleapis.com/css2?family=Fraunces:wght@400;700&display=swap`). The server stores the
     latin woff2 files under `fonts/` and answers with `font_face_css`, ready for step 3.
   - **The user's own font files:** `upload_link`, and the user drops them on the page it gives.
   - **Files you already have as bytes:** `static_app_write_file` with `encoding: "base64"`, as
     `fonts/<name>.woff2`.

   Use `.woff2` where you can (`.woff`, `.ttf` and `.otf` work too), and check the license allows web use.
2. **Check they arrived:** `static_app_list_files`.
3. **Declare them** in `_shared.css`, by a path relative to `_shared.css`:

   ```css
   @font-face { font-family: "Harbor Sans"; src: url("fonts/harbor-sans-regular.woff2") format("woff2");
                font-weight: 400; font-display: swap; }
   @font-face { font-family: "Harbor Sans"; src: url("fonts/harbor-sans-bold.woff2") format("woff2");
                font-weight: 700; font-display: swap; }
   ```

4. **Name it in the tokens:** `--font-body: "Harbor Sans", system-ui, sans-serif;`.

If the brief names no font and the user has none, use system stacks. The theme step copies the same files into
the theme with `file_copy` ([theme/tokens_to_classes.md](../theme/tokens_to_classes.md)).

## Images and the logo

- **The user's logo or photos:** `upload_link { into: { app }, note: "Your logo (SVG or PNG)" }`. They arrive in
  `images/`.
- **An image at a public address:** `file_import`.
- **A simple mark you draw yourself:** write it as SVG text, `images/mark.svg`, with `static_app_write_file`.
  Shapes, paths, gradients and text only: no script, no event attributes, nothing loaded from elsewhere.

Show images with `<img src="../images/logo.svg">` (a relative path), never pasted into the page. The logo goes
in the page's own logo slot (`data-dms="logo"`) on every page, and the theme uses the same file
(`file_copy`, then `logo.img`).

## Markers: what `design_check` reads

Mark the structure with `data-` attributes. They cost nothing on screen and let `design_check` and
`theme_check` test the pages. `design_create` writes them; keep them when you restyle.

| Attribute | On | Meaning |
|---|---|---|
| `data-layout="<variant>"` | the Layout's outer element, on every page | the Layout variant this page uses; must be one of the `data-layout-variant` samples on `layouts.html` |
| `data-layout-group="<variant>"` | each band's `wrapper1` | the LayoutGroup variant; must be one of the `data-group-variant` samples on `layouts.html` |
| `data-section-grid` | each section grid container | the grid sections sit on: `grid grid-cols-12 gap-0` |
| `data-section` and `data-size="<size>"` | each section | a section, and its size from `grid.html`; class `col-span-12 md:col-span-<size>` (`col-span-12` alone for 12) |
| `data-primitive="<key>"` | the section showing a primitive, on `components.html` | which theme key it documents (`button`, `sidenav`, ...) |
| `data-level="<n>"` | each item of a TopNav or SideNav demo | its depth: 1, 2, 3 |
| `data-active` | the active item of a nav demo, at every level that has one | the active state |
| `data-indicator` | the expand/collapse icon of a nav item with children | the indicator state |
| `data-dms="topnav"`, `"sidenav"`, `"logo"` | the page's own TopNav, SideNav and logo | the page's live chrome; a page showing `topnav` or `sidenav` makes `theme_check` expect the theme to style it |
| `data-layout-variant="<name>"` | each Layout sample on `layouts.html` | a Layout variant the brand ships |
| `data-group-variant="<name>"` | each LayoutGroup sample on `layouts.html` | a band variant the brand ships |
| `data-wrapper-table` | the wrapper-class table on `layouts.html` | |
| `data-section-width` | the regular / full-width table on `layouts.html` | |
| `data-grid data-grid-size="12" data-grid-spans="12 9 8 6 4 3"` | the spec on `grid.html` | the grid's columns and sizes; `design_check` reads the sizes from here |
| `data-ds-nav="topnav"`, `"sidenav"`, `"counter"`, `"footer"` | empty slots in a page's chrome | `ds-nav.js` fills them from its page list ([navigation.md](./navigation.md)) |
| `data-signature="<marker name>"` | the element carrying a signature detail from `DIRECTION.md`, on any page; several names space-separated | each detail must show on at least one page ([direction.md](./direction.md)) |
| `data-wireframe="banner"`, `"logo"`, `"image"` | the scaffold's WIREFRAME line and its placeholder boxes | put there by `design_create`; **remove every one** as you redesign: `design_check` fails a page that still has one |

Only `ds-nav.js` marks a link `aria-current="page"`, one per page, in its floating panel. Never write
`aria-current` in a page; mark an active demo item `data-active`.

## `README.md`

One short file: that the system starts from `DIRECTION.md` (link it); the brand in a paragraph; the brief or handoff it follows; the primitives and layouts the
theme is designed for and those it is not; which example pages prove it; every rule in `_shared.css` that will
not carry over; anything in the brief you decided against, and why.

Next: [navigation.md](./navigation.md).
