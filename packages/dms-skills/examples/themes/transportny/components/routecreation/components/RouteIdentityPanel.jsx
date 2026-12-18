import React from "react";
import { ThemeContext, getComponentTheme } from "../../../../../dms/packages/dms/src/ui/useTheme";
import { damaMapTheme } from "../../../../../plugins/mapeditor/section/map.theme";
import { routecreationTheme } from "../routecreation.theme";
import TagsEditor from "../../TagsEditor/TagsEditor";

// Panel 1 · THE ROUTE (top-left), from npmrds-route-creation.html
// (routes-reports-users-mesh.md, Workstream E). The port previously showed a route's name only
// inside the save modal, so someone who arrived on ?route_id=... couldn't see what they were
// editing - this panel reads state comp.jsx already resolves (modalState, tmc_array, tmcData,
// the routeIdFilterValue-derived "editing" flag) and adds no new data fetch of its own. Themed
// via the same mapeditor.damaMap.layerLibrary panel shell + routecreation.theme.js RouteEditor uses.
export const RouteIdentityPanel = ({
  name,
  tags,
  onTagsChange,
  user,
  tmcCount,
  totalMiles,
  routeId,
  isEditingRoute,
  networkYear,
  showNewRoute,
  onNewRoute,
  onOpenRoute,
  lastSavedName,
}) => {
  const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {};
  const t = { ...routecreationTheme, ...getComponentTheme(themeFromContext, "routecreation") };
  const mapT = {
    ...damaMapTheme.layerLibrary,
    ...getComponentTheme(themeFromContext, "mapeditor.damaMap.layerLibrary"),
  };
  const displayName = name || (isEditingRoute ? `Route ${routeId}` : "New route (unsaved)");

  return (
    <div className={`${t.posTopLeft} ${mapT.panel}`}>
      <div className={mapT.panelInner}>
        <div className={mapT.header}>
          <svg className="size-4 text-zinc-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M4 20 8 4m12 16L16 4M12 5v2m0 4v2m0 4v2" />
          </svg>
          <span className={mapT.headerTitle}>Route</span>
          {isEditingRoute && <span className={t.identityEditingBadge}>editing</span>}
          {showNewRoute && (
            <button type="button" className={t.identityNewBtn} onClick={onNewRoute} title="Start a new route on this page">
              New route
            </button>
          )}
        </div>
        <div className={`${mapT.body} ${t.identityBody}`}>
          <div>
            <div className="flex items-center gap-2">
              <span className={t.identityDot} />
              <span className={t.identityName} title={displayName}>{displayName}</span>
            </div>
            <div className={t.identityMeta}>
              {tmcCount} tmc · {totalMiles.toFixed(2)} mi{isEditingRoute ? ` · route ${routeId}` : ""}
            </div>
            {lastSavedName && <div className={t.identitySavedNote}>Saved “{lastSavedName}”. Draw the next route.</div>}
          </div>
          <TagsEditor tags={tags} onChange={onTagsChange} user={user} theme={t} />
          {/* Network vintage - a static chip, not a select. Phase 3 (routecreation-marker-
              placement-autorouting.md) is blocked on re-verifying which years the routing
              service actually matches - a live test found only 2020-2022 resolving. */}
          <div className={t.vintageBlock}>
            <div className={t.vintageLabel}>Network vintage</div>
            <div className={t.vintageChip}>
              <span className={t.vintageYear}>{networkYear}</span>
              <span
                className={t.vintagePinned}
                title="A year selector is Phase 3 and is blocked on re-verifying which years the routing service can actually match - only 2020-2022 resolved in a direct test."
              >
                pinned
              </span>
            </div>
          </div>
          {/* Replaces an "All routes" link to /reports#routes, a band reports page rev 3 removed
              (2026-09-02) — it landed on a page with no routes on it. Opens the route picker in
              comp.jsx instead (route-picker-outside-reports.md). */}
          <button type="button" className={t.openRouteBtn} onClick={onOpenRoute}>
            <svg className={t.openRouteIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="m21 21-5.2-5.2M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15Z" />
            </svg>
            Open a route…
          </button>
        </div>
      </div>
    </div>
  );
};
