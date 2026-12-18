# Theme: the method lives in the skills

A **theme** decides how a DMS site looks: its navigation, page layout, sections and every control. It is a JSON
object of Tailwind class strings, keyed by component. You write it as a draft, preview it, publish it and switch
the site to it (the skill's section under the title has the tool calls). Start from a finished design system
([the design-system entry page](../design-system/index.md)).

How to write it from the design system is one skill. Read it with `docs_read`:

**`skills/translating-design-system-to-dms-theme.md`**

| Step | Where in the skill |
|---|---|
| Both ways to ship it; the connector steps; what the server refuses; how publishing works | the section under the title |
| The nine gotchas | "If you take nothing else from this skill" |
| The theme's shape and how it merges with the library's default | §1 |
| Which design page feeds which keys | §3.3 |
| `topnav`, `sidenav`, `logo`, the nav buttons, the user menu | §3.1, §3.1.1 |
| `layout`, `layoutGroup`, `pages.sectionArray` (the grid), as JSON | §3.1.55, §3.1.58, §3.1.59 |
| The key reference for every primitive | §3.2 |
| `textSettings` and `lexical` | §3.1.4 to §3.1.6 |
| Token classes to literal values | §5.1 |
| Fonts and files in a published theme | §6.1.3 |
| `theme_check`, the publish gate and `keep_default`, `theme_preview`, the common failures | §9, §9.1 |
