# Report spec format

The declarative input to `scripts/npmrds-reports/report_build.mjs`: one JSON file describing an NPMRDS report page
— its routes, its graphs, and which routes feed which graphs — that the script turns into a live
DMS page plus a `reports_snap_2` route-snapshot row.

Companion docs: `npmrds-report-data-shapes.md` (how the resulting rows are shaped, and the
inspection gotchas), `../../planning/transportny/tasks/completed/report-spec-and-build-script.md` (the design
record and progress log).

---

## Why a spec

**The parity guarantee.** Graph state is composed by calling the same `applyMeasurePick`
(`src/themes/transportny/components/MeasurePicker/index.js`) that the UI's Measure Picker calls —
the script is a third caller, not a reimplementation. So CLI-built and UI-built sections are
identical by construction, and "does the UI have feature parity?" reduces to the checkable question
"is there a control for each spec field?" rather than a comparison of two implementations.

Verified 2026-07-27: all three AVL Graph rows written by the first live build were byte-identical to
the `--dry-run` composed states, and a composed state diffed cleanly against a live UI-built section.

**Turning silent failures into declared data.** Three of the UI click-path's failure modes are
invisible when they happen — a graph-assignment pill that doesn't register, a measure pick lost
because Save wasn't clicked, and a difference graph whose anchor arm is whichever route instance
happened to be added first. In a spec these are all explicit fields, and `graphIds` is *computed*
from `routes[].graphs`, so the assignment class cannot silently fail.

**A reviewable intermediate representation.** `request` and per-graph `why` record the client ask
and the reasoning that turned it into these particular graphs, so an inferred report can be
corrected before anything is built.

---

## Top-level fields

| field | required | meaning |
|---|---|---|
| `title` | yes | Page title, and the `name` on the `reports_snap_2` row. |
| `slug` | no | Full page slug. Defaults to `<parent>/<title slugified>`. |
| `parent` | no | Slug of the parent page. Defaults to `converted_reports`. Must already exist. |
| `description` | no | Written to the snap row's `description` — **not visible anywhere on the page.** For a client-visible summary use `intro` instead. |
| `intro` | no | Prose paragraph(s), rendered on the page. See "The title block" below. |
| `request` | no | The literal client ask, verbatim. Printed by `--summary`, stored on the snap row as `_client_request`. |
| `tags` | no | Array, e.g. `["category:floating_car"]`. **Load-bearing for the `/reports` catalog**, not just display — each of its category tiles filters `reports_snap_2` on this exact field; a spec-built row without the right tag simply doesn't appear on the catalog, not "appears wrong." Round-tripped by `--from-page`. |
| `difficulty` | no | Free text (`"beginner"`/`"intermediate"`/`"advanced"`/`""`), catalog display only. Round-tripped by `--from-page`. |
| `graphs` | yes | Non-empty array — see below. |
| `routes` | yes | Non-empty array — see below. |

The snap row also records `_built_from_spec` (the spec's path) automatically, plus three fields
computed fresh from the spec on every build rather than accepted as input — `page_path` (`/${slug}`),
`graph_count` (`graphs.length`), `counts_label` (`"${routes.length} routes · ${graphs.length}
graphs"`) — all three exist only to feed the `/reports` catalog's Card cells, and computing them from
the spec itself (rather than requiring an author to keep a redundant number in sync) avoids the exact
staleness the old Python-converted rows had (a frozen `graph_count` that didn't update when a template
was edited).

## `graphs[]`

| field | required | meaning |
|---|---|---|
| `key` | yes | Spec-local identifier, unique. Referenced by `routes[].graphs` and `graphs[].anchor`. Never written to the DB. |
| `graphType` | yes | `BarGraph` \| `LineGraph` \| `GridGraph` \| `Map` \| `InfoBox` \| `RouteCompare` — see "Route Map graphs", "Route/TMC Info Box graphs", and "Route Compare graphs" below, three different shapes entirely. |
| `measure` | yes | A vocabulary measure — see the enum note below (Map, InfoBox, and RouteCompare each have their own, separate list). |
| `resolution` | AVL Graph only | `5-minutes` \| `15-minutes` \| `hour` \| `day` \| `weekday` \| `month` \| `summary`. Map graphs only need this for `measure: avgHoursOfDelay` (`day` \| `5-minutes`); every other Map measure omits it. InfoBox/RouteCompare never use it (neither old-tool component ever read `resolution` either). `summary` (added 2026-08-11, `BarGraph` only) is the old tool's "Bar Graph Summary" shape — no time bucket at all, one bar per assigned route showing that route's whole-window aggregate. **Not supported with `measure: "avgHoursOfDelay"`** — that measure's summary value is bucket-grain-dependent and there's no equivalent expression built for it yet; fails the build with a clear message rather than silently computing a wrong number. |
| `grain` | InfoBox only | `route` (default) \| `tmc` — see below. |
| `bin` | InfoBox `reliability` only | `amp` \| `midd` \| `pmp` \| `we` — the FHWA time-of-day period, required only for the `reliability` measure. |
| `title` | no | Sets both the section row's `title` and `display.title.title`. |
| `comparisonMode` | no | `plain` (default) — each assigned route renders as its own series — or `difference`. **Not supported on `Map`/`InfoBox`/`RouteCompare`** — fails the build if set (each assigned route already renders as its own choropleth-colored layer / comparisonSeries row / %-vs-anchor delta row, not a subtraction). |
| `anchor` | difference only | A `routes[].id`. Names the arm the others are subtracted *from*. RouteCompare has no field of its own for this — its anchor is always whichever route is first in `routes[]`, same convention a difference graph's implicit anchor uses. |
| `weekdays` | no | Day mask, this graph's default for every route assigned to it — see the semantics below. **Lives here, not on `routes[]`** (moved 2026-08-14 — see below). No graph-type restriction: applies identically to AVL Graph, Map, InfoBox, and RouteCompare (all four ride the same `comparison_series`/`findSelfBoundGraphs` mechanism, confirmed by reading `useGraphPublish.js` directly). |
| `startTime`/`endTime` | no | Time-of-day window, `"HH:mm"` 24-hour, this graph's default for every route assigned to it — see the semantics below. Same "lives on the graph, not the route" move as `weekdays`. **End is exclusive** (2026-10-22, `utils.js` `generateEpochRange`): `07:00`/`08:00` filters epochs 84–95, and AM Peak `06:00`/`10:00` is 48 epochs, not the 49 it was before. An `endTime` of `00:00` means midnight (`19:00`/`00:00` runs to epoch 287), as in the old tool. A backwards window (start not before end) is still accepted here but produces an empty epoch list, which silently means ALL DAY; the When pill's time fields refuse one (`windowProblem`). No wrap past midnight. |
| `routeWindows` | no | `{ [routes[].id]: [{weekdays, startTime, endTime, color}, ...] }` — per-route override for when routes assigned to THIS graph need genuinely different windows (an AM/PM/Off-Peak Bar Graph Summary; a Route Compare comparing a peak sub-window against an all-day baseline), instead of the graph's own `weekdays`/`startTime`/`endTime` default. The array holds 2+ entries only for the same route shown more than once on one graph under different filters (each entry becomes its own output series, auto-labeled — see the semantics below); today that's almost always length 1. Keys must be routes actually assigned to this graph (`routes[].graphs` still decides "which routes feed this graph" — `routeWindows` only refines how). Each variant's own `color` overrides the route's base `color` for that one series — needed the moment a route expands into 2+ variants (they'd otherwise all render in the route's one color, indistinguishable from each other); write the SAME literal hex for the same variant (e.g. "AM") everywhere it's used across a report's graphs, since there's no shared-constant mechanism in this format to enforce it for you. |
| `size` | no | Colspan, `"1"`–`"12"`, written as the section row's own `size` field. |
| `colorRange` | Map only | Array of hex colors, low→high. Defaults to a neutral speed ramp if omitted. |
| `caption` | AVL Graph only | Prose, rendered as a subtitle line under the chart's own title (`GraphComponent.jsx`'s `GraphTitle`, reading `display.description` — already wired on the render side; this is the write path). **Not supported on `Map`/`InfoBox`/`RouteCompare`** — fails the build if set (none of the three has a title/description render path — Spreadsheet, Info Box's and RouteCompare's shared element-type, has no GraphTitle-equivalent). |
| `why` | no | Free text: why this graph answers part of the request. Printed by `--summary`, never written. |

**Enums are validated at runtime against the live vocabulary**, not against this table — a typo
fails loudly at compose time rather than producing a silently empty graph. Current measures:
`travelTime`, `speed`, `speedTruck`, `hoursOfDelay`, `avgHoursOfDelay`, `co2Emissions_passenger`,
`co2Emissions_truck`, `avgCo2Emissions_passenger`, `avgCo2Emissions_truck`, and (2026-11-30)
`travelTimeIndex`, `planningTimeIndex`, `freeflowTravelTime`, `percentile95TravelTime` — see the
MeasurePicker README's `PM3_FREEFLOW_JOIN` entry for their formulas. The authority is
`src/themes/transportny/components/MeasurePicker/vocabulary.json` (measures, resolutions) and
`GRAPH_TYPE_OPTIONS` in `MeasurePicker/composeMeasureConfig.js`; if a build rejects a value, read
those rather than this list.

## `routes[]`

Each entry is a route **instance** — a catalog route plus a date window. Two instances routinely
share one `route_id` and differ only by window; that is how before/after comparisons are expressed.
A route instance can instead be a **Dynamic Report route slot** (`slot: true`, no `route_id` at all)
— see "Dynamic Report fields" below.

| field | required | meaning |
|---|---|---|
| `id` | yes | Spec-local identifier, unique. Referenced by `routes[].graphs` targets, `graphs[].anchor`, and `derivedFromRoute`. Never written. |
| `route_id` | yes, unless `slot: true` | The route's DMS id in the Routes Data catalog (source `2107426` / view `2107427`). Resolved at build time to pull its `tmc_array`. |
| `name` | yes | The series label. See the duplicate-name rule below. |
| `graphs` | yes in practice | Array of `graphs[].key`. Empty means this instance feeds nothing — the build warns and fails the structural check. |
| `startDate` | no | Inclusive window start. Omit both dates for all available data, or if deriving via `dateFormula` (see below). |
| `endDate` | no | Window end. |
| `color` | no | Series color, hex. |
| `confidence` | no | `{level: "low"\|"medium"\|"high", note}` — flags an inferred, not-determinate choice (typically segment extent — "around Verplank Ave and Beekman St" has no exact answer). Guess-and-flag, not a gate: `level: "low"` prints a "NEEDS REVIEW" banner in both `--summary` and a real build, but never blocks the build. See "Intake checklist" in `creating-reports.md`. |
| `slot` | no | `true` marks this as a Dynamic Report route slot — no `route_id` yet, resolved by whoever views the page via `?routes=`. Requires `dynamicReport: true` on the spec. See "Dynamic Report fields" below. |
| `route_slot_group` | no, slots only | Groups several slot rows (different date/settings VIEWS of the same one real route — e.g. `one_week_study`'s 8 day/average comps) so a viewer picks ONE route to fill all of them, not one per row. Slots with no `route_slot_group` are each their own group (one viewer pick per row). |
| `isPlaceholderName` | no, slots only | Marks `name` as a meaningless auto-generated placeholder ("Route Slot 3") that should be overwritten by the resolved route's real name at view time. Omit for a slot with a real, deliberately-chosen name (the normal case in a hand-authored spec). |
| `dateFormula` | no | A Mechanism B relative-date formula string (see `relativeDateResolution.js`'s `RELATIVE_DATE_REGEX`/`CALENDAR_POSITION_REGEX`) — the date is computed LIVE against `derivedFromRoute`'s own resolved date, never persisted as a literal. Requires `derivedFromRoute`. Works on ANY report, Dynamic or not — this is a general Mechanism B field, not slot-specific. See "Dynamic Report fields" below. |
| `derivedFromRoute` | no | Paired with `dateFormula`. Either another `routes[].id` in this spec, or the literal `"__TODAY__"` to derive from the synthetic "Today (view time)" anchor. Single-hop only — the named base must not itself have a `dateFormula`. |

## Dynamic Report fields

A Dynamic Report is a shared, reusable template — one page serves every viewer, who picks their own
route(s) (and optionally a base date) via the page's entry gate rather than an author picking a fixed
route/date once. There are exactly 12 of these today (the `converted_reports` catalog); route slots
have no meaning outside this class of page. **A real Dynamic Report never ships with a concrete route
or a literal date** — the whole point is minimal viewer input, so every route on a Dynamic Report is
either a `slot` or (for a route that does have a real `route_id`, as in a mixed report) still derives
its date via `dateFormula` rather than a frozen literal. See
`planning/transportny/tasks/current/dynamic-reports-and-route-tags.md` item 3 and
`report-spec-and-build-script.md`'s "Follow-on: Dynamic Report spec support" for the full design
record and status.

- **`dynamicReport: true`** (top-level spec field) — the only thing that turns a page into a Dynamic
  Report. Writes the `routeSlots`/`baseDate` page filters (mirrors `ReportRouteList.jsx`'s
  `toggleDynamicReport` exactly) so the page's entry gate/route-picker/"Viewing as of" field all work.
  Required (hard build error otherwise) on any spec using `slot: true` routes.
- A **slot** route (`slot: true`) has no `route_id` — it's resolved live from the page's `?routes=`
  URL param. Several slot rows can share one `route_slot_group` so a viewer fills them all with one
  pick (e.g. 8 day/average comps, 1 route). The persisted shape carries only `name`/`route_comp_id`/
  `route_slot_group`/`color`/`weekdays`/the `dateFormula` pair — never a real catalog field; those get
  overlaid live on every page load.
- **`dateFormula`/`derivedFromRoute`** (Mechanism B) let a route's date be computed live instead of
  frozen — from another route's resolved date, or from the synthetic Today anchor
  (`derivedFromRoute: "__TODAY__"`, real wall-clock today minus NPMRDS's ~21-day publish lag — see
  `relativeDateResolution.js`'s `NPMRDS_DATA_LAG_DAYS`/`defaultAnchorDate()`). Validated against the
  REAL grammar (`relativeDateResolution.js`, loaded via a plain Node dynamic import — it has no
  imports of its own, so no Vite boot needed) — a bad formula string fails the build the same way a
  bad measure enum does. A route with `dateFormula` should omit literal `startDate`/`endDate`
  entirely; if both are given, the literal is inert (always superseded live) and the build warns.

Example (from `scripts/npmrds-reports/dynamic_report_specs/one_week_study.json`, live-verified 2026-08-11
against a real published test page — 0 console/page/SQL errors, real ClickHouse data confirmed on
every buildable graph, the resolved "4 days ago" date matching the expected lag-adjusted anchor
exactly):

```json
{
  "title": "One Week Study",
  "dynamicReport": true,
  "routes": [
    { "id": "r1", "slot": true, "name": "4 Days Ago", "route_slot_group": "$0",
      "dateFormula": "startDate=>day-4day->1day", "derivedFromRoute": "__TODAY__",
      "weekdays": { "sunday": false, "saturday": false },
      "graphs": ["daily_line", "map_all"] }
  ]
}
```

**Known gaps, found while building this (see `report-spec-and-build-script.md` for full detail),
none of them slot/dateFormula-specific:**
- A real, previously-latent bug (now fixed): a real (non-`--dry-run`) build of a Map graph with zero
  resolvable dates across every assigned route used to write `element-data: undefined` (silently
  dropped, not the documented placeholder-paint fallback) — the graceful-degradation claim below had
  only ever been verified via `--dry-run`.
- `--from-page` used to double-count every graph section on an already-published page (draft +
  published rows share a trackingId, deduped only by row id upstream, not by trackingId) — fixed.
- `--from-page` cannot recover `measure`/`resolution`/`comparisonMode` for any AVL Graph section
  built by `convert_old_reports.py` (i.e. every one of the 12 catalog templates today) — its
  Design-Push-2 routing retrofit overwrites `_measurePick` wholesale, wiping whatever a shared
  graph-template row originally carried. Now flagged `_needsReview` instead of silently writing
  `undefined`; `display.graphType` survives independently and is recovered as a fallback.
- ~~"Bar Graph Summary" has no `applyMeasurePick` path at all~~ — **built 2026-08-11** as
  `resolution: "summary"` (see the field table above) once checking the actual render/query code
  showed both already fully supported this shape, just never wired into the vocabulary. Not a gap
  anymore; `one_week_study`'s previously-dropped 2 panels are back.
- Info Box's `reliability` measure still has no fallback when every assigned route lacks a literal
  date (needs a year to pick a per-year join template, which a Dynamic Report never has at build
  time) — not fixed, since no known template hits it yet; still needs checking against the other 11.
- **Route/comp names don't reflect a viewer-picked base date, flagged not fixed.** `one_week_study`'s
  route names are static English relative-time phrases ("Today", "4 Days Ago") written when the old
  template assumed "today" meant real wall-clock today. With a viewer-pickable `?asOf=`, these
  actively mislead — should read like "{resolved base date}" / "N days prior" instead. Likely affects
  every one of the 12 templates, not just this one. See `report-spec-and-build-script.md`'s Dynamic
  Report follow-on section for the full writeup; not risky to fix, just not top priority.
- **Dynamic Report pages have no way to show a viewer which base date they're looking at**, beyond
  reading it off individual route labels. Scoped as a `ReportPageHeader.jsx` enhancement (same doc) —
  not built.
- `tags`/`difficulty`/`page_path`/`graph_count`/`counts_label` (catalog metadata) are now spec fields
  (see "Top-level fields" above) — found live while reconciling `one_week_study`'s real page: the
  `/reports` catalog filters on `tags`, so a spec missing it is invisible on the catalog, not just
  under-labeled. Fixed, not a remaining gap.
- ~~Reconciling a pre-existing (non-`report_build.mjs`-built) page onto a spec needs `--update` to
  bootstrap a `_specKeyMap`~~ — **not being built.** Ryan's call: the accepted process is manual —
  delete the old page + sections + snap row, then build fresh under the same slug. Done exactly this
  way for `one_week_study` itself.

---

## Semantics that are easy to get wrong

### Route names are the only series discriminator

`name` is what becomes the server's SQL alias and the client's legend/color key. **Two instances
sharing a name collapse into one series.** The script auto-suffixes duplicates (`… (2)`) and warns,
matching what ReportRouteList does on add — but a report whose two arms silently merged is the
failure this prevents, so prefer distinct names in the spec.

### `confidence` flags an inferred choice, and never blocks the build

A client request routinely underspecifies the thing a route depends on most — segment
extent. "Peak travel times on 9D, including the intersections of Verplank Ave and
Beekman St" names two cross-streets but not how far past them the corridor should run.
There is no determinate answer, so the right move is a best-guess route plus a
reviewable flag — not a stalled report waiting for detail the client was never going to
provide (see the "Guess and flag, don't gate" rule in `creating-reports.md`).

```json
{ "id": "nb", "route_id": 2195805, "name": "NY-9D Northbound",
  "confidence": { "level": "low", "note": "Client named Verplank Ave and Beekman St only; extended ~0.3mi past each on the along-road TMC chain. Confirm extent with client." },
  "graphs": ["overview"] }
```

`level: "low"` prints a "⚠ NEEDS REVIEW" banner in `--summary` **and** in a real build
(so the flag survives even if `--summary` is skipped) — but the build always proceeds.
This is deliberately the only spec field with a gating-adjacent effect that does *not*
gate: everything else that could block a build (a missing `route_id`, a malformed
enum) is a hard error, because those are unambiguous mistakes. Confidence is not a
mistake, it's an acknowledged guess, and the correction mechanism is AVAIL feedback →
`--update`, not a stalled first draft.

### The weekday mask excludes only on an explicit `false`

Per `useGraphPublish.js`'s `transformReportRoutes`, an **absent** key means the day is *included*.
So:

```json
"weekdays": { "saturday": false, "sunday": false }
```

means Monday–Friday, not "only Saturday and Sunday excluded from nothing". An empty or absent
`weekdays` means all seven days. (Easy to read backwards — it was, on the first pass.)

**Lives on `graphs[]`, not `routes[]`, as of 2026-08-14** (see "`weekdays`/`startTime`/`endTime`
moved to `graphs[]`" below for the full story). `weekdays` had a UI control on `RouteRow.jsx` from
2026-07-30 — already retired, not by this migration: Design Push #2 itself (2026-08-06) removed it
from `RouteRow.jsx` entirely and rebuilt it as QuickControls' graph-level "When" pill (confirmed
directly in the current code — `RouteRow.jsx`'s own header comment states the day/time facets "are
gone, not just hidden"). What's actually broken by today's migration is that pill itself, not
`RouteRow.jsx` — see "Live-authoring UI" below.

### `startTime`/`endTime`: a peak-hour (or any time-of-day) sub-window (added 2026-07-28)

**SUPERSEDED 2026-08-14 — the JSON example below (`routes[].startTime`/`endTime`) is no longer
valid spec syntax; a route carrying either now fails the build.** Kept verbatim as the historical
record of how this mechanism was discovered and first verified (still accurate on ITS OWN terms —
the runtime facts below are all still true); see "`weekdays`/`startTime`/`endTime` moved to
`graphs[]`" further below for the current, valid shape and why it moved.

Closes the gap tracked as `report-route-ui-parity-gaps.md` gap #11 and
`client-request-to-report-skill.md` next-steps item #11: no way to express "just the AM/PM peak"
on a route instance. Reuses an existing, already-live runtime mechanism rather than adding a new
one — `useGraphPublish.js`'s `transformReportRoutes` already turns a `startDate`/`endDate` pair
containing a clock time (the exact ISO-ish `"YYYY-MM-DDTHH:mm"` format `ReportRouteList`'s own
date+time inputs produce) into a real ClickHouse `epoch` IN-filter, ANDed with the date filter —
this has worked since 2026-06-23 for hand-built routes. The gap was purely that
`report_build.mjs` had no spec field to feed it.

```json
{ "id": "am", "route_id": 2126095, "name": "AM Peak",
  "startDate": "2026-04-20", "endDate": "2026-04-30", "startTime": "07:00", "endTime": "10:00",
  "graphs": ["overview"] },
{ "id": "pm", "route_id": 2126095, "name": "PM Peak",
  "startDate": "2026-04-20", "endDate": "2026-04-30", "startTime": "16:00", "endTime": "19:00",
  "graphs": ["overview"] }
```

**The epoch filter is a time-of-day range, independent of date** — so one `startTime`/`endTime`
pair applies to *every* date in the window, not just the boundary days. The example above is
exactly how to reproduce the old tool's AM-Peak/PM-Peak sub-window split (each as its own named
series) rather than a categorical `"amPeak": true` flag: the old tool's peak checkboxes computed
an envelope into `startTime`/`endTime` and were themselves just this mechanism with a friendlier
label — see the rules note below on why this spec exposes the raw window instead of AM/PM enums.

**`startDate`/`endDate` stay pure dates on the spec** — `startTime`/`endTime` are separate fields,
combined into the single time-suffixed string only when writing the `reports_snap_2` row's route
entries. **Correction, 2026-07-28 (later the same day):** this section originally claimed the time
window is "simply inert" for Route Map and Info Box graphs. That was wrong, and wrong for a
checkable reason — `report_build.mjs`'s two build-time Python shell-outs
(`composeMapGraphState`/`composeInfoBoxGraphState`) genuinely never see `startTime`/`endTime`
(Route Map's per-report choropleth bake, `pooled_route_map_values`, has no epoch predicate in its
SQL at all), but that is not the same question as "does the *live rendering* apply the window."
`findSelfBoundGraphs` (`useGraphPublish.js`) discovers any section with an enabled
`comparison_series` subscriber bound to `$self` — it does not check element-type — so the same
epoch-bearing filter list `transformReportRoutes` builds is published to Route Map and Info Box
sections exactly as it is to AVL Graph, and both ride the same generic
`comparisonSeries`/`buildUdaConfig.js` query-building path at render time. **Live-verified
2026-07-28**: a two-instance (AM/PM) build assigning the same route to one Info Box `travelTime`
graph and two Route Map `speed` graphs produced, per `report_probe.mjs`'s decoded network capture,
genuinely different results per arm — Info Box: 8.615 min (07:00–09:00) vs 8.498 min
(16:00–18:00); Route Map's live `colorDomain` re-break: 71.67 mph vs 70.69 mph — over the identical
TMC and date range, differing only by `startTime`/`endTime`. So **the mechanism already worked with
zero code changes**, for both graph types, the moment a route carrying `startTime`/`endTime` was
assigned to them — the earlier claim was an unverified analogy from a genuinely different fact
(Route Map's static build-time bake ignores epoch), over-generalized to the live render without
testing it, the same mistake class flagged in `feedback_verify_no_shape_claims_against_code`.

**What is still real:** Route Map's *build-time* choropleth bake (`pooled_route_map_values`) has no
epoch predicate, so the section's initial/placeholder color breaks and first paint reflect the
whole date range, not the peak window — only corrected once the live `comparisonSeries` re-break
runs client-side. Info Box has no equivalent static step (queries live from the first render), so
this gap doesn't apply there at all. Not fixed in this pass — narrower and lower-priority than the
"UI half" below, since the page a viewer actually sees is already correct.

**No named shorthand (`"peak": "am"`/`"pm"`) on purpose.** AM/PM windows aren't universal — a
signal-timing study and a school-zone study don't share one. The old tool's own `amPeak`/`pmPeak`
checkboxes were dead code (computed an envelope, never reached the query — see
`old-reports-conversion.md:882-883`), so there's no real precedent to match, only a UI convenience
to reproduce if a control ever gets built. Writing the literal window per client ask, with the
reasoning in `why`, matches the "guess and flag" posture the rest of this spec already uses.

**The UI convenience got built, 2026-07-28 (later same day):** `RouteRow.jsx`'s existing date+time
`<Input>`s (the only UI surface for `startTime`/`endTime`, unchanged) gained a row of one-click
presets — AM Peak (06:00–10:00), PM Peak (16:00–20:00), PM Peak (alt) (15:00–19:00), Midday
(10:00–16:00), All Day (clears both) — matching the non-wrapping windows in `REPORTING_BINS`
(`data-types/map21/constants.js`). Since a route's date/time window is graph-type-agnostic (the
same `RouteRow` control feeds whichever graphs the route is assigned to), this one control closes
gap #11's "UI half" for AVL Graph, Route Map, and Info Box simultaneously — no per-graph-type work
needed, consistent with the correction above. `OVN`/`FREEFLOW` are omitted: both wrap past
midnight, which `generateEpochRange`'s plain `start<=end` loop can't express (see
`report-route-ui-parity-gaps.md` gap #11 for the full writeup and live verification).

**Validation**: `startTime`/`endTime` must both be present together (`"HH:mm"`, 24-hour) if either
is, and both require `startDate`/`endDate` to already be set — a time-of-day window needs a date
window to apply within; that's a hard build error, not a warning.

**Known pre-existing gap, not fixed by this feature**: `--from-page`'s drift check (the "does the
live page still match its stored spec" test that decides whether to echo the stored spec or
reconstruct from live state) only inspects graph-section content — title, `_measurePick`, caption.
It does not compare the snap row's own `routes` field against the stored spec's `routes[]`, so a
route hand-edited live via `ReportRouteList` (including its date/time inputs) after a build can go
undetected as drift, and `--from-page` will happily echo back the stale stored spec instead of
reconstructing. This has been true since routes first got a `startDate`/`endDate`/`weekdays`
comparison surface, not introduced here — just newly relevant now that a route field (peak window)
is more likely to get hand-tweaked post-build. Not fixed in this pass (would touch the shared drift
check broadly, not just this feature); logged in the task file's next-steps.

Live-verified 2026-07-28: a two-instance (`AM Peak`/`PM Peak`, same `route_id`) LineGraph build
produced a live query whose two `seriesVariants` carried identical `tmc`/`date` filter groups and
distinct `epoch` filter lists (`[84..120]` vs `[192..228]`) — confirmed via `report_probe.mjs`'s
decoded `/graph` capture, not just a structural check. The two series' rendered means
(8.5179 / 8.4455 minutes) matched a direct ClickHouse query over the same TMC/window/epoch-range
to 5 decimal places. `--from-page` round-tripped correctly in both branches: the no-drift echo path
(trivial, since `stripInternal` already preserves `startTime`/`endTime` verbatim) and, after forcing
drift with a hand-edited section title, the live-reconstruction path (which splits the persisted
combined date+time string back into clean `startTime`/`endTime` fields). Test page `2196692` +
sections `2196693`-`2196696` + snap row `2196698` deleted after, confirmed gone via `page show`
and the split-table dataset query.

**This exact two-routes-one-graph-different-windows capability was re-verified 2026-08-14 via the
current `routeWindows` mechanism** (same shape, different authoring surface — see below): a fresh
`AM Peak`/`PM Peak` LineGraph build produced the identical result shape (2 `seriesVariants`, correct
distinct `epoch` ranges, auto-derived labels). Worth knowing if you're wondering whether this
capability was ever lost in between — `routes[].startTime`/`endTime` (this section's own mechanism)
predates the 2026-08-06 Design Push #2 storage migration, which moved weekday/window storage onto
the GRAPH as a single shared scalar; that intermediate scalar-only shape genuinely could not express
two disagreeing routes on one graph (confirmed by rebuilding this exact example against it: the
build silently dropped the epoch filter for both series). `routeWindows` (2026-08-14) is what
restores per-route independence within one graph — not a regression fix, a real design evolution
that happened to pass back through the same capability on its way to a better one.

### `weekdays`/`startTime`/`endTime` moved to `graphs[]` (2026-08-14)

**The current, valid shape.** `weekdays`/`startTime`/`endTime` are fields on a `graphs[]` entry
(same table as `resolution`/`measure`), not `routes[]` — a route carrying either now fails the
build with a message pointing here. This matches the actual runtime: `useGraphPublish.js`'s
`transformReportRoutes` reads a route's `startDate`/`endDate` and nothing else off the route itself;
weekday mask and time-of-day window come from wherever the assigned GRAPH's own `_measurePick`
says, confirmed by reading the function directly. `routes[]` is now exactly: which catalog route
(or slot), its date window, its name/color, `dateFormula`/`derivedFromRoute` — never weekday or
time-of-day.

The common case — one window shared by every route on a graph:

```json
{ "key": "peak_line", "graphType": "LineGraph", "measure": "travelTime", "resolution": "5-minutes",
  "startTime": "06:00", "endTime": "10:00", "weekdays": { "saturday": false, "sunday": false } }
```

The divergent case — routes on the SAME graph need genuinely different windows — uses
`routeWindows`, keyed by `routes[].id`:

```json
{ "key": "peak_compare", "graphType": "RouteCompare", "measure": "speed",
  "routeWindows": {
    "am_route":  [{ "startTime": "06:00", "endTime": "10:00" }],
    "pm_route":  [{ "startTime": "16:00", "endTime": "20:00" }]
  } }
```

Any route assigned to the graph but not named in `routeWindows` gets the graph's own
`weekdays`/`startTime`/`endTime` as its default (which may itself be unset — meaning fully
unrestricted). No graph-type restriction, unlike `resolution`/`comparisonMode`/`caption` — Map,
InfoBox, and RouteCompare all go through the identical `comparison_series`/`findSelfBoundGraphs`
path as AVL Graph (confirmed directly, not assumed — `composeInfoBoxGraphState`/
`composeRouteCompareGraphState` both set a real `composedStates[i]`, and both carry the same
`$self` subscriber `findSelfBoundGraphs` looks for).

**The same route shown twice on one graph, under different filters** (e.g. one Bar Graph Summary
bar for AM, another for PM, both from the same underlying route) — the old tool's own answer to
this was to duplicate the route into a new id; the array under one `routeWindows` key is the
replacement, so a report doesn't need a second `routes[]` entry (and a second minted DB row) just
to express a filter variant:

```json
"routeWindows": {
  "current_year": [
    { "startTime": "06:00", "endTime": "10:00", "color": "#E07A00" },
    { "startTime": "16:00", "endTime": "20:00", "color": "#7B3294" }
  ]
}
```

Each array entry becomes its own output series. `routes[].id` (and `_measurePick.routeIds`) still
lists the route exactly once — how many series it becomes is entirely governed by this array's
length, so no composite-key identity change was needed anywhere else. Two series can't share a
name (see "Route names are the only series discriminator" above), so 2+ entries get an
auto-derived label appended to the route's own name — e.g. `"Current Year (6a–10a)"` — built from
the exact same wording `RouteRow.jsx`'s weekday summary line and QuickControls' time-of-day pill
already use (`summarizeWeekdays`/`timeOfDayToken` in `ReportRouteList/utils.js`), not a third
phrasing invented for this. A single-entry array (today, almost always) keeps the bare route name
AND the route's own base color, unchanged. **2+ entries need their own `color` each** — without
it every expanded variant renders in the route's one shared color, indistinguishable on any chart
that actually uses color (a Bar Graph Summary's bars, a Line Graph's legend); with it, write the
identical hex for "AM" (or whichever variant) on every graph that uses it across one report, since
nothing in this spec format enforces that consistency for you — it's plain literal repetition, the
same as how `routes[].color` for a report's 2 "real" routes is already just repeated verbatim
wherever that route appears. Snapshot's AM/PM/Off-Peak panels (built 2026-08-14, live-verified) are
the first real usage — see `dynamic_report_specs/snapshot.json`'s `info_box_snapshot`/
`bar_speed_peak_summary`/`bar_delay_peak_summary` for the 3 places the same 3 colors are repeated.

**Live-authoring UI**: `RouteRow.jsx`'s weekday-toggle/peak-hour-preset controls (gaps #10/#11) do
NOT need removal — checked directly, they were already retired by Design Push #2 itself
(2026-08-06), well before this migration, and rebuilt as QuickControls' graph-level "When" pill
(`QuickControls/index.jsx`'s `whenToken`/`renderWhenSection`). **Today's migration broke that pill,
and it was fixed the same day**: it used to read/write `state.display._measurePick.weekdays`/
`start`/`end` directly — the bare scalar `report_build.mjs` no longer writes at all (`routeWindows`
is the only thing it composes now) and `useGraphPublish.js` no longer reads — confirmed live before
the fix (the pill displayed "all day · all" regardless of the graph's real window, and any preset
click was a silent no-op). **Fix, per Ryan's explicit call**: apply one uniform window to every
route on the graph (matching the pill's original behavior exactly), not a per-route control — see
`report-route-ui-parity-gaps.md` gap #17 for the full fix/live-verification record. A SEPARATE,
larger gap (#18 there, still open): no UI anywhere lets an author set a PER-ROUTE override within a
multi-route graph — even this fixed "When" pill only ever controls the graph's one shared default.
Both are the same "missing authoring surface" category
as gap #16 (Info Box/Route Compare creation).

**The color-consistency problem specifically will be harder than the rest of this UI gap, flagged
here for whoever scopes it.** For a hand-authored spec (today's only path), keeping "AM" the same
color everywhere is just copy-pasting the same literal hex into every graph's `routeWindows` block
— tedious but trivial, and it's what `snapshot.json` actually does. A live UI doesn't have that
option: `routeWindows` is deliberately scoped per-GRAPH (the whole point, so one graph's routes
disagreeing with another's never recreates the Design-Push-2 staleness bug this migration fixed) —
which means there's no single place "the AM variant of Current Year" lives that a picker could read
a remembered color from. An author setting AM's color on one graph has no way to make a LATER graph
default to that same color, short of either a manual "copy from another section" affordance or an
entirely new shared-but-overridable per-route "named variant" concept that doesn't exist today and
would need real design (where does it live, does a graph-level override still win, how does an
author even reference "the AM variant" as a stable thing). Not a reason to avoid building the UI,
just a real wrinkle worth having written down before that design work starts.

### Difference graphs: anchor and sign

A difference graph returns **anchor − other**. The server treats `seriesVariants[0]` — the first
assigned route in `routes` array order — as the anchor, and the UI exposes no control for this at
all. Naming `anchor` explicitly lets the spec fix the sign without reordering:

- anchor is the **first** assigned route → nothing special, `combine.invert` stays unset (so the
  state stays byte-identical to what the UI would produce).
- anchor is the **second** of exactly two arms → the script sets `comparisonSeries.combine.invert:
  true`, flipping the subtraction rather than reordering the routes array.
- anchor is arm #3+ of more than two → hard error with a fix hint. Reorder `routes` so the anchor
  comes first.

Omitting `anchor` on a difference graph is allowed but warns, and defaults to the first assigned
route.

**FIXED 2026-07-30** (was: the default difference palette mapped green→lowest and red→highest, so
for `before − after` on travel time a *positive* bar — the improvement — rendered red). Root cause
and fix are in `planning/transportny/tasks/completed/report-spec-and-build-script.md`'s "Finding: difference-graph
color scale reads backwards" — `composeMeasureConfig.js`'s `buildDiffColors` was reusing the raw-value
`reverseColors` flag verbatim for difference mode, but the polarity provably inverts between coloring
a raw value and coloring a before-minus-after delta. No new vocabulary field needed, just negating
the existing flag for the diff-mode case. Mirrored into `convert_old_reports.py`'s `_diff_colors()`
and a second independent instance of the same bug in its custom-`color_range` wiring. **Only affects
graphs composed from 2026-07-30 forward** — already-persisted difference sections still carry the
old wrong colors until explicitly rebuilt; per explicit user direction, only
`converted_reports/ny9d_beacon_spec_test` was rebuilt (nothing in this arc is live/production —
everything here is dev-environment build work).

### Route Map graphs (added 2026-07-27)

`{graphType: "Map", measure: "none"|"speed"|"travelTime"|"hoursOfDelay"|"avgHoursOfDelay"}` builds
a choropleth Map section — TMC segments colored by the measure's value, live dms-server
ClickHouse tile-join, the same shape as the old tool's "Route Map" panel (the single most
consistent panel across the old corpus — see
`planning/transportny/tasks/completed/client-request-to-report-skill.md`'s composition-rules analysis).

**This is not composed by `applyMeasurePick`.** `report_build.mjs` has no Map-section code of its
own; it shells out to `convert_old_reports.py --route-map-section` (new
`build_route_map_section_state` function), which reuses the exact template-minting
(`ensure_route_map_*_template`) and per-report choropleth-baking machinery built for the
old-report-conversion task (rounds 47-50) — same reuse principle as the AVL Graph parity
guarantee above, just against a different script. `measure: "none"` is geometry-only (no
choropleth, no baking); every other measure gets a real per-report choropleth baked from the
pooled TMCs and date range across every route assigned to that graph — a graph with no
resolvable tmcs/dates, or a bake query that returns no values, still builds (placeholder paint
renders, a warning prints; matches this task's "guess and flag, don't block" rule).

`avgHoursOfDelay` is the one measure that needs `resolution` (`day` or `5-minutes`); every other
measure is resolution-invariant (a Map choropleth is a whole-range per-TMC aggregate, not a
time-bucketed series).

Live-verified 2026-07-27: a one-route `measure: "speed"` Map graph built end-to-end, and
`report_probe.mjs` confirmed the section's own `colorDomain` UDA call returned a real baked value
matching a direct ClickHouse query over the same TMC/date range, with a populated legend and zero
console/page errors.

### Route/TMC Info Box graphs (added 2026-07-28; `speed` measure + multi-measure added 2026-08-12)

`{graphType: "InfoBox", measure: "speed"|"reliability"|"travelTime"|"length"|"aadt"|"hoursOfDelay"|
"travelTimeIndex"|"planningTimeIndex"|"freeflowTravelTime"|"percentile95TravelTime",
grain?: "route"|"tmc", bin?: "amp"|"midd"|"pmp"|"we"}` builds a per-route (or per-TMC) summary table —
the single most consistent panel across the old corpus after Route Map (Route Info Box appears in
100% of `before_after` reports at two measures, 86% of `reliability`/`speed_study`, 56% of
`route_comparison` — see the composition-rules analysis in
`planning/transportny/tasks/completed/client-request-to-report-skill.md`).

**`measure` may also be an array of 2+ of the above, for a multi-measure box** — N columns in one
table, matching the old tool's real shape (e.g. `measure: ["speed", "travelTime"]` renders exactly
like the old tool's combined "Speed, Travel Time" Route Info Box). Composed fresh per report (each
measure's own value column pulled from its already-existing single-measure template, assembled into
a new state — never a combinatorially-named shared template) rather than through
`build_route_info_box_section_state`'s single-measure clone path. **Not every combination is valid**:
`reliability` can never combine with anything else (a completely different join mechanism — see
below); `hoursOfDelay` can't combine with `speed`/`length`/`aadt` (their join requirements collide on
the same table slot). An invalid combination fails the build with a clear message
(`check_info_box_measure_combo()` in `info_box_templates.py`) rather than composing silently-wrong
SQL. `speed`+`travelTime`+`length`+`aadt` all combine freely with each other.

**The four travel-time-index measures (added 2026-11-30)** have no Python template: the converter
composes them through the compose bridge (`composeTableMeasuresConfig`, the same path a
multi-measure box takes), even alone. They combine with `travelTime` and each other; with
`grain: "tmc"` the box shows TTI/PTI per TMC.

**A `grain: "tmc"` box takes exactly one route and one window** (2026-11-30). Its rows are keyed
by `tmc` with no route column, so a second route, or a second `routeWindows` entry for its route,
would add unlabelled duplicate TMC rows: the build fails (in `--dry-run`/build, not `--summary`)
and says so. Use one box per route or per window. The UI's "One per TMC" table rows enforce the
same rule (MeasurePicker README, `tableGrainPatch`). First used by the Grand Central Pkwy NOFO report
(`planning/transportny/tasks/current/npmrds-reports-tti-pti-measures.md`).

**`measure: "speed"` (added 2026-08-12) is the real plain speed-in-mph measure** (`miles / time`,
the same `SPEED_EXPR` the AVL Graph `speed` measure uses) — verified against the actual old tool
source (`dataTypes.js`'s `toSpeed`/`speedReducer`) that Route Info Box's "Speed" column was always
this, never the reliability/LOTTR-TTTR bucket below. Do not confuse the two: `"speed"` here is
plain mph; `"reliability"` (next paragraph) is a completely different pm3-backed measure that the
old tool's own internal code confusingly also called "speed" internally.

**This is not an AVL Graph.** Its element-type is `Spreadsheet`, not `AVL Graph`, and like Route Map
it's composed by shelling out to `convert_old_reports.py --route-info-box-section` (new
`build_route_info_box_section_state` function) rather than `applyMeasurePick` — same reuse principle,
reusing the exact template-minting machinery (`ensure_pm3_join_template`/`ensure_info_box_speed_template`/
`ensure_info_box_traveltime_template`/`ensure_info_box_length_template`/`ensure_info_box_aadt_template`/
`ensure_info_box_delay_template`) built for old-report conversion (rounds 18/38/40).

**Unlike Route Map, there is no per-report baking step.** Every one of the six measure buckets
queries live at render time via the cloned template's own join (a cross-engine `pgFederated` join
against source 1410's per-year view for `reliability`; a plain ClickHouse join against `META_JOIN`
— source 582/983, joined on `(tmc, year)` so every row resolves against its own date's year, not a
frozen snapshot — for the other five) — the same `fetchMode:"force"`/`comparisonSeries` mechanism
an AVL Graph section already uses. So an Info Box graph composes in one pass, before route
resolution, and there is no placeholder-vs-baked distinction the way Route Map has one. See
`src/dms/documentation/npmrds-data-sources.md`'s `META_JOIN` entry for the full
year-correctness fix (2026-08-12) — `speed`/`length`/`aadt` used to read a different, static,
year-agnostic join (`TMC_IDENTIFICATION_JOIN`, since removed) that silently returned a
possibly-wrong-vintage `miles`/`aadt` value regardless of what year was actually being queried.

`grain` defaults to `"route"`: each assigned route renders as its own row via the `__series`
comparison-series discriminator (same fan-out mechanism as an AVL Graph section — the structural
checks below apply to InfoBox exactly as they do to AVL Graph, unlike Map). `grain: "tmc"` groups by
a plain `tmc` column instead — matches the old tool's TMC Info Box, which only ever rendered one TMC
at a time.

**`measure: "reliability"` is the one bucket with a real dependency.** It's the LOTTR/TTTR/Freeflow
join against source 1410 (old code's own internal key for this bucket is the confusingly-reused
`"speed"` measure — the spec calls it `"reliability"` instead, so it doesn't collide with AVL Graph's
real speed-in-mph measure). It needs:
- `bin` — one of the four periods source 1410 actually precomputes (`amp`/`midd`/`pmp`/`we` — AM
  Peak/Midday/PM Peak/Weekend). There is no "all hours" bin and no live way to compute one.
- A `year`, derived automatically from the assigned routes' `endDate`/`startDate` (same idiom as
  Route Map's network-year resolution) — **not** a spec field.

Unlike Route Map's geometry-year clamp (which always has some network to fall back to), a
`reliability` year outside source 1410's real coverage (2018–2025) has **no fallback** — the build
fails loudly rather than silently substituting a different year's data. Pick a measure with no year
dependency (`travelTime`/`length`/`aadt`/`hoursOfDelay`) instead, or a route inside that window.

Live-verified 2026-07-28: a one-route spec with both a `reliability` (`bin: "amp"`) and a
`travelTime` Info Box graph built end-to-end on a real route (NY-9D Northbound); `report_probe.mjs`
confirmed both sections queried live and rendered real values (LOTTR≈1.30, TTTR≈2.29, freeflow≈31
mph; travel time 5:34), correctly distinct from the page's own Add-a-Route Spreadsheet section
(which shares InfoBox's `Spreadsheet` element-type — see the `--update`/`--from-page` note below).
An `--update` revision swapping one Info Box graph for another (`0`/`1` created/deleted paths both
exercised) left exactly the right sections behind with zero duplicates or orphans.

**A real gotcha found while wiring this, not by reasoning:** because an Info Box graph and the page's
own Add-a-Route section share the `Spreadsheet` element-type (Route Map and AVL Graph each have their
own unambiguous element-type), `--update`'s reconcile logic — which finds the Add-a-Route section and
sweeps orphaned graph sections by element-type — needed a real fix, not just a new branch: both now
consult the stored key map (or, for `--from-page`, each section's own `_infoBoxPick` marker) to tell
an Info Box graph's Spreadsheet section apart from the Add-a-Route one, rather than matching
element-type alone.

### Route Compare graphs (added 2026-07-29)

**Not the theme's custom `RouteComparison.jsx` page component** — a completely different, unrelated
tool ("the DMS replacement for the legacy npmrds *Batch Reports* tool"), out of scope for this spec
entirely. "Route Compare" here is the old-tool report/graph type name, converted to a plain
`Spreadsheet` section — one row per assigned route, a value column, and a `%` vs. anchor delta
column — needed for the `signal_timing` composition class (71% Route Compare Component on speed and
travelTime — the class NY-9D belongs to).

`{graphType: "RouteCompare", measure: "speed"|"travelTime"}` builds the section. Like Info Box and
unlike Route Map, there is **no per-report baking step**: composed by shelling out to
`convert_old_reports.py --route-compare-section` (new `build_route_compare_section_state` function),
reusing the shared, generic, per-measure `ensure_route_compare_template` (round 25) — one template per
measure, reused across every report. The anchor (the "Main"/base row) and every compare row's %-diff
resolve live at render time via `comparisonSeries` + dms-server's `__ANCHOR__(<expr>)` mechanism,
reading whichever route the page's own route list currently has first — same convention a difference
graph's implicit anchor uses (see "Difference graphs: anchor and sign" above), and no `anchor` field
of its own: reorder `routes[]` to change which one is first instead.

**`measure` may also be `["speed", "travelTime"]` (added 2026-08-12) for a multi-measure box** — a
value+delta column PAIR per measure (`__series`, Speed, % vs Main, Travel Time, % vs Main — 5
columns total), matching the old tool's real combined shape. Only these two measures exist for
Route Compare and they already share the same join, so (unlike Info Box) there's no combination to
reject. `speed`'s own join was corrected 2026-08-12 to `META_JOIN` (year-matched), same fix as
Info Box/AVL Graph's `speed` — see `src/dms/documentation/npmrds-data-sources.md`.

No `resolution`, no `comparisonMode` (a `RouteCompare` graph's delta column already *is* the
%-diff-from-anchor; `comparisonMode: "difference"` is rejected as redundant), no `caption`
(`Spreadsheet` has no `GraphTitle`-equivalent render path, same restriction as Route Map/Info Box).

Live-verified 2026-07-29: a two-route (NB/SB) spec with `speed` and `travelTime` `RouteCompare`
graphs, plus a `travelTime` Info Box graph on the same page (to stress-test the Spreadsheet
disambiguation below). Anchor row rendered exact `0`/neutral; the other row's delta matched
`(value − anchor) / anchor * 100` to the rendered precision for both measures (speed: 24.74 vs. 20.76
mph → **+19.19%**; travelTime: 4.51 vs. 5.37 min → **−16.10%**), the travelTime numbers cross-checked
exactly against the Info Box travelTime section's own values for the same two routes. `--update` and
`--from-page` round-trips both correct, including a forced-drift (`--from-page` after a hand-edited
section title) reconstruction pass that correctly told the `RouteCompare` and `InfoBox` sections apart
from each other and from the page's own Add-a-Route section — see the same Spreadsheet
disambiguation gotcha noted for Info Box above; `RouteCompare` sections carry a `_routeComparePick`
marker (mirrors `_infoBoxPick`/`_routeMapPick`), and `isGraphSectionElement`/the drift-detection and
live-reconstruction branches in `report_build.mjs` now check for either marker before falling back to
"neither, must be Add-a-Route."

**A real, live-caught bug, not theoretical — read before touching `travelTime` expressions again:**
`travelTime`'s raw SQL expression needs `ds.`-qualified columns here (`ds.tmc`,
`ds.travel_time_all_vehicles`), NOT the bare columns `TRAVEL_TIME_EXPR`/`vocabulary.json` currently use.
Round 35 (2026-07-13) originally set `TRAVEL_TIME_EXPR` to the `ds.`-qualified form, verified correct
for every template that has a join (this one, and Route Map's choropleth via
`TRAVEL_TIME_VALUE_EXPR`). The 2026-07-24 vocabulary fix (see
`research/npmrds-reports/reportroutelist-cross-repo-sync.md`) then stripped the `ds.` prefix —
correctly, for *that* fix's own context (AVL Graph's no-join vocabulary path) — but because
`TRAVEL_TIME_EXPR` is one constant shared by both contexts, it silently regressed every with-join
caller too. Bare columns make the delta query fail with a real ClickHouse error ("Aggregate function
avgMapIf(...) is found inside another aggregate function") — restoring `ds.`-qualification fixes it
(confirmed live, values cross-checked against Info Box). **Fixed here by forking a new, dedicated
constant** (`ROUTE_COMPARE_TRAVELTIME_EXPR` in `convert_old_reports.py`) rather than editing the
shared `TRAVEL_TIME_EXPR`/`vocabulary.json` a third time — that would just flip AVL Graph's no-join
path back to broken. **Route Map's travelTime choropleth (`TRAVEL_TIME_VALUE_EXPR`, also with-join,
also derives from `TRAVEL_TIME_EXPR`) does NOT carry this regression — checked and ruled out
2026-07-30** (`planning/todo.md`'s "Check Route Map's travelTime choropleth..." item). Ran the same
bare-column expression, same `table1` LEFT JOIN, same real NY-9D TMCs/dates, two ways: (1) the actual
`--route-map-section --measure travelTime` repro end to end — no error, real quantile breaks baked;
(2) a direct ClickHouse diff of the bare-column expression against a `ds.`-qualified control, straight
via `dbq.py ch` — byte-identical values. Two structural reasons it was never at risk: Route Compare's
"aggregate found inside aggregate" error came specifically from wrapping the bare expression in
dms-server's `__ANCHOR__(...)` delta composition, which the Map choropleth's CH-join tile path doesn't
use at all (`query.columns`+`groupBy`+`join` run directly, no anchor/window wrapping — see
`tile-join-clickhouse-source.md`); and the join predicate is exactly `ds.tmc = table1.tmc`, so an
ambiguous bare `tmc` reference can't diverge in value between the two sides, while
`travel_time_all_vehicles` only exists on the `ds` side at all (no ambiguity possible there either).

### The title block (added 2026-07-27)

**Current shape (2026-11-30):** the lexical title block described below is gone. Every built page
gets the Report Page template's `ReportPageHeader` framework section instead, and `intro` is
written into its description, `display.purpose` (`clonedSection`'s `withSpecIntro` in
`report_build.mjs`), on create and on `--update`. Between the header's arrival and this fix,
`intro` was silently dropped and spec-built pages showed the header's placeholder prompt. The
header renders `purpose` as one paragraph: blank lines in `intro` read as spaces. The history
below is kept as the record.

A client-showable report needs a visible heading and an explanatory paragraph — but
`item.title`/`item.description` on the page itself are never rendered anywhere in `view.jsx`, and
no other existing primitive fits a real paragraph (the one "Header" component in the registry is a
MitigateNY hero banner — bg image, logo, fixed single-line subtitle — wrong shape and wrong look
for a data report). So the build always inserts one generic "lexical" (Rich Text) section as the
first section in the main content column: `title: spec.title` (the section's own generic title
field, the same one every section has) plus a body built from `intro`, split on blank lines into
paragraphs. An author can hand-edit it afterward like any other Rich Text block — no new component,
no new control.

**A real rendering gotcha, not just a design choice:** the read-only `RichtextView` component
requires `element-data.text` to already be a Lexical tree object (`{root:{children:[...]}}}`) — it
checks `text?.root` directly and renders nothing for a bare string. Only the *edit* component
auto-upgrades a plain string (via its own `textToLexicalJSON`, `ui/components/lexical/index.jsx`).
So the builder constructs the tree itself (`textToLexicalTree` in `report_build.mjs`, mirroring
that same node shape) rather than writing plain text — writing a bare string would build a page
that looks fine as a draft (edit mode upgrades it on load) and renders **empty** once published.

Tracked in `_specKeyMap` under the reserved key `title_block`, alongside the per-graph keys, so
`--update` edits it in place instead of duplicating it, and `--from-page` can recover both the
heading and the intro text for drift detection. It's always built, even with no `intro` — every
report gets a visible heading.

### Per-graph captions reuse an already-wired, unexposed field (added 2026-07-27)

Unlike the title block, this needed **no new section** — `display.description` already renders as
a subtitle line under the chart's own title (`GraphComponent.jsx`'s `GraphTitle`), and
`convert_old_reports.py` already writes old reports' captions into exactly this field. It was a
write-path gap, not a render gap: `report_build.mjs` didn't set it, and `graph_new/config.jsx` had
no control for an author to edit it by hand (a `Title` input existed, no `Description`). Both are
now fixed — one line in the compose step (`state.display.description = g.caption`, survives a
later measure-pick change untouched since `applyMeasurePick` never touches `description`), and one
textarea control in the shared `graph_new/config.jsx`.

Route Map sections have no equivalent — Map's view component doesn't render a title/description at
all — so `caption` on a `Map` graph fails the build rather than silently doing nothing.

### `resolution` is per-graph, and that is settled (corrected 2026-08-14)

In the old tool, resolution was a property of the *attached route*
(`GeneralGraphComp.getResolution()` read `activeRouteComponents[0].settings.resolution`). This
section used to predict `graphs[].resolution` would migrate to `routes[]` to match — that never
happened, and having now checked directly where `resolution` is actually consumed, it shouldn't:
`composeMeasureConfig.js`'s `buildXAxisColumn` uses it to build the graph's `xAxis` COLUMN
definition (the GROUP BY / bucketing expression) once for the whole graph, at compose time, before
any route is resolved — every route sharing that graph shares that column shape by construction
(that's what lets them be plotted/compared together at all). This is a fundamentally different
kind of thing than `weekdays`/`startTime`/`endTime` (WHERE-clause filter values, genuinely built
per-route inside `transformReportRoutes` — see "`weekdays`/`startTime`/`endTime` moved to
`graphs[]`" above), which is why THEY moved to a per-route-capable shape (`routeWindows`) and
`resolution` did not: making resolution per-route would mean different routes on one graph
literally querying different column shapes, not just different filters — a materially bigger,
unasked-for change. (Checked concretely once, 2026-08-14: a suspected "Bar Graph Summary needs two
different resolutions on one graph" case turned out, on inspection, to just be a date-filter
difference — still `summary` resolution throughout — not a real counterexample.)

---

## Modes

```bash
node scripts/npmrds-reports/report_build.mjs <spec.json> --summary   # plain-language review; no writes, no Vite boot
node scripts/npmrds-reports/report_build.mjs <spec.json> --dry-run   # compose every graph's state and print it; no writes
node scripts/npmrds-reports/report_build.mjs <spec.json>             # build, draft only
node scripts/npmrds-reports/report_build.mjs <spec.json> --publish   # also create published section copies
```

`--summary` is the review step for an inferred report: it renders the request, every route instance
with its window and weekday mask, and every graph with its mode, arms and `why` — enough to catch a
wrong date window or a mis-assigned arm before anything is written.

`--dry-run`'s **stdout is valid JSON** (the human-facing trailer goes to stderr), so it pipes:

```bash
node scripts/npmrds-reports/report_build.mjs <spec>.json --dry-run 2>/dev/null | jq '.[].key'
```

Throwaway/experimental specs (scratch tests, one-off dev-time probes) live in
`scratchpad/npmrds-sub/report-specs/` — gitignored, ephemeral, never treated as fixtures (see
`feedback_specs_are_ephemeral_not_fixtures` memory; the DB page, not the file, is the source of
truth for anything built from one of these).

**Specs meant to be the durable source of truth for a real page** — currently the 12 Dynamic Report
catalog templates — are the deliberate exception (Ryan's direction, 2026-08-11): those live
git-committed at `scripts/npmrds-reports/dynamic_report_specs/<slug>.json`, one file per template, named
after its page slug. The point of committing them is exactly to stop needing the old DB as an input
for this class of page — `--update` rebuilds the live page from the committed file, so the file (not
a DB row) is what a reviewer reads and what a future edit starts from.

---

## What the build checks, and what it doesn't

Three layers, and only the first two are decided here.

1. **spec → composed state.** Guaranteed by construction (the real `applyMeasurePick`), and
   inspectable with `--dry-run`.
2. **composed state → written row.** The structural checks run on every build: no route instance
   with empty `graphIds`, no graph nothing feeds, and per graph `display.fetchMode: "force"`,
   `comparisonSeries.enabled`, and the `$self`-bound `comparison_series` subscriber — the three keys
   whose absence makes a section render empty rather than error. A build with problems exits `1`.
   **Map graphs** only get the `$self` subscriber check (shared with AVL Graph — RRL discovery is
   element-type-agnostic) — `fetchMode`/`comparisonSeries.enabled` are AVL-Graph DataWrapper
   concepts a Map section doesn't have; it queries per-layer via its own tile/join config instead.
3. **written row → what the page renders.** *Not checked.* Deliberately: failures at this layer are
   platform bugs rather than build bugs — both prerequisites folded into this work
   (`epoch-time-format-bucket-width`, `length-query-calculated-groupby-alias`) had a correct
   composed state and a broken page.

For layer 3, run the probe:

```bash
node scripts/npmrds-reports/report_probe.mjs <slug>                  # published pages
node scripts/npmrds-reports/report_probe.mjs edit/<slug> --auth      # draft-only pages (a page with published='draft'
                                                      # legitimately renders nothing at its public URL)
```

A spec-aware assertion mode (`report_probe.mjs --expect <spec.json>` — asserting each graph fired a
`/graph` request and returned as many series as it has assigned route instances) is **deferred**, not
missing; see the task file for the trigger.

---

## Example

```json
{
  "title": "NY-9D Beacon Signal Study - Travel Time Comparison",
  "slug": "converted_reports/ny9d_beacon_spec_test",
  "request": "City of Beacon wants to document how the actuated signals installed ~March 2025 improved congestion on NY-9D through Beacon. Compare Jan/Feb 2025 (before) against Jan/Feb 2026 (after).",
  "intro": "This report compares travel time on NY-9D through Beacon before and after the actuated signals installed in March 2025.",
  "graphs": [
    { "key": "overview", "title": "Travel Time - all periods",
      "graphType": "LineGraph", "measure": "travelTime", "resolution": "5-minutes",
      "comparisonMode": "plain", "weekdays": { "saturday": false, "sunday": false },
      "caption": "The line graph above overlays both periods. A lower after-trace during peak hours indicates the signals reduced delay.",
      "why": "One overlaid trace per direction and period, so the client can see the peak shape shift." },
    { "key": "nb_diff", "title": "Northbound Travel Time Difference",
      "graphType": "BarGraph", "measure": "travelTime", "resolution": "5-minutes",
      "comparisonMode": "difference", "anchor": "nb_before", "weekdays": { "saturday": false, "sunday": false },
      "why": "Before minus after per bucket. Positive bars mean travel time fell." }
  ],
  "routes": [
    { "id": "nb_before", "route_id": 2195805,
      "name": "NY-9D Northbound (I-84 to Main St) - Jan-Feb 2025",
      "startDate": "2025-01-01", "endDate": "2025-02-28",
      "color": "#D72638",
      "graphs": ["overview", "nb_diff"] },
    { "id": "nb_after", "route_id": 2195805,
      "name": "NY-9D Northbound (I-84 to Main St) - Jan-Feb 2026",
      "startDate": "2026-01-01", "endDate": "2026-02-28",
      "color": "#007F5F",
      "graphs": ["overview", "nb_diff"] }
  ]
}
```

Note both route instances share `route_id: 2195805` — same corridor, different window. That is the
before/after idiom. `weekdays` is set once per graph here (both routes on each graph want the same
Monday–Friday mask) rather than per route — see "`weekdays`/`startTime`/`endTime` moved to
`graphs[]`" above.
