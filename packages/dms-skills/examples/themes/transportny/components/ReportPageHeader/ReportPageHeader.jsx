import { useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate, useLocation } from 'react-router';
import { CMSContext, ComponentContext, PageContext } from "../../../../dms/packages/dms/src/patterns/page/context";
import { ThemeContext, getComponentTheme } from '../../../../dms/packages/dms/src/ui/useTheme'
import { MountContext } from '../../../../dms/packages/dms/src/ui/mountContext';
import { resolveMountPath } from '../../../../dms/packages/dms/src/utils/mountPath';
import { publish, updateTitle } from '../../../../dms/packages/dms/src/patterns/page/pages/edit/editFunctions';
import { getUrlSlug } from '../../../../dms/packages/dms/src/patterns/page/pages/_utils';
import { reportPageHeaderTheme } from './ReportPageHeader.theme';
import { ROUTE_CATALOG_PARAM_KEY, ROUTE_SOURCE_INFO_PARAM_KEY } from '../ReportRouteList/useGraphPublish';
import { resolvedRouteLabel, TODAY_ANCHOR_COMP_ID, defaultAnchorDate, resolveRouteDates } from '../ReportRouteList/relativeDateResolution';
import { useReportCatalogRow } from './useReportCatalogRow';
import { useSaveAsReport } from './useSaveAsReport';
import { isReportOwner, reportHeaderActions } from './reportEditAccess';
import { useReportEditAccess } from './useReportEditAccess';
import SaveAsReportModal from './SaveAsReportModal';
import { useDynamicReportRoutes, distinctRouteSlotGroups } from '../ReportRouteList/useDynamicReportRoutes';
import TagsEditor from '../TagsEditor/TagsEditor';
import RouteTagBrowserModal from '../RouteTagBrowserModal/RouteTagBrowserModal';

// The report canvas's page-header card (npmrds-report.html): kicker+meta → h1+purpose
// → action stack. h1 and the published/draft pill read the page's
// own `title`/`published` fields directly (real page data, not duplicated into this
// section's state); everything else (kicker label, meta line, purpose, the
// tag editor) is this component's own authored state, edited
// inline in place, gated on `editPageMode` ALONE — same "no extra click" convention
// ReportRouteList already uses (2026-09-01 correction, Workstream D: an author on
// /edit/... shouldn't have to separately click this section into its own edit mode
// before any of its fields become editable, same reasoning RRL's own comment gives).
export default function ReportPageHeader() {
  const { item, editPageMode, pageState, dataItems, apiLoad, apiUpdate } = useContext(PageContext) || {};
  const { user, app } = useContext(CMSContext) || {};
  const { canEditContent, canEditReport } = useReportEditAccess();
  // Inline tag editor next to Done (routes-reports-users-mesh.md, Workstream D) — reads/writes
  // the SAME `reports_snap_2` row ReportRouteList/useReportRow.js owns `routes` on, via its own
  // small hook (see useReportCatalogRow.js for why this is a separate fetch, not shared state).
  // Also owns syncing `name`/`page_path` on that same row when the title is renamed below.
  const { tags: reportTags, persistTags: persistReportTags, syncTitle: syncCatalogTitle, loaded: reportTagsLoaded } = useReportCatalogRow({ apiLoad, apiUpdate, app, itemId: item?.id });
  const { state, setState } = useContext(ComponentContext) || {};
  const { UI, theme: themeFromContext = {} } = useContext(ThemeContext) || {};
  const { Button, Icon } = UI || {};
  const t = { ...reportPageHeaderTheme, ...getComponentTheme(themeFromContext, 'reportPageHeader') };
  const { baseUrl: mountBaseUrl, siteRootPaths } = useContext(MountContext) || {};
  const navigate = useNavigate();
  const location = useLocation();
  const [shareCopied, setShareCopied] = useState(false);
  const [routesOpen, setRoutesOpen] = useState(true);
  const [isRouteSwapOpen, setIsRouteSwapOpen] = useState(false);
  const [isSaveAsOpen, setIsSaveAsOpen] = useState(false);

  // Inline title editor (h1) — same mechanism as the Bottom toolbar's Filter icon → Page Name
  // field (settingsPane.jsx), reused verbatim via the shared `updateTitle` so title/url_slug
  // change identically either way. Draft state + commit-on-blur (not fired per keystroke) because
  // `updateTitle` both writes the page row AND navigates to the new `/edit/<slug>` URL — unlike
  // this header's other inline fields (kickerLabel/metaLine/purpose), which are local section
  // display state with no navigation side effect.
  const [titleDraft, setTitleDraft] = useState(item?.title ?? '');
  useEffect(() => { setTitleDraft(item?.title ?? ''); }, [item?.id, item?.title]);

  const commitTitle = async () => {
    const trimmed = (titleDraft ?? '').trim();
    if (!trimmed || trimmed === item?.title) {
      setTitleDraft(item?.title ?? '');
      return;
    }
    // Recomputed independently rather than read back off `item.url_slug` after `updateTitle`
    // resolves — `item.url_slug` in this closure is still the OLD value until the ensuing
    // navigation's re-fetch lands. `getUrlSlug` is pure (no side effects), so calling it here
    // with the exact same `newItem` shape `updateTitle` builds internally gives the identical
    // slug it's about to write, with no race.
    const nextSlug = getUrlSlug({ id: item.id, title: trimmed, parent: item?.parent || '' }, dataItems || []);
    await updateTitle(item, dataItems, trimmed, user, apiUpdate, mountBaseUrl, siteRootPaths);
    await syncCatalogTitle(trimmed, `/${nextSlug}`);
  };

  // Same catalog (id/name/colour/TMCs/date-span), same pageState key, RRL already broadcasts for
  // every graph's own QuickControls Routes pill (ROUTE_CATALOG_PARAM_KEY, useGraphPublish.js) —
  // published unconditionally, not gated on edit mode, so it's available here in view mode too.
  // This is the one place a viewer sees the report's routes without opening edit mode at all
  // (RRL itself is edit-mode-only) — see report-route-ui-parity-gaps.md.
  const routeCatalog = useMemo(() => {
    const values = pageState?.filters?.find((f) => f.searchKey === ROUTE_CATALOG_PARAM_KEY && f.type === 'action')?.values;
    return Array.isArray(values) ? values : [];
  }, [pageState?.filters]);

  // Dynamic Reports only (dynamic-reports-authoring-gaps.md sub-item 3): a `type: 'routeSlots'`
  // page filter marks this report as reusable/shared, same test ReportRouteList.jsx's own
  // `isDynamicReport` uses. `routeSourceInfo` is broadcast by RRL alongside the route catalog
  // above (ROUTE_SOURCE_INFO_PARAM_KEY, useGraphPublish.js) — this header has no join source of
  // its own configured, so it reads RRL's instead rather than needing a second binding authored
  // on every report.
  const routeSlotFilter = pageState?.filters?.find((f) => f.type === 'routeSlots');
  const isDynamicReport = !!routeSlotFilter;
  const routeSourceInfoValues = pageState?.filters?.find((f) => f.searchKey === ROUTE_SOURCE_INFO_PARAM_KEY && f.type === 'action')?.values;
  const routeSourceInfo = Array.isArray(routeSourceInfoValues) ? routeSourceInfoValues[0] : routeSourceInfoValues;
  // Pre-population for the route preview-swap modal below — same catalog entries as
  // `routeCatalog`, but with `name` run through `resolvedRouteLabel` first: the modal's own
  // selected-chip display reads `.name` verbatim (it has no other resolution step of its own),
  // so without this an unresolved slot's `%n`/`%y` template shows up literally in the chip
  // ("%n (%y)") instead of the same resolved label the routes disclosure/chart legend already
  // show for the exact same route. `routeCatalog` itself is left untouched — its raw `name`/
  // `dateFormula` fields are still what the routes-disclosure render below calls
  // `resolvedRouteLabel` on directly.
  const swapInitialRoutes = useMemo(
    () => routeCatalog.map((r) => ({ ...r, name: resolvedRouteLabel(r) })),
    [routeCatalog]
  );

  // Grouped by `groupKey` (useDynamicReportRoutes.js's routeSlotGroupKey) — several catalog
  // entries are really just date/settings VIEWS of ONE physical route a viewer picked once
  // (weekly_average's "Current Year"/"1 Year Ago"/"2 Years Ago" all share one group). Each
  // group gets ONE header naming the real route (`baseRouteName`, the resolved catalog row's
  // own name — falls back to the group's first member's own name when that's all there is,
  // e.g. a route this report never resolved through the Dynamic Report catalog at all), with
  // that group's variants as pills underneath — otherwise a multi-route report (bi_directional's
  // separate NB/SB groups) would show every variant's date label with no way to tell which
  // physical road each cluster of pills even belongs to.
  const routeGroups = useMemo(() => {
    const byKey = new Map();
    routeCatalog.forEach((r) => {
      const key = r.groupKey ?? r.route_comp_id;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(r);
    });
    return Array.from(byKey.values());
  }, [routeCatalog]);

  // "Viewing as of" — a persistent, always-available port of the SAME override
  // ReportRouteList's Dynamic Report entry gate already offers (`RouteTagBrowserModal`'s
  // `showAsOfDate`/`asOfDateValue`), which only ever appears once, on a viewer's very first
  // visit before routes resolve. Ryan's ask: give a viewer who's already past that gate (or an
  // author who never saw it) a way to change the date without hand-editing `?asOf=` in the
  // URL. Reuses RRL's own mechanism verbatim rather than inventing a second one — the `baseDate`-
  // typed, `useSearchParams: true` page filter (searchKey 'asOf') RRL's `toggleDynamicReport`
  // registers, and the `TODAY_ANCHOR_COMP_ID`-derived route detection that gates RRL's own
  // control. Only rendered when the report actually has a route deriving from the Today anchor
  // AND the filter is registered (a Dynamic Report authored before this feature shipped never
  // got the filter added — see RRL's own `baseDateFilter` comment) — otherwise there's nothing
  // for it to control.
  const usesTodayAnchor = useMemo(
    () => routeCatalog.some((r) => r.derivedFromRoute === TODAY_ANCHOR_COMP_ID),
    [routeCatalog]
  );
  const baseDateFilter = pageState?.filters?.find((f) => f.type === 'baseDate');
  const baseDateRawValues = Array.isArray(baseDateFilter?.values) ? baseDateFilter.values : [baseDateFilter?.values];
  const asOfOverride = baseDateRawValues.filter(Boolean)[0] || null;
  // The no-override default is real wall-clock today MINUS NPMRDS_DATA_LAG_DAYS (see
  // relativeDateResolution.js), not literal today — NPMRDS's own ClickHouse table publishes on
  // a ~15-21 day lag, so "today" would silently resolve to a date with no data yet. Named/shown
  // as "latest available" everywhere in this control (not "today") so a viewer resetting the
  // override isn't misled about what date they're actually getting back (Ryan, 2026-09-03).
  const latestAvailableDate = defaultAnchorDate();
  const anchorDateStr = asOfOverride || latestAvailableDate;

  // Same `navigate`-with-updated-search-params approach RRL's entry gate uses (view.jsx/edit/
  // index.jsx's `updatePageStateFiltersOnSearchParamChange` re-derives `pageState.filters` from
  // whatever lands in the URL on the next render) — but built off the raw `location.search`
  // string rather than reconstructing every `useSearchParams` filter's own value shape, so a
  // sibling param this component knows nothing about (`routes`, already `|||`-delimited) is
  // preserved byte-for-byte instead of needing to be re-derived here too.
  const handleAsOfChange = (nextDate) => {
    if (!baseDateFilter) return;
    const params = new URLSearchParams(location.search);
    if (nextDate) {
      params.set(baseDateFilter.searchKey, nextDate);
    } else {
      params.delete(baseDateFilter.searchKey);
    }
    const search = params.toString();
    navigate(`${location.pathname}${search ? `?${search}` : ''}`);
  };

  // Route preview-swap (dynamic-reports-authoring-gaps.md sub-item 3): reopens
  // RouteTagBrowserModal, pre-populated with whatever's currently resolved (`routeCatalog`,
  // deduped by the modal's own `id`-keyed selection Map), and on a fresh confirm rewrites
  // `?routes=` — same raw-`location.search` patch approach as `handleAsOfChange` just above, so a
  // sibling `?asOf=` (if present) survives untouched. Purely a URL/view-time swap: never touches
  // the page's own persisted `routes[]` slot array, no RRL/`persistRoutes` involvement.
  const handleRouteSwapConfirm = (selectedRoutes) => {
    if (!routeSlotFilter) return;
    const ids = selectedRoutes.map((r) => r.id).filter((id) => id != null);
    const params = new URLSearchParams(location.search);
    if (ids.length) {
      params.set(routeSlotFilter.searchKey, ids.join('|||'));
    } else {
      params.delete(routeSlotFilter.searchKey);
    }
    const search = params.toString();
    navigate(`${location.pathname}${search ? `?${search}` : ''}`);
  };

  // Backlink to the reports landing page (Ryan, 2026-09-03: no way to navigate back to the
  // reports list from an individual report page). Site-absolute authored path, resolved
  // against the current mount (resolveMountPath) — bare `/reports`, since this just needs to land
  // on the landing page, not a specific band on it.
  const reportsHomeHref = resolveMountPath('/reports', mountBaseUrl, siteRootPaths);

  // ── "Save as…" (report-save-as-copy.md) ────────────────────────────────────────────────
  // Duplicates this report into a new sibling page, optionally converting it between static and
  // dynamic on the way. Offered in BOTH view and edit mode: the highest-value case is a viewer
  // who wants their own copy of someone else's report, which never involves entering edit mode.
  // Gated on a signed-in user — the copy's ownership `user:` tag needs a real id.
  const { loadSource, source: saveAsSource, loadingSource, saveAs, saving: saveAsSaving, error: saveAsError } =
    useSaveAsReport({ item, dataItems, apiLoad, apiUpdate, user, app, mountBaseUrl, siteRootPaths, isDynamicReport });

  // Converting a Dynamic Report COPY to static needs the same fully-resolved route objects RRL's
  // own in-place conversion uses (`effectiveRoutes`) — NOT the broadcast `routeCatalog` above,
  // which is deliberately a lossy subset (no `route_slot_group`, `description`, `metadata`,
  // conflation fields…) and would quietly degrade every route it froze. So the resolution is
  // reproduced here from the same inputs RRL feeds it: the report's stored slots (from this
  // header's own catalog fetch), the `?routes=` ids, and RRL's broadcast `routeSourceInfo`.
  // Only fetches while the dialog is actually open.
  const saveAsRouteIds = useMemo(() => (
    isDynamicReport
      ? (Array.isArray(routeSlotFilter.values) ? routeSlotFilter.values : [routeSlotFilter.values]).filter(Boolean)
      : []
  ), [isDynamicReport, routeSlotFilter]);

  const { resolvedRoutes: saveAsResolvedRoutes, resolvedGroupRoutes: saveAsResolvedGroups } = useDynamicReportRoutes({
    apiLoad,
    routeSourceInfo,
    slots: saveAsSource?.routes || [],
    routeIds: saveAsRouteIds,
    enabled: isSaveAsOpen && isDynamicReport && Boolean(saveAsSource),
  });

  // Identical shape to RRL's `effectiveRoutes` (the Today anchor is joined in so a derived route's
  // blank dates resolve, then dropped again — it's a resolution helper, never a real route).
  const saveAsEffectiveRoutes = useMemo(() => (
    resolveRouteDates([
      ...saveAsResolvedRoutes,
      { route_comp_id: TODAY_ANCHOR_COMP_ID, name: 'Today (view time)', startDate: anchorDateStr, endDate: anchorDateStr },
    ]).filter((rt) => rt.route_comp_id !== TODAY_ANCHOR_COMP_ID)
  ), [saveAsResolvedRoutes, anchorDateStr]);

  // Same test RRL's own `groupsFullyResolved` uses — every distinct slot group has a real catalog
  // route behind it, which also catches a stale `?routes=` id that never matched a row (a raw
  // id-count check wouldn't). A viewer can't reach this dialog with unresolved routes at all (the
  // entry gate blocks the page first); an author in edit mode can, and gets the Static option
  // disabled rather than a second blocking picker.
  const canConvertToStatic = useMemo(() => {
    if (!isDynamicReport) return true;
    const groups = distinctRouteSlotGroups(saveAsSource?.routes || []);
    return groups.length > 0 && saveAsResolvedGroups.length === groups.length;
  }, [isDynamicReport, saveAsSource, saveAsResolvedGroups]);

  const saveAsSiblings = useMemo(
    () => (dataItems || []).filter((d) => (d.parent || null) === (item?.parent || null)),
    [dataItems, item?.parent]
  );

  const openSaveAs = () => { setIsSaveAsOpen(true); loadSource(); };

  const handleSaveAsConfirm = async ({ title, kind }) => {
    const result = await saveAs({ title, kind, editMode: Boolean(editPageMode), resolvedRoutes: saveAsEffectiveRoutes });
    if (!result) return; // error surfaced in the dialog; keep it open so the input isn't lost
    setIsSaveAsOpen(false);
    navigate(result.path);
  };

  // Inline fields and tags unlock only for someone who may edit this page's content — reaching
  // `/edit/*` isn't enough: a client user holds `create-page`, which gets them into the editor on any
  // page, but only their own reports carry the page grant that lets them change one.
  const canEdit = Boolean(editPageMode) && canEditContent;
  const d = state?.display || {};

  const set = (key, value) => setState?.(draft => {
    if (!draft.display) draft.display = {};
    draft.display[key] = value;
  });

  // item.published is a draft-status flag, not literally "published"/"" as the name
  // suggests: 'draft' means pending unpublished changes (set at page creation, and by
  // any edit that flips has_changes); '' means clean — set by publish() AND
  // discardChanges() in editFunctions.jsx. Matches the existing `hasChanges` idiom used
  // elsewhere in the app (editPane/index.jsx, pagesPane.jsx): `published === 'draft'`.
  const isPublished = item?.published !== 'draft';
  const editPath = item?.url_slug ? `/edit/${item.url_slug}` : null;
  const publicPath = item?.url_slug ? `/${item.url_slug}` : null;

  // Edit is offered only on the viewer's OWN report (its `user:` tag) and only when opening the editor
  // would actually let them edit it; everyone else gets "Make a copy" as the big button
  // (report-edit-button-owner-gate.md). Showing Edit on a curated template, or to a view-only client
  // user, navigated them into `/edit/*` and the route guard bounced them to the home page.
  const actions = reportHeaderActions({
    editPageMode: Boolean(editPageMode),
    tagsLoaded: reportTagsLoaded,
    isOwner: isReportOwner(reportTags, user),
    canEdit: canEditReport,
    hasUser: Boolean(user?.id),
  });

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 1800);
    } catch (e) {
      // clipboard access denied (permissions/non-secure context) — nothing to recover into
    }
  };

  // Leaving edit mode also publishes — an author closing out a report shouldn't need a
  // separate manual Publish click first (report-authoring-ux-overhaul.md item 8). Only on the
  // click that LEAVES edit mode (editPageMode true → false); entering edit mode is a plain
  // navigate, same as before.
  const handleEditToggle = async () => {
    // Carry the current query string (route_ids, dates, any `useSearchParams` filter) across
    // the Edit/Done toggle — both view.jsx and edit/index.jsx re-derive pageState.filters from
    // the URL on mount (updatePageStateFiltersOnSearchParamChange), so dropping it here would
    // reset the viewer's routes/date-range picks the moment they entered or left edit mode.
    const search = location.search || '';
    // editPath/publicPath are site-absolute (`/edit/<slug>`, `/<slug>`) — resolve against the
    // current mount's baseUrl (e.g. /npmrds) the same way ReportPickerModal/Card/TableCell/
    // ButtonNode do, so Edit/Done stay on the mount the report was opened from.
    if (editPageMode) {
      // Someone who can't edit this page (a client user who opened a template's editor) leaves without
      // publishing — Done must not push another author's pending draft live on their behalf.
      if (canEditContent) await publish(user, item, apiUpdate);
      navigate(resolveMountPath(`${publicPath}${search}`, mountBaseUrl, siteRootPaths));
    } else {
      navigate(resolveMountPath(`${editPath}${search}`, mountBaseUrl, siteRootPaths));
    }
  };

  return (
    <div className={t.wrapper}>
      <a
        href={reportsHomeHref}
        className={t.backLink}
        onClick={(e) => { e.preventDefault(); navigate(reportsHomeHref); }}
      >
        <Icon icon="ArrowLeft" className={t.backIcon} />
        All reports
      </a>

      <div className={t.kickerRow}>
        {canEdit ? (
          <input
            className={`${t.kickerLabel} ${t.inlineInput}`}
            value={d.kickerLabel ?? ''}
            placeholder="kicker label"
            onChange={e => set('kickerLabel', e.target.value)}
          />
        ) : d.kickerLabel ? (
          <span className={t.kickerLabel}>{d.kickerLabel}</span>
        ) : null}
        <span className={t.kickerRule} />
        {canEdit ? (
          <input
            className={`${t.kickerMeta} ${t.inlineInput} flex-1 min-w-[200px]`}
            value={d.metaLine ?? ''}
            placeholder="region · county · agency"
            onChange={e => set('metaLine', e.target.value)}
          />
        ) : d.metaLine ? (
          <span className={t.kickerMeta}>{d.metaLine}</span>
        ) : null}
        {item?.published !== undefined ? (
          isPublished ? (
            <span className={t.statusPillPublished}><span className={t.statusDotPublished} />published</span>
          ) : (
            <span className={t.statusPillDraft}><span className={t.statusDotDraft} />draft</span>
          )
        ) : null}
      </div>

      <div className={t.titleRow}>
        <div className={t.titleCol}>
          {canEdit ? (
            <input
              className={`${t.h1} ${t.inlineInput} w-full`}
              value={titleDraft}
              placeholder="Report title"
              onChange={e => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={e => {
                if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
                if (e.key === 'Escape') { setTitleDraft(item?.title ?? ''); e.currentTarget.blur(); }
              }}
            />
          ) : (
            <h1 className={t.h1}>{item?.title}<span className={t.h1Dot}>.</span></h1>
          )}
          {canEdit ? (
            <textarea
              className={`${t.purpose} ${t.inlineTextarea}`}
              rows={2}
              value={d.purpose ?? ''}
              placeholder="What this report answers, in one or two sentences."
              onChange={e => set('purpose', e.target.value)}
            />
          ) : d.purpose ? (
            <p className={`${t.purpose} ${t.purposeView}`}>{d.purpose}</p>
          ) : null}
        </div>

        <div className={t.actionCol}>
          <div className={t.actionRow}>
            {Button ? (
              <Button activeStyle="compact" onClick={handleShare}>
                <Icon icon="LinkSquare" className={t.actionIcon} /><span className={t.actionLabel}>{shareCopied ? 'Copied' : 'Share'}</span>
              </Button>
            ) : null}
            {/* View mode only: in edit mode the printout picks up every edit-only control
                (inline inputs, section menus, RRL), which nobody wants on paper. */}
            {Button && !editPageMode ? (
              <Button activeStyle="compact" onClick={() => window.print()}>
                <Icon icon="Printer" className={t.actionIcon} /><span className={t.actionLabel}>Print</span>
              </Button>
            ) : null}
            {/* "Save as" is a CONTRASTIVE label — it only means anything next to a plain "Save".
                In edit mode there is one (Done, which publishes), so it reads correctly. A viewer
                has no save at all, so "Save as" names a contrast that isn't on screen; they get
                the literal action instead. Same dialog either way. */}
            {Button && actions.secondaryCopy ? (
              <Button activeStyle="compact" onClick={openSaveAs}>
                <Icon icon="Copy" className={t.actionIcon} />
                <span className={t.actionLabel}>{editPageMode ? 'Save as' : 'Make a copy'}</span>
              </Button>
            ) : null}
            {Button && actions.primary === 'copy' ? (
              <Button activeStyle="default" onClick={openSaveAs}>
                <Icon icon="Copy" /><span className={t.actionLabel}>Make a copy</span>
              </Button>
            ) : null}
            {Button && editPath && publicPath && (actions.primary === 'edit' || actions.primary === 'done') ? (
              <Button activeStyle="default" onClick={handleEditToggle}>
                <Icon icon="PencilEditSquare" /><span className={t.actionLabel}>{editPageMode ? 'Done' : 'Edit'}</span>
              </Button>
            ) : null}
          </div>
          {canEdit ? (
            <div className={t.tagsRow}>
              <TagsEditor tags={reportTags} onChange={persistReportTags} user={user} Icon={Icon} theme={t} inline />
            </div>
          ) : null}
        </div>
      </div>

      {usesTodayAnchor && baseDateFilter ? (
        <div className={t.asOfRow}>
          <label className={t.asOfLabel} htmlFor="report-page-header-as-of-date">Viewing as of</label>
          <input
            id="report-page-header-as-of-date"
            type="date"
            className={t.asOfInput}
            value={anchorDateStr}
            onChange={(e) => handleAsOfChange(e.target.value)}
          />
          {asOfOverride && asOfOverride !== latestAvailableDate ? (
            <button
              type="button"
              className={t.asOfReset}
              title={`Data isn't published in real time — the latest available date is ${latestAvailableDate}.`}
              onClick={() => handleAsOfChange(null)}
            >
              Use latest available ({latestAvailableDate})
            </button>
          ) : (
            <span className={t.asOfHint}>latest available</span>
          )}
        </div>
      ) : null}

      {routeGroups.length > 0 ? (
        <div className={t.routesWrapper}>
          <div className={t.routesToggleRow}>
            <button type="button" className={t.routesToggle} onClick={() => setRoutesOpen((open) => !open)}>
              <Icon icon={routesOpen ? 'ChevronDown' : 'ChevronRight'} className={t.routesToggleIcon} />
              <span>{routeGroups.length} route{routeGroups.length === 1 ? '' : 's'} in this report</span>
            </button>
            {isDynamicReport ? (
              <button
                type="button"
                className={t.changeRoutesBtn}
                disabled={!routeSourceInfo}
                title={routeSourceInfo ? undefined : 'Route catalog still loading…'}
                onClick={() => setIsRouteSwapOpen(true)}
              >
                <Icon icon="RefreshCw" className={t.changeRoutesIcon} />
                Change routes
              </button>
            ) : null}
          </div>
          {routesOpen ? (
            <div className={t.routesGroupList}>
              {routeGroups.map((group) => {
                // A header only earns its keep when it says something the pill(s) below it
                // don't already say — a lone, non-relative route (the ordinary single-route
                // report, no Dynamic Report catalog resolution) would otherwise show its own
                // name twice.
                const baseName = group.find((r) => r.baseRouteName)?.baseRouteName || null;
                const showGroupName = baseName || group.length > 1;
                return (
                  <div key={group[0].groupKey ?? group[0].route_comp_id} className={t.routeGroup}>
                    {showGroupName ? <div className={t.routeGroupName}>{baseName || group[0].name}</div> : null}
                    <div className={t.routesList}>
                      {group.map((r) => (
                        <span key={r.route_comp_id} className={t.routePill}>
                          <span className={t.routeDot} style={{ backgroundColor: r.color || '#94a3b8' }} />
                          {resolvedRouteLabel(r)}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      <SaveAsReportModal
        open={isSaveAsOpen}
        onClose={() => setIsSaveAsOpen(false)}
        onConfirm={handleSaveAsConfirm}
        sourceTitle={item?.title}
        siblings={saveAsSiblings}
        isDynamicReport={isDynamicReport}
        sourceTags={saveAsSource?.tags}
        user={user}
        saving={saveAsSaving}
        error={saveAsError}
        loadingSource={loadingSource}
        canConvertToStatic={canConvertToStatic}
      />

      {isDynamicReport ? (
        <RouteTagBrowserModal
          open={isRouteSwapOpen}
          setOpen={setIsRouteSwapOpen}
          apiLoad={apiLoad}
          routeSourceInfo={routeSourceInfo}
          selectionMode="exact"
          requiredCount={routeGroups.length}
          initialSelectedRoutes={swapInitialRoutes}
          onConfirm={handleRouteSwapConfirm}
        />
      ) : null}
    </div>
  );
}
