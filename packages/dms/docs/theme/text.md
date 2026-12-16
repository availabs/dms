# Theme, step 6: type styles and rich text

From the Type section of `theme.html`. Two keys carry the brand's type: `textSettings` (the named type styles
that Cards, headers and rich text read) and `lexical` (rich text, the most common section on any page).

## `textSettings`

One style, holding every named type style as a class string. Write each in full: family, size, line height,
weight, tracking, color.

```json
"textSettings": {
  "options": { "activeStyle": 0, "slashKeys": ["eyebrow", "lede", "figure", "quote"] },
  "styles": [{
    "name": "default",
    "h1": "font-['Harbor_Serif',Georgia,serif] text-[2.75rem] leading-[1.1] font-semibold text-[#1d2a33]",
    "h2": "font-['Harbor_Serif',Georgia,serif] text-[2rem] leading-[1.2] font-semibold text-[#1d2a33]",
    "body": "font-['Harbor_Sans',system-ui,sans-serif] text-[1rem] leading-[1.6] text-[#1d2a33]",
    "eyebrow": "font-['Harbor_Sans',system-ui,sans-serif] text-[0.75rem] leading-[1.4] uppercase tracking-[0.08em] text-[#5b6770]",
    "lede": "font-['Harbor_Sans',system-ui,sans-serif] text-[1.25rem] leading-[1.55] text-[#1d2a33]"
  }]
}
```

Map the design's styles onto these keys:

| Design style (`--text-...`) | `textSettings` key |
|---|---|
| `display` | `h1` (and the brand's own `display` key if the hero is bigger than `h1`) |
| `h1`, `h2`, `h3` | `h1`, `h2`, `h3`; then `h4`, `h5`, `h6` stepping down |
| `body` | `body` |
| `small` | `bodySmall` |
| `caption` | `caption` |
| a label voice | `label` |
| each brand style (`eyebrow`, `lede`, `figure`) | a key of the same name |

**Also restate the size ladder.** The library's keys `textXS`, `textXSReg`, `textXSBold`, `textSM`, `textSMReg`,
`textSMBold`, `textSMSemiBold`, `textBase`, `textBaseMedium`, `textBaseBold`, `textLG`, `textLGReg`, `textLGBold`,
`textXL`, `textXLReg`, `textXLSemiBold`, `textXLBold`, `text2XL` (with `Reg`, `SemiBold`, `Bold`), `text3XL` (with
`Reg`, `SemiBold`, `Bold`), `text4XL`, `text4XLBold`, `text5XL`, `text5XLBold`, `text6XL`, `text7XL`, `text8XL`
are offered to authors for every Card cell. Their default values are in the library's faces. Give each the
brand's family and ink: `"textLGBold": "font-['Harbor_Sans',system-ui,sans-serif] text-lg font-bold text-[#1d2a33]"`.

Why it matters:

- **A Card cell's type picker lists every key of `textSettings`.** A brand style that is not here can't be
  chosen by an author, and one that keeps the default is in the wrong face.
- **The rich-text slash menu offers each key as `Style: <key>`.** `options.slashKeys` limits it to the brand's
  own styles; without it, all forty-odd keys show.
- Add `tabular-nums` to any style used for figures.

## `lexical`: rich text

Named styles, like a primitive. Keys are **flat, with underscores**: `heading_h1`, not `heading: { h1 }`.

```json
"lexical": {
  "options": { "activeStyle": 0 },
  "styles": [{
    "name": "default",
    "editorShell": "font-['Harbor_Sans',system-ui,sans-serif] text-[1rem] leading-[1.6] text-[#1d2a33]",
    "paragraph": "font-['Harbor_Sans',system-ui,sans-serif] text-[1rem] leading-[1.6] text-[#1d2a33] mb-4",
    "heading_h1": "font-['Harbor_Serif',Georgia,serif] text-[2.75rem] leading-[1.1] font-semibold text-[#1d2a33] mb-4",
    "heading_h2": "font-['Harbor_Serif',Georgia,serif] text-[2rem] leading-[1.2] font-semibold text-[#1d2a33] mt-8 mb-3",
    "link": "text-[#1f4e79] underline underline-offset-[3px] hover:text-[#163a5c]",
    "quote": "border-l-2 border-[#f2b134] pl-4 text-[1.25rem] italic text-[#33505f] my-6",
    "hr_base": "p-[1px] border-none my-6 relative",
    "hr_after": "absolute left-0 right-0 h-px bg-[#d9dee2]"
  }]
}
```

| Keys | What they style |
|---|---|
| `editorShell`, `contentEditable`, `editorScroller`, `viewScroller`, `editorContainer`, `editorViewContainer` | the text area itself: base font and ink. No radius or border here: the section's box draws those |
| `paragraph` | a paragraph |
| `heading_h1` .. `heading_h6` | headings. **Set all six.** The library sets them, so the `textSettings` headings never reach rich text unless you set these too |
| `text_bold`, `text_italic`, `text_underline`, `text_strikethrough`, `text_code`, `text_subscript`, `text_superscript` | inline formats |
| `link` | links |
| `list_ul`, `list_olDepth_0` .. `list_olDepth_4`, `list_listitem`, `list_nested_listitem`, `list_listitemChecked`, `list_listitemUnchecked` | lists |
| `quote` | block quotes |
| `code`, `codeHighlight_*` | code blocks and their highlighting |
| `hr_base`, `hr_after`, `hr_selected` | the horizontal rule. Flat keys: a nested `hr` object is ignored. The default line is the library's color |
| `image`, `inlineImage`, `editor_image_captionContainer` | images and captions |
| `table`, `tableCell`, `tableCellHeader` | tables inside rich text |
| `layoutContainer`, `layoutItem`, `layoutItemEditable` | the columns block: its gap; each column's padding; its dashed outline while editing |

**More looks.** A large `hero` look for a header band's text is one more named style that changes only the keys
it gives:

```json
{ "name": "hero",
  "heading_h1": "font-['Harbor_Serif',Georgia,serif] text-[4rem] leading-[1.05] font-semibold text-[#0b3d5c]",
  "paragraph": "text-[1.375rem] leading-[1.5] text-[#33505f] mb-6" }
```

The library already has a style named `Dark` (light text for dark bands). Give your own styles other names, or
name one `Dark` to restyle it in the brand's colors. Keep your styles' order fixed once pages use them:
a section stores its style. [pages.md](../pages.md) shows how pages pick a style.

**`lexical.layoutTemplates`** (optional) replaces the column presets offered by `/Columns`:
`[{ "label": "2 columns", "value": "grid-cols-1 md:grid-cols-2", "count": 2 }, ...]`.

## Editor dialogs

Rich text's dialogs (image, table, link, button) open in the `modal`. Give `modal` its `header`, `title`,
`body` and `closeButtonStyle` as well as `panel` ([primitives.md](./primitives.md)).

## Check it

In `theme_preview`, on a page with a rich-text section holding every heading level, a list, a quote, a link
and a rule: each renders as the Type section of `theme.html` shows. In the page editor, open a Card cell's
type picker: the brand's styles are listed. Type `/Style` in rich text: the `slashKeys` styles are offered.

Next: [checking.md](./checking.md).
