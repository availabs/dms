# Design system: the method lives in the skills

A **design system** is a brand's look shown as real DMS pages: plain HTML and Tailwind in a static app on the
site. The user reviews it in the browser, and then it becomes a **theme**.

The whole method is one skill. Read it with `docs_read`:

**`skills/designing-a-dms-design-system.md`**

| Step | Where in the skill |
|---|---|
| Both ways to build it (a folder in the repo, a static app through the connector) | the table under the title |
| The direction: `DIRECTION.md`, signature details, `data-signature`; shown to the person first | §0.5 The direction comes first |
| How a DMS page is built: Layout, LayoutGroup, the section grid, Section | §1, §3, §4, §5 |
| The files: the contract `design_create` writes | §7 |
| `ds-nav.js`: every page reaches every other page | §7.0.2 |
| `design-system/theme.html`: colors, type, icons, spacing | §7.2 |
| `design-system/layouts.html`: Layout and LayoutGroup variants, the wrapper table, section width | §7.3 |
| `design-system/grid.html`: the section grid (`data-grid`) | §7.4 |
| `design-system/components.html`: every primitive (`data-primitive`) | §7.5 |
| `design-system/patterns.html` and the example pages | §7.6, §7.7 |
| The page skeleton, `tokens.js`, fonts and images, the markers the checks read | §8, §8.0.6, §8.0.7, §8.0.8 |
| Look at every page with `page_screenshot`, and revise | §8.2 |
| `design_check`'s criteria, `looked_at`, the review with the user | §10, §10.1 to §10.4 |

Then make the theme: [the theme entry page](../theme/index.md).
