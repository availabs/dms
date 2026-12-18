# Transcribing a design card into a DMS card

How to take a **single card mockup** (one element from a design-system HTML page)
and reproduce it as a real DMS `Card` section — faithfully, and without quietly
bailing out to a custom component when a Card knob would do. This is a
**transcription** discipline: decompose the mockup into atoms, map each atom to a
Card primitive, build, then verify the live render against the mockup with a
screenshot loop.

> **Audience:** an engineer or AI matching a live DMS card to a design mockup.
> Read [`card-layout.md`](./card-layout.md) (every Card knob), then
> [`using-a-datawrapper-card.md`](./using-a-datawrapper-card.md) (data binding),
> and keep [`creating-page-section-components.md`](./creating-page-section-components.md)
> handy for when you must build a new column type.
>
> **The governing rule** (from the themes-layer guide, [copy](./examples/themes/CLAUDE.md)):
> build with Card cells; when the grid can't express something, add the *smallest*
> reusable primitive (formatFn / cardHints / theme token / a small column type) —
> not a one-off component. This skill is the procedure that makes that rule
> operational.

---

## CLI / connector

| Step | CLI (repo or app folder) | Connector tool |
|---|---|---|
| Inventory the mockup ([Step 1](#step-1--inventory-decompose-the-mockup-into-atoms)) | read the design page | `static_app_read_file` on a connector design system; `page_screenshot { app, file }` |
| Map each atom ([Step 2](#step-2--map-the-decision-ladder)) | — | — (reading and deciding) |
| Build the authorable atoms ([Step 3](#step-3--build)) | `dms section update <id> --data` | `section_update { section, element_data }` |
| Build a new column type or formatFn | code in the app or library | not through the connector: code in the app repo |
| Verify side by side ([Step 4](#step-4--verify-with-playwright-the-screenshot-loop)) | `card-shot.mjs` (Playwright), after backing up the page | `page_screenshot { app, file }` for the mockup and `page_screenshot { path, as_user: true }` for the page; measuring and edit mode: not through the connector, which can't click, open edit mode or read the DOM |

## The loop

```
   ┌──────────────┐     ┌─────────────────┐     ┌──────────────┐     ┌───────────────┐
   │ 1. INVENTORY │ ──▶ │ 2. MAP each atom │ ──▶ │ 3. BUILD     │ ──▶ │ 4. VERIFY     │
   │ decompose    │     │ to a primitive   │     │ config +/-   │     │ Playwright    │
   │ the mockup   │     │ (decision ladder)│     │ new primitive│     │ side-by-side  │
   └──────────────┘     └─────────────────┘     └──────────────┘     └───────┬───────┘
          ▲                                                                   │
          └───────────────────── repeat until aligned ◀──────────────────────┘
```

Steps 1–2 are the real work; the table they produce *is* the plan. Step 4 just
tells you how close you are.

---

## Step 1 — inventory: decompose the mockup into atoms

> **First decide: one section, or a compound of several?** A mockup "card" is
> sometimes *not* one DMS section. If its pieces need **different data/queries** — e.g.
> a trend card = a **header + hero stat** (one current-year value) + a **chart** (a
> multi-year series) — they're separate `dataWrapper` sections that **compose into one
> visual card**. The section grid is `gap-0`, so you fuse them by zeroing the shared-edge
> **padding** and coordinating per-side **border** + per-corner **radius** (top piece:
> border top/sides + rounded-t, `padding.bottom=0`; bottom piece: border sides/bottom +
> rounded-b, `padding.top=0`). See
> [`creating-pages-from-a-design-pattern.md` §5.6.10](./creating-pages-from-a-design-pattern.md).
> If the whole card is one query, it's one section — carry on below.

Open the mockup HTML and break the card into the smallest independent visual
pieces. For the MAP-21 interstate card the atoms are: status badge, title, big
value (+ unit), target label, target bar, delta, margin caption, and the
card-level layout (alignment/spacing/surface).

Write them into a table — this is the transcription artifact you carry through the
rest of the loop:

| # | Atom | Mockup treatment | Candidate primitive | Authorable now? |
|---|------|------------------|---------------------|-----------------|
| 1 | Status badge | green pill, dot, tone from value | `status_pill` column type | **no — new primitive** |
| 2 | Title | sentence-case bold dark | `customName` + `valueFontStyle` token | yes |
| 3 | Big value | heavy navy, `%` smaller | `valueFontStyle` + `percent` formatFn | partly |
| 4 | Target text | inline `≥ 75%` | formula column / `customName` | yes |
| 5 | Target bar | progress + marker | `target_bar` column type | **no — new primitive** |
| 6 | Delta | `↑ +1.3` signed, colored | `delta` formatFn/column type | **no — new primitive** |
| 7 | Margin | `4.8 pts above target` | formula column | yes |
| 8 | Layout | left, compact, surface | Card `display` knobs | yes |

Fill the **last column honestly** — that split (config vs. new primitive) is the
whole decision, and Step 2 is how you make it.

> **Mockups that ship their own map.** Some mockups already carry this table as markup:
> each element has `data-map="<what it becomes>"` and `data-map-kind` = `reuse` (an
> existing piece, unchanged) · `qa` (a new named style only that feature's sections pick)
> · `core` (a small library change, with a fallback named) · `planned` (placeholder) ·
> `host` (the site's own layout). A review-bar "DMS map" switch outlines and labels them;
> hover shows the full label. Start your inventory from those labels, then verify each
> against the code. Worked example: the QA pattern's mockups, Tessera `design_system_v6`
> (copies: [`qa-tickets.html`](./examples/themes/tessera/design_system_v6/pages/qa-tickets.html) and the
> other `qa-*.html` beside it; the styles and the switch are in
> [`_qa.css`](./examples/themes/tessera/design_system_v6/pages/_qa.css) /
> [`_qa-review.js`](./examples/themes/tessera/design_system_v6/pages/_qa-review.js)).

---

## Step 2 — map: the decision ladder

For each atom, walk this ladder top-to-bottom and stop at the first match. The
pivotal rung is #3.

1. **Reshaping static text** (case, weight, color, font) → a `valueFontStyle`
   token + `customName`. No code. (e.g. the title, the big value's weight/color.)
2. **Reformatting a number** the same way for every row → a **`formatFn`**
   (`comma`, `abbreviate`, `combine`, …; add a new one if missing). No row context.
3. **The look depends on the value (or a sibling field)** — color that flips on
   meets/below, an arrow that flips on sign, a bar whose fill is a ratio, a badge
   whose tone is the status → **a small column type.** This is the line a
   `formatFn` or theme token *cannot* cross: a formatFn gets `(value)`, a theme
   token is fixed per column; only a **column type's `ViewComp` receives the whole
   row**, so only it can render conditionally. (Atoms 1, 5, 6.)
4. **Arrangement** — where cells sit, spans, alignment, gaps, surface → Card
   `display` + per-column `cellSpan`/`justify`/`cellWidth`. No code. (Atom 8.)
5. **The grid genuinely can't arrange it** (a map, a chart, a PDF export, a layout
   no cell composition can express) → and *only* then → a new **section
   component** (`creating-page-section-components.md`). The KPI card never reaches
   here — it is a grid of cells once atoms 1/5/6 have column types.

### Column type vs. extend-the-component — the crisp test

- **Column type** when the new thing renders **one focused visual element that has
  (or derives from) a value**: a pill, a bar, a sparkline, an arrow-delta. It
  slots into a normal Card cell; the section author still lays it out. Precedents:
  WCDB's [`streamPlayer`](./examples/plugins/wcdb/theme/columnTypes/streamPlayer.jsx) (+ its `.config.js`) and `portraitBanner`
  — each renders exactly one element and declares `cardHints`. This is almost
  always the right answer.
- **New section component** only when the component must own the **entire
  composite layout** because no arrangement of cells can produce it. Building a
  big column type that renders the *whole* card (badge + value + bar + delta in one
  cell) is the **anti-pattern** — it recreates the Card grid badly, in a place the
  author can't reach. Split it into atoms; give each its own column type.

> Rule of thumb: if you can describe the new thing as "a cell that shows X," it's a
> column type. If it's "a region containing several things arranged," it's cells —
> possibly several small column types — not one component.

### Logging gaps

When Step 2 lands on "new primitive," add it to the **primitive-gap ledger** in the
build task before you build, then: implement it in the library (or a theme
`columnTypes/` folder for theme-local types), surface any new knob in the Card
section's config controls (its `Card.config` registry entry) so it shows in the
toolbar, and document it in `card-layout.md`. Every future card then gets it for
free — that's the payoff for not writing a one-off.

---

## Step 3 — build

Do the **authorable atoms first** (title, value style, target/margin formula
columns, alignment). They're free and usually close 50–60% of the visual gap, which
makes the remaining primitive work easy to see. Then build the column types from
the ledger. Keep edits draft-only; never publish.

---

## Step 4 — verify with Playwright (the screenshot loop)

### What Playwright is, from zero

Playwright is a library that **drives a real browser from a script**. You tell it
"open this URL, wait for this element, take a picture of it," and it runs an actual
headless (invisible) Chromium to do exactly that. We use one slice of it: **render
a page and screenshot one element.** We are *not* automating clicks or writing
tests — just capturing pixels so we can compare mockup vs. live.

The mental model is six calls, all `await`ed (every call is a round-trip to the
browser process):

```js
import { chromium } from "playwright";
const browser  = await chromium.launch();              // 1. start a headless browser
const context  = await browser.newContext({            // 2. an isolated profile…
  viewport: { width: 1480, height: 1200 },
  deviceScaleFactor: 2,                                 //    …2× = retina-crisp text
});
const page     = await context.newPage();              // 3. a tab
await page.goto(url, { waitUntil: "networkidle" });     // 4. navigate (file:// or http://)
await page.locator(sel).screenshot({ path: out });      // 5. crop a screenshot to one element
await browser.close();                                  // 6. tear down
```

- **`url`** is either the mockup (`file:///…/map-21-system-performance.html`, copy:
  [here](./examples/themes/transportny/TransportNY%20Design%20System/dms_design_system_v2/pages/map-21-system-performance.html)) or the
  live dev server (`http://localhost:5173/list/<slug>?year_record=2025`).
- **`locator(sel)`** is a CSS selector. The mockup already exposes clean hooks —
  `[data-dms-section="kpi-interstate"]`. For the live card, target the section's
  rendered id/attribute (e.g. `#section-<id>`); inspect the DOM once to confirm.
- **`.screenshot()` on a locator** crops to that element's bounding box — you get
  just the card, not the whole page.
- **fonts**: web fonts load late; the helper `await`s `document.fonts.ready` so text
  isn't captured in a fallback face. (Mockup uses Tailwind CDN + brand fonts; live
  uses the theme's — small font differences between them are expected.)

### One-time install

Playwright isn't in this repo yet. Installing it adds the npm package **and
downloads a Chromium binary** (~120 MB) into a local cache:

```bash
npm i -D playwright          # the library
npx playwright install chromium   # the browser it drives (one download)
```

(Both are local/dev-only and reversible — `npm rm playwright` + delete the cache.)

### Run the loop

The helper used here was `card-shot.mjs`, a small Playwright script that is no longer
in any repo; rebuild it from the six calls above. It shoots the mockup atom and the
live atom, then stitches a labeled side-by-side. Its interface:

```bash
node card-shot.mjs \
  --name interstate \
  --mockup "<design system>/pages/map-21-system-performance.html" \
  --mockup-sel '[data-dms-section="kpi-interstate"]' \
  --live "http://localhost:5173/list/map_21_system_performance?year_record=2025" \
  --live-sel '#section-2173919' \
  --out <a gitignored scratch folder>
```

Output: `interstate.mockup.png`, `interstate.live.png`, and `interstate.compare.png`
(side-by-side). Eyeball the compare, adjust the card config/primitive, re-run. The
URL pins `?year_record=2025` so the data is deterministic between runs.

### ⚠️ Back up the draft page before automating edit-mode loads

A **draft** page is only visible at `/edit/<slug>`, and **edit mode mounts the
section manager, which can auto-persist `draft_sections` / `draft_section_groups`.**
Hammering the edit URL with a screenshot bot (or a load that races page hydration)
can save a *degraded* layout — in the worst case wiping the page's section list to 0
while leaving the component rows orphaned (the page renders blank though the cards
still exist). This happened during development.

**Rules:**
1. **Snapshot the page row before any edit-mode screenshot session**, and keep it off
   volatile `/tmp`:
   ```bash
   dms raw get <pageId> > <scratch>/backups/page_<pageId>.good.json
   ```
2. **Restore instantly if a shot comes back blank / the section count drops:**
   ```bash
   # confirm the loss first
   dms raw get <pageId> | node -e 'let s="";process.stdin.on("d",d=>s+=d).on("end",()=>console.log(JSON.parse(s).data.draft_sections?.length))'
   # restore the data object
   dms raw update <pageId> --data "$(node -e 'console.log(JSON.stringify(require("./<scratch>/backups/page_<pageId>.good.json").data))')"
   ```
3. **Take few, settled shots** (`--wait` generous, `networkidle`), not rapid-fire
   loops. Component-row edits (`raw update <sectionId>`) and card config are safe; it's
   the *page row* in edit mode that's fragile.
4. Component edits live in their own rows, so restoring the page never undoes card
   work — the page just re-points its layout at the (intact) components.

### Theme edits need a dev-server restart (the loop's other foot-gun)

Component edits (the Card's included) and card-config (data) edits hot-reload, so the loop shows
them immediately. **Code-theme edits (the brand's `theme*.js` files) are assembled at app
boot and do NOT reliably hot-rebuild** — the dev server *serves* the new module (you
can `curl` it to confirm) while the running app keeps the old theme object. If a theme
change isn't showing, restart `npm run dev` before concluding the edit is wrong. (Cost
real debugging: a header-casing theme fix looked broken for several shots purely
because the live theme was stale.)

### Caveats (each one will bite once)

- **Dev server must be up** (`npm run dev`) and the **DMS server** running
  (`:3001`), with the **draft page** saved. The screenshot reflects current draft
  state.
- **Auth (you WILL hit this on a draft page).** Playwright's context starts with no
  cookies, so an auth-gated DMS site redirects to `/auth/login` and the card never
  renders. Worse: a **draft** page can only be seen at `/edit/<slug>` (view mode
  shows only *published* sections — 0 on a draft), and edit is auth-gated. So you
  need a saved session. Capture one once with the headed helper, then pass it with
  `--storage`:
  **Headless (preferred when you have dev credentials — no browser needed):**
  ```bash
  node mint-token.mjs \
    --host http://localhost:3001 \
    --email "$DMS_EMAIL" --password "$DMS_PASSWORD" --project npmrdsv5 \
    --origin http://www.localhost:5173/npmrds \
    --out <scratch>/auth.json
  ```
  ([`mint-token.mjs`](./examples/scripts/mint-token.mjs); credentials come from the
  `DMS_EMAIL` / `DMS_PASSWORD` env vars, never the command line of a shared doc.)
  The app stores its JWT in `localStorage.userToken` (the auth pattern's login page
  writes it); the login route is a plain
  `POST {API_HOST}/login {email, password, project}` → `{user:{token}}` on the same
  host the CLI uses (`VITE_API_HOST`, e.g. `http://localhost:3001`). `mint-token.mjs`
  calls it and writes the storageState seeding that one key. **This is how you refresh
  an expired token in an agent loop** (the headed helper can't run without a display).
  Confirm the live page is reachable.

  **Headed (when there are no API credentials / SSO only):**
  ```bash
  node save-auth.mjs \
    --url "http://www.localhost:5173/npmrds/edit/<slug>?year_record=2025" \
    --out <scratch>/auth.json
  # a real browser window opens — log in by hand; it saves & closes itself
  ```
  (`save-auth.mjs` is gone too: it opened a headed Chromium at `--url`, waited for the
  login to land, and wrote `context.storageState()` to `--out`.)
  Then `node card-shot.mjs … --storage <scratch>/auth.json`.
  Tokens expire ~6h; re-mint when shots start landing on `/auth/login`. The token is a
  JWT — decode its `.exp` to check freshness. On an open localhost, omit `--storage`.
- **Draft pages need `/edit/`, and the host is per-pattern (subdomain OR path-mount — check
  `dms pattern show`, don't assume).** The live URL is either
  `http://<pattern-subdomain>.localhost:5173/edit/<slug>` or, for a path-mounted pattern,
  `http://www.localhost:5173/<mount>/edit/<slug>` (e.g. npmrds_sub: `www.localhost:5173/npmrds/
  edit/<slug>`, since it moved off the `npmrds` subdomain 2026-09-02 — see
  `traversing-dms-pages.md`'s subdomain gotcha), not the `/list` admin base. Sections render as
  `<div id="<sectionId>">`, so the live selector is `[id="<sectionId>"]` (CSS ids
  can't start with a digit, so use the attribute form, not `#2173919`).
- **Selector stability.** Prefer an id/`data-` attribute over deep class chains; the
  live DOM's classes are theme-driven and churn.
- **It's a ruler, not a generator.** Playwright tells you *how far off* you are; it
  never writes card config. The inventory table (Step 1) is still where the mapping
  happens.
- **Don't commit screenshots.** Keep them in a gitignored scratch folder.

---

## Worked target — the MAP-21 interstate KPI card

| Atom | Decision | Status |
|------|----------|--------|
| Title, big-value style, target text, margin caption, alignment | authorable (Step 2 rungs 1/2/4) | do first |
| `status_pill` | column type (rung 3) | ledger |
| `target_bar` | column type (rung 3) | ledger |
| `delta` (sign+arrow+color) | formatFn or column type (rung 3) | ledger |

Live card: section **2173919** on page **2173915**; mockup atom
`[data-dms-section="kpi-interstate"]`. The three column types were the
primitive-gap ledger items of the MAP-21 single-page build; once built and
registered, the card is pure cell composition.

## Second worked target — a whole PAGE of atoms (WCDB public, 2026-08-15)

The loop scales down to one card and up to a page set, and skipping it has a
recognisable signature: **pages that are wired correctly and render wrong**. The
WCDB public-pages build shipped eight pages with correct bindings and no query errors, then measured them
against the mockups and found the same mistake repeated everywhere — **lists
built as tables where the design is a card grid**. The executive board came out
**1465px against the design's 3095** (47%), not from missing content but from
missing arrangement: the design is six department cards each holding a 2-up grid
of role tiles.

Two lessons worth carrying:

- **Do Step 1 per SECTION, not per page.** "A list" is not an atom. Whether the
  design's list is a table or a grid of tiles decides `cardsGridSize`,
  `cardBorder` and whether it is one section or one-per-group — and that decision
  is invisible if you only read the data shape.
- **Height ratio is a cheap progress metric.** `card-shot` prints
  `live is N% of the design's`; that single number tracks a transcription better
  than eyeballing, and it is what turned "looks a bit off" into "47%".

## Source-of-truth files

- `card-shot.mjs` — the Playwright screenshot/compare helper described in Step 4 (not
  kept; it drove the local Chrome via `--chrome`, defaulting to `/usr/bin/google-chrome`,
  and wrote `<name>.compare.png` plus the height ratio).
- [`card-layout.md`](./card-layout.md) — every Card display/column knob, the `formatFn` table, `cardHints`.
- [`creating-page-section-components.md`](./creating-page-section-components.md) — how to build a column type / section.
- [WCDB `columnTypes/`](./examples/plugins/wcdb/theme/columnTypes/streamPlayer.jsx) — `streamPlayer`, `portraitBanner`, `nowIndicator`:
  worked single-element column types (the pattern atoms 1/5/6 should follow).
- The themes-layer guide ([copy](./examples/themes/CLAUDE.md)) — the configure-the-Card-don't-write-a-component principle.
