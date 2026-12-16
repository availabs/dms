# Design system, step 1: the direction

Before any file exists, decide what the brand looks like and why. The scaffold `design_create` writes is a grey
wireframe: it gives you the structure every DMS design system needs, and no look at all. The look comes from the
direction. A design system made without one comes out generic: the scaffold with new colors.

`design_create` refuses to start without a direction. It saves it as `DIRECTION.md` in the app, and `design_check`
holds the pages to it.

## What a direction says

Five parts, short. A page of text at most.

1. **The central idea, in one sentence.** What the brand is like, put as an image someone can see. Not a list of
   adjectives ("modern, clean, friendly" fits every brand). A good one rules things out: "A trail map you can
   trust in the rain" says high contrast, sturdy type, no faint grey text, nothing decorative that hides the route.
2. **Three to five signature details.** The few visual moves that carry the idea, so that a page with them could
   only be this brand. Each one has a name, a marker name in backticks (lowercase and underscores), what it is,
   where it shows, and how the theme will carry it (below). You will mark where each one appears with
   `data-signature="<marker name>"`.
3. **Type and color intent.** Which kind of face for headings and for text, and why; which colors do which jobs
   (the action color, the surfaces, the one accent). Intent, not hex values: those come in `tokens.js`.
4. **Two or three references.** Sites, printed things or styles to learn from, each with what to take from it.
   "Like Stripe" says nothing; "Ordnance Survey maps: the contour-brown rules and the dense, legible labels" does.
5. **What it is not.** The looks a reader might expect and the brand refuses. This is where the generic default
   gets ruled out by name.

## Show it to the person, and wait

Write the direction in the chat, as the five parts above, and ask the person whether it is right. **Wait for
their reply before calling `design_create`.** Change what they change. A direction they haven't seen is a guess,
and every page after it inherits the guess.

Then call `design_create` with it, as markdown with the five headings or as fields:

```json
{
  "name": "Ridgeline Trails",
  "base_url": "/design",
  "direction": {
    "central_idea": "A trail map you can trust in the rain: plain, sturdy, and readable at a glance.",
    "signature_details": [
      { "name": "Contour rules", "slug": "contour_rules", "what": "thin brown double rules between bands, like contour lines", "where": "under every band header", "theme": "a layoutGroup decorations class: border-y-2 border-double" },
      { "name": "Blaze tabs", "slug": "blaze_tabs", "what": "a short painted bar before each section title, in the trail's blaze color", "where": "section titles, the active nav item", "theme": "rich-text heading classes and the nav's active class: border-l-8" },
      { "name": "Mile markers", "slug": "mile_markers", "what": "numbers set large in a condensed face, as on a trail post", "where": "stats, card numbers, the page counter", "theme": "a fonts entry for the condensed face, and a textSettings style" },
      { "name": "Field-guide cards", "slug": "field_guide_cards", "what": "square-cornered cards with a heavy top edge and no shadow", "where": "every card and dialog", "theme": "dataCard and dialog classes: rounded-none border-t-4 shadow-none" }
    ],
    "type_and_color": "Headings in a sturdy slab serif, text in a plain humanist sans at a generous size; a condensed face only for numbers. Forest green for actions, map-paper cream surfaces, contour brown for lines, one blaze orange accent used sparingly.",
    "references": [
      "USGS topographic maps: the contour browns and the dense, legible labels",
      "National Park Service signs: the routed letters and the brown-and-cream palette",
      "Field guides (Peterson): plain cards, one specimen per card, a heavy rule on top"
    ],
    "not": ["outdoor-gear marketing: no full-bleed hero photos with white text", "rustic: no wood textures or hand-drawn fonts", "an app dashboard: no pastel cards with soft shadows"]
  }
}
```

`DIRECTION.md` comes out like this:

```markdown
# Direction: Ridgeline Trails

## Central idea

A trail map you can trust in the rain: plain, sturdy, and readable at a glance.

## Signature details

- **Contour rules** (`contour_rules`): thin brown double rules between bands, like contour lines. Where: under every band header. The theme carries it by a layoutGroup decorations class: border-y-2 border-double.
- **Blaze tabs** (`blaze_tabs`): ...

## Type and color
...
## References
...
## What it is not
...
```

You may write it as markdown yourself: the same five `##` headings, the signature details as list items with the
marker name in backticks. `design_check` reads `DIRECTION.md` back, so if the person later changes the direction,
edit the file.

## Signature details a theme can carry

A design system is HTML you write freely; the live site is drawn by the library's components, styled by the theme's
class strings ([../theme/index.md](../theme/index.md)). A signature detail is only worth choosing if the site can
show it. Prefer details made of what a theme has today:

| A theme carries | So a detail can be |
|---|---|
| **Fonts** (`fonts`: font files stored with the theme) | a distinctive heading face, a face for numbers only, small caps for labels |
| **Colors and tokens**, as class strings on every primitive | a color doing one job everywhere (the action color, one accent used only on the current item) |
| **Borders, radius, shadow** on cards, sections, dialogs, inputs | square corners with a heavy top edge; double rules; no shadows at all; a thick focus ring |
| **Band backgrounds and `decorations`** (each LayoutGroup band can draw extra elements with their own classes) | a rule, a stripe or a corner mark on every band; a tinted header band |
| **Section cards** (`pages.sectionArray`: backgrounds, borders, radius per section) | a card treatment authors can switch on per section |
| **Navigation classes** (TopNav, SideNav: every item, level and state) | an active item marked with a bar, a tab or an underline in the accent |
| **Rich-text styles** (`textSettings`, the `lexical` keys) | a heading with a bar before it, an uppercase tracked eyebrow, a pull quote |
| **Arbitrary Tailwind values and properties** in any class string | gradients (`[background:linear-gradient(...)]`), a clipped edge (`[clip-path:polygon(...)]`), letter spacing, mix of weights |
| **The logo** (`logo.img`: an image file of the theme, an SVG you write is fine) | the mark, in the nav, on every page |

What a theme **can't** carry yet. Don't build a direction on these; if one matters to the brand, say so plainly in
`DIRECTION.md` and `README.md` instead of promising it:

- **Stylesheet rules.** No custom CSS beyond fonts: no `::before` content, no keyframe animations, no `@media`
  rules of your own. `_shared.css` rules stay in the design system ([files.md](./files.md)).
- **An image as a background inside a class.** A theme names its files as `"./images/x.png"` only as a whole value
  (the logo, a font source); `bg-[url(./images/x.png)]` doesn't resolve. Photos belong in the page's content, added
  by authors.
- **New markup.** Every component's elements are fixed: no extra element inside a button, no ornament inside a
  card beyond what its classes draw. Band `decorations` are the one place to add an element.
- **New icons.** Only the library's icon names.
- **Per-page art direction.** The theme styles every page the same way; a different look for one page is the
  author's choice of sections, not the theme's.

## What makes a good signature detail

- **It carries the idea.** Read the central idea, then the detail: you should see why one leads to the other.
- **It repeats.** It shows on most pages, in the same place, so a visitor learns it. A one-off flourish on the home
  page isn't a signature.
- **It survives the phone.** At 390 px it still shows (a double rule does; a wide two-column flourish doesn't).
- **It is specific.** "Rounded cards" is a default. "Square cards with a 4 px top edge in the accent" is a decision.
- **It is cheap for the theme.** One class string on one key beats a detail that needs ten keys to agree.

## Mark where each one shows

On every page that shows a signature detail, put `data-signature="<marker name>"` on the element that carries it
(one element can carry several: `data-signature="contour_rules blaze_tabs"`). Each detail must show on at least one
page; `design_check` fails the `direction` criterion otherwise, and fails a marker that names no detail. The
README says the system starts from `DIRECTION.md` and links it.

Next: [hierarchy.md](./hierarchy.md). After each page you build, look at it: [looking.md](./looking.md).
