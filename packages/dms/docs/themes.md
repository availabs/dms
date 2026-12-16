# Themes: write one, preview it, publish it, use it

A **theme** decides how a DMS site looks: its navigation, page layout, sections and every control. It is a JSON
object of Tailwind class strings, keyed by component (`layout`, `topnav`, `sidenav`, `button`, ...). You write it
as a **draft** on the site, look at it on a real page, then **publish** it. Publishing turns the draft into a
versioned **theme plugin** that any page pattern on the site can use. Visitors who aren't signed in get its CSS too.

Everything goes through the API. You need no files on disk and no build step.

**How to write the theme is in [theme/index.md](./theme/index.md)**: seven short docs, from the design system's
pages to every key and the checks. Start from a design system ([design-systems.md](./design-systems.md)); a theme
written without one leaves most of the site in the library's look.

## Steps

1. **Write the draft.** `theme_draft_write { name, theme, files? }`
   - `name` is the theme's name for good: lowercase letters, digits and `_` (`harbor`, `city_parks`).
   - `theme` replaces the whole theme each time. Read it back with `theme_draft_read { name }`.
   - A draft the server can't accept is refused with the reason, and nothing is stored.
   - The answer lists `publish_blockers`, such as a `./` file not added yet, and `warnings`.
2. **Check it.** `theme_check { name, design? }` gives the problems a publish would refuse, the version it would make
   and the versions already published. Compared with the design system, it also warns about misnamed keys
   (`topNav` for `topnav`) and about keys the design covers that the theme leaves at the default.
3. **Preview it.** `theme_preview { name, pattern?, page? }` returns a link. Give it to the user, who opens it
   signed in. The page shows the draft in place of its theme, for that user only.
4. **Publish it.** `theme_publish { name }` builds version `1.0.0`, then `1.1.0`, and so on. A version never
   changes once published. With a design system on the site, it refuses while a key the design shows is left
   at the library default; write it, or name it in `keep_default` ([theme/checking.md](./theme/checking.md)).
5. **Use it.** `site_use_theme { name, pattern? }` switches the site to the latest version (or the `version`
   you give) and selects the theme on the page pattern.

To change a theme later, edit the draft, preview it, publish again, then run `site_use_theme`. Until you
switch it, the site keeps the version it has.

To build pages that use the theme, read [pages.md](./pages.md). `pattern_create { theme }` makes a pages pattern
with the theme already switched on.

## Who may

| Step | Needs |
|---|---|
| Write, read, check, preview, publish | Manage Themes on the site |
| `site_use_theme` | Activate Plugins on the site, and Edit Pattern on the pattern |

A site admin has all of these.

## The rules the server enforces

- **Values are literal.** The site's CSS is compiled from the class strings themselves: write `bg-[#0b3d5c]`,
  `text-[15px]`, `font-['Harbor_Sans']`. Tokens from a `@theme` block (`bg-primary`) style nothing for visitors,
  and a `fonts` entry of type `tailwind` is refused. Never build a class from parts.
- **Files of the draft** go in `files` as base64 under a path (`"fonts/harbor-sans.woff2": "<base64>"`) and are
  named in the theme as `"./fonts/harbor-sans.woff2"`. Allowed: woff2, woff, ttf and otf fonts; png, jpg, gif,
  webp, avif and svg images; at most 1 MB a file, 40 files and 4 MB a draft. An SVG must be a plain drawing: no
  script, no `on…` attributes, nothing loaded from elsewhere. Pass `null` for a path to remove it. A preview
  doesn't show the draft's own files: they are served once the theme is published.
- **Getting the files:** `file_copy` from the design system (fonts and the logo it already has), `file_import`
  for a Google Font (it returns the `fonts` entries) or an image at an https address, `upload_link` for the
  user's own ([files-in.md](./files-in.md)).
- **Fonts:** `google` and `css` stylesheets from `fonts.googleapis.com` or `fonts.bunny.net`; `face` entries from a
  draft file, `fonts.gstatic.com` or `fonts.bunny.net`. Nothing else.
- **A theme is data, never code.** Refused: `<` anywhere; a `javascript:` or `vbscript:` URL, or a `data:` URL
  that isn't an image; `__proto__`, `constructor` or `prototype` as a key; a string over 8,000 characters, or a
  theme over 1 MB.

## How publishing works

The server builds the release itself from the draft, as a plugin with `contributes.themes: [<name>]`:

- `theme.mjs`, a fixed module that carries the theme only as JSON text;
- `classes.txt`, every class in the theme, which the site's CSS is compiled from;
- `index.json`, listing every file with its size and sha512.

Publishing doesn't change any site. A site uses the theme once `site_use_theme` switches it to a version, and
it keeps that version until it is switched again.

The name belongs to the site that first published it. Another site's draft with the same name is refused, so
rename that draft.
