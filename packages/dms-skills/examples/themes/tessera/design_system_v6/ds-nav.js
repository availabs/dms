/* ═══════════════════════════════════════════════════════════════════════
   Tessera Design System v6 — shared floating navigation widget
   Documentation scaffolding only; never ships on a live DMS site.

   Every page in design-system/ and pages/ includes, before </body>:
       <script src="../ds-nav.js"></script>

   To add a page to the widget, add ONE { f, t } line to the relevant
   SECTIONS[].pages array below. Do not hand-edit per-page widgets.

   The widget reads the v6 CSS custom properties, so it follows the
   page's light/dark mode automatically.
   ═══════════════════════════════════════════════════════════════════════ */

(function () {
  var SECTIONS = [
    {
      key: "ds",
      label: "Design system",
      dir: "design-system",
      landing: "theme.html",
      pages: [
        { f: "theme.html", t: "Theme — tokens" },
        { f: "layouts.html", t: "Layouts — page chrome" },
        { f: "grid.html", t: "Grid — the sheet" },
        { f: "components.html", t: "Components" },
        { f: "patterns.html", t: "Patterns" },
      ],
    },
    {
      key: "pages",
      label: "Example pages",
      dir: "pages",
      landing: "beta-landing.html",
      pages: [
        { f: "beta-landing.html", t: "Beta landing" },
        { f: "features.html", t: "Features" },
        { f: "docs.html", t: "Docs landing" },
        { f: "login.html", t: "Sign in" },
      ],
    },
    {
      key: "admin",
      label: "Admin pages",
      dir: "pages",
      landing: "admin-site.html",
      pages: [
        { f: "admin-site.html", t: "Site — overview" },
        { f: "admin-pattern-overview.html", t: "Pattern — overview" },
        { f: "admin-pattern-pages.html", t: "Pattern — pages" },
        { f: "admin-pattern-access.html", t: "Pattern — access" },
        { f: "admin-pattern-data.html", t: "Pattern — data" },
        { f: "admin-pattern-activity.html", t: "Pattern — activity" },
        { f: "admin-pattern-storage.html", t: "Pattern — storage" },
        { f: "admin-pattern-user-menu.html", t: "Pattern — menus: user menu" },
        { f: "admin-pattern-side-nav.html", t: "Pattern — menus: side nav" },
        { f: "admin-site-storage.html", t: "Site — storage" },
        { f: "admin-users.html", t: "People — users" },
        { f: "admin-groups.html", t: "People — groups" },
        { f: "admin-profile.html", t: "People — profile" },
        { f: "auth-admin-split.html", t: "Auth / admin split — overview" },
        { f: "access-users.html", t: "Access — users" },
        { f: "access-groups.html", t: "Access — groups" },
        { f: "access-log.html", t: "Access — log" },
        { f: "account-profile.html", t: "Account — profile" },
      ],
    },
    {
      key: "access",
      label: "Access pages",
      dir: "pages",
      landing: "access-overview-v2.html",
      pages: [
        { f: "access-overview-v2.html", t: "Overview" },
        { f: "access-people-v2.html", t: "People" },
        { f: "access-person-v2.html", t: "People — one person" },
        { f: "access-groups-v2.html", t: "Groups" },
        { f: "access-group-v2.html", t: "Groups — one group" },
        { f: "access-map-v2.html", t: "Access map" },
        { f: "access-signins-v2.html", t: "Sign-ins" },
        { f: "access-account-v2.html", t: "Your account — profile" },
        { f: "access-account-signin-v2.html", t: "Your account — sign-in" },
        { f: "access-account-access-v2.html", t: "Your account — your access" },
        { f: "access-account-themed-v2.html", t: "Your account — another site's theme" },
        { f: "access-all-people-v2.html", t: "All sites — people" },
        { f: "access-all-person-v2.html", t: "All sites — one person" },
        { f: "access-all-sites-v2.html", t: "All sites — sites" },
        { f: "access-all-groups-v2.html", t: "All sites — groups" },
        { f: "access-all-signins-v2.html", t: "All sites — sign-ins" },
      ],
    },
    {
      key: "analytics",
      label: "Analytics designs",
      dir: "pages",
      landing: "analytics-a-dashboard.html",
      pages: [
        { f: "analytics-a-dashboard.html", t: "A · one page — dashboard" },
        { f: "analytics-a-page.html", t: "A · one page — filtered to a page" },
        { f: "analytics-b-briefing.html", t: "B · briefing — this month" },
        { f: "analytics-b-report.html", t: "B · briefing — monthly report" },
        { f: "analytics-b-public.html", t: "B · briefing — public dashboard" },
        { f: "analytics-c-explore.html", t: "C · workbench — explore" },
        { f: "analytics-c-journeys.html", t: "C · workbench — journeys + funnels" },
        { f: "analytics-c-visits.html", t: "C · workbench — visits" },
      ],
    },
    {
      key: "chat",
      label: "Chat pages",
      dir: "pages",
      landing: "chat.html",
      pages: [
        { f: "chat.html", t: "Chat — channel" },
        { f: "chat-thread.html", t: "Chat — thread" },
        { f: "chat-new.html", t: "Chat — add, create, settings" },
        { f: "chat-settings.html", t: "Chat — your settings" },
        { f: "chat-phone.html", t: "Chat — phone" },
        { f: "chat-call.html", t: "Chat — call" },
        { f: "chat-call-panel.html", t: "Chat — call, beside the messages" },
        { f: "chat-call-phone.html", t: "Chat — call, phone" },
      ],
    },
    {
      key: "datasets",
      label: "Datasets pages",
      dir: "pages",
      landing: "datasets-catalog.html",
      pages: [
        { f: "datasets-catalog.html", t: "Catalog" },
        { f: "datasets-source.html", t: "Source — overview / table" },
        { f: "datasets-source-map.html", t: "Source — map" },
        { f: "datasets-source-admin.html", t: "Source — admin" },
        { f: "datasets-schedule.html", t: "Source — schedule / runs" },
        { f: "datasets-metadata.html", t: "Source — metadata" },
        { f: "datasets-version.html", t: "Source — version" },
        { f: "datasets-internal.html", t: "Internal — upload / validate" },
        { f: "datasets-uploads.html", t: "GIS uploads" },
        { f: "datasets-create.html", t: "Create" },
        { f: "datasets-settings.html", t: "Settings" },
        { f: "datasets-tasks.html", t: "Tasks" },
        { f: "datasets-error.html", t: "Errors" },
      ],
    },
    {
      key: "maps",
      label: "Maps pages",
      dir: "pages",
      landing: "mapeditor-maps.html",
      pages: [
        { f: "mapeditor-maps.html", t: "Maps — list" },
        { f: "mapeditor-editor.html", t: "Maps — editor" },
        { f: "mapeditor-editor-dialogs.html", t: "Maps — editor dialogs" },
        { f: "mapeditor-view.html", t: "Maps — map view" },
        { f: "mapeditor-icons.html", t: "Maps — icons" },
      ],
    },
    {
      key: "page",
      label: "Page pattern",
      dir: "pages",
      landing: "page-edit.html",
      pages: [
        { f: "page-view.html", t: "Page — view" },
        { f: "page-edit.html", t: "Page — edit mode" },
        { f: "page-edit-panes.html", t: "Edit panes" },
        { f: "page-section-menu.html", t: "Section menu" },
        { f: "page-new.html", t: "New page" },
        { f: "page-search.html", t: "Search" },
        { f: "page-error.html", t: "Errors" },
        { f: "not-found.html", t: "Not found (no pattern)" },
      ],
    },
    {
      key: "qa",
      label: "QA pages",
      dir: "pages",
      landing: "qa-overview.html",
      pages: [
        { f: "qa-overview.html", t: "Overview" },
        { f: "qa-tickets.html", t: "Tickets" },
        { f: "qa-ticket.html", t: "Ticket" },
        { f: "qa-page.html", t: "Page QA" },
        { f: "qa-configure.html", t: "Configure (admin)" },
        { f: "qa-report-issue.html", t: "Report an issue" },
      ],
    },
    {
      key: "deploys",
      label: "Deploys pages",
      dir: "pages",
      landing: "deploys-overview.html",
      pages: [
        { f: "deploys-overview.html", t: "Overview" },
        { f: "deploys-run.html", t: "Deploy" },
        { f: "deploys-history.html", t: "History" },
        { f: "deploys-commits.html", t: "Commit authors" },
        { f: "deploys-dev-status.html", t: "Dev status" },
      ],
    },
  ];

  var path = location.pathname;
  var curFile = path.split("/").pop() || "";
  var curDir = path.indexOf("/design-system/") !== -1 ? "design-system" : "pages";

  function href(dir, file) {
    return dir === curDir ? file : "../" + dir + "/" + file;
  }

  var current = null;
  for (var i = 0; i < SECTIONS.length; i++) {
    var s = SECTIONS[i];
    for (var j = 0; j < s.pages.length; j++) {
      if (s.pages[j].f === curFile && s.dir === curDir) current = s;
    }
  }
  if (!current) {
    for (var k = 0; k < SECTIONS.length; k++) {
      for (var m = 0; m < SECTIONS[k].pages.length; m++) {
        if (SECTIONS[k].pages[m].f === curFile) current = SECTIONS[k];
      }
    }
  }
  if (!current) current = SECTIONS[0];

  var mono = "'IBM Plex Mono',ui-monospace,monospace";
  var sans = "'IBM Plex Sans',system-ui,sans-serif";

  var linksHtml = "";
  for (var p = 0; p < current.pages.length; p++) {
    var pg = current.pages[p];
    var active = pg.f === curFile;
    linksHtml +=
      '<a href="' + href(current.dir, pg.f) + '" style="display:flex;align-items:center;gap:10px;padding:6px 16px;font-family:' + sans + ';font-size:13px;text-decoration:none;font-weight:' + (active ? "600" : "400") + ';color:var(' + (active ? "--t-cobalt" : "--t-ink") + ');">' +
      '<span style="width:7px;height:7px;flex:none;border-radius:2px;background:var(' + (active ? "--t-cobalt" : "--t-rule-strong") + ');' + (active ? "transform:rotate(-8deg);" : "") + '"></span>' +
      pg.t + "</a>";
  }

  var jumpHtml = "";
  for (var q = 0; q < SECTIONS.length; q++) {
    if (SECTIONS[q].key === current.key) continue;
    jumpHtml +=
      '<a href="' + href(SECTIONS[q].dir, SECTIONS[q].landing) + '" style="display:block;padding:5px 16px;font-family:' + mono + ';font-size:10px;letter-spacing:0.08em;text-transform:uppercase;color:var(--t-graphite);text-decoration:none;">' +
      SECTIONS[q].label + " →</a>";
  }

  // A page whose own UI lives in the bottom-right corner (the chat composer's send
  // control) sets <body data-ds-nav="left">: the widget moves clear of the icon rail and
  // rides above the SideNav's bottom menu, so the scaffolding covers neither.
  var left = document.body.getAttribute("data-ds-nav") === "left";

  var widget = document.createElement("div");
  widget.id = "dsWidget";
  widget.style.cssText = "position:fixed;" + (left ? "bottom:88px;left:72px;" : "bottom:24px;right:24px;") + "z-index:9999;";
  widget.innerHTML =
    '<div id="dsPanel" style="position:absolute;bottom:52px;' + (left ? "left:0;" : "right:0;") + 'background:var(--t-panel);border:1px solid var(--t-rule);border-radius:8px;padding:12px 0;min-width:230px;box-shadow:var(--t-shadow-drag);opacity:0;transform:translateY(6px) scale(0.98);pointer-events:none;transition:opacity 0.15s ease-out,transform 0.15s ease-out;">' +
    '<div style="font-family:' + mono + ';font-size:10px;letter-spacing:0.08em;text-transform:uppercase;color:var(--t-graphite);padding:0 16px 9px;border-bottom:1px solid var(--t-rule);margin-bottom:6px;">Tessera design system · v6</div>' +
    linksHtml +
    (jumpHtml ? '<div style="border-top:1px solid var(--t-rule);margin-top:6px;padding-top:6px;">' + jumpHtml + "</div>" : "") +
    "</div>" +
    '<button onclick="var p=document.getElementById(\'dsPanel\');var o=p.style.opacity===\'1\';p.style.opacity=o?\'0\':\'1\';p.style.transform=o?\'translateY(6px) scale(0.98)\':\'translateY(0) scale(1)\';p.style.pointerEvents=o?\'none\':\'auto\';" aria-label="Design system navigation" style="width:40px;height:40px;border-radius:8px;background:var(--t-ink);color:var(--t-paper);border:1px solid var(--t-rule);cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:var(--t-shadow-lift);">' +
    '<svg xmlns="http://www.w3.org/2000/svg" style="width:18px;height:18px;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3.5 9.5h17M3.5 14.5h17M9.5 3.5v17M14.5 3.5v17"/><rect x="9.5" y="9.5" width="5" height="5" fill="var(--t-cobalt)" stroke="none" transform="rotate(-6 12 12)"/></svg>' +
    "</button>";

  function mount() { document.body.appendChild(widget); }
  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount);
})();
