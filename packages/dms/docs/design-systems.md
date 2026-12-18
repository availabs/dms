# Design systems: a brand's look as DMS pages

A **design system** is a static app on the site: plain HTML pages, styled with Tailwind, that show a brand's
colors, type, page layouts, grid, navigation and every control, each page built the way a DMS page is built.
You write it, the user reviews it in the browser, and then it becomes a **theme** ([themes.md](./themes.md)).
Its files are DMS rows, so an agent with no disk can write it. [static-apps.md](./static-apps.md) says how a
static app's files work.

**The method is a skill: `docs_read skills/designing-a-dms-design-system.md`.** Its sections are listed on
[design-system/index.md](./design-system/index.md). In short:

1. **Write the direction** and show it to the user; wait for their reply (§0.5).
2. **Create it:** `design_create { name, base_url, direction }` saves `DIRECTION.md` and writes every file as a
   grey wireframe; it returns `page_url` and `content_url`.
3. **Redesign it, page by page,** with `static_app_write_file` (§7, §8).
4. **Look at each page** with `page_screenshot` at desktop and phone width, fix what's wrong, look again (§8.2).
5. **Check it** with `design_check` and `static_app_check` (§10.1).
6. **Review it with the user,** one round at a time (§10.4).
7. **Make the theme:** `docs_read skills/translating-design-system-to-dms-theme.md` ([themes.md](./themes.md)).

Nothing loads from another origin: fonts and images are files of the app (`file_import`, `upload_link`,
[files-in.md](./files-in.md)). A design system doesn't style the site; a theme made from it does, once it is
published and in use.
