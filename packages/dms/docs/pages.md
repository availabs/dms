# Pages: the method lives in the skills

A **pages pattern** is a set of pages at one address on the site, such as `/` or `/about`. Each page is a list of
**sections** in bands, built from the sections the page editor already has, so an author can keep changing the
page without you. Everything goes through the API: no files on disk, no build step. Build pages from a design
system ([the design-system entry page](./design-system/index.md)) and a published theme
([the theme entry page](./theme/index.md)).

How to build them is one skill. Read it with `docs_read`:

**`skills/creating-pages-from-a-design-pattern.md`**

| Step | Where in the skill |
|---|---|
| Each step as a CLI command and as a connector tool | "CLI / connector" under the title |
| The connector in short: `pattern_create`, `page_create`, `section_add` / `section_update` / `section_remove`, the Markdown rich text takes, styles, sizes and rows, a landing page, drafts and publishing, who may | "Connector notes (from docs/pages.md)", at the end |
| The pattern, the pages | §3, §4 |
| Bands (section groups) and the layoutGroup style each takes | §4.2 |
| A section's `size`, `padding` and `height`; rows that add up | §4.2.5 |
| A section's shape: the nested `element` wrapper | §5.2 |
| Editing, ordering and removing sections | §5.2.1 |
| Element types; rich text as Lexical JSON | §5.3, §5.4 |
| Side by side, eyebrows, card chrome, CTAs, links | §5.6.5 to §5.7.1 |
| Drafts only; publishing is the user's call | §6 |
| Look at the page with `page_screenshot`, fix it, look again | §8.4 |
