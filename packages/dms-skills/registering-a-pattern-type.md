# Registering a pattern type from the host app

**Outcome:** a pattern type (routes, admin listing, theme, and optionally section types and plugins)
that lives in your app rather than in the DMS library, and behaves exactly like a built-in.

Reference: [`pattern-registry.md`](./examples/documentation/pattern-registry.md) (a copy of the
library's doc). Worked examples, copied from dms-template's plugins:
- [`examples/plugins/mapeditor/`](./examples/plugins/mapeditor/): the map editor, which also ships the
  page pattern's Map section.
- [`examples/plugins/qa/`](./examples/plugins/qa/): the Tickets pattern, which uses the admin, publish,
  CLI and server hooks below.

## CLI / connector

A pattern type is code: none of this goes through the connector, which works with the pattern types an app already has.

| Step | CLI (repo or app folder) | Connector tool |
|---|---|---|
| Write the plugin and definition ([§1](#1-put-the-pattern-in-the-app), [§2](#2-write-the-definition)) | files in the app's `src/plugins/<name>/` | not through the connector: code in the app repo |
| Check the manifest | `dms plugin validate <dir>` (`dms plugin build`, `dms plugin pack` for a server-installed plugin) | not through the connector: code in the app repo |
| Register its formats ([Permissions](#permissions)) | `npm run formats -- --apply` (the server's `register-formats.js`) | not through the connector: a server step |
| Add a pattern of the new type | Admin → Add pattern | not through the connector: `pattern_create` adds pages patterns, `static_app_create` static apps |
| Verify ([§6](#6-verify)) | the dev server, a browser | `page_screenshot { path }` once it is served |

## 1. Put the pattern in the app

An app pattern type ships as a **plugin** — one package that can carry themes, pattern types (with their
section components) and data-types, registered through the library's plugin host (`registerPlugins`). In the
app it is one folder under `src/plugins/`, beside the app's other plugins (dms-template's registry file:
[`examples/plugins/index.js`](./examples/plugins/index.js)).

```
src/plugins/
├── index.js            ← registers every plugin (imported by App.jsx AND entry-ssr.jsx)
└── <name>/
    ├── plugin.js       ← { name, version, api, activation, register(host) }: registers the definition
    ├── package.json    ← the manifest under a `dms` key (`dms plugin validate src/plugins/<name>`)
    ├── index.js        ← the definition (default export) + any registration API you expose
    ├── siteConfig.jsx  ← export default [configFn, …], the same contract as the library's built-ins
    ├── defaultTheme.js ← { <themeObject>: …, … }, every theme object the pattern's components read
    └── …
```

- Import library code **only** from the library entry — `@availabs/dms` in a starter app; in dms-template
  the alias `~/dms/packages/dms/src` (or `~/dms/packages/dms/src/map` for the map runtime). Never use deep
  paths into the library.
- If something you need isn't exported, add it to the library entry: that file *is* the interface.
- Gate: no relative import in `src/plugins/<name>/` leaves the folder.

## 2. Write the definition

```js
// src/plugins/<name>/index.js
import siteConfig from './siteConfig'
import defaultTheme from './defaultTheme'

export default {
  siteConfig,
  label: 'My Pattern',
  description: 'One line for the Add Pattern card',
  admin: { addable: true, order: 70, defaultName: 'My Pattern', usesDmsEnv: false },
  defaultTheme,                       // → theme.<name>; site themes override under <name>
  // pageComponents: { 'My Section': MySectionConfig },   // optional: new page section types
  // registerFromTheme: theme => …,                       // optional: code a site theme ships under <name>
}
```

## 3. Register it, for both entries

```js
// src/plugins/<name>/plugin.js
import definition from './index'
export default {
  name: '<name>', version: '1.0.0', api: '^1.0', activation: 'default-on',   // or 'opt-in': off until a tenant activates it
  register(host) { host.registerPatternTypes({ <name>: definition }) },
}

// src/plugins/index.js
import { registerPlugins } from '~/dms/packages/dms/src'
import myPattern from './<name>/plugin'
registerPlugins([/* …the others, */ myPattern])
```

The app's client entry and its SSR entry both `import './plugins'` (dms-template already does: see
[`examples/app/App.jsx`](./examples/app/App.jsx) and [`examples/app/entry-ssr.jsx`](./examples/app/entry-ssr.jsx)). If only
the client registers a type, SSR silently skips its rows. The host records what each plugin contributed, so a
tenant's `plugin_activations` can switch an opt-in plugin's pattern type on (or a default-on one off).

## 4. Theme it

- Read your theme through `getComponentTheme(themeFromContext, '<name>.<themeObject>')`, spreading your
  local default first. This is the same idiom as every library component.
- **`ThemeContext`'s value is `{ theme, UI, getComponentTheme }` — destructure it.**
  `const { theme: themeFromContext = {} } = useContext(ThemeContext) || {}`. Passing the whole context
  object to `getComponentTheme` fails silently: your own defaults still render, so it looks right, and
  a site's overrides are simply never applied.
- Site themes override under the same key:
  `{ <name>: { <themeObject>: { wrapper: '…' } } }`.
- **Each component the pattern ships registers its own default theme.** One `<Component>.theme.js`
  beside each component, composed into `defaultTheme.js` under the pattern's key — the shape
  `qa`'s `reportIssue` uses. Keep those files to layout and the few text bits the shared parts don't
  draw: everything a `UI.*` primitive renders should be left to the host theme, so the pattern looks
  like the site it sits on.
- **Icon NAMES belong in the theme, not in the component.** Each brand ships its own icon set and an
  unregistered name renders *nothing*. Put an `icons: { … }` map in the component's theme file with
  defaults that exist in the library set.

## 4b. Wrap the pattern's surface in `UI.Layout`

**Almost every pattern wants this**, and for two reasons:

1. `Layout` reads `theme.layout.options` — the `sideNav` / `topNav` / `activeStyle` a site sets in the
   pattern's **theme settings**. Without it those settings do nothing at all.
2. The nav bars are where the theme's **widget slots** render — the user menu, the theme toggle, a
   site's own registered widgets. A pattern that skips Layout leaves its users with no account menu
   and no way out of the pattern, however the theme is configured. This is usually the bigger loss.

```jsx
const { Layout } = UI
return (
  <Layout navItems={navItems}>
    {/* the pattern's own surface */}
  </Layout>
)
```

If you don't, the pattern renders bare: the theme's nav settings have no effect at all, which reads
as "the theme is broken" rather than "the pattern never asked for chrome". Two ways to get it:

- **Render it yourself** (what the page pattern does in its page view, and what the `chat` pattern
  does) — necessary when your surface is not a stack of sections.
- **Render through the page pattern's `PageView`** (what `qa` does): build page *items* and hand them
  over, and the Layout, nav, theme and section rendering all come for free.

Borrowing the page pattern's config — `getPatternType("page").siteConfig[0](...)` — gives you
CMSContext, route auth and the format, but **not** the Layout: that lives in the view, not the shell.

`navItems` are `{ id, name, path }`, and a pattern's nav is built from its own items the way the page
pattern builds it from pages. **If your surface has its own internal navigation, keep the two
separate**: the Layout nav is for getting *out* of the pattern and into the rest of the site, your own
rail or tab bar is for moving *within* it. Putting the same list in both shows it twice.

`chat` is the worked example: its channel rail owns in-chat navigation, so channels are deliberately
not nav items, and `navItems` is reserved for chat's own non-channel surfaces (a settings page, say)
as they appear.

## 4c. Reading data that changes under you

A pattern that reads live data — anything that is not "load a page once and render it" — hits four
traps that have nothing to do with pattern registration and everything to do with how the data layer
is built. All four were found the hard way building the `chat` pattern; each looked like a different
bug and all four are cheap once named.

**1. Read the `get()` RESPONSE, never `falcor.getCache()`.** The browser's avl-falcor and the CLI's
lightweight client disagree about the cache's shape, so `getCache()` code works headless and returns
nothing in the browser (or the reverse). `res?.json?.dms?.…` is the shape they share, and it is what
the library itself uses (the api's `getSourceIdsBySlug`). This matters more than it sounds: a pattern's data
module is usually the one piece you also want to run from a script or an importer.

**2. Invalidate before any read whose answer can change.** Falcor caches by path, and "the newest 50
messages", "the channels", "my memberships" are the *same path* before and after a write. A re-read
therefore returns the answer to the same question asked a moment ago — the row is in the table and
your UI swears it isn't. `await falcor.invalidate(path)` first, as `getSourceIdsBySlug` does, and for
the same stated reason. Three separate "it didn't save" bugs in one pattern were this.

**3. A windowed read pads short ranges.** Asking for indices 0–49 of a 40-row view returns 40 rows
**and ten empty placeholders**. Drop rows with no id. Invisible against a large view, obvious against
a small one — so it survives every test written against seeded data.

**4. Live updates: the broadcast is a trigger, not a payload.**
- Split-row (`:data`) changes arrive with `dataOmitted: true` and no `data` (dms-server's websocket
  `stripSplitRowData`), so re-read rather than appending what arrived.
- A client holding ANY pattern subscription receives only matching types, and `sync-manager`
  subscribes for the patterns *it* loaded — not yours. Send your own `{type:'subscribe', app,
  pattern}` frames on the shared socket; the server keeps a set, so you add rather than replace.
- `globalThis.__dmsSyncAPI` is published *after* `initSync` resolves, which is later than your first
  effect. Wait for it; don't read it once and give up (a hook that bails is silently dead forever).
- `/sync/delta` excludes `:data` types, so a missed broadcast is missed for good. Re-read on
  reconnect and on tab-visible — a correctness requirement for that data, not an optimisation.

Worked example for all four: the `chat` plugin's [`messages.js`](./examples/plugins/chat/messages.js),
[`channels.js`](./examples/plugins/chat/channels.js) and [`useLiveTail.js`](./examples/plugins/chat/useLiveTail.js).

## 5. Shipping page section types (optional)

`pageComponents` entries are ordinary section registry entries
([`creating-page-section-components.md`](./creating-page-section-components.md)). Two generic hooks
exist for sections that don't use the dataWrapper:

- `managesOwnState: true`: your element-data is passed through unconverted, and the section menu uses the
  `settingsAPI` your component emits through `onHandle({ settingsAPI: { state, setState, … } })`.
- `derivePageVariables(elementData) → vars[]`: page variables your section owns get auto-registered
  (e.g. the Map's `layers` share state).

Keep the element-type keys stable: stored sections reference them. To rename one, register the old key
as a hidden alias: `{ ...Entry, hideInSelector: true }`.

## 5b. Admin, publish, CLI and server hooks (optional)

For a type that has more to do than route and render. All of these are optional, and QA uses each one.

| Need | Hook |
|---|---|
| Refuse a new pattern, or give it initial settings | `admin.beforeCreate` → `{ problem }` / `{ row }` |
| Set things up once it exists (datasets, environments) | `admin.afterCreate` (runs after the site row is saved) |
| Never offer Duplicate | `admin.duplicable: false` |
| Its own Pattern Editor tab | `admin.editorTabs: [{ name, path, icon, component }]`; make the component lazy |
| React to a page being published (editor Publish) | `onPagePublish({ page, pattern, sitePatterns, type, app, baseUrl, apiLoad, apiUpdate })` |
| The same for `dms page publish` | a plain-ESM module named by `DMS_PAGE_PUBLISH_HOOK` / `.dmsrc` `pagePublishHook` |
| Its own `dms` commands | a plain-ESM module listed in the app's `.dmsrc` `commands`; its default export is called before parsing as `register({ program, helpers })`: `program` is the CLI's commander program, `helpers` are `getConfig`, `getOutputOptions`, `validateConfig`, `makeClient`, `resolvePattern`, `parseData`, `fetchById`, `loadDatasetRows`, `output`, `outputError`. A module that fails to load is reported and skipped |
| Show part of its settings to users not granted on the row | write it to the row's `public` key; dms-server's no-access stub carries `public` |
| A nav widget a theme can place | `registerWidget(name, { label, component })` from the library entry |

- **Admin panels are styled under `admin.*`.** Admin pages get only a site theme's `admin` key
  (`getAdminTheme`). So a tab's theme override key is `admin.<key>`, spread over a local default. It
  isn't under the type's own key.
- **`public` is readable by everyone, signed out included.** Write only what must be public. Rebuild
  it on every write of the settings it copies (QA: [`intake.js`](./examples/plugins/qa/intake.js) `publicSettings`).
- **The CLI hook runs in plain Node.** It can't import the library entry or anything that does. Keep it
  to plain-ESM files of your own (with `.js` extensions on imports), and take the rest from `helpers`.

## 6. Verify

- `npx vitest run src/plugins/<name>` — model it on [`mapeditor.test.js`](./examples/plugins/mapeditor/mapeditor.test.js):
  registration, routing a row, the components, the theme key.
- The library suite stays green (in dms-template: `npx vitest run` over the dms package's `tests` folder).
- `npx vite build`, plus `npx vite build --ssr src/entry-ssr.jsx`.
- Live: Admin → Add Pattern shows the card. Create one, open its route, and check its theme overrides
  apply. If it has `afterCreate` or `editorTabs`, check what they set up and that the tab opens.

## Gotchas

- **The pattern renders but the theme's nav settings do nothing** → the surface isn't wrapped in
  `UI.Layout` (§4b). Borrowing the page pattern's config gives you its shell (CMSContext, auth), not
  its Layout — that is in the page pattern's page view.
- **A site's theme overrides are ignored, but your own defaults render** → you passed the whole
  `ThemeContext` value to `getComponentTheme` instead of its `.theme` (§4).
- **An icon renders nothing** → the name isn't in the host brand's set. Icon names belong in your
  component's theme file, with library-set defaults (§4).
- **A write lands but the UI shows the old value** → a cached falcor read; invalidate first (§4c.2).
- **A live feature works alone and not with a second tab open** → the cache again, or your types are
  not in any WebSocket subscription (§4c.2, §4c.4).
- **Rows appear dated 1970 at the top of a list** → placeholder rows from a short window (§4c.3).

- **The pattern_type string is data.** Existing rows keep whatever `pattern_type` they were created with.
  Register under that exact name.
- **Lazy ids must stay unique and identical in the client and SSR builds** (`lazyComponent(id, …)`).
  Moving a file is fine; changing an id breaks SSR hydration of already-rendered pages.
- **App-wide registration.** Every app built from the same bundle gets the type. Per-app selection isn't
  supported yet.

## Permissions

Who may read and write the type's rows is set by `rules` in its format file, and a component asks with
`can(op, row)`: see [writing-permission-rules.md](./writing-permission-rules.md).
