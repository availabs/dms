/**
 * The files of a new design system (design_create): a static_app laid out as the file contract in
 * dms planning/tasks/completed/agent-design-systems-full-method.md, every page shaped as a real DMS page and every
 * UI primitive already present in a neutral, token-only style, so an agent restyles rather than invents.
 * Guide: skills/designing-a-dms-design-system.md (entry: the client package's docs/design-systems.md).
 *
 * Every page loads tokens.js (the ONE `@theme` block, as <style type="text/tailwindcss" id="dms-tokens">), then
 * Tailwind's in-browser compiler from the content origin (/_app/_dms/tailwind.js; a CDN is refused there), then
 * ds-nav.js. The markers design_check reads are listed in ./spec.js.
 */
import { CONTRACT_FILES, NAV_SECTIONS, PRIMITIVES, EXTRA_PRIMITIVES, GRID, SCRIPT_ORDER } from './spec.js';
import { dsNavJs, readNavSections } from './ds_nav.js';
import { indexHtml, themeHtml, layoutsHtml, gridHtml, patternsHtml, homeHtml } from './pages.js';
import { componentsHtml } from './components.js';

export { CONTRACT_FILES, NAV_SECTIONS, PRIMITIVES, EXTRA_PRIMITIVES, GRID, SCRIPT_ORDER, readNavSections };

/** The `@theme` block a new design system starts with. */
export const STARTER_TOKENS = `@theme {
  /* WIREFRAME: every color below is a grey and both faces are the system sans, so the scaffold reads as a skeleton.
     Replace every value from DIRECTION.md (keep the names), and delete this comment. design_check fails while it is here. */

  /* colors */
  --color-primary: #4a4a4a;
  --color-primary-hover: #333333;
  --color-on-primary: #ffffff;
  --color-accent: #8c8c8c;
  --color-surface: #ffffff;
  --color-surface-alt: #f2f2f2;
  --color-ink: #222222;
  --color-ink-muted: #707070;
  --color-line: #d0d0d0;
  --color-success: #5c5c5c;
  --color-warning: #7a7a7a;
  --color-danger: #3d3d3d;

  /* type */
  --font-display: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --font-body: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --font-mono: ui-monospace, "SFMono-Regular", Menlo, monospace;
  --text-display: 3rem;
  --text-display--line-height: 1.1;
  --text-h1: 2.25rem;
  --text-h1--line-height: 1.2;
  --text-h2: 1.75rem;
  --text-h2--line-height: 1.25;
  --text-h3: 1.375rem;
  --text-h3--line-height: 1.3;
  --text-body: 1rem;
  --text-body--line-height: 1.6;
  --text-small: 0.875rem;
  --text-small--line-height: 1.5;
  --text-caption: 0.75rem;
  --text-caption--line-height: 1.4;

  /* spacing: every p-*, m-*, gap-* is a multiple of this */
  --spacing: 0.25rem;

  /* shape */
  --radius-control: 0.125rem;
  --radius-card: 0.125rem;
  --shadow-card: 0 0 0 1px rgb(0 0 0 / 0.04);
}`;

/** tokens.js: puts the one @theme block on the page. Load it before /_app/_dms/tailwind.js. */
export function tokensJs(tokens = STARTER_TOKENS) {
  return `// The brand's tokens, for every page: the ONE @theme block. Load it before /_app/_dms/tailwind.js.
// Change values here and every page follows; the theme step reads this block. Keep the names.
(function () {
  var s = document.createElement('style');
  s.type = 'text/tailwindcss';
  s.id = 'dms-tokens';
  s.textContent = \`${tokens}\`;
  document.head.appendChild(s);
})();
`;
}

export const SHARED_CSS = `/* _shared.css: the few rules Tailwind classes can't express. Every page links it.
   Keep it small: each rule here is one the theme has to carry too.

   Fonts are files of the app. Upload them (static_app_write_file, encoding base64) and declare them here; the
   url() is relative to this file. Then name the family in tokens.js (--font-body: "Brand Sans", system-ui, sans-serif).

@font-face { font-family: "Brand Sans"; src: url("fonts/brand-regular.woff2") format("woff2"); font-weight: 400; font-display: swap; }
@font-face { font-family: "Brand Sans"; src: url("fonts/brand-bold.woff2") format("woff2"); font-weight: 700; font-display: swap; }
*/

[hidden] { display: none !important; }
`;

export function readmeMd(name) {
  return `# ${name}: design system

The brand's design system, as a static app. It starts from [DIRECTION.md](DIRECTION.md): the central idea, the
signature details that carry it, type and color intent, references, and what the brand is not. Every page here
answers to it. Read the pages in order: \`index.html\`, then \`design-system/\` theme, layouts, grid, components,
patterns, then the example in \`pages/\`.

## The brief

<!-- Who the brand is for, how it should feel, what the site has to do. A paragraph from the user's brief. -->

## What the theme is designed for

<!-- The pages and primitives this theme is meant to render well, e.g. "an organization's public site: landing pages,
rich text, cards, a contact form". -->

## What it isn't designed for

<!-- Primitives and page kinds it still styles sensibly but doesn't target, e.g. "dense dashboards, maps". -->

## Which pages prove it

- \`pages/home.html\`: <!-- what this example shows -->

## Files

| File | What it is |
|---|---|
| \`DIRECTION.md\` | the direction: central idea, signature details (each shown on a page, \`data-signature\`), type and color intent |
| \`tokens.js\` | the one \`@theme\` block: colors, type, spacing, shape |
| \`_shared.css\` | \`@font-face\` and the few rules Tailwind can't express |
| \`ds-nav.js\` | the navigation: one page list, every page loads it |
| \`design-system/theme.html\` | the tokens |
| \`design-system/layouts.html\` | Layout and LayoutGroup variants, wrapper classes, section width |
| \`design-system/grid.html\` | the section grid (${GRID.size} columns, spans ${GRID.spans.join(', ')}) |
| \`design-system/components.html\` | every UI primitive |
| \`design-system/patterns.html\` | composed patterns |
| \`pages/*.html\` | example pages, built only from the pieces above |

Check it with \`design_check\`.
`;
}

/** Every file of a new design system: [{ path, content }]. */
export function starterFiles(name) {
  return [
    { path: 'dms-app.json', content: JSON.stringify({ name, entry: 'index.html', kinds: [] }, null, 2) + '\n' },
    { path: 'index.html', content: indexHtml(name) },
    { path: 'README.md', content: readmeMd(name) },
    { path: 'tokens.js', content: tokensJs() },
    { path: '_shared.css', content: SHARED_CSS },
    { path: 'ds-nav.js', content: dsNavJs(`${name} design system`, NAV_SECTIONS) },
    { path: 'design-system/theme.html', content: themeHtml(name) },
    { path: 'design-system/layouts.html', content: layoutsHtml(name) },
    { path: 'design-system/grid.html', content: gridHtml(name) },
    { path: 'design-system/components.html', content: componentsHtml(name) },
    { path: 'design-system/patterns.html', content: patternsHtml(name) },
    { path: 'pages/home.html', content: homeHtml(name) },
  ];
}

/** index.html alone (kept for callers of the one-page starter). */
export const starterIndex = indexHtml;

export { readDirection, directionMarkdown, slugOf, DIRECTION_DOC } from './direction.js';
