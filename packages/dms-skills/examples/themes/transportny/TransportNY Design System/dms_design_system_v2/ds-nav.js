/* TransportNY design-system nav widget — shared, section-contextual.
 *
 * Dev scaffolding only (NOT production Layout chrome — never on a live DMS site).
 * Replaces the old per-page inline #dsWidget. Each page includes this once:
 *     <script src="../ds-nav.js"></script>
 * On load it detects the current page + section from location.pathname and
 * renders a floating panel that lists THIS section's pages (current highlighted)
 * plus "jump to section" links to every other section's landing page — so the
 * panel stays short while still reaching every page in two hops.
 *
 * Adding a page = add one line to the section's `pages` array below.
 * `dir` is 'pages' or 'design-system' (the two folders under the design-system
 * root); hrefs are computed relative to whichever folder the current page is in.
 */
(function () {
  var SECTIONS = [
    { key: 'ds', label: 'Design System', landing: 'theme.html', dir: 'design-system', pages: [
      { f: 'theme.html', t: 'theme' }, { f: 'layouts.html', t: 'layouts' },
      { f: 'grid.html', t: 'grid' }, { f: 'components.html', t: 'components' },
      { f: 'patterns.html', t: 'patterns' },
    ]},
    { key: 'platform', label: 'Platform', landing: 'landing.html', dir: 'pages', pages: [
      { f: 'landing.html', t: 'landing' }, { f: 'landing-v2.html', t: 'landing v2 · app ecosystem' }, { f: 'login.html', t: 'login' },
      { f: 'getting-started.html', t: 'getting-started' },
    ]},
    // 2026-09-04: documentation moved into its own folder, pages/docs/ (95-page tree in pages/docs/_docs-nav.js,
    // task platform-documentation-build.md). docs-overview.html → docs/_seed--docs-overview.html (seed for index.html),
    // npmrds-macro-guide.html → docs/npmrds--macro_view.html, npmrds-measures.html → docs/_seed--npmrds-measures.html.
    // This widget lists only the docs landing; the docs pages carry their own sidebar.
    { key: 'docs', label: 'Documentation', landing: 'index.html', dir: 'pages/docs', pages: [
      { f: 'index.html', t: 'docs home' }, { f: 'npmrds--macro_view.html', t: 'macro view · guide' },
    ]},
    // NPMRDS · the category. Absorbed the old standalone `map21` section and pulled
    // route-comparison out of `explorers` — one home per page. map-21-lottr.html existed on
    // disk but was never registered here; it is now.
    // 2026-08-19: two pages added — `npmrds-route-creation` (the tool that MAKES a route, which
    // four pages consumed and none documented) and `npmrds-tmc` (the leaf: one segment, in full).
    // 2026-09-02: `npmrds-reports-list` — the report library as a filtered table (the
    // ReportPickerModal, un-modaled). `npmrds-reports` is relabelled 'reports · templates'
    // because it is now the templates band and nothing below it.
    // 2026-08-27: the documentation pair — `npmrds-macro-guide` (how to drive the macro view) and
    // `npmrds-measures` (what every measure means and the choices behind it). They are the mockups
    // for the live rewrites of npmrds_docs rows 280612 and 281670, and they are the first pages in
    // this design system to carry screenshots (../assets/screens/).
    { key: 'npmrds', label: 'NPMRDS', landing: 'npmrds-home.html', dir: 'pages', pages: [
      { f: 'npmrds-home.html', t: 'home' }, { f: 'npmrds-macro.html', t: 'macro view' },
      { f: 'npmrds-tmc.html', t: 'segment · tmc' },
      { f: 'npmrds-reports.html', t: 'reports · templates' },
      { f: 'npmrds-reports-list.html', t: 'reports · all (list)' },
      { f: 'npmrds-reports-combined.html', t: 'reports · combined (proposal)' },
      { f: 'npmrds-report.html', t: 'report' },
      { f: 'npmrds-picker-modals.html', t: 'picker modals (proposal)' },
      { f: 'npmrds-route-creation.html', t: 'route creation' },
      { f: 'route-comparison.html', t: 'route comparison' },
      { f: 'map-21.html', t: 'map-21 · per-year' }, { f: 'map-21-system-performance.html', t: 'map-21 · system performance' },
      { f: 'map-21-lottr.html', t: 'map-21 · lottr' }, { f: 'map-21-trend.html', t: 'map-21 · trend' },
    ]},
    { key: 'explorers', label: 'Explorers', landing: 'congestion.html', dir: 'pages', pages: [
      { f: 'congestion.html', t: 'congestion' }, { f: 'work-zones.html', t: 'work-zones' },
      { f: 'floating-car.html', t: 'floating-car' }, { f: 'employment-estimates.html', t: 'employment-estimates' },
      { f: 'employment-estimates-mpo.html', t: 'employment · mpo' }, { f: 'lehd-od.html', t: 'lehd-od' },
    ]},
    // `bridge-detour-report`/`bridge-detour-route` existed on disk but were never registered here
    // (missing from every SECTIONS entry). Grouped with the coverage methodology page since all
    // three document the same detour/avoid-segment plugin.
    { key: 'detour', label: 'Detour', landing: 'bridge-detour-report.html', dir: 'pages', pages: [
      { f: 'bridge-detour-report.html', t: 'bridge candidates · report' },
      { f: 'bridge-detour-route.html', t: 'bridge candidates · route' },
      { f: 'detour-coverage-methodology.html', t: 'coverage points · methodology' },
      { f: 'approach-and-method.html', t: 'approach & method' },
    ]},
    // FAF Freight Flows · the Freight Analysis Framework set (2026-09-17). Ten surfaces over
    // FAF5.7.1, built from the full 2.67M-row regional file in references/FAF/. Kept as its own
    // section rather than folded into Freight Atlas: the Atlas is the NYS plan's public map
    // product, this is a national O-D dataset with its own vocabulary, caveats and audience.
    { key: 'faf', label: 'FAF Freight Flows', landing: 'faf-home.html', dir: 'pages/FAF Pages', pages: [
      { f: 'faf-home.html', t: 'home' }, { f: 'faf-atlas.html', t: 'network atlas' }, { f: 'faf-forecast.html', t: 'forecasts & scenarios' },
      { f: 'faf-state.html', t: 'state profile' }, { f: 'faf-zone.html', t: 'faf zone / metro' },
      { f: 'faf-county.html', t: 'county disaggregation' },
      { f: 'faf-corridor.html', t: 'trade lanes & corridors' },
      { f: 'faf-gateway.html', t: 'gateways & trade' },
      { f: 'faf-commodity.html', t: 'commodity explorer' },
      { f: 'faf-methodology.html', t: 'methodology & measures' },
      { f: 'faf-toolkit.html', t: 'analyst toolkit' },
    ]},
    { key: 'fa', label: 'Freight Atlas', landing: 'freight-atlas-home.html', dir: 'pages', pages: [
      { f: 'freight-atlas-home.html', t: 'home' }, { f: 'freight-atlas-map.html', t: 'map' },
      { f: 'freight-atlas-gallery.html', t: 'gallery' }, { f: 'freight-atlas-insights.html', t: 'insights' },
      { f: 'freight-atlas-data.html', t: 'data' }, { f: 'freight-atlas-dataset.html', t: 'dataset' },
      { f: 'freight-atlas-about.html', t: 'about' },
    ]},
    { key: 'tsmo', label: 'TSMO', landing: 'tsmo-home.html', dir: 'pages', pages: [
      { f: 'tsmo-home.html', t: 'home' }, { f: 'tsmo-congestion.html', t: 'congestion' },
      { f: 'tsmo-reliability.html', t: 'reliability' }, { f: 'tsmo-incidents.html', t: 'incidents' },
      { f: 'tsmo-workzones.html', t: 'work zones' }, { f: 'tsmo-incident-search.html', t: 'incident search' },
      { f: 'tsmo-incident-view.html', t: 'incident view' }, { f: 'tsmo-corridor.html', t: 'corridor view' },
      { f: 'tsmo-about.html', t: 'about' }, { f: 'tsmo-methodology.html', t: 'methodology' },
    ]},
    { key: 'sm', label: 'Site Management', landing: 'sitemgmt-overview.html', dir: 'pages', pages: [
      { f: 'sitemgmt-overview.html', t: 'control room' }, { f: 'sitemgmt-tickets.html', t: 'tickets' },
      { f: 'sitemgmt-ticket.html', t: 'ticket detail' }, { f: 'sitemgmt-page.html', t: 'page QA detail' },
      { f: 'sitemgmt-design.html', t: 'design review' },
    ]},
    // 2026-10-28: the Census Viewer — Community Indicators re-scoped for MPO staff, generated by
    // src/themes/transportny/scripts/census_viewer/gen_census_pages.mjs into pages/Census_viewer/.
    { key: 'census', label: 'Census Viewer', landing: 'census-home.html', dir: 'pages/Census_viewer', pages: [
      { f: 'census-home.html', t: 'overview' }, { f: 'census-mpo.html', t: 'mpo area profile' },
      { f: 'census-place.html', t: 'municipal profile' }, { f: 'census-map.html', t: 'map explorer' },
      { f: 'census-equity.html', t: 'equity screening' }, { f: 'census-methodology.html', t: 'methodology' },
    ]},
    { key: 'ds2', label: 'Datasets', landing: 'datasets-catalog.html', dir: 'pages', pages: [
      { f: 'datasets-catalog.html', t: 'data catalog' }, { f: 'datasets-source.html', t: 'source · overview' },
      { f: 'datasets-settings.html', t: 'settings · visibility & defaults' },
    ]},
  ];

  // current page + folder
  var path = decodeURIComponent(location.pathname);   // 'FAF Pages' has a space
  var curFile = (path.split('/').pop() || 'index.html').toLowerCase();
  var curDir = path.indexOf('/design-system/') !== -1 ? 'design-system'
             : path.indexOf('/pages/docs/') !== -1 ? 'pages/docs'
             : path.indexOf('/pages/Census_viewer/') !== -1 ? 'pages/Census_viewer'
             : path.indexOf('/pages/FAF Pages/') !== -1 ? 'pages/FAF Pages' : 'pages';

  // href to (dir,file) relative to the current folder. pages/ and design-system/ are siblings under
  // the root (one '../' hop); pages/docs/ is one level deeper (two hops up to the root).
  function href(dir, file) {
    if (dir === curDir) return file;
    var up = curDir.indexOf('pages/') === 0 ? '../../' : '../';
    return up + dir + '/' + file;
  }

  // which section owns the current page (match by file, prefer same dir)
  var current = null;
  for (var i = 0; i < SECTIONS.length; i++) {
    var s = SECTIONS[i];
    for (var j = 0; j < s.pages.length; j++) {
      if (s.pages[j].f.toLowerCase() === curFile && s.dir === curDir) { current = s; break; }
    }
    if (current) break;
  }
  if (!current) { // fallback: match by file regardless of dir, else first section
    for (var k = 0; k < SECTIONS.length && !current; k++)
      for (var m = 0; m < SECTIONS[k].pages.length; m++)
        if (SECTIONS[k].pages[m].f.toLowerCase() === curFile) { current = SECTIONS[k]; break; }
    if (!current) current = SECTIONS[0];
  }

  var S = {
    head: 'font-family:Oswald,sans-serif;font-size:11px;font-weight:500;text-transform:uppercase;letter-spacing:0.08em;color:#64748b;padding:0 16px 8px;border-bottom:1px solid #e2e8f0;margin-bottom:4px;',
    grp:  'font-family:Oswald,sans-serif;font-size:10px;font-weight:500;text-transform:uppercase;letter-spacing:0.1em;color:#94a3b8;padding:8px 16px 4px;',
    link: 'display:flex;align-items:center;gap:8px;padding:6px 16px;font-size:13px;font-weight:500;color:#334155;text-decoration:none;',
    active: 'display:flex;align-items:center;gap:8px;padding:6px 16px;font-size:13px;font-weight:600;color:#CA8A04;text-decoration:none;',
    sect: 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 16px;font-size:13px;font-weight:500;color:#334155;text-decoration:none;',
  };

  var html = '<div style="' + S.head + '">TransportNY DMS · v0.2</div>';
  // current section, expanded
  html += '<div style="' + S.grp + '">' + current.label + '</div>';
  current.pages.forEach(function (p) {
    var isCur = p.f.toLowerCase() === curFile;
    html += '<a href="' + href(current.dir, p.f) + '" style="' + (isCur ? S.active : S.link) + '">' + p.t + '</a>';
  });
  // jump to other sections
  html += '<div style="' + S.grp + '">jump to section</div>';
  SECTIONS.forEach(function (s) {
    if (s.key === current.key) return;
    html += '<a href="' + href(s.dir, s.landing) + '" style="' + S.sect + '"><span>' + s.label +
      '</span><span style="color:#cbd5e1;">&rarr;</span></a>';
  });

  var wrap = document.createElement('div');
  wrap.id = 'dsWidget';
  wrap.style.cssText = "position:fixed;bottom:24px;right:24px;z-index:9999;font-family:'Source Sans 3',system-ui,sans-serif;";
  wrap.innerHTML =
    '<div id="dsPanel" style="position:absolute;bottom:52px;right:0;background:white;border-radius:10px;padding:12px 0;min-width:230px;max-height:72vh;overflow-y:auto;box-shadow:0 4px 20px rgba(0,0,0,0.12);opacity:0;transform:translateY(8px) scale(0.95);pointer-events:none;transition:opacity .15s,transform .15s;">' + html + '</div>' +
    '<button id="dsBtn" aria-label="Design system navigation" style="width:40px;height:40px;border-radius:10px;background:#12181F;color:white;border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,0.15);">' +
      '<svg xmlns="http://www.w3.org/2000/svg" style="width:20px;height:20px;" viewBox="0 0 20 20" fill="currentColor"><path d="M2 4.75A.75.75 0 0 1 2.75 4h14.5a.75.75 0 0 1 0 1.5H2.75A.75.75 0 0 1 2 4.75Zm0 10.5a.75.75 0 0 1 .75-.75h7.5a.75.75 0 0 1 0 1.5h-7.5a.75.75 0 0 1-.75-.75ZM2 10a.75.75 0 0 1 .75-.75h14.5a.75.75 0 0 1 0 1.5H2.75A.75.75 0 0 1 2 10Z"/></svg>' +
    '</button>';

  function mount() {
    document.body.appendChild(wrap);
    var panel = wrap.querySelector('#dsPanel');
    wrap.querySelector('#dsBtn').addEventListener('click', function () {
      var open = panel.style.opacity === '1';
      panel.style.opacity = open ? '0' : '1';
      panel.style.transform = open ? 'translateY(8px) scale(0.95)' : 'translateY(0) scale(1)';
      panel.style.pointerEvents = open ? 'none' : 'auto';
    });
  }
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount);
})();
