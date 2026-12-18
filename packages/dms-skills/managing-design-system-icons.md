# Managing a design system's icon set (capture · audit · sync)

**Outcome:** keep a brand's icon set complete and consistent across three layers — the design **pages**
use only **named** icons, the design-system **registry** holds every icon, and the **live theme** registry
is generated from it (never hand-edited). So an author building a DMS page can reference any icon the
design uses by name (`theme.Icons[name]` — the `Icon` component, the lexical `icon` node, sidenav glyphs,
card icon-chips), and nothing silently renders blank.

```
design PAGES (mockups)            design-system REGISTRY + CATALOG       live THEME registry
  <!-- icon: Road --><svg…>   →   theme/icons.js  (name→SVG component)   →  icons.jsx  (GENERATED)
  <!-- decorative --><svg…>       theme.html #icons  (the visual index)     read as theme.Icons
        ▲ audit checks every svg is named + in the registry        ▲ sync copies source → live
```

**Source of truth is the design system** (`theme/icons.js`). The live `icons.jsx` is a generated copy —
edit the source, then sync.

## CLI / connector

This skill is about the icon files of a design system in the repo; a design system or theme made through the connector names the library's icons only.

| Step | CLI (repo or app folder) | Connector tool |
|---|---|---|
| Tag every `<svg>` (`icon:` / `decorative`) | edit the design pages | `static_app_write_file` on the design system's pages |
| Audit | `node scripts/icons-audit.mjs` | not through the connector: the scripts run in the repo |
| Add an icon to the registry and sync | `theme/icons.js`, `node scripts/icons-sync.mjs` | not through the connector: icons are code |

## The convention (keystone)
Every `<svg>` in a design page carries a classifying HTML comment immediately before it:
- `<!-- icon: Name -->` — this svg **is** the registry icon `Name` (must exist in `theme/icons.js`).
- `<!-- decorative -->` — intentionally inline art (a chart, a map thumbnail, the docs-widget) — **not**
  an icon; the audit ignores it.

No raw, unclassified `<svg>` in a page. This is what makes the set auditable and the design buildable.

## The two scripts
Each design system carries its own pair (copies of the AVAIL site's:
[`icons-audit.mjs`](./examples/themes/avail_site/v1/scripts/icons-audit.mjs), [`icons-sync.mjs`](./examples/themes/avail_site/v1/scripts/icons-sync.mjs), and the shared
parser [`_icons_lib.mjs`](./examples/themes/avail_site/v1/scripts/_icons_lib.mjs), whose constants name the `source` / `live` / `pages`
paths — edit those when you adopt the scripts for a new brand).
- **`node scripts/icons-audit.mjs`** — scans the design system's `*.html` pages; for every `<svg>`
  requires an `icon:`/`decorative` tag; reports **untagged** svgs, **unknown** icon names (tagged but
  not in the registry) and **mismatched** geometry (tagged svg ≠ registry drawing); exits non-zero on
  any gap (gates CI / the design→theme workflow).
- **`node scripts/icons-sync.mjs [--check]`** — generates the live `icons.jsx` from the design-system
  `theme/icons.js` (verbatim under a "GENERATED" banner). `--check` writes nothing and exits 1 if the
  live file is out of sync (CI guard against hand-edits / stale registry).

An older single pair under the repo's top-level `scripts/` was brand-keyed (`--brand transportny`, a
`BRANDS` map of `source`/`live`/`pages`/`catalog` paths); it is gone, and per-design-system copies
replaced it. WCDB is a variant: its registry of record is the `theme.html` `#icons` grid itself
([its scripts](./examples/plugins/wcdb/theme/WCDB%20Design%20System/dms_design_system/scripts/icons-sync.mjs)).

## Add-an-icon recipe (capturing a page icon)
When the audit reports an unknown name (or you're adding a page icon):
1. **Extract** the icon's inner SVG from the mockup (`<path>`/`<rect>`/… — keep it on the 24×24 grid,
   `stroke="currentColor"`, hairline). Multi-element icons wrap in a fragment.
2. **Register** it in the design-system source `theme/icons.js`:
   ```js
   const Road = svg(<path d="M3 12h18M6 12V7m12 5V7M9 12v5m6-5v5"/>);
   const Rail = svg(<><rect x="4" y="4" width="16" height="12" rx="2"/><path d="M4 11h16M8 20l2-4m6 4-2-4"/></>);
   // …then add the name to the exported `icons = { … }` object under a sensible group.
   ```
3. **Catalog** it: add a tile to the design-system `theme.html` `#icons` grid (copy an existing tile,
   swap the `<!-- icon: Name -->`, the inner SVG, and the label).
4. **Tag** the page svg(s): `<!-- icon: Name --><svg…>`.
5. **Sync + audit:** `node scripts/icons-sync.mjs` then `node scripts/icons-audit.mjs` → green.

Naming: PascalCase registry name; depict the glyph (`Road`, `Atlas`, `Book`), not the use site. Reuse an
existing name when the glyph matches rather than adding a near-duplicate.

## Standalone `.svg` files (optional)
`theme/icons/README.md` ([TransportNY's](./examples/themes/transportny/TransportNY%20Design%20System/dms_design_system_v2/theme/icons/README.md)) describes per-icon kebab `.svg` files (`road.svg`) for non-React consumers
(emails, server PDFs, handing art to a designer). `icons-sync` can emit them; the runtime never reads them
(it always uses the inline React components in `icons.jsx`).

## Gotchas
- **A name not in the registry renders nothing** — `theme.Icons[name]` returns undefined; the `Icon`
  component renders empty. The audit's "unknown name" check exists to catch exactly this before it ships.
- **Don't hand-edit `icons.jsx`** — it's generated; edits are lost on the next sync and flagged by
  `--check`. Edit `theme/icons.js`.
- **Decorative ≠ icon** — charts, map thumbnails, and the docs floating-nav widget are inline art; tag
  them `<!-- decorative -->`, don't force them into the registry.
- **Tagging asserts identity** — `<!-- icon: Grid -->` says "this svg is the Grid icon." If the mockup's
  drawing differs from the registry's, either reuse the right existing name or register a new icon; don't
  mislabel (the live page renders the registry's art, not the mockup's).

## Worked example
TransportNY freight-atlas: the Home page used 8 unregistered glyphs (Road · Rail · Maritime · Air ·
Pipeline · House · Atlas · Book). Captured into [`theme/icons.js`](./examples/themes/transportny/TransportNY%20Design%20System/dms_design_system_v2/theme/icons.js) + the
[`theme.html`](./examples/themes/transportny/TransportNY%20Design%20System/dms_design_system_v2/design-system/theme.html) catalog, tagged in
[`freight-atlas-home.html`](./examples/themes/transportny/TransportNY%20Design%20System/dms_design_system_v2/pages/freight-atlas-home.html), synced to the live
[`icons.jsx`](./examples/themes/transportny/icons.jsx); the docs-widget hamburger tagged
`<!-- decorative -->`. The audit over that page → green.

## Source of truth (code)
- Scripts: `icons-audit.mjs`, `icons-sync.mjs` (+ `_icons_lib.mjs`) in each design system's `scripts/`
  ([copies](./examples/themes/avail_site/v1/scripts/icons-sync.mjs)).
- Registry (source): the design system's `theme/icons.js`; (generated live): the theme's `icons.jsx`;
  wired as `theme.Icons` in the brand theme.
- Catalog: the design-system `theme.html` `#icons` section.
- Upstream skills: [`designing-a-dms-design-system.md`](./designing-a-dms-design-system.md) (the set is a design-system deliverable),
  [`translating-design-system-to-dms-theme.md`](./translating-design-system-to-dms-theme.md) (the sync is part of theme translation).
