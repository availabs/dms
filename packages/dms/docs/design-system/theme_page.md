# Design system, step 5: `design-system/theme.html`, the tokens page

The brand's vocabulary before it is composed into anything: colors, type, icons, spacing, radius, shadow. If a
token is missing here, it will be missing everywhere that uses it.

## The page

Layout: the brand's product layout. Bands, top to bottom:

| Band (`data-layout-group`) | Section | Shows |
|---|---|---|
| `header` | rich text | The brand's name and one line on what it is |
| `content` | Card | **Colors**: every color token as a swatch, with its class and its role |
| `content` | Card | **Type**: every text style, rendered, with its spec |
| `content` | Card | **Icons**: every icon the pages use, at 16, 20 and 24 px, with its name |
| `content` | rich text | **Spacing, radius, shadow**: the spacing steps in use, both radii, the card shadow |
| `content` | rich text | **Faces**: the display, body and mono families, each with a sample paragraph |

## Colors

One swatch per color token. Show the class, the role and the value:

```html
<div data-section data-size="3" class="col-span-12 md:col-span-3 p-3">
  <div class="rounded-card border border-line bg-surface overflow-hidden">
    <div class="h-20 bg-primary"></div>
    <div class="p-3">
      <p class="text-small font-mono text-ink">bg-primary</p>
      <p class="text-caption text-ink-muted">Main action · #1F4E79</p>
    </div>
  </div>
</div>
```

The swatch's fill uses the token class (`bg-primary`), never an inline value. The value is text, for the reader.

Show text on each fill it will sit on: `text-on-primary` on `bg-primary`, `text-ink` on `bg-surface` and
`bg-surface-alt`. Check the contrast (4.5:1 for body text, 3:1 for large text) and say so on the swatch.

## Type

**Every text treatment used on any page must be a style declared here.** If a page needs a treatment that is
not on this page, add the style here first, or use the nearest existing one.

Balance the count. Too few styles (four to six) and pages cheat with one-off sizes; too many (thirty) and
authors can't choose, and near-duplicates drift. **Aim for 12 to 18.**

### The styles

The required tokens give seven: `display`, `h1`, `h2`, `h3`, `body`, `small`, `caption`. Add the brand's own
as `--text-<name>` tokens, with a line height each:

```css
--text-eyebrow: 0.75rem;   --text-eyebrow--line-height: 1.4;
--text-lede: 1.25rem;      --text-lede--line-height: 1.55;
--text-figure: 2.5rem;     --text-figure--line-height: 1;
```

Name a style by its **role**, not its looks: `eyebrow`, `lede`, `figure`, `quote`, not `big-blue`.

### Earn a style

A new style must differ from its nearest neighbor by at least one of: 2 px or more in size, a weight step, a
family, a style (roman, italic, small caps), or a role. A 22 px heading next to a 24 px heading: pick one.

These are **not** new styles; apply them at the call site:

| Modifier | Apply as | Example |
|---|---|---|
| Color | a color token | `text-h3 text-ink-muted` |
| Tabular figures | `tabular-nums` | `text-body tabular-nums` in a table |
| Italic | `italic` | `text-lede italic` for a pull quote |
| Case and tracking | `uppercase tracking-wide` | only when it is not the whole point of the style; a label voice used everywhere earns `eyebrow` |
| Surface | a background token | `text-small font-mono bg-surface-alt` for code |

### Each row

A name, a spec line, and a specimen in real copy:

```html
<div class="flex items-baseline gap-6 py-3 border-b border-line">
  <p class="w-40 shrink-0 text-caption font-mono text-ink-muted">h2<br>Harbor Serif 32/1.2 · 600</p>
  <p class="text-h2 font-display font-semibold text-ink">Care close to home, open every day</p>
</div>
```

Under each group, a short note on the variations you folded into an existing style instead of making a new one.

## Icons

Components name their icons; the theme can only **name** icons the DMS library already has. A design page that
draws an icon the library lacks shows something the site can't. So:

- Use icons from the library's set, by name. Draw each as an inline `<svg>` with a comment naming it:
  `<!-- icon: ChevronDown -->`. Decorative art that is not an icon gets `<!-- decorative -->`.
- Show every icon your pages use on this page, with its name.
- Match the brand with size and color classes, not new shapes.

The names the library has (the ones navigation and controls use most first):

`Menu`, `XMark`, `X`, `ChevronDown`, `ChevronUp`, `ChevronRight`, `ChevronLeft`, `ArrowDown`, `ArrowUp`,
`ArrowRight`, `ArrowLeft`, `ArrowUpRight`, `CaretDown`, `CaretUp`, `Plus`, `Minus`, `Check`, `Search`,
`Filter`, `Settings`, `Sliders`, `Home`, `User`, `UserCircle`, `Users`, `Login`, `Logout`, `Lock`, `Key`,
`Pencil`, `PencilSquare`, `Trash`, `TrashCan`, `Copy`, `Paste`, `Link`, `LinkSquare`, `Download`, `Upload`,
`Refresh`, `Eye`, `EyeOff`, `Info`, `InfoCircle`, `Alert`, `CircleCheck`, `CircleX`, `Star`, `Zap`, `Globe`,
`Map`, `MapLayers`, `Layers`, `Table`, `TableColumns`, `Grid`, `Columns`, `ListView`, `ListBullet`,
`ListNumbered`, `File`, `Folder`, `Page`, `Pages`, `Section`, `Sections`, `Database`, `Tags`, `Ellipsis`,
`EllipsisVertical`, `MenuDots`, `GripVertical`, `Maximize`, `Spinner`, `Sun`, `Moon`, `Printer`, `PDF`,
`Paperclip`, `Publish`, `History`, `Bold`, `Italic`, `Underline`, `Quote`, `Code`.

## Spacing, radius, shadow

- **Spacing:** show the steps the pages actually use (`p-2`, `p-3`, `p-4`, `p-6`, `p-8`, `gap-2` ...) as bars of
  that size, labeled. Pick a small set and keep to it; the section gutter (`p-3`, say) is one of them.
- **Radius:** one tile with `rounded-control`, one with `rounded-card`, labeled with their values. A brand uses
  one radius for cards and sections; don't mix.
- **Shadow:** one card with `shadow-card`, and one without, so the reader sees what it adds.

## Faces

One sample paragraph per family (`font-display`, `font-body`, `font-mono`) with its name, weights in use and a
line on where it is used. If you uploaded fonts, this is where the reader sees them load.

## Done when

- Every color token has a swatch, with its role and its contrast pairing.
- Every text treatment on any page is a style on this page; 12 to 18 styles.
- Every icon on any page is shown here by its library name.
- Spacing steps, both radii and the shadow are shown.

Next: [layouts_page.md](./layouts_page.md).
