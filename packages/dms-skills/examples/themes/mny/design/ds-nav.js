/* MitigateNY design-system nav widget — shared, section-contextual.
 *
 * Dev scaffolding only (NOT production Layout chrome — never on a live DMS site).
 * Replaces the old per-page inline #dsWidget, which pasted a flat list of every
 * page into all 22 files and drifted out of sync page by page. Each page now
 * includes this once, just before </body>:
 *
 *     <script src="../ds-nav.js"></script>        (design-system/, pages/, reports/)
 *     <script src="../../ds-nav.js"></script>     (pages/county-actions/)
 *
 * On load it works out which page and which SECTION it is on from
 * location.pathname, then renders a floating panel that lists only THIS
 * section's pages (current one highlighted) plus one "jump to section" link per
 * other section, pointing at that section's landing page. The panel stays short
 * and every page is reachable in at most two hops.
 *
 * Adding a page = add one line to the section's `pages` array below.
 * `dir` is the page folder relative to this file (the design/ root); it may be
 * nested ('pages/county-actions'), and hrefs are recomputed from the current
 * page's depth, so no section needs to know where any other section sits.
 */
(function () {
  var VERSION = 'MitigateNY DS · v1.1';

  var SECTIONS = [
    { key: 'ds', label: 'Design System', dir: 'design-system', landing: 'theme.html', pages: [
      { f: 'theme.html', t: 'theme tokens' }, { f: 'layouts.html', t: 'layouts' },
      { f: 'grid.html', t: 'grid' }, { f: 'components.html', t: 'components' },
      { f: 'patterns.html', t: 'patterns' },
    ]},
    { key: 'public', label: 'Public Site', dir: 'pages', landing: 'home.html', pages: [
      { f: 'home.html', t: 'home' }, { f: 'home-v2.html', t: 'home · v2' },
      { f: 'section-landing.html', t: 'section landing' },
    ]},
    { key: 'actions', label: 'Actions (Statewide)', dir: 'pages', landing: 'actions-dashboard.html', pages: [
      { f: 'actions-dashboard.html', t: 'dashboard' },
      { f: 'actions-review-v2.html', t: 'actions review · v2 (quest)' },
      { f: 'actions-review-v3.html', t: 'actions review · v3 (process)' },
      { f: 'actions-review-v4.html', t: 'actions review · v4 (work queue)' },
      { f: 'actions-review-v5.html', t: 'actions review · v5 (tabbed)' },
      { f: 'actions-review-v6.html', t: 'actions review · v6 (full-width queue)' },
      { f: 'actions-review-v7.html', t: 'actions review · v7 (readiness census)' },
      { f: 'actions-review-v8.html', t: 'actions review · v8 (completion per record)' },
      { f: 'action-edit-review.html', t: 'action edit · DHSES/FEMA review' },
      { f: 'actions-prioritize.html', t: 'prioritize · list' },
      { f: 'actions-prioritization.html', t: 'prioritize · cards' },
      { f: 'actions-location-overview.html', t: 'location overview' },
    ]},
    { key: 'county', label: 'County Actions Workflow', dir: 'pages/county-actions', landing: 'dashboard.html', pages: [
      { f: 'state-dashboard.html', t: 'state dashboard' },
      { f: 'dashboard.html', t: 'county dashboard' }, { f: 'jurisdictions.html', t: 'jurisdictions' },
      { f: 'jurisdiction-prioritization.html', t: 'jurisdiction prioritization' },
      { f: 'workspace.html', t: 'county workspace' }, { f: 'action-view.html', t: 'action view' },
      { f: 'action-edit.html', t: 'action edit' },
    ]},
    { key: 'panel', label: 'Admin Panel', dir: 'pages', landing: 'admin-home-v2.html', pages: [
      { f: 'admin-home-v2.html', t: 'home (redesign)' },
      { f: 'actions-review-v1.html', t: 'actions review · v1 (admin shell)' },
      { f: 'county-plan-management.html', t: 'county plan management · statewide rollup' },
      { f: 'admin-forms.html', t: 'plan data · task view' },
      { f: 'admin-forms-insights.html', t: 'plan data · insight view' },
      { f: 'admin-forms-lisa-frank.html', t: 'plan data · lisa frank 🐬' },
      { f: 'admin-home.html', t: 'panel home' },
      { f: 'plan-status-dashboard.html', t: 'plan status' },
    ]},
    { key: 'admin', label: 'Site Management', dir: 'pages', landing: 'site-management-v2.html', pages: [
      { f: 'site-management-v2.html', t: 'site management · v2' },
      { f: 'site-management.html', t: 'site management' },
      { f: 'pattern-creation-flow.html', t: 'pattern creation flow' },
    ]},
    { key: 'authoring', label: 'Authoring Reference', dir: 'pages', landing: 'page-templates.html', pages: [
      { f: 'page-templates.html', t: 'page templates' },
      { f: 'page-templates-data.html', t: 'templates · data-driven' },
      { f: 'page-template-layouts.html', t: 'template layouts' },
      { f: 'column-types.html', t: 'column types' },
      { f: 'datasets-files.html', t: 'datasets · files' },
    ]},
    { key: 'lhmpadmin', label: 'LHMP Admin', dir: 'pages/lhmp-admin', landing: 'plan-status-admin.html', pages: [
      { f: 'plan-status-admin.html', t: 'plan status · admin panel' },
      { f: 'plan-status-plan.html', t: 'plan status · in the plan' },
    ]},
    { key: 'lhmp', label: 'LHMP Design', dir: 'pages/lhmp', landing: 'home-v2.html', pages: [
      { f: 'home-v2.html', t: 'plan home (county template)' },
      { f: 'natural-hazards.html', t: 'natural hazards (county template)' },
      { f: 'changelog.html', t: 'changelog (county template)' },
      { f: 'fema-requirements-navigator.html', t: 'FEMA plan review tool (county template)' },
    ]},
    { key: 'reports', label: 'Reports', dir: 'reports', landing: 'actions-qa.html', pages: [
      { f: 'actions-qa.html', t: 'actions data quality' },
      { f: 'fema-prt-tags-report.html', t: 'requirement tags as data' },
      { f: 'duplicate-actions.html', t: 'duplicate actions' },
      { f: 'boilerplate-actions.html', t: 'boilerplate actions' },
      { f: 'location-from-text.html', t: 'locating from text' },
      { f: 'nyc-actions-overlap.html', t: 'NYC actions · overlap + update plan' },
      { f: 'nyc-actions-data.html', t: 'NYC actions · what is in the data' },
      { f: 'priority-coverage.html', t: 'local priority coverage' },
      { f: 'capabilities-vs-capacity.html', t: 'capabilities vs capacity' },
      { f: 'capability-inventory.html', t: 'capability inventory' },
      { f: 'capacity-assessment-architecture.html', t: 'capacity assessment architecture' },
      { f: 'state-capability-catalog.html', t: 'state capability catalog' },
      { f: 'admin-panel-information-architecture.html', t: 'admin panel IA (july)' },
      { f: 'admin-workflow-current-state.html', t: 'admin review 1 · current state' },
      { f: 'admin-direction-consolidate.html', t: 'admin review 2 · direction A' },
      { f: 'admin-direction-dissolve.html', t: 'admin review 3 · direction B' },
      { f: 'admin-panel-status.html', t: 'admin panel status (aug)' },
      { f: 'admin-panel-status-v2.html', t: 'admin panel status v2 · planner scope' },
      { f: 'admin-panel-status-v3.html', t: 'admin panel status v3 · re-run + create/fetch/geo/permissions' },
      { f: 'admin-panel-status-v4.html', t: 'admin panel status v4 · six families, dropped sections quarantined' },
      { f: 'county-template-qa.html', t: 'county template front-end QA' },
      { f: 'mny-transcribe-skills-to-git.html', t: 'transcribe skills → git' },
      { f: 'oneida-transcription-readiness.html', t: 'oneida 2020 HMP · transcription readiness' },
      { f: 'hazmit-dama-source-audit.html', t: 'hazmit_dama · data manager audit' },
      { f: 'hazmit-dama-orphan-tables.html', t: 'hazmit_dama · orphaned tables worklist' },
      { f: 'hazmit-dama-stale-bindings.html', t: 'hazmit_dama · out-of-date bindings + repoint plan' },
      { f: 'hazmit-dama-authoritative-views.html', t: 'hazmit_dama · authoritative views (proposal)' },
      { f: 'hazmit-dama-wave1-rebind.html', t: 'hazmit_dama · wave 1 rebind to authoritative views' },
      { f: 'hazmit-dama-wave2-and-retag.html', t: 'hazmit_dama · wave 2 + retag (pre-apply review)' },
      { f: 'hazmit-dama-retag.html', t: 'hazmit_dama · CenRep retag (applied)' },
      { f: 'hazmit-dama-cleanup-summary.html', t: 'hazmit_dama · clean-up summary (what was done)' },
      { f: 'hazmit-dama-source-review.html', t: 'hazmit_dama · source review (authority, pipelines, names, archive)' },
      { f: 'fusion-pipeline-analysis.html', t: 'Fusion pipeline · analysis + proposed data type' },
      { f: 'fusion-replication-run.html', t: 'Fusion pipeline · replication run review' },
      { f: 'actions-revised-binding-inventory.html', t: 'actions_revised → actions cleaned · binding inventory' },
      { f: 'actions-alignment-report.html', t: 'actions alignment · 4 patterns → actions cleaned (editable)' },
      { f: 'platform-guide-information-architecture.html', t: 'platform guide IA · scoping step 1' },
      { f: 'platform-guide-open-items.html', t: 'platform guide · figures + placeholders review' },
      { f: 'mny-sow-modification-recommendations.html', t: 'SOW modification (DR-4480) · recommended revisions' },
    ]},
    { key: 'guide', label: 'Platform Guide (drafts)', dir: 'pages/docs', landing: 'guide-home.html', pages: [
      { f: 'guide-home.html', t: 'guide home' },
      // standalone orientation FAQ for first-time, non-technical visitors. Not part of
      // the 12-page chain and not in guide_lib.ANCHORS; proposed as its own top-level
      // page on the live guide pattern 1603896.
      { f: 'start-here.html', t: '0 · START HERE · orientation FAQ · standalone' },
      // all ten hubs are consolidated: one page per hub (hub 5 takes two), and every
      // former child page is an in-page anchor on its hub page. 12 pages, 43 topics.
      { f: 'get-started.html', t: '1 · GET STARTED · 5 topics' },
      { f: 'viewing-the-plan.html', t: '2 · VIEWING THE PLAN · 4 topics' },
      { f: 'editing-basics.html', t: '3 · EDITING BASICS · 4 topics' },
      { f: 'pages.html', t: '4 · BUILDING & ORGANIZING PAGES · 7 topics' },
      { f: 'components.html', t: '5 · WORKING WITH COMPONENTS · 6 topics' },
      { f: 'components-advanced.html', t: '6 · COMPONENTS, ADVANCED · 6 topics' },
      { f: 'data.html', t: '7 · MANAGING PLAN DATA · 5 topics' },
      { f: 'content-management.html', t: '8 · CONTENT MANAGEMENT · 3 topics' },
      { f: 'reference-glossary.html', t: '9 · GLOSSARY · standalone lookup' },
      { f: 'reference-troubleshooting.html', t: '10 · TROUBLESHOOTING & HELP · 3 topics' },
      { f: 'whats-new.html', t: '11 · WHAT’S NEW · changelog' },
    ]},
  ];

  var path = location.pathname.toLowerCase();
  var curFile = (path.split('/').pop() || 'index.html');

  // Which section owns the current page? Prefer a full dir+file match so a
  // filename reused across folders (dashboard.html) resolves to the right one.
  var current = null, currentPage = null;
  function scan(matchDir) {
    for (var i = 0; i < SECTIONS.length; i++) {
      var s = SECTIONS[i];
      for (var j = 0; j < s.pages.length; j++) {
        var p = s.pages[j];
        var hit = matchDir
          ? path.indexOf('/' + s.dir.toLowerCase() + '/' + p.f.toLowerCase()) !== -1
          : p.f.toLowerCase() === curFile;
        if (hit) { current = s; currentPage = p; return; }
      }
    }
  }
  scan(true);
  if (!current) scan(false);
  if (!current) current = SECTIONS[0]; // unlisted page: show the DS section, nothing active

  // The current folder's depth below the design/ root, from the section table
  // rather than from the URL — so this works under any server mount point.
  var up = new Array(current.dir.split('/').length + 1).join('../');
  function href(dir, file) { return up + dir + '/' + file; }

  var C = { ink: '#2D3E4C', body: '#37576B', muted: '#6D96AE', line: '#E0EBF0', faint: '#C5D7E0', accent: '#EAAD43' };
  var OSWALD = "font-family:'Oswald',sans-serif;";
  var S = {
    head: OSWALD + 'display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;font-weight:500;text-transform:uppercase;letter-spacing:0.08em;color:' + C.muted + ';padding:0 16px 8px;border-bottom:1px solid ' + C.line + ';margin-bottom:4px;',
    grp:  OSWALD + 'display:flex;align-items:baseline;justify-content:space-between;gap:8px;font-size:10px;font-weight:500;text-transform:uppercase;letter-spacing:0.1em;color:' + C.muted + ';padding:10px 16px 4px;',
    grp2: OSWALD + 'font-size:10px;font-weight:500;text-transform:uppercase;letter-spacing:0.1em;color:' + C.muted + ';padding:10px 16px 4px;margin-top:6px;border-top:1px solid ' + C.line + ';',
    link: 'display:flex;align-items:center;gap:8px;padding:6px 16px;font-size:13px;font-weight:500;color:' + C.body + ';text-decoration:none;',
    active: 'display:flex;align-items:center;gap:8px;padding:6px 16px;font-size:13px;font-weight:600;color:' + C.accent + ';text-decoration:none;background:#FCF6EC;',
    num: 'font-size:10px;font-weight:500;color:' + C.faint + ';min-width:14px;',
    numActive: 'font-size:10px;font-weight:600;color:' + C.accent + ';min-width:14px;',
    sect: 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 16px;font-size:13px;font-weight:500;color:' + C.body + ';text-decoration:none;',
    count: OSWALD + 'font-size:10px;color:' + C.faint + ';',
  };

  var html = '<div style="' + S.head + '"><span>' + VERSION + '</span></div>';

  // 1 — the current section, expanded
  html += '<div style="' + S.grp + '"><span>' + current.label + '</span>' +
    '<span style="' + S.count + '">' + current.pages.length + '</span></div>';
  current.pages.forEach(function (p, i) {
    var isCur = p === currentPage;
    html += '<a href="' + href(current.dir, p.f) + '" style="' + (isCur ? S.active : S.link) + '">' +
      '<span style="' + (isCur ? S.numActive : S.num) + '">' + (i + 1) + '</span>' + p.t + '</a>';
  });

  // 2 — one link per other section, to its landing page
  html += '<div style="' + S.grp2 + '">jump to section</div>';
  SECTIONS.forEach(function (s) {
    if (s.key === current.key) return;
    html += '<a href="' + href(s.dir, s.landing) + '" style="' + S.sect + '">' +
      '<span>' + s.label + '</span>' +
      '<span style="' + S.count + 'color:' + C.faint + ';">' + s.pages.length + ' &rarr;</span></a>';
  });

  var wrap = document.createElement('div');
  wrap.id = 'dsWidget';
  wrap.style.cssText = "position:fixed;bottom:24px;right:24px;z-index:9999;font-family:'Source Sans 3',system-ui,sans-serif;";
  wrap.innerHTML =
    '<div id="dsPanel" role="navigation" aria-label="Design system navigation" style="position:absolute;bottom:52px;right:0;background:white;border-radius:12px;padding:12px 0;min-width:250px;max-height:72vh;overflow-y:auto;box-shadow:0 0 4px 0 rgba(0,0,0,.04),0 4px 20px 0 rgba(0,0,0,.12);opacity:0;transform:translateY(8px) scale(0.95);pointer-events:none;transition:opacity .15s,transform .15s;">' + html + '</div>' +
    '<button id="dsBtn" aria-label="Design system navigation" aria-expanded="false" style="width:40px;height:40px;border-radius:12px;background:' + C.ink + ';color:white;border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,0.15);">' +
      '<svg xmlns="http://www.w3.org/2000/svg" style="width:20px;height:20px;" viewBox="0 0 20 20" fill="currentColor"><path d="M2 4.75A.75.75 0 0 1 2.75 4h14.5a.75.75 0 0 1 0 1.5H2.75A.75.75 0 0 1 2 4.75Zm0 10.5a.75.75 0 0 1 .75-.75h7.5a.75.75 0 0 1 0 1.5h-7.5a.75.75 0 0 1-.75-.75ZM2 10a.75.75 0 0 1 .75-.75h14.5a.75.75 0 0 1 0 1.5H2.75A.75.75 0 0 1 2 10Z"/></svg>' +
    '</button>';

  function mount() {
    document.body.appendChild(wrap);
    var panel = wrap.querySelector('#dsPanel');
    var btn = wrap.querySelector('#dsBtn');
    function set(open) {
      panel.style.opacity = open ? '1' : '0';
      panel.style.transform = open ? 'translateY(0) scale(1)' : 'translateY(8px) scale(0.95)';
      panel.style.pointerEvents = open ? 'auto' : 'none';
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      set(panel.style.opacity !== '1');
    });
    document.addEventListener('click', function (e) {
      if (panel.style.opacity === '1' && !wrap.contains(e.target)) set(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') set(false);
    });
  }
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount);
})();
