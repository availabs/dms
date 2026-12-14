# A theme's design system, viewable in the admin

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) · **Status:** next · **Created by:** amuro@albany.edu · **Edited by:** —

## Objective

A DMS design system is a folder of plain HTML pages (`_shared.css`, `design-system/{theme,layouts,grid,
components,patterns}.html`, `pages/*.html`; `skills/designing-a-dms-design-system.md`) that is translated into a
theme (`skills/translating-design-system-to-dms-theme.md`). Today that folder sits beside the theme in the repo
and nothing in a running site shows it. Make it viewable on the server, so an author, an admin or an agent can
open the design system of the theme a site uses.

Owner, 2026-12-12: "having the design system viewable somewhere on the server, maybe creating a themes pattern,
maybe making it a part of the admin pattern."

## Why now

The first sf2e-aerth slice (`dms-template/planning/shared/tasks/completed/sf2e-pattern-plugin-port.md`) was built
with generic styling: the starter says nothing about bringing a design, and the design-system skills and every
worked example live only in the repo. The agreed order for an app with a look of its own is: extract its
design system into the standard folder, translate it into a theme, build the pages on the theme.

## Proposal: part of the admin, on the theme

Recommended over a new pattern type.

- A design system belongs to a **theme**, not to a place on the site. One theme serves many patterns, and the
  admin already has a page per theme (`/list/theme/:theme_id/:component?`, the theme editor). A "Design
  system" view there puts the reference beside the thing it documents.
- It is for the people who build the site. A pattern is site content: a public address, navigation, grants.
  The admin's own gate (`<app> Admin`, or a site permission for it) is the right default.
- A themes pattern stays possible later as a thin wrapper, for a brand that wants to publish its design
  system publicly. The serving piece below is the same either way.

### How a theme carries it

A theme's registration gains one optional field of data, `designSystem`: where its folder is served from and
its index (the five standard pages plus example pages). Compiled-in themes ship the folder as static assets;
a plugin theme ships it in its package. The admin reads the field; it never names a theme.

### How it is shown

Served as written, in a sandboxed frame inside the admin shell, with the folder's own navigation
(`ds-nav.js`). No scripts of the design system run on the app's origin with the app's session: this is the
same isolation `static-app-pattern.md` needs, built once and used here first, where the content is the site
owner's own and needs no data access. It does not depend on that task's two open decisions (the content
origin, formats from a manifest).

### Later, not in this task

"Live" pages that load the site's actual theme tokens, so drift between the design system and the theme is
visible. Editing the design system in the tool.

## Phases

- [x] 0. Read (notes below; the static-folder question is open): how themes are registered and loaded (`themes`, `themesLoader`, plugin themes), how a compiled-in
      theme can expose a folder of static files in dev, in a production build and under server rendering, and
      what `static-app-pattern.md` already specifies for sandboxed serving.
- [ ] 1. `designSystem` on a theme's registration; one worked theme (Tessera v6 in dms-template).
- [ ] 2. The admin view on the theme page, behind the admin's gate.
- [ ] 3. The starter: where an app's theme and its design system folder go, and the two skills rewritten for an
      app outside the repo and shipped with the packages (master plan, Stage 2).
- [ ] 4. The aerth app as the outside test: its design system, extracted from the original, shows in its admin.

## Phase 0 notes (2026-12-12, read from code; nothing run)

- A starter app hands its themes to the site as one object (`src/themes.js`, imported by `src/App.jsx` and
  `src/entry-ssr.jsx`); a plugin registers theme loaders (`registerThemes`). Either can carry a
  `designSystem` field as data.
- The admin's theme editor (`patterns/admin/pages/themes/editTheme.jsx`) already renders inside a frame
  (`react-frame-component`), so a framed view on that page is not a new kind of thing there.
- Isolation without a second origin: the pages are static files on the app's own origin, shown in
  `<iframe sandbox="allow-scripts">` with no `allow-same-origin`. The frame then has an opaque origin: its
  scripts (the Tailwind CDN build, the folder's navigation script) run, and cannot read the app's storage or
  session. `static-app-pattern.md` needs a real second origin because its apps keep state and call the API; a
  design system does neither.
- To check in Phase 1: fonts. A page with an opaque origin loads `@font-face` files as cross-origin requests,
  so the static route must send `Access-Control-Allow-Origin` for them, or the pages render in fallback fonts.
  Links between the folder's pages must keep working inside the frame.
- The static folder has to be reachable in three places: the Vite dev server, a production build, and the
  server render. The icons work of 2026-12-11 (`packages/dms/vite.js`, an alias for `/images/icons/`) is the
  nearest precedent, and it covers bundler-resolved URLs only, not a folder of HTML.

## Files requiring changes

To be listed after Phase 0. Expected: the theme registry / loader, `patterns/admin` (theme page), the Vite
preset or server for the static folder, `documentation/extension-points.md`, the two skills, the starter's
`AGENTS.md`.

## Testing checklist

- [ ] A theme with a design system shows it in the admin; a theme without one shows nothing extra.
- [ ] A signed-out visitor and a signed-in non-admin cannot open it.
- [ ] A script in a design system page cannot read the app's session.
- [ ] Works in dev, in a production build, and in an app made from the starter.
