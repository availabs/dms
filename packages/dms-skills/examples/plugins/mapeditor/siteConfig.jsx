import React from "react"
import { useLocation } from "react-router"

import { falcorGraph, FalcorProvider } from "@availabs/avl-falcor"

import { UI } from "~/dms/packages/dms/src"
import { ThemeContext } from "~/dms/packages/dms/src"
import { getPatternTheme } from "~/dms/packages/dms/src"
import { MapEditorContext } from "./context"

import { initializePatternFormat } from "~/dms/packages/dms/src"
import { getInstance } from "~/dms/packages/dms/src"
import { dataItemsNav } from "~/dms/packages/dms/src"

import MapEditorFormat from "./mapeditor.format"

import { lazyComponent } from "~/dms/packages/dms/src"

// Code-split: the editor + viewer (and maplibre with them) load only when a
// mapeditor route renders. See planning/tasks/completed/bundle-split-initial-graph.md.
const MapEditor = lazyComponent('mapeditor/MapEditor', () => import("./MapEditor"))
const MapViewer = lazyComponent('mapeditor/MapViewer', () => import("./MapEditor/MapViewer"))
// the Maps List draws no map, so it doesn't pull maplibre in
const MapsList = lazyComponent('mapeditor/MapsList', () => import("./MapEditor/MapsList"))

const mapeditorConfig = ({
	app, type: patternType,
	siteType,
	baseUrl,
	pattern,
	authPermissions,
	adminAuthPermissions,
  API_HOST,
  DAMA_HOST,
  pgEnv,
  useFalcor,
  themes = {},
  ssrCollect,
	...rest
}) => {
  baseUrl = baseUrl === '/' ? '' : baseUrl;

  const patternInstance = getInstance(patternType) || patternType;
  const format = initializePatternFormat(MapEditorFormat, app, patternInstance);
  const childType = format.type; // e.g. "map_editor_test|symbology"

  const theme = getPatternTheme(themes, pattern, ssrCollect);

	return {
		siteType,
		format,
		baseUrl,
  	API_HOST,
		children: [
			{ action: "list",
				path: "/*",
				authPermissions,
				// Outer route is a context wrapper only — it doesn't render
				// symbology data itself. Restrict its data fetch to just
				// `name` so the dms-format loader doesn't pull all 247
				// symbologies' full `data` JSONB (~5MB total) on every page.
				// The inner `edit/view` routes load full data by id.
				filter: {
					attributes: ["name"]
				},
				type: function MapEditorPatternRoute({ user, params, children }) {

					const { falcor, falcorCache } = useFalcor();

					const mapeditorContextValue = React.useMemo(() => {
						return {
							app,
							type: childType,
							patternType,
							siteType,
							baseUrl,
							user,
							pgEnv,
							falcor,
							falcorCache,
							useFalcor,
							params,
							// the pattern's grants: a map's own grants spread over them decide who may view or
							// edit it (MapEditor/access.js, the format's `symbology` rule); the pattern's dmsEnv
							// holds the maps' thumbnail files
							authPermissions,
							// the site row's grants: a holder of site `*` may do anything (the rule's escape)
							siteAuthPermissions: adminAuthPermissions,
							dmsEnvId: pattern?.dmsEnvId,
							API_HOST,
							// the Maps List: the pattern row (its hidden categories live on it, task D4)
							patternId: pattern?.id,
							filteredCategories: pattern?.filtered_categories
						}
					}, [app, childType, patternType, siteType, baseUrl, user,
							params, falcor, falcorCache, pgEnv, authPermissions, adminAuthPermissions, pattern?.dmsEnvId, API_HOST,
							pattern?.id, pattern?.filtered_categories
					]);

					// The site Layout (top / side nav as the pattern's theme sets them), once around every route
					// of the pattern so it stays mounted between the list, the editor and the view. Like the
					// datasets pages: the side nav's items are the pattern theme's secondary nav, authored
					// site-absolute, so they're resolved against the mount's navPrefix, not this pattern's baseUrl.
					const menuItemsSecondNav = React.useMemo(
						() => dataItemsNav(theme?.navOptions?.secondaryNav?.navItems || [], pattern?.navPrefix || '', false),
						[theme?.navOptions?.secondaryNav?.navItems, pattern?.navPrefix]
					);

					// An embedded Map View (`view/:id?embed=1`, the share popover's snippet) is the map alone:
					// no site Layout around it (task mapeditor-map-view-and-maps-list-pages.md, D2).
					const { search } = useLocation();
					const embed = new URLSearchParams(search).get('embed') === '1';

					return (
						<MapEditorContext.Provider value={ mapeditorContextValue }>
							<ThemeContext.Provider value={{ theme, UI }}>
								{ embed ? children : (
									<UI.Layout navItems={[]} secondNav={menuItemsSecondNav}>
										{ children }
									</UI.Layout>
								)}
							</ThemeContext.Provider>
						</MapEditorContext.Provider>
					)
				},
				children: [
						// The Maps List: only what a card shows — never `symbology` (~20 kB a map). `id` and
						// `updated_at` come with every row.
						{ action: "list",
							path: "",
							type: MapsList,
							filter: {
								attributes: ["name", "description", "categories", "thumbnail", "authPermissions",
									"layer_count", "layer_names"]
							}
						},
						{ action: "edit",
							path: "edit/:id",
							type: MapEditor
						},
						{ action: "view",
							path: "view/:id",
							type: MapViewer
						}
				]
			}
		]
	}
}
export default [mapeditorConfig];