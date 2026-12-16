# Pages: build a landing page from standard sections

A **pages pattern** is a set of pages at one address on the site, such as `/` or `/about`. Each page is a list
of **sections**. Authors edit them in the page editor, so build pages from the sections the editor already has.
An author can then keep changing the page without you.

Everything goes through the API. You need no files on disk and no build step.

## Steps

1. **Add a pages pattern.** `pattern_create { name, base_url?, theme? }`
   - `base_url` is the pattern's address: `/` for the site's front page, or `/about`.
   - `theme` names a theme published from this site. It is switched on and selected, as `site_use_theme` does.
     To make one first, read [themes.md](./themes.md).
   - Skip this step to use a pattern the site already has. `pattern_list { pattern_type: "page" }` lists them.
2. **Add a page.** `page_create { pattern, title, slug? }`
   - The pattern's first page is its **home page**: it shows at the pattern's address.
   - The slug comes from the title (`Welcome home` → `welcome_home`) unless you give one.
   - The page starts as a **draft**.
3. **Add its sections**, top to bottom. `section_add { page, content, style?, size?, bg?, border?, radius? }`
   - `content` is Markdown. It is stored as the editor's rich text.
   - `size` is how many columns of the theme's grid the section spans. Sections side by side share a row: on a
     12-column grid, three sections of size `4` make one row of three cards.
   - `bg`, `border` and `radius` give the section a card: the theme's fill (`tint`, say), a border on every side
     (`true`) or some (`["top"]`), and rounded corners. The page editor's section menu sets the same fields.
   - Each call adds a section at the end; `position` puts one elsewhere (0 is first).
   - `section_types { pattern }` lists the section types, the theme's rich-text styles, its sizes and its
     backgrounds.
4. **Check it.** `page_read { page }` gives the sections back as Markdown, with their ids.
   `page_url { page }` gives `edit_url`. Give it to the user, who opens it signed in to see the draft.
   **Look at it**: `page_screenshot { path: "<the page's path>", as_user: true }` shows the draft (signed in as you)
   at desktop and phone width. List what's wrong against the design system's `DIRECTION.md` and its example
   page (the signature details, the type, the grid rows, the phone layout), fix it with `section_update` or the
   theme, and screenshot again ([design-system/looking.md](./design-system/looking.md)).
5. **Publish it.** `page_publish { page }`. Ask the user first: publishing shows the page to visitors. Then
   `page_screenshot { path }` signed out, at both widths: what a visitor sees, with the theme's chrome.

To change a section, use `section_update { section, content?, style?, size?, bg?, border?, radius? }`. To delete one, use
`section_remove { section }`. Both change the draft, so publish again to show the change.

## A landing page

A landing page is rich-text sections on the theme's grid. Build it the way the design system's example page
(`pages/*.html`) lays it out: the same sections, the same sizes. On a 12-column grid:

| Section | Size | Markdown |
|---|---|---|
| Hero | 12 (or 8) | `# Harbor Health` and one line saying what it is, in a `style` the theme makes large (see below) |
| Intro | 12 | `## What we do` and one or two short paragraphs |
| Features | 4 each, three in a row, as cards | `### Walk-in care` and one line each |
| Call to action | 8, then 4 beside it | `## Book a visit` and a link: `[Book online](/book)`; hours or contact beside it |

```text
section_add { page: "welcome", content: "# Harbor Health\n\nCare close to home, open every day.", style: "hero", size: "12" }
section_add { page: "welcome", content: "## What we do\n\nWe run three clinics on the waterfront...", size: "12" }
section_add { page: "welcome", content: "### Walk-in care\n\nOpen every day, 7 to 7.", size: "4", bg: "tint", border: true, radius: true }
section_add { page: "welcome", content: "### One record\n\nEvery clinic sees your history.", size: "4", bg: "tint", border: true, radius: true }
section_add { page: "welcome", content: "### Near you\n\nThree clinics on the waterfront.", size: "4", bg: "tint", border: true, radius: true }
section_add { page: "welcome", content: "## Book a visit\n\n[Book online](/book) or call [555-0100](tel:5550100).", size: "8" }
section_add { page: "welcome", content: "### Hours\n\nEvery day, 7am to 7pm.", size: "4" }
```

**Each row adds up to the grid**: 12, 8 + 4, 4 + 4 + 4, 6 + 6. Sections flow left to right and wrap, so an 8
followed by three 4s puts the first card beside the 8 and the other two on the next row, with a hole. Plan the
rows before adding the sections.

The sizes a theme offers are the keys of its `pages.sectionArray` `sizes` ([theme/layout.md](./theme/layout.md));
a size it lacks is refused. A page whose sections are all full width is one column, not the design.

Write the page in the brand's voice. If the site has a voice guide (the app's `AGENTS.md` names it), follow it.
Otherwise keep sentences short and concrete, and leave out claims you can't back up.

### What rich text takes

- Headings `#` to `######`, paragraphs, **bold**, *italic*, ~~strike~~ and `code`.
- Links: `[text](https://…)`, a site path (`/about`), `mailto:` or `tel:`. Other links are kept as plain text.
- Lists with `-` or `1.`, nested by indenting.
- Quotes (`>`), rules (`---`) and fenced code.
- Images by address: `![Harbor at dusk](https://…/harbor.jpg)` or a site path. Upload the image somewhere first.
- Raw HTML is shown as text, never as markup.
- Not tables. Add those in the page editor.

### Styles

A theme can give rich text more than one look, for example a large `hero` style. Each is one entry in the
theme's `lexical.styles`. It is named, and holds the keys it changes (`heading_h1`, `paragraph`,
`editorShell`, …):

```json
"lexical": {
  "styles": [
    { "name": "default", "heading_h1": "text-[44px] leading-[1.1] font-bold text-[#0b3d5c]" },
    {},
    { "name": "hero", "heading_h1": "text-[64px] leading-[1.05] font-bold text-[#0b3d5c]", "paragraph": "text-[22px] text-[#33505f] mb-6" }
  ]
}
```

- Every style starts from the theme's style 0 and changes only the keys it gives.
- The library already has a style at index 1 (`Dark`: white text for dark backgrounds). Leave `{}` there and add
  your own from index 2. A style you put at index 1 keeps every `Dark` key you don't replace.
- `section_types { pattern }` lists the styles a pattern's theme has. A `style` the theme lacks is refused.

## Drafts and publishing

| | Draft | Published |
|---|---|---|
| Who sees it | people who may edit the page, at `edit_url` | visitors, at `url` |
| What changes it | `section_add`, `section_update`, `section_remove` | `page_publish` only |

`page_publish` copies the draft's sections into the published page, as the editor's Publish button does. The
published page stays as it is until the next publish. A new pages pattern lets anyone view its pages, signed out
too; an admin can change that in the pattern's Access settings.

## Not offered here

Card, Spreadsheet, Graph and Filter sections show a dataset's rows, so they need a dataset bound to them. Add
them in the page editor. Page bands (a full-width hero background, a footer) are set in the page editor's
section groups. Every section an agent adds goes in the page's main band.

## Who may

| Step | Needs |
|---|---|
| `pattern_create` | the rights to change the site's pattern list (a site admin) |
| `page_create` | Create Page on the pattern |
| `section_add`, `section_update`, `section_remove` | Edit Page on the page |
| `page_publish` | Publish Page on the page |

A refused call says what was refused and why.
