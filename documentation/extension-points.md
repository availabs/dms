# Extension points: where code from outside the core plugs into DMS

The core (client, server, CLI) holds no knowledge of any app, pattern type or theme
(`src/dms/CLAUDE.md`, "DMS Interprets Data"). Everything app-specific gets in through one of the
points below. **When you add one, add its row here.**

Checked against the code on 2026-11-17; plugin rows added 2026-11-23. Paths: **C** = `packages/dms/src` (client), **S** =
`packages/dms-server/src`, **CLI** = `packages/dms-cli`, **app** = the host app (dms-template). Functions are named
rather than line numbers, which drift.

| Side | Count | Registered by |
|---|---|---|
| Plugins (both sides) | 3 | `registerPlugin(s)` (client), a `register(host)` module (server), the `package.json` `dms` key |
| Client: pattern types | 15 | `registerPatternTypes` and the type's definition keys |
| Client: sections and theme keys | 13 | `registerComponents`/`registerWidget`/…, or keys on a site theme |
| Client: entry props and host files | 9 | `<DmsSite>` props, `lazyComponent`, the SSR entry file, the islands browser entry, the Vite preset's CSS options |
| Server | 6 (+4 parts) | env variables naming a module; `registerWriteCheck`; `defineTable` (telemetry); `req.telemetryRoute`, `req.telemetryApp` |
| CLI | 2 | `.dmsrc` keys |
| Build / deploy | 1 | a script flag |

## An app's Settings sub pages (app-settings-pages.md)

`/list/settings/:sub?` on every app, and the hub's page for a tenant (`/list/tenants/:id/:sub?`), render one list of
sub pages (`patterns/admin/settingsRegistry.js`; `pages/settingsPages.jsx`). Built in: Overview (domains, data
environments, app and icon), Plugins, Storage, Server plugins. Three ways to add one, all into that list: the app
(`registerSettingsPages`, below), a plugin (`host.registerSettingsPages`, under Plugins) and a pattern type
(`admin.settingsPages`, under Pattern types). A path registered twice is ignored with a warning; built-in paths are
reserved.

| Name | Registered by | The core calls it in | It gets / is | App users | For |
|---|---|---|---|---|---|
| Settings sub page | `registerSettingsPages([...])` (exported), at module scope in a module both entries import | C `patterns/admin/settingsRegistry.js` `settingsPagesFor`, read by `patterns/admin/siteConfig.jsx` (the sidenav's Settings group), `pages/siteSettings.jsx`, `pages/tenantOverview.jsx` | `{name, path, icon, order, component, can(ctx), forTenant, ownHeader}`; the component gets `{target: {app, tenant, apiBase, own}, item, onSummary}`; `can` is required | none yet | the app's own settings pages |

## Plugins (dms-plugin-system.md)

A plugin packages any of pattern types, section and column types, format functions, widgets, themes and data
types, with a manifest. The host records what each plugin contributed, so activation per tenant can be checked where
a registry is read. Compiled-in plugins are `default-on` (active unless a site turns them off); run-time ones will be
`opt-in`.

| Name | Registered by | The core calls it in | It gets / is | App users | For |
|---|---|---|---|---|---|
| Client plugin | `registerPlugin(s)` (exported) | C `plugins/index.js`: `register(host)` once; the host's `registerPatternTypes`, `registerSectionTypes`, `registerColumnTypes`, `registerFormatFunctions`, `registerWidgets`, `registerThemes`, `registerDataTypes`, `registerSettingsPages` wrap the registries below; activation read in C `render/spa/utils/index.js` (`isPatternTypeActive`, `pluginDataTypes(activations)`, from the site row's `plugin_activations`) and `patterns/admin/components/AddPatternPicker.jsx` | `{name, version, api, activation, register(host)}`; the host also gives `contexts`, `getPatternType`, `defaultCheckAuth`, and since API 1.1 `getComponentTheme`, `api` (the `uda*` view calls) and `datasets.singleAuthoritativeViewId` (an installed plugin imports nothing from the library; `ui/mergeTheme.js` is pure and may be bundled) | app `src/plugins/wcdb/client.jsx` (the wcdb theme + now_playing pages; installed at run time only, `src/plugins/dev.js` registers it from source under `npm run dev`) | packaging and per-site activation |
| ↳ plugin Settings pages | `host.registerSettingsPages([...])` | C `patterns/admin/settingsRegistry.js` `settingsPagesFor` (only where the plugin is active, from the site's `plugin_activations`; on the hub's tenant page, by its default activation) | as `registerSettingsPages` | none yet | an app's Settings sub pages from a plugin, installed ones included |
| ↳ plugin themes | `host.registerThemes({name: loader})` | C `plugins/registries.js` `withPluginThemes` (used by `resolveThemes`, the admin theme picker, `configureRscClient`); the app wraps its own loader too | `() => Promise<theme>` | weather_analytics | themes from plugins, loaded when a pattern selects them |
| Installed plugin (run time) | a release installed on the server (`POST /_dms/plugins/install`) + a `plugin_activation` row with `enabled` and `version` | C `plugins/load.js` `loadSitePlugins`, called by `render/spa/dmsSiteFactory.jsx` before routes are built (browser: `/_dms/plugins/<name>/<version>/client.js` on the API host; SSR: the version folder, handler config `resolvePluginUrl`) and by the app's `main.jsx` before hydrating; React shared through `plugins/peers.js` | an ES module built by `dms plugin build` | none yet | plugins that ship without an app release |
| ↳ theme plugin built from a draft | a `{site}\|theme_draft` row written over the row API (`manage-themes` on the site row), then `POST /_dms/themes/<app>/drafts/<id>/publish` | S `plugins/themeRelease.js` (check, build, store) and `plugins/themeRoutes.js`; the release is an installed plugin like any other (C `plugins/load.js`; a plugin of themes only switches version in place) | draft data `{ name, theme, files: { "<path>": { content } } }`; the server writes `theme.mjs` (the theme as JSON text only), `classes.txt`, `index.json` | the MCP theme tools (`packages/dms-mcp/src/themes.js`); guide `packages/dms/docs/themes.md` | a theme from an agent or author with no code, bundler or disk (agent-themes-from-chat.md) |
| Server plugin | a data-type module with `register(host)` | S `plugins/index.js` `definitionOf`, from `dama/datatypes/index.js` `registerDatatype` | `{name, version, api, activation, register(host) → definition}`; the host (S `plugins/host.js`, API 1.2) gives `db` (`get`, `clickhouse`, `credentials`, `ready`, `resolveTable`), `metadata` (create, delete, and the only way a plugin changes a source or view row: `updateDamaView`, `mergeDamaViewMetadata`, `updateDamaSource`, `mergeDamaSourceMetadata`), `lineage`, `tasks`, `storage`, `auth`, `dms.controller`: plugin code requires nothing from `dms-server/src` | app `src/plugins/wcdb/server.js` (now_playing, mounted under its `dataType`; installed, or `DMS_DEV_PLUGINS=wcdb` via `data-types/register-datatypes.js`) | the server side of a plugin |
| Isolated server plugin (T2) | an installed release with `"isolation": "process"`, its capabilities in `permissions` and its shape in `server` | S `plugins/store.js` `registerInstalledServerPlugins` → `plugins/isolation/register.js` (never `require`d: run in its own sandboxed process, `isolation/child.js`) | the same `register(host)` module; `host` has only the declared members (`metadata`, `sources`, `tables`, `sql` → `db`, `tasks`, `storage`, `auth`, `lineage`); routes reached through the server's proxy. Guide: `documentation/isolated-plugins.md` |
| Manifest | `package.json` `dms` key; a release's `index.json` | S `plugins/index.js` `validateManifest` | `{api, activation, contributes, entries, permissions}` (+ `files` with size and sha512 in a release) | every converted plugin's `package.json` | what a plugin is, before it is loaded |

## Client: pattern types

`registerPatternTypes` (C `patterns/registry.js`; its contract is the comment at the top of that file). The app
registers `{ mapeditor, qa, chat }` in `app/src/plugins/index.js`, imported by both `src/App.jsx` and
`src/entry-ssr.jsx`. Full guide: [pattern-registry.md](./pattern-registry.md) and
`skills/registering-a-pattern-type.md`.

| Key | The core reads it in | It gets / is | App users | For |
|---|---|---|---|---|
| `siteConfig` (required, array) | C `render/spa/utils/index.js` `pattern2routes` | the config-function contract, plus `sitePatterns` | mapeditor, qa, chat | routes for the type's pattern rows |
| `authOwners` (on the object a `siteConfig` function returns) | C `dms-manager/index.jsx`, `dms-manager/wrapper.jsx`, judged by `dms-manager/auth/can.js` | data: `{ 'ancestor:pattern': authPermissions, site: adminAuthPermissions, … }`, the stored grants of the rows the format's rules name as owners, nearest first. Every route component then gets `can(op, row)` | the starter's Notes example | which rows' grants the browser's permission check reads |
| `defaultGrants` (on a pattern type's registry definition) | C `patterns/registry.js` `stampPatternRow`, on every pattern create | data: group name → permission names a NEW pattern of the type starts with (page: `{ public: ['view-page'] }`). Added only for groups the new row does not name. Nothing seeds a grant anywhere else. |
| ↳ `preload` on a `siteConfig` entry | C `render/dmsPageFactory.jsx` loader, after the route's rows load (server and browser) | `async (falcor, data, request, params, { reload, shown }) → data`; may `throw redirect(…)`. `reload`: the loader is re-reading the page already on screen; `shown`: the loader data on screen then | page (section rows before first render; a link page's redirect) | add to, or redirect from, a route's loader data |
| ↳ `bucket` on a `permissionDomain` verb | C `patterns/auth/access/accessModel.js` `verbBucket` (validated in `patterns/authVocabulary.js`); the server never reads it | `'see' \| 'change' \| 'manage'`; only for a verb whose `implies` is empty, which would otherwise be filed under *change* | none yet (library: `auth-users`, `auth-groups`, `download-source`, `view-source-api`) | where the Access pages' cross-pattern summaries file a capability verb |
| `label`, `description`, `admin.addable/order/defaultName` | C `patterns/admin/components/AddPatternPicker.jsx`, `admin.format.js` | data | all three | the type select and Add Pattern cards |
| `admin.usesDmsEnv` | C `patterns/admin/pages/patternEditor/default/settings.jsx` | bool | mapeditor | shows the dmsEnv picker |
| `admin.duplicable` | C `dms-manager/auth/admin.js`, `patterns/admin/components/patternList.jsx` | bool | qa, chat | `false` hides Duplicate |
| `admin.beforeCreate` | C `patterns/admin/pages/editSite.jsx`, `patternList.jsx` | `({falcor, app, instance, row, siblings}) → {problem} \| {row}` | qa, chat | refuse a new pattern, or give its first settings |
| `admin.afterCreate` | C `patterns/admin/pages/editSite.jsx` (not `patternList.jsx`) | `({falcor, app, siteId, siteInstance, patternId, instance, row, siblings})` | qa, chat | set-up once the site row is saved (qa: its datasets) |
| `admin.editorTabs` | C `patterns/admin/pages/patternEditor/index.jsx`, `patterns/admin/siteConfig.jsx` | `[{name, path, icon, component}]` | qa (Configure) | Pattern Editor tabs |
| `admin.navModes` | C `patterns/admin/pages/patternEditor/menusTab.jsx` | `['main', 'secondary']` or `['secondary']` | page, datasets | Menus tab offers the side nav and top nav editors with these choices (top nav adds `none`) |
| `admin.settingsPages` | C `patterns/admin/settingsRegistry.js` `settingsPagesFor` (offered when the site has a pattern of the type, and the type is active) | `[{name, path, icon, order, component, can, forTenant, ownHeader}]`, as `registerSettingsPages` below | none yet | sub pages of the app's Settings, for settings of the app rather than one pattern |
| `onPagePublish` | C `patterns/page/pages/edit/editFunctions.jsx` `publish` (not awaited; failures logged) | `({page, pattern, sitePatterns, type, app, baseUrl, apiLoad, apiUpdate})` | qa (`publish.js`) | react to the editor's Publish |
| `providesDatasources` | C `render/spa/utils/index.js` | bool | built-in datasets only | the rows become datasources |
| `pageComponents` | C `patterns/registry.js` → `registerComponents` | `{elementType: section entry}` | mapeditor (`Map`) | ship section types |
| `defaultTheme` / `themeKey` | C `patterns/registry.js` (merged onto the default theme at `themeKey ?? name`) | theme object | all three | default styles at `theme.<type>` |
| `registerFromTheme` | C `render/spa/utils/index.js` (every loaded theme, at route build) | `(theme) => void` | mapeditor (→ `registerMapPlugins`) | a site theme ships code for the type |
| `formats`, `instanceFormat`, `childRefs`, `publicRead`, `rulesOn` | C `patterns/registry.js`; stamped by `stampPatternRow`/`stampSiteRow` | format modules | `qa.format.js`, `chat.format.js`, `mapeditor.format.js` | auth vocabulary, rules and parentage for the server (a rule's `adminAlways: true` makes the server refuse `reach.override: false` on that kind's rows: `admin.format.js` site / pattern; `admin-permissions.md` "Reach"; `serverOnly: true` refuses every write of the kind through the row API, `serverOnly: ['edit', 'delete']` those ops only, to everyone under every mode: `plugin`, static_app's `release` and `blob`); a `'<kind>@<name>'` key declares a rule VARIANT, chosen for rows beneath a row whose `data.ruleVariants` names it — chat's `data@chat_message`; `admin-permissions.md` "The row's creator, and rule variants") |
| `public` on the pattern row (data) | S `routes/dms/dms.route.js` (the no-access stub) | whatever the type writes | qa (`intake.js`, `public.qaIntake`) | settings readable by users without a grant, signed out included |

## Client: sections, and theme keys that carry code

Theme keys are registered in `pagesConfig` (C `patterns/page/siteConfig.jsx`) from the page pattern's selected
theme. **The registries are global for the app**, so one pattern's theme affects every pattern.

| Name | Registered by | The core calls it in | It gets / is | App users | For |
|---|---|---|---|---|---|
| Section types | `registerComponents` (exported), a type's `pageComponents`, or theme `pageComponents` | C `patterns/page/components/sections/componentRegistry.js` | `{name: {name, EditComp, ViewComp, controls, defaultState, useDataSource, useDataWrapper, …}}` | theme `pageComponents` in transportny (theme, themev2), wcdb, mny (Header: MNY Data, Footer: MNY Footer, PDFGenerator), tessera v6 | section types; the library's own are Rich Text, Card, Spreadsheet, Filter, Graph |
| ↳ `preload()` | section entry | `componentRegistry.js` `preloadSectionComponents` | `() => Promise` | mapeditor section | load a lazy chunk with the page data |
| ↳ `managesOwnState` | section entry | C `…/sections/components/index.jsx`, `sectionMenu.jsx` | bool; settings through the handle's `settingsAPI` | mapeditor section | the section owns its element-data |
| ↳ `derivePageVariables` | section entry | C `patterns/page/pages/_utils/index.js` | `(elementData) → [{searchKey, …, liveOnly?}]` | mapeditor section | registers page variables. `liveOnly: true`: only live sections read it, so on an islands page a URL change in such keys alone is answered in the browser, with no server render and no remount (`render/islands/islandData.js isLiveOnlyMove`). An authored variable with the same key wins and drops the flag |
| ↳ `serverStatic` | section entry | C `…/sections/staticSections.js` (islands path, `render/islands`; behind `DMS_ISLANDS`) | bool, or `(elementData) → bool` | mny `Header: MNY Data` (no search bar) | the section renders as server HTML with no JavaScript; otherwise it stays live as a section island |
| ↳ `wakeOnUse` | section entry | C `…/sections/staticSections.js` `sectionWakeOnUse` (marked on the capture by `CapturedSection.jsx`; honoured by `render/islands/IslandHost.jsx`) | bool, or `(elementData) → bool`; ignored when `serverStatic` already holds, and dropped for a section whose rows load in the browser (`useDataLoader`) | Spreadsheet | the section keeps its server HTML, and its code is not loaded, until the reader points at, focuses or touches it, or the page's state changes; then it mounts as an island |
| ↳ `serverIsland` | section entry | C `…/sections/staticSections.js` | `false` refuses | PDF Generator | a type that can't run as a section island keeps its page on today's path |
| Section menu groups | theme `sectionMenuExtensions` or `registerSectionMenuExtensions` (exported) | C `…/sections/sectionMenu.jsx` | `{componentName: builder[]}`; builder `(ctx) → itemGroup[]` | transportny (`npmrdsMeasureMenu`) | extra settings-menu groups for a section type |
| Section header content | theme `sectionHeaderExtensions` or `registerSectionHeaderExtensions` (exported) | C `…/sections/section.jsx` | the same ctx → ReactNode(s) | transportny (`npmrdsQuickControls`) | inline content in a section's header |
| Column types | theme `columnTypes` (`registerColumnType` isn't exported) | C `ui/columnTypes/index.jsx` | `{name: {EditComp, ViewComp, cardHints?, interactive?}}`; `cardHints` read by Card; `interactive: true` keeps a Card holding it live on an islands page | wcdb, landbank, mny, tessera | custom cell types for Card / Spreadsheet |
| Format functions | theme `formatFunctions` (`registerFormatFunction` isn't exported) | C `…/dataWrapper/utils/utils.jsx` | `{name: fn \| {fn, label, preserveSpaces}}` | wcdb (`airingLabel`) | entries in the Format control |
| Nav widgets | `registerWidget` (exported) or theme `widgets` | C `ui/widgets/index.jsx`; placed by `ui/components/Layout.jsx` | `(name, {label, component, internal, settings})`; the component gets the slot's `options`; `settings` ([{key, label, placeholder?, help?}]) are the options an author sets per slot in Pattern Editor → Menus; a slot entry's `groups` limits who sees it (Layout) | `app/src/widgets.js` (`NavCta`), qa (`ReportIssue`); theme key in wcdb, weather_analytics, tessera v6, transportny v2 | components a theme places in the top or side nav |
| Icons | theme `Icons` | C `ui/components/Icon.jsx`, the icon pickers | `{name: Component}` | most themes | the icon set, by name |
| Graph legend unit | theme `avlGraph.resolveLegendUnit` (a function) | C `ui/components/graph_new/index.jsx`, `…/ComponentRegistry/graph_new/config.jsx` | `(display) → unit` | transportny themev2 | the legend title's default unit |
| Footer section type | theme `pages.footerSectionType` (a section type's key) | C `patterns/page/pages/_utils/index.js` `sectionsEditBackill` / `sectionsBackill` | `'Footer: MNY Footer'` | mny | the section a page's Footer setting adds when an old page gets section groups; none when unset (the library has no footer type since 2026-11-25) |

## Client: entry props and host files

| Name | Registered by | The core reads it in | It gets / is | App users | For |
|---|---|---|---|---|---|
| `themes` | `<DmsSite themes>`, `createSSRHandler({themes})` | C `render/spa/dmsSiteFactory.jsx`; `.ALL_NAMES` in the theme editor | `(names[]) → Promise<{name: theme}>` | `app/src/themes/index.js` | code themes |
| `damaDataTypes` | `<DmsSite damaDataTypes>` | C `patterns/datasets/siteConfig.jsx` `expandDamaDataTypes`, `CreatePage.jsx`, `SourcePage.jsx` | `{sourceType: {sourceCreate, defaultPages, <page>: {name, path, component}}}`; components get `{source, newVersion, baseUrl, context}` | `app/src/data-types.js` (from `data-types/*/pages`) | each data type's create and view pages |
| `routes` | `<DmsSite routes>` | C `render/spa/dmsSiteFactory.jsx` | react-router routes | none | extra app routes |
| `authWrapper` | `<DmsSite authWrapper>` | C `render/dmsPageFactory.jsx` (default `withAuth`) | a HOC | none | replaces the auth wrapper |
| `lazyComponent(id, loader)` | function (exported) | C `render/ssr2/handler.jsx`; the client's `preloadLazyComponents` (`app/src/main.jsx`) | a stable id and a dynamic import | qa, mapeditor | code-split components that stay SSR- and hydration-safe |
| `islandsView` on a route (`DMS_ISLANDS`) | a pattern type's `siteConfig` route | C `patterns/page/pages/view.jsx` `captureIneligible` (the key reaches the view through the dms-manager wrapper's props; `render/dmsPageFactory.jsx` puts it on the route's `handle`; `render/ssr2/handler.jsx` `captureRender` runs the pass) | a key naming the view: `'page-view'` | the page pattern's view route (core) | the route may be served as static HTML with islands (`static-html-islands.md`) |
| Islands browser entry (`DMS_ISLANDS`) | the app's client build lists `render/islands/entry.browser.jsx` as a second Rollup `input`, sets `build.manifest`, and defines four aliases to its own modules: `@dms-host/themes`, `@dms-host/api-host`, `@dms-host/widgets`, `@dms-host/plugins` (shapes in `render/islands/README.md`; `plugins` is `{ [plugin name]: () => import(entry) }`, and a page loads only the plugins its live sections need, named by the server from what each plugin registered: `plugins/registries.js` `pluginsOfSections`). Optional: `output.chunkFileNames` naming a plugin's entry chunk `plugin.<name>-<hash>.js` lets the server preload it | S `render/ssr2/express/setup.mjs` reads `<clientDir>/.vite/manifest.json` and swaps the entry script into the page template; C `render/islands/entry.browser.jsx` | no entry code in the app; a build without the entry leaves the flag off | `app/vite.config.js` | pages served as static HTML with islands (static-html-islands.md) |
| SSR entry | the file `src/entry-ssr.jsx` (built to `<DMS_DIST_DIR>/server/entry-ssr.js`), default export `createHandler(config)` | S `index.js` → C `render/ssr2/express/setup.mjs` | `{apiHost, siteConfig, pgEnvs, isMultiTenant, rootDomain}` | `app/src/entry-ssr.jsx` | the app's server render |
| CSS class list (`dms({ css })`) | the app's `vite.config.js`: `dms({ css: { input, themes, themesDir, wrapTheme, plugins, apiHost, buildDir } })` from `@availabs/dms/vite`, or `dmsCssCandidates(options)` on its own; `css: false` turns it off | C `../vite-css.js` `evaluateThemes` (build time: loads the `themes` module, runs each theme through `wrapTheme`, loads the `plugins` module) → S `css/siteCss.js` reads `<client>/.dms/css-candidates.json` | `themes`: a module whose default export maps names to themes or loaders, or a `themeLoaders` export; `wrapTheme`: `{ module, export }` of a function `theme → theme` | `app/vite-plugins/dmsCssCandidates.js` (its own folders, `withLegacyUi`); the starter uses the defaults | per-site CSS compiled by the server for any app (agent-themes-from-chat.md P1) |

## Server (dms-server)

| Name | Registered by | The core calls it in | It gets / is | App users | For |
|---|---|---|---|---|---|
| Data type plugins | env `DMS_EXTRA_DATATYPES` (a CJS module) | S `index.js` → `dama/datatypes/index.js` `registerDatatype` | default export `({registerDatatype})`; a definition is `{workers, routes, openRoutes, schedulables, rules}` | `app/data-types/register-datatypes.js` (22 plugins); set in `Dockerfile` and `Dockerfile.ssr` | the server side of app data types |
| ↳ `workers` | the definition | S `dama/tasks/index.js` | `(context{task, pgEnv, db, dispatchEvent, updateProgress})` | most plugins | queued task handlers |
| ↳ `routes` | the definition | S `dama/datatypes/index.js`, mounted at `/dama-admin/:pgEnv/<name>` behind the write gate (`openRoutes` exempt) | `(router, helpers)`; helpers built in S `index.js` (`queueTask`, `createDamaSource`, `requireUser`, `requireCan`, `authorize*`, `getDb`, `storage`, …) | most plugins; `openRoutes` only analytics | REST endpoints |
| ↳ `schedulables` | the definition | S `dama/tasks/schedules.js` | `{label, defaultCron, params, buildDescriptor, preflight}` | npmrds, npmrds_raw, transcom, excessive_delay, work_zone, mny actions_cleaned | cron-scheduled runs |
| ↳ `longRoutes` | the definition | S `dama/datatypes/index.js` `isLongRoute`, read by the request-timeout middleware in S `index.js` | `['METHOD /path']` | routing (`/trsp-memory*`) | routes that run past the 30 s request timeout |
| ↳ `start` / `stop` | the definition | S `dama/datatypes/index.js`: `start(helpers)` after every route is mounted (not awaited); `stopDatatypes()` for a reload | functions | routing (the graph warm-load) | a data type's own background work |
| ↳ `rules` | the definition → `registerRule` | S `dama/rules/index.js` | `{label, params, key, validate, install, uninstall, status, …}` | none (the core has `auto_number`, `point_from_lat_lon`) | source-table rule templates |
| Row-kind write check | `registerWriteCheck(kind, {keys, check})` (S `routes/dms/write-checks.js`), from a server module at start | S `routes/dms/dms.route.js` `dms.data.create` / `dms.data.edit` (after the auth guard; an edit only when it touches `keys`), `dms.data.massedit` (refused for a checked key) | `async ({op, app, type, data, stored}) → data`; throws (400) to refuse | the plugins module: `plugin_activation` (`plugins/store.js` `activationWriteCheck`: the version installed, or the current one written); `theme_draft` (`plugins/themeRelease.js` `draftWriteCheck`: a draft with problems refused, one per name); static_app's `blob` (one per sha256, the server's sum) and `release` (always refused: the publish endpoint writes them) in `app_content/releases.js` | validating or completing what is written to a row kind, whoever writes it |
| Telemetry table | `defineTable(name, spec)` (S `telemetry/index.js`), at require time, from core or server-plugin code | S `telemetry/index.js` creates the table (and its `_hourly` rollup, added columns included) on the next flush; `telemetry/jobs.js` rolls it up and prunes it | spec `{kind: 'aggregate', key, measures, histograms, retention}` or `{kind: 'append', columns, retention}`; then `count` / `observe` / `append` on the hot path (O(1), never throws) | none yet (core: `writer_stats`, `http_metrics`, `process_metrics`, `pool_metrics`; E3–E5 of `plat_observability` add more) | a metric or event table without its own SQL, batching, retention or backup handling (`documentation/telemetry.md`) |
| Telemetry route of a request | a middleware that answers without an Express route sets `req.telemetryRoute = { kind, route }` (or mounts S `telemetry/http.js` `mark(kind)` where every request still unanswered is its own) | S `telemetry/http.js` `routeOf`, at the response's `finish` | `kind` (`site`, `ssr`, a data type's own); `route` a template or null (a file extension is then keyed by class: `[static js]`); never a raw path | core: S `sites/index.js` (`site`), the SSR mount in S `index.js` (`ssr`) | request rate, errors and latency of routes Express doesn't know (E2) |
| Telemetry app of a request | a handler that knows its site but has no `:app` param or `X-DMS-App` sets `req.telemetryApp = app` before it answers | S `telemetry/http.js` `appOf`, at the response's `finish` (read first) | the app name | core: `/track/visit` in S `index.js` | the request's rows (`http_metrics`, slow samples) carry the site instead of `''` (E3) |
| Static app content origin | the `static_app` pattern (built in); env `DMS_APP_CONTENT_PORT` / `DMS_APP_CONTENT_ORIGIN` | S `index.js` → `app_content/index.js` `mount` (route `GET /_app_content/origin`, the `file` / `blob` / `release` write checks, the release routes `/_dms/apps/:app/static/:instance/{live,publish,releases,rollback,preview}` in `app_content/releases.js`) and `listen` (a second listener serving `/_app/...`, `/_app_v/...`, `/_app_preview/...`; one origin per app when `DMS_APP_CONTENT_ORIGIN` is a `{app}` template) | an app's `<instance>\|file` rows, read signed out (or its live release's `blob` rows once published); `<instance>\|record` rows through the host's bridge (C `patterns/static_app/bridgeHost.js`) | none yet (examples/hello) | apps written as plain files, run on their own origin (`skills/building-a-static-app.md`) |
| Page-delete hook | env `DMS_PAGE_DELETE_HOOK` (a CJS default export) | S `index.js` → `routes/dms/dms.controller.js` `setPageDeleteHook`; runs in `cascadePageDelete` after the commit, failures logged | `(row, {userId, reqMeta, dms_db, resolveTable, jsonField, dbType, splitMode})` | `app/hooks/register_page_delete_hooks.js` → `npmrds_report_page_delete_hook.js` (removes a deleted report's row from the reports dataset); set in `Dockerfile` | an app side effect when a page row is deleted |
| Write hook | env `DMS_WRITE_HOOK` (a CJS default export) | S `index.js` → `writeHook.js` `setWriteHook`; `runWriteHook` from `notifyAll`, after the commit of every Falcor and `/sync/push` row write; not awaited, failures logged | `({action, app, type, id, data, revision}, {controller, authDb, push})` | `app/hooks/register_write_hooks.js` → `src/plugins/chat/server/notify.cjs` (Web Push for chat messages and mentions); set in `Dockerfile` and `Dockerfile.ssr` | an app side effect after a row is written |

## CLI

| Name | Registered by | The core calls it in | It gets / is | App users | For |
|---|---|---|---|---|---|
| Page-publish hook | `.dmsrc` `pagePublishHook` (relative to the file) or env `DMS_PAGE_PUBLISH_HOOK` (relative to the cwd) | CLI `src/commands/page.js` `runPublishHook` | default export `({falcor, config, pattern, page, helpers})`; its return is added to the output | the app's root `.dmsrc` → `src/plugins/qa/cli/onPagePublish.js` | `dms page publish` side effects (QA page tracking) |
| App commands | `.dmsrc` `commands` (paths relative to the file) | CLI `bin/dms.js`, before parsing | default export `register({program, helpers})` | the app's root `.dmsrc` → `src/plugins/qa/cli/commands.js` (`dms qa`) | the app's own command groups |

## Build / deploy

| Name | Registered by | Read by | App users | For |
|---|---|---|---|---|
| Host format modules | `--extra <file>` on `packages/dms/scripts/emit-formats.mjs` or S `scripts/register-formats.js` (the type is the file name before its first dot, or `--extra <type>=<file>`; `*.childRefs.js` adds childRefs). In an npm app, `npx dms-server formats` passes the format files of every plugin in `src/plugins` | the server's `formats` table | the qa, chat and mapeditor format files (qa's is the documented example; no script runs it automatically) | the server learns a host type's auth vocabulary, rules and childRefs |

## Owned by a host pattern (not the core, same kind)

| Name | Registered by | App users | For |
|---|---|---|---|
| Map plugins | `registerMapPlugins` (`app/src/plugins/mapeditor/MapEditor/pluginRegistry.js`), or theme `mapeditor.mapPlugins` through the type's `registerFromTheme` | transportny theme (routecreation, macroview, routing, detour) | map editor and Map section plugins |

## Known gaps (2026-11-17)

- **The tenant hub's image doesn't load the page-delete hook.** `Dockerfile.ssr` (the hub's image) neither copies
  `hooks/` nor sets `DMS_PAGE_DELETE_HOOK`; `Dockerfile` (the main server, deploy.sh) does both. The hook's only user
  is TransportNY's NPMRDS reports, so it matters only if those run on the hub. Not being fixed (owner, 2026-11-17).
- **`avlGraph.resolveLegendUnit`** was in no doc until this list.
- **`registerColumnType` and `registerFormatFunction` aren't exported** from the library entry. The theme keys are the
  only public route to them.
- **Theme-key registrations are global** (see "sections, and theme keys" above).

## Left out on purpose

Internal, with no outside caller: the worker runner's handler map (`DAMA_WORKER_PATH` / `DMS_WORKER_PATH`), the DMS
task registry, `afterAuthCall`, `_setSyncAPI`, `setRootDomain` / `setDomainAliases`, and `dmsSiteFactory`'s
`onResolvedSyncApp` / `onResolvedSiteData` (only the core's SSR handler uses them). Conventions the core reads but
that hold no code: the built-sites folder `<checkout>-sites`, theme rows in the database, the app's Vite plugins.
