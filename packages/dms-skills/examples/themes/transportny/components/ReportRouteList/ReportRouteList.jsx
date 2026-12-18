import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router';
import { CMSContext, ComponentContext, PageContext } from "../../../../dms/packages/dms/src/patterns/page/context";
import { ThemeContext, getComponentTheme } from '../../../../dms/packages/dms/src/ui/useTheme'
import { convertToUrlParams, parseIfJSON } from "../../../../dms/packages/dms/src/patterns/page/pages/_utils";
import { reportRouteListTheme } from './ReportRouteList.theme';
import { useReportRow } from './useReportRow';
import { useReportEditAccess } from '../ReportPageHeader/useReportEditAccess';
import { useGraphPublish } from './useGraphPublish';
import { useAddGraphSection } from './useAddGraphSection';
import { useDynamicReportRoutes, distinctRouteSlotGroups, routeSlotGroupKey, mergeSlotWithCatalogRow } from './useDynamicReportRoutes';
import { useRouteMileage } from './useRouteMileage';
import { resolveRouteDates, TODAY_ANCHOR_COMP_ID, defaultAnchorDate, routeDisplayLabel } from './relativeDateResolution';
import {
  routesToSlots, slotsToStaticRoutes, catalogFromResolvedRoutes,
  freezeSectionDisplayText, dynamicReportFilters, staticReportFilters,
} from './reportKindConversion';
import { formatDateShort } from './utils';
import RouteRow from './RouteRow';
import RouteTagBrowserModal from '../RouteTagBrowserModal/RouteTagBrowserModal';
import AddGraphModal from '../AddGraphModal/AddGraphModal';

export default function ReportRouteList() {
  const { apiLoad, apiUpdate, updateAttribute, pageState, setActionParam, clearActionParam, item, editPageMode } = useContext(PageContext) || {};
  const { user } = useContext(CMSContext) || {};
  const { state: { join, externalSource } } = useContext(ComponentContext) || {};
  // `editPageMode` (from PageContext) is whichever sections array (`draft_sections` vs
  // `sections`) sibling components are ACTUALLY rendering from right now — that's what
  // useGraphPublish's sectionsKey tracks, and what decides whether an author sees raw
  // Dynamic Report slot placeholders vs a viewer's resolved routes.
  const isEdit = Boolean(editPageMode);
  // Gates every actual mutation (route add/remove/reorder/rename/date-edit, the Dynamic
  // Report switch, +Add Route/Route Slot/Graph) — deliberately keyed on `editPageMode`
  // ALONE, unconditionally, the moment a page opens at /edit/..., with no requirement
  // that this section also be put into its own SectionEdit pencil-click mode first (the
  // report-authoring-ux-overhaul.md item 3 decision, 2026-08-19: this is a deliberate
  // author-empowerment break from DMS's normal per-section view/edit gating, not a bug).
  // Previously also required `Boolean(props.isEdit)` (this section's own pencil open) —
  // that extra gate was added 2026-08-03 to suppress an orphan-cleanup effect that used
  // to strip a route's `graphIds` on every render; that effect was deleted by Design Push
  // #2 (2026-08-06, see useGraphPublish.js) and no code path here fires a mutation from a
  // useEffect anymore, so the extra click stopped protecting anything.
  // ...and on the viewer being allowed to edit THIS page's content: a client user holds `create-page`,
  // which gets them into `/edit/*` on any page, but only their own reports carry the page grant that
  // lets them change one (report-edit-button-owner-gate.md). `isEdit` itself stays tied to
  // `editPageMode` — it also decides which sections array is being rendered.
  const { canEditContent } = useReportEditAccess();
  const canMutate = isEdit && canEditContent;
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const { UI, theme: themeFromContext = {} } = useContext(ThemeContext) || {};
  const { Icon, ColorPicker, Switch, Popup } = UI || {};
  const t = { ...reportRouteListTheme, ...getComponentTheme(themeFromContext, 'reportRouteList') };
  // Also doubles as "this row is in edit mode" (2026-09-04): the combined expand/edit toggle
  // (RouteRow.jsx) opens name+dates editing in place for whichever rows are expanded — no more
  // separate single-flight rename buffer (see gap #7 in report-route-ui-parity-gaps.md). Since
  // 2026-09-05, an explicit Save/Discard commits or reverts each row's own edit buffer; toggling
  // this same state off (Save, Discard, or the header's own Discard shortcut) collapses the row.
  const [expandedRoutes, setExpandedRoutes] = useState({});
  const [isRoutesExpanded, setIsRoutesExpanded] = useState(true);
  // Report settings disclosure (2026-08-19, item 4A) — houses the Dynamic Report switch,
  // collapsed by default. See ReportRouteList.theme.js's settingsDisclosureWrapper comment for why.
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  // Name + date editing (2026-09-05: explicit Save/Discard — see RouteRow.jsx's own doc comment
  // for the full history, including the 2026-08-19/2026-09-04 auto-save designs this replaced) —
  // no parent-owned edit buffer for either field; each RouteRow owns its own local buffer and
  // calls `onUpdateRoute` exactly once, at an explicit Save click. Several rows can still be
  // mid-edit (unsaved) at once. See RouteRow.jsx.
  // Rendering-only — filters which already-added routes are displayed, never the
  // underlying `routes` array that persistence/graph publishing operate on.
  const [searchQuery, setSearchQuery] = useState('');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isAddGraphModalOpen, setIsAddGraphModalOpen] = useState(false);
  // Sub-item 4 (dynamic-reports-authoring-gaps.md): blocking picker shown when an author flips
  // Dynamic Report OFF but the current preview isn't fully resolved (some slot group has no real
  // route picked yet) — see toggleDynamicReport/handleConvertToStaticConfirm below.
  const [isConvertToStaticModalOpen, setIsConvertToStaticModalOpen] = useState(false);
  // Copy/paste a route's date span across routes — `from` is a route_comp_id (survives
  // reordering, unlike index). Design push #2 (2026-08-06) shrunk this to date-span only:
  // weekday mask/time-of-day moved off the route entirely (see useGraphPublish.js).
  const [clipboard, setClipboard] = useState(null);
  // Dynamic Reports authoring gaps sub-item 2 (2026-09-08): which existing route-slot group
  // "+ Add Route Slot" should join, if any — '' means "new distinct route" (today's unchanged
  // default). Reset after every add so reuse is a deliberate per-click choice, not a sticky mode.
  const [newSlotGroupChoice, setNewSlotGroupChoice] = useState('');

  // The route CATALOG binding — read-only, backs the "Add Route" tag-browser modal
  // (see `RouteTagBrowserModal`). Bound via the sectionMenu's "Add Join Source" slot rather
  // than `externalSource` (which is this component's STORAGE binding, see
  // useReportRow): an author picks a join source + view and stops there (never
  // configures join columns), which leaves `isJoinComplete()` false and keeps this
  // from ever being sent to the query engine as a real SQL join (`buildUdaConfig.js`'s
  // per-alias `isJoinComplete` filter) — while still populating full `sourceInfo` the
  // moment the source is picked (`useDataSource.js`'s `onJoinSourceChange`). Read the
  // first (only) join source rather than hardcoding an alias name — there's only ever
  // one for this component, so no ambiguity, and it's robust to whatever alias ends
  // up assigned.
  const routeSourceInfo = Object.values(join?.sources || {})[0]?.sourceInfo;

  // Dynamic Reports: a `page.filters` entry tagged `type: 'routeSlots'` marks this page as a
  // shared, reused report — routes are filled at view time from its URL param, never persisted
  // per-viewer. Absence means a normal report; every dynamic-only branch below gates on
  // `isDynamicReport` so a normal report is completely unaffected. See
  // dynamic-reports-and-route-tags.md item 3.
  const routeSlotFilter = pageState?.filters?.find(f => f.type === 'routeSlots');
  const isDynamicReport = !!routeSlotFilter;
  const routeIds = isDynamicReport
    ? (Array.isArray(routeSlotFilter.values) ? routeSlotFilter.values : [routeSlotFilter.values]).filter(Boolean)
    : [];

  const {
    reportRow,
    routes,
    saving,
    error,
    persistRoutes,
    persistCounts,
    addRoutes,
    removeRoute,
    reorderRoutes,
    updateRoute,
    pasteWindowToRoutes,
  } = useReportRow({ apiLoad, apiUpdate, item, externalSource, isEdit: canMutate, user });

  // `routes` above are this Dynamic Report's persisted SLOT PLACEHOLDERS (route_comp_id/color
  // assigned once at authoring time, no concrete tmc_array/dates yet) — resolve them against
  // the real route ids the viewer's URL supplies. Never persisted; a pure in-memory overlay.
  // Resolves whenever the URL actually supplies route ids — in EDIT mode too, not just view
  // mode (report-authoring-ux-overhaul.md item 7, 2026-08-19): an author previewing
  // `/edit/<slug>?routes=...&asOf=...` sees the same resolved preview a real viewer would,
  // instead of always seeing raw slot placeholders regardless of the URL. A plain
  // `/edit/<slug>` with no `?routes=` still falls through to the raw-slots branch below
  // (`routeIds.length` is 0), so authoring the template itself is unaffected. Confirmed safe:
  // this hook only ever reads via `apiLoad` into local `useState` — no `apiUpdate` anywhere in
  // useDynamicReportRoutes.js, so a preview-only edit-mode visit can't persist anything.
  const { resolvedRoutes, resolvedGroupRoutes } = useDynamicReportRoutes({
    apiLoad,
    routeSourceInfo,
    slots: routes,
    routeIds,
    enabled: isDynamicReport && routeIds.length > 0,
  });
  // Grouped, not raw route count (2026-08-03): several slot rows can share one `route_slot_group`
  // when they're different date/settings VIEWS of the same one real route a viewer picks once (see
  // useDynamicReportRoutes.js) — the required/expected URL id count is the number of DISTINCT
  // groups, not the number of persisted route rows. Falls back to one group per row (identical to
  // `routes.length`) for every Dynamic Report authored before this field existed.
  const routeSlotGroups = distinctRouteSlotGroups(routes);
  const needsRouteSelection = isDynamicReport && !isEdit && routeIds.length !== routeSlotGroups.length;
  // Sub-item 4: whether every distinct group currently has a real, resolved catalog route behind
  // it — `resolvedGroupRoutes` already drops any group whose URL id is missing OR stale/bad (never
  // matched a real catalog row), so comparing its length against `routeSlotGroups.length` catches
  // both cases, not just "is `?routes=` present" (a raw id-count match wouldn't catch a stale id —
  // see that sub-item's own design note). Used by toggleDynamicReport below to decide whether
  // switching to static can proceed directly or needs the blocking picker first.
  const groupsFullyResolved = routeSlotGroups.length > 0 && resolvedGroupRoutes.length === routeSlotGroups.length;

  // Dynamic Reports authoring gaps sub-item 2: options for the "reuse an existing route" select
  // next to "+ Add Route Slot". Positional labels only ("Slot group 2 (3 views)") — at authoring
  // time there's no `?routes=` yet, so no real catalogRouteName has resolved; a group's own slots
  // may still carry the unresolved `%n (%y)` template literal, which would be a confusing label.
  const routeSlotGroupOptions = useMemo(
    () => routeSlotGroups.map((key, idx) => {
      const count = routes.filter((rt) => routeSlotGroupKey(rt) === key).length;
      return { key, label: `Slot group ${idx + 1} (${count} view${count === 1 ? '' : 's'})` };
    }),
    [routeSlotGroups, routes]
  );

  // "Relative dates relative to today" follow-up (dynamic-reports-and-route-tags.md item 3): a
  // route can derive its date from a synthetic "Today (view time)" base exactly like it would
  // derive from any other real route — no changes needed to relativeDateResolution.js's resolver,
  // just one extra entry in the array it resolves (see effectiveRoutes below). `usesTodayAnchor` is
  // checked against the raw (unresolved) `routes`/slots, since dateFormula/derivedFromRoute are
  // authored fields that persist regardless of which real route fills a slot.
  const usesTodayAnchor = routes.some((r) => r.derivedFromRoute === TODAY_ANCHOR_COMP_ID);
  // Dynamic Reports only: a viewer can override "today" via a `type: 'baseDate'` page filter
  // (searchKey 'asOf'), registered alongside `routeSlots` by toggleDynamicReport below — mirrors
  // the routes URL param exactly. A normal report, or an author in edit mode previewing a formula,
  // always sees the real wall-clock date; there's no URL-driven "open" flow to attach an override
  // to outside Dynamic Reports' own entry gate (Ryan's call: fold the override into that gate only,
  // not a persistent always-visible control).
  const baseDateFilter = pageState?.filters?.find(f => f.type === 'baseDate');
  // Same array-or-scalar normalization `routeIds` already applies to `routeSlotFilter.values`
  // above — a URL-bound filter's `values` arrives wrapped in an array (even for a single value),
  // so a bare truthiness check on the array itself would always pass, even when it only contains
  // an empty string (e.g. `['']`, the default before any viewer has picked a date).
  const baseDateRawValues = Array.isArray(baseDateFilter?.values) ? baseDateFilter.values : [baseDateFilter?.values];
  // Resolves in edit mode too (see the `enabled` comment above) — an absent/empty `?asOf=` param
  // (the plain `/edit/<slug>` case) still falls through to `null` here regardless, since
  // `baseDateRawValues.filter(Boolean)[0]` is undefined whenever the param was never set.
  const asOfOverride = isDynamicReport ? (baseDateRawValues.filter(Boolean)[0] || null) : null;
  // defaultAnchorDate() is real wall-clock today MINUS NPMRDS_DATA_LAG_DAYS, not literal today —
  // NPMRDS's own ClickHouse speed table publishes on a ~15-21 day lag (confirmed live 2026-08-10,
  // see relativeDateResolution.js), so a literal-today anchor would silently query a date range
  // with zero real rows. A viewer's explicit `?asOf=` override is never adjusted this way — that's
  // their own deliberate pick, same as picking any other historical date.
  const anchorDateStr = asOfOverride || defaultAnchorDate();
  const todayAnchorEntry = useMemo(
    () => ({ route_comp_id: TODAY_ANCHOR_COMP_ID, name: 'Today (view time)', startDate: anchorDateStr, endDate: anchorDateStr }),
    [anchorDateStr]
  );

  // A viewer sees the resolved real routes (both in this panel and in every self-bound graph);
  // an author always authors against the raw placeholders. Identical to `routes` for every normal
  // (non-dynamic) report.
  //
  // Wrapped through resolveRouteDates (Mechanism B — relativeDate/isRelativeDateBase, see
  // dynamic-reports-and-route-tags.md item 3): a route/slot converted from an old relativeDate
  // comp carries a `dateFormula`/`derivedFromRoute` pair instead of (or alongside, as a frozen
  // conversion-time fallback) a plain literal date — this recomputes it live against whichever
  // sibling entry currently holds that `route_comp_id`, so editing a base route's date (in edit
  // mode, via RouteRow's normal date editor) recomputes every derived row immediately, same
  // "never persist a stale value" architecture as applyDerivedPageVariables. A no-op, identity-
  // stable pass-through for every route/slot without a formula.
  //
  // `todayAnchorEntry` rides along in the SAME array passed to resolveRouteDates so a route
  // deriving from TODAY_ANCHOR_COMP_ID resolves through the exact same lookup-by-route_comp_id
  // path as deriving from any real sibling — then it's filtered back out, since it was never a
  // real persisted route to render as its own row.
  // Same condition as `enabled` above, deliberately NOT bare `isDynamicReport` — a plain
  // `/edit/<slug>` with no `?routes=` must still fall through to the raw, unresolved `routes`
  // (slot placeholders) for authoring, in both edit AND view mode; `resolvedRoutes` is only
  // ever non-empty when the hook itself was enabled (routeIds present), so mirroring that exact
  // condition here (rather than just dropping `!isEdit`) is what keeps that case correct.
  const effectiveRoutes = resolveRouteDates([...((isDynamicReport && routeIds.length > 0) ? resolvedRoutes : routes), todayAnchorEntry])
    .filter((rt) => rt.route_comp_id !== TODAY_ANCHOR_COMP_ID);

  const { mileageByRouteCompId } = useRouteMileage({ apiLoad, routes: effectiveRoutes });

  // `effectiveRoutes` is already the resolveRouteDates()'d array (see its own definition just
  // above) — gap #16's reliability year-resolution reuses it directly rather than re-resolving.
  const { addGraphSection } = useAddGraphSection({ item, apiUpdate, updateAttribute, isEdit: canMutate, allRoutes: effectiveRoutes });

  // Design push #2 (2026-08-06) removed the per-graph assignment CHIPS a route used to show
  // (see RouteRow.jsx) — that's still gone, graph assignment is a QuickControls-owned field on
  // each graph's own state, not a route-side toggle. But `graphs` (the discovered self-bound
  // sibling graphs, already computed here for the publish/broadcast effects below) is exactly
  // the live source of truth for a lighter ask: how many graphs does each route feed, right now
  // — found live 2026-08-07, Ryan: "I don't see the number of graphs each route feeds, it should
  // be in the RRL." `routes[].graphIds` (the old per-route field the Python converter still
  // writes) is NOT used for this — it's write-once at conversion time and never updated when an
  // author reassigns a route via QuickControls' Routes pill (which only ever writes the GRAPH's
  // own `_measurePick.routeIds`), so it goes stale the moment anyone touches Quick Controls.
  const { graphs } = useGraphPublish({
    item,
    isEdit,
    routes: effectiveRoutes,
    pageState,
    setActionParam,
    clearActionParam,
    routeSourceInfo,
  });

  // Item 5 (2026-09-04, npmrds-reports-routes-feedback-triage.md Phase 2): keeps the "All
  // Reports" list page's routes/graphs column (`graph_count`/`counts_label` on `reports_snap_2`)
  // live for a hand-authored report — today those are only ever written once, at spec-build
  // time, by report_build.mjs/the Python converter. `graphs` (from useGraphPublish, just above)
  // is already a LIVE discovery off this page's own sections, so this effect re-fires and
  // catches a graph SECTION being deleted via the normal section-menu too, not just RRL's own
  // Add Graph flow. Uses raw `routes.length` (the authored/slot count), not
  // `effectiveRoutes.length` — for a Dynamic Report the slot count is the meaningful catalog
  // number, matching what a spec-built report's own `routes.length` means; `effectiveRoutes` can
  // be transiently 0 in edit mode before a `?routes=` preview is picked.
  // Gated on `reportRow?.id != null` — never fires before the row exists yet, so this can't
  // race `persistRoutes`'s own `ensuringForRef` create sequence into a duplicate row (see
  // `persistCounts`'s own guard in useReportRow.js).
  const lastPersistedCountsRef = useRef(null);
  useEffect(() => {
    if (!canMutate || !reportRow?.id) return;
    const nextGraphCount = graphs.length;
    const nextCountsLabel = `${routes.length} routes · ${nextGraphCount} graphs`;
    const last = lastPersistedCountsRef.current;
    if (last && last.graphCount === nextGraphCount && last.countsLabel === nextCountsLabel) return;
    if (reportRow.graphCount === nextGraphCount && reportRow.countsLabel === nextCountsLabel) {
      lastPersistedCountsRef.current = { graphCount: nextGraphCount, countsLabel: nextCountsLabel };
      return;
    }
    lastPersistedCountsRef.current = { graphCount: nextGraphCount, countsLabel: nextCountsLabel };
    persistCounts({ graphCount: nextGraphCount, countsLabel: nextCountsLabel });
  }, [canMutate, reportRow?.id, reportRow?.graphCount, reportRow?.countsLabel, routes.length, graphs.length, persistCounts]);

  // Static → dynamic (sub-item 4): converts every currently-added route into a slot, grouping any
  // that already share a real catalog id (a static report can already have 2+ routes sharing one
  // id with different dates — the exact static-side equivalent of `route_slot_group`, per that
  // sub-item's design note), strips the catalog-snapshot fields (CATALOG_SNAPSHOT_FIELDS, reportKindConversion.js —
  // a slot re-resolves those live instead), then immediately previews the SAME real routes via
  // `?routes=` so the switch flip is visually a no-op. Ryan's explicit ask (2026-09-09): switching
  // modes with routes already on the report must not lose or change anything.
  const convertStaticToDynamic = async () => {
    // Slot-ification (grouping rules, catalog-snapshot stripping, the `"%n (%y)"` name reset) now
    // lives in reportKindConversion.js, shared verbatim with ReportPageHeader's "Save as…" so both
    // paths mean the same thing by "dynamic" — see that file for the live bugs behind each rule.
    const slots = routesToSlots(routes);

    await persistRoutes(slots);
    // `item.filters` isn't guaranteed to already be a real array — on a fresh page load (not yet
    // through a local `updateAttribute` round-trip) it can arrive as the raw JSON string the DB
    // stores, same gotcha `getPageVariableRegistry`/`mergeFilters` already defensively handle via
    // `parseIfJSON` for `pageState.filters`. Found live 2026-09-09: `bi_directional`, freshly
    // loaded, threw `(item.filters || []).filter is not a function` here — `item.filters` was a
    // string, not an array. `parseIfJSON` is a safe no-op when it's already a real array/object.
    const nextFilters = dynamicReportFilters(parseIfJSON(item.filters, []));
    updateAttribute?.('', '', { filters: nextFilters });
    await apiUpdate({ data: { id: item.id, filters: nextFilters }, skipNavigate: true });

    // Preview: one real id per DISTINCT GROUP, in group order — NOT one per distinct real id,
    // since two distinct groups can legitimately share the same real id right now (the
    // bi_directional case above). `distinctRouteSlotGroups`/`routeSlotGroupKey` are the same
    // grouping helpers sub-item 2 already established as the canonical "how many distinct
    // groups" source of truth. A blank report (no routes yet) has nothing to preview — leave the
    // URL untouched, matching the original "start from a blank routes list" behavior.
    const groups = distinctRouteSlotGroups(slots);
    const idByGroupKey = new Map();
    routes.forEach((r, i) => {
      const key = routeSlotGroupKey(slots[i]);
      const realId = r.id ?? r.route_id;
      if (realId != null && !idByGroupKey.has(key)) idByGroupKey.set(key, realId);
    });
    const orderedIds = groups.map((key) => idByGroupKey.get(key)).filter((id) => id != null);
    if (orderedIds.length > 0) {
      const params = new URLSearchParams(search);
      params.set('routes', orderedIds.map(String).join('|||'));
      navigate(`${pathname}?${params.toString()}`);
    }
  };

  // Dynamic → static (sub-item 4): builds the new static `routes[]` DIRECTLY from a fully-resolved
  // list — either `effectiveRoutes` (already resolveRouteDates()'d against the current `?routes=`,
  // when `groupsFullyResolved`) or the freshly-picked merge `handleConvertToStaticConfirm` below
  // builds when it wasn't. Already the same `{...slot, ...catalogRow}` shape
  // `useDynamicReportRoutes.js` produces, so this is close to a pass-through: only
  // `catalogRouteName` (a resolution-only field, never part of the real static-route contract) is
  // dropped. Any `dateFormula`/`derivedFromRoute` a slot had carries straight through unchanged —
  // Mechanism B is identical on both sides, so a derived-date relationship stays live and derived,
  // not frozen into a snapshot. `route_slot_group` is left in place too (inert on the static side,
  // same as it already is on old converter-imported rows).
  const convertDynamicToStatic = async (resolvedList) => {
    // A slot's `name` may still carry unresolved `%n`/`%y` tokens (the default `"%n (%y)"` an
    // author never customized) — freeze them into their CURRENTLY-resolved literal text now,
    // since a static route has no live substitution mechanism to fill them in later. Found live
    // 2026-09-09: leaving raw tokens baked into a permanent static name showed as a blank/broken
    // label forever after (the header pill/chart legend read `" (2026)"` — `%n` silently
    // substituted to empty, since `catalogRouteName` no longer exists once static).
    // `slotsToStaticRoutes` (reportKindConversion.js) is a safe no-op for a name with no tokens
    // carries straight through unchanged). Must run BEFORE `catalogRouteName` is dropped below —
    // that's the field `%n` substitutes from.
    const newRoutes = slotsToStaticRoutes(resolvedList);
    await persistRoutes(newRoutes);

    // Freeze any live %n/%y substitution baked into a graph SECTION's own title/caption too —
    // see freezeSectionDisplayText's own doc comment above for the full story (a real bug found
    // live on `bi_directional`, a different data location than routes[] above). Built from the
    // SAME `resolvedList` the route-name freeze just used, in the exact field shape
    // `useGraphPublish.js`'s live broadcast catalog carries — this is a build-time stand-in for
    // that broadcast, not a new catalog shape.
    //
    // DRAFT ONLY, deliberately — found live 2026-09-09: a raw `sections` (published) overwrite is
    // silently a no-op. Every other section edit in this codebase (sectionGroup.jsx's own
    // updateSections(), useAddGraphSection.js) writes `draft_sections` exclusively; published
    // section CONTENT only ever changes through the page's own explicit Publish action, which
    // mints fresh published-row copies (confirmed: report_build.mjs's `--publish` step produces
    // brand-new published ids, not an edit of the existing ones) — not something a generic
    // attribute write can do. This matches how every OTHER edit on this page already behaves:
    // draft changes need an explicit Publish to go live. The `routes[]` freeze above is the
    // one exception, only because `reports_snap_2` has no draft/published split at all.
    const catalog = catalogFromResolvedRoutes(resolvedList);
    const draftResult = freezeSectionDisplayText(item.draft_sections, catalog);

    // See `convertStaticToDynamic`'s identical comment above — `item.filters` may be an
    // unparsed JSON string on a fresh page load. Combined into one apiUpdate with the draft
    // section freeze above (both write to this same page row) rather than two sequential calls.
    const patch = {
      filters: staticReportFilters(parseIfJSON(item.filters, [])),
      ...(draftResult.changed ? { draft_sections: draftResult.sections } : {}),
    };
    updateAttribute?.('', '', patch);
    await apiUpdate({ data: { id: item.id, ...patch }, skipNavigate: true });
    // `?routes=`/`?asOf=` are no longer meaningful once static — strip just those two keys rather
    // than the whole query string, so an unrelated sibling param survives (same raw-
    // `location.search`-patch convention ReportPageHeader.jsx's "Change Routes"/"Viewing as of"
    // controls already use).
    const params = new URLSearchParams(search);
    params.delete('routes');
    params.delete('asOf');
    const nextSearch = params.toString();
    navigate(`${pathname}${nextSearch ? `?${nextSearch}` : ''}`);
  };

  // Fires when an author flips Dynamic Report OFF but the preview isn't fully resolved
  // (`isConvertToStaticModalOpen`'s picker, opened by toggleDynamicReport below) — pre-populated
  // with whatever's already resolved (`resolvedGroupRoutes`), so this only has to fill the
  // still-missing group(s), exactly like the view-mode entry gate's own onConfirm.
  const handleConvertToStaticConfirm = (selectedRoutes) => {
    const rowById = new Map(selectedRoutes.map((r) => [r.id, r]));
    // Groups whose already-resolved id is still selected keep that exact row; every other group
    // (never resolved, resolved to a stale/bad id, or deliberately re-picked) is filled from
    // whichever selected rows aren't already claimed, in selection order — keyed off actual row
    // PRESENCE (rowById) rather than bare id truthiness, so a stale id can't silently claim a slot
    // with no real row behind it.
    const claimedIds = new Set();
    const rowsByGroupIndex = routeSlotGroups.map((_, j) => {
      const priorId = routeIds[j];
      if (priorId != null && rowById.has(priorId)) {
        claimedIds.add(priorId);
        return rowById.get(priorId);
      }
      return null;
    });
    let cursor = 0;
    const leftoverRows = selectedRoutes.filter((r) => !claimedIds.has(r.id));
    const filled = rowsByGroupIndex.map((row) => row || leftoverRows[cursor++] || null);
    if (filled.some((r) => !r)) return; // shouldn't happen — the modal's own requiredCount gate guarantees this
    const groupKeyToRow = new Map(routeSlotGroups.map((key, j) => [key, filled[j]]));
    const resolvedList = resolveRouteDates([
      ...routes.map((slot) => mergeSlotWithCatalogRow(slot, groupKeyToRow.get(routeSlotGroupKey(slot)))).filter(Boolean),
      todayAnchorEntry,
    ]).filter((rt) => rt.route_comp_id !== TODAY_ANCHOR_COMP_ID);
    setIsConvertToStaticModalOpen(false);
    convertDynamicToStatic(resolvedList);
  };

  // Toggling Dynamic Report now runs the real bidirectional conversion (sub-item 4) instead of just
  // adding/removing the `routeSlots`/`baseDate` page-filter registration. Switching ON converts
  // every already-added route into a slot and previews the same routes immediately; switching OFF
  // requires a fully-resolved preview first — if it isn't, this opens the SAME blocking route
  // picker used elsewhere (with an explanatory message) instead of discarding anything (Ryan,
  // 2026-09-09: "switching between the modes... doesn't do anything destructive"). `isDynamicReport`
  // (derived from `pageState.filters`) doesn't change until a conversion actually persists, so the
  // Switch itself stays visually "on" while the picker is open — the desired blocking behavior,
  // with no separate pending/loading state needed.
  const toggleDynamicReport = async (enabled) => {
    if (!canMutate || !apiUpdate || !item?.id) return;
    if (enabled) {
      await convertStaticToDynamic();
      return;
    }
    if (routeSlotGroups.length > 0 && !groupsFullyResolved) {
      setIsConvertToStaticModalOpen(true);
      return;
    }
    await convertDynamicToStatic(effectiveRoutes);
  };

  // "+ Add Route Slot" reuses addRoutes verbatim (already assigns route_comp_id/color/deduped
  // name to an arbitrary object) — a slot isn't a specific route, so there's no catalog to browse.
  // Defaults to the literal template string `"%n (%y)"` (dynamic-reports-authoring-gaps.md item 1)
  // — `resolvedRouteLabel` (relativeDateResolution.js) substitutes `%n`/`%y` for the resolved real
  // route's name/year once the slot resolves at view time; an author who renames it to anything
  // without those tokens gets that literal name back, forever (no separate "is this a placeholder"
  // flag needed — the tokens' presence in the string is the whole signal).
  //
  // Lands collapsed, in view mode (2026-09-08, Ryan's live feedback — REVERSES the 2026-08-19
  // item 4A decision to auto-expand a newly added slot/route into edit mode; see the identical
  // reversal note on handleConfirmAddRoutes below). No more `setExpandedRoutes` call here.
  // `newSlotGroupChoice` (sub-item 2, 2026-09-08): '' reproduces the original behavior byte-for-
  // byte (no `route_slot_group` set — `routeSlotGroupKey` falls back to the new slot's own,
  // always-unique `route_comp_id`, i.e. a distinct group). A real choice threads `route_slot_group`
  // straight through `addRoutes`' passthrough spread — no other mechanism-side change needed, the
  // resolver/converter/spec layer already treat this field as a first-class grouping key.
  const handleAddRouteSlot = () => {
    addRoutes([{ name: '%n (%y)', ...(newSlotGroupChoice ? { route_slot_group: newSlotGroupChoice } : {}) }]);
    setNewSlotGroupChoice('');
  };

  const toggleRoute = (index) => {
    setExpandedRoutes(prev => ({ ...prev, [index]: !prev[index] }));
  };

  // Pairs each visible route with its real index in `effectiveRoutes` — every mutation handler
  // (reorder/rename/remove/toggle-graph) keys off that real index, not the filtered list's
  // position, so filtering never disturbs them. `effectiveRoutes === routes` for every normal
  // report and for a Dynamic Report in edit mode; mutation controls are inert in view mode
  // anyway (RouteRow gates every one of them on `isEdit`), so a Dynamic Report viewer rendering
  // off the resolved array is safe even though its indices don't correspond to the persisted one.
  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return effectiveRoutes
      .map((r, i) => ({ r, i }))
      // Match the label the row SHOWS as well as the stored name: on a Dynamic Report the stored
      // name is a `%n (%y)` template, so searching for the real route's name found nothing.
      .filter(({ r }) => !q || [r.name, routeDisplayLabel(r)].some((n) => (n || '').toLowerCase().includes(q)));
  }, [effectiveRoutes, searchQuery]);

  // Mechanism B (relativeDateResolution.js) authoring support. Eligible "Derive From" bases are
  // every route that isn't itself already derived — single-hop only, matches the resolver's own
  // constraint (a base is never itself derived by construction). RouteRow further excludes the row
  // being edited from this same list (it can't derive from itself). Carries startDate/endDate too
  // so RouteRow can show a live "resolves to" preview without a second lookup. `todayAnchorEntry`
  // is always prepended — "Today (view time)" is an eligible base for any route on any report,
  // Dynamic or not (Ryan's call: available everywhere, not gated to Dynamic Reports).
  const derivableSiblings = useMemo(
    () => [
      todayAnchorEntry,
      ...effectiveRoutes
        .filter((rt) => !rt.dateFormula)
        // `label` is what the author sees (routeDisplayLabel: the real route name when `?routes=`
        // resolved one, else the stored template). It is computed HERE because this slimmed-down
        // entry drops `catalogRouteName`, so RouteRow can't resolve it later.
        .map((rt) => ({ route_comp_id: rt.route_comp_id, name: rt.name, label: routeDisplayLabel(rt), startDate: rt.startDate, endDate: rt.endDate })),
    ],
    [effectiveRoutes, todayAnchorEntry]
  );
  // Per-row "used as a base for: ..." lookup — purely a render-time convenience so an author
  // editing a route can see it has dependents before switching it TO a derived row itself (the
  // eligibility filter above already prevents deriving FROM an already-derived row, but doesn't by
  // itself warn a would-be base about who's relying on it).
  const baseForNamesByCompId = useMemo(() => {
    const map = new Map();
    effectiveRoutes.forEach((rt) => {
      if (!rt.dateFormula || !rt.derivedFromRoute) return;
      const list = map.get(rt.derivedFromRoute) || [];
      list.push(routeDisplayLabel(rt));
      map.set(rt.derivedFromRoute, list);
    });
    return map;
  }, [effectiveRoutes]);

  // Dynamic Reports authoring gaps sub-item 2, extended 2026-09-08 per Ryan's live feedback: the
  // original expand-only text disclosure wasn't legible ("even I don't know what that means") and
  // was invisible while collapsed, so grouping needed an always-visible, glanceable cue instead.
  // Per-row group info — the visual pairing for `route_slot_group` — is now a single map of
  // `{ siblingNames, color }`, built off `effectiveRoutes` (not raw `routes`) so it works
  // identically whether authoring raw slots or previewing a resolved view (`resolveRouteDates` is
  // an identity-stable pass-through for every field it doesn't touch, so `route_slot_group`/
  // `color` survive into `effectiveRoutes` unchanged). `color` is the group's earliest-added
  // member's own identity colour, reused as a shared left-border accent on every member's row
  // (RouteRow.jsx) rather than minting a second, unrelated palette — a group's anchor row's own
  // colour dot and its border always match; every other member's border points back at it. Absent
  // (`undefined`) for any row whose group has only 1 member — no visual noise for the common case.
  const routeGroupInfoByCompId = useMemo(() => {
    const byGroup = new Map();
    effectiveRoutes.forEach((rt) => {
      const key = routeSlotGroupKey(rt);
      const list = byGroup.get(key) || [];
      list.push(rt);
      byGroup.set(key, list);
    });
    const map = new Map();
    byGroup.forEach((members) => {
      if (members.length < 2) return;
      const color = members[0].color;
      members.forEach((m) => {
        map.set(m.route_comp_id, {
          // Each sibling carries its display label, its stored (template) name and its dates:
          // with no `?routes=` every member's label is the same `%n (%y)` template, so the dates
          // are what tells them apart.
          siblings: members.filter((s) => s.route_comp_id !== m.route_comp_id).map((s) => ({
            route_comp_id: s.route_comp_id, label: routeDisplayLabel(s), templateName: s.name, startDate: s.startDate, endDate: s.endDate,
          })),
          color,
        });
      });
    });
    return map;
  }, [effectiveRoutes]);

  // `id` (the row's own DMS id) is the universal identity — every catalog row has one
  // regardless of provenance. `route_id` only ever existed on legacy-imported rows, kept as a
  // fallback purely to still catch dupes among routes added to a report BEFORE this fix shipped
  // (their stored copy predates fetching `id` at all) — never load-bearing for anything added
  // going forward. Never clutter the modal's default/browse views with routes already on this
  // report — re-adding one is still allowed (a different date range is a legitimate use case),
  // just not surfaced as a default suggestion.
  const excludeRouteIds = useMemo(
    () => routes.flatMap((r) => [r.id, r.route_id]).filter((v) => v != null),
    [routes]
  );

  // Lands collapsed, in view mode (2026-09-08, Ryan's live feedback) — REVERSES the 2026-08-19
  // item 4A decision to auto-expand every newly added route into edit mode. Ryan: a newly added
  // route/slot should be added "in view mode," not edit mode. No more `setExpandedRoutes` call
  // here or in `handleAddRouteSlot` above.
  const handleConfirmAddRoutes = async (selectedRoutes) => {
    try {
      await addRoutes(selectedRoutes);
    } catch (e) {
      // addRoutes already records the error in useReportRow's `error` state.
    }
  };

  // Design push #2 (2026-08-06): `routeIds` now rides in `pick` itself (composed straight into
  // the new section's own `display._measurePick` by useAddGraphSection.js/applyMeasurePickToState)
  // instead of a separate post-create route-side write — a graph owns its own route assignment
  // now, RRL's `routes` storage row is never touched by adding a graph at all.
  //
  // report-authoring-ux-overhaul.md Tier 6A's own flagged-not-fixed gap: AddGraphModal's "When"
  // step (`setWeekday`/`applyTodPreset`) only ever writes the dead scalar `pick.weekdays`/
  // `pick.start`/`pick.end` — `useGraphPublish.js`'s `transformReportRoutes` stopped reading those
  // the moment `routeWindows` shipped (2026-08-14), so a graph created with e.g. "AM Peak" selected
  // in the modal silently published as unrestricted/all-day. Fixed here, at the one place a
  // brand-new graph's routes and window both become known at once: build `routeWindows` the exact
  // same shape QuickControls' own "When" pill writes (`applyWindowToAllRoutes`,
  // QuickControls/index.jsx) — one `[{ weekdays, start, end }]` entry per assigned route.
  // Map only, deliberately excluded: AddGraphModal hides its whole "When" step for a Map pick
  // (`pick.graphType !== 'Map'` gate in AddGraphModal.jsx) — `pick.weekdays`/`start`/`end` at
  // confirm time are therefore just whatever was left over from a PRIOR, unrelated shape/measure
  // pick in this same modal session, never a choice the author actually made for this Map. Since
  // routeWindows now generically restricts ANY self-bound section's query (Map's own choropleth
  // join included — confirmed report-authoring-ux-overhaul.md Tier 5L/5M), silently carrying that
  // stale window onto a brand-new Map would invisibly narrow its data with no "When" UI anywhere
  // on Map's own creation step to reveal or fix it. QuickControls' own "When" pill (post-creation)
  // IS offered for Map and is unaffected by this — an author can still restrict a Map's window
  // there, just not at creation time via this modal.
  const handleConfirmAddGraph = async ({ pick, selectedRouteIds }) => {
    const routeIds = selectedRouteIds || [];
    const routeWindows = pick.graphType === 'Map'
      ? undefined
      : Object.fromEntries(routeIds.map((id) => [id, [{ weekdays: pick.weekdays, start: pick.start, end: pick.end }]]));
    await addGraphSection({ ...pick, routeIds, ...(routeWindows ? { routeWindows } : {}) });
  };

  // A Dynamic Report with no (or a mismatched) `?routes=` still needs to show its
  // blocking route-selection gate to a real viewer, or they'd hit a permanently blank
  // page with no way to ever pick routes. Hoisted to a variable rather than inlined
  // twice below: it's needed both in the normal authenticated-author render and in the
  // viewer-only early return just past it.
  const routeSelectionModal = reportRow && needsRouteSelection ? (
    <RouteTagBrowserModal
      open={true}
      setOpen={() => {}}
      dismissible={false}
      apiLoad={apiLoad}
      routeSourceInfo={routeSourceInfo}
      selectionMode="exact"
      requiredCount={routeSlotGroups.length}
      initialSelectedRoutes={resolvedGroupRoutes}
      // Ryan's call: fold the "as of" override into this same blocking gate rather than a
      // persistent always-visible control — only shown when this report actually has a route
      // deriving from the Today anchor, so every Dynamic Report that doesn't use it is unaffected.
      showAsOfDate={usesTodayAnchor}
      asOfDateValue={asOfOverride || anchorDateStr}
      onConfirm={(selectedRoutes, asOfDate) => {
        // Rebuild by GROUP POSITION rather than trusting the modal's Map insertion order —
        // `selectedRoutes` mixes routes pre-populated from the URL (already resolved) with
        // newly-picked ones for whichever group(s) were still missing, and a missing group
        // isn't always the last one. Keep every already-resolved id in its original slot,
        // fill the gaps with the newly-picked ids in the order they were selected.
        const stillNeededIds = selectedRoutes.map((r) => r.id).filter((id) => !routeIds.includes(id));
        let cursor = 0;
        const fullIds = routeSlotGroups.map((_, j) => routeIds[j] ?? stillNeededIds[cursor++]);
        const paramsObj = { [routeSlotFilter.searchKey]: fullIds };
        // `baseDateFilter` may not be registered yet on a report authored before this feature
        // shipped (toggleDynamicReport only adds it going forward) — silently skip the URL param
        // in that case rather than writing an unbound one nothing will ever read.
        // convertToUrlParams silently drops any key whose value isn't itself an array
        // (`!Array.isArray(values)` check, _utils/index.js) — `fullIds` above already satisfies
        // this; a bare scalar date string here would too, and vanish from the URL with no error.
        if (usesTodayAnchor && baseDateFilter) paramsObj[baseDateFilter.searchKey] = [asOfDate || anchorDateStr];
        const params = convertToUrlParams(paramsObj);
        navigate(`${pathname}?${params}`);
      }}
    />
  ) : null;

  // A real viewer (not an author on the page's /edit/... route) never sees this panel
  // at all — mirrors the old tool, whose route sidebar never rendered outside
  // authoring either. Deliberately NOT implemented via the generic `hideInView` section
  // flag: that flag filters the whole section (this component included) out of the tree
  // before it ever mounts, which would also silently swallow `routeSelectionModal` above
  // — confirmed live, 2026-08-05, a Dynamic Report with `hideInView` on and no
  // `?routes=` rendered nothing, forever, with no way to pick routes. Self-hiding here
  // instead keeps that one exception alive; it's also unconditional (no per-report
  // author toggle to forget), which is what was actually wanted.
  if (!isEdit) {
    // Render an invisible marker instead of bare `null` when there's no modal either —
    // sectionGroup.jsx's rail wrapper looks for `.dms-rail-collapsed` via a CSS `:has()`
    // selector to collapse its own width/chrome (see its "collapseRailIfEmpty" comment).
    // A `:has(...:empty)` check was tried first and doesn't work: SectionArrayComp/
    // dataWrapper always emit real wrapper markup (grid + padding divs) around this
    // component regardless of what it returns, so the rail's DOM is never actually
    // `:empty` even when this returns bare `null` — `:has()` finding this explicit,
    // deliberately-rendered marker (at any depth) is what actually works.
    // The marker renders alongside the entry-gate modal too, not only in its place: the
    // modal is portaled to document.body (ui/components/Modal.jsx), so collapsing the rail
    // can't hide it, while omitting the marker left the empty 340px rail showing as a
    // white column behind the open picker.
    return <>{routeSelectionModal}<span className="hidden dms-rail-collapsed" /></>;
  }

  return (
    <div className={t.wrapper}>
      {routeSelectionModal}
      {isConvertToStaticModalOpen && (
        <RouteTagBrowserModal
          open={true}
          setOpen={setIsConvertToStaticModalOpen}
          apiLoad={apiLoad}
          routeSourceInfo={routeSourceInfo}
          selectionMode="exact"
          requiredCount={routeSlotGroups.length}
          initialSelectedRoutes={resolvedGroupRoutes}
          message="Switching to a static report freezes today's picked routes in place — pick a route for every slot below first, or the un-picked ones will be lost."
          onConfirm={handleConvertToStaticConfirm}
        />
      )}
      <div className={t.panelHead}>
        <Icon icon="Road" className={t.panelHeadIcon} />
        <span className={t.title}>Routes</span>
        {reportRow ? <span className={t.routeCount}>{effectiveRoutes.length}</span> : null}
        <button type="button" className={t.panelCollapseBtn} title={isRoutesExpanded ? 'Collapse routes' : 'Expand routes'} onClick={() => setIsRoutesExpanded(!isRoutesExpanded)}>
          <Icon icon={isRoutesExpanded ? "ChevronUp" : "ChevronDown"} />
        </button>
      </div>
      {isRoutesExpanded && (
        <>
          {canMutate && (
            <div className={t.actionsRow}>
              <div className={t.actionsRowButtons}>
                {isDynamicReport ? (
                  <button type="button" className={t.addRouteBtn} onClick={handleAddRouteSlot}>
                    <Icon icon="Plus" className={t.addBtnIcon} /><span className={t.addBtnLabel}>Add Route Slot</span>
                  </button>
                ) : (
                  <>
                    <button type="button" className={t.addRouteBtn} onClick={() => setIsAddModalOpen(true)}>
                      <Icon icon="Plus" className={t.addBtnIcon} /><span className={t.addBtnLabel}>Add Route</span>
                    </button>
                    <RouteTagBrowserModal
                      open={isAddModalOpen}
                      setOpen={setIsAddModalOpen}
                      apiLoad={apiLoad}
                      routeSourceInfo={routeSourceInfo}
                      selectionMode="any"
                      excludeRouteIds={excludeRouteIds}
                      onConfirm={handleConfirmAddRoutes}
                    />
                  </>
                )}
                <button type="button" className={t.addGraphBtn} onClick={() => setIsAddGraphModalOpen(true)}>
                  <Icon icon="Plus" className={t.addGraphBtnIcon} /><span className={t.addBtnLabel}>Add Graph</span>
                </button>
                <AddGraphModal
                  open={isAddGraphModalOpen}
                  setOpen={setIsAddGraphModalOpen}
                  routes={routes}
                  // Gap #16 (2026-08-21): a SEPARATE prop from `routes` on purpose — `routes` (raw)
                  // already drives the checklist's own display and Dynamic-Report placeholder
                  // behavior; reliability's year resolution needs the already-resolveRouteDates()'d
                  // `effectiveRoutes` instead, without changing what the checklist itself shows.
                  allRoutesResolved={effectiveRoutes}
                  onConfirm={handleConfirmAddGraph}
                />
              </div>
              {/* Sub-item 2's group-reuse select, own line (2026-09-08 fix): sharing
                  `actionsRowButtons`' single row with Add Route Slot/Add Graph squeezed both
                  buttons' labels into wrapping, overlapping text in the narrow rail — found live,
                  screenshotted by Ryan. On its own row it can't compete with the buttons for width.
                  Only rendered once a group exists to reuse — the first slot is always new. */}
              {isDynamicReport && routeSlotGroupOptions.length > 0 && (
                <div className={t.addSlotGroupRow}>
                  <span className={t.addSlotGroupLabel}>Add as</span>
                  <select
                    className={t.addSlotGroupSelect}
                    value={newSlotGroupChoice}
                    onChange={(e) => setNewSlotGroupChoice(e.target.value)}
                    title="Reuse an already-added route as another date/settings view, or add a new distinct route"
                  >
                    <option value="">New route</option>
                    {routeSlotGroupOptions.map((g) => (
                      <option key={g.key} value={g.key}>{g.label}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
          {canMutate && (
            <div className={t.settingsDisclosureWrapper}>
              <button type="button" className={t.settingsDisclosureToggle} onClick={() => setIsSettingsOpen((o) => !o)}>
                <Icon icon="Settings" className={t.settingsDisclosureIcon} />
                <span className={t.settingsDisclosureLabel}>Report settings</span>
                <Icon icon={isSettingsOpen ? 'ChevronUp' : 'ChevronDown'} className={t.settingsDisclosureChevron} />
              </button>
              {isSettingsOpen && (
                <div className={t.settingsDisclosureBody}>
                  <div className={t.dynamicToggleWrapper}>
                    <Switch enabled={isDynamicReport} setEnabled={toggleDynamicReport} label="Dynamic Report" size="small" />
                    <span className={t.dynamicToggleLabel}>Dynamic Report</span>
                  </div>
                  <div className={t.settingsDisclosureHint}>
                    Routes are picked by whoever opens the report (via a link), instead of being
                    fixed here — use this for a reusable report template.
                  </div>
                </div>
              )}
            </div>
          )}
          {canMutate && clipboard && (() => {
            // Every route except the copy source and any derived-date route (its dates come
            // from a sibling, not a span it can accept a paste onto).
            const pasteAllTargets = effectiveRoutes
              .map((r, i) => ({ r, i }))
              .filter(({ r }) => r.route_comp_id !== clipboard.from && !r.dateFormula);
            return (
              <div className={t.clipboardStrip}>
                <div className={t.clipboardStripHead}>
                  <Icon icon="Copy" className={t.clipboardStripIcon} />
                  <span className={t.clipboardStripLabel}>date span copied · {clipboard.fromName}</span>
                  <button type="button" className={t.clipboardStripClear} title="Forget the copied date span" onClick={() => setClipboard(null)}>
                    <Icon icon="XMark" />
                  </button>
                </div>
                <div className={t.clipboardStripPreview}>
                  {(formatDateShort(clipboard.start) || formatDateShort(clipboard.end))
                    ? `${formatDateShort(clipboard.start) || '?'} – ${formatDateShort(clipboard.end) || '?'}`
                    : 'No dates set'}
                </div>
                {pasteAllTargets.length > 0 && (
                  <button
                    type="button"
                    className={t.clipboardStripPasteAll}
                    onClick={() => pasteWindowToRoutes(pasteAllTargets.map(({ i }) => i), { startDate: clipboard.start, endDate: clipboard.end })}
                  >
                    <Icon icon="Paste" /> paste into all ({pasteAllTargets.length})
                  </button>
                )}
              </div>
            );
          })()}
          {!reportRow ? (
            <div className={t.skeletonWrapper}>
              <div className={t.skeletonRow} />
              <div className={t.skeletonRow} />
            </div>
          ) : null}
          {reportRow && effectiveRoutes.length > 0 && (
            <div className={t.searchOuterWrapper}>
              <div className={t.searchInnerBox}>
                <Icon icon="Search" className={t.searchIcon} />
                <input
                  type="text"
                  placeholder="Search routes…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="flex-1 min-w-0 bg-transparent font-proxima text-[12.5px] text-slate-700 placeholder:text-slate-400 focus:outline-none"
                />
                {searchQuery ? (
                  <button type="button" className={t.searchClearBtn} title="Clear search" onClick={() => setSearchQuery('')}>
                    <Icon icon="CancelCircle" />
                  </button>
                ) : null}
              </div>
            </div>
          )}
          <div className={t.list}>
            {filteredEntries.map(({ r, i }) => (
              <RouteRow
                key={r.route_comp_id ?? i}
                route={r}
                miles={mileageByRouteCompId.get(r.route_comp_id)}
                theme={t}
                Icon={Icon}
                ColorPicker={ColorPicker}
                Popup={Popup}
                onChangeColor={(c) => updateRoute({ index: i, updates: { color: c } })}
                // Buffer-based (2026-09-05, Save/Discard restructure): Copy reads whatever's
                // CURRENTLY in this row's own edit buffer (not necessarily the persisted `r`,
                // if the author is mid-edit) — RouteRow passes its own local start/end through.
                // Paste hands the clipboard values back for RouteRow to drop into its buffer;
                // it does NOT persist here (that's what the old direct `updateRoute` call did,
                // before this row had a Save/Discard gate of its own).
                onCopyWindow={(start, end) => setClipboard({
                  from: r.route_comp_id,
                  fromName: routeDisplayLabel(r),
                  start,
                  end,
                })}
                onPasteWindow={() => clipboard ? { startDate: clipboard.start, endDate: clipboard.end } : null}
                clipboard={clipboard}
                isEdit={canMutate}
                saving={saving}
                isExpanded={!!expandedRoutes[i]}
                onToggleExpand={() => toggleRoute(i)}
                // Rename's uniqueness check (2026-09-04, replaces the old parent-owned
                // single-flight rename buffer — see RouteRow.jsx's own doc comment and gap #7
                // in report-route-ui-parity-gaps.md) now happens INSIDE RouteRow at Save time,
                // so it just needs the sibling name list, not a callback.
                siblingNames={routes.filter((rt, idx) => idx !== i).map((rt) => rt.name)}
                derivedFromRouteName={r.dateFormula ? (r.derivedFromRoute === TODAY_ANCHOR_COMP_ID ? todayAnchorEntry.name : routeDisplayLabel(effectiveRoutes.find((rt) => rt.route_comp_id === r.derivedFromRoute))) : null}
                baseForNames={baseForNamesByCompId.get(r.route_comp_id) || []}
                groupInfo={routeGroupInfoByCompId.get(r.route_comp_id)}
                derivableSiblings={derivableSiblings}
                // Name + date editing (2026-09-05: explicit Save/Discard, reversing the prior
                // auto-save-on-blur/debounce design — see RouteRow.jsx's own doc comment).
                // RouteRow owns a purely local buffer for both fields and calls this ONE
                // callback exactly once, at an explicit Save click, with a complete, atomic
                // `updates` object — for Derived-mode dates that means `dateFormula`+
                // `derivedFromRoute` together, matching the resolver's own requirement
                // (relativeDateResolution.js only resolves when both are present). Several rows
                // can still be mid-edit (unsaved) at once — each has its own buffer.
                onUpdateRoute={(updates) => updateRoute({ index: i, updates })}
                canMoveUp={i > 0}
                canMoveDown={i < effectiveRoutes.length - 1}
                onReorderUp={() => reorderRoutes(i, 'up')}
                onReorderDown={() => reorderRoutes(i, 'down')}
                onRemove={() => removeRoute(i)}
              />
            ))}
            {reportRow && effectiveRoutes.length === 0 ? (
              <div className={t.empty}>
                {isDynamicReport && !isEdit ? 'Select routes to view this report.' : 'No routes added — add one above.'}
              </div>
            ) : null}
            {reportRow && effectiveRoutes.length > 0 && filteredEntries.length === 0 ? (
              <div className={t.empty}>No routes match “{searchQuery}”.</div>
            ) : null}
          </div>
        </>
      )}
      {error ? <div className={t.error}>{error}</div> : null}
    </div>
  );
}
