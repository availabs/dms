# Getting files in: logos, images and fonts

An agent working through the DMS connector has no disk. It can't read the user's files, take an attachment into a
tool, or download a font. Four routes get bytes into a static app (a design system) or a theme draft.

| You have | Use | What happens |
|---|---|---|
| The user has the file (a logo, photos, font files) | `upload_link { into, note? }` | You get a link to an upload page on the site. The user opens it, signed in, and drops the files |
| A public https address (a font, an image the user linked) | `file_import { url, into, path? }` | The server fetches the file and stores it |
| A font from Google Fonts, Fontsource or Bunny | `file_import` with the stylesheet's address | The server stores the font files and gives you the `@font-face` text or the theme's `fonts` entries |
| A simple mark you can draw | `static_app_write_file` with SVG text | You write the file yourself |
| The file is in the design system and the theme needs it, or the other way | `file_copy { from, to, paths? }` | The file is copied; the path stays the same |

`into` (and `from` / `to`) is `{ "app": "<static app>" }` or `{ "theme_draft": "<draft name>" }`. A theme draft has
to exist before files go into it: write it first with `theme_draft_write`.

## What comes in

- **Fonts:** woff2, woff, ttf, otf. **Images:** png, jpg, webp, gif, svg, ico.
- The server judges each file by its bytes, not by its name. A file that isn't one of these is refused.
- **Size:** 5 MB a file for a static app; 1 MB a file for a theme draft (40 files, 4 MB in all).
- **SVG:** only a plain drawing. No `<script>`, no `on…` attributes, no `<foreignObject>`. Nothing may load
  from elsewhere: every `href` is `#id` or a `data:image/…` URL, and every CSS `url()` is `#id`.
- A theme draft takes no `.ico`.

## Upload link: the user's own files

```
upload_link { "into": { "app": "design" }, "note": "Your logo (SVG or PNG)" }
→ { "url": "https://<site>/auth/upload?link=…", "expires_at": "…", "tell_the_user": "…", "then": "…" }
```

1. Give the user `url` and say what to upload. The link is for the account you work as. It stops working
   after 30 minutes.
2. The user opens it in a browser where they are signed in to the site, and drops the files.
3. Images go in `images/` and fonts in `fonts/`, unless you passed `folder`. Names are lowercased, with `-` for
   spaces: `Our Logo.PNG` becomes `images/our-logo.png`.
4. When the user says they are done, see what arrived: `static_app_list_files` or `theme_draft_read`.

Each file is checked again when it arrives: the user still needs the right to change the target.

## Import: a file at a public address

```
file_import { "url": "https://example.org/brand/logo.png", "into": { "app": "design" }, "path": "images/logo.png" }
```

- **https only.** No private, local or cloud-metadata addresses; every redirect is checked the same way.
- **Limits:** 5 redirects, 15 seconds, and the size limits above.
- **`path`** is optional. Without it, the file goes in `images/` or `fonts/` under its own name. The extension
  always follows what the bytes are.

### Fonts from Google Fonts, Fontsource or Bunny

Give the stylesheet's address. The server keeps the latin subset and stores each font file once (a variable font
is one file). For example:

```
file_import { "url": "https://fonts.googleapis.com/css2?family=Fraunces:wght@400;700&display=swap",
              "into": { "app": "design" } }
→ { "files": [{ "path": "fonts/fraunces-400-700.woff2", … }], "families": ["Fraunces"],
    "font_face_css": "@font-face { font-family: \"Fraunces\"; … src: url(\"fonts/fraunces-400-700.woff2\") … }" }
```

- **Into a static app,** paste `font_face_css` into `_shared.css` at the app's root. Its `url()`s are relative to
  that file. Then name the family in `tokens.js`: `--font-display: "Fraunces", Georgia, serif;`.
- **Into a theme draft,** the answer has `theme_fonts` in place of the CSS. Put it in the theme's `fonts` list
  with `theme_draft_write`, then use the family in classes: `font-['Fraunces',Georgia,serif]`.

Check that the font's license allows web use. Google Fonts and Fontsource fonts do.

## SVG you write yourself

A logo mark the user describes ("an R in a circle") can be written as SVG text:

```
static_app_write_file { "app": "design", "path": "images/mark.svg",
  "content": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 32 32\"><circle cx=\"16\" cy=\"16\" r=\"15\" fill=\"#7a3b1d\"/>…</svg>" }
```

- Keep it to shapes, paths, gradients and text. Use colors, not CSS that loads anything.
- Show it with `<img src="images/mark.svg">`, never pasted into the page.
- The same SVG rules apply when it goes into a theme draft (`file_copy`). The site serves it with a policy that
  runs nothing, and the theme's `logo.img` draws it with `<img>`.

## One file, both places

A font or logo used by the design system and the theme is stored twice: once in each. Put it in the design
system first, then copy it:

```
file_copy { "from": { "app": "design" }, "to": { "theme_draft": "bakery" }, "paths": ["fonts/", "images/logo.svg"] }
```

The theme names it as `"./fonts/fraunces-400-700.woff2"` and `"./images/logo.svg"`. A folder (`"fonts/"`) copies
everything in it. With no `paths`, every font and image is copied.

## Who may

- **A static app:** the right to change its files (Edit App).
- **A theme draft:** Manage Themes on the site.

The server judges every upload, import and copy as the signed-in user.
