# A finished landing page, built through the connector

This example applies the pages skill, [creating-pages-from-a-design-pattern.md](../../creating-pages-from-a-design-pattern.md)
(`docs_read skills/creating-pages-from-a-design-pattern.md`): §2 (the connector table), §4.2 (bands),
§5.7.2 (buttons and eyebrows), §5.7.3 (section anchors and button targets), §5.7.4 (the top nav) and
§5.7.5 (the page's h1). Read the skill too; if you read only this file, these are the rules it follows:

- **The page's name or headline is an h1**, a Markdown `# ` heading, once per page. Not a
  `{style=display}` paragraph: restyle the theme's `heading_h1` if it looks wrong. Section headings are `##`,
  card headings `###`.
- **Every button has a real target**: a section's anchor (`#visit`), another page (`/crumb/about`) or a URL.
  Never `#top` or `#`. Give the target section an `anchor` first, then write the button.
- **Nav links are pages.** The top nav lists the pattern's published, top-level pages that aren't
  `hide_in_nav`, by `index`. A nav link to a section is a link page whose `nav_link` is the page's address
  plus the anchor: `/crumb#visit` for the home page of a pattern at `/crumb` (`/#visit` only at `/`).
- **Name the site** with `site_set_name { name, logo_link }`, or the nav's logo reads "Admin" and goes to `/`.
- **Hide the home page from the nav** (`hide_in_nav: true`) when the logo already links home.
- **Bands**: the hero goes in a `top` band (`group_position: "top"`), each later part of the page in a band
  of its own; a page's empty `default` band is dropped once its first section lands elsewhere.
- **Draft screenshots** mark unpublished pages in the nav with `*`; visitors see neither.
- **Publishing is the person's call**: ask before `page_publish`.

A bakery's landing page built with the connector's tools only, every call in the order it was made,
from a published theme to a published page with its nav. It was built on a test site on 2026-12-16
(`design_to_live_page_round_2.md`, P7) with a theme, `emmer`, that has:

- a top nav (logo left, no side nav) and bands that centre without a side nav (`mr-auto in-data-[dms-sidenav=none]:ml-auto`);
- a `ghost` button style beside its main one;
- a `mint` card fill and a `slab` card shadow;
- `header` and `footer` band styles, and the library's `eyebrow` text style.

Swap in your design's words and your theme's names (`section_types { pattern }` lists them).

The page the design asked for:

- a top nav with two links, Menu and Visit, each going to a section of the page; the logo goes home;
- a hero under the nav: an eyebrow, a big heading, one line of copy, two buttons (one to the visit
  section, one to the menu);
- "On the counter": an eyebrow and heading, then three cards in a row, filled and shadowed;
- a visit section with the address and a directions button;
- a footer with a link back to the top.

## 1. The theme, the pattern and the home page

```
theme_publish   { name: "emmer" }
  → version 1.0.0, read_next: the pages skill and this file

pattern_create  { name: "crumb", base_url: "/crumb", theme: "emmer" }
  → id 62, the theme selected on it (a new pattern's theme is site_use_theme's, so its CSS is ready)

site_set_name   { name: "Crumb Bakery", logo_link: "/crumb" }
  → the nav's logo reads "Crumb Bakery" (a new site's reads "Admin") and goes to the pattern's home

section_types   { pattern: "crumb" }
  → sizes 1/3, 1/2, 2/3, 1 (a 6-column grid); bg mint; shadow slab;
    buttons.page_styles default, ghost, primary, action, plain; band styles content, header, footer, ...;
    text_styles.named eyebrow, body, ...

page_create     { pattern: "crumb", title: "Crumb Bakery", slug: "home", hide_in_nav: true }
  → id 63, a draft, the pattern's home page (index 0). hide_in_nav: the logo already links home, and a nav
    entry with the logo's own words reads twice
```

## 2. The hero, in a top band

A band at `group_position: "top"` sits under the top nav, full width (new sites put header bands below the
nav: `layout.options.headerPosition: "below_nav"`, the library default). Its anchor `top` is what the
footer's "Back to top" goes to.

```
section_add {
  pattern: "crumb", page: "home",
  group: "Hero", group_style: "header", group_position: "top", anchor: "top",
  content: "{style=eyebrow} Sourdough since 1998\n\n# Bread worth getting up for\n\n
            Baked before dawn on Mill Street, out of the oven at seven.\n\n
            [Visit us](#visit){button} [See the menu](#menu){button=ghost}"
}
```

`{button}` alone takes the theme's first button style (its main call to action); `{button=ghost}`
the quieter one. Both buttons go to sections of this page by their anchors, made below. The headline is the
page's one h1 (`# `), not a `{style=display}` paragraph.

A button to another page takes its address: `[Order ahead](/crumb/order){button}` (make the `order` page
first, a draft is enough), or `/crumb/order#cakes` for a section of it. A call to action never goes to `#top`
or `#`: a button with nowhere to go is either given a target (an anchor, a page) or, if the design really has
none, left out and named to the person.

## 3. The menu: a heading and a row of three cards

A named band, `Menu`, made by the first section that names it. The heading section carries the
anchor the hero's second button and the nav's Menu link point at.

```
section_add { pattern: "crumb", page: "home", group: "Menu", anchor: "menu",
              content: "{style=eyebrow} This week\n\n## On the counter" }

section_add { pattern: "crumb", page: "home", group: "Menu", size: "1/3", height: "fill", bg: "mint",
              shadow: "slab", padding: "6", content: "### Country loaf\n\nA long, slow sourdough with a dark crust." }
section_add { ... the same, "### Rye and caraway\n\nDense, sour, and better on day two." }
section_add { ... the same, "### Morning buns\n\nCinnamon, orange zest, gone by nine." }
```

Three sections of `1/3` share a row; `height: "fill"` keeps the cards one height. The card's fill and
shadow are the section's own settings (`bg`, `shadow`), not Markdown.

## 4. The visit section and the footer

```
section_add { pattern: "crumb", page: "home", group: "Visit", anchor: "visit",
              content: "{style=eyebrow} Visit\n\n## 14 Mill Street\n\n
                        Open Tuesday to Sunday, 7 am until we sell out.\n\n
                        [Get directions](https://maps.example.org/mill-street){button}" }

section_add { pattern: "crumb", page: "home", group: "footer", group_style: "footer",
              content: "Crumb Bakery · 14 Mill Street · [Back to top](#top)" }
```

"Back to top" is a plain text link to the hero's anchor `top`, not a button: a call to action never goes there.

## 5. Look at the draft

```
page_screenshot { pattern: "crumb", path: "/crumb", width: "desktop" }
  → rendered: "draft" (never published: the draft, signed in as you, without the editor's own controls).
    The nav in a draft shot lists unpublished pages too, each marked "*"
```

Compare it with the design: the hero under the nav, the eyebrows in the theme's eyebrow colour, both button
styles, the three cards in one row.

## 6. The nav: two link pages

The top nav lists the pattern's top-level pages that are published and not `hide_in_nav`, in `index`
order, labelled by `title`. A design's nav link to a section of the page is a **link page**: a page that
shows nothing and carries one nav entry, `nav_link`, the page's address plus the section's anchor.

```
page_create { pattern: "crumb", title: "Menu", slug: "menu_link", nav_link: "#menu" }
  → refused: nav_link: "#menu" works only on the page it is on. Give the page's address with it:
    "/crumb#menu" for a section of the home page, "/crumb/<url_slug>#menu" for another page's.

page_create { pattern: "crumb", title: "Menu",  slug: "menu_link",  index: 1, nav_link: "/crumb#menu" }
page_create { pattern: "crumb", title: "Visit", slug: "visit_link", index: 2, nav_link: "/crumb#visit" }
  → nav: [Menu → /crumb#menu, Visit → /crumb#visit], each "draft: not in the nav until page_publish"
```

A design whose nav links go to other pages needs one page per link instead (no `nav_link`).
`page_update { page, title | slug | index | hide_in_nav | nav_link }` changes these later, with no publish.

## 7. Publish and look again

```
page_publish { pattern: "crumb", page: "home" }        (ask the person first)
page_publish { pattern: "crumb", page: "menu_link" }
page_publish { pattern: "crumb", page: "visit_link" }
  → nav: Menu, Visit

page_screenshot { pattern: "crumb", path: "/crumb", width: "both", full_page: true }
  → rendered: "published": what visitors see. The nav reads "Menu  Visit"; at 390 px it folds into the menu button
```

Clicking Visit in the nav goes to `/crumb#visit` and scrolls to the section. Clicking "See the menu" scrolls
to `#menu`.

## Worth knowing

- Don't drop a design's button or nav link because there is nothing to link to yet: give the target
  section an anchor first, then write the button or the link page.
- An earlier build of this page (before `headerPosition: "below_nav"`) had to move the hero out of the top
  band because the band was drawn above the nav. A site whose pattern stored its layout options before that
  option existed still has the old order. Pattern Editor → Layout → "Header Bands: Position" changes it.
