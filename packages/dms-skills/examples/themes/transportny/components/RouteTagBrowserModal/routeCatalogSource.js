// The routes catalog (`routes_data`, source 2107426 / view 2107427) for a RouteTagBrowserModal
// opened OUTSIDE a report — the route creation page and the /reports landing page have no
// ReportRouteList, whose join binding is where a report page's picker gets its `routeSourceInfo`
// (route-picker-outside-reports.md). Same convention as ReportPickerModal/reportCatalogSource.js:
// declares only the columns the picker reads (id/name/tags/tmc_array/created_by, plus the text it
// searches and sorts on) — `points`/`conflation_array`/`metadata` stay off the wire. `tags` is
// force-injected by fetchCatalogRows.js, so it isn't listed. `app` comes from the caller's context.
//
// `created_by` is the DMS system column (`systemCol: true`), as in reportCatalogSource.js: routes
// drawn in the route creation UI never write `data->>'created_by'`. fetchCatalogRows.js forces the
// same definition for every caller anyway (a report page's stale join snapshot included).
export function buildRouteCatalogSource(app) {
  return {
    app,
    name: 'Routes Data',
    default_columns: null,
    source_id: 2107426,
    view_id: 2107427,
    view_name: 'version 1',
    env: `${app}+routes_data`,
    srcEnv: `${app}+datasets`,
    isDms: true,
    baseUrl: '/forms',
    type: 'routes_data',
    columns: [
      { name: 'route_id', display_name: 'route_id', options: null, required: false, source_id: 2107426, type: 'text' },
      { name: 'name', display_name: 'name', options: null, required: false, source_id: 2107426, type: 'text' },
      { name: 'description', display_name: 'description', options: null, required: false, source_id: 2107426, type: 'text' },
      { name: 'tmc_array', display_name: 'tmc_array', options: null, required: false, source_id: 2107426, type: 'text' },
      { name: 'created_by', display_name: 'created_by', options: null, required: false, source_id: 2107426, systemCol: true },
      { name: 'created_at', display_name: 'created_at', options: null, required: false, source_id: 2107426, type: 'text' },
      { name: 'updated_at', display_name: 'updated_at', options: null, required: false, source_id: 2107426, type: 'text' },
    ],
  };
}
