# Editing & updating map symbologies (headless)

**Outcome:** read, restyle, extend, and verify DaMa **symbologies** — the JSON objects that drive
every DMS map (mapeditor, the `Map` section incl. Layer Library mode, legacy `Map: Dama Map`) —
without the editor UI. Covers the data model, the MapLibre style-spec surface that IS most of a
symbology, the Freight Atlas style system, and safe write paths.

Worked consumer: the Freight Atlas map (TransportNY), restyled with the palette and recipes below.

## CLI / connector

| Step | CLI (repo or app folder) | Connector tool |
|---|---|---|
| Edit a catalog symbology ([§1](#1-where-symbologies-live-two-homes--know-which-youre-editing)) | `dms raw get <id>`, then `dms raw update <id> --data <file>` | not through the connector: it reads and writes no mapeditor rows |
| Edit a section's embedded copy | `dms raw update <sectionId> --data <file>` (read-modify-write the element-data) | `page_read`, then `section_update { section, element_data }` (the whole element_data) |
| Get choropleth breaks ([§5](#5-editing-recipes)) | the `colorDomain` Falcor route | not through the connector: it reads no datasets or environments |
| Verify ([§6](#6-verify-always-headless)) | Playwright: tiles, console, legend, each filter | `page_screenshot { path, as_user: true }` for the look; the rest: not through the connector, which can't click, open edit mode or read the DOM |

## 1. Where symbologies live (TWO homes — know which you're editing)

1. **The catalog** — mapeditor pattern items: DMS `data_items` rows, type
   `"<patternInstance>|symbology"` (e.g. `map_editor_test|symbology`), `data.symbology` holds the
   JSON. Edit via CLI `dms raw update <id> --data '{"symbology": …}'` (or falcor
   `["dms","data","edit"]` — what the editor's Save does). This is the source of truth authors see
   in the mapeditor.
2. **Embedded copies** — every `Map` / `Map: Dama Map` **section** embeds full copies under
   `element['element-data'].symbologies[id]`. Rendering reads ONLY the copy. Edit via CLI
   read-modify-write on the section (component) row: parse `element-data`, mutate, re-stringify,
   `dms raw update <sectionId> --data <file>`.

**Drift is by design** — copies don't auto-update. The Map settings "Refresh" action re-fetches a
catalog symbology and **merges** it over the copy preserving author config (visibility, filter
selections, searchParam keys — `mergeSymbologyPreservingUserConfig` in the Map section's
[`settings/symbologySelector.jsx`](./examples/plugins/mapeditor/section/settings/symbologySelector.jsx)).
So: restyle the CATALOG item when the style should flow everywhere (sections pick it up on
Refresh/re-add); restyle the EMBEDDED copy when the change is page-specific or must ship now.
For the Freight Atlas both were updated together.

## 2. Anatomy — what you may touch

```
symbologies[id] = { name, isVisible, description, categories, id,
                    symbology: { activeLayer, layers: { [layerId]: LAYER } } }
```
Per LAYER (authoritative reader: `extractState` in the mapeditor's [`MapEditor/stateUtils.jsx`](./examples/plugins/mapeditor/MapEditor/stateUtils.jsx)):

| Field | Role | Edit? |
|---|---|---|
| `layers[]` | **the real MapLibre style layers** (see §3) | ✅ the main thing you restyle |
| `sources[]` | vector-tile sources (`…/dama-admin/{pgEnv}/tiles/{view_id}/…`); ids are `{tileSourceId}_{layerId}` | ⚠ never rewrite URLs by hand; only swap wholesale when repointing to a new view (update `view_id`+`source_id` too) |
| `type` | geometry family `fill \| line \| circle \| heatmap` | only with matching `layers[]` rebuild |
| `legend-data[]` | `{color,label}` rows the legend renders | ✅ MUST stay in sync with paint |
| `color-range`, `num-bins`, `bin-method`, `choroplethdata{breaks,max}` | choropleth config mirrors | ✅ keep consistent with the step expression |
| `categories{paint,legend}`, `color-set`, `num-categories`, `category-show-other` | categorical mirrors | ✅ keep consistent with the match expression |
| `interactive-filters[]` + `selectedInteractiveFilterIndex` | **full LAYER snapshots** — selecting one is flattened over the layer at runtime | ✅ restyle EVERY snapshot too, or the style reverts on switch |
| `order` | z-sort (desc) + panel order | ✅ |
| `isVisible` + every `layers[i].layout.visibility` | visibility pair — keep in sync | ✅ as a pair |
| `hover`, `hover-columns` | popup enable + fields | ✅ |
| `filter`, `filterMode`, `dynamic-filters`, `filter-group*`, `view-group*`, `join` | filter machinery (see the research doc §2) | edit knowingly |

**Canonical sub-layer structure** (`getLayer` in the mapeditor's [`LayerManager/utils.jsx`](./examples/plugins/mapeditor/MapEditor/components/LayerManager/utils.jsx)):
- `fill` / `line` → `layers = [ {id:"<lid>_case", type:"line", …casing}, {id:"<lid>", type:fill|line, …main} ]`
  → main paint at **`layers[1]`**, casing/stroke at **`layers[0]`**.
- `circle` / `heatmap` → single entry, paint at **`layers[0]`**.
Each sub-layer: `{id, type, source:"<tileSourceId>_<lid>", "source-layer", paint, layout}`.

## 3. MapLibre style spec — the part that matters here

Read it thoroughly: **https://maplibre.org/maplibre-style-spec/** (Layers + Expressions pages).
A symbology's `layers[]` entries ARE spec layer objects; anything the spec allows works.

Most-used paint per type (all data-driven-capable unless noted):
- **line**: `line-color`, `line-width`, `line-opacity`, `line-dasharray` (not data-driven),
  `line-gap-width`, `line-blur`; layout `line-cap`/`line-join` (`round` for smooth networks).
- **fill**: `fill-color`, `fill-opacity`, `fill-outline-color` (1px max — use the `_case` line
  sub-layer for real outlines).
- **circle**: `circle-radius`, `circle-color`, `circle-opacity`, `circle-stroke-color`,
  `circle-stroke-width`, `circle-stroke-opacity`.
- **heatmap**: `heatmap-radius`, `heatmap-weight`, `heatmap-intensity`,
  `heatmap-color` (NOT data-driven; input is `["heatmap-density"]`), `heatmap-opacity`.

Expressions (JSON arrays, operator first):
- `["step", input, out0, stop1, out1, …]` — choropleth bins. The editor emits
  `["case",["==",["get",col],null],"<no-data>",["step",["to-number",["get",col]],c0,b1,c1,…]]` —
  **keep the `to-number` + null-guard**: tile properties often arrive as strings.
- `["match", input, v1, out1, …, fallback]` — categorical paint (editor: `categoryPaint()`).
- `["interpolate", ["linear"]|["exponential",b], ["zoom"], z1, v1, z2, v2, …]` — zoom-scaled
  widths/radii. ⚠ In paint/layout, `["zoom"]` is only legal as the input of a **top-level**
  `interpolate`/`step` — you can nest a data expression in its outputs, not the reverse.
- `["get", prop]`, `["case", cond, out, …, fallback]`, `["coalesce", …]`, `["literal", […]]`.

## 4. The Freight Atlas style system (designed 2026-07; use for all atlas layers)

Derived from the 2024 plan cartography × the transportNY design system × mapeditor layer types.
The restyle kept these values in one module (`fa_styles.mjs`) that its build scripts imported, so
no hex was retyped by hand; do the same. (That module was scratch work and is not kept; the
tokens and recipes below are the record.)

**Tokens**
- `SEQ9` sequential (volume/tonnage/value — the plan's signature ramp):
  `#f7e76e #f5d45a #f3c048 #f0ac38 #ec962a #e77e1f #e1631a #d9451b #ce141f` (use first N of 5/7/9;
  no-data `#ccc`).
- `COND3/COND5` condition (good→poor): `#518646 #f8dea0 #d74528` / `#518646 #a6b26e #f8dea0 #e8995b #d74528`.
- `DIVERGE` change ±: increase `#2E8B57`, decrease `#D6453B` (plan Figs 66-69).
- `CAT8` categorical: `#1F3F8F #E5A646 #37576B #6bb8c7 #ac72a5 #D6453B #10B981 #CA8A04`.
- Network inks: primary `#1F3F8F` (casing `#0F2D4D`), secondary `#37576B`, muted `#94a3b8`,
  highlight `#CA8A04`/`#FACC15`; boundaries `#64748b` dashed `[2,2]`.
- Heat gradient (density): `rgba(59,130,246,0)` → `#93c5fd` → `#fde047` → `#f97316` → `#dc2626`.

**Recipes**
- `boundary_fill` — near-transparent fill (`fill-opacity` .04-.08) + dashed `_case` line; hue per
  geography (counties slate, REDC gold, MPOs plum, tracts light).
- `network_line_primary/secondary/muted` — solid line + darker casing (`_case` width = main+1.5),
  `line-cap/join: round`, width `interpolate zoom [5,1.2] [10,2.5] [14,5]` (secondary ~70%).
- `class_line` / `class_circle` — `match` on the class column over `CAT8`; legend-data mirrors the
  match pairs 1:1.
- `ramp_line` / `ramp_fill` — `step` over `SEQ9[:bins]` w/ null-guard; width for ramp lines can
  also step with the same breaks (thicker = more).
- `facility_circle` — radius `interpolate zoom [5,2.5] [9,5] [13,9]`, white stroke 1.25, color per
  category or single ink.
- `density_heat` — heatmap w/ radius `interpolate zoom [5,8] [10,20] [14,40]`, the heat gradient,
  fade `heatmap-opacity` at high zoom (pair with a circle layer if features must be clickable).
- `change_line` — color `case` on sign of the change column (`DIVERGE`), width `step` on `abs`.

## 5. Editing recipes

**Restyle a simple layer** — set paint at the right sub-layer index (§2), update `legend-data`
colors/labels to match, and repeat for every `interactive-filters[i]` snapshot.

**Re-ramp a choropleth** — get breaks server-side (never eyeball):
`GET {API}/dama-admin/{pgEnv} falcor route ["uda",pgEnv,"viewsById",viewId,"colorDomain",JSON({column,numbins,method,…filters})]`
(ckmeans|quantile|equalInterval|stddev — dms-server's UDA `colorDomain` route); then write
the step expression + `color-range` + `choroplethdata{breaks,max}` + `legend-data` (labels from
consecutive break pairs, formatted) together.

**Give a choropleth FIXED (author-set) breaks instead of per-view `ckmeans`** — when the ramp must
mean the same thing across years/columns, or must land a policy number on a colour boundary.
`colorDomain` is per view, so its edges move whenever the data does; and on a long right tail
ckmeans buys variance reduction by isolating outliers, which routinely puts 60-90 % of the network
in one colour (measured across 57 npmrds PM3 columns: mean worst bin **66 %**, max **89 %**,
32 % of all bins holding under 1 %). Recipe:

1. Author the sets as **data in their own module**, keyed by the finest grain that shares a
   magnitude (for PM3 delay measures that is `measure × traffic type × unit` — the unit control
   alone moves the median by 10³). Keep the module import-free so verification scripts can import
   the same numbers the map paints.
2. Supply them in the shape the code already expects: **`breaks[0]` is the domain FLOOR, not an
   edge** — `choroplethPaint` emits `['step', v, colors[0], breaks[0], colors[0], breaks[1],
   colors[1], …]`, and any bin-count SQL slices `[0]` off to get the interior edges. 7 colours ⇒
   floor + 6 edges.
3. **Do not invent a maximum.** `choroplethPaint` only reads `max` for the last legend label; a
   fixed set should render its top bin as open-ended (`≥ last edge`) rather than quoting a
   per-year observed max, which would put a moving number back on a fixed scale.
4. Let the **number format travel with the set**, not with the measure: `,.2~s` is right for decade
   edges (100000 → "100k") and wrong for a sub-1 family (0.1 → "100m", i.e. 100 milli).
5. Keep the ckmeans call as the **fallback** for any column the table does not cover, so a new
   sub-control value renders a defensible ramp instead of a blank map.

**Repoint a layer to a new view/source** (e.g. deprecated → successor): fetch the new view's
`metadata.tiles` from `data_manager.views`; replace `sources[]` (re-suffix ids `_${layerId}`),
`view_id`, `source_id`, and each sub-layer's `source`/`source-layer`; verify the styled columns
exist in the new tiles (`?cols=` is appended at runtime from `data-column`/filters).

**New symbology from scratch** — follow the editor's canonical create path
(`SourceSelector.addLayer` + `getLayer`): one wrapper + one LAYER, `sources[]` from the view's
`metadata.tiles.sources` (suffix `_${layerId}`), sub-layers per §2, `order` unique, everything
hidden until toggled. Then add to the Map section's `symbologies{}` + a `tabs[].rows[]` entry.

## 6. Verify (always, headless)

Playwright against the dev site: load the page, toggle the layer on (Layer Library checkbox),
assert (a) tile requests for the view return 200, (b) no console/maplibre errors ("layer not
found", paint validation warnings), (c) screenshot the render + legend and LOOK at it, (d) switch
each interactive filter and re-check. Paint validation failures are silent-ish — a wrong property
name simply doesn't render; the screenshot is the truth.

## 7. Gotchas

- **legend-data is dumb** — nothing recomputes it from paint; every paint change needs a matching
  legend edit (LegendPanel renders legend-data, not the expression).
- **interactive-filters snapshots** — each is a FULL layer copy; restyling only the top layer
  reverts styling when the user switches filters. Loop the snapshots.
- **A plugin that rewrites `layers` from a STALE state snapshot silently reverts paint.**
  `SymbologyViewLayer` applies paint by diffing `prevLayerProps.layers[i].paint[key]` against the
  current one, so a write that is undone before that diff runs is invisible — no error, no warning.
  Measured case (macroview, found 2026-08-18): the plugin's `dataUpdate` hook rebuilt the whole
  `layers` array from the `state` PluginLayer captured at render time and wrote it back on every
  `pluginData` change — i.e. exactly when the colour effect had just written a new `line-color`.
  Result: the PM3 layer's paint was frozen at the expression stored in the section (a
  `lottr_amp_lottr` step) for EVERY measure, so picking any other measure painted the whole network
  the no-data colour, while the tile URL correctly asked for the new column. Rules: inside
  `setState((draft) => …)` read the current value **off the draft**, never off the outer `state`;
  touch only the fields you mean to (swap `source`/`source-layer`, leave `paint` alone); and prove
  it by sampling `map.getPaintProperty(layerId, "line-color")` over time, not by eyeballing the map
  — a stale ramp on the right column still looks plausible.
- **visibility is a pair** — `isVisible` (wrapper) AND `layers[i].layout.visibility`; the Layer
  Library toggle + flatten effect keep them in sync, but hand edits must too.
- **`_case` ordering assumption** — editors and legends read fill/line main paint at `layers[1]`;
  don't reorder sub-layers.
- **Strings in tiles** — numeric columns often arrive as strings; keep `["to-number",["get",col]]`
  in step/interpolate inputs (the editor's emitted paint already does).
- **`line-dasharray` is not data-driven** — per-class dashes need separate sub-layers or filters.
- **`?cols=` is REBUILT at runtime, not appended** (`SymbologyViewLayer.getLayerTileUrl`): the
  saved URL's `?cols=` is stripped and recomposed from `data-column` (or `filter-group` columns
  when `filterGroupEnabled`) + ACTIVE dynamic-filter columns + static-filter columns. Every
  column the paint reads must therefore be named in `data-column` — it's `join(",")`-composed,
  so a comma-joined list works (`"lottr_amp,lottr_midd,lottr_pmp,lottr_we"`). A dynamic filter's
  column is only present while that filter HAS values — never rely on it for paint. Symptom of
  getting this wrong: tiles 200 but the layer paints nothing/fallback color.
- **Tile server accepts plain column names only** in `?cols=` — SQL expressions
  (`greatest(a,b) AS x`) return 204. Compute derived values client-side (`["max", …]` etc.).
  A 204 on a bare tile URL means the view has NO geometry at all.
- **Verify tile VALUES byte-for-byte** when they must match filter values: pbf strings are
  length-prefixed — read the length byte (`data[i-1]`), don't trust a regex; trailing spaces
  are invisible and break `["in", …]` matches.
- **Directional line networks (TMC!)**: both directions overlap exactly — add a zoom-scaled
  `line-offset` (~half the line-width ramp) so each direction renders beside the other.
- **Legend rows are gated by `layer-type`**: only `"categories"`/`"choropleth"` render swatch
  rows from `legend-data`; `""` gives a title-only row. `"legend-orientation": "none"` opts a
  layer out of the legend entirely. Section-embedded layers without `category-data` keep their
  authored `legend-data` (the runtime refresh's narrowing guard).
- **Dynamic filters bind to PAGE VARIABLES** (`Map` sections only) via
  `searchParamKey || column_name` ↔ the page filter's `searchKey`, with optional
  `zoomToFilterBounds` (active-layer-scoped). Full wiring: `creating-a-map-section.md` §5.
- **Embedded vs catalog** (§1) — know which you changed; sections show catalog changes only after
  Refresh/re-add. Keep both in sync for shared layers.
- **jsonb writes** — when scripting SQL against `data_manager`, only `UPDATE data_manager.sources/views
  SET metadata/categories…` mirrors of what UDA routes do; NEVER hand-write rows/tables
  (orphan hazard — see `uploading-gis-and-tabular-datasets.md`).

## Source of truth (code)
The map editor is an app plugin (`mapeditor`, since 2026-10-08), not library code. Copies of the files that matter:
- Model + editor writers: [`MapEditor/index.jsx`](./examples/plugins/mapeditor/MapEditor/index.jsx), [`stateUtils.jsx`](./examples/plugins/mapeditor/MapEditor/stateUtils.jsx), [`LayerManager/utils.jsx`](./examples/plugins/mapeditor/MapEditor/components/LayerManager/utils.jsx), and in `LayerEditor/` [`typeConfigs.jsx`](./examples/plugins/mapeditor/MapEditor/components/LayerEditor/typeConfigs.jsx), [`Controls.jsx`](./examples/plugins/mapeditor/MapEditor/components/LayerEditor/Controls.jsx), [`datamaps/index.js`](./examples/plugins/mapeditor/MapEditor/components/LayerEditor/datamaps/index.js).
- Renderers: `SymbologyViewLayer.jsx`, the [editor's](./examples/plugins/mapeditor/MapEditor/components/SymbologyViewLayer.jsx) and the [Map section's](./examples/plugins/mapeditor/section/SymbologyViewLayer.jsx) copies — imperative
  add/setPaint/setLayout/setFilter from these fields.
- Breaks: dms-server's UDA `colorDomain` route (the falcor call above).
- Style spec: https://maplibre.org/maplibre-style-spec/ (layers, expressions).

## Gotcha: static layer filters

`layer.filter` is NOT `{column: [values]}` — each entry is `{ column: { operator: "==",
value: [...] } }` (operators: `==`, `!=`, `between`, `>`,`>=`,`<`,`<=`). The runtime compiles
`==` to a maplibre `["in", ["get", col], ["literal", values]]` **without type coercion**, so
values must match the tile property's type — for numeric columns include both forms
(`value: [31, "31"]`) to be safe. The tile request auto-appends filter columns to `?cols=`.
Tiles carry NO attributes unless requested via `?cols=` (bake the data column into the saved
source URL like the mapeditor does: `.../t.pbf?cols=<data-column>`).

Worked example (NYS Thruway = HPMS toll-authority segments):
`filter: { ownership: { operator: "==", value: [31, "31"] } }` over view 2130.
