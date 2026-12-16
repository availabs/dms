# Library additions the map editor v6 build needs: v6 glyphs, and the grants helpers on the public index

**Initiatives:** [plat_mapeditor_v6](../../../../../planning/initiatives/plat_mapeditor_v6.md) · **Status:** done · **Created by:** amuro@albany.edu · **Edited by:** —

**Project:** DMS library · **Topic:** ui/icons · **Started:** 2026-12-02

## Objective

The map editor's v6 redesign is the plugin `src/plugins/mapeditor` in dms-template. Its parent task is
`planning/shared/tasks/completed/mapeditor-editor-themeable-and-v6-default-theme.md`.

- **What the redesign does with icons:** it draws every glyph with `UI.Icon` and a v6 registry name.
- **How `UI.Icon` resolves a name:** `theme.Icons[name]`, then the library's own icon set (`ui/icons`), then the
  default shield.
- **Where it breaks:** on sites whose theme isn't tessera_v6 (MitigateNY's dev site, for one), nine of the names
  aren't in the library set, so they draw the shield. The owner decided that every site gets the redesign, so the
  library set needs these glyphs.

## Scope

- **Additive only.** Nine new exports in `ui/icons/icon_defs.jsx`, copied path for path from
  `src/themes/tessera/design_system_v6/theme/icons.js`, plus entries in `ui/icons/index.jsx`'s `iconList`.
- **The nine:** ChevronUp, EyeOff, Folder, GripVertical, Info, Maximize, Pencil, Star, Zap.
- **No existing name changes.** A theme that already ships one of these names (tessera_v6 ships all nine) keeps its
  own, because `theme.Icons` wins.

## Also: grants helpers on the public index (2026-12-02)

- The map editor (an app pattern, which imports the library only through `~/dms/packages/dms/src`) checks a
  map's own grants against the pattern's.
- `index.js` now also exports `isUserAuthed` and `mergeAuthPermissions` from `utils/auth.js`. This is additive:
  nothing changes for current importers.

## Files Requiring Changes

- `packages/dms/src/ui/icons/icon_defs.jsx`: nine v6 glyphs in the existing "tessera v6 glyphs" block, drawn with
  the `T6` preset.
- `packages/dms/src/ui/icons/index.jsx`: nine `iconList` entries.
- `packages/dms/src/index.js`: export `isUserAuthed`, `mergeAuthPermissions`.

## Testing Checklist

- [x] Each of the nine names resolves on the mny dev site, where the map editor's bar, layer rows and legend stop
      drawing the shield.
- [x] The library still builds; nothing that already used one of these names via a theme changes.

## Progress log

- 2026-12-16 · Done at the initiative's close (owner): `built` converted to `done` under the 2026-12-11 rule; the Release field retired with it.

- 2026-12-02 · Built and verified: the nine glyphs draw on mny (live); `vite build` passes; the map editor uses the exports.

- 2026-12-02 · Created from the map editor task (W3 found the shields on mny). Gap list from a scan of the plugin's
  `UI.Icon` names against the library's `iconList`.
