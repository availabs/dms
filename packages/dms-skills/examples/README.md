# Skill examples

Worked examples the skills cite: code and designs copied from the AVAIL lab's projects so that every reference in a skill resolves inside this folder.

## Written for the connector (design_to_live_page_round_2.md, P7)

| Example | What it is | Used by |
|---|---|---|
| `pages/landing_page_through_the_connector.md` | A finished landing page (a top nav of two link pages to section anchors, a hero under the nav with an eyebrow and two buttons to anchors, a row of three shadowed cards, a visit section, a footer) built with the connector's tools, every call in order, from a live test site | creating-pages-from-a-design-pattern (§5.7.3, §5.7.4); named by `design_check`, `theme_publish`, `site_use_theme` and `section_add` |

## From P3

| Example | Copied from | Used by |
|---|---|---|
| `scripts/mint-token.mjs` | `src/dms/packages/dms-cli/bin/mint-token.mjs` (dev credentials in its header comment replaced by `$DMS_EMAIL`/`$DMS_PASSWORD`) | authenticating-the-dms-cli, traversing-dms-pages, README |
| `documentation/static-apps.md` | `src/dms/packages/dms/docs/static-apps.md` | building-a-static-app |
| `documentation/pattern-registry.md` | `src/dms/documentation/pattern-registry.md` | registering-a-pattern-type |
| `plugins/notes/` | `src/dms/packages/create-dms-app/template/src/plugins/notes/` | writing-permission-rules |
| `plugins/mapeditor/` (git-tracked files) | `src/plugins/mapeditor/` | registering-a-pattern-type, creating-page-section-components (`section/index.jsx`, `section/map.pageVariables.js`), README |
| `plugins/qa/` (git-tracked files) | `src/plugins/qa/` | registering-a-pattern-type, README |
| `plugins/chat/messages.js`, `channels.js`, `useLiveTail.js` | `src/plugins/chat/` | registering-a-pattern-type |
| `plugins/index.js` | `src/plugins/index.js` | registering-a-pattern-type |
| `app/App.jsx`, `app/entry-ssr.jsx` | `src/App.jsx`, `src/entry-ssr.jsx` | registering-a-pattern-type |
| `themes/avail/components/AudioPlayer.jsx` | `src/themes/avail/components/AudioPlayer.jsx` | uploading-a-song-and-audio-player |
| `themes/mny/components/` | `src/themes/mny/components/` | creating-page-section-components |
| `themes/transportny/components/routecreation/` | `src/themes/transportny/components/routecreation/` | creating-routes |
| `themes/transportny/components/ReportRouteList/README.md` | `src/themes/transportny/components/ReportRouteList/README.md` | traversing-dms-pages |
| `themes/transportny/scripts/route_build.py`, `dbq.py`, `check_page_exists.py` | `src/themes/transportny/scripts/` (shared with P2's copies) | creating-routes, traversing-dms-pages |
| `themes/transportny/scripts/report_build.mjs`, `probe_corpus.mjs`, `report_probe.mjs`, `convert_old_reports_lib/` | copied in P2; also cited by P3's files | creating-page-section-components, traversing-dms-pages, README |

## From P2

| Example path | Copied from | Used by |
|---|---|---|
| `themes/transportny/scripts/report_build.mjs`, `report_probe.mjs`, `probe_corpus.mjs`, `probe_corpus_keys.mjs`, `pick_test_report.py`, `preflight.py`, `dbq.py`, `convert_old_reports.py`, `report_page_template_build.mjs`, `backfill_report_owner_grants.mjs` | `src/themes/transportny/scripts/` | creating-reports, traversing-report-pages, regression-testing-npmrds-reports, authoring-graphs |
| `themes/transportny/scripts/convert_old_reports_lib/` | `src/themes/transportny/scripts/convert_old_reports_lib/` | regression-testing-npmrds-reports, traversing-report-pages |
| `themes/transportny/scripts/dynamic_report_specs/` | `src/themes/transportny/scripts/dynamic_report_specs/` | creating-reports, traversing-report-pages |
| `themes/transportny/scripts/page_template_specs/report_page.json` | same path under `src/themes/transportny/` | creating-reports, traversing-report-pages |
| `themes/transportny/scripts/report_probe_fixtures/` (golden corpus, baselines, evals) | `src/themes/transportny/scripts/report_probe_fixtures/` | regression-testing-npmrds-reports, traversing-report-pages |
| `themes/transportny/qa_skills/tools/builds/build_tsmo_reliability.mjs` | same path under `src/themes/transportny/` | creating-a-map-section |
| `themes/transportny/components/MeasurePicker/` (`vocabulary.json`, `index.js`, `composeMeasureConfig.js`) | `src/themes/transportny/components/MeasurePicker/` | creating-reports, authoring-graphs, traversing-report-pages |
| `themes/transportny/components/ReportRouteList/` (`README.md`, `ReportRouteList.jsx`, `RouteRow.jsx`, `TimeWindowFields.jsx`, `relativeDateResolution.js`, `useGraphPublish.js`, `useReportRow.js`) | `src/themes/transportny/components/ReportRouteList/` | creating-reports, traversing-report-pages, regression-testing-npmrds-reports |
| `themes/transportny/components/PickerModal/` (whole folder) | `src/themes/transportny/components/PickerModal/` | traversing-report-pages |
| `themes/transportny/components/RouteTagBrowserModal/` (`RouteTagBrowserModal.jsx`, `routeScore.js`, `routeCatalogSource.js`) | `src/themes/transportny/components/RouteTagBrowserModal/` | traversing-report-pages |
| `themes/transportny/components/ReportPickerModal/` (`ReportPickerModal.jsx`, `reportScore.js`, `reportCatalogSource.js`) | `src/themes/transportny/components/ReportPickerModal/` | traversing-report-pages |
| `themes/transportny/components/ReportPageHeader/` (`ReportPageHeader.jsx`, `reportEditAccess.js`) | `src/themes/transportny/components/ReportPageHeader/` | traversing-report-pages |
| `themes/transportny/components/ReportsListRail/ReportsListRail.jsx` | same path under `src/themes/transportny/` | creating-interactive-pages |
| `themes/transportny/components/macroview/` (`comp.jsx`, `worstPoints.js`, `urlState.js`, `stats.js`, `controlsPanel.jsx`, `mapChrome.jsx`) | `src/themes/transportny/components/macroview/` | creating-a-map-section, traversing-report-pages |
| `themes/transportny/themev2.js` | `src/themes/transportny/themev2.js` | authoring-graphs, traversing-report-pages |
| `themes/transportny/TransportNY Design System/dms_design_system_v2/pages/npmrds-picker-modals.html` | same path under `src/themes/transportny/` | traversing-report-pages |
| `themes/mny/design/pages/lhmp/scale-filter.html` | `src/themes/mny/design/pages/lhmp/scale-filter.html` | authoring-graphs |
| `themes/CLAUDE.md` | `src/themes/CLAUDE.md` | using-a-datawrapper-card |
| `plugins/mapeditor/section/` (`index.jsx`, `SymbologyViewLayer.jsx`, `settings/symbologySelector.jsx`) | `src/plugins/mapeditor/section/` | creating-a-map-section, editing-map-symbologies, traversing-report-pages |
| `plugins/mapeditor/MapEditor/` (`index.jsx`, `stateUtils.jsx`, `components/SymbologyViewLayer.jsx`, `components/LayerManager/utils.jsx`, `components/LayerEditor/{typeConfigs.jsx,Controls.jsx,datamaps/index.js}`) | `src/plugins/mapeditor/MapEditor/` | editing-map-symbologies |
| `plugins/qa/pages/` (`overview.js`, `ticket.js`, `tickets.js`, `helpers.js`) | `src/plugins/qa/pages/` | live-cross-view-joined-section |
| `research/npmrds-reports/report-spec.md` | `research/npmrds-reports/report-spec.md` (dms-template root) | creating-reports, authoring-graphs |
| `documentation/internal-datasets-overview.md` | `src/dms/packages/dms/src/patterns/datasets/internal-datasets-overview.md` | uploading-gis-and-tabular-datasets |

## From P1

| Example | Copied from | Used by |
|---|---|---|
| `themes/transportny/qa_skills/tools/builds/build_npmrds_reports.mjs` | `src/themes/transportny/qa_skills/tools/builds/build_npmrds_reports.mjs` | modal-section-group |
| `themes/transportny/qa_skills/tools/cr_sync.mjs` | `src/themes/transportny/qa_skills/tools/cr_sync.mjs` | modal-section-group |
| `themes/mny/scripts/patch_county_prioritization_guide.mjs` | `src/themes/mny/scripts/patch_county_prioritization_guide.mjs` | modal-section-group |
| `voice` | `src/dms/voice` | writing-site-copy |
| `themes/lab_brand` | `src/themes/lab_brand` | writing-site-copy |
| `plugins/wcdb/theme/voice` | `src/plugins/wcdb/theme/voice` | writing-site-copy |
| `plugins/weather_analytics/voice` | `src/plugins/weather_analytics/voice` | writing-site-copy |
| `themes/transportny/scripts/report_probe.mjs` | `src/themes/transportny/scripts/report_probe.mjs` (copied in P2) | using-the-admin-theme-editor |
| `themes/tessera/design_system_v2` | `src/themes/tessera/design_system_v2/` (a personal email in the mockups replaced by `user@example.org`) | designing-a-dms-design-system, translating-design-system-to-dms-theme, creating-pages-from-a-design-pattern |
| `themes/tessera/tessera-theme.js` | `src/themes/tessera/tessera-theme.js` | translating-design-system-to-dms-theme, creating-pages-from-a-design-pattern |
| `themes/CLAUDE.md` | `src/themes/CLAUDE.md` | designing-a-dms-design-system, translating-design-system-to-dms-theme, transcribing-a-design-card-to-dms |
| `research/dms product/brand-tessera.md` | `research/dms product/brand-tessera.md` | designing-a-dms-design-system |
| `research/dms product/brand-lingua.md` | `research/dms product/brand-lingua.md` | designing-a-dms-design-system |
| `themes/transportny/themev2.js` | `src/themes/transportny/themev2.js` | translating-design-system-to-dms-theme, implementing-an-auth-login-page |
| `themes/transportny/icons.jsx` | `src/themes/transportny/icons.jsx` | managing-design-system-icons, translating-design-system-to-dms-theme |
| `themes/mny/design/ds-nav.js` | `src/themes/mny/design/ds-nav.js` | designing-a-dms-design-system |
| `themes/avail/theme.js` | `src/themes/avail/theme.js` | designing-a-dms-design-system, translating-design-system-to-dms-theme |
| `plugins/wcdb/theme` | `src/plugins/wcdb/theme/` (without its `scripts/` ETL folder; private emails in the design-system pages replaced by `example.*` addresses) | designing-a-dms-design-system, translating-design-system-to-dms-theme, implementing-an-auth-login-page, transcribing-a-design-card-to-dms, card-layout, managing-design-system-icons |
| `documentation/THEMING_GUIDE.md` | `src/dms/packages/dms/src/ui/THEMING_GUIDE.md` | translating-design-system-to-dms-theme |
| `documentation/dms-cli/README.md` | `src/dms/packages/dms-cli/docs/README.md` | creating-pages-from-a-design-pattern |
| `documentation/dms-cli/EXAMPLES.md` | `src/dms/packages/dms-cli/docs/EXAMPLES.md` | creating-pages-from-a-design-pattern |
| `documentation/dms-cli/TYPES.md` | `src/dms/packages/dms-cli/docs/TYPES.md` | creating-pages-from-a-design-pattern |
| `plugins/deploys/pages/helpers.js` | `src/plugins/deploys/pages/helpers.js` | card-layout |
| `scripts/wcdb-public/seed-wcdb-public-pages.mjs` | `scripts/wcdb-public/seed-wcdb-public-pages.mjs` | card-layout |
| `themes/mny/design/pages/county-actions/dashboard.html` | `src/themes/mny/design/pages/county-actions/dashboard.html` | card-layout |
| `themes/transportny/qa_skills/tools/builds/build_cr_overview.mjs` | `src/themes/transportny/qa_skills/tools/builds/build_cr_overview.mjs` | card-layout |
| `themes/transportny/qa_skills/tools/builds/build_npmrds_home.mjs` | `src/themes/transportny/qa_skills/tools/builds/build_npmrds_home.mjs` (dev credentials in its header comments replaced by `$DMS_EMAIL`/`$DMS_PASSWORD`) | card-layout |
| `themes/avail_site/v1/scripts/icons-sync.mjs` | `src/themes/avail_site/v1/scripts/icons-sync.mjs` | managing-design-system-icons |
| `themes/avail_site/v1/scripts/icons-audit.mjs` | `src/themes/avail_site/v1/scripts/icons-audit.mjs` | managing-design-system-icons |
| `themes/avail_site/v1/scripts/_icons_lib.mjs` | `src/themes/avail_site/v1/scripts/_icons_lib.mjs` | managing-design-system-icons |
| `themes/transportny/TransportNY Design System/dms_design_system_v2/ (part)` | `src/themes/transportny/TransportNY Design System/dms_design_system_v2/` — only `README.md`, `ds-nav.js`, `theme`, `design-system`, `pages/_shared.css`, `pages/freight-atlas-home.html`, `pages/login.html`, `pages/map-21-system-performance.html`; the full folder is 90 MB (report screenshots, assets), so the rest stays put | designing-a-dms-design-system, translating-design-system-to-dms-theme, managing-design-system-icons, implementing-an-auth-login-page, transcribing-a-design-card-to-dms |
| `themes/tessera/design_system_v6/ (part)` | `src/themes/tessera/design_system_v6/` — only `pages/qa-configure.html`, `pages/qa-overview.html`, `pages/qa-page.html`, `pages/qa-report-issue.html`, `pages/qa-ticket.html`, `pages/qa-tickets.html`, `pages/_qa.css`, `pages/_qa-review.js`, `_shared.css`, `ds-nav.js` (the QA mockups and what they link) | transcribing-a-design-card-to-dms |
