# Design systems: a brand's look as DMS pages

A **design system** is a static app on the site: plain HTML pages, styled with Tailwind, that show a brand's
colors, type, page layouts, grid, navigation and every control, each page built the way a DMS page is built.
You write it, the user reviews it in the browser, and then it becomes a **theme** ([themes.md](./themes.md)).
Its files are DMS rows, so an agent with no disk can write it.

**The method is in [design-system/index.md](./design-system/index.md)**: ten short docs, one per step, read in
order, starting with the direction ([design-system/direction.md](./design-system/direction.md)). Start there. Read [static-apps.md](./static-apps.md) for how a static app's files work.

## In short

1. **Write the direction** (central idea, three to five signature details, type and color intent, references,
   what the brand is not), show it to the user, and wait for their reply.
2. **Create it.** `design_create { name, base_url, direction }` saves `DIRECTION.md` and adds every file of the
   design system as a grey wireframe, and returns `page_url` (the app on the site) and `content_url` (the pages
   alone).
3. **Redesign it, page by page**, from the direction, with `static_app_write_file`. Change the tokens; keep their
   names. Mark each signature detail where it shows (`data-signature`).
4. **Look at each page** with `page_screenshot` at desktop and phone width; fix what's wrong; look again
   ([design-system/looking.md](./design-system/looking.md)).
5. **Check it** with `design_check` and `static_app_check`.
6. **Review it with the user**, one round at a time.
7. **Make the theme**: [theme/index.md](./theme/index.md).

## The files

```
DIRECTION.md  index.html  README.md  dms-app.json  tokens.js  _shared.css  ds-nav.js
design-system/theme.html  layouts.html  grid.html  components.html  patterns.html
pages/<name>.html  fonts/*.woff2
```

Every page loads `tokens.js`, then `/_app/_dms/tailwind.js` (Tailwind's in-browser compiler, served by the site),
then `ds-nav.js`. Nothing loads from another origin: no CDNs, no Google Fonts. Fonts and images are files of the
app. `file_import` stores a Google Font or an image at an https address; `upload_link` asks the user for theirs
([files-in.md](./files-in.md)).

## What a design system can't do

- **No other origins.** CDNs, web fonts and images from other sites are all refused. Store them as the app's
  files instead ([files-in.md](./files-in.md)).
- **No build step.** Tailwind compiles in the browser, so a long page may take a moment to style.
- **It doesn't style the site.** The site changes only when a theme made from it is published and in use.
