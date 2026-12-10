# Pattern Editor → Look: base theme, layout style, colour scheme

**Initiatives:** [dms_page_editor_admin](../../../../../planning/initiatives/dms_page_editor_admin.md) · **Status:** planned · **Created by:** ssangdod@albany.edu · **Edited by:** —

**Topic:** patterns/admin · **Created:** 2026-12-10 · Follows [editable-side-nav](../completed/editable-side-nav.md) (Menus tab)

## Objective

Give authors the Theme tab's author-level choices in an author-facing editor, so the Theme tab is left with only
class editing (developer work), as a step toward retiring it. Probably its own Pattern Editor tab ("Look"), beside
Menus; could instead be a section of an existing tab. Decide with the mock.

## Scope

In:
1. **Base theme**: `theme.selectedTheme` on the pattern row (the Theme tab's first dropdown), from the site's
   registered themes (`AdminContext.themes`).
2. **Page layout style**: `theme.layout.options.activeStyle`, one of the selected theme's named `layout.styles`
   (Theme tab: Layout Styles → Style). Offered only when the theme has more than one, like the Menus nav look.
3. **Default colour scheme**: `theme.defaultColorScheme` ('light' | 'dark'), read by `PatternColorScheme`
   (`render/spa/utils/PatternColorScheme.jsx`, `getPatternColorScheme`); Theme tab: themeToggle → Default mode.
4. A preview of a page in the chosen look (the Theme tab already renders an example page in an iframe; reuse that
   approach, or the Menus preview's nested `ThemeContext` with the pattern's merged theme).

Out (for now):
- Logo text / image / link boxes (owner, 2026-12-10: not yet).
- Per-component class editing, adding / removing styles: stays in the Theme tab, later moves to site-level theme
  editing (`patterns/admin/pages/themes/editTheme.jsx`).
- Top nav dropdown depth (`topnav.options.maxDepth`): a Menus follow-up, not this task.

## Things to get right

- **Switching the base theme**: `getPatternTheme` uses a pattern's `layout.options` wholesale when it has any, so a
  pattern saved under one theme keeps that theme's layout options (nav modes, widgets, looks) after a switch. Decide:
  keep the pattern's options (what the Menus tab saved), or offer to reset to the new theme's. Saved nav looks
  (`sideNav.activeStyle` / `topNav.activeStyle`) may name styles the new theme lacks: warn, or clear them.
- Layout style saved by name (by position for an unnamed style), as the Menus tab saves nav looks.
- "The theme's default" for each choice deletes the key, so the pattern follows its theme.
- Theme fonts load through `getPatternTheme` → `loadThemeFonts`; a preview of another theme needs its fonts.
- Edit rights: `patternCan(..., EDIT_PATTERN)` as the Menus tab.
- Copy in the tool register (`src/dms/voice/writing_style.md`).

## Steps

- [ ] Mock in `src/themes/tessera/design_system_v6/pages/` (tab vs. section; preview). Confirm with the owner first.
- [ ] Build the editor (`patterns/admin/pages/patternEditor/`), theme sibling, register the tab.
- [ ] Remove the moved controls from the Theme tab (or mark them as moved), and the Menus-owned nav controls.
- [ ] Verify on the local rig (`scratchpad/srv3458`, Vite :5197): switch theme, layout style, colour scheme; the
      page follows; the pattern's Menus settings survive a theme switch as decided.
- [ ] Sync the mock with what was built.

## Known issue to fix alongside

The Theme tab's top nav "Active Style" lists `theme.topNav.styles` (capital N, `ui/components/Layout.theme.jsx`), a
key no theme has, so it only ever offers "default". Menus reads `topnav`. Fix or remove when the nav controls leave
the Theme tab.
