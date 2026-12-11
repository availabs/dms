// The not-found page (NotFound.jsx; routes in fallbackRoutes.js). Design:
// src/themes/tessera/design_system_v6/pages/not-found.html (dms-template).
//
// No pattern renders at an address with no route, so no theme has been loaded there and the Tailwind
// build of the page that is missing can't be counted on. The page therefore carries its own CSS (`css`,
// rendered in a <style>) and these keys name its classes. It reads the default theme's tokens
// (`--t-paper`, `--t-ink`, `--t-cobalt`, ...) where a theme has set them and falls back to their default
// values, light or dark, where none has.
export const notFoundTheme = {
  wrapper: 'dms-nf',
  sheet: 'dms-nf-sheet',
  body: 'dms-nf-body',
  plan: 'dms-nf-plan',
  cell: 'dms-nf-cell',
  tile: 'dms-nf-tile',
  meta: 'dms-nf-meta',
  title: 'dms-nf-title',
  text: 'dms-nf-text',
  actions: 'dms-nf-actions',
  button: 'dms-nf-btn',
  css: `
.dms-nf {
  --nf-paper: var(--t-paper, #F6F5F0); --nf-panel: var(--t-panel, #FFFFFF); --nf-ink: var(--t-ink, #181A1F);
  --nf-graphite: var(--t-graphite, #50545C); --nf-pencil: var(--t-pencil, #8F929A);
  --nf-rule: var(--t-rule, #E2E0D6); --nf-rule-strong: var(--t-rule-strong, #C9C6B8);
  --nf-cobalt: var(--t-cobalt, #0A46D8); --nf-cobalt-deep: var(--t-cobalt-deep, #0836A8);
  --nf-accent-ink: var(--t-accent-ink, #FFFFFF); --nf-grid: var(--t-grid, rgba(24, 26, 31, 0.05));
  --nf-sans: var(--t-font-display, "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", sans-serif);
  --nf-mono: var(--t-font-meta, "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace);
  position: relative; min-height: 100vh; display: flex; align-items: center; justify-content: center;
  padding: 48px 24px; box-sizing: border-box; background: var(--nf-paper); color: var(--nf-ink);
  font-family: var(--nf-sans); -webkit-font-smoothing: antialiased;
}
@media (prefers-color-scheme: dark) {
  .dms-nf {
    --nf-paper: var(--t-paper, #131417); --nf-panel: var(--t-panel, #1B1D23); --nf-ink: var(--t-ink, #EDEDE7);
    --nf-graphite: var(--t-graphite, #A8ABB4); --nf-pencil: var(--t-pencil, #6B6F78);
    --nf-rule: var(--t-rule, #2A2D34); --nf-rule-strong: var(--t-rule-strong, #3B3F49);
    --nf-cobalt: var(--t-cobalt, #7B9CFF); --nf-cobalt-deep: var(--t-cobalt-deep, #9AB4FF);
    --nf-accent-ink: var(--t-accent-ink, #0E1015); --nf-grid: var(--t-grid, rgba(237, 237, 231, 0.045));
  }
}
.dms-nf *, .dms-nf *::before { box-sizing: border-box; }
.dms-nf-sheet {
  position: absolute; inset: 0; pointer-events: none;
  background-image: linear-gradient(var(--nf-grid) 1px, transparent 1px), linear-gradient(90deg, var(--nf-grid) 1px, transparent 1px);
  background-size: 24px 24px;
  -webkit-mask-image: radial-gradient(ellipse 60% 55% at 50% 42%, black 0%, black 35%, transparent 90%);
  mask-image: radial-gradient(ellipse 60% 55% at 50% 42%, black 0%, black 35%, transparent 90%);
}
.dms-nf-body { position: relative; width: 100%; max-width: 420px; }
.dms-nf-plan { display: grid; grid-template-columns: repeat(4, 48px); grid-auto-rows: 48px; gap: 0; width: 192px; margin: 0 0 32px; position: relative; }
.dms-nf-cell { border: 1px solid var(--nf-rule-strong); margin: -0.5px; background: var(--nf-panel); }
.dms-nf-cell[data-gap] { border-style: dashed; border-color: var(--nf-pencil); background: transparent; }
.dms-nf-tile {
  position: absolute; left: 118px; top: 70px; width: 40px; height: 40px; border-radius: 2px;
  background: var(--nf-cobalt); transform: rotate(-8deg);
}
.dms-nf-meta {
  font-family: var(--nf-mono); font-size: 11.5px; line-height: 1.4; font-weight: 500; letter-spacing: 0.06em;
  text-transform: uppercase; color: var(--nf-pencil); margin: 0 0 12px; overflow-wrap: anywhere;
}
.dms-nf-meta b { font-weight: 500; color: var(--nf-graphite); text-transform: none; letter-spacing: 0; }
.dms-nf-title { font-size: 30px; line-height: 1.15; font-weight: 600; letter-spacing: -0.02em; margin: 0 0 8px; }
.dms-nf-text { font-size: 15px; line-height: 1.55; color: var(--nf-graphite); margin: 0 0 28px; }
.dms-nf-actions { display: flex; flex-wrap: wrap; gap: 10px; }
.dms-nf-btn {
  display: inline-flex; align-items: center; height: 36px; padding: 0 14px; border-radius: 6px;
  font-size: 14px; font-weight: 500; text-decoration: none; border: 1px solid var(--nf-rule-strong);
  color: var(--nf-ink); background: var(--nf-panel); transition: border-color 150ms ease-out, background-color 150ms ease-out;
}
.dms-nf-btn:hover { border-color: var(--nf-ink); }
.dms-nf-btn[data-primary] { background: var(--nf-cobalt); border-color: var(--nf-cobalt); color: var(--nf-accent-ink); }
.dms-nf-btn[data-primary]:hover { background: var(--nf-cobalt-deep); border-color: var(--nf-cobalt-deep); }
.dms-nf-btn:focus-visible { outline: 2px solid var(--nf-cobalt); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .dms-nf-btn { transition: none; } }
`,
}
