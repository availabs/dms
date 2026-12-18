# Authoring graphs (avlGraph / graph2)

How to build and style chart sections in DMS, and how a brand themes every graph at
once. Covers the **`avlGraph`** ("AVL Graph") section — the forward component — its
data model, the **theme-vs-settings** split, and the recurring patterns (reference
lines via a joined series, header + hero-stat).

> **Audience:** an engineer/AI building a graph section or improving the avlGraph
> primitive. Read [`using-a-datawrapper-card.md`](./using-a-datawrapper-card.md) (data
> binding + joins) and [`creating-interactive-pages.md`](./creating-interactive-pages.md)
> (page variables) first.
>
> **One graph component, two element-type names.** The page pattern's registry maps both
> **`Graph`** and **`AVL Graph`** to the same component, `avlGraph` (the library's `graph_new` UI
> component); sections saved under the old `graph` component upgrade automatically. **New sections
> use `"Graph"`**: `"AVL Graph"` is kept for sections already saved under it (most report graphs,
> including the MAP-21 §02 trends) but is hidden from the editor's Type picker, and the connector's
> `section_add` refuses it. The name sits in `data.element["element-type"]`. Theme extensions keyed
> by component name (`sectionMenuExtensions`, `sectionHeaderExtensions`) must list both names.

## CLI / connector

| Step | CLI (repo or app folder) | Connector tool |
|---|---|---|
| Add a graph section | `dms section create <page> --data` with `element-type` `Graph` | `section_add { page, element_type: "Graph", element_data }` |
| Bind its data ([data model](#data-model-avlgraph)) | `externalSource` + `columns` (`target`) in `element-data`; find sources with `dms dataset list` / `show` | the same `element_data`; not through the connector: it reads no datasets or environments: copy `externalSource` from a section `page_read` shows |
| Per-section overrides (`display`) | `dms section update <id> --data` (the whole element-data) | `section_update { section, element_data }` (the whole element_data: read it with `page_read`) |
| Brand defaults (`avlGraph.chartDefaults`) | the theme file | `theme_draft_write`, then `theme_publish` |
| Change the chart component itself | code in the app repo | not through the connector: code in the app repo |
| Look at it | a browser | `page_screenshot { path, as_user: true }` |

## Data model (avlGraph)
A graph is a `dataWrapper` section like a Card/Spreadsheet. Columns declare their role
via **`target`** (not the Card's `xAxis:true` flags):
- `target: "xAxis"` — the index/category axis (e.g. `year_record`), usually `group:true`.
- `target: "yAxis"` — a data **series**; **multiple yAxis columns = multiple series.**
- `target: "categorize"` — split one value column into series by a category column.

`display.graphType` picks the chart (`LineGraph` | `BarGraph` | `PieGraph` | …).

> **✅ Calc-column series now bind correctly (was the trend-rebuild blocker).** Two fixes,
> both in the `graph_new` components:
> 1. The wrapper reads each series/axis value by **`normalName || name`** (matching how the
>    dataWrapper keys rows — getData.js:413, and Card.jsx). A calc column's `name` is the
>    full SQL; if you set a `normalName` (the alias) the chart and getData still agree.
> 2. A calc column usually carries **`fn:"exempt"`** ("already aggregated server-side"). The
>    agg-func map (the `graph_new` components' `utils`) now handles `exempt` (and unknown fns) by pulling
>    the first non-empty accessed value per x. Previously it returned the *group array* and
>    the line came back as `NaN`/empty — **this was the actual cause of the blank avlGraph
>    line**, not the key. Keep `name` = full SQL so the UDA query is unchanged.

## Theme vs settings (brand defaults vs per-section overrides)
Chart visuals come from two places — keep them split:
- **`theme.avlGraph.chartDefaults`** = **brand defaults** (colors, margins, axes, …),
  so every graph looks on-brand without per-section config. (Added this session; see
  the library graph theme's `ChartDefaults` and the transportny `chartDefaults` in
  [`themev2.js`](./examples/themes/transportny/themev2.js).)
- **section `display`** = **per-section overrides** (an author tweaks one chart).

The `graph_new` section entry merges them with `mergeChartDefaults(theme.chartDefaults, display)`
— **display wins**; a section with a *sparse* `display` inherits the brand look. BC: a
section whose `display` already carries those keys is unchanged. **Author-accessibility:**
both layers are author-editable (theme via the theme editor / `avlGraphSettings`;
display via the section controls).

**Now theme/section-tokenized (LineGraph):** `strokeWidth`, `area` + `areaOpacity` (filled
band under the line), `interpolation` (chart default), and axis `gridLineOpacity` /
`axisColor` — all flow theme `chartDefaults` → section `display` → the d3 renderer.
**Per-series (a yAxis column):** `interpolation`, `area`, `color`, `dashArray` (see the
per-column controls in the graph section's `config`).

### Axis typography (per axis, theme- or section-set)
Both `xAxis` and `yAxis` take **CSS-valued** font keys, applied inline by the axis
renderers (`AxisLeft`/`AxisBottom`/`AxisRight`) via `.style(...)`:

- **Ticks:** `tickFontSize` (e.g. `"11px"`), `tickFontFamily` (a real CSS stack, *not* a
  Tailwind class — e.g. `"ui-monospace, SFMono-Regular, Menlo, monospace"`),
  `tickFontWeight` (e.g. `"400"`), `tickColor` (e.g. `"#64748b"` or `"currentColor"`).
- **Axis label** (the rotated title): `labelFontSize`, `labelFontFamily`, `labelFontWeight`,
  `labelColor`.

They flow the same path (`chartDefaults` → `display` → renderer; **display wins**). The
generic library graph theme's `ChartDefaults` sets explicit defaults that reproduce the
historical look (tick `0.75rem` / inherited family / normal weight / `currentColor`; label
`1rem` bold); the transportny `chartDefaults` overrides ticks to the **mono numeric ladder**
(11px slate-500 monospace) so every report graph's axis is on-brand without per-section
config. A section author overrides any key in the **X/Y-Axis** control group.
**Two gotchas:** (1) `tickFontFamily` is a CSS font string, not `font-mono`; (2) the
*number format* (`yAxis.format`, e.g. `fnum` vs `fnum2`) is a separate concern from the
font — decimals/abbreviation live in `utils.js ValueFormats`.

### Axis range, tick thinning, bar opacity (per-section `display`)

- **`yAxis.domainMin` / `yAxis.domainMax`** — pin the value-axis range instead of
  auto-scaling from the data. Unset → auto. Use it to keep a metric legible
  (reliability % pinned to `domainMin: 65, domainMax: 100` so 79–86% isn't a flat
  band at the top). Read by the avl LineGraph (`LineGraph` — `aLeft.domainMin`
  overrides the 0 floor, `aLeft.domainMax` pins the top) and the avl BarGraph. On a
  BarGraph, bars taller than `domainMax` are clipped to the plot and get a torn edge
  at the cut, so they don't read as ending exactly at the top; the tooltip keeps the
  true value.
- **`showScaleFilter`** (BarGraph, "Scale Filter" toggle) — reader-facing quick-picks
  that set `yAxis.domainMax`: **Max** plus three stops spaced evenly in orders of
  magnitude between the tallest and the smallest positive bar, snapped to 1/2/5 × 10ⁿ
  and labelled with the value they crop to ("Max $332M · $20M · $2M · $100K"). The
  labels are the compact form of `yAxis.format` + `isDollars`. Data spanning under
  10× gets no stops, and the control hides (unless the section is saved cropped, when
  it shows Max plus that value). Styled by optional avlGraph tokens
  `scaleFilterWrapper` / `scaleFilterLabel` (setting it turns on a "Scale" lead-in) /
  `scaleFilterTrack` / `scaleFilterItem` / `scaleFilterItemActive` /
  `scaleFilterItemInactive` / `scaleFilterValue`; unset, each falls back to the
  original grey control. The legacy `scaleWrapper` / `scaleItem*` keys some themes
  still carry are not read. Worked example: the `mny` theme
  ([`scale-filter.html`](./examples/themes/mny/design/pages/lhmp/scale-filter.html), direction A).
- **`yAxis.tickSpacing`** (an explicit step — a tick every N units) **or
  `yAxis.ticks`** (an approximate count) — thin the numeric axis; unset → the
  renderer's ~10-tick default. Gridlines follow the chosen ticks.
- **`barOpacity`** (BarGraph) — solid bars. The translucent default washes bars
  out; transportnyv2 sets `barOpacity: 1` brand-wide in `chartDefaults`, and it's a
  per-section "Bar Opacity" control too.

> **⚠ A `show:false` calculated column breaks the graph's UDA fetch** the same way
> it breaks any data section (null branch key → empty graph). Don't add a
> filter-only derived column to a graph; filter a derived value via the
> pass-through-leaf "option A" in `creating-interactive-pages.md` (the leaf, no
> column).

## Pattern: a target/reference line is just a styled second series ✅
**Don't build a bespoke "reference line" feature** — it's a second `yAxis` series, styled.
Add a target column (a constant `75.0 as lottr_interstate_target`, or a stepped
`CASE WHEN year_record >= <P2> THEN <p2> ELSE <p1> END as target` to ride period changes),
set `target: "yAxis"`, then on that column set:
- **`interpolation: "step"`** — draws the held/stepped target line (the data series stays
  `catmullrom`/smooth),
- **`color: "#EAAD43"`** — amber (overrides the palette),
- **`dashArray: "6 4"`** — dashed,
- **`area: false`** — no fill under the target.

All four are per-column author controls (the graph section's `config`). Worked
example: Interstate chart 2173963 carries the dashed amber 75% target this way. If the
target lives in a real table, **join** it (`using-a-datawrapper-card.md`) and point the
second series at the joined column instead of a constant. **Confirm target values/source
with the user before binding — don't fabricate regulatory targets.**

## Pattern: BarGraph — rotation, grouped bars, hidden axes, bar spacing ✅

All of these are **section `display` keys** (author-editable in the graph controls; theme
`chartDefaults` can set brand defaults the same way). Worked example: the Freight Atlas
Home mode-share (2175321) + growth (2175322) charts, matched to design panels that use
horizontal bars with no axes.

- **`groupMode: "grouped" | "stacked"`** — ⚠ default is **`stacked`**: two `yAxis` series
  silently stack (sums on one bar) unless you set `"grouped"` for side-by-side bars.
- **`orientation: "vertical" | "horizontal"`** — rotates the chart (config control
  "Orientation", BarGraph settings). **Axis configs swap with it**: in `horizontal`, the
  section's `xAxis` config (the category axis) renders as the **left** axis and `yAxis`
  (values) renders as the **bottom**. Two gotchas:
  1. the first data row lands at the **bottom** — to put the biggest category on top,
     `sort: "asc"` on the measure column (not desc);
  2. long category labels clip — give them room with `margin: { left: 64 }`.
- **Hiding axes/ticks/gridlines** (design panels often want none):
  `xAxis: { show: false }` / `yAxis: { show: false }` kill the whole axis;
  `yAxis.showGridLines: false` (⚠ y default is **true**; x default false) kills the grid.
  To keep **category labels but no axis line**, leave `show: true` and set
  `axisColor: "transparent"` (+ `tickColor` for the label color).
- **Axis labels ON TOP (spark pattern)** — `xAxis: { position: "top" }` renders the
  category axis above the plot (d3 axisTop; default `"bottom"`). Pair with
  `axisColor: "transparent"` + `tickColor`/`tickFontSize`/`tickFontFamily` for the
  design-system spark look (letters above bars, no line), and give the plot head-room
  with `margin.top` ≈ 16.
- **Category tick labels that differ from the data** — `xAxis.tickLabels` is a
  value→label map (e.g. `{"1":"J","2":"F",…}` for month letters, `{"2017":"'17"}`
  for short years). ⚠ Do NOT bake display labels into the data/SQL instead: the
  band-scale domain dedupes, so repeated letters (J/J/J) collapse to one bar.
- **Bar spacing** — `paddingInner: 0..1` (d3 band-scale inner padding; ~`0.3` reads like
  the design-system bars; default 0 = bars touch). `paddingOuter` exists too (edge gap;
  no config control yet, but the display key works).
- **Series colors** — `colors: { type: "palette", value: ["#1F3F8F", "#E5A646"] }` maps
  palette entries to series in column order (per-column `color` is honored by LineGraph
  series, not BarGraph bars — use the palette for bars).
- **Legend** — `legend: { show: true, position: "right" }`. **Every chart type** (Bar/Line/
  Pie/Treemap/Sunburst) renders the legend at `position: "right" | "left" | "top" | "bottom"`
  — the author "Legend" Settings group exposes all four as a "Position" select
  (the graph section's `config`). GridGraph has its own corner-based scheme
  instead (its legend is a linear color-scale gradient, not a per-series swatch list):
  `"right" | "left" | "top-right" | "top-left" | "bottom-right" | "bottom-left"`, via the
  separate `legendForGridGraph` control group. ⚠ `{ show: true }` with **no `position` key
  at all** still renders nothing — none of a wrapper's position checks
  (`legend.position !== "right"` etc.) match `undefined`; the shipped `defaultState` always
  sets `position: "right"` so this only bites hand-built section data (e.g. a CLI-created
  section with a partial `legend` object). ⚠ Switching **Graph Type** resets
  `legend.position` back to `"right"` (the section config's graph-type `onChange`), so a chosen
  Top/Bottom position doesn't survive a later type change — re-set it after switching types.
  Series-mode legend labels show the column's `customName`/`display_name`
  (the wrapper translates the alias keys — raw `tons_share`-style aliases used to leak
  through; fixed in `BarGraph`). Categorize-mode keys are data values and
  pass through as-is.
- **Height** — `height` (px) is a **graph display setting, not a layout concern**: the
  section/card stretches with the band, the plot does not. Two graphs side by side must
  set the **same `height`** or their baselines misalign.
- **Built-in padding** — the chart's outer div takes a `padding` class token from the
  **avlGraph theme** (the graph `theme` styles + brand overrides, e.g. transportny's `p-4`), so
  plots don't sit flush against the section edge. Brand-level, not per-section.
- **Margins** — `margin.{top,right,bottom,left}` merge theme
  `avlGraph.chartDefaults.margin` UNDER the section's display (GraphComponent falls back
  to 20/20/50/100 when neither sets a side). The Margins settings rows show the
  **effective theme default** even when the section hasn't set one (the section `config`
  resolves `controls` as a function of the live theme and supplies `defaultValue` —
  shown by the navigable settings rows — plus a `placeHolder` for the MoreControls
  inputs), so an empty setting isn't a mystery value. **Prefer leaving section margins
  unset** and fixing label-fit issues at the brand level (e.g. transportny `left: 64`
  fits horizontal-bar category labels like "Pipeline").
- **Title/description theming** — `GraphTitle` styles the header from the avlGraph
  theme's `headerWrapper` / `title` / `subtitle` tokens (transportny: title =
  font-display uppercase + `shrink-0`, description = right-aligned mono subtitle on the
  same baseline row). Per-section `title.fontSize`/`fontWeight` still override when
  explicitly set; with no theme tokens (generic theme) the historical `text-2xl` look
  is unchanged. So: set `title.title` + `description` as plain strings and let the
  brand style them — don't hand-set fonts per section.
- **Title can share a row with a top-positioned legend instead of stacking above it**
  (2026-09-04, opt-in) — `theme.titleInlineWithLegend: true` on an avlGraph theme **style**
  (`styles[]` entry, not the site-wide default) makes `GraphComponent` pass the already-built
  `<GraphTitle>` element down as a `titleNode` prop instead of rendering it standalone above the
  chart. `LineGraph`/`BarGraph`/`GridGraph` each render `titleNode` as a sibling of the
  legend inside their existing top-legend-row block (title left, legend right via
  `justify-between`) — only when there's actually a rendered top-row legend to share with
  (`legend.show` true AND `legend.position` starts with `"top"`); any other combination falls back
  to the normal standalone title, so it's never silently dropped. A section opts in via its own
  top-level `activeStyle` field (same field `border`/`title`/`group` live on), selecting the named
  style — see [`themev2.js`](./examples/themes/transportny/themev2.js)'s `avlGraph.styles[1]`
  (`"reportInlineTitle"`) for a worked example. Because it's opt-in per named
  style (not the site default), a site can have some graphs stacked and others inline.

## Pattern: in-chart title + caption (lighter than a sibling Card)

Every `avlGraph` already renders `display.title.title` (bold heading) and, right under it,
`display.description` as a smaller subtitle line — see `GraphComponent`'s `GraphTitle`
(`{...graphFormat.title}` for the title props, `description={graphFormat.description}` passed
separately). `!title && !description` renders nothing, so an empty/unset `description` costs
nothing. This is the right choice for a one-line-to-one-paragraph caption; reach for the sibling
`Card` pattern below only when you need a real hero **stat** (a number + pill), not just text.

**Both fields have a Settings-panel control** (the graph section config's "Graph" controls group):
`Title` (a single-line `input`) and `Description` (added 2026-07-27 — a real multi-line
`<textarea>`, built via the `type: <function>` escape hatch rather than `inputType: 'textarea'`,
because the dataWrapper's `InputControl` only ever renders a literal
`<input>` — passing `inputType: 'textarea'` to it silently becomes `<input type="textarea">`,
which browsers just fall back to `type="text"` for. `DomainEditor` just above in the same controls
list is the existing precedent for this escape hatch).

`description` is untouched by a measure-pick change — `applyMeasurePick`
([`MeasurePicker/index.js`](./examples/themes/transportny/components/MeasurePicker/index.js)) only ever merges `graphType`/`fetchMode`/`xAxis`/`yAxis`/`colors`/
`_functions` into `display`, so a caption survives switching graph type/measure/resolution.

This field already had a write source before it had an edit control: [`convert_old_reports.py`](./examples/themes/transportny/scripts/convert_old_reports.py)
writes an old report's per-panel caption (`state.message.text`) into exactly this
`display.description` on conversion (in its `convert_old_reports_lib`) — it was rendering
correctly the whole time, just not author-editable or spec-buildable until this control/the
[`report_build.mjs`](./examples/themes/transportny/scripts/report_build.mjs) `caption` field existed. See [`report-spec.md`](./examples/research/npmrds-reports/report-spec.md)'s
"Per-graph captions" section for the report-building side of this.

## Pattern: chart header + hero stat
The design's trend cards carry a header (kicker + title) and a right-aligned **hero
stat** (the current-year value + a meets/below pill). Build it as a small **`Card`**
placed above the graph in the same band — reuse the **`status_pill`** column type for
the pill and a big value cell for the number. (Not a chart feature — it's a sibling
section, so it stays author-editable.)

## Pattern: heat grid (GridGraph) — month × category with within-row shading

`graphType: "GridGraph"` renders the design-system heat grid. Column targets
differ from Bar/Line: **`xAxis`** = grid columns (e.g. `month`, group:true),
**`yAxis`** = row index (e.g. `region_name`, group:true), **`target: "color"`**
= the cell value (aggregated; `fn:'exempt'` for calc columns). Colors:
`{type:'palette', value:[lo, mid, hi]}` — exactly **3 stops** (linear scale
domain is [min, mid, max]).

- **Within-row normalization** (the "share of each row's total" design): make
  the color column a window-over-aggregate calc —
  `sum(x) * 100.0 / nullif(sum(sum(x)) over (partition by row_col), 0)`.
- **Row order = data order** (no built-in sort-by-value): prepend a hidden
  window calc `sum(sum(x)) over (partition by row_col) as row_total` with
  `sort:'desc'` as the FIRST column — ORDER BY makes rows arrive
  biggest-first and d3groups preserves it.
- Exclude null categories with an explicit IN-list filter leaf (a null row
  renders as a blank band).
- Top month letters: same `xAxis.position:'top'` + `tickLabels` recipe as
  sparks.
- ⚠ Fixed in `GridGraph`: the chart slot only had `flex-1`
  when a left/right legend was set — with `legend.show:false` the grid
  shrink-wrapped to ~its height. The slot now always fills (`flex-1 min-w-0`).

Worked example: congestion_v2 seasonality (section 2175689) — month × region,
% of region's annual delay, 3-stop amber palette.

## Worked example
MAP-21 §02 — three trend charts (Interstate / Non-Interstate / Truck TTTR) over
2016–2025, ignoring the Year selector (no `year_record` leaf), GROUP BY `year_record`
(`year_record` is the `xAxis` column with `group:true`; the metric is a `fn:"exempt"`
calc `yAxis` column with `area:true`). Sections 2173963/64/65 now run on **`avlGraph`** with
the brand emerald area+line; 2173963 also carries the dashed amber 75% target series.

## Source-of-truth code (in `@availabs/dms`, the `graph_new` UI component)

Names to search the library for; the facts above are what they do.

- the `graph_new` index — section entry; `mergeChartDefaults`; theme read.
- `GraphComponent` — passes `graphFormat` to the chart.
- the graph `theme` — `avlGraphTheme` + `ChartDefaults` (brand tokens).
- the avl-graph `LineGraph` — the d3 line renderer
  (hardcoded `curveCatmullRom` → the interpolation hook point).
- the graph section's `config` (in the page pattern's component registry) — section controls (author settings).
