# Themes: the method lives in the skills

A **theme** decides how a DMS site looks: its navigation, page layout, sections and every control. It is a JSON
object of Tailwind class strings, keyed by component, written as a draft on the site, previewed, published as a
versioned theme plugin and switched on for the site. Everything goes through the API. Start from a finished
design system ([the design-system entry page](./design-system/index.md)); a theme written without one leaves most
of the site in the library's look.

How to write it is one skill. Read it with `docs_read`:

**`skills/translating-design-system-to-dms-theme.md`**

| Step | Where in the skill |
|---|---|
| The connector steps (`theme_draft_write`, `theme_check`, `theme_preview`, `theme_publish`, `site_use_theme`), what the server refuses, who may | the section under the title |
| The gotchas | "If you take nothing else from this skill" |
| The theme's shape and how it merges with the library's default | §1 |
| Which design page feeds which keys; the key reference for every primitive | §3.3, §3.2 |
| `layout`, `layoutGroup`, `pages.sectionArray` (the grid); `textSettings` and `lexical` | §3.1.55 to §3.1.59, §3.1.4 to §3.1.6 |
| Token classes to literal values; fonts and files | §5.1, §6.1.3 |
| `theme_check`, the publish gate and `keep_default`, `theme_preview` | §9, §9.1 |

The full section map is on [the theme entry page](./theme/index.md). To build pages that use the theme, read
`skills/creating-pages-from-a-design-pattern.md` ([pages.md](./pages.md)).
