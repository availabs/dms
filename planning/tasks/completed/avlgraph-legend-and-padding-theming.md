# AVL Graph — graph-chrome theming (legend, card padding, admin surface)

**Initiatives:** [dms_author_primitives](../../../../../planning/initiatives/dms_author_primitives.md) · **Status:** done · **Created by:** rdubowsky@albany.edu · **Edited by:** amuro@albany.edu

> **Done 2026-12-22:** Pass 1 and pass 2 items 1 to 3 (legend, caption, tooltip) were done and reviewed in September. Card padding (item 4) and the collapsing legend (pass 3) were never started and are not planned.

**Status:** PASS 1 DONE · **PASS 2 items 1 + 2 DONE, live-verified and owner-reviewed 2026-09-11**
(legend class tokens + back-compat suite; legend caption = author `title` / automatic `unit`, with a
Settings-drawer control) · **item 3 (tooltip) DONE 2026-09-14, live-verified + owner-reviewed** — 6 tokens across all six graph types, Sunburst/Treemap + Bar/Pie merged, GridGraph highlight unified, 443 tests green · **item 4 (padding) NOT started** · pass 3 not started ·
**Started:** 2026-09-09

---

## ▶ START HERE — current state, 2026-09-11

This file is long because it carries the whole design argument and three rounds of corrections. If
you are picking this up cold, you only need this block plus the two sections it points at.

**The goal:** make TransportNY and the reports pages look better. Anything broader defers to a
later task. Work is organised as nine visible punch-list items (see the artifact
below and the "Numbering map" section) across three passes.

### DONE — pass 1 + pass 2 items 1-2, all live-verified

| # | What | Where |
|---|---|---|
| Pass 1, items 01-03 | Gradient legend no longer draws outside its own box; three bands (ramp / 4px mark gutter / labels) so **nothing is drawn on the gradient**; ramp shrinks with a narrow row; inline titles truncate instead of being crushed | `graph_new/components/avl-graph/components/Legend.jsx`, `graph_new/GraphComponent.jsx` |
| Fallback fix | A gradient legend with no usable colour ramp now renders **nothing** instead of a fabricated `0/0.25/0.5/0.75/1` key | `Legend.jsx` (guard in the exported `Legend`) |
| Admin editor | `avlGraphSettings` generates a control per class-string token; the preview pane draws a real graph | `graph_new/theme.js`, **new** `graph_new/Graph.docs.js`, `ui/docs.js` |
| Editor crash fix | The theme editor died for **any** section-component preview (lazy-docs race) | `patterns/admin/pages/themes/editTheme.jsx` |
| Pass 2, item 1 | Legend **class-token layer**: one `classNames` injection covers all six graph wrappers (none were touched). Six tokens — `row`, `swatch`, `label`, `tick`, `ramp`, `title` | `GraphComponent.jsx`, `Legend.jsx`, `themes/transportny/themev2.js` |
| Pass 2, item 2 | Legend **caption**: author-set `legend.title` on any legend + automatic `legend.unit` on linear ones only, via an optional site-supplied `resolveLegendUnit` hook | `index.jsx`, `Legend.jsx`, `config.jsx`, `sectionMenu.jsx`, **new** `MeasurePicker/resolveLegendUnit.js`, `vocabulary.json` |
| Test suite | **352** in `packages/dms/tests` (18 files) + **7** for the resolver. Rendered-HTML goldens captured BEFORE the change lock the untouched case byte-for-byte | **new** `tests/legendLegacyProps.test.js`, `legendThemeTokens.test.js`, `graphComponentLegendTokens.test.js`, `graphLegendTitleUnthemedSites.test.js`, `avlGraphThemeDefaults.test.js`, `tests/fixtures/` |

See **"PASS 1 — IMPLEMENTED"**, **"Item 1 — DONE"** and **"Item 2 — DONE"** below for the
measurements and the two live regressions this pass caused and fixed. Both are worth reading before
item 3, because both came from the same root cause — **wiring a theme token that had been authored
but never read**.

### NEXT — start here

**Pass 2 items 1 and 2 are DONE, live-verified, and owner-reviewed.** Read "Item 1 — DONE" and
"Item 2 — DONE" below only if you need the reasoning; you do not need them to continue. What
remains, in order:

3. **Tooltip** (item 06) — **IN PROGRESS 2026-09-14.** In scope by owner decision, because a
   themed legend beside an unthemed tooltip reads as obviously unfinished. Same shape as the
   legend but a level deeper: it threads through each chart type rather than riding the legend
   prop bag. `HoverCompContainer` already accepts a `theme` prop, never reads it, and nobody
   passes one. **See "Item 3 — tooltip" below for the grounding pass, the de-duplication plan
   and current progress.**
   > **Read the warning under "Two bugs found after the first cut" first.** `tooltip` is already
   > authored as DEAD scaffolding in at least two places. Wiring a dead token is a silent,
   > repo-wide behaviour change for every site that already authored a value — that is exactly how
   > this pass's live break happened. **Grep every theme for `tooltip` and read the values as if
   > they were about to render, because they are.**
4. **Padding** (item 08) — LAST, and as a **per-section chart setting**, not a change to
   `styles[0].padding`. That is what keeps MAP-21 and tsmo2 on today's 16px. See correction 4: the
   section gutter is on the OUTER box, so `p-4` is the only padding inside a card and there is no
   redundancy to reclaim.

Then **pass 3** (item 04, the collapsing legend — the one remaining item that touches
`CategoricalLegend`), and last of all the `reportInlineTitle` dead-code removal + the 367-section
regen.

### Patterns established in pass 2 that items 3-4 should reuse

- **A token replaces the LOOK it names, never the STRUCTURE around it.** `absolute`,
  `whitespace-nowrap`, `min-w-0 truncate`, `shrink-0` and the grid/flex orientation classes stay
  component-owned. A brand cannot know which variant its token will reach.
- **Gate on the SOURCE of a value, not on the component type.** Item 2's live bug came from
  deciding by legend type; the fix was to separate an author-set `title` from an automatic `unit`.
- **Opt-in rendering.** Unset ⇒ byte-identical markup. This is what makes every change safe for the
  ~7,415 MitigateNY graphs, and it is asserted by goldens rather than argued.
- **A site-specific value reaches shared code through an OPTIONAL theme-supplied hook**, handed the
  whole `display`, named for the generic capability. Never read npmrds-only state (`_measurePick`)
  in the library, and never put site vocabulary in a shared name.
- **Show an inherited value as a greyed placeholder**, not as a prefilled value — an author must be
  able to tell "automatic" from "typed". `sectionMenu.jsx`'s `placeHolder` now accepts a function of
  `(display, theme)` for exactly this.
- **Tests before the change.** Capture rendered-HTML goldens from the code as it stands, then make
  the change. `react-dom/server`'s `renderToStaticMarkup` needs no DOM and no new dependency.


### Four constraints that must not be broken

1. **Core `avlGraphTheme` defaults stay byte-identical to today's literals.** This is the only thing
   protecting MitigateNY's **7,415** legend-rendering graphs, which are almost all `CategoricalLegend`.
   Assert it in a test; don't infer it from reading the theme file.
2. **Item 04's `collapse` default is today's behaviour**, with only transportny opting in. It is the
   one remaining item that touches `CategoricalLegend`.
3. **Nothing in this task may require regenerating a report.** If a change would, it is putting a
   decision in the DB that belongs in the theme or in code — rework it. (The inline-title `||`
   back-compat is what buys this; see that section.)
4. **`Legend`'s old flat prop shape keeps working.** Deliberate exception to Ryan's
   no-dead-code-paths preference, for MitigateNY.

### How to verify

```bash
npx vitest run packages/dms/tests --root src/dms          # 18 files / 352 — the fast gate
npx vitest run src/themes/transportny/components/MeasurePicker/__tests__/   # resolver, 7

# local API is :3001 (.env), NOT the :4444 in CLAUDE.md's examples
node scripts/npmrds-reports/report_probe.mjs \
  "reports/annual_average_study?routes=2207838&asOf=2026-07-23" --auth --wait 18000 \
  --eval scratchpad/npmrds-sub/tmp/legend_geom.mjs --no-json     # geometry: expect slack_in_box: 0
node scripts/npmrds-reports/probe_corpus.mjs                     # mandatory on every touch
```

- **Browser URLs need the `/npmrds` prefix** — `report_probe.mjs` takes a BARE slug because
  `/npmrds` is already in its default `--host`. Full URL:
  `http://www.localhost:5173/npmrds/reports/annual_average_study?routes=2207838&asOf=2026-07-23`.
- **Data-bearing legend pages:** `reports/annual_average_study?routes=2207838&asOf=2026-07-23`
  (4 gradient ramps + categorical legends) and `reports/snapshot?routes=2207390&asOf=2026-08-20`
  (7 gradient + 1 categorical — the fixture that caught the unit-on-a-categorical-legend bug).
  **The old note that `snapshot`/`seasonality` render blank is STALE** — they carry data now, which
  is also why `probe_corpus.mjs` reports "was blank → has content" blockers against its stored
  baseline.
- **`probe_corpus.mjs` was non-deterministic; FIXED 2026-09-14.** The note that used to live here
  claimed "majors (53) and the rest of the output are stable" — that was wrong. A proper A/A gave
  8 blockers/56 majors vs 9/51 with only 3 of 17 blocker-instances reproducing. Root cause was the
  probe settling on `networkidle` + a fixed `--wait`, which under load closed the browser with
  2-12 requests still in flight — a section that had not finished fetching reads as "blank" AND
  its query reads as "no longer fires", so one bug produced both symptoms.
  `report_probe.mjs` now waits for real quiescence and the suite verifies as deterministic
  (three consecutive runs, zero findings). **Baselines were re-captured 2026-09-14** once that
  was safe. A single run is the answer; varying results would themselves be the bug. Full record:
  `planning/transportny/tasks/current/report-probe-expect-and-golden-corpus.md`, §2026-09-14.
- **A `sections with content: 0/1` result with page text "Welcome back." is an EXPIRED AUTH TOKEN**,
  not a regression. Re-mint with `bash scratchpad/npmrds-sub/mint_token.sh`.
- **Theme editor:** `http://www.localhost:5173/list/theme/47f862e5-3e7b-4dff-a80a-28e57c127359/graph`
  — pick `avlGraph` in the left dropdown. The `theme_id` is **not** the theme row's id; see
  `skills/using-the-admin-theme-editor.md`, written 2026-09-10 because none of this was documented.
- The `--eval` probes used above live in `scratchpad/npmrds-sub/tmp/` (gitignored, throwaway); each
  one is small enough to rewrite from the measurements quoted in the sections below.

### Read next
Artifact **https://claude.ai/code/artifact/8adeb3e1-a319-4ba2-9f4e-6a4580b72bf8** ("Report Graph
Punch List") is the plain-language version of all nine items — glossary first, then See → Why →
After per item. Ryan's feedback on the first draft was that a ranked-code-findings review read as
vague; the artifact is the corrected form, and the same lesson applies to whatever gets written next.


---

## Item 3 — tooltip (DONE 2026-09-14 · live-verified, owner-reviewed)

### The dead-token sweep (done first, as the warning above demands)

Every theme in `src/themes/` grepped for `tooltip`. Live, `avlGraph`-shaped, authored-but-never-read:

| theme | value | note |
|---|---|---|
| transportny `themev2.js:1991` (`graph.styles[0]`) | `rounded-[6px] bg-[#0F1722] text-white text-[12px] px-2.5 py-1.5 shadow-lg font-proxima` | **this is the value we want** — matches the design system's own `theme.js:1152` |
| tessera `tessera-theme.js:934` (`graph`) and `:949` (`avlGraph`) | slate/parchment, `rounded-none`, bordered, `tabular-nums` | goes live on tessera the moment the token is read |
| tessera `tessera-theme-v6.js:954` / `:969` | board/chalk, `FONT_MONO`, `rounded-md` | same |
| avail `theme.js:1245` | `{ show, fontSize }` — an **object** | inside a component-docs example blob, NOT a theme style token. Not in the render path, but it shows the name is overloaded. |

**Owner decision 2026-09-14 (Ryan): let tessera's values go live, then eyeball tessera afterward**
— same precedent as pass 2 item 1, where transportny's and tessera's dead `legend` tokens went
live and the fallout was fixed. Tessera's values read as real design-system intent, not accidents.

**Do not conflate `display.tooltip` with the theme token.** `composeMeasureConfig` writes
`display.tooltip = { valueFormat, yFormat }` per section — data formatting, not a class string.

### Why the tooltip needs a de-duplication pass first (Ryan's call, 2026-09-14)

`HoverCompContainer` is only the positioned shell (`absolute z-50 rounded bg-inherit`, an inline
JS `boxShadow`, `width: max-content`). The visible look lives in **six separate `DefaultHoverComp`
implementations**, one per wrapper. The legend's "one `classNames` injection covers all six
wrappers" trick does not apply. Ryan asked whether they could be shared instead. Measured, they
are three groups, not one:

| group | members | finding |
|---|---|---|
| **A** | Sunburst, Treemap | **byte-identical** — `diff` returns nothing. 48 duplicated lines, down to the same commented-out `makeLabel` sketch and the same tab indentation. |
| **B** | Bar, Pie, Grid | one skeleton (title → rows of `swatch · label · value` → optional total). Bar vs Pie differ in exactly **three** things: `showTotals = true` vs no default (⇒ Pie omits the total when the prop is absent), row order (`.reverse()` vs value-descending), and swatch colour source (`data.barValues[key].color` vs `data.colorMap[index][key]`). Grid adds three **structural** differences: two stacked absolutely-positioned swatches (bg underlay + value colour, `ml-7` on the label to clear them), highlight via inline `outline: 2px solid #000` rather than `border-2 border-current`, and `grid grid-cols-1 gap-1` instead of `flex flex-col`, plus `keyTotal`/`singleCell`. |
| **C** | Line | genuinely different — a `(Line Total)` header column, three-column rows, and a second pass over `data.secondary` with its own `grid grid-cols-3` markup. **Deliberately excluded from any merge**; folding it in would mean a variant flag on every row. |

### Stage 0 — goldens before the change · DONE

The six comps were module-private. Each is now exported under a distinct name
(`DefaultBarHoverComp`, `DefaultPieHoverComp`, `DefaultGridHoverComp`, `DefaultLineHoverComp`,
`DefaultSunburstHoverComp`, `DefaultTreemapHoverComp`) — distinct because `index.js` does
`export * from` each wrapper and identical names would collide.

- **new** `tests/fixtures/hoverCompCases.jsx` — 22 cases across all six comps
- **new** `tests/fixtures/capture-hoverCompLegacy.mjs` + `hoverCompLegacy.golden.json`
- **new** `tests/hoverCompLegacyMarkup.test.js` — **30 tests**, all green

The goldens pin the current behaviour *including the parts that look like accidents*: Pie's
missing `showTotals` default, Grid dropping null-valued rows, single-key suppressing the total.

**A gap found and closed in the fixture itself.** The first capture used `alpha: 12, beta: 30`,
for which Bar's `.reverse()` and Pie's value-descending sort *coincidentally agree* — Bar and Pie
rendered byte-identically, so a shared component could have picked either ordering and still
matched every golden. Two cases (`bar: row order is key-reversed`, `pie: row order is
value-descending`) now use `alpha: 30, beta: 12`, which separates them.

### Stage 1 — de-duplicate, zero visual change · group A DONE

**new** `components/avl-graph/components/HoverComps.jsx` holds `LabelValueHoverComp`, the body
copied **verbatim** from SunburstGraph (byte identity of the two originals verified
programmatically, not by eye). Both wrappers now alias it:

```js
export const DefaultSunburstHoverComp = LabelValueHoverComp;
```

The per-wrapper alias is kept deliberately, so the goldens still mean "what Sunburst renders"
rather than becoming trivially true if someone later forks one.

**429 tests / 24 files green** after the merge.

### Stage 1 — group B · DONE (Bar + Pie merged; Grid and Line keep their own bodies)

**The whitespace worry never materialised.** Keeping the shared component's JSX at the same
nesting depth preserved the class strings exactly — all 22 goldens still pass **byte-for-byte**,
no normalisation needed. The proposed relaxation of the byte-identical rule was withdrawn.

**new** `SeriesRowsHoverComp` in `components/HoverComps.jsx` backs Bar and Pie. Their three
differences are call-site props: `orderedKeys`, `colorForKey`, and `showTotals` (left undefaulted,
so Pie still omits the total when the prop is absent).

**Grid and Line keep their own bodies**, on measurement rather than taste. Per-row structural
fingerprints from the goldens:

| | bar | pie | grid | line |
|---|---|---|---|---|
| direct children per row | 3 | 3 | 4 | 3 |
| descendants per row | 3 | 3 | 4 | **8** |
| levels below the row | 1 | 1 | 1 | **3** |
| swatch divs | 1 | 1 | **2** | 1 |

Pairwise distance: bar≡pie = 0, grid = 3 from both, **line = 7 from bar/pie and 8 from grid** —
line is the outlier in every direction, and marginally *further* from grid than from bar. Its row
nests three levels because each of its three columns is a div wrapping a div, and it carries a
per-series running total nothing else has. Grid's only real deviation is the doubled swatch
(an opaque underlay behind a translucent cell colour).

### Stage 2 — theme it · DONE, live-verified 2026-09-14

**SIX** tokens, injected once and reaching all six components. The injection rides
`hoverComp.classNames` through each wrapper's `restOfHoverCompData` spread — the mirror of the
legend's `legend.classNames` trick, and the reason Grid and Line did not need merging for the
theming to work.

| token | replaces | stays component-owned |
|---|---|---|
| `tooltip` | container background / radius / typography / elevation | `absolute top-0 left-0 z-50 pointer-events-none whitespace-nowrap`, **`hover-comp`** |
| `tooltipTitle` | title typography + its rule | per-comp spacing, Line's `flex-1` |
| `tooltipSwatch` | `rounded-sm` | `color-square w-5 h-5`, Grid's `absolute z-10 / z-50` |
| `tooltipValue` | `text-right` | `flex-1` |
| `tooltipRow` | **appended**, not replacing — for row padding | `flex items-center`, **`border-2`** |
| `tooltipRowActive` | the `border-current` highlight | `border-transparent` on inactive rows |

`border-2` is deliberately OUTSIDE `tooltipRow`: a border colour with no border width renders
nothing, which is precisely the dead-CSS bug the audit found in LineGraph.

**GridGraph's highlight was unified onto the same mechanism.** It used an inline
`outline: 2px solid #000` — unreachable by any theme and hardcoded black, so once the other
tooltips were themed it kept a black row marker while everything else followed the token. It now
uses `border-2` + `rowActive`. Goldens re-captured deliberately; the diff was verified per case:
Bar/Pie whitespace-only, Line/Sunburst/Treemap byte-identical, **Grid the only real change**
(gains `border-2`/`border-current`/`border-transparent`, loses the inline outline).

#### Two wiring misses — same shape, both found by MEASURING, not by tests

1. **`theme` never reached the graph at all.** Every wrapper destructured a `theme` prop and
   BarGraph had forwarded it to `HoverCompContainer` for years, but `GraphComponent` never passed
   one — so `theme.tooltip` silently did nothing on a real page while every unit test passed.
   (This also means this file's earlier "correction" claiming BarGraph already forwarded it was
   wrong in effect: the forward existed, the value did not.)
2. **`tooltipRow` was added to the components and the theme but not to the injection object.**
   It no-opped; the before/after screenshots were identically sized, which is how it was caught.

Both are invisible to component-level tests: each half is correct in isolation and only the wire
between them is missing. **new** `tests/graphComponentThemeWiring.test.js` (5) stubs the graph
component and asserts the props it actually receives, including an **exhaustive** check that every
`tooltip*` key a theme authors appears in the injection — a dropped key now fails the suite.

**Tests: 443 green across 26 files.**

### transportny values authored (`themev2.js`)

The authored `tooltip` value was dead scaffolding — `bg-[#0F1722] text-white … px-2.5 py-1.5` —
and looked wrong the moment it was seen live. Grounds, not taste: it was the ONLY dark surface in
the design system (every popover, modal, drawer and card is `bg-white` + `border-zinc-950/10` +
a shadow), `#0F1722` is otherwise an ink colour, and a dark fill inverts the contrast the series
palettes were built for — they are chosen to sit on a white plot. It now matches
`navigableMenu`'s popover, the closest analogue.

```js
tooltip:          "rounded-[8px] bg-white border border-zinc-950/10 text-slate-700 text-[12px] shadow-lg font-proxima"
tooltipTitle:     "font-proxima text-[12px] font-semibold leading-5 text-slate-900 border-b border-zinc-950/10"
tooltipValue:     "text-right tabular-nums text-slate-900"
tooltipRow:       "py-0.5"
tooltipRowActive: "border-slate-300"
```

**No padding in the `tooltip` token, deliberately** — the tooltip BODY keeps its own
`px-2 pt-1 pb-2`, so a padded container double-pads the panel (measured live: container
`6px 10px` + body `4px 8px 8px` before the fix; container `0px` after).

**Active-row marker — RESOLVED 2026-09-14.** The historical look inherited `border-current`
(dark) and the first pass to `border-slate-300` read as too faint. Rather than change colour and
spacing together, padding was tested in ISOLATION on the theory that the real problem was the 2px
border sitting directly on the text with no vertical padding. It was: **owner accepted grey +
`py-0.5`**. The title's bottom rule keeps the matching light treatment, which leaves state (the
active row) as the stronger signal and the header rule as a quiet divider.

### Live verification (2026-09-14, `reports/snapshot?routes=2207390&asOf=2026-08-20`)

Measured from the DOM, not judged from a screenshot:

| | before | after |
|---|---|---|
| container background | `rgb(15,23,34)` | `rgb(255,255,255)` |
| container padding | `6px 10px` | `0px` |
| tooltip box | 317×78 | 304×67 |
| row classes | `… border-2 rounded transition border-current` | `… border-2 rounded transition py-0.5 border-slate-300` |

**`probe_corpus.mjs`: 8 blockers / 56 majors / 0 minors.** Seven blockers are the documented
flaky blank↔content class; the eighth is a MapTiler style fetch failing (external). All 56 majors
are the same "/graph query no longer fires" kind. **This file records ~53 as the stable baseline
— the delta is unexplained and no A/A run was done.**

**GridGraph's tooltip was confirmed live by the owner** ("grid graph looks good"), not by the
probe. Automated hover on a GridGraph is unreliable and should not be attempted this way: the
snapshot heatmap's cells are sub-pixel, so a synthetic `mouse.move` lands between cells and no
tooltip fires. The probe located a `rect.avl-grid` and still got `tooltip: null`. Bar/Line/Pie
hover automates fine — see `skills/traversing-report-pages.md`.

### Not done / follow-ups

- **Dead classes left in place, deliberately.** Removing LineGraph's inert
  `border-current`/`border-transparent` at `:78`/`:125`, and the two dead CSS rules
  (`.hover-comp table.hover-table`, `.hover-comp .secondary .color-square`), would change rendered
  markup and force a golden re-capture. Kept separate from this additive change.
- **The `probe_corpus.mjs` majors delta (56 vs a recorded ~53)** is unexplained; no A/A run was
  done. All are the same "/graph query no longer fires" kind and none touch the tooltip path.
- **Dead classes left in place, deliberately** (unchanged from above): LineGraph's inert
  `border-current`/`border-transparent` at the inner row, and the two dead CSS rules
  (`.hover-comp table.hover-table`, `.hover-comp .secondary .color-square`).
- Tessera's authored `tooltip` values went live per owner decision; **tessera not eyeballed.**
- **Split out as its own task, deferred by the owner 2026-09-14:** the tooltip swatch is muted so
  hard (20% alpha on Line, `opacity: 0.2` on Bar/Pie) that a dark series reads as light grey, and
  LineGraph keys the muting on VALUE RANK rather than the pointer, so one series changes colour as
  you sweep along x. Pre-existing, not caused by item 3. See
  [`tooltip-swatch-muting-obscures-series-color.md`](./tooltip-swatch-muting-obscures-series-color.md).
- Tessera's authored values go live per owner decision; **tessera not yet eyeballed**.

### Stage 2 — theme it · NOT STARTED

Once B is merged the token set lands in ~3 places instead of 6: `HoverCompContainer` (bg / text /
font / radius, replacing the hardcoded `rounded` and the inline `boxShadow`), the two shared
comps, and Line threaded once by hand. Unset ⇒ byte-identical markup, as with the legend.

---

## Objective

`theme.avlGraph.chartDefaults` already carries brand-driven axis fonts/colors/gridlines
(`avlgraph-theme-integration.md`, `graph-axis-font-theming.md`, both DONE 2026-06-03) — merged under a
section's own `display` via `mergeChartDefaults`, threaded into `GraphComponent.jsx` (e.g.
`axisFontProps`). The **legend never got that same treatment**: `Legend.jsx` takes no theme prop at
all, and the graph card's own outer padding is one untouched Tailwind class shared by every site. This
extends the established pattern to both.

**Reframed 2026-09-10, in Ryan's words.** "The impetus behind this research/task, which I should have
stressed, is to **make TransportNY, and the reports pages, look better**. Work that goes beyond that
can be deferred to a separate later task." So:

- The measure of done is **what a report page looks like**, not the breadth of the token surface.
- The scope is **graph chrome** — legend + **tooltip** (Ryan: "it kinda needs to be included, it will
  be very obviously out of place otherwise") + card padding — not just "legend and padding".
- The **admin theme-editor** work is explicitly *secondary* and is included only in its cheapest form,
  justified by **verification speed** (its live preview shows a token change without a report-page
  rebuild), not by the admin story. Anything beyond those two pieces defers.
- Dark mode is out. See "Decided by Ryan" below.

This is Phase 5 ("open-ended graph/section polish") of
`planning/transportny/tasks/current/npmrds-reports-routes-feedback-triage.md`, split out here per the
root `CLAUDE.md` task-routing rule (the target files live in this submodule). See
`planning/transportny/tasks/current/graph-card-padding-and-legend-theming.md` for the transportny-side
tracking (the actual per-site token values, live-verification against real report pages).

## Current-state grounding (2026-09-09, read the real code, not assumed)

**Padding — already themeable, just never tuned.** `GraphComponent.jsx`'s outer wrapper (~line
166-171) applies `theme.padding` as a Tailwind class directly. `theme` =
`getComponentTheme(contextTheme, 'avlGraph', activeStyle)` (`graph_new/index.jsx:102-103`) — a real,
wired lookup. Core (`graph_new/theme.js`) defines **two** styles, `"Light Mode"` (index 0) and
`"Dark Mode"` (index 1), both `padding: "p-4"`. Transportny (`themev2.js:1971-1977`) defines **only
one** style, named `"default"` (index 0, pinned via `options: { activeStyle: 0 }` — transportny's
avlGraph has no dark-mode variant at all), also `padding: "p-4"` — identical to core, never actually
tuned. ~~This sits *inside* the generic per-section grid-cell gutter (`sectionArray`'s
`defaultPaddingStep`, transportny = `"3"` = 12px) — two stacked paddings today.~~ **Wrong, corrected
2026-09-10 (correction 4 below): that gutter is on the OUTER box, outside the card chrome that draws
the border/radius/bg (`sectionArray.jsx:100-106`). `p-4` is the only padding inside a card — nothing
is stacked, so there is no redundancy to reclaim.**

**Legend — zero theme tokens in the render path, but a scaffold for exactly this already exists,
dead.** Legend *position* is already handled UI-side (`composeMeasureConfig.js`'s
`DEFAULT_LEGEND_POSITION_BY_GRAPH_TYPE`, seeded once at section-creation; a QuickControls "Legend"
pill lets an author change it live — that piece is done, out of scope here). The actual legend
**render** (`ui/components/graph_new/components/avl-graph/components/Legend.jsx`) is 100% hardcoded
Tailwind, confirmed via `grep -n "theme\." Legend.jsx` — zero matches: fixed text sizes
(`text-xs`/`text-sm`), fixed swatch sizes (`w-4 h-4`), fixed `SizeMap` pixel dimensions, hardcoded
tick-mark styling (`border-current`). `chartDefaults.legend` today only carries `{ show }`
(`graph_new/theme.js:35`).

**Real find, not in the original grounding pass**: transportny's `graph.styles[0]` (`themev2.js`)
already defines `legend: "flex items-center gap-4 font-mono text-[10.5px] uppercase tracking-wider
text-slate-500"` and `legendSwatch: "h-0.5 w-4"` — flat Tailwind-class theme keys, sitting right next
to `axis`/`grid`/`tooltip`/`title`/`subtitle`/`text`. Confirmed via a repo-wide grep
(`theme\.legend\b|\.legendSwatch\b`, `src/`) that **none of these five are ever read** by
`GraphComponent.jsx`, `Legend.jsx`, or any axis renderer — only `title`/`subtitle`/`text`/`textColor`/
`padding` are actually consumed (`GraphComponent.jsx:32,38,46,168`). This reads as an earlier,
abandoned attempt at exactly this theming pass — `axis` was superseded when the axis-font work added
the more granular `chartDefaults.xAxis`/`yAxis` keys instead, but `legend`/`legendSwatch`/`tooltip`
were never picked back up. ~~**Open decision for Ryan**: repurpose/wire these existing flat keys …, or
delete them as dead weight and theme purely through `chartDefaults`.~~ **Decided 2026-09-10 — it's a
false choice: wire them AND add flat `chartDefaults` keys, split by the test "would a section author
ever want to override this on one graph?" See "The corrected token contract" below. Note the
transportny values themselves should be *replaced*, not revived verbatim — the design system's report
mockup later converged on `Legend.jsx`'s own render (16px rounded swatch, sentence-case 12px Proxima
label, `npmrds-report.js:361`), so the authored mono/uppercase/`h-0.5` treatment is the older look.**

**A real, reproducible bug this gap causes** (confirmed live on `reports/snapshot`,
`getBoundingClientRect()` measurement on 3 of the affected graphs, not eyeballed — see the
transportny-side file for exactly which): the gradient/scale legend's outermost tick sits flush
against the graph card's own right edge — `card.right - svg.right` showed a ~17px margin for the
chart's own axes, but the legend overlay ignores that margin entirely and its last tick label clips
against the card boundary. Zero unit suffix is ever appended (a bare `44` reads as nothing without the
y-axis label alongside it). GridGraph specifically (`GridGraph.jsx` ~line 199-213) builds its `legend`
object (categorical swatch-list, or `VerticalLinearLegend`/`HorizontalLinearLegend` for a d3
`scaleLinear` gradient) and renders through this same untheme'd component — the graph type most likely
behind the "legend quality pass, especially GridGraph" ask.

**Confirmed NOT in scope of this fix**: the Route Map's own legend (the "Legend / 1 LAYER" overlay with
a `VALUE` label + info icon seen live on `reports/snapshot`) is a **completely separate code path** —
`gis_dataset/pages/Map/Layer2.jsx`'s `LegendContainer`/`LegendCmp`, themed via `mapTheme.legend.*`
(`MapEditor/components/LayerEditor/PopoverEditor/PopoverControls.jsx`), nothing to do with
`graph_new/Legend.jsx`. An earlier draft of this doc listed "Route Map" among the affected graphs by
visual similarity alone, without checking the render code — corrected here. If the Map's own legend
needs the same clipping/unit treatment, that's a separate, unscoped task against
`gis_dataset/pages/Map/`.

## Design artifact

**https://claude.ai/code/artifact/8adeb3e1-a319-4ba2-9f4e-6a4580b72bf8** ("Report Graph Punch List",
rewritten 2026-09-10) — the current one, and the right entry point. **Rewritten after Ryan's feedback
that the first version was too vague and jargon-heavy** ("You say a ton of stuff but its kinda vague
and uses a lot of pronouns and IDK what it means"): it now leads with a glossary of the five terms
that caused it (categorical legend / gradient legend / ramp / tick / squeeze guard), then nine
punch-list items each written as **See → Why → After** in plain language, ordered by visibility on a
report page. The code contract is demoted to a short "how it's built" section. Contains the horizontal
linear legend rebuilt at true pixel geometry (same absolute offsets as the real component) for items
01-03, before/after tooltips for 06, and the three collapse tiers for 04.

Superseded, do not send anyone to these:
- The 2026-09-10 first version of the same URL, titled "Graph Chrome Tokens" — organized as
  corrections-to-a-plan rather than around what a report page looks like. Same content, wrong frame.
- `https://claude.ai/code/artifact/9ffcc86a-768e-4fef-9f14-f9abeb76d545` ("AVL Graph Skins",
  2026-09-09) — the 3-skin NPMRDS/Ledger/Console framing; its token shape is the one corrected below.

**Lesson worth keeping:** a design artifact for this project should lead with what changes on screen
and define its terms. Ranked code findings read as vague to someone who isn't holding the code.

## Numbering map (this file ↔ the artifact)

This file numbers **corrections 1-4** and **defects 5-6** — those are review findings. The artifact
numbers **punch-list items 01-09** — those are things a reader sees on a report page. They map:

| Artifact item | Here |
|---|---|
| 01 last gradient number cut off | correction 3 (anchoring, not `endCapMargin`) |
| 02 color bar is 250px regardless of card | defect 5 |
| 03 title and legend fight over one row | defect 6 + the `reportInlineTitle` section |
| 04 legend wraps to 3 lines on a small card | pass 3 / decision 4 |
| 05 legend has no brand styling | the original ask; correction 1 (key names) + 2 (plumbing) |
| 06 tooltip has no brand styling | decision 1 — Ryan put it in scope |
| 07 gradient numbers carry no unit | correction 3's tail (drop the `unit` token, use `valueFormat`) |
| 08 card padding uniform and untuned | correction 4 |
| 09 numbers jitter | new, trivial (`tabular-nums` in the Layer A keys) |

## The four corrections (2026-09-10, each checked against the code)

**1. `legend.scale` is a name collision that fails in exactly the case it targets.** Every graph
wrapper spreads `props.legend` and then *overwrites* `scale` with its own d3 color scale —
`components/GridGraph.jsx:206-212` unconditionally, `components/BarGraph.jsx:262-273` whenever
`colors.byValue`. A nested `chartDefaults.legend.scale` object is destroyed one hop before
`Legend.jsx` reads it. It would appear to work on a *categorical* legend (nothing overwrites `scale`
there) and silently vanish on the linear one. **Wrapper-owned keys any new token must avoid:**
`type`, `orientation`, `scale`, `colors`, `colorsByKey`, `categories`, `format`, `actions`,
`onEnter`, `onLeave`. Author-owned: `show`, `position`, `size`, `label`. Everything else is free.
Flat is also what the merge already supports — `mergeChartDefaults` (`index.jsx:21-29`) deep-merges
`legend` exactly one level, so a section writing `display.legend = {show, position}` keeps every
theme key beside it; a nested object would need that merge deepened too.

**2. The threading step is already built, and not in the file the old scope named.**
`GraphComponent.jsx:277` already passes `legend={get(graphFormat, "legend", {})}`, and
`GraphComponent` never renders `Legend` at all — the six graph wrappers do, each already spreading
`{...legend}` into it. **Any flat key added to `chartDefaults.legend` reaches `Legend.jsx` as a prop
today with zero plumbing.** The only real plumbing question is the class-string layer, which
`Legend.jsx` can't resolve itself (the style is picked per-section by `activeStyle`, which the legend
never sees) — one injection at `GraphComponent.jsx` covers all six wrappers without touching them:

```js
legend={ {
  ...get(graphFormat, "legend", {}),
  // Theme-sourced chrome. Injected here, not read in Legend.jsx: the legend can't resolve the
  // section's own activeStyle. `classNames` collides with none of the wrapper-owned keys above.
  classNames: { row: theme.legend, swatch: theme.legendSwatch, label: theme.legendLabel,
                tick: theme.legendTick, ramp: theme.legendRamp },
} }
```

**3. `endCapMargin` asks the theme to pay for a layout bug, and can't cover it.**
`HorizontalLinearLegend` declares a box of exactly `SizeMap.medium` = 250×30, then positions the
terminal tick's label at `translate(scale(max) + 4px)` (`Legend.jsx:191-197`) — the label *starts 4px
outside its own container* and runs its full text width further. The two interior "above" ticks escape
the top the same way (`-200%`), and `VerticalLinearLegend` renders four cells of `height/4` **plus** a
fifth tick, so it overflows its declared height by one tick. Every report card is rounded, and a
rounded section chrome box gets `overflow-hidden` (`sectionArray.jsx:126`) — so this is a hard clip,
not a tight margin. A fixed margin can't size it: `formatMinutesAuto` (`components/utils.js:37-42`),
which is GridGraph's *own default* formatter, emits `"14.06 min"` ≈ 54px, so the overflow is ~42px and
`endCapMargin: 14` covers a third of it. **Fix by anchoring, not reserving:** interior ticks center on
their value, the first tick left-aligns at `x=0`, the terminal tick right-aligns to the ramp end, and
the above-row gets a reserved band. Rendered box == declared box for any label length, on every site,
themed or not — which matters because no other site will ever set `endCapMargin`.

**4. The padding half depends on the legend half, and there's no double padding to remove.** The
section's gutter is on the *outer* box; the card chrome (border/radius/bg) is an *inner* box inside
it, and content padding inside the card is explicitly the component's job
(`sectionArray.jsx:100-106`). Nothing is stacked — the earlier "two stacked paddings today" reading
was wrong. `p-4` is the only padding inside a card, and because the card clips, it is currently the
accidental cover the overflowing legend depends on: cutting it to `p-3` before correction 3 lands
makes the clip 4px worse. The design system already has the answer nobody cited — graph-card contract
clause 4 (`pages/npmrds-report.html:50`, "Plot padding is the card's, not the section's. Section
padding is the grid gutter") is what's implemented, and the mockup spends it *asymmetrically*
(`px-4 pt-4` plot, `px-4 pb-3` under the legend). `theme.padding` is a free-form class string, so the
asymmetry needs **no code at all**.

## Two defects the old scope didn't cover

**5. The gradient ramp is a hardcoded absolute width that ignores the card.** `SizeMap` is
`{medium: [250,30], large: [400,40]}` (`Legend.jsx:7-10`) — pixels, not proportions. On a size-4 card
(~268px of content width) a top-positioned 250px ramp consumes the whole row. The squeeze guard is
deliberately scoped to categorical legends only (`enabled: legend.type === "categorical"`,
`components/BarGraph.jsx:390-393`) on the reasoning that a linear legend "is a fixed pixel width by
design", and GridGraph — the type most likely to carry one — has no guard at all. So `rampLength`
should resolve as `min(value, 100%)`, not be another absolute number.

**6. With the inline title, title and legend are both unshrinkable.** They share one
`justify-between` row (`components/GridGraph.jsx:424-432`); transportny's `title` token ends in
`shrink-0` (`themev2.js:1982`) by design, and the legend can't shrink either because its ramp child
has an explicit `width:250px`, which floors the flex item's `min-width:auto`. Two unshrinkable items
in a narrower row overflow, and the rounded card clips whichever loses. Defect 5 fixes half; the rest
is the clause-5 decision below.

## The corrected token contract — two layers, one test

The old "open decision" between flat class-string keys and nested `chartDefaults` is a false choice:
both idioms are already here and both are right. The test that assigns a token to a layer is
**"would a section author ever want to override this on one graph?"**

**Layer A — class strings on the `avlGraph` style** (brand chrome, never per-section), authored next
to `title`/`subtitle`/`text`/`padding`, delivered via the `classNames` injection above:
`legend` *(exists, dead)*, `legendSwatch` *(exists, dead)*, `legendLabel`, `legendTick` (the place
`tabular-nums` belongs), `legendRamp` (radius / hairline ring), `legendDot` (only if clause 5 gets
built), `tooltip` *(exists, dead — `HoverCompContainer` takes a `theme` prop, never reads it, and
nobody passes one)*, `padding` *(exists, live)*.

**Layer B — flat keys under `chartDefaults.legend`** (author-overridable by construction, CSS/numeric
valued, exactly the axis-font precedent; unset ⇒ today's literal so a site that sets nothing renders
identically): `show`/`position`/`size` *(exist)*, `rampLength`, `rampThickness`, `tickCount` (the
hardcoded 5 quartile ticks; 3 on a narrow card), and optionally `collapse: 'cap' | 'dots'`.

**Dropped from the old shape:** `scale` (collision), `endCapMargin` (the anchoring fix replaces it),
`unit` (`format` already does this — GridGraph already passes one, so the unit belongs in that
measure's `valueFormat`), and `swatchSize`/`gap`/`fontSize`/`fontWeight`/`textColor` (these are look,
so Layer A, where Tailwind arbitrary values already cover them).

The three dead keys aren't abandoned scaffolding to delete — `legend`, `legendSwatch` and `tooltip`
are authored in transportny's theme *and* in the design system's own `theme.js`, two independent
statements of intent. They were never wired, which is a different problem from being wrong.

## The admin theme editor — secondary, included only for verification speed

**Scope note, Ryan 2026-09-10:** "The admin side of this is really secondary… But I guess if the admin
stuff is easy and/or makes it easier for us to verify, I am ok doing it now/soon/earlier." So this is
in, at its cheapest, for one stated reason: **the editor has a live preview, so a legend/tooltip value
can be changed and seen immediately instead of rebuilding a report page and reloading.** That's the
justification to hold it to — not the admin-empowerment story. Everything past the two pieces below
defers to its own task.

`patterns/admin/pages/themes/editTheme.jsx` is a live in-product theme editor: per-component controls
generated from `theme.settings(theme)` beside an iframe live preview. Two gaps stop it covering graphs:

- **`avlGraphSettings` exposes one control** — a style picker, nothing else (`graph_new/theme.js:62-76`).
  Not one token is editable, including the ones this task adds.
- **The preview pane has no graph** — `compOptions` lists `Graph`, but `ui/docs.js` has no `Graph`
  entry, so the pane falls back to `UI['Graph']` with no props. **This is the piece that makes the
  other one useful for verification** — without it there's nothing to preview against.

The first is nearly free: `SideNav.theme.jsx:126-133` already generates one `Textarea` per key of the
active style (`path: \`sidenav.styles[${activeStyle}].${k}\``). Copied to `avlGraph`, every Layer A
class string becomes editable the moment it's wired, with no per-key work. Layer B's nested
`chartDefaults` keys aren't covered by that flat generator — leave them out unless a pass-2 value
actually needs live tuning.

## `reportInlineTitle` — first proposal WITHDRAWN, revised below

**~~Drop the `theme.titleInlineWithLegend` term so `legend.show && position.startsWith("top")` is the
rule on its own, then delete `styles[1]` and both stamps.~~ WRONG — Ryan caught it 2026-09-10:**

> "I am pretty sure this will cause a regression for all graphs that have a legend at the top. The old
> styling, before `reportInlineTitle`, had the title on its own line no matter where the legend was.
> The theme boolean check, I believe, is so that ALL OTHER projects don't automatically have their
> legends/titles rearranged… Theres a bunch of sites OUTSIDE of transportNY that also use `avl-graph`
> and are built with the assumption that the graph title and legend will get their own row."

He's right, and `GraphComponent.jsx:146-152`'s own comment says exactly this ("NOT the site-wide
default, so most NPMRDS graphs are untouched") — I read it and reasoned past it. Dropping the flag
switches the inline row on for every site with a top legend. **Do not do this.**

### Revised twice. FINAL (Ryan's call, 2026-09-10): drop the theme token, defer the removal to last

> "your new fix, I think you can drop the theme token for it. Because the graph setting for inline
> title is new, all existing stuff wont have it set, so it wont cause any regressions. We are still in
> the testing/validation phase, so we can regenerate / recreate reports if we need to. Id rather keep
> the code clean / concise than keep in this (or almost any) dead code path that we no longer need.
> BUT, since I'd need to regen to test the inline titles, I want you defer the 'remove dead code'
> portion of this to the end, after we have validated pretty much all other pieces."

**His no-regression reasoning is right, with one distinction worth stating so nobody misreads it
later:** it holds for **other sites** — none of them set `display.title.inline`, so dropping the theme
token leaves them exactly as they are (title on its own line). It does **not** hold for **existing
NPMRDS report sections**: **367** of them carry `activeStyle: 'reportInlineTitle'` (measured above),
and those render a *stacked* title until regenerated. That's the regen he's accepting, and it's why the
removal goes last.

**Sequence, in this order:**
1. Add the `display.title.inline` path; both builders set it on new sections. Keep
   `theme.titleInlineWithLegend` working (the `||`) so the 367 existing sections are untouched while
   items 01-09 are validated.
2. Validate everything else (passes 1-3).
3. **Last:** delete the `||` back-compat term, delete `styles[1]` (`reportInlineTitle`) from
   `themev2.js:2028-2044`, delete both `activeStyle` stamps — then regenerate the 367 report sections
   and verify inline titles came back.

Shape of step 1 (the flag survives, default off, so no site is affected):

```js
// 1 · core ChartDefaults — every site keeps today's behaviour
title: { inline: false }

// 2 · transportny brand chartDefaults — ALSO false, preserving Ryan's 2026-09-04 call that this is
//     deliberately not site-wide (Macro View / MAP-21 / hand-authored stay stacked)

// 3 · the report builders set it per section, next to where they already set legend.position
state.display.title = { ...state.display.title, inline: true };

// 4 · GraphComponent — the OR is what avoids a migration for existing sections
const titleInline = (Boolean(theme.titleInlineWithLegend) || Boolean(get(graphFormat, ["title", "inline"])))
  && Boolean(get(graphFormat, ["legend", "show"]))
  && String(legendPosition || "").startsWith("top");
```

What it buys:
- No named variant to stamp; `useAddGraphSection.js:112` and `report_build.mjs:1609` get simpler.
- Kills the "which variant did this section pick" problem behind correction 2 for the legend path.
- The setting lands with every other graph setting, so it's reachable per-section from the CLI or a
  build script today (Ryan 2026-09-10: a setting is useful even with the UI deferred), and a Settings
  drawer control can follow later. Today an author can't toggle it at all.
- A future report tweak doesn't need a second named variant.
- After step 3 there's no dead path left — which is the point, per Ryan's preference.

Item 03 (letting the title truncate in that row) is independent of where the flag lives and should
happen in pass 1 regardless.

## PASS 1 — IMPLEMENTED 2026-09-10 (items 01-03)

**Files changed (2, both core — no theme values, no site values, nothing stored):**
- `ui/components/graph_new/components/avl-graph/components/Legend.jsx` — both linear legends
  rewritten as three bands (ramp / 4px mark gutter / label band) with **percentage** tick positions;
  terminal and first labels anchored inward; `VerticalLinearLegendTick` and
  `HorizontalLinearLegendTick` removed (neither was exported); `CategoricalLegend` **untouched**.
  New tick-count fallback `5 → 3 → 2` via `fitRampTicks`. `SizeMap` values unchanged.
- `ui/components/graph_new/GraphComponent.jsx` — `GraphTitle` takes an `inline` prop; when sharing a
  row with a top legend it gets `min-w-0 overflow-hidden` on the wrapper and `truncate` + a native
  `title` tooltip on the text, with `flexShrink:1; minWidth:0` as an **inline style** (a theme's
  `shrink-0` can't be beaten by class order — stylesheet order decides).

**Verified live** (`reports/annual_average_study?routes=2207838&asOf=2026-07-23`, a data-bearing
corpus page; API on `:3001`; probe `scratchpad/npmrds-sub/tmp/legend_geom.mjs` via
`report_probe.mjs --eval`):
- ✅ Real gradient, real domain (28.9 → 33.4 mph), 5 ticks, declared box **250×35**.
- ✅ **`slack_in_box: 0` on every gradient legend** — the last label's right edge now lands exactly on
  the box's right edge. Pre-fix it *started* 4px outside the box, so this was ≈ −28px for a "33.4"
  label and ≈ −42px for `formatMinutesAuto`'s "14.06 min". **This is the pass-1 gate, met.**
- ✅ Nothing drawn on the gradient: DOM shows ramp `height:15px` at the top, mark gutter
  `top:15px; height:4px`, labels at `top:19px`.
- ✅ Title truncation live (`truncate`, `title` attr, `flex-shrink:1`), and it measurably freed width:
  clipped titles went 2-of-3 → 0-of-3 at a wide viewport, 3-of-3 → 1-of-3 at 640px.
- ✅ **Golden corpus: no regression from this change.** The run reports 5 "was blank → has content"
  Blockers and a set of "query no longer fires" Majors — **all of them reproduce with both files
  reverted to HEAD**, so they come from the pulled changes, not from pass 1. One apparent difference
  in the first A/B pair turned out to be the known cold-load LineGraph flake: it reproduced in the
  reverted arm on both re-runs. 0 console errors, 0 page errors, 0 SQL errors throughout.

**A bug I introduced and then fixed, worth keeping in the file:** the first implementation sized the
legend `width:100% + max-width:250px`. Per the flexbox algorithm an item clamped by `max-width` is
**frozen** at that cap and stops shrinking — measured live at a 640px viewport (row ≈286px): the
legend held its full 250px and the graph *title* collapsed to 24px instead, i.e. exactly the bug item
03 exists to fix. Replaced with `flex: 0 1 <natural>px` on the `Legend` wrapper (grow 0 so it never
exceeds natural size, shrink 1 so a tight row takes it below), verified applied live as
`flex: 0 1 250px`.

**Shrink path — VERIFIED 2026-09-10** (`scratchpad/npmrds-sub/tmp/shrink.mjs`, which constrains the
real header row in-browser; the flex negotiation under test *is* the row's, so narrowing the row is the
mechanism, not a proxy — what it does not prove is that a size-4 card produces such a row, which the
design system already asserts at ~244px):

| row width | legend | title | tick overlaps | slack in box |
|---|---|---|---|---|
| 1414px (natural) | 250 | 63 | 0 | 0 |
| 300px | **230** | 58 | 0 | 0 |
| 200px | **150** | 38 | 0 | 0 |

The legend absorbs most of the squeeze (250 → 150) while the title gives up far less (63 → 38) — the
intended priority, and the inverse of the `max-width` freeze it replaced.

**One residual gap, precisely bounded:** `fitRampTicks` estimates against the NATURAL width, so its
tick-count choice is optimistic once the ramp has shrunk. Measured above: harmless for short numeric
labels (5 ticks at a 150px ramp still had 0 overlaps). The failing corner is **long labels AND a
narrow ramp** — e.g. `formatMinutesAuto`'s "14.06 min" (~54px): at 250px the estimate correctly drops
to 3 ticks, but if the ramp then shrinks to 150px those 3 would crowd. Labels stay inside the box
either way (anchoring guarantees that); they'd overlap each other. Fixing it exactly needs a measured
width — a `ResizeObserver`/`useLayoutEffect` like `useLegendSqueezeGuard` already runs. Left out
deliberately; revisit if a real report shows it.

## Item 1 — DONE 2026-09-10 (plumbing + the back-compat suite Ryan asked for)

Ryan, greenlighting pass 2: *"For item 1, with the legend separation. Please add unit tests, or
something, that ensures that the old legacy flat shape is accepted. IDK how you would scope that, or
if that even makes sense? But I am just very concerned about a regression with this change in
particular."* Everything below is the answer to that.

### What shipped

**`GraphComponent.jsx`** — one injection, memoised, covering all six graph wrappers without touching
any of them (each already spreads `{ ...legend }` into `<Legend/>`):

```js
const legend = React.useMemo(() => ({
  ...get(graphFormat, "legend", {}),
  classNames: { row: theme?.legend, swatch: theme?.legendSwatch, label: theme?.legendLabel,
                tick: theme?.legendTick, ramp: theme?.legendRamp }
}), [graphFormat, theme?.legend, theme?.legendSwatch, theme?.legendLabel, theme?.legendTick, theme?.legendRamp]);
```

**`Legend.jsx`** — consumes `classNames` at five sites, governed by one rule stated in the file:

> **a token replaces the LOOK it names, and never the STRUCTURE around it.**

| token | replaces | structure kept outside it |
|---|---|---|
| `row` | `px-4 … gap-*` on the categorical container | `grid grid-cols-1` / `flex flex-wrap items-center justify-left` (the orientation contract) |
| `swatch` | `w-4 h-4 rounded mr-1` | `flex-shrink-0` |
| `label` | *(appends — nothing here is decorative)* | `min-w-0 truncate` |
| `tick` | `tabular-nums` | `absolute whitespace-nowrap` |
| `ramp` | `rounded` | `shrink-0` (vertical) |

The structural half is not fussiness: `absolute`, `truncate` and `shrink-0` are what keep a legend
inside its own box, and a brand able to delete them would reintroduce the exact clipping pass 1 just
fixed. The linear containers are pure positioning, so `row` appends there rather than replacing.

**Deliberate simplification vs. the original bullet** — see the note in the START HERE block. The six
wrappers were not touched, so the legacy flat shape is the only shape and there is no second path to
rot. This is a smaller change than "separate the settings bag from the computed draw data", and it is
what correction 2 concluded.

### The regression net — 41 tests, 4 files, zero new dependencies

The key enabler: **`react-dom/server`'s `renderToStaticMarkup` runs under vitest with no DOM.** The
package has no jsdom/happy-dom and no `@testing-library/react`, and every existing test is a pure
function test — but SSR gives **real rendered-HTML** assertions without adding a dep to a submodule
that ~7,415 MitigateNY graphs depend on.

| file | tests | what it locks |
|---|---|---|
| `tests/legendLegacyProps.test.js` | 19 | **The back-compat lock.** 10 legacy flat prop shapes rendered to HTML and compared against goldens **captured from the code before the change**. Not "the props are accepted" — the actual markup, class strings and all. Plus named assertions on the categorical internals MitigateNY depends on (swatch classes, container classes, size→text mapping, category reversal, `colorsByKey` precedence, `hover_highlight`). |
| `tests/legendThemeTokens.test.js` | 13 | Forward coverage: a SET token does the right thing **and takes no structural class with it**. Includes absent-vs-empty `classNames` equivalence and partial fills. |
| `tests/graphComponentLegendTokens.test.js` | 4 | The injection end-to-end: a real BarGraph through `GraphComponent`, asserting a theme token reaches the rendered legend **under the right key name** — the one thing the Legend unit tests can't see, and where a typo would fail silently. |
| `tests/avlGraphThemeDefaults.test.js` | 5 | **Constraint 1**, asserted rather than inferred: the whole `avlGraphTheme` frozen against a golden, plus named checks that both styles still carry `p-4`, that `chartDefaults.legend` is still exactly `{ show: true }`, and that core sets **no** Layer-A class token. |

Fixtures in `tests/fixtures/`. Regenerating a golden is a deliberate act — it means changing what
every existing site's legend looks like, so it needs a reason in the same commit, not a green test.

**Stated gap, not papered over:** the two LINEAR legends measure their container with a ref, and
under SSR that measurement is absent — their goldens lock the pre-measurement paint, not the final
geometry. Playwright still owns geometry (`slack_in_box: 0`). The CATEGORICAL path, which is what
MitigateNY actually renders, has no measurement and is locked completely.

### Verification

- `npx vitest run packages/dms/tests --root src/dms` → **17 files, 334 tests, all green.**
- A bare `npx vitest run --root src/dms` also reports **29 failing files — all pre-existing and
  unrelated**: the vendored mocha suite under `packages/dms-server/src/utils/falcor-router/test/`,
  failing `describe is not defined` because there is no vitest `globals` config. Confirmed by
  stashing the source changes and reproducing.
- **`probe_corpus.mjs` — no diff attributable to this work, proven by A/A rather than A/B.**
  Four runs across two code states: baseline blockers 2 then 8; changed blockers 8 then 7; majors
  constant at 53 throughout. **Baseline run 2 and changed run 1 are byte-identical.** The blank vs
  has-content detection swings in *both* directions between two runs of the *same* code, so it is
  timing flake in the probe, not a rendering change.
- **The corpus baseline is stale and should be re-captured (not done — needs Ryan's ok).** Every
  flaky line reads "was blank → has content", i.e. the baseline was captured before data existed
  that exists now (the PM3 2018-2020 backfill). Ryan, same session, on the live client: *"what I see
  currently on local client, for `snapshot` dynamic report, looks good to me?"* Until it is
  re-captured the suite will keep reporting these as blockers.

## Item 2 — DONE 2026-09-10 (legend caption: an author TITLE and an automatic UNIT)

Item 07 was originally scoped as "put the units on the gradient tick labels". That premise was
rejected at review on the grounds that these legends are already tight, with the counter-proposal
of putting the unit above the legend instead. The measurements agreed.

**Why per-tick units were wrong, in numbers.** `fitRampTicks` budgets tick-label text against the
ramp width (`CHAR_W 0.62 × fontPx 12`, `MIN_TICK_GAP 8`). Against a real 250px ramp carrying the
live speed labels:

| | width needed | vs 250px |
|---|---|---|
| 5 ticks, no unit | 165.9px | fits |
| **5 ticks + " mph"** | **314.7px** | **overflows → silently drops to 3 ticks** |
| 3 ticks + " mph" | 194.6px | fits |

The unit would have been **paid for in resolution** — two of five reference points traded away to
repeat the unit five times, and worst on exactly the narrow cards that prompted the objection. The
vertical variant never drops ticks, so there it would simply widen and eat chart width. One line
above the ramp says it once, costs no tick width, and costs ~16px of height.

### The shape that survived: TWO sources, not one

The first cut treated the unit as the *default value of a title*. That was wrong, and it produced a
live bug (below). The correct split:

| | set by | applies to | notes |
|---|---|---|---|
| `legend.title` | an **author**, in the Settings drawer | **every** legend type | "Hours of Delay", "Routes" |
| `legend.unit` | the site's `resolveLegendUnit` hook, automatically | **linear (gradient) legends only** | a unit describes a colour ramp's magnitude |

A linear legend keys a **ramp**: its numbers are magnitudes, and "mph" says what they are measured
in. A categorical legend keys **identity** — which line is which route — where a unit is
meaningless. On a linear legend an author's `title` beats the automatic `unit`; an explicit empty
title (`""`, what clearing the field stores) means **no caption** rather than falling back to the
unit, so the automatic caption can actually be turned off.

Rendering is opt-in throughout: with neither set, the markup is byte-identical to before. That is
what keeps every site that asks for nothing — MitigateNY above all — untouched.

### Where each piece lives, and why the boundary is where it is

| piece | file |
|---|---|
| `LegendTitle`; categorical reads `title`, linear reads `title ?? unit` | `Legend.jsx` |
| `legendTitle` class token (6th key in the `classNames` injection) | `GraphComponent.jsx` |
| calls the hook, writes `legend.unit` onto the derived display | `graph_new/index.jsx` |
| **"Title" text control** in both Legend groups, with an inherited-value placeholder | `ComponentRegistry/graph_new/config.jsx` |
| `placeHolder` may now be a **function of `(display, theme)`** | `sectionMenu.jsx` |
| `resolveLegendUnit(display)` | `themes/transportny/components/MeasurePicker/resolveLegendUnit.js` |
| `units` on all 11 measures | `MeasurePicker/vocabulary.json` (+11 lines, surgical) |
| `legendTitle` value | `themev2.js` |

**No `_measurePick` entered the library.** The measure a section is bound to is npmrds-only state;
the library hands the hook the whole `display` and the hook owns the shape it reads. The hook is
named for the generic capability — `resolveReportDisplayText` is the precedent for the *mechanism*
only, never the name, since "report" is npmrds vocabulary in a shared signature.

**Format beats the nominal unit.** `travelTime` is stored in decimal minutes but renders "22:45" via
`duration_mmss`, so it captions as `mm:ss`; `epoch_time` and `day_of_week` caption as **nothing**,
being self-describing. That table is in `resolveLegendUnit.js`.

**No report regeneration** — every section already stores `_measurePick.measure`.

### Two bugs found after the first cut, both caught on the live client

1. **The unit captioned categorical legends.** Extending the title slot to categorical legends
   dragged the automatic unit along with it, so a speed line graph showed "mph" above its list of
   **routes**. Root cause: gating on the legend *type* instead of on the *source* of the value.
   Fixed by the `title` / `unit` split above. Confined to report pages, since transportny is the
   only site with a resolver.
2. **The Settings "Title" field read blank while a caption was on screen.** The automatic value
   never exists in stored state — only on the derived display — so there was nothing for the
   control to read. Fixed by showing the inherited value as a greyed **placeholder**
   (`mph (automatic)`), which distinguishes "automatic" from "authored" in a way prefilling could
   not. The placeholder only offers a unit where one can actually be drawn (`GridGraph`, or
   `BarGraph` colouring by value); on a categorical legend it reads `Optional`, because promising a
   caption the component ignores is precisely how bug 1 happened.

### Shared-code change, and its blast radius

`sectionMenu.jsx`'s `placeHolder` accepting a function is the only edit outside the graph code, and
it is used by **every section type**. Safety was established by enumerating consumers, not by
reasoning: all 10 existing `placeHolder` values in the package are string literals, so the
`typeof === "function"` branch never fires for any of them.

### Verification

- `packages/dms/tests` → **352 green (18 files)**. The pre-existing goldens still pass untouched,
  which is the byte-level proof that an uncaptioned legend did not move.
- `MeasurePicker/__tests__/resolveLegendUnit.test.js` → **7 green**, including a loop asserting
  every measure in the vocabulary resolves to a unit, so adding a measure without one fails.
- New tests pin each half: a unit renders on a linear legend and **never** on a categorical one; an
  author's title beats the unit; an explicit `""` means no caption rather than a fallback.
- `graphLegendTitleUnthemedSites.test.js` renders the real section component through `ThemeContext`
  — the only place the "no hook" path exists — across an MNY-shaped theme, a bare `{avlGraph:{}}`
  and an empty theme: no caption, no wrapper, byte-identical markup. Also pins that a theme whose
  `resolveLegendUnit` is a **string** (a realistic hand-edit accident in a DB-stored theme) renders
  identically instead of throwing mid-render.
- **`vocabulary.json` is read by the Python converter** and its own `_provenance` demands a
  byte-diff. Ran it: **34 derived constants compared, 0 changed**; no key lost, no value altered;
  exactly 11 `units` keys added. (The first run of that check was a false green — both sides died on
  `ModuleNotFoundError` and two identical tracebacks were compared. Import path fixed, re-run.)
- **Live**, on `reports/snapshot?routes=2207390&asOf=2026-08-20`: **7 linear legends captioned**
  (`mph` ×4, `hours` ×3), **1 categorical legend with no caption** (the route list, sample entry
  `OCEAN PKWY (FRONTAGE)`), 11/14 sections, 0 console/page errors. On
  `reports/annual_average_study?routes=2207838&asOf=2026-07-23`: 4 gradient legends, `mph` on each,
  **5 tick marks retained**, 0 overlaps. The retained ticks are the whole point — the per-tick
  approach would have cost two of them.
- Both Settings-drawer paths (categorical and linear) confirmed by the owner on the live client.

### Follow-on, deliberately not done

Nothing outstanding on item 2. Note for whoever does item 3: the `tooltip` token is authored as dead
scaffolding in two places already, so grep every theme and read the values **before** wiring it —
that is exactly how bug 1's sibling (the `flex` in transportny's `legend` value) got loose.


### ⚠ A live break I caused, caught by Ryan, fixed same session — read this before wiring any token

**What happened.** Within minutes of the tokens going in, Ryan on the local client: *"specifically
looking at the legend since u are changing it, it now has the overlapping text onto color."* That is
the pass-1 defect back — labels drawn on the gradient.

**Root cause, and it is the interesting part: I did not change a theme value. I made a dead one
live.** `themev2.js:1987` had carried
`legend: "flex items-center gap-4 font-mono text-[10.5px] uppercase tracking-wider text-slate-500"`
for a long time as scaffolding nothing read. The `classNames` injection wired it, so it took effect
with **no edit to any theme file**. Landing `flex` on the horizontal gradient legend's container
turned the ramp — a `width: 100%` block — into a shrink-wrapping flex item, so it no longer spanned
the box the absolutely-positioned tick labels are placed against, and the labels fell back onto the
colour. The same value would also have put `flex` and `grid` on the *vertical categorical*
container at once, where stylesheet rule order, not attribute order, picks the winner.

**Fixed on both sides, because either alone is a patch:**

1. **Component** — `row` is *the categorical legend's row of items* and is **no longer applied to
   either linear legend**. A brand cannot know which variant its token will reach, so the gradient
   legend's container stays component-owned; `tick` and `ramp` are the surfaces that reach it. The
   reasoning is written at the token contract in `Legend.jsx` so it does not get re-added.
2. **Value** — `themev2.js` `legend` dropped its display/alignment classes (`flex items-center`),
   keeping spacing and typography: `"gap-4 font-mono text-[10.5px] uppercase tracking-wider
   text-slate-500"`. `legendSwatch` gained `mr-2`, because the token *replaces* `w-4 h-4 rounded
   mr-1` and a thin `h-0.5 w-4` rule with no margin abuts the label.

**Verified by reproducing the break, not just by observing the fix.** A new probe
(`scratchpad/npmrds-sub/tmp/legend_geom.mjs`) measures label-vs-ramp rect intersection — rects, not
a screenshot, since a few px of overlap is invisible to a compressed image. Reverting **both**
halves reproduces it exactly: overlapping labels `28.9 / 30 / 31.1 / 32.3 / 33.4 / 24.2 / 27.2 …`.
Restoring the fix returns `overlaps: []`. Reverting the theme value **alone** does not reproduce it,
which is the check that proves the component half is doing the work.

| page | gradient legends | overlaps | ramp spans box | container display | slack_in_box | console/page errors |
|---|---|---|---|---|---|---|
| `reports/annual_average_study?routes=2207838&asOf=2026-07-23` | 4 | **0** | true | `block` | 0 | 0 / 0 |
| `reports/snapshot?routes=2207838&asOf=2026-07-23` | 7 | **0** | true | `block` | 0 | 0 / 0 |

**Blast radius, checked by grep rather than reasoning.** The only `avlGraph`-scoped legend class
tokens in the whole repo are transportny's `themev2.js:1987-1988`. Every other `legend` in
`src/themes/` sits in a different component block — `stackedBar` (mny `theme.js:952`, landbank
`theme.js:1951`), `dots` (`themev2.js:3110`), a tessera map panel, wcdb's `ScheduleGrid`. **So
MitigateNY was never exposed**, which is what the tests said and what the grep confirms
independently.

**The lesson that outlived the bug**, and the reason
[`planning/shared/tasks/current/theme-legend-token-consolidation.md`](../../../../../planning/shared/tasks/completed/theme-legend-token-consolidation.md)
now exists (Ryan's call — scope it later, don't investigate now): **wiring a previously-dead theme
token is a silent, repo-wide behaviour change for every site that already authored it.** Nothing
today can answer "who has authored this token, and does anything read it?" Before wiring any further
dead token — `tooltip` in item 3 is next, and it is authored in two places already — grep every
theme for it first and read the values as if they were about to render, because they are.

### Still open on item 1

**REVIEWED AND APPROVED by Ryan, 2026-09-10: "the new legends look great."** Item 1 is closed.

The live values are transportny's own long-dead `themev2.js:1987-1988` tokens, minus the display
classes that broke the gradient legend — `legend: "gap-4 font-mono text-[10.5px] uppercase
tracking-wider text-slate-500"` and `legendSwatch: "h-0.5 w-4 mr-2"`. They were adopted as a
de-risking fix rather than chosen, and START HERE had called for the design system's **chip
treatment** instead; Ryan's review settles it in favour of what is now rendering, so **the chip
treatment is not needed and that instruction is superseded.** `legendLabel`, `legendTick` and
`legendRamp` remain unset, so gradient ticks and the ramp keep their historical look — available
if a later item wants them.

Verify at
`http://www.localhost:5173/npmrds/reports/annual_average_study?routes=2207838&asOf=2026-07-23`.

> **URL gotcha, cost a round-trip here.** The browser origin is `.../npmrds`, but
> `report_probe.mjs` takes a BARE slug (`reports/annual_average_study`) because `/npmrds` is
> already baked into its default `--host`. Copying a probe argument into a browser URL silently
> drops the prefix and 404s. Now recorded in `skills/traversing-report-pages.md`.

### Fallback fix — DONE 2026-09-10 (Ryan: "sure, do that fallback fix fast")

The no-usable-ramp case (pre-existing bug 1 below) now **renders nothing** instead of a fabricated
key. Guard in `Legend.jsx`'s exported wrapper, after the hooks: a linear legend must have a `scale`
whose `range()` is a non-empty array of **strings** (a real ramp's range is CSS colours; d3's default
`scaleLinear()` range is the numbers `[0,1]`, which is exactly what was leaking through). Categorical
short-circuits on `type === "categorical"` and is untouched — that's the MitigateNY path.

No message is rendered in the failure case on purpose: the chart's own empty state already reports the
missing data, and there's no honest label for the other way this fails (real data, empty palette).

Verified live:
| page | legend boxes | real ramps | fabricated `0…1` keys |
|---|---|---|---|
| `reports/snapshot` (blank, was showing the fake key) | 0 | 0 | **0** (was 6) |
| `reports/seasonality` (8 blank GridGraphs) | 0 | 0 | **0** (was 8) |
| `reports/annual_average_study` (real data) | — | **4** | 0 |

And the guard is provably linear-only: the same data-bearing page still renders **4 categorical
legend items with real labels** ("35E QUEENS MIDTOWN EXPY …") alongside its 4 gradient ramps.

**Two pre-existing bugs found while verifying (NOT caused by this pass; #1 now fixed above):**
1. **A gradient legend with no scale renders as `0 / 0.25 / 0.5 / 0.75 / 1` with no colours at all.**
   Confirmed on `reports/snapshot` (BarGraph, `colors.byValue`) and `reports/seasonality` (8
   GridGraphs), and confirmed identical with `Legend.jsx` reverted to HEAD, so it long predates this
   work. Mechanism: `buildValueColorScale` returns `undefined` when min/max aren't finite or the
   palette is empty (`components/utils.js:95-106`), the legend then falls back to its
   `scale = scaleLinear()` default parameter (domain **and** range `[0,1]`), and
   `background: linear-gradient(to right, 0,1)` is invalid CSS so the browser drops it. Arguably worse
   than the clipping this pass fixes — a legend that silently lies about the domain.
2. **Both those pages render blank** — `paths=0 rects=1` per GridGraph, i.e. no data, which is *why*
   min/max aren't finite. That's the known data-coverage gap, out of scope
   (`project_data_gaps_out_of_scope`), but it means neither page is usable as a legend fixture.
   `reports/annual_average_study` is the one that has real data.

## Admin theme-editor pieces — DONE 2026-09-10 (both, plus a crash fix)

Justification remains verification speed, not the admin story (Ryan 2026-09-10).

**How to actually reach it** — undocumented until now, and it cost 3 wrong URL guesses:
`http://www.localhost:5173/list/theme/<theme_id>/<component>`, where
- `/list` is `VITE_DMS_BASE_URL` (`.env:10`), passed to `DmsSite` as `adminPath`;
- **`<theme_id>` is the UUID from the SITE ROW's `theme_refs`, NOT the theme row's id.** For
  npmrdsv5/dev2 that's `47f862e5-3e7b-4dff-a80a-28e57c127359` (the theme row itself is `1677773`,
  which does *not* work). Get it from `/list/themes` — the list links to the right URL;
- `<component>` is a lowercased `compOptions` value from `editTheme.jsx` (`graph`, `button`, …).

**1. `graph_new/theme.js` — `avlGraphSettings` now exposes tokens.** Was a style picker and nothing
else. Adds a generated "Graph Tokens" group: one `Textarea` per **class-string** key of the ACTIVE
style, same shape as `SideNav.theme.jsx:126-133`, so a token added to any brand's graph theme appears
with no per-key work. Filtered to strings deliberately (`chartDefaults` is a nested object — a
Textarea bound to it renders `[object Object]` and writes that back on save); `name` excluded too,
since styles are selected BY NAME in places (`activeStyle: 'reportInlineTitle'`) and renaming one
would silently detach every section pointing at it.

**2. `ui/docs.js` + new `graph_new/Graph.docs.js` — the preview pane draws a real graph.**
`compOptions` had always offered `Graph`, but there was no docs entry, so the pane fell back to a
propless `UI.Graph`. Two fixtures, chosen to cover the two legend KINDS the tokens differ on: a
2-series BarGraph (swatch legend) and a single-series `colors.byValue` BarGraph (colour ramp). Static
data — the graph section reads `state.data` and fetches nothing, so no source/dmsEnv/network needed.

**3. Crash fix in `admin/pages/themes/editTheme.jsx`** — found by doing the above.
`componentDocs` is lazy-loaded, so the preview frame's FIRST render resolved every `props` lookup to
`undefined`. Most previews tolerate that; a **section** component doesn't — `Graph` threw
`TypeError: Cannot destructure property 'pageState' of 'pageContext' as it is undefined`
(`graph_new/index.jsx` reads `pageContext` unconditionally) and, with no error boundary in that frame,
**took the whole theme editor down**. Now gated on the docs being loaded, not on `props`, so a
component with no docs entry keeps rendering propless exactly as before, one tick later.

**Verified live** at the URL above: no crash (0 page errors), 5 controls rendered, `avlGraph` present
in the settings dropdown, and inside the `about:srcdoc` preview frame — **1 `svg.avl-graph`, 2 legend
swatches ("Before"/"After")**, title, subtitle and both axes all rendering from the fixture.

**Left alone:** a pre-existing React `key` warning from `ControlRenderer`'s `.map` in the same file
(`editTheme.jsx:186`) — unrelated to this work, one line, not widened into scope.

**Not documented anywhere** — see the "next" note at the bottom of this file: the theme editor has no
how-to. `skills/translating-design-system-to-dms-theme.md` mentions it in passing three times (the
style `name` shows in its dropdown; the `options`/`styles` shape is "the format the theme editor
knows") but nothing states where it lives, the `theme_refs`-UUID gotcha, that the left pane is
generated from each component's `*Settings` export, or that the preview comes from `ui/docs.js`.

## Passes (each gate can actually fail)

Reframed 2026-09-10 to match the artifact's punch-list numbering. The impetus is **making TransportNY
report pages look better**; each pass ends with something visible on a real report page.

**Pass 1 — make the legend stop spilling out of its own box** (punch-list items 01, 02, 03). Anchor the
terminal/first ticks and reserve the above-row band; fix `VerticalLinearLegend`'s off-by-one-tick
height; make `rampLength` resolve as `min(value, 100%)` so the bar shrinks with the card, dropping to
3 ticks below a floor; let the inline title truncate (`min-w-0 truncate` + `title` attr). Pure layout —
no tokens, no theme values, every DMS site benefits without configuring anything.
*Gate:* on a real GridGraph using `formatMinutesAuto`, the last tick label's measured rect clears the
card's inner edge. Measured in the browser, not eyeballed.

**Pass 2 — put the brand on the legend and the tooltip** (items 05, 06, 07, 09, then 08 last). The
`classNames` injection + `Legend.jsx` reading each key with today's literal as the per-key fallback;
the flat `chartDefaults.legend` keys defaulting to `SizeMap`; **tooltip wired the same way but threaded
through each chart type** (it doesn't ride the legend prop bag); `tabular-nums` on both; units via the
measure's `valueFormat`; transportny's padding **last**.
*Gate:* a site setting none of the new keys renders byte-identically. Grep every `Legend` consumer,
not just the report path — the six wrappers, plus `columnTypes/stacked_bar.jsx`,
`themes/wcdb/ScheduleGrid.jsx` and `macroview.theme.js` hold same-named keys in **different** theme
scopes and must be shown untouched. Plus every NPMRDS graph type at the new padding, and the
golden-corpus `probe_corpus.mjs` pass at 0 console errors.

**Alongside pass 2 — the two cheap admin-editor pieces.** `avlGraphSettings` gains the generated
`Textarea` list (copy `SideNav.theme.jsx:126-133`); `ui/docs.js` gains a `Graph` entry with real props
so the editor's preview pane draws a graph. Justification is **verification speed**, not the admin
story: the editor has a live preview, so a legend value can be changed and seen without rebuilding a
report page. Anything beyond these two pieces defers to its own task.
*Gate:* edit a legend value in the theme editor, watch the preview change, reload, confirm persisted.

**Pass 3 — small-card behaviour** (item 04, the collapsing legend). The only item that adds new
behaviour rather than fixing or restyling existing behaviour, so it's separated and goes last. Three
tiers chosen by measuring (reusing `useLegendSqueezeGuard`'s existing measurement, which already
detects the squeeze and answers with a width cap — a worse answer than collapsing): full chips → one
truncating line → dots + count with a click/tap reveal.
*Gate:* a size-4 card with 2 routes shows one legend line; with 5 routes it shows the openable dot row.

## Round-2 corrections from Ryan, 2026-09-10 (things I had wrong)

**R1. Text/marks over the gradient are unreadable — and my proposed fix still had it.** Ryan: "your
proposed fix for this, fixes the cutoff issue. But the (Default?) font color is practically unreadable
when shown directly ontop of the colored gradient." Today the tick marks are `border-current` drawn
*across* the 15px bar (slate on amber/pale-yellow); my first anchored sketch still had the below-labels
overlapping the bar's lower half. Contrast against a gradient can't be solved by picking a color — the
background is five colors. **Revised: three explicit bands** — ramp (12px) / 4px tick-mark gutter /
label band — all labels on ONE side instead of alternating above-below, and **nothing drawn on the
gradient at all**. Combined with correction 3's anchoring and defect 5's tick reduction, the declared
box is `rampThickness + gutter + labelHeight` and holds for any label length.

**R2. Fix landmine 1, don't dodge it.** Ryan: "Are you dodging the mine, or fixing/removing it? It
doesnt really make sense to me for those graphs to blindly overwrite the theme?" Two things: (a) my
framing was misleading — the wrappers aren't overwriting *theme* values, they're filling in *computed
draw data* (colors, categories, the d3 scale, the format fn) into the **same object** that carries
settings, so it's one bag doing two jobs; (b) he's right that avoiding seven reserved names leaves the
trap armed. **Revised: separate the two** — settings stay in `legend`, computed data becomes its own
prop. Six wrappers + `Legend.jsx`'s signature; mechanical, nothing stored changes, no authoring
impact, safe inside pass 1. This supersedes the "avoid these seven keys" advice in correction 1 (keep
that list only as the reason the separation is needed).

**R3. Landmine 2 was badly worded — the legend CAN see the theme.** Ryan: "the legend doesnt get access
to the classNames / theme being used for the section?" It does, via React context. The narrow problem
is *which named style* applies, since that's stored per-section (`activeStyle`) and resolved at the top
of the graph where it's known; `Legend.jsx` never receives it, so self-resolving would guess wrong for
any non-default style. Passing resolved values down is one line where the lookup already happened, and
it's how axis fonts already reach the axis renderers. Note this disappears for the legend if the
`reportInlineTitle` variant goes away (see above).

**R4. Any collapsed legend must be openable; truncation is out.** Ryan: "if you are collapsing the
legend at all (i.e. not full chips), then the user needs to be able to see the full/expanded legend by
either hovering or clicking. Tier 2, I am not confident we will be able to truncate the route names in
such a way that a user could still easily identify which one is which." Both taken. Truncation fails
for a specific reason: comparison-series labels share a **prefix** and differ at the **tail** ("Route 5
Part NB 2019" vs "…2023"), so end-truncation destroys the distinguishing part. **Revised tier 2:
shared-prefix elision** — compute the common prefix, print it once as a label, chip only the differing
tails (`NY-9D NB · [■] before [■] after`). No prefix in common ⇒ nothing elided ⇒ identical to tier 1,
so it can never make things worse. **Tiers 2 and 3 both carry the reveal** (click and hover); only
full chips has no control, since nothing is hidden.

**R5. The API server was never down — I checked the wrong port.** Ryan: "The API server was never down?
I see both the client and dev server running locally, and I verified via browser." Correct. It's on
**:3001** per this checkout's `.env:31` (`VITE_API_HOST=http://localhost:3001`); I probed 4444 because
that's the example in the root `CLAUDE.md` instead of reading the config. Verified: `:3001` responds.
**Live verification is available** — pass 1's gate is a real browser measurement, and the one number
still marked illustrative (a size-4 card's inner width) can be measured rather than estimated.

**R6. Rule 1's scoping consequence, per Ryan's own answer.** Ryan: "For NPMRDS Reports, the author will
never want to override on a single one. In other projects, and perhaps maybe non-reports in TransportNY,
I guess it is possible. IDK how this will affect scoping." The two layers differ only in *where a value
is written* and therefore *who can change it*: a brand value lives in the theme and applies to every
graph on that site (another project setting a different value is the normal case, not an override); a
chart setting also has a theme default but any single graph can override it.

**Amended 2026-09-10 after Ryan's follow-up:** "For chart settings — its ok if the UI is deferred, it
could still be useful even if, right now, its only able to be utilized via CLI or code changes." So
the extra cost I attached to a chart setting (needing a Settings-drawer control to be worth anything)
was wrong — a setting reachable from `report_build.mjs` or the CLI is already useful, and the drawer
control is a follow-up. That removes the pressure to force values into the site-wide theme, which
matters because the site-wide theme is exactly what reaches MAP-21 and tsmo2 (see the blast-radius
section). Net:
- Visual *look* values (fonts, colors, swatch, ramp/tick styling, tooltip) → **brand values**. These
  land in *transportny's* theme, so they can't reach MitigateNY (own theme, sets none of these keys) —
  **conditional on core `avlGraphTheme` defaults keeping today's literals**, which is what protects
  MNY's 7,415 legend-rendering graphs. The tooltip additionally needs a MAP-21/tsmo2 browser check
  since it isn't gated on legend visibility.
- **`padding` → a chart setting**, specifically to keep MAP-21 and tsmo2 on today's value.
- Layer B otherwise keeps `show`/`position`/`size` (already there) plus `rampLength` and `tickCount`.
- Promoting another value to a setting later stays a small change; no need to design for it now.

## ⚠ Blast radius — CORRECTED 2026-09-10 (the first measurement was wrong; MitigateNY is the biggest consumer)

**My first pass at this queried `element-type = 'AVL Graph'` only, and concluded "legend work can't
reach any real non-report page." That is WRONG.** Ryan pushed on MitigateNY specifically ("`mitigateNY`
is the project that concerns me most") and he was right to.

`ComponentRegistry/index.jsx:54` maps **`Graph: GraphNew`** — the legacy `Graph` element-type resolves
to the *same* `graph_new` component as `AVL Graph` (the comment there says legacy sections upgrade
automatically). **MitigateNY uses the legacy type almost exclusively: 7,554 `Graph` sections vs 4
`AVL Graph`.** Filtering on `AVL Graph` hid essentially all of MNY.

Corrected sweep — **both element types**, all 101 schemas carrying a `data_items` table, legend
scoped to the `"legend":{…}` fragment (a bare `"show":true` match is useless: column definitions carry
their own `show` key, which is what made an earlier run report "hidden: 0" everywhere):

| Schema (app) | legend ON | legend off | **gradient legend** | categorical legend | `byValue` (any) |
|---|---|---|---|---|---|
| `dms_mitigat_ny_prod` (**MitigateNY**) | **7,415** | 90 | **0** | **7,520** | 4 |
| `dms_npmrdsv5` (TransportNY) | 4,226 | 1,025 | **1,220** | 3,006 | 1,220 |
| `dms_shaun_test_app` | 104 | 20 | 0 | 104 | 0 |
| `dms_dms_site` | 71 | 0 | 0 | 71 | 0 |
| `dms_landbank` | 3 | 35 | 0 | 3 | 0 |

**Second correction, 2026-09-10 (my error, caught by Ryan asking for links to MNY's 4):** an earlier
version of this table had a single "gradient (`colors.byValue`)" column showing 4 for MNY, and I read
that as "4 MNY graphs render a gradient legend." **It isn't the same thing** — that column counted
graphs that *colour by value* regardless of whether their legend is visible. Re-counted with both
conditions (`legend.show=true` AND `colors.byValue=true`): **MitigateNY renders ZERO gradient
legends**, and all 1,220 gradient legends in the entire database are TransportNY's. MNY's 4 `byValue`
graphs break down as: 2 with `legend.show=false` (ids 2413616 published / 2061332 draft — the same
BarGraph on the `mitigateny_2025` **Home** page, `/home`), and **2 orphans** (2389142, 2389145 —
referenced by no page or pattern at all, verified by a `data::text LIKE` scan over every page and
pattern row, 0 rows).

**MitigateNY renders more graph legends than TransportNY does.** Reproduce with
`$CLAUDE_JOB_DIR/tmp/sweep3.py`'s query shape; MNY config per `planning/mitigateny/skills/README.md:122`
(`DMS_APP=mitigat-ny-prod DMS_TYPE=prod` → schema `dms_mitigat_ny_prod`).

### What this changes, per item

- **Items 01-02 (gradient-legend geometry) — touch ZERO MitigateNY graphs.** A gradient legend needs
  `legend.show=true` AND `colors.byValue=true`; MNY has no graph meeting both. All 1,220 gradient
  legends in the DB are TransportNY's. So these two items are TransportNY-only in practice and need no
  MNY gate. (The intermediate claim that they reach "4 real MNY production graphs" was my
  miscount — see the second correction above.)
- **Item 04 (collapsing legend)** — touches `CategoricalLegend`, i.e. **7,520 MNY graphs**. This is
  where *all* of the MitigateNY exposure now sits. Its `collapse: 'cap'` default (today's squeeze-guard
  behaviour) is the **single most load-bearing default in the plan**, not a nicety. Only transportny
  opts into `'dots'`.
- **Items 05, 06, 09 (legend + tooltip brand values, `tabular-nums`)** — safe for MNY, and here is the
  proof rather than an assumption: MNY has its own theme (`src/themes/mny/theme.js`, registered as
  `mnyv1`), its `mny_avlGraph` block (lines 143-176) sets **no** `legend`/`legendSwatch`/`tooltip`
  class keys, and the `legend:` string at line 952 is under **`theme.stackedBar`** — the `stacked_bar`
  *column type* (read by `columnTypes/stacked_bar.jsx:74`), an unrelated scope. So MNY is a no-op
  **provided core `avlGraphTheme` defaults keep today's literals** — Rule 2 now protects 7,415 graphs.
- **Item 03 (title/legend row)** — gated on `titleInlineWithLegend`, transportny-only. MNY unaffected.
- **Item 08 (padding)** — per-section setting now; MNY sets none, so it falls through to MNY's own
  theme value. Unaffected.
- **Landmine-1 separation** — Ryan: "I am OK keeping the 'insurance' (dead/old code) to make sure
  MitigateNY still looks correct." **Keep the back-compat prop shape on `Legend`.** With 7,415 MNY
  graphs through this component, that's clearly the right trade even though it leaves one compat path.

### Original (npmrdsv5-only) measurement — still valid for what it covered

Ryan's original concern was "Theres other pages, like Map-21, that already use graphs and look good."
Within `npmrds_sub`/`tsmo2`/etc., **`AVL Graph`** sections:

Ryan's concern: "Theres other pages, like Map-21, that already use graphs and look good, so I don't
want to make them look worse or have a regression." Queried every `AVL Graph` component row in
`dms_npmrdsv5` (local API is `:3001`, see R5). Reproduce with `scripts/npmrds-reports/dbq.py new` and
a `substring(... from '"legend"[^}]{0,60}')` regex — a full `::jsonb` cast over all rows times out.

~~Legend work cannot touch any real non-report page.~~ **Retracted — see the correction above; this
table covers `AVL Graph` only and therefore excludes MitigateNY's 7,505 legacy-`Graph` sections.**
It is still accurate for the TransportNY pages Ryan named:

| Pattern | AVL Graphs | `legend.show` |
|---|---|---|
| `tsmo2` | 368 | **false on all 368** |
| MAP-21 `/map_21` (page 2173915 — a page *inside* `npmrds_sub`, not its own pattern) | 4 | **false on all 4** |
| `sitemgmt` | 6 | false on all 6 |
| `freightatlas2` | 1 | false |
| `landing` | 1 | **true** — the only real non-report graph a legend change touches |
| `page_test` / `sandbox2` / `graph_test` / `freightatlas2_copy` | 235 / 334 / 14 / 14 | mostly true — **all scratch patterns** |

**Tooltip and padding are a different story — they're not gated on legend visibility, and every
non-report graph is on `styles[0]`:**

| Pattern | `activeStyle` |
|---|---|
| `npmrds_sub` | `reportInlineTitle` on **367**, none on 2,959 |
| `tsmo2` | none on all 368 |
| `page_test` / `sandbox2` / `sitemgmt` / `landing` | none on any (235 / 334 / 6 / 1) |

So a `styles[0].padding` or `styles[0].tooltip` change reaches ~380 real graphs including MAP-21's.
Consequences, both taken:

- **Padding becomes a per-section chart setting, not a site-wide theme change.** Enabled by Ryan's
  2026-09-10 note that "its ok if the UI is deferred, it could still be useful even if, right now, its
  only able to be utilized via CLI or code changes" — so a setting with no drawer control is fine, and
  that removes the MAP-21 padding risk entirely. `GraphComponent` reads `graphFormat.padding ||
  theme.padding`, so unset ⇒ today's theme value ⇒ unchanged everywhere. Report sections set it; nobody
  else does. **This supersedes correction 4's "set `styles[0].padding`" and R6's "everything visual
  becomes a brand value" for padding specifically.**
- **Tooltip stays site-wide.** It replaces a generic white box with a heavy black drop shadow that
  every site currently gets, so branding it is an improvement rather than a regression — but that's a
  judgement call, so **verify `tsmo2` and MAP-21 `/map_21` in the browser during pass 2** before
  calling it done. Do not assume.

## Landmine-1 back-compat — grep evidence (Ryan: "thats still backwards compat? a LOT of sites and projects use these")

`Legend` is **not** public API: it isn't exported from `packages/dms/src/index.js`, and `ui/index.js`
exports `Graph` (the section, whose props don't change), not `Legend`. Repo-wide, the only `Legend`
imports outside `graph_new/` are the **map** legends — different components entirely
(`mapeditor/MapEditor/MapViewer.jsx`'s `MapViewerLegend`,
`gis_dataset/pages/Map/Layer2.jsx`'s `./legend-components`). Nothing imports the avl-graph `Legend`,
and the only other `avl-graph` mentions in the repo are comments (`themes/mny/theme.js:71`,
`themev2.js:2293`, `MeasurePicker/index.js:250`, `report_probe.mjs:200`).

Nothing stored in the DB changes, no theme key changes, no authoring behaviour changes.

**DECIDED (Ryan, 2026-09-10): keep the insurance.** "In this case, I am OK keeping the 'insurance'
(dead/old code) to make sure MitigateNY still looks correct." So `Legend` accepts the old flat prop
shape alongside the separated one. Justified by the corrected blast radius: 7,415 MitigateNY graphs
render through this component, and MNY is a different app/config out of this same repo — the one place
where a signature change could bite without showing up in a transportny regression pass. This is the
deliberate exception to his general "don't keep dead code paths" preference; note it in the code
comment so nobody deletes it as cruft later.

## Regeneration impact (Ryan asked 2026-09-10)

"Which (if any) of these changes will require us to regenerate a report to pick them up? I am assuming
any that utilize new or different theme tokens / classnames?" — **The opposite: theme values are the
safe ones, and nothing in this task needs a regeneration.** The line is *stored on the section* vs
*resolved at render*:

| Change | Needs regeneration? | Why |
|---|---|---|
| Items 01-03 (geometry) | No | code only, nothing stored |
| Items 05, 06, 08, 09 (legend + tooltip brand, padding, `tabular-nums`) | No | theme, read at render |
| Item 04 (collapsing legend) | No | measured at render |
| Inline-title flag | No | **only because of the `||` back-compat** above; without it, yes |
| Item 07 (units) | **Depends on the approach** | see below |

Item 07 is the only real decision. A section stores a format **name** (e.g. `'duration_mmss'`, or
`null`) in `display.tooltip.valueFormat`; `getFormatFunc` maps name → function at render via
`ValueFormatsFuncMap` (`graph_new/utils.js:465-474`). So:
- Mint **new format names** per measure ⇒ existing sections still hold the old names ⇒ every report
  needs regenerating.
- Derive the unit from **the measure the section already stores** — `display._measurePick.measure`
  (`MeasurePicker/index.js:241`) ⇒ existing reports pick units up with no rebuild.

**Take the second.** Note this also rules out the tempting shortcut of editing an existing shared
format's implementation to append a unit — that would change it for every other site and every other
use (axis ticks, tooltips) too.

**Constraint to hold for the rest of this task:** nothing may require regenerating a report. If a
proposed change would, that's a signal it's putting a decision in the DB that belongs in the theme or
in code, and it should be reworked rather than scheduled as a migration.

## Decided by Ryan, 2026-09-10

1. **Tooltip is IN.** "It kinda needs to be included. It will be very obviously out of place
   otherwise." → pass 2, item 06. This is why the task is "graph chrome", not "legend and padding".
2. **Dark mode is OUT**, for now at least. No dark variant for transportny's avlGraph this pass.
   Recorded here so the next pass doesn't re-ask.
3. **Graph-card contract clause 2 gets ANNOTATED**, not revisited. Add a dated note to
   `pages/npmrds-report.html:46-47` recording the 2026-09-04 bottom → top/top-right reversal
   (`composeMeasureConfig.js:93-99`) so the next reader doesn't build the superseded clause.
4. **The collapsed legend KEEPS its labels, and every collapsed tier is openable.** Bare dots convey
   identity by colour alone. Three tiers per pass 3. Ryan's follow-up — "would a user be able to
   toggle between expanded and collapsed?" — answered: not a saved preference, an on-demand reveal
   (click *and* hover), available from **both** collapsed tiers per R4, not just the last one. Only
   full chips has no control, since nothing is hidden there.
5. **Admin editor: the two cheap pieces now, the rest deferred.** Justified by verification speed
   (live preview), not by the admin story. "The admin side of this is really secondary… But I guess if
   the admin stuff is easy and/or makes it easier for us to verify, I am ok doing it now/soon/earlier."
6. **`reportInlineTitle` — drop the theme token, but the removal goes LAST.** Ryan's first offer, then
   my regression (withdrawn), then his final call: add the new `display.title.inline` path now, keep
   the old token alive through validation, and delete the token + named style + both stamps as the
   final step, regenerating the 367 affected report sections to test it. He'd rather not keep a dead
   path; deferring the deletion is only because testing inline titles requires that regen.
7. **A chart setting is useful even with no UI** — reachable from the CLI or a build script is enough;
   the Settings-drawer control is a follow-up, not a prerequisite. This is what lets `padding` become
   a per-section setting instead of a site-wide theme change, which is what keeps MAP-21 and tsmo2 off
   the blast radius.
8. **Do not regress MAP-21 / tsmo2.** Measured: legend work can't reach them (no legend rendered), but
   tooltip and padding can. See the blast-radius section for the numbers and what each implies.

## Explicitly not in scope this pass

- Legend *position* theming (`DEFAULT_LEGEND_POSITION_BY_GRAPH_TYPE` + the QuickControls pill) — already
  done, unrelated task.
- Building "Ledger"/"Console" as real, shippable themes — they were illustrative in the superseded
  artifact and are dropped from the current one.
- The backlog title-migration item (graph-native → section-level titles) — explicitly deferred by
  Ryan 2026-09-04, not touched here.

## Testing checklist

Pass 1 — geometry:
- [ ] Last tick label's `getBoundingClientRect()` clears the card's inner edge on a GridGraph using
  `formatMinutesAuto` (the ~54px label, not an integer one) — measured, not eyeballed.
- [ ] Vertical legend's rendered height == its declared height (the off-by-one-tick fix).
- [ ] Ramp shrinks with a size-4 card and drops to 3 ticks rather than colliding.
- [ ] Inline title truncates instead of overflowing; full text available on hover.

Pass 2 — brand:
- [ ] Byte-identical render for any site/theme that sets none of the new keys.
- [ ] Repo-wide grep of every `Legend`/`legend`/`legendSwatch` consumer cited, showing the
  other-scope consumers (`stacked_bar`, `ScheduleGrid`, `macroview`) untouched.
- [ ] Tooltip themed on **every** chart type, not just the one checked first (it threads per type).
- [ ] Units appear on gradient tick labels for speed and delay measures.
- [ ] No clipping of chart content/legend/title across every NPMRDS graph type
  (Line/Bar/GridGraph/Map/RouteCompare/InfoBox) at the new padding.
- [ ] `probe_corpus.mjs` / `report_probe.mjs --auth` golden-corpus pass, 0 console errors.
- [ ] Theme editor: a legend value edited there changes the preview and survives a reload.

MitigateNY gates (the biggest legend consumer — 7,415 graphs; see the corrected blast radius):
- [ ] **Core `avlGraphTheme` defaults are byte-identical to today's literals.** This one assertion is
  what keeps 7,415 MNY graphs unchanged through items 05/06/09. Diff the rendered class strings, don't
  eyeball the theme file.
- [ ] ~~The 4 MNY gradient graphs rendered before/after items 01-02.~~ **Not needed — MNY renders zero
  gradient legends** (2 have `legend.show=false`, 2 are orphans). Items 01-02 are TransportNY-only in
  practice. Live pages for the record, if anyone wants to eyeball them anyway:
  `https://mitigateny.org/home` (published section 2413616 — its legend is off) and
  `https://devmny.org/home`.
- [ ] A sample of MNY **categorical** legend graphs unchanged after item 04 lands with
  `collapse: 'cap'` — the default that protects them. Assert the default explicitly.
- [ ] `Legend`'s back-compat prop shape kept, with a comment saying it exists for MitigateNY so it
  isn't deleted as cruft later.

Don't-regress-MAP-21 gates (pass 2):
- [ ] MAP-21 `/map_21` (page 2173915) and a `tsmo2` page rendered before/after the **tooltip** change,
  in the browser. Legend changes can't reach *these two* (measured, `legend.show=false` on all of
  their graphs), so this gate is specifically about the tooltip. Site-wide legend safety is a separate
  question — see the MitigateNY gates above.
- [ ] **`padding` unset on `styles[0]`** — the per-section setting is what changes, so MAP-21 and
  tsmo2 keep 16px. Confirm by rendering them, not by reading the theme.
- [ ] `landing`'s single legend-showing graph checked — the one real non-report graph legend work reaches.

Inline-title flag, step 1 (during validation):
- [ ] **Default is off everywhere** — core `ChartDefaults.title.inline === false` AND transportny's
  brand `chartDefaults` leaves it false. Assert it explicitly, don't infer it.
- [ ] Existing report sections (the 367 carrying `activeStyle: 'reportInlineTitle'`) still render
  inline via the `||` back-compat — no report regenerated yet.
- [ ] New sections from `report_build.mjs` + `useAddGraphSection.js` set `display.title.inline`, and
  `convert_old_reports_lib/` checked for the same stamp (keep the converter in sync).

Inline-title flag, step 3 (LAST, after everything else is validated):
- [ ] `||` back-compat term, `styles[1]`, and both `activeStyle` stamps all deleted — no dead path left.
- [ ] The 367 report sections regenerated, and inline titles verified back on a real report page.
- [ ] A non-transportny site with a top-positioned legend still renders its title on its own line.

Pass 3 — small cards:
- [ ] Size-4 card with 2 routes shows one legend line; with 5 routes shows the openable dot row.
- [ ] The reveal works by click/tap, not hover only, and is keyboard-reachable.

Always:
- [ ] `traversing-report-pages.md` updated in the same session as any live-verification pass.
- [ ] Design-system clause 2 annotated with the 2026-09-04 reversal (decision 3).

## Cross-references

- `src/dms/planning/tasks/completed/avlgraph-theme-integration.md`,
  `src/dms/planning/tasks/completed/graph-axis-font-theming.md` — the established pattern this extends.
- `planning/transportny/tasks/current/graph-card-padding-and-legend-theming.md` — transportny-side
  tracking (per-site values, live-verification).
- `planning/transportny/tasks/current/npmrds-reports-routes-feedback-triage.md` — Phase 5, parent item.

> **Re-linked 2026-10-13** from `tny_npmrds_reports_1_0` (closed at the initiative review) to `dms_author_primitives`.
