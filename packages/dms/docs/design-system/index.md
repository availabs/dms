# Design system: the method, step by step

A **design system** is a brand's look shown as real DMS pages: plain HTML and Tailwind in a static app on the
site. The user reviews it in the browser. Then it becomes a **theme** ([theme/index.md](../theme/index.md)) that
styles the live site: its navigation, its page layout, its sections and every control.

A design system is done when the theme can be written from it **without guessing**. Every surface the site
draws must appear in it at least once, in the brand's look. What the design system leaves out, the site shows
in the library's default look.

## Read in this order

| Step | Doc | What you make |
|---|---|---|
| 1 | [direction.md](./direction.md) | `DIRECTION.md`: the central idea, 3-5 signature details, type and color intent, references, what the brand is not. Shown to the person before anything else |
| 2 | [hierarchy.md](./hierarchy.md) | Nothing yet: how a DMS page is built, and what a design can't change |
| 3 | [files.md](./files.md) | The app's files, the page skeleton, `tokens.js`, fonts, the markers the check reads |
| 4 | [navigation.md](./navigation.md) | `ds-nav.js`: every page reaches every other page |
| 5 | [theme_page.md](./theme_page.md) | `design-system/theme.html`: colors, type, icons, spacing |
| 6 | [layouts_page.md](./layouts_page.md) | `design-system/layouts.html`: Layout and LayoutGroup variants |
| 7 | [grid_page.md](./grid_page.md) | `design-system/grid.html`: the column grid sections sit on |
| 8 | [components_page.md](./components_page.md) | `design-system/components.html`: every primitive, brand-skinned |
| 9 | [patterns_page.md](./patterns_page.md) | `design-system/patterns.html`, and the example pages in `pages/` |
| 10 | [done.md](./done.md) | The done criteria, `design_check`, and the review with the user |
| after each page | [looking.md](./looking.md) | Screenshots at desktop and phone width, what's wrong against the direction, fixed, looked at again |

Each doc stands on its own. Read the one for the step you are on.

## The files

```
DIRECTION.md                  the direction: central idea, signature details, type and color, references, what it is not
index.html                    overview: brand summary, a link to every page (the app's entry)
README.md                     the brief; what the theme is and isn't designed for; which pages prove it
dms-app.json                  the static app's manifest
tokens.js                     the ONE @theme block
_shared.css                   @font-face, and the few rules Tailwind can't express
ds-nav.js                     the ONE navigation widget; every page loads it
design-system/theme.html      color, type, icon and spacing tokens
design-system/layouts.html    Layout and LayoutGroup variants, the wrapper-class table, section widths
design-system/grid.html       the section column grid (gridSize, sizes)
design-system/components.html every UI primitive, brand-skinned
design-system/patterns.html   composed patterns
pages/<name>.html             one or more example pages, on the grid
fonts/*.woff2                 optional: the brand's font files
```

Every HTML page loads three scripts in this order: `tokens.js`, then `/_app/_dms/tailwind.js`, then
`ds-nav.js`. [files.md](./files.md) has the skeleton.

## The steps

1. **Read the brief.** What is the brand for? Who reads it? Which colors, faces and moods? If the user has a
   handoff (mockups, an existing site), it is the contract: copy its content and structure.
2. **Write the direction and show it** ([direction.md](./direction.md)): the central idea in one sentence, three
   to five signature details, type and color intent, two or three references, what the brand is not. **Wait for
   the person's reply** and change what they change.
3. **Create it.** `design_create { name, base_url, direction }` saves `DIRECTION.md` and adds every file above,
   drawn as a grey wireframe with neutral copy. It returns `page_url` (the app on the site) and `content_url`
   (the pages alone). It refuses without a direction.
4. **Set the tokens** in `tokens.js` from the direction, and add fonts ([files.md](./files.md),
   [theme_page.md](./theme_page.md)).
5. **Redesign each page**, in the order above, from the direction. The wireframe gives you the structure (the
   Layout, the bands, the grid, every primitive, the markers): keep that. Everything you see is yours to decide:
   type, color, shape, the logo, images, the copy in the brand's voice, and the signature details, each marked
   `data-signature` where it shows. Recoloring the grey boxes is not a design. Write every file with
   `static_app_write_file`. `design_check` fails a page still as the scaffold or the wireframe left it
   (`made_for_brand`).
6. **Look at each page** after you build it ([looking.md](./looking.md)): `page_screenshot` at desktop and phone
   width, list what's wrong against `DIRECTION.md`, fix it, screenshot again.
7. **Check it.** `design_check` tests the mechanical criteria and says which pages you haven't looked at since
   they changed; `static_app_check` tests the app's files. Fix what they report.
8. **Review it with the user** ([done.md](./done.md)), one round of changes at a time.
9. **Make the theme**: [theme/index.md](../theme/index.md), then look at the live pages the same way.

## The rules that matter most

- **Pages are documentation.** Each page is built the way a DMS page is built: a Layout holding LayoutGroups
  holding Sections. The design system documents itself with the platform it documents.
- **Style the existing primitives; don't make new ones.** A design that needs a new kind of control is a
  request for a developer, not a design decision.
- **Every class uses a token.** `bg-primary`, never `bg-[#1f4e79]`. The theme step turns tokens into values.
- **Show every state.** A state you don't draw (an active second-level nav item, a disabled switch, an open
  menu) is a state the theme has to guess.
- **Both navs, with an active sub-level.** The side and top navigation are where earlier attempts failed:
  they were left in the default look.
- **Every page reaches every other page**, through the one `ds-nav.js`.
