# Pattern-type registry

How the DMS library turns a pattern row's `pattern_type` into routes, and how a host app adds its own
pattern types. Added 2026-10-08 (`planning/tasks/current/pluggable-patterns-mapeditor-extraction.md`);
the admin, publish, CLI and server hooks came with the qa move, 2026-10-14
(`planning/tasks/completed/pluggable-patterns-qa-extraction.md`).

Every extension point, pattern types' and the rest (themes, server plugins, the CLI), is listed in
[extension-points.md](./extension-points.md).

## The model

Every pattern type, built-in or app-supplied, is one **definition** in a module-level registry
(`packages/dms/src/patterns/registry.js`):

| API (exported from the library entry) | Does |
|---|---|
| `registerPatternTypes({ [name]: definition })` | Adds or replaces types. Throws if `siteConfig` isn't an array; warns (dev) when a name is replaced. |
| `getPatternType(name)` | One definition, or `undefined`. |
| `listPatternTypes()` | All definitions, sorted by `admin.order`, then registration order. |

The built-ins (`page`, `datasets`, `auth`, `admin`) register in `patterns/index.js`. A host app
registers its own **at module scope in a module that both its client entry and its SSR entry import**,
before `DmsSite` / `createSSRHandler` build routes. dms-template does this in `src/plugins/index.js`,
imported by `src/App.jsx` and `src/entry-ssr.jsx`.

## Every pattern declares at least one format — REQUIRED

**A pattern type must declare a format for every DMS row kind it stores, and therefore at least one
— even a pattern that only saves its own configuration.** A format is how the pattern says *where in
DMS its data lives and what shape it has*. A row kind with no format is a row nothing can describe:

| without a format | consequence |
|---|---|
| no attribute metadata | no generic editor can render the row; every view of it must be bespoke |
| no `permissionDomain` | **no grants editor** — the Access editor has nothing to offer, so the row can only ever be granted `*` |
| no `dms-format` attributes | nothing declares which rows own which, so `childRefs` and the row-auth parentage walk fall back to the type path |

### Where it is declared: `siteConfig`, not the registry

Each `siteConfig` function returns `format` on its config object. This is already the convention —
**five of seven pattern types do it** — and it is the single declaration site. There is deliberately
no `format` key on the registry definition; a second place to declare the same thing is the problem,
not the fix.

```js
// page/siteConfig.jsx
const format = initializePatternFormat(cmsFormat, app, type);   // binds app + `{instance}|page`
return { siteType, format, ... }
```

The base format stays a plain module (`page.format.js`, `datasets.format.js`, `admin.format.js`,
`mapeditor.format.js`), so anything needing the UNBOUND shape — deriving a pattern's auth verbs, for
instance — imports that module directly rather than calling a mount-time function. Binding only
rewrites `app` and prefixes `type`; it never touches `permissionDomain`.

### `siteConfig` is an ARRAY, and each entry may carry its own format

A pattern type owning several row kinds says so by exporting several configs. `admin` is the worked
example:

| config | format | row kind |
|---|---|---|
| `adminConfig` | `cloneDeep(adminFormat)` | the **site** row (`{instance}:site`) |
| `patternConfig` | `cloneDeep(pattern)` | the **pattern** row |

So a pattern's formats are the union over every `siteConfig` entry, each entry's own format plus its
`registerFormats` tree, keyed by row kind. **Multiple configs imply exclusive sets of pages.**

**If two configs declare a `permissionDomain` for the same row kind, the LATER entry in the array
wins.** That is a configuration error and nothing enforces it (owner, 2026-10-30) — last-wins is the
documented resolution so the behaviour is predictable, not a licence to rely on it.

### Patterns that do not satisfy this today

| pattern | state |
|---|---|
| `qa` | `siteConfig` returns **no** `format`. Its data is declared instead as dataset sources (`QA_DATASETS`, created by `admin.afterCreate`) — a format-equivalent by another route, described by the source's attributes and governed by the datasets pattern's source `permissionDomain`. |
| `chat` | `siteConfig` returns **no** `format`. Its tier-1 rows, `{instance}\|channel` and `{instance}\|member` (`src/plugins/chat/channels.js`), are ordinary DMS rows in the app's main table, written through plain `dms.data` calls, and described by nothing — no format, and `chat/index.js` declares no `childRefs`. Note the pattern DOES declare `MESSAGE_ATTRIBUTES` for its tier-2 `:data` rows, so the two tiers are not described consistently within one pattern. (The tier-2 split — messages in per-channel `:data` tables, read a window at a time — is a deliberate and sound design; only tier 1 is at issue.) |
| `auth` | returns `format: {app, attributes: []}` at both of its config sites — a stub with **no attributes**, describing no row. Honest about storing nothing, but if the auth pattern keeps configuration on its own row, those fields belong here. Neither config declares a `permissionDomain`. |

## The definition

```js
{
  siteConfig,            // REQUIRED: array of config functions (the built-ins' siteConfig.jsx contract)
  label,                 // display name: pattern-type select, Add Pattern card
  description,           // one line on the Add Pattern card
  admin: {
    addable,             // offered in the pattern-type select and as an Add Pattern card
    order,               // position in those lists and the Sites table's type chips
    defaultName,         // the picker's suggested pattern name
    usesDmsEnv,          // the pattern's Settings show the dmsEnv picker
    duplicable,          // default true; false hides Duplicate and patternActions denies it
    beforeCreate,        // async ({ falcor, app, instance, row, siblings }) → { problem } | { row }
    afterCreate,         // async ({ falcor, app, siteId, siteInstance, patternId, instance, row, siblings })
    editorTabs,          // [{ name, path, icon, component }]: Pattern Editor tabs after Overview
    settingsPages,       // [{ name, path, icon, order, component, can, forTenant }]: sub pages of the app's Settings
  },
  onPagePublish,         // async ({ page, pattern, sitePatterns, type, app, baseUrl, apiLoad, apiUpdate })
  providesDatasources,   // its rows become internal datasources (CMSContext.datasources → source pickers)
  pageComponents,        // { elementType: entry } handed to the page pattern's registerComponents
  defaultTheme,          // every theme object the pattern uses → mounted at theme[themeKey ?? name]
  themeKey,              // only for a type whose key predates the registry (page → 'pages')
  registerFromTheme,     // (theme) => void, called with every theme the site loaded, at route build
}
```

### What each piece drives

- **Routing:** `pattern2routes` (`render/spa/utils/index.js`) calls `getPatternType(row.pattern_type)
  ?.siteConfig` for each pattern row and mount. A row whose type isn't registered is skipped, with one
  dev warning per type. Every config function also receives `sitePatterns` (the site's raw pattern
  rows), so a pattern or a section it ships can find other patterns by type.
- **Admin:** the `pattern_type` select options (a getter in `admin.format.js`), the Add Pattern picker
  cards (`AddPatternPicker.jsx`), the Sites table pill (`typePill<Type>`, else `typePillDefault`, else
  `typePillUnknown`) and chip order (`editSite.jsx`), and the Settings dmsEnv picker
  (`patternEditor/default/settings.jsx`).
  - **Creating a pattern** (`editSite.jsx`, and the generic `patterns` field editor
    `components/patternList.jsx`): `admin.beforeCreate` runs before the row is written. It may refuse
    (`{ problem }`, shown to the user) or hand back the row to write (`{ row }`, e.g. initial settings).
    `admin.afterCreate` runs once the site row listing the new pattern is saved (e.g. to create the
    pattern's datasets). `patternList.jsx` doesn't know the site row's id, so it runs `beforeCreate`
    only.
  - **`admin.duplicable: false`** hides Duplicate. `patternActions(user, app, site, row, typeAdmin)`
    takes the type's `admin` metadata from its callers, so `dms-manager/auth/admin.js` stays
    import-free.
  - **`admin.editorTabs`** become Pattern Editor tabs (`patternEditor/index.jsx`) and admin menu
    entries (`admin/siteConfig.jsx`). Each tab gets the editor's usual props (`value`, `apiLoad`,
    `apiUpdate`, `falcor`, …) and needs edit-pattern.
  - **`admin.settingsPages`** become sub pages of the app's Settings (`admin/settingsRegistry.js`), for
    settings that belong to the app rather than to one pattern, offered when the site has a pattern of
    the type. Same shape as `registerSettingsPages` (documentation/extension-points.md); `can(ctx)` is
    required and the component gets `{ target: { app, tenant, apiBase, own }, item, onSummary }`.
  - Built-in special cases stay hard-coded: auth/admin routing, the page pattern's own tabs, and
    `permissionOptionsFor`. An app type gets the default pattern-admin permission list.
- **Theme:** `defaultTheme` is set on the library default theme (`ui/defaultTheme.js`) at
  `themeKey ?? name`, or merged with `mergeTheme` if that key already holds a theme, and the merged-theme
  cache is reset (`resetBaseThemeCache`).
  - A site theme styles the pattern under that same key, e.g. `mapeditor.damaMap.container` in
    `src/themes/mny/theme.js`.
  - `ui/defaultTheme.js` itself imports no pattern theme.
  - Admin pages get only a site theme's **`admin`** key over the default theme (`getAdminTheme`), so an
    admin panel a type ships (an editor tab) is restyled under `admin.<key>`, not under the type's own key.
- **Section components:** `pageComponents` go to `registerComponents`, so the page pattern renders them
  like built-ins. The registration is app-wide, whether or not the site has a row of the type.
- **Theme-shipped code:** `registerFromTheme(theme)` runs for every loaded theme, so a site theme can
  ship code for the pattern under its key (e.g. map plugins at `mapeditor.mapPlugins`). It's site-wide,
  whichever pattern selected the theme.
- **Publishing a page:** after the page pattern's Publish writes the page (`pages/edit/editFunctions.jsx`
  `publish`), every registered type's `onPagePublish` runs, not awaited. A failure is logged and never
  touches the publish. The context comes from CMSContext (`pagesPane.jsx`), which also carries the
  page pattern's own row as `pattern`.
- **The CLI's `dms page publish`** runs the host app's hook module, if its config names one:
  `pagePublishHook` in `.dmsrc` (relative to that file) or `DMS_PAGE_PUBLISH_HOOK` (relative to the cwd).
  Its default export gets `{ falcor, config, pattern, page, helpers: { resolvePattern, parseData,
  patternInstance, loadDatasetRows } }`, and the object it returns is added to the command's output. It
  runs in plain Node, so it can't import the library entry; it imports only plain-ESM files of its own
  pattern, and takes everything else from `helpers`.
- **The CLI's app commands:** modules listed in the host app's `.dmsrc` `commands` (each relative to that
  file). Each default export is called as `register({ program, helpers })` before the command line is
  parsed and adds a command group, e.g. `dms qa`. Same rule: plain Node, everything else from `helpers`
  (the CLI's `docs/README.md`, "App commands").
- **dms-server's no-access stub:** a pattern row a user can't read comes back as routing info only. It
  also carries the row's **`public`** settings, whatever the type: what the type chooses to show
  everyone, signed out included. dms-server has no type-specific code. The type writes `public` from
  its own settings whenever they change.

## A built-in example with its own row kinds: `static_app`

`patterns/static_app/` stores two kinds under its instance, `<instance>|file` (an app's files) and
`<instance>|record` (what the app writes through its bridge), each with its own format, rules and
`permissionDomain` (`view-app`/`edit-app`, `use-app`/`manage-records`), and `defaultGrants`
`{public: ['view-app'], authenticated: ['use-app']}`. Its route needs nothing from the router: the app
runs in an iframe on a second origin, so the core never names the type. Guide:
`skills/building-a-static-app.md`.

## What the server learns, and how

dms-server never imports this package. Everything a type declares that the server must read — each
format's `rules`, the type's derived permission vocabulary, its `childRefs`, the formats' attributes —
reaches it as rows of the site's `formats` table, REGISTERED on the server as a step of a deploy:
`packages/dms/scripts/emit-formats.mjs` derives them from the format modules (one per format key,
`datasets+source`, plus `<type>+pattern` for the type's own; `--extra <file>` for a host app's own
types), and `dms-server/src/scripts/register-formats.js --db <config> --app <app> [--file …] [--apply]`
writes them, dry run by default. No client writes that table — not a browser, not the dms CLI
(`dms formats diff` only reads, to check a site). An app-registered type needs its format module
passed as `--extra`, since the emitter cannot see the host app's registrations.

The loading lives in `packages/dms/scripts/format-entries.mjs` (exported as
`@availabs/dms/scripts/format-entries.mjs`): `builtInEntries()`, `extraEntries(files)`, and
`stampPatternRow(row)`, the admin's stamp for a new built-in pattern row made outside the browser
(dms-mcp's `pattern_create`). Its `BUILT_INS` repeat each type's `defaultGrants` from `patterns/index.js`;
`declarations.test.js` checks its stamp equals the registry's.

## Ownership and grants: the three rules

The auth layer (`dms-server/src/routes/auth`) is one walk over a row's parents and one judge over its
kind's rule. A pattern type keeps it that way by following three rules (owner, 2026-11-05; the full
statement is in `CLAUDE.md`, "Ownership and grants"):

1. **A row's parent is its type path's container, or a row inside that container that lists it.** A
   `dms-format` attribute on the parent (`sections`, `sources`, `views`, `patterns`) is the reference;
   saving the parent stamps `data.parent_id` on the children it names. Declare one for every child kind your
   pattern stores, and never point a reference outside the container.
2. **A rule's owners are ancestors.** `owner`, `escape`, `ifOwnerBlank` and every requirement name
   `self`, `parent`, `ancestor:<kind>` or `site`. Registration refuses anything else
   (`deriveAuthRules.js validateAuthRules`). If your pattern wants to lend grants to rows it does not
   own, put the grants on the row that does own them (the way the datasets pattern's live on its env).
3. **A verb is granted where its subject lives.** Verbs over your pattern's own rows go in those rows'
   `permissionDomain`; verbs over the pattern row itself in the `instanceFormat`; verbs over things
   that are not rows of your pattern (users, groups, the site) belong to the site format's domain.

## Section-component registry hooks (generic, any section type)

A section's registry entry (`registerComponents`) may set:

| Field | Effect |
|---|---|
| `managesOwnState: true` | The section wrapper hands element-data back unconverted (`convertOldState`). The section menu takes this section's settings API from its handle's **`settingsAPI`** field instead of the dataWrapper's `dwAPI` (`sectionMenu.jsx`). |
| `derivePageVariables(elementData) → vars[]` | Page variables the section owns are auto-registered (`deriveSectionPageVariables` in `pages/_utils`, used by `getPageVariableRegistry`). Published and draft sections are read, the first entry per searchKey wins, and authored variables win over all of these. |

These replaced the page pattern's old Map-specific branches (name checks, `mapAPI`, the `symbologies`
state sniff, `deriveMapShareVariables`).

## Public building blocks for app patterns

An app pattern imports library code **only through the two entries**, never by deep `src/...` path:

- `~/dms/packages/dms/src` (the main entry) exports the registry functions and `registerComponents`.
  It also exports:
  - `UI`, `Icons`, `ThemeContext`, `getComponentTheme`, `getPatternTheme`, `CMSContext`, `PageContext`,
    `ComponentContext`, `initializePatternFormat`, `lazyComponent`, `dmsColumnTypes`, `getInstance`,
    `formatFunctions`
  - the comparison-series helpers (`resolveComparisonVariants`, `SELF_PARAM_KEY_SENTINEL`,
    `selfParamKey`)
  - the datasets authority helpers (`readAuthority`, `isAuthoritative`, `keyLabel`,
    `singleAuthoritativeViewId`, `sortAuthoritativeFirst`)
  - building blocks added for the qa pattern: `loadThemeFonts`, `registerWidget` (nav widgets), `PageView`, `defaultCheckAuth`,
    `preloadSectionComponents`, `pageSectionTypes`, `applyCreateDefaults`, `lexicalElementData`,
    `headingBodyLexicalState`, `AdminContext`, `getSourceIdsBySlug`, `CHANGE_HISTORY_COLUMNS`
  - six base component themes to build named styles from: `tableTheme`, `inputTheme`,
    `sectionArrayTheme`, `dataBarTheme`, `stackedBarTheme`, `flowStepTheme`
- A type that builds on another type's route config reads it from the registry when its route is built,
  e.g. `getPatternType('page').siteConfig[0]`, rather than importing it.
- `~/dms/packages/dms/src/map` (`map.js`, the map runtime) exports `AvlMap`, `AvlLayer`, `useMapTheme`,
  `useMapLegendTheme` and `getColorRange`. It's a separate entry so the main one doesn't pull the map
  runtime into every page's bundle.

## The worked example: dms-template's map editor

`dms-template/src/plugins/mapeditor/` (`index.js` is the definition):

- The editor routes (`siteConfig.jsx`) author `{instance}|symbology` rows.
- `pageComponents` ship the page pattern's **Map** section (`section/`) and its hidden legacy alias
  `Map: Dama Map`.
- `defaultTheme` mounts `{ damaMap }` at `theme.mapeditor`.
- `registerFromTheme` registers `theme.mapeditor.mapPlugins`.
- The module also exports **`registerMapPlugins({ name: plugin })`** for project-wide plugins. This
  replaced the old `damaMapPlugins` `DmsSite` prop.
- Tests: `src/plugins/mapeditor/mapeditor.test.js`.

## The second worked example: dms-template's qa pattern ("Tickets")

`dms-template/src/plugins/qa/` (`index.js` is the definition) uses every hook the map editor doesn't:

- `admin.addable: true`: registering the type is what offers it in Add Pattern and the Type select.
  There's no env flag; an app that shouldn't offer Tickets doesn't register the pattern. (Until
  2026-10-15 a `VITE_DMS_QA_PATTERN` build flag gated it.)
- `admin.duplicable: false`: a copy would drop the install's own settings and dataset refs.
- `admin.beforeCreate` (`install.js` `qaBeforeCreate`): refuses a taken URL or dataset name, and starts
  the install's switches off.
- `admin.afterCreate` (`qaAfterCreate` → `installQa`): creates the install's datasets.
- `admin.editorTabs`: the lazy Configure tab (`admin/configureTab.jsx`), styled under
  `admin.qaConfigure`.
- `onPagePublish` (`publish.js`): adds a published page to the installs that cover its pattern.
  - `qa/cli/onPagePublish.js` is the same for `dms page publish` (dms-template's root `.dmsrc`
    `pagePublishHook`).
- `qa/cli/commands.js`: the `dms qa` commands (installs, tickets, ticket, set, comment), loaded by the CLI
  from the root `.dmsrc` `commands`.
- `public.qaIntake` (`intake.js`): what the Report an issue widget needs to file from a page an
  ungranted user can see. It's written with every change to the install's datasets or fields.
- The Report an issue nav widget: `registerWidget('ReportIssue', …)` in `siteConfig.jsx`, themed at
  `qa.reportIssue`.
- Tests: `src/plugins/qa/tests/`.
