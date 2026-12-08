# Islands: a layer toggle on the map viewer re-renders the whole page

**Initiatives:** [plat_nydos_gateway](../../../../../planning/initiatives/plat_nydos_gateway.md) · **Status:** built · **Release:** deploy — owner commits `src/dms` and the map plugin change in dms-template, bumps the submodule and rolls the hub; then the same check on opdgig · **Created by:** amuro@albany.edu · **Edited by:** —

## Objective

On opdgig's `/map_viewer` (hub, islands path), turning a layer on or off rebuilds the whole map. It should add or
remove that layer on the map that's already there, with no page re-render.

## Root cause (checked live, 2026-12-03)

- The Map section has `display.shareableState`, so it writes the visible layers to the `layers` page variable
  (`src/plugins/mapeditor/section/index.jsx`, the share write effect → `updatePageStateFilters`).
- `usePageViewState.updatePageStateFilters` navigates to `/map_viewer?layers=243`.
- On an islands page every navigation runs the islands loader (`render/islands/entry.browser.jsx makeLoader`). It
  fetches the new URL's server render as JSON and keys the slots on `pathname + search`, so the slots' HTML is
  replaced and the Map island, with its MapLibre map, is unmounted and built again.
- Live: one checkbox click on opdgig → one `x-dms-islands-nav` fetch of `/map_viewer?layers=243`, and the map's
  canvas element was replaced.

The SPA path doesn't have this problem: there the same navigation keeps the section mounted, and the map reads
`layers` from `pageState` (the `dataPageFilters` effect).

## Fix

A page variable can say that the server render doesn't depend on it: **`liveOnly: true`**. It means only sections
that stay live in the browser read it, so a URL change in that key alone needs no new server render. This is a
capability on the variable. The core never asks which section type registered it.

1. **Map plugin** (`src/plugins/mapeditor/section/map.pageVariables.js`): the share variables (`layers` and each
   interactive layer's `searchParamKey`) register with `liveOnly: true`.
2. **Page view, islands capture** (`patterns/page/pages/view.jsx`): `island.liveOnlyKeys` lists the URL-bound
   registry entries marked `liveOnly`. An authored page variable with the same key wins in the registry
   (`getPageVariableRegistry`), and it carries no flag, so a key an author also uses is never live-only.
3. **Islands entry** (`render/islands/islandData.js` + `entry.browser.jsx`): a navigation to the same path whose
   search differs from the shown URL only in `liveOnlyKeys` returns the page data already shown. There's no fetch,
   the slot keys stay the same and nothing remounts. The URL still changes, and the live sections' `pageState`
   follows it (`usePageViewState`), so back and forward work too.

**Caveat:** a static (server-rendered) section bound to a `liveOnly` key would go stale on that kind of
navigation. For the Map's own share keys, nothing else reads them.

## Files

| File | Change |
|---|---|
| `src/plugins/mapeditor/section/map.pageVariables.js` (dms-template) | `liveOnly: true` on the share variables |
| `packages/dms/src/patterns/page/pages/view.jsx` | `island.liveOnlyKeys` |
| `packages/dms/src/render/islands/islandData.js` | `isLiveOnlyMove(island, fromUrl, toUrl)` |
| `packages/dms/src/render/islands/entry.browser.jsx` | the loader answers a live-only move with the shown page |
| `documentation/extension-points.md` | the `liveOnly` page-variable flag |
| `packages/dms/tests/` | unit test for `isLiveOnlyMove` |

## Testing checklist

- [x] Unit test (`tests/islandsLiveOnlyMove.test.js`, 5 pass): same path with only live-only keys changed → same
      page; another key changed, a different path, or no `liveOnlyKeys` → not. The registry gives `layers` as
      live-only, and an authored `layers` takes it out.
- [x] Map plugin test asserts the flag (`mapeditor.test.js`); with the islands suites, 4 files / 41 tests pass.
- [x] Live check on opdgig with the patched bundle: toggling a layer makes no `x-dms-islands-nav` fetch, the canvas
      survives, the URL updates, and the layer draws or goes away.
- [ ] After the owner commits and rolls the hub: the same check on the real deploy.

## Progress

- 2026-12-03 — **Built; not committed or deployed.** Live before the fix: one checkbox click on opdgig `/map_viewer`
  → one `x-dms-islands-nav` fetch of `?layers=243`, and the map canvas was replaced. With this build's islands JS
  swapped into live opdgig (Playwright) and `liveOnlyKeys: ["layers"]` added to the page data, since the server half
  isn't deployed: layer 1 on, layer 2 on, layer 1 off and Back all made no islands fetch, and the map canvas stayed
  the same element throughout. Turning a layer on loaded only that layer's tiles (9 requests), turning it off loaded
  none, and Back restored both layers with the panel, legend and map in agreement (screenshot). The server half
  (`view.jsx liveOnlyKeys`) is covered by the registry test only, until the hub runs it.
