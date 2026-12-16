# Theme, step 2: from token classes to literal classes

The design system writes `bg-primary`; the theme writes `bg-[#1f4e79]`. The live site compiles its CSS from the
theme's class strings and knows nothing of the design system's `@theme` block, so every token class is
rewritten as the value it stands for. Everything else in a class string (`flex`, `gap-2`, `md:col-span-6`,
`hover:`, `focus-visible:`) is copied as it is.

## Read the tokens

`static_app_read_file { app, path: "tokens.js" }`. Make a table of every token and its value before you write a
single key. Use it for every conversion below.

## The conversion

| Design class | Token | Theme class |
|---|---|---|
| `bg-primary`, `text-primary`, `border-primary` | `--color-primary: #1f4e79` | `bg-[#1f4e79]`, `text-[#1f4e79]`, `border-[#1f4e79]` |
| `hover:bg-primary-hover` | `--color-primary-hover: #163a5c` | `hover:bg-[#163a5c]` |
| `bg-primary/10` | `--color-primary` | `bg-[#1f4e79]/10` |
| `text-ink`, `text-ink-muted` | `--color-ink`, `--color-ink-muted` | `text-[#1d2a33]`, `text-[#5b6770]` |
| `border-line` | `--color-line: #d9dee2` | `border-[#d9dee2]` |
| `font-display` | `--font-display: "Harbor Serif", Georgia, serif` | `font-['Harbor_Serif',Georgia,serif]` |
| `text-h2` | `--text-h2: 2rem`, `--text-h2--line-height: 1.2` | `text-[2rem] leading-[1.2]` |
| `rounded-card` | `--radius-card: 12px` | `rounded-[12px]` |
| `rounded-t-card` | `--radius-card: 12px` | `rounded-t-[12px]` |
| `shadow-card` | `--shadow-card: 0 1px 2px rgb(0 0 0 / .08)` | `shadow-[0_1px_2px_rgb(0_0_0_/_.08)]` |
| `p-4`, `gap-6` | `--spacing: 0.25rem` (the default) | `p-4`, `gap-6`, unchanged |

Rules that bite:

- **No spaces inside `[...]`.** A space ends the class: `font-[Harbor Serif]` is two broken classes and no font.
  Write spaces as `_`: `font-['Harbor_Serif',Georgia,serif]`, `shadow-[0_1px_2px_rgb(0_0_0_/_.08)]`.
- **No leading zero in an opacity:** `/5`, never `/05`. The live compiler emits nothing for `/05`, and a border
  then falls back to the text color: a dark line where a faint one was meant.
- **Never build a class from parts.** Every class must appear whole in the theme. The CSS is compiled from the
  text of the theme, not from what the page assembles.
- **If `--spacing` is not `0.25rem`,** convert each spacing class: with `--spacing: 0.3rem`, `p-4` becomes
  `p-[1.2rem]`.
- **A color with opacity in a variant:** `hover:bg-[#1f4e79]/90` is fine.

## Fonts

Fonts go in the theme's `fonts` list, loaded on the site for signed-in and signed-out visitors alike.

1. **Copy the files from the design system:**
   `file_copy { from: { app: "<design system>" }, to: { theme_draft: "<name>" }, paths: ["fonts/"] }`. The
   paths stay the same. (A font the design system doesn't have: `file_import` with its Google Fonts address and
   `into: { theme_draft }` stores the files and returns the `fonts` entries ready to paste:
   [files-in.md](../files-in.md).)
2. **Declare a face per file,** naming the file as `./<path>`:

   ```json
   "fonts": [
     { "type": "face", "family": "Harbor Sans", "weight": 400, "display": "swap",
       "sources": [{ "url": "./fonts/harbor-sans-regular.woff2", "format": "woff2" }] },
     { "type": "face", "family": "Harbor Sans", "weight": 700, "display": "swap",
       "sources": [{ "url": "./fonts/harbor-sans-bold.woff2", "format": "woff2" }] }
   ]
   ```

3. **Use the family by name** in classes: `font-['Harbor_Sans',system-ui,sans-serif]`.

Also allowed: a Google Fonts or Bunny Fonts stylesheet (`{ "type": "google", "href": "https://fonts.googleapis.com/css2?family=..." }`),
and faces from `fonts.gstatic.com` or `fonts.bunny.net`. The server refuses any other host, and refuses `tailwind`
and `style` entries: a `@theme` block or raw CSS would not reach signed-out visitors.

Limits: woff2, woff, ttf, otf fonts and png, jpg, gif, webp, avif, svg images; 1 MB a file, 40 files and 4 MB a
draft. An SVG must be a plain drawing (no script, no `on…` attributes, nothing loaded from elsewhere). A preview
doesn't show the draft's own files; they are served once the theme is published, so check fonts after
`theme_publish`.

### The page's own font

The body text of the site takes its font from the layout. Put the body face on `layout.styles[0].outerWrapper`
(and on each layout variant) so everything inherits it:
`"outerWrapper": "bg-[#f6f3ee] text-[#1d2a33] font-['Harbor_Sans',system-ui,sans-serif]"`.

## The logo

The logo is the `logo` key, a flat object. Copy the design system's logo into the draft
(`file_copy { from: { app }, to: { theme_draft }, paths: ["images/logo.svg"] }`), then name it like a font. PNG,
JPG, WebP or a plain SVG all work: the logo is drawn with `<img>`, so an SVG runs nothing.

```json
"logo": {
  "img": "./images/harbor-logo.png",
  "imgClass": "h-8 w-auto",
  "title": "Harbor Health",
  "titleWrapper": "font-['Harbor_Serif',Georgia,serif] text-[20px] text-[#0b3d5c]",
  "logoWrapper": "flex w-full items-center gap-3 h-16 px-5",
  "linkPath": "/"
}
```

Set `title` and `titleWrapper` even with an image: the default title is the library's, in the library's face.
Without an image, set `logoAltImg` to `"hidden"`, or the library's own mark shows next to your title.

## Icons

A theme can't add icons. Every icon setting takes the **name** of an icon the library has
(`"indicatorIcon": "ChevronDown"`); the design system's `theme.html` lists them. Color and size icons with
classes on the key that wraps them (`indicatorIconWrapper`, `menuIconSide`, `navIcon`, `icon.icon`).

## Rules that won't carry

Anything in the design system's `_shared.css` beyond `@font-face` can't go into a theme. For each such rule, either
write it as classes (Tailwind's arbitrary properties go far: `[background:linear-gradient(...)]`), or drop it
and tell the user what the live site will show instead. The design system's `README.md` should list them.

Next: [layout.md](./layout.md).
