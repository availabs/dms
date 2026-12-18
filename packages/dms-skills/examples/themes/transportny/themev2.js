// TransportNY · DMS theme overlay — v2
// ─────────────────────────────────────────────────────────────────────────────
// Built by translating the v2 design system at
// ./TransportNY Design System/dms_design_system_v2/  using the
// translating-design-system-to-dms-theme.md skill. Replaces theme.js
// once verified.
//
// What's preserved from the original theme.js (NOT taken from v2):
//   • Widget imports (LogoNav, QuickLinks) and the `widgets` registry
//   • pageComponents (AddPageButton, Header) — used as page-section types
//   • navOptions.authMenu (Datasets · Site Manager · Admin — last two group-gated)
//   • The full `sidenav` block — both `transportny-dark` (active) and
//     `compact` styles, verbatim. The user prefers where these are.
//   • layout.options.sideNav.bottomMenu — keeps QuickLinks alongside
//     UserMenu (v2's design didn't carry QuickLinks across)
//
// Everything else (textSettings, layoutGroup, topnav, button, dataCard,
// table, pill, lexical, pages.*, datasets.*, auth.*, …) is the v2
// translation.
//
// Suggestions for follow-up passes (NOT applied here):
//   - `logo` is shipped as a flat theme matching Logo.theme.js's
//     actual keys (logoWrapper / imgClass / titleWrapper / etc.). v2's
//     design system used renamed keys (wrapper/image/text) which would
//     have silently no-op'd against the source — skill §3.1. v1's
//     responsive `@container` behavior is preserved so the logo
//     collapses cleanly inside the active compact sidenav (hides
//     title under 120px).
//   - The sidenav block uses v2 brand conventions throughout:
//     `font-['Proxima_Nova']` → `font-proxima` (Tailwind v4 named
//     family from the @theme block) and `yellow-400` → `#FACC15`.
// ─────────────────────────────────────────────────────────────────────────────

import LogoNav from "./LogoNav";
import QuickLinks from "./QuickLinks";
import Header from "./components/Header";
import AddPageButton from "./components/AddPageButton";
import ReportRouteList from "./components/ReportRouteList"
import ReportPageHeader from "./components/ReportPageHeader"
import { npmrdsMeasureMenu } from "./components/MeasurePicker"
import { resolveLegendUnit } from "./components/MeasurePicker/resolveLegendUnit"
import { calloutStatMenu } from "./components/CalloutStatPicker"
import { npmrdsQuickControls } from "./components/QuickControls"
import RouteComparison from "./components/RouteComparison"
import CreateReportButton from "./components/CreateReportButton"
import ChooseReportButton from "./components/ChooseReportButton"
import ChooseRouteButton from "./components/ChooseRouteButton"
import ReportsListRail from "./components/ReportsListRail"
import { resolveReportDisplayText } from "./components/ReportRouteList/resolveReportDisplayText"

import icons from "./icons";
import { withLegacyDatasets } from '../_legacy/datasets';
import { withLegacyPages } from '../_legacy/pages';

// ─────────────────────────────────────────────────────────────────────────────
// textSettings — the global type scale.
//
// MEASURE RULE (page authoring): hero/section title + description blocks almost
// always want a section `size` of 6 or 8 — NOT 12 — to reproduce the designs'
// text wrap (the mockups cap ledes at ~640-760px). A full-width prose section
// reads as off-brand even with the right tokens. See
// skills/creating-pages-from-a-design-pattern.md §5.6.7 ("measure" pattern).
// ─────────────────────────────────────────────────────────────────────────────
const F_DISP = "font-display";   // Oswald
const F_SANS = "font-proxima";   // Proxima Nova / Source Sans 3
const F_MONO = "font-mono";

const INK   = "text-[#0F1722]";  // primary ink
const INK_2 = "text-[#37576B]";  // secondary ink

const textSettings = {
  options: {
    activeStyle: 0,
    slashKeys: [
      "displayMax", "displayHero", "displayXL", "displayLG", "displayMD", "displaySM", "displayXS",
      "displayItalicLG", "displayItalicMD",
      "proseLG", "prose", "proseSM", "proseXS", "prosePre",
      "metaMD", "metaSM", "metaXS", "metaAccent", "chip",
      "kicker", "cardTitle", "cardTitleSM", "labelSM", "labelMD", "btnPrimary", "btnOutline", "toggleOn", "toggleOff",
      "viewTabOn", "viewTabOff", "viewTabOffLeft", "viewTabOnRight", "btnOutlineLG", "hairline",
      "statNum", "statXL", "statLG", "statMD", "buttonRow", "kickerXS",
    ],
  },
  styles: [{
    name: "default",

    // ── Heading roles — Lexical backfill, Header section ──
    // h1 is set to the displayLG style (38px uppercase) rather than
    // the 52px displayHero, because this site is product-page-heavy
    // and h1 → page title in most contexts. Reach displayHero
    // explicitly via styled-paragraph for marketing/landing heroes.
    h1: `${F_DISP} font-semibold text-[38px] leading-[1.05] tracking-tight uppercase ${INK} scroll-mt-36`,
    h2: `${F_DISP} font-semibold text-[28px] leading-[1.1] ${INK} scroll-mt-36`,
    h3: `${F_DISP} font-semibold text-[28px] leading-[1.1] ${INK} scroll-mt-36`,
    h4: `${F_DISP} font-medium text-[20px] leading-[1.2] ${INK} scroll-mt-36`,
    h5: `${F_DISP} font-medium text-[16px] leading-[1.3] uppercase tracking-wide ${INK} scroll-mt-36`,
    h6: `${F_DISP} font-medium text-[14px] leading-[1.4] uppercase tracking-[0.16em] text-slate-700 scroll-mt-36`,

    // ── Display ladder (Oswald) — chrome, page titles, KPI giants ──
    displayMax:  `${F_DISP} font-semibold text-[64px] leading-[1.02] tracking-tight ${INK}`,
    displayHero: `${F_DISP} font-semibold text-[52px] leading-[1.02] tracking-tight ${INK}`,
    displayXL:   `${F_DISP} font-semibold text-[44px] leading-[1.05] tracking-tight ${INK}`,
    displayLG:   `${F_DISP} font-semibold text-[38px] leading-[1.05] tracking-tight uppercase ${INK}`,
    displayMD:   `${F_DISP} font-semibold text-[28px] leading-[1.1] ${INK}`,
    displaySM:   `${F_DISP} font-medium text-[22px] leading-[1.2] ${INK}`,
    displayXS:   `${F_DISP} font-medium text-[18px] leading-[1.25] ${INK}`,
    // 26px UPPERCASE — the ladder had no rung between `displayLG` (38px, uppercase)
    // and `displayMD` (28px, proper case), and the NPMRDS Reports header drops its
    // page title to 26px uppercase so it sits on the search row's baseline
    // (npmrds-reports.html revision 9: "fit the title the search bar and the buttons
    // on one line"). ADDITIVE — neither neighbour changes, so every existing page
    // title renders exactly as before.
    displayMDCaps: `${F_DISP} font-semibold text-[26px] leading-[1.05] tracking-tight uppercase ${INK}`,

    // ── Display italic — editorial pull quotes ──
    displayItalicLG: `${F_DISP} italic font-medium text-[28px] leading-[1.2] ${INK_2}`,
    displayItalicMD: `${F_DISP} italic font-medium text-[20px] leading-[1.3] ${INK_2}`,

    // ── Prose ladder (Proxima Nova) — running copy ──
    proseLG: `${F_SANS} text-[16px] leading-[1.65] text-slate-700`,
    prose:   `${F_SANS} text-[14.5px] leading-[1.65] text-slate-700`,
    proseSM: `${F_SANS} text-[12.5px] leading-[1.55] text-slate-600`,
    proseXS: `${F_SANS} text-[11.5px] leading-[1.5] text-slate-500`,
    // prose that preserves authored line breaks (ticket steps-to-reproduce, multi-line notes)
    prosePre: `${F_SANS} text-[14px] leading-[1.65] text-slate-700 whitespace-pre-line`,

    // ── Meta ladder (mono) — kickers, metadata, codes ──
    // The `!` (important) suffix on font/size/color overrides the
    // lexical.paragraph defaults that StyledParagraphNode appends
    // rather than replaces — without `!`, the paragraph's
    // text-[14.5px] font-sans text-slate-700 win over these tokens
    // (Tailwind compile order is non-deterministic for arbitrary
    // values). Leading/tracking/uppercase don't conflict so they
    // need no override.
    metaMD: `font-mono! text-[12px]! leading-[1.45] tabular-nums text-slate-600!`,
    metaSM: `font-mono! text-[11px]! leading-[1.4] uppercase tracking-[0.18em] text-slate-500!`,
    metaXS: `font-mono! text-[10px]! leading-[1.4] uppercase tracking-[0.18em] text-slate-400!`,
    // Accent meta — the amber data callout under hero KPIs ("51% non-recurrent —
    // incidents, work zones, weather"). Mono like metaMD, NOT uppercase, amber-700.
    metaAccent: `font-mono! text-[12px]! leading-[1.45] tabular-nums font-medium text-[#B45309]!`,
    // ── Emphasised metric pair (additive, 2026-08-24) — a mono/tabular figure that needs
    // more weight than metaMD/metaAccent without competing with a statXL headline. Added for
    // the congestion Cost-of-Congestion card, where the recurrent / non-recurrent split sat at
    // 12px under a 52px total and was reported unreadable (QA 2211340). `metaStrongAccent` is
    // the amber twin so the non-recurrent figure keeps its colour distinction when both grow.
    metaStrong: `font-mono! text-[15px]! leading-[1.35] tabular-nums font-semibold ${INK}!`,
    metaStrongAccent: `font-mono! text-[15px]! leading-[1.35] tabular-nums font-semibold text-[#B45309]!`,
    // Chip — the bordered as-of badge on data cards ("2025 · statewide",
    // "thru 2026-04"). Mono micro-caps in a hairline rounded box; works as a
    // Card valueFontStyle or a Lexical /Style token.
    chip: `font-mono! text-[9.5px]! uppercase tracking-[0.14em] text-slate-400! border border-zinc-950/10 rounded px-1.5 py-0.5 inline-block w-fit`,

    // Button row — a paragraph whose ONLY content is a button node (a card's CTA rail).
    // Lexical emits a trailing <br> in such a paragraph, and the paragraph's own strut
    // then spends a full 22.5px line box on it — measured as ~26px of dead white below
    // every doorway CTA, where the mockup's rail is flush with the card's bottom edge.
    // StyledParagraphNode REPLACES the paragraph class, so this token is the whole
    // declaration: zero leading collapses the phantom line, and dropping the default
    // `mb-4` removes the margin the mockup does not have. ADDITIVE — no existing token
    // changes, and a paragraph that does not opt in renders exactly as before.
    buttonRow: `leading-[0]`,

    // Editorial kicker — the "// 01" amber labels that head sections
    kicker: `font-mono! text-[11px]! uppercase tracking-[0.2em] text-[#CA8A04]!`,
    // Compact kicker — the same amber label inside a CARD header, where the mockups
    // draw it a notch smaller and tighter (`text-[10px] tracking-[0.18em]`, e.g.
    // npmrds-home.html § 02 "// change over time"). At `kicker`'s 11px/0.2em that
    // label wraps to a second line in a card column and costs 22px of band height.
    // ADDITIVE — `kicker` itself is unchanged, so every band head renders as before.
    kickerXS: `font-mono! text-[10px]! uppercase tracking-[0.18em] text-[#CA8A04]!`,
    // Group-head kicker — the numeral that heads a template GROUP inside a band
    // (npmrds-reports.html: `font-mono text-[10.5px] uppercase tracking-[0.2em]
    // text-[#CA8A04]`, byte-for-byte). Why it cannot be `kicker`: `kicker` declares no
    // leading, and a lexical section's own wrapper sets an ABSOLUTE `leading-[22.4px]`
    // that every child inherits — so a one-line kicker paragraph measured a 22.4px line
    // box against the mockup's 15.75px (P7, 2026-08-20; 9 places on the reports page).
    // `leading-[1.5]` makes the line box relative to the token's own size again.
    // ADDITIVE — `kicker` is the BAND kicker on every transportny page and is unchanged.
    kickerSM: `font-mono! text-[10.5px]! leading-[1.5] uppercase tracking-[0.2em] text-[#CA8A04]!`,
    nav:    `${F_DISP} font-medium text-[13.5px] uppercase tracking-wide`,

    // Card title — Oswald uppercase 18px (product / feature cards)
    cardTitle: `${F_DISP} font-medium text-[18px] leading-[1.15] tracking-tight uppercase ${INK}`,
    // Compact card title — Oswald uppercase 15px (mode / metric cards; cardTitle is 18px)
    cardTitleSM: `${F_DISP} font-medium text-[15px] leading-[1.15] tracking-tight uppercase ${INK}`,
    // Proper-case display label — small stat-box / lifecycle-step labels ("In progress",
    // "Resolved / closed") where the meta ladder's uppercase would shout. Oswald 12.5px medium.
    labelSM: `${F_DISP} font-medium text-[12.5px] leading-[1.3] text-slate-700`,
    // One step up from labelSM — the compact metric-panel measure name
    // (npmrds-home § 04: `font-display font-medium text-[15px] text-[#0f1722]`).
    // `cardTitleSM` is the same 15px face but UPPERCASE + tracking-tight, which
    // shouts INTERSTATE RELIABILITY in a dense 2x2 grid; `labelSM` is the right
    // case and colourless-enough face but 12.5px/slate-700. ADDITIVE — neither
    // existing token changes, so § 01's labelSM rows and every cardTitleSM on the
    // site render exactly as before.
    labelMD: `${F_DISP} font-medium text-[15px] leading-[1.3] ${INK}`,
    // Unit suffix beside a `stat_value` KPI figure ("79.8 %", "374.7 M hr/yr").
    // ⚠ `stat_value` resolves BOTH `valueFontStyle` and `unitFontStyle` against
    // textSettings (statValue.jsx reads getComponentTheme(theme,'textSettings')),
    // NOT the dataCard mirror — so a unit token has to live HERE to be reachable.
    // The column type's built-in default is a relative `text-[0.4em]` (8.8px beside
    // a 22px figure), where the designs draw `text-[12px] font-medium text-slate-500`.
    statUnitSM: `${F_DISP} text-[12px] font-medium text-slate-500`,
    // Segmented-view toggle chips — a direction-free pair (filled current view + ghost link)
    // that reads as a QA ⇄ Design toggle on the control-room detail pages. Two cells with a
    // small grid gap, NOT a contained segmented control (a shared p-0.5 container isn't
    // Card-expressible — the cells grid has one uniform gap).
    toggleOn:  `font-mono! text-[10.5px]! uppercase tracking-wide inline-flex items-center w-fit h-7 px-3! py-0! rounded-md bg-[#1F3F8F] text-white! no-underline!`,
    toggleOff: `font-mono! text-[10.5px]! uppercase tracking-wide inline-flex items-center w-fit h-7 px-3! py-0! rounded-md border border-zinc-950/10 bg-slate-50 text-slate-500! hover:text-slate-800 no-underline! cursor-pointer`,
    // Primary action link-as-button — the brand press-button (blue face, darker bottom edge,
    // Oswald caps). For links that should read as buttons (header-band actions like "Add ticket").
    // `!` beats link/paragraph defaults (text color, underline) AND the dataCard value-cell
    // paddings (px-3 pb-3) that leak in when the token styles a Card value wrapper — without
    // py-0! the injected pb pushed the label off vertical center inside the fixed h-9.
    btnPrimary: `inline-flex items-center w-fit h-9 px-3.5! py-0! bg-[#1F3F8F] hover:bg-[#16307A] border-b-4 border-[#0F2D4D] text-white! no-underline! ${F_DISP} font-medium uppercase text-[12px]! tracking-wide rounded-[6px] cursor-pointer`,
    // Secondary/outline action link-as-button — quiet neighbor to btnPrimary ("All tickets").
    btnOutline: `inline-flex items-center w-fit h-9 px-3.5! py-0! bg-white hover:bg-slate-50 border border-slate-200 text-slate-600! no-underline! ${F_DISP} font-medium uppercase text-[12px]! tracking-wide rounded-[6px] cursor-pointer`,
    // ── The Reports header's 40px CONTROLS ROW (npmrds-reports.html revision 3, 2026-09-02).
    // Three ADDITIVE tokens; nothing existing moves (btnOutline stays h-9 for the control
    // room's "All tickets", toggleOn/Off stay the CR detail pages' 28px mono chips).
    // viewTabOn / viewTabOff — the `Templates | All reports` VIEW TOGGLE: two abutting static
    // Card cells in a gap-0 cells grid (max-content tracks) read as ONE segmented control —
    // the filled cell is the current surface, the white one the other. Oswald 12px uppercase
    // on h-10, #37576B fill; the outer corners carry the 6px radius, the left cell owns the
    // seam (`border-l-0` on the right one), so the pair shares a single hairline. `w-fit`
    // because a Card value div is a column-flex item and would otherwise stretch. Same
    // `px!`/`py-0!` trick as btnPrimary to beat the injected value-cell paddings.
    viewTabOn:  `inline-flex items-center w-fit h-10 px-3.5! py-0! ${F_DISP} uppercase text-[12px]! tracking-wide bg-[#37576B] border border-[#37576B] text-white! no-underline! rounded-l-[6px]`,
    viewTabOff: `inline-flex items-center w-fit h-10 px-3.5! py-0! ${F_DISP} uppercase text-[12px]! tracking-wide bg-white hover:bg-slate-50 border border-l-0 border-zinc-950/15 text-slate-500! hover:text-[#0f1722] no-underline! rounded-r-[6px] transition-colors`,
    // viewTabOffLeft / viewTabOnRight — POSITION-aware siblings of viewTabOn/viewTabOff, for a
    // toggle where the DARK/active cell is on the RIGHT (the list page: "Templates" stays left
    // per the mockup's fixed toggle order, but "All reports" is the active one there). The
    // original pair bakes "active = left cell" into the same class as the color (left cell
    // owns the full border + left radius, right cell drops its left border + owns the right
    // radius) — reusing them with the active cell on the right put the radius/seam on the WRONG
    // sides (found live, 2026-09-03: gap between the two pills, each one's rounded corner facing
    // OUT instead of the two square corners meeting in the middle). These two mirror the same
    // "whichever cell is on the left keeps its full border + left radius; whichever is on the
    // right drops its left border + owns the right radius" rule, just with the color swapped.
    viewTabOffLeft: `inline-flex items-center w-fit h-10 px-3.5! py-0! ${F_DISP} uppercase text-[12px]! tracking-wide bg-white hover:bg-slate-50 border border-zinc-950/15 text-slate-500! hover:text-[#0f1722] no-underline! rounded-l-[6px] transition-colors`,
    viewTabOnRight: `inline-flex items-center w-fit h-10 px-3.5! py-0! ${F_DISP} uppercase text-[12px]! tracking-wide bg-[#37576B] border border-l-0 border-[#37576B] text-white! no-underline! rounded-r-[6px]`,
    // btnOutlineLG — the header's "New route": btnOutline's shape at the controls row's h-10,
    // ink text, hover border in the Reports field colour (mockup: `h-10 px-3.5 rounded-[6px]
    // bg-white border border-zinc-950/15 text-[#0f1722] hover:border-[#37576B]`).
    // `whitespace-nowrap` (2026-09-03): the owner put New route in a size-1 section (92px at
    // 1440, 79px at 1280) and the 84.7px button wrapped to "NEW / ROUTE"; a button label never
    // wraps, so it overflows its column instead — 5.7px / 19px into the band's 32px right margin.
    btnOutlineLG: `inline-flex items-center w-fit h-10 px-3.5! py-0! whitespace-nowrap bg-white border border-zinc-950/15 hover:border-[#37576B] ${INK}! no-underline! ${F_DISP} uppercase text-[12px]! tracking-wide rounded-[6px] cursor-pointer transition-colors`,
    // hairline — a 1px rule drawn by an EMPTY styled paragraph, for the "rule fills the rest of
    // the line" idiom (npmrds-reports.html group heads: `<span class="flex-1 h-px bg-zinc-950/10">`).
    // A lexical paragraph cannot draw a rule that stops at its own line, but a layout-container
    // ITEM can: put this paragraph in a `minmax(0,1fr)` column beside the head's runs and it
    // stretches to the remaining width. `h-px!` + `overflow-hidden` clip the `<br>` Lexical emits
    // for an empty paragraph; `my-0!` beats the paragraph's own vertical margin.
    hairline: `block w-full h-px! min-h-0! my-0! overflow-hidden leading-none bg-zinc-950/10`,
    // Stat giant — mono tabular figure (KPI / coverage numbers). Vertical margin
    // gives the big number breathing room from the label above + sublabel below
    // (statNum is used only on stat cards, so this margin is effectively per-instance).
    statNum:   `font-mono! text-[40px]! font-medium leading-[1.05] tabular-nums ${INK}! mt-2! mb-2.5!`,
    // ── Display stat numbers (Oswald, tabular) — the brand's KPI / metric figures on
    // data cards, matching the design mockups (statNum above is the mono variant). Use
    // statXL for hero KPIs (52px), statLG for stat-strip / compact KPIs (28px), statMD
    // for inline metric figures like a mode card's count (22px).
    statXL: `${F_DISP} font-semibold text-[52px] leading-[1.0] tracking-tight tabular-nums ${INK}`,
    statLG: `${F_DISP} font-semibold text-[28px] leading-[1.05] tabular-nums ${INK}`,
    statMD: `${F_DISP} font-semibold text-[22px] leading-[1.15] tabular-nums ${INK}`,

    // ── Legacy generic size scale ──
    textXS:           `text-[11px] font-medium`,
    textXSReg:        `text-[11px] font-normal`,
    textXSBold:       `text-[11px] font-bold`,
    textSM:           `text-[12.5px] font-medium`,
    textSMReg:        `text-[12.5px] font-normal`,
    textSMBold:       `text-[12.5px] font-bold`,
    textSMSemiBold:   `text-[12.5px] font-semibold`,
    // ── Emphasis rungs for the map hover popup (2026-09-22) ──
    // What marks ONE row of a popup as the important one — the map hover's selected-measure
    // row. Bold AND brand ink together: on a panel whose labels are `text-slate-500` and
    // whose values are `text-slate-800`, going to near-black is what actually reads as
    // emphasis, and the weight alone does not (tried and rejected, owner 2026-09-22; a size
    // step to 15px was rejected the other way, as too loud).
    //
    // ⚠ WRITTEN WITH A LEADING `!` ON EVERY CLASS, AND THAT IS LOAD-BEARING. The map hover
    // path resolves a font token by name and runs it through `toImportantClasses`
    // (SymbologyViewLayer.jsx), which prefixes each class with `!` **unless it already
    // starts with one**. Tailwind v4 only emits classes it finds by SCANNING SOURCE TEXT,
    // and a name assembled at runtime is never scanned — so a plain token like
    // `font-semibold` is handed to the DOM as `!font-semibold`, which was never generated
    // and silently does nothing. Measured in-page 2026-09-22: `font-semibold` → 600,
    // `!font-semibold` → 400. Writing the `!` here puts the literal in this file, where the
    // scanner does see it, and leaves `toImportantClasses` with nothing to add.
    //
    // This is also why the popup's DEFAULT label style is inert — core falls back to
    // `textXS`, ships `!text-[11px] !font-medium`, and neither class exists, so labels
    // render at the theme's own 10px. Do not "fix" that by dropping the `!` from the plain
    // scale above: those rungs are shared with Card cells, which apply them directly.
    //
    // It is also why the first two attempts at this row read as "nothing changed": both were
    // written in plain classes, so the ONLY thing that ever reached the DOM was the font
    // size (`!text-[12.5px]` happens to exist in scanned source; `!font-semibold` and
    // `!text-[#0F1722]` did not). Verified in-page after the rewrite: `!font-semibold` → 600,
    // `!font-bold` → 700, `!text-[11px]` → 11px, all previously inert.
    textXSBoldInk:      `!text-[11px] !font-bold !text-[#0F1722]`,
    textSMSemiBoldInk:  `!text-[12.5px] !font-semibold !text-[#0F1722]`,
    textBase:         `text-[14.5px] font-normal leading-[1.6]`,
    textBaseMed:      `text-[14.5px] font-medium leading-[1.6]`,
    textBaseSemiBold: `text-[14.5px] font-semibold leading-[1.6]`,
    textMD:           `text-[15px] font-medium`,
    textMDReg:        `text-[15px] font-normal`,
    textMDBold:       `text-[15px] font-bold`,
    textMDSemiBold:   `text-[15px] font-semibold`,
    textLG:           `text-[18px] font-medium`,
    textLGReg:        `text-[18px] font-normal`,
    textLGBold:       `text-[18px] font-bold`,
    textXL:           `text-[20px] ${F_DISP} font-medium`,
    textXLReg:        `text-[20px] ${F_DISP} font-normal`,
    textXLSemiBold:   `text-[20px] ${F_DISP} font-semibold`,
    textXLBold:       `text-[20px] ${F_DISP} font-bold`,
    text2XL:          `text-[24px] ${F_DISP} font-semibold`,
    text2XLReg:       `text-[24px] ${F_DISP} font-normal`,
    text2XLSemiBold:  `text-[24px] ${F_DISP} font-semibold`,
    text2XLBold:      `text-[24px] ${F_DISP} font-bold`,
    text3XL:          `text-[28px] ${F_DISP} font-semibold`,
    text3XLReg:       `text-[28px] ${F_DISP} font-normal`,
    text3XLSemiBold:  `text-[28px] ${F_DISP} font-semibold`,
    text3XLBold:      `text-[28px] ${F_DISP} font-bold`,
    text4XL:          `text-[34px] ${F_DISP} font-semibold tracking-tight`,
    text4XLBold:      `text-[34px] ${F_DISP} font-bold tracking-tight`,
    text5XL:          `text-[40px] ${F_DISP} font-semibold tracking-tight`,
    text5XLBold:      `text-[40px] ${F_DISP} font-bold tracking-tight`,
    text6XL:          `text-[52px] ${F_DISP} font-semibold tracking-tight`,
    text7XL:          `text-[64px] ${F_DISP} font-semibold tracking-tight`,
    text8XL:          `text-[80px] ${F_DISP} font-semibold tracking-tight`,

    // ── Tabular numeric variants ──
    numXS:   `${F_MONO} text-[11px] tabular-nums`,
    numSM:   `${F_MONO} text-[12.5px] tabular-nums`,
    numBase: `${F_MONO} text-[14.5px] tabular-nums`,
    numMD:   `${F_MONO} text-[18px] font-medium tabular-nums`,
    numLG:   `${F_MONO} text-[22px] font-medium tabular-nums`,
    numXL:   `${F_MONO} text-[28px] font-medium tabular-nums`,
    num2XL:  `${F_MONO} text-[40px] font-medium tabular-nums`,
    // "Diagnostic" — a value that's shown but isn't scored against a target.
    // Compliance matrices use this on rows like PHED total (informational, no
    // pass/fail). Only the color/weight is declared so it stacks with the
    // table's `cellInner text-[13px]` without conflicting on font-size.
    numDiag: `${F_MONO} tabular-nums text-slate-500`,
    // Micro-mono numeric — for compliance-matrix row numbers ("01", "02"…).
    // `!` overrides the table's `cellInner text-[13px] text-slate-700`.
    numMicro: `${F_MONO}! text-[11px]! tabular-nums text-slate-400!`,

    // ── Semantic aliases ──
    body:       `${F_SANS} text-[14.5px] font-normal leading-[1.65] text-slate-700`,
    bodySmall:  `${F_SANS} text-[12.5px] font-normal leading-[1.55] text-slate-600`,
    caption:    `${F_SANS} text-[12px] font-normal text-slate-500`,
    label:      `${F_SANS} text-[13px] font-medium text-slate-700`,
    designator: `${F_MONO} text-[10.5px] uppercase tracking-[0.18em] text-slate-500`,
  }],
};

// ─────────────────────────────────────────────────────────────────────────────
// Layout — page chrome.
//   default → marketing/landing (no nav)
//   app     → canonical product surface (SideNav + pane bg) · most pages
//   bare    → auth / embedded
//
// bottomMenu keeps QuickLinks alongside UserMenu (v1 had this; v2 didn't).
// ─────────────────────────────────────────────────────────────────────────────
const layout = {
  options: {
    activeStyle: 1, // most pages use `app`
    sideNav: {
      size: "compact",
      nav: "main",
      activeStyle: 0,
      subMenuActivate: "onHover",
      topMenu:    [{ type: "LogoNav" }],
      bottomMenu: [
        { type: "QuickLinks" },
        { type: "UserMenu", options: { activeStyle: 0, navigableMenuActiveStyle: 0 } },
      ],
    },
    topNav: { size: "none", nav: "none", activeStyle: null, leftMenu: [], rightMenu: [] },
  },
  styles: [
    {
      name: "default",
      outerWrapper: "bg-white",
      wrapper:      "relative isolate flex min-h-svh w-full max-lg:flex-col",
      wrapper2:     "flex-1 flex flex-col items-stretch max-w-full min-h-screen",
      wrapper3:     "flex flex-1 items-start min-w-0",
      childWrapper: "flex-1 flex flex-col h-full min-w-0",
    },
    {
      name: "app",
      outerWrapper: "bg-[#ECEEF2]",
      wrapper:      "relative isolate flex min-h-svh w-full max-lg:flex-col",
      wrapper2:     "flex-1 flex flex-col items-stretch max-w-full min-h-screen lg:ml-60",
      wrapper3:     "flex flex-1 items-start min-w-0",
      childWrapper: "flex-1 flex flex-col h-full bg-[#ECEEF2] min-w-0",
    },
    {
      name: "bare",
      outerWrapper: "bg-[#ECEEF2]",
      wrapper:      "relative isolate flex min-h-svh w-full place-content-center",
      wrapper2:     "flex-1 flex flex-col items-center justify-center max-w-full min-h-screen",
      wrapper3:     "flex flex-1 items-center justify-center w-full",
      childWrapper: "flex-1 flex flex-col items-center justify-center w-full h-full",
    },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────
// LayoutGroup — bands of content within a Layout (v2)
// ─────────────────────────────────────────────────────────────────────────────
const layoutGroup = {
  options: { activeStyle: 0 },
  styles: [
    {
      // Band Y padding stays minimal (py-2): sections carry their own p-3 gutters
      // (sectionArray defaultPaddingStep), so the band only needs a slim frame.
      name: "content",
      wrapper1: "w-full bg-[#ECEEF2] py-2",
      wrapper2: "mr-auto w-full max-w-[1480px] pl-12 pr-8 flex flex-col gap-6",
      wrapper3: "",
    },
    {
      name: "content_tint",
      wrapper1: "w-full bg-[#E4E8EE] py-2",
      wrapper2: "mr-auto w-full max-w-[1480px] pl-12 pr-8 flex flex-col gap-6",
      wrapper3: "",
    },
    // workbench — full-screen tool surface (Freight Atlas map v2): NO max-width,
    // NO gutters, NO band padding. The single section (padding "p-0") fills
    // everything beside the sidenav; height comes from the section's element
    // (the Map component's `screen` = 100vh option). overflow-hidden so the map
    // owns the viewport with no page scroll.
    {
      name: "workbench",
      wrapper1: "w-full h-screen overflow-hidden bg-[#ECEEF2]",
      wrapper2: "w-full h-full",
      wrapper3: "h-full",
    },
    // card — ONE white card floating on the grey pane, holding a run of sections as a
    // single composed unit (no inter-section grey gutters). The white surface + border
    // + rounding live on wrapper3 (the innermost band layer that directly wraps the
    // sections). Used to fuse the month-strip + time-space grid (merged into one band)
    // so they read as one card rather than two stacked cards.
    {
      name: "card",
      wrapper1: "w-full bg-[#ECEEF2] py-4",
      wrapper2: "mr-auto w-full max-w-[1480px] pl-12 pr-8",
      wrapper3: "bg-white rounded-2xl border border-zinc-950/10 shadow-sm px-3 py-4 flex flex-col gap-2",
    },
    // panel — like `card` but a plain WHITE FIELD: no border, no rounding, no shadow.
    // Holds a run of sections as one composed unit WITHOUT reading as a boxed card
    // (per the corridor explorer: combined header → month strip → date → grid → legend).
    {
      name: "panel",
      wrapper1: "w-full bg-[#ECEEF2] py-4",
      wrapper2: "mr-auto w-full max-w-[1480px] pl-12 pr-8",
      wrapper3: "bg-white px-5 py-5 flex flex-col gap-2",
    },
    {
      name: "header",
      wrapper1: "w-full bg-white border-b border-zinc-950/10",
      wrapper2: "mr-auto w-full max-w-[1480px] pl-12 pr-8 py-2 flex flex-col gap-4",
      wrapper3: "",
    },
    {
      // breadcrumb — slim white bar (h-11) for a breadcrumb row, matching the datasets
      // pages shell: full-width white band + hairline bottom border, content boxed to the
      // same max-w-[1480px]/pl-12 as the content bands so the crumb left-aligns with them.
      // Additive: only pages that opt a group into theme:"breadcrumb" use it.
      name: "breadcrumb",
      wrapper1: "w-full bg-white border-b border-zinc-950/10",
      wrapper2: "mr-auto w-full max-w-[1480px] pl-12 pr-8 h-11 flex items-center",
      wrapper3: "",
    },
    {
      // Tight top-of-page nav bar — fixed height, no vertical padding (unlike
      // `header`, which is py-10 for page-title blocks). For a topnav band that
      // holds one full-width section (brand + links + actions row). wrapper2
      // matches the content bands (mr-auto max-w-[1480px] pl-12 pr-8) so the nav
      // left-aligns and shares their content width.
      name: "topbar",
      wrapper1: "w-full bg-white border-b border-zinc-950/10",
      // flex-COL (not items-center row): a row would shrink-wrap the section to its
      // content width; flex-col stretches the section to the full band width (cross-axis
      // stretch, like the content bands) while justify-center centers it in the 60px bar.
      wrapper2: "mr-auto w-full max-w-[1480px] pl-12 pr-8 h-[60px] flex flex-col justify-center",
      wrapper3: "",
    },
    {
      name: "hero",
      wrapper1: "w-full tny-hero-topo border-b border-zinc-950/10",
      wrapper2: "mr-auto w-full max-w-[1480px] pl-12 pr-8 py-2 flex flex-col gap-5",
      wrapper3: "",
    },
    {
      // hero_dark — "the gantry": a dusk guide-sign band (landing page hero).
      // Dark navy field with faint lane lines + a blue glow, gold retroreflective
      // bottom edge; sections inside carry inverse (white) type via inline lexical
      // styles. Additive: only groups that opt into theme:"hero_dark" use it.
      name: "hero_dark",
      wrapper1: "w-full border-b-4 border-[#FACC15] bg-[#0F1722] bg-[radial-gradient(circle_at_80%_-20%,rgba(31,63,143,0.35),transparent_55%),repeating-linear-gradient(90deg,transparent_0_118px,rgba(255,255,255,0.035)_118px_120px)]",
      wrapper2: "mr-auto w-full max-w-[1480px] pl-12 pr-8 pt-6 pb-8 flex flex-col gap-5",
      wrapper3: "",
    },
    {
      // hero_atlas — the landing hero: light survey-sheet field behind the hero
      // copy and product panels. Gold edge stays. (The animated three.js road
      // backdrop was removed 2026-07-15 — the dependency wasn't worth the small
      // design win; the static gradient carries the style.)
      name: "hero_atlas",
      wrapper1: "w-full relative overflow-hidden border-b-4 border-[#FACC15] bg-[linear-gradient(180deg,#FCFDFE_0%,#EDF1F6_100%)]",
      wrapper2: "relative mr-auto w-full max-w-[1480px] pl-12 pr-8 pt-6 pb-8 flex flex-col gap-5",
      wrapper3: "",
    },
    {
      name: "tone_bar",
      wrapper1: "w-full bg-[#1F3F8F] text-white border-b border-black/10",
      // min-h (not fixed h-12) so the section grid can grow to contain its controls instead of
      // overflowing; items-stretch makes the grid fill the band so its cells get a definite height
      // (which lets each control's filtersWrapper h-full + items-center vertically center it).
      wrapper2: "mr-auto w-full max-w-[1480px] pl-12 pr-8 min-h-12 flex items-stretch gap-8",
      wrapper3: "",
    },
    {
      // filter_bar — a full filter strip: the `content` band's gutter + 12-col
      // sectionArray grid (auto-height) on a blue tone surface. Unlike `tone_bar`
      // (a fixed h-12 flex bar for a single row of chips), this lets a multi-control
      // filter bar with stacked labels lay out by section size and grow to contain
      // its controls. Pair with filterStyle "tone_bar" (stacked white label,
      // full-width multiselect_with_search control).
      name: "filter_bar",
      wrapper1: "w-full bg-[#1F3F8F] text-white py-4 border-b border-black/10",
      wrapper2: "mr-auto w-full max-w-[1480px] pl-12 pr-8 flex flex-col gap-6",
      wrapper3: "",
    },
    {
      name: "tone_bar_dark",
      wrapper1: "w-full bg-[#16307A] text-white border-b border-black/20",
      wrapper2: "mr-auto w-full max-w-[1480px] pl-12 pr-8 h-14 flex items-center gap-2 overflow-x-auto",
      wrapper3: "",
    },
    {
      // login.html is borderless — the form sits directly on the #ECEEF2 pane,
      // centered, max-w-[400px]. No card chrome here (the old white-card wrapper2
      // double-carded with authPages.pageWrapper). Card styling, if a future auth
      // page wants it, belongs on authPages.pageWrapper, not the group.
      // Only AuthLayout's split path (a theme with `wrapper4ImgList`) renders this
      // group; TNY takes the bare path, so auth.authPages.bare* carries the same
      // pane/centering/width for the live pages.
      name: "auth",
      wrapper1: "w-full flex-1 flex items-center justify-center px-6 py-12 bg-[#ECEEF2]",
      wrapper2: "mx-auto w-full max-w-[400px] flex flex-col",
      wrapper3: "",
    },
    {
      name: "footer",
      wrapper1: "w-full bg-white border-t border-zinc-950/10",
      wrapper2: "mr-auto w-full max-w-[1480px] pl-12 pr-8 py-4 flex items-center justify-between",
      wrapper3: "",
    },
    {
      // footer_full — `footer` for a band that HOSTS SECTIONS. `footer`'s wrapper2 is the mockup's
      // own inner div (`flex items-center justify-between`), right for hand-placed children but
      // a flex ROW that SHRINK-WRAPS a sectionArray grid to its content (measured 799.5px inside
      // a 1104px column on npmrds/reports, 2026-09-03), so a footer section could never reach the
      // column's right edge. This one stacks, like `content`. ADDITIVE — the five other pages on
      // `footer` (npmrds home/macro, tsmo home/reliability/incident_search) are untouched until
      // they opt in.
      name: "footer_full",
      wrapper1: "w-full bg-white border-t border-zinc-950/10",
      wrapper2: "mr-auto w-full max-w-[1480px] pl-12 pr-8 py-4 flex flex-col",
      wrapper3: "",
    },
    {
      name: "workbench",
      wrapper1: "w-full bg-[#ECEEF2] py-6",
      wrapper2: "w-full px-0 flex flex-col gap-6",
      wrapper3: "",
    },
    {
      // flush — full-bleed band for a page whose rail is `pages.sectionGroup`
      // styles[1] 'flush' (the report canvas's route rail), selected by the same
      // group.theme name. No max-w cap, no pl-12/pr-8 gutter: the rail hugs the
      // true page edge; the content column supplies its own inset instead
      // (pages.sectionGroup styles[1].contentCol carries px-8 py-8 for this).
      name: "flush",
      wrapper1: "w-full bg-[#ECEEF2]",
      wrapper2: "w-full",
      wrapper3: "",
    },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────
// sidenav — VERBATIM from the original theme.js. The user explicitly
// asked to defer to the existing sidenav settings.
// ─────────────────────────────────────────────────────────────────────────────
const sidenav = {
  options: {
    activeStyle: 0,
  },
  styles: [
    {
      name: "transportny-dark",
      layoutContainer1: "lg:ml-64",
      layoutContainer2: "fixed inset-y-0 left-0 w-64 max-lg:hidden",
      logoWrapper: "w-64 bg-[#12181F]",
      sidenavWrapper: "flex flex-col w-64 h-full z-20 bg-[#12181F]",
      menuItemWrapper: "flex flex-1 flex-col",
      menuItemWrapper_level_1: "",
      menuItemWrapper_level_2: "pl-4",
      menuItemWrapper_level_3: "pl-6",
      menuItemWrapper_level_4: "pl-8",
      navitemSide: "font-proxima font-[400] text-[15px] group flex items-center px-4 py-2.5 hover:bg-[#1e2530] text-slate-300 border-l-[3px] border-transparent focus:outline-none transition-all cursor-pointer",
      navitemSideActive: "font-proxima font-[500] text-[15px] group flex items-center px-4 py-2.5 bg-[#1e2530] text-white border-l-[3px] border-[#FACC15] focus:outline-none transition-all cursor-pointer",
      menuIconSide: "size-5 mr-3 text-slate-400 group-hover:text-slate-300 flex-shrink-0",
      menuIconSideActive: "size-5 mr-3 text-[#FACC15] flex-shrink-0",
      forcedIcon: "",
      forcedIcon_level_1: "",
      forcedIcon_level_2: "",
      forcedIcon_level_3: "",
      forcedIcon_level_4: "",
      itemsWrapper: "flex-1 py-4 overflow-y-auto scrollbar-sm",
      // SideNavItem's icon + label row. Until 2026-09-22 the library hard-coded this
      // class; it is now a theme key whose default adds `gap-2.5`, which stacks on
      // menuIconSide's `mr-3` (22px instead of 12px). Restated at the old value.
      // `compact` inherits it from this style.
      navItemRow: "flex-1 flex items-center justify-between",
      navItemContent: "flex-1 flex items-center justify-between transition-transform duration-300 ease-in-out",
      navItemContent_level_1: "",
      navItemContent_level_2: "",
      navItemContent_level_3: "",
      navItemContent_level_4: "",
      indicatorIcon: "ChevronRight",
      indicatorIconOpen: "ChevronDown",
      indicatorIconWrapper: "size-4 text-slate-500 transition-transform duration-200 ml-auto",
      subMenuWrapper_1: "w-full bg-[#0d1117]",
      subMenuWrapper_2: "w-full",
      subMenuWrapper_3: "w-full",
      subMenuOuterWrapper: "",
      subMenuParentWrapper: "flex flex-col w-full",
      bottomMenuWrapper: "border-t border-[#2a3545] pt-2",
      sectionDivider: "my-3 border-t border-[#2a3545]",
      sectionHeading: "px-4 py-2 text-xs font-semibold text-slate-500 uppercase tracking-wider",
      topnavWrapper: "w-full h-[50px] flex items-center pr-1",
      topnavContent: "flex items-center w-full h-full bg-[#12181F] justify-between",
      topnavMenu: "hidden lg:flex items-center flex-1 h-full overflow-x-auto overflow-y-hidden scrollbar-sm",
      topmenuRightNavContainer: "hidden md:flex h-full items-center",
      topnavMobileContainer: "bg-[#12181F]",
    },
    {
      name: "compact",
      subMenuActivate: "onHover",
      // type:"label" nav rows (e.g. the secondary nav's "Atlas" section
      // header): tiny centered mono caption — no icon, no fake nav chrome.
      navLabel: "w-full pt-3 pb-1 text-center font-mono text-[9px] font-semibold text-slate-500 uppercase tracking-[0.18em] select-none",
      layoutContainer1: "lg:ml-16",
      layoutContainer2: "fixed inset-y-0 left-0 w-16 max-lg:hidden z-20",
      logoWrapper: "w-16 bg-[#12181F]",
      sidenavWrapper: "flex flex-col w-16 h-full z-20 bg-[#12181F] items-center overflow-visible",
      menuItemWrapper: "flex justify-center",
      menuItemWrapper_level_1: "",
      menuItemWrapper_level_2: "flex flex-col w-full",
      menuItemWrapper_level_3: "",
      menuItemWrapper_level_4: "",
      navitemSide: "group relative flex items-center justify-center w-full py-3 hover:bg-[#1e2530] text-slate-400 border-l-[3px] border-transparent focus:outline-none transition-all cursor-pointer",
      navitemSideActive: "group relative flex items-center justify-center w-full py-3 bg-[#1e2530] text-white border-l-[3px] border-[#FACC15] focus:outline-none transition-all cursor-pointer",
      menuIconSide: "size-6 text-slate-400 group-hover:text-slate-300",
      menuIconSideActive: "size-6 text-[#FACC15]",
      forcedIcon: "",
      forcedIcon_level_1: "Circle",
      forcedIcon_level_2: "",
      forcedIcon_level_3: "",
      forcedIcon_level_4: "",
      itemsWrapper: "flex-1 py-4 w-full overflow-visible",
      navItemContent: "",
      navItemContent_level_1: "absolute inset-0 text-transparent",
      navItemContent_level_2: "flex-1 px-4 py-2.5 text-[14px] text-slate-300 hover:text-white hover:bg-[#2a3545] font-proxima font-[400] cursor-pointer transition-all border-l-2 border-transparent hover:border-[#FACC15]",
      navItemContent_level_3: "",
      navItemContent_level_4: "",
      indicatorIcon: "hidden",
      indicatorIconOpen: "hidden",
      indicatorIconWrapper: "hidden",
      subMenuWrapper_1: "min-w-[220px] bg-[#1a2029] border border-[#3a4555] shadow-2xl flex flex-col overflow-hidden",
      subMenuWrapper_2: "min-w-[180px] bg-[#1a2029] border border-[#3a4555] shadow-xl py-1",
      subMenuWrapper_3: "hidden",
      subMenuTitle: "text-sm uppercase tracking-wider text-slate-400 font-semibold py-2 px-4 w-full bg-[#12181F] border-b border-[#2a3545]",
      subMenuParentWrapper: "flex flex-col w-full",
      subMenuOuterWrapper: "absolute left-full top-0",
      subMenuWrapperChild: "flex flex-col",
      bottomMenuWrapper: "border-t border-[#2a3545] pt-2 w-full",
      sectionDivider: "my-3 border-t border-[#2a3545] w-full",
      sectionHeading: "hidden",
      topnavWrapper: "w-full h-[50px] flex items-center justify-center",
      topnavContent: "flex items-center justify-center w-full h-full bg-[#12181F]",
      topnavMenu: "hidden",
      topmenuRightNavContainer: "hidden",
      topnavMobileContainer: "bg-[#12181F]",
    },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────
// topnav — v2 (rendered only on the `default` marketing Layout)
// ─────────────────────────────────────────────────────────────────────────────
const topnav = {
  options: { activeStyle: 0, maxDepth: 2 },
  styles: [{
    name: "default",
    layoutContainer1: "h-[60px]",
    layoutContainer2: "w-full z-20 bg-white border-b border-zinc-950/10",
    topnavWrapper:   "w-full h-[60px] flex items-center",
    topnavContent:   "mx-auto max-w-[1280px] w-full flex items-center justify-between px-8",
    leftMenuContainer:   "flex items-center gap-6",
    centerMenuContainer: "hidden lg:flex items-center gap-8",
    rightMenuContainer:  "flex items-center gap-3",
    mobileNavContainer:  "lg:hidden w-full flex flex-col bg-white border-t border-zinc-950/10",
    mobileButton:        "lg:hidden h-8 w-8 inline-flex items-center justify-center text-slate-700 hover:bg-slate-100 rounded",
    menuOpenIcon:  "Menu",
    menuCloseIcon: "XMark",
    navitemWrapper:          "relative",
    navitemWrapper_level_2:  "flex flex-col",
    navitemWrapper_level_3:  "flex flex-col pl-3",
    navitem:                 "font-display font-medium text-[13.5px] uppercase tracking-wide text-slate-700 hover:text-[#0F1722] cursor-pointer transition-colors",
    navitemActive:           "font-display font-medium text-[13.5px] uppercase tracking-wide text-[#0F1722] border-b-2 border-[#FACC15] cursor-pointer",
    navIcon:                 "size-4 text-slate-500",
    navIconActive:           "size-4 text-[#FACC15]",
    navitemContent:          "flex items-center gap-2",
    navitemName:             "",
    navitemName_level_2:     "text-[12.5px]",
    navitemName_level_3:     "text-[12px]",
    navitemDescription:           "font-proxima text-[11px] text-slate-500",
    navitemDescription_level_2:   "font-proxima text-[11px] text-slate-500",
    navitemDescription_level_3:   "font-proxima text-[10.5px] text-slate-400",
    indicatorIconWrapper:    "size-3 ml-1 text-slate-500 transition-transform",
    indicatorIcon:           "ChevronDown",
    indicatorIconOpen:       "ChevronUp",
    subMenuWrapper:           "absolute top-full left-0 mt-1 min-w-[220px] bg-white border border-zinc-950/10 rounded-[8px] shadow-lg z-30 py-1",
    subMenuWrapper2:          "flex flex-col",
    subMenuWrapper_level_2:   "px-3 py-1.5 hover:bg-slate-50",
    subMenuWrapper2_level_2:  "flex flex-col",
    subMenuItemsWrapper:        "flex flex-col py-1",
    subMenuItemsWrapperParent:  "px-3 py-2 border-b border-zinc-950/5",
    subMenuParentWrapper:       "flex items-start gap-3 px-3 py-2",
    subMenuParentContent:       "flex flex-col",
    subMenuParentName:          "font-display uppercase text-[12.5px] tracking-wide text-[#0F1722]",
    subMenuParentDesc:          "font-proxima text-[11.5px] text-slate-500",
    subMenuParentLink:          "text-[#1F3F8F] hover:underline",
  }],
};

// ─────────────────────────────────────────────────────────────────────────────
// logo — flat theme.
//
// Logo.theme.js is flat (no options/styles), and Logo.jsx reads these
// keys directly: logoWrapper, logoAltImg, imgWrapper, img, imgClass,
// titleWrapper, title, linkPath. The v2 design system shipped renamed
// keys (wrapper/image/text) which would have silently no-op'd against
// the source — flagged in skill §3.1.
//
// `@container` on logoWrapper makes the whole logo block its own
// container-query scope. `@[120px]:` variants flip the layout open
// when the parent is wider than 120px (the active sidenav is the
// compact 64px rail; the full transportny-dark is 256px). On compact,
// the title hides and the row centers; on full, the title and image
// grow and left-align.
// ─────────────────────────────────────────────────────────────────────────────
const logo = {
  logoWrapper:  "@container h-16 flex px-2 @[120px]:px-4 py-3 items-center justify-center @[120px]:justify-start gap-0 @[120px]:gap-2 bg-[#12181F]",
  logoAltImg:   "hidden",
  imgWrapper:   "flex-shrink-0",
  img:          "/themes/transportny/nys_logo_white.svg",
  imgClass:     "h-8 @[120px]:h-10 w-auto",
  titleWrapper: "hidden @[120px]:block text-white font-display font-semibold text-[18px] tracking-wide uppercase",
  title:        "TransportNY",
  linkPath:     "/",
};

// logoNav — the product-switcher dropdown at the top of the sidenav (LogoNav.jsx).
// `sites` is the product registry the dropdown lists: icon/chip reuse the landing
// page's product identity (solid shield + white product icon), `tag` is the mono
// one-word descriptor.
//
// `path` is the live mount and what the dropdown links to — the three products
// share ONE origin so switching between them keeps the user's session (the DMS
// token is origin-scoped localStorage, so the old per-product subdomains logged
// people out on every hop). `subdomain` is retained ONLY as LogoNav's fallback
// while the retired hosts still resolve; drop it once the 301s have soaked. See
// planning/transportny/tasks/current/subdomain-to-path-consolidation.md.
const logoNav = {
  sites: [
    // NPMRDS joined the path cutover 2026-10-02 (it had stayed on its own subdomain since
    // 2026-09-01); `subdomain` stays as the fallback until the npmrds.<domain> redirect soaks.
    { name: "NPMRDS",        path: "/npmrds",       subdomain: "npmrds",        icon: "ProductNpmrds",       chip: "bg-[#0F2D4D]", tag: "travel time" },
    { name: "TSMO",          path: "/tsmo",         subdomain: "tsmo2",         icon: "ProductTsmo",         chip: "bg-[#37576B]", tag: "operations" },
    { name: "Freight Atlas", path: "/freightatlas", subdomain: "freightatlas2", icon: "ProductFreightAtlas", chip: "bg-[#1F3F8F]", tag: "freight" },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────
// button — v2 brand vocabulary
// ─────────────────────────────────────────────────────────────────────────────
// Sign-in / signup / forgot / reset submit (auth pages): UI.Button 'primaryBlock' (owner 2026-10-13).
const AUTH_SUBMIT = "tny-press cursor-pointer inline-flex items-center justify-center gap-2 w-full px-4 h-11 bg-[#1F3F8F] hover:bg-[#16307A] border-b-4 border-[#0F2D4D] text-white font-display uppercase text-[13px] tracking-wide rounded-[6px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1F3F8F]/40 disabled:opacity-50 mt-1";
const button = {
  options: { activeStyle: 0 },
  styles: [
    {
      // linkMono — quiet mono deep-link (landing panel inner links): uppercase
      // 11px mono, slate, blue on hover. Text carries its own trailing arrow.
      name: "linkMono",
      button: "inline-flex items-center font-mono text-[11px] uppercase tracking-[0.14em] text-[#475569] hover:text-[#1F3F8F] cursor-pointer",
    },
    {
      // linkMonoXS — the IN-CARD deep-link row (npmrds-home's doorway cards draw it as
      // `font-mono text-[10px] uppercase tracking-wider text-slate-500`). ADDITIVE beside
      // linkMono rather than a tweak to it: linkMono is the BAND-HEAD link ("open macro
      // view →") on every transportnyv2 page and must not move.
      // Why the smaller size is load-bearing and not just cosmetic: two of these links sit
      // in one lexical layout-container inside a `col-span-4` card, and a grid item's
      // automatic minimum size is its min-content — at linkMono's 11px/0.14em the pair
      // measures 237px and forces the card's lexical column to 269px inside a 209px content
      // box, so the card overflowed its own border and the CTA rail hung into the band
      // gutter. At the design's 10px/tracking-wider the pair is 185px and fits on one line,
      // which is what the mockup draws (horizontal-parity pass 2026-08-14).
      // `leading-[15px]` is not decoration: these links sit in `buttonRow` paragraphs
      // (`leading-[0]`), and an inline-flex box with inherited zero leading collapses to
      // a 1px row — measured. An explicit line box makes the button stand up on its own,
      // and 15px is exactly the mockup's line for this row. (`railBlue` and friends get
      // away without one because they carry `h-11`.)
      name: "linkMonoXS",
      button: "inline-flex items-center leading-[15px] font-mono text-[10px] uppercase tracking-wider text-slate-500 hover:text-[#1F3F8F] cursor-pointer",
    },
    {
      // linkMonoRow — `linkMono` plus the ROW GUTTER, for a footer/nav run of mono deep-links
      // laid out as inline siblings in one lexical paragraph. Why the gutter has to live in the
      // button style: the mockup's footer link row is `flex flex-wrap gap-x-6`, and a lexical
      // PARAGRAPH is the only primitive that flows-and-wraps like that (a layout-container is a
      // grid — one item per link measured +65.9px at 390 because a grid cannot reflow) — but a
      // lexical `button` node has no margin knob, so six `linkMono`s in one paragraph rendered
      // as "HOMEMACRO-VIEWREPORTROUTE-COMPARISONMAP-21DOCS" (P7, 2026-08-20). `mr-6` IS the
      // mockup's `gap-x-6` (24px) and, unlike `px-3`, it does not inset the first link from the
      // band's left edge. NO `last:mr-0`: the lexical ButtonNode wraps each button in its own
      // element, so `last:` matched EVERY link and cancelled the gutter outright (measured — the
      // links closed back up to 0px). The trailing 24px after the final link is harmless.
      // ADDITIVE — `linkMono` itself is unchanged.
      name: "linkMonoRow",
      button: "inline-flex items-center mr-6 font-mono text-[11px] uppercase tracking-[0.14em] text-[#475569] hover:text-[#1F3F8F] cursor-pointer",
    },
    {
      // rail — full-width product-panel CTA (landing "exit panels"): navy bar,
      // white sign type left, gold arrow right; brightens on hover.
      name: "rail",
      button: "w-full h-11 px-5 -mx-1 flex items-center justify-between rounded-[6px] bg-[#0F2D4D] hover:bg-[#1F3F8F] transition-colors text-white font-display uppercase text-[13px] tracking-wide cursor-pointer after:content-['→'] after:text-[#FACC15] after:text-[16px]",
    },
    // railBlue / railSlate / railGold — the same `rail` CTA bar in the other three
    // product fields, so a doorway card's badge, icon shield and CTA share one colour
    // (npmrds-home.html § 01/02/03: #1F3F8F Macro View · #37576B Reports · #8A5F03
    // Route comparison; `rail` itself stays the #0F2D4D navy MAP-21 uses). Additive —
    // no existing style is changed, so every page that names `rail` is unaffected.
    {
      name: "railBlue",
      button: "w-full h-11 px-5 -mx-1 flex items-center justify-between rounded-[6px] bg-[#1F3F8F] hover:bg-[#16307A] transition-colors text-white font-display uppercase text-[13px] tracking-wide cursor-pointer after:content-['→'] after:text-[#FACC15] after:text-[16px]",
    },
    {
      name: "railSlate",
      button: "w-full h-11 px-5 -mx-1 flex items-center justify-between rounded-[6px] bg-[#37576B] hover:bg-[#1f3450] transition-colors text-white font-display uppercase text-[13px] tracking-wide cursor-pointer after:content-['→'] after:text-[#FACC15] after:text-[16px]",
    },
    {
      name: "railGold",
      button: "w-full h-11 px-5 -mx-1 flex items-center justify-between rounded-[6px] bg-[#8A5F03] hover:bg-[#6d4b02] transition-colors text-white font-display uppercase text-[13px] tracking-wide cursor-pointer after:content-['→'] after:text-[#FACC15] after:text-[16px]",
    },
    {
      name: "default",
      button: "tny-press cursor-pointer inline-flex items-center gap-2 px-4 h-10 bg-[#1F3F8F] hover:bg-[#16307A] border-b-4 border-[#0F2D4D] text-white font-display uppercase text-[13px] tracking-wide rounded-[6px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1F3F8F]/40 disabled:opacity-50",
      icon:      "",
      iconLeft:  "size-4",
      iconRight: "size-4",
    },
    {
      name: "plain",
      button: "cursor-pointer inline-flex items-center gap-2 px-3 h-9 text-slate-700 hover:text-[#0F1722] hover:bg-slate-100 font-proxima text-[13px] rounded-[6px] transition-colors disabled:opacity-50",
    },
    {
      name: "active",
      button: "tny-press cursor-pointer inline-flex items-center gap-2 px-4 h-10 bg-[#16307A] border-b-4 border-[#0A1C4D] text-white font-display uppercase text-[13px] tracking-wide rounded-[6px]",
    },
    {
      name: "secondary",
      button: "cursor-pointer inline-flex items-center gap-2 px-4 h-10 bg-white hover:bg-slate-50 border border-[#1F3F8F] text-[#1F3F8F] font-proxima text-[13px] font-semibold rounded-[6px] transition-colors disabled:opacity-50",
    },
    {
      name: "tertiary",
      button: "cursor-pointer inline-flex items-center gap-2 px-4 h-10 text-[#1F3F8F] hover:bg-[#1F3F8F]/5 font-proxima text-[13px] font-semibold rounded-[6px]",
    },
    {
      name: "ghost",
      button: "cursor-pointer inline-flex items-center gap-2 px-3 h-9 border border-transparent hover:bg-slate-100 text-slate-600 font-proxima text-[13px] rounded-[6px]",
    },
    {
      name: "danger",
      button: "tny-press cursor-pointer inline-flex items-center gap-2 px-4 h-10 bg-[#EF4444] hover:bg-[#DC2626] border-b-4 border-[#991B1B] text-white font-display uppercase text-[13px] tracking-wide rounded-[6px]",
    },
    {
      name: "compact",
      button: "cursor-pointer inline-flex items-center gap-1.5 px-2.5 h-8 bg-white border border-zinc-950/10 hover:border-[#37576B] text-slate-700 font-proxima text-[12px] rounded-[6px] transition-colors",
    },
    {
      name: "icon",
      button: "cursor-pointer inline-flex items-center justify-center h-9 w-9 border border-zinc-950/15 bg-white hover:bg-slate-50 text-slate-700 rounded-[6px]",
    },
    {
      name: "amber",
      button: "tny-press cursor-pointer inline-flex items-center gap-2 px-4 h-10 bg-[#EAAD43] hover:bg-[#F1CA87] text-[#37576B] font-proxima font-bold text-[11.5px] uppercase tracking-[0.12em] rounded-[6px] border-b-4 border-[#C68B1F]",
    },
    // ── Inline text-link button variants (no chrome) — for nav/footer/card links
    //    that must navigate client-side (ButtonNode → useNavigate) yet read as text.
    {
      name: "navlink",
      button: "cursor-pointer inline-flex items-center px-3 h-9 font-display font-medium text-[13.5px] uppercase tracking-wide text-slate-700 hover:text-[#0F1722] transition-colors",
    },
    {
      name: "footerlink",
      button: "cursor-pointer inline-flex items-center py-0.5 font-proxima text-[12.5px] text-slate-600 hover:text-[#1F3F8F] transition-colors",
    },
    {
      name: "cardlink",
      button: "cursor-pointer inline-flex items-center gap-1 font-mono text-[10.5px] uppercase tracking-wider text-[#1F3F8F] hover:text-[#16307A] transition-colors",
    },
  ],
};
button.styles.push({ name: 'primaryBlock', button: AUTH_SUBMIT });
// Icon toolbar buttons (datasets list sort / filter / uploads, the filter-panel toggle): this theme's
// own default button, as they rendered before the icon roles existed (owner 2026-10-13). Appended so
// stored style indices don't move.
button.styles.push(
  { name: 'iconTool', button: button.styles[0].button },
  { name: 'iconToolOn', button: button.styles[0].button },
);
// The shared UI.Button roles in this theme's own vocabulary (owner 2026-10-15). Unset, a role inherits
// styles[0] (`linkMono`), so primary / action buttons rendered as mono text links. Appended so stored
// style indices don't move; `actionFull` / `dangerFull` / `dangerSolid` derive from these (_legacy/ui.js).
const byName = n => button.styles.find(s => s.name === n).button;
button.styles.push(
  { name: 'primary', button: byName('default') },
  { name: 'action', button: byName('secondary') },
  { name: 'small', button: byName('compact') },
  { name: 'smallDanger', button: 'cursor-pointer inline-flex items-center gap-1.5 px-2.5 h-8 bg-white border border-[#EF4444]/40 hover:border-[#EF4444] hover:bg-[#EF4444]/5 text-[#DC2626] font-proxima text-[12px] rounded-[6px] transition-colors' },
  { name: 'linkMeta', button: byName('linkMonoXS') },
  { name: 'linkMetaDanger', button: 'inline-flex items-center leading-[15px] font-mono text-[10px] uppercase tracking-wider text-slate-500 hover:text-[#DC2626] cursor-pointer' },
  { name: 'linkProse', button: byName('footerlink') },
  { name: 'actionFull', button: `${byName('secondary')} w-full` },
  // 2026-10-15 (ui-raw-html-to-ui-components.md, datasets): chip / chipOn in the `pill` tab vocabulary (unset, chip
  // was the linkMono text link and chipOn the 40px 'active' press button); segmentIcon(On) = the datasets list view
  // toggle exactly as it rendered (datasetsList viewBtn / viewBtnActive).
  { name: 'chip', button: 'cursor-pointer inline-flex items-center gap-1.5 px-3 h-8 bg-white border border-zinc-950/10 hover:border-[#37576B] text-slate-600 hover:text-[#0F1722] font-proxima text-[12.5px] rounded-[6px] transition-colors disabled:opacity-50 disabled:cursor-not-allowed' },
  { name: 'chipOn', button: 'cursor-pointer inline-flex items-center gap-1.5 px-3 h-8 bg-[#1F3F8F] border border-[#1F3F8F] text-white font-proxima text-[12.5px] font-medium rounded-[6px] transition-colors disabled:opacity-50 disabled:cursor-not-allowed' },
  { name: 'segmentIcon', button: 'cursor-pointer size-9 inline-flex items-center justify-center rounded-[6px] text-slate-500 hover:bg-slate-50' },
  { name: 'segmentIconOn', button: 'cursor-pointer size-9 inline-flex items-center justify-center rounded-[6px] bg-[#1F3F8F] text-white' },  // text segments (PDF export's Public / As me, the time filter's days, admin toggles), 2026-10-31: unset, they were
  // the frozen tessera segments. On = brand blue, as chipOn / segmentIconOn.
  { name: 'segment', button: `cursor-pointer inline-flex items-center px-2.5 h-7 rounded-[4px] ${F_SANS} text-[12.5px] text-slate-600 hover:text-[#0F1722] transition-colors disabled:opacity-50 disabled:cursor-not-allowed` },
  { name: 'segmentOn', button: `cursor-pointer inline-flex items-center px-2.5 h-7 rounded-[4px] ${F_SANS} text-[12.5px] font-medium bg-[#1F3F8F] text-white disabled:opacity-50 disabled:cursor-not-allowed` },
);

// ─────────────────────────────────────────────────────────────────────────────
// input — flat theme
// ─────────────────────────────────────────────────────────────────────────────
const input = {
  input:          "relative w-full block appearance-none rounded-[6px] px-3 h-11 text-[14px] text-[#0F1722] placeholder:text-slate-400 border border-zinc-950/15 hover:border-zinc-950/30 bg-white focus:outline-none focus:border-[#1F3F8F] focus:ring-2 focus:ring-[#1F3F8F]/15 aria-invalid:border-[#EF4444] disabled:opacity-50 disabled:bg-slate-50",
  inputContainer: "group flex relative w-full",
  // Auto-growing prose box (2026-07-27, Alex — ticket-detail textareas "showed a fixed height that
  // needs to be dragged or scrolled"). `field-sizing-content` (Tailwind 4 → CSS
  // `field-sizing: content`) sizes the textarea to its content, so long fields like a ticket's
  // resolution render in full. Two things had to go with it:
  //   · `h-full` — took its height from the parent cell, which pinned the box and made growth
  //     impossible; `min-h-24` replaces it as the floor for short/empty values.
  //   · nothing else: `resize-y` stays, so a user can still drag when they want to shrink a huge one.
  // `max-h-[70vh]` keeps a pathological value (a 8k-char resolution) from pushing the rest of the
  // page off screen — it scrolls only past that point. Where `field-sizing` is unsupported the box
  // degrades to `min-h-24` + drag, i.e. today's behaviour rather than a broken one.
  // Scope: every textarea in this theme (datasets/CR detail pages, forms), which is the intent.
  textarea:       "relative block field-sizing-content min-h-24 max-h-[70vh] w-full appearance-none rounded-[6px] px-3 py-2 text-[14px] text-[#0F1722] placeholder:text-slate-400 border border-zinc-950/15 hover:border-zinc-950/30 bg-white focus:outline-none focus:border-[#1F3F8F] focus:ring-2 focus:ring-[#1F3F8F]/15 resize-y",
  confirmButtonContainer: "absolute right-0 hidden group-hover:flex items-center",
  editButton:    "py-1.5 px-2 text-slate-400 hover:text-[#1F3F8F] cursor-pointer",
  cancelButton:  "text-slate-400 hover:text-[#EF4444] cursor-pointer py-1.5 pr-1",
  confirmButton: "text-[#10B981] hover:text-white hover:bg-[#10B981] cursor-pointer rounded-full",
};

// ─────────────────────────────────────────────────────────────────────────────
// multiselect
// ─────────────────────────────────────────────────────────────────────────────
const multiselect = {
  options: { activeStyle: 0 },
  styles: [
    {
      name: "default",
      view:           "font-proxima",
      mainWrapper:    "relative",
      // flex-wrap: selected-value chips wrap to new lines inside the control
      // instead of extending past its right edge over the neighboring control.
      inputWrapper:   "flex flex-wrap w-full items-center gap-1.5 min-h-11 px-3 rounded-[6px] border border-zinc-950/15 hover:border-zinc-950/30 bg-white focus-within:border-[#1F3F8F] focus-within:ring-2 focus-within:ring-[#1F3F8F]/15 cursor-pointer",
      caretWrapper:   "ml-auto pl-1 text-slate-500",
      caretIcon:      "CaretDown",
      input:          "flex-1 bg-transparent text-[14px] text-[#0F1722] placeholder:text-slate-400 focus:outline-none",
      statusWrapper:  "text-[12px] text-slate-500",
      singleValue:        "text-[14px] text-[#0F1722]",
      singlePlaceholder:  "text-[14px] text-slate-400",
      // Single-select clear × — STATIC flex item between the value and the caret
      // (reserved space). Without this key the library default leaks in
      // (`absolute inset-y-0 right-6`), which paints the × ON TOP of the value
      // text because these triggers use a static caret and reserve no right
      // padding. Named styles inherit this from styles[0]. Glyph color/size
      // come from removeIconClass.
      singleClearWrapper: "flex items-center shrink-0 cursor-pointer",
      removeIcon:     "inline-flex items-center self-center shrink-0 cursor-pointer",
      removeIconName: "XMark",
      removeIconClass:"size-3.5 text-slate-500 hover:text-[#EF4444] cursor-pointer",
      menuWrapper:    "absolute z-40 mt-1 w-full rounded-[8px] border border-zinc-950/10 bg-white shadow-lg overflow-hidden",
      optionsWrapper: "max-h-72 overflow-y-auto py-1",
      menuItem:         "px-3 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50 cursor-pointer flex items-center gap-2",
      menuItemSelected: "px-3 py-2 text-[13.5px] text-[#0F1722] bg-[#1F3F8F]/5 cursor-pointer flex items-center gap-2 font-medium",
      smartMenuWrapper: "px-3 py-2 border-b border-zinc-950/5 bg-slate-50/60",
      smartMenuItem:    "text-[12px] text-slate-500",
      error:            "mt-1 text-[12px] text-[#EF4444]",
    },
    {
      // Prominent "primary control" — a featured single-select like the page-status
      // pipeline-stage selector (mockup: bordered button + ring, display-16px value).
      // Pick it per column with `activeStyle: "field"` on the column config. Inherits the
      // menu / caret / token keys from `default` (styles[0]); only the trigger differs.
      name: "field",
      inputWrapper:      "flex w-full items-center gap-2 h-11 px-3 rounded-[6px] border border-[#37576B] ring-2 ring-[#37576B]/15 bg-white hover:bg-slate-50 cursor-pointer",
      caretWrapper:      "ml-auto pl-1 text-slate-500",
      input:             "flex-1 bg-transparent font-display text-[16px] font-medium text-[#0F1722] placeholder:text-slate-400 focus:outline-none",
      singleValue:       "font-display text-[16px] font-medium text-[#0F1722]",
      singlePlaceholder: "font-display text-[16px] text-slate-400",
    },
    {
      name: "compact",
      inputWrapper: "flex items-center gap-1.5 h-8 px-2.5 rounded-[6px] border border-zinc-950/10 hover:border-[#37576B] bg-white text-[12px] cursor-pointer transition-colors",
      caretWrapper: "ml-1 text-slate-500",
      singleValue:  "text-[12px] text-slate-700 font-medium",
      menuWrapper:  "absolute z-40 mt-1 min-w-[180px] rounded-[6px] border border-zinc-950/10 bg-white shadow-lg overflow-hidden",
      menuItem:     "px-3 py-1.5 text-[12.5px] text-slate-700 hover:bg-slate-50 cursor-pointer",
    },
    {
      // Borderless variant for use INSIDE a filter-row chip — the chip's border
      // lives on theme.filters.conditionRowInline, so the control itself is bare.
      name: "filter_chip",
      inputWrapper: "flex items-center gap-1 bg-transparent cursor-pointer",
      caretWrapper: "ml-0.5 text-slate-500",
      caretIcon:    "CaretDown",
      singleValue:  "text-[12px] text-[#0F1722] font-medium tabular-nums",
      singlePlaceholder: "text-[12px] text-slate-400",
      menuWrapper:  "absolute z-40 mt-1 min-w-[160px] rounded-[6px] border border-zinc-950/10 bg-white shadow-lg overflow-hidden",
      menuItem:         "px-3 py-1.5 text-[12.5px] text-slate-700 hover:bg-slate-50 cursor-pointer",
      menuItemSelected: "px-3 py-1.5 text-[12.5px] text-[#0F1722] bg-[#1F3F8F]/5 font-medium cursor-pointer",
    },
    {
      name: "tone_bar",
      // min-w so an EMPTY control still has a clickable box (was collapsing to nothing); min-h
      // keeps it vertically aligned with the label. flex-wrap + max-w-full + min-w-0: with many
      // selected chips the row WRAPS inside the control's own bounds (the band is min-h so it
      // grows) instead of running horizontally over the next filter section — which both garbled
      // the neighbor's label and put its DOM on top of these chips' × hit targets.
      // resting affordance (2026-07-20, tickets #166/#168): the box was invisible until
      // hover (only `hover:bg-white/10`, no resting border) — an EMPTY Region control read as
      // blank space, so clients couldn't find where to click. A faint resting bg + ring makes
      // the clickable box discoverable at rest on every tone band; hover brightens it. Cross-page
      // (all tsmo dashboard filter bars use this control style) — that's the intended scope.
      inputWrapper: "flex flex-wrap max-w-full items-center gap-1.5 min-w-[72px] min-h-7 px-2 py-1 rounded text-white bg-white/5 ring-1 ring-white/25 hover:bg-white/15 hover:ring-white/40 cursor-pointer",
      singleValue:  "font-semibold text-[13px] text-white",
      singlePlaceholder: "text-[13px] text-white/80 italic",
      // multi chips render as plain white values (not gray tokens) to match the
      // dashboard mockup "Region: Statewide ▾"; the × keeps them clearable.
      // whitespace-nowrap: a token is an atomic value — it must never wrap INTERNALLY
      // ("Region 11 - New York / City" mid-label breaks); with the wrapper's flex-wrap,
      // multiple tokens wrap as whole units instead.
      tokenWrapper: "inline-flex items-center gap-1 font-semibold text-[13px] text-white whitespace-nowrap",
      removeIconClass: "size-3 text-white/60 hover:text-white cursor-pointer",
      caretWrapper: "ml-1 text-white/70",
      // the open-out: a WHITE menu (the bar is blue) with a real min-width so it isn't a sliver.
      menuWrapper:      "absolute z-40 mt-1 min-w-[220px] rounded-[8px] border border-zinc-950/10 bg-white shadow-lg overflow-hidden",
      optionsWrapper:   "max-h-72 overflow-y-auto py-1",
      menuItem:         "px-3 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50 cursor-pointer flex items-center gap-2",
      menuItemSelected: "px-3 py-2 text-[13.5px] text-[#0F1722] bg-[#1F3F8F]/5 cursor-pointer flex items-center gap-2 font-medium",
      smartMenuWrapper: "px-3 py-2 border-b border-zinc-950/5 bg-slate-50/60",
      smartMenuItem:    "w-full h-8 px-2 rounded border border-zinc-950/10 bg-white text-[13px] text-[#0F1722] focus:outline-none focus:border-[#1F3F8F]",
    },
    {
      name: "multiselect_with_search",
      // flex-wrap: chips wrap inside the control (same overflow fix as `default`).
      inputWrapper:     "flex flex-wrap w-full items-center gap-1.5 min-h-11 px-3 rounded-[6px] border border-zinc-950/15 hover:border-zinc-950/30 bg-white cursor-pointer",
      menuWrapper:      "absolute z-40 mt-1 w-full rounded-[8px] border border-zinc-950/10 bg-white shadow-lg overflow-hidden",
      smartMenuWrapper: "px-2 py-2 border-b border-zinc-950/10 bg-slate-50/60",
      smartMenuItem:    "w-full h-8 px-2 rounded border border-zinc-950/10 bg-white text-[13px] focus:outline-none focus:border-[#1F3F8F]",
    },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────
// tabs
// ─────────────────────────────────────────────────────────────────────────────
const tabs = {
  options: { activeStyle: 0 },
  styles: [
    {
      name: "default",
      wrapper: "flex flex-col gap-3",
      tabList: "flex items-center border-b border-zinc-950/10",
      tab:       "px-3 h-10 font-display uppercase text-[12.5px] tracking-wide text-slate-500 hover:text-[#0F1722] cursor-pointer border-b-2 border-transparent",
      tabActive: "px-3 h-10 font-display uppercase text-[12.5px] tracking-wide text-[#0F1722] border-b-2 border-[#FACC15] cursor-pointer",
      tabPanel:  "py-4",
    },
    {
      name: "segmented",
      tabList: "inline-flex items-center gap-0 rounded-[6px] bg-[#0A0E13] p-0.5",
      tab:       "px-3 h-7 inline-flex items-center gap-1.5 font-proxima text-[12px] text-slate-400 hover:text-slate-200 cursor-pointer rounded-[4px]",
      tabActive: "px-3 h-7 inline-flex items-center gap-1.5 font-proxima text-[12px] text-white bg-[#1e2530] cursor-pointer rounded-[4px] [&_svg]:text-[#FACC15]",
    },
    {
      name: "pill",
      tabList: "inline-flex items-center gap-1 bg-white border border-zinc-950/10 rounded-[6px] p-0.5",
      tab:       "px-3 h-8 inline-flex items-center gap-1.5 font-proxima text-[12.5px] text-slate-600 hover:text-[#0F1722] cursor-pointer rounded-[4px]",
      tabActive: "px-3 h-8 inline-flex items-center gap-1.5 font-proxima text-[12.5px] font-medium text-white bg-[#1F3F8F] cursor-pointer rounded-[4px]",
    },
    {
      // The page editor's drawer (EditDrawer asks for 'pages-pane'). Uses the keys UI.Tabs reads
      // (tabGroup / tablist / tab / tabpanels / tabpanel / tabTitle); without it the drawer fell
      // back to style 0 and its tab row sat below the viewport. Added 2026-10-08.
      name: "pages-pane",
      tabGroup: "relative flex flex-col-reverse h-full pt-14",
      tablist: "flex flex-none border-y border-zinc-950/10",
      tabTitle: "absolute top-0 left-0 right-12 h-14 flex items-center px-4 font-display uppercase text-[15px] tracking-wide text-[#0F1722] truncate",
      tab: "flex-1 h-10 flex items-center justify-center border-b-2 border-transparent -mb-px text-slate-500 hover:text-[#0F1722] cursor-pointer focus:outline-none aria-selected:text-[#0F1722] aria-selected:border-[#FACC15]",
      tabpanels: "flex-1 min-h-0 w-full overflow-y-auto",
      tabpanel: "px-2 pt-2 pb-24",
    },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────
// switch
// ─────────────────────────────────────────────────────────────────────────────
const switchTheme = {
  options: { activeStyle: 0 },
  styles: [{
    name: "default",
    wrapper:      "inline-flex items-center gap-2 cursor-pointer",
    track:        "relative inline-flex h-5 w-9 items-center rounded-full bg-slate-300 transition-colors",
    trackChecked: "relative inline-flex h-5 w-9 items-center rounded-full bg-[#1F3F8F] transition-colors",
    thumb:        "inline-block h-4 w-4 rounded-full bg-white shadow translate-x-0.5 transition-transform",
    thumbChecked: "inline-block h-4 w-4 rounded-full bg-white shadow translate-x-4 transition-transform",
    label:        "font-proxima text-[13px] text-slate-700",
  }],
};

// ─────────────────────────────────────────────────────────────────────────────
// field / label
// ─────────────────────────────────────────────────────────────────────────────
const field = {
  // fieldWrapper styles FieldSet's <fieldset>; without it a bare <fieldset> falls
  // back to the browser-default groove border + padding. Stack the fields with a
  // consistent gap (matches the login form's `flex flex-col gap-4`).
  fieldWrapper: "flex flex-col gap-4",
  field:       "flex flex-col gap-1.5 pb-2",
  labelRow:    "flex items-center justify-between",
  label:       "font-display uppercase text-[11px] tracking-[0.16em] text-slate-600",
  description: "font-proxima text-[12px] text-slate-500",
  error:       "font-proxima text-[12px] text-[#EF4444]",
};

const labelTheme = {
  labelWrapper: "px-2.5 pt-2 pb-1.5 rounded-md",
  label:        "inline-flex items-center rounded-[4px] px-1.5 py-0.5 text-[12.5px] font-medium",
};


// ─────────────────────────────────────────────────────────────────────────────
// dialog / modal / drawer / deleteModal / popup
// ─────────────────────────────────────────────────────────────────────────────
const dialog = {
  backdrop:          "fixed inset-0 bg-zinc-950/40",
  dialogContainer:   "fixed inset-0 z-50 w-screen overflow-y-auto pt-6 sm:pt-0",
  dialogContainer2:  "relative grid min-h-full grid-rows-[1fr_auto] justify-items-center sm:grid-rows-[1fr_auto_3fr] sm:p-4",
  dialogPanel:       "row-start-2 w-full min-w-0 rounded-t-[12px] sm:rounded-[8px] bg-white p-8 shadow-2xl ring-1 ring-zinc-950/10 sm:mb-auto",
  sizes: {
    xs:    "sm:max-w-xs",
    sm:    "sm:max-w-sm",
    md:    "sm:max-w-md",
    lg:    "sm:max-w-lg",
    xl:    "sm:max-w-xl",
    "2xl": "sm:max-w-2xl",
    "3xl": "sm:max-w-3xl",
    "4xl": "sm:max-w-4xl",
    "5xl": "sm:max-w-5xl",
  },
};

const modal = {
  wrapper:     "fixed inset-0 z-50 flex items-center justify-center p-4",
  backdrop:    "absolute inset-0 bg-zinc-950/40",
  panel:       "relative bg-white border border-zinc-950/10 shadow-2xl rounded-[8px] p-6 max-w-lg w-full max-h-[90vh] overflow-y-auto",
  header:      "flex items-center justify-between mb-4 pb-4 border-b border-zinc-950/10",
  title:       "font-display uppercase text-[16px] tracking-wide text-[#0F1722]",
  closeButton: "cursor-pointer p-1 text-slate-500 hover:text-[#0F1722]",
  backdropDialog:   dialog.backdrop,
  dialogContainer:  dialog.dialogContainer,
  dialogContainer2: dialog.dialogContainer2,
  dialogPanel:      dialog.dialogPanel,
  sizes:            dialog.sizes,
};

const drawer = {
  options: { activeStyle: 0 },
  styles: [{
    name: "default",
    backdrop:  "fixed inset-0 bg-zinc-950/40 z-40",
    panel:     "fixed top-0 right-0 h-full w-80 bg-white border-l border-zinc-950/10 shadow-2xl z-50 flex flex-col",
    header:    "flex items-center justify-between p-4 border-b border-zinc-950/10",
    title:     "font-display uppercase text-[14px] tracking-wide text-[#0F1722]",
    body:      "flex-1 overflow-y-auto p-4",
    footer:    "p-4 border-t border-zinc-950/10 flex items-center justify-end gap-2",
    closeButton: "cursor-pointer text-slate-500 hover:text-[#0F1722]",
  }],
};

const deleteModal = {
  // styles[] shape — the library default (ui/components/DeleteModal.theme.js) is a styles theme, so a
  // flat override would be ignored after the merge (2026-10-06)
  options: { activeStyle: 0 },
  styles: [{
    name: 'default',
    wrapper:     "max-w-md w-full bg-white rounded-[8px] border border-zinc-950/10 shadow-2xl p-6",
    title:       "font-display uppercase text-[14px] tracking-wide text-[#EF4444] mb-3",
    body:        "font-proxima text-[13.5px] text-slate-700 leading-[1.6]",
    actions:     "mt-5 flex items-center justify-end gap-2",
    confirmButton: "px-4 h-10 bg-[#EF4444] hover:bg-[#DC2626] border-b-4 border-[#991B1B] text-white font-display uppercase text-[13px] tracking-wide rounded-[6px]",
    deleteButton:  "px-4 h-10 bg-[#EF4444] hover:bg-[#DC2626] border-b-4 border-[#991B1B] text-white font-display uppercase text-[13px] tracking-wide rounded-[6px]",  // = confirmButton; the key DeleteModal reads (2026-10-06)
    cancelButton:  "px-4 h-10 border border-zinc-950/15 bg-white hover:bg-slate-50 text-slate-700 font-proxima text-[13px] rounded-[6px]",
  }],
};

const popup = {
  options: { activeStyle: 0 },
  styles: [{
    name: "default",
    wrapper: "absolute z-40 rounded-[6px] bg-[#0F1722] text-white text-[12px] px-2.5 py-1.5 shadow-lg font-proxima max-w-xs",
    arrow:   "absolute size-2 bg-[#0F1722] rotate-45",
  }],
};

// ─────────────────────────────────────────────────────────────────────────────
// navigableMenu
// ─────────────────────────────────────────────────────────────────────────────
const navigableMenu = {
  options: { activeStyle: 0 },
  styles: [
    {
      name: "default",
      button:        "h-7 w-7 inline-flex items-center justify-center rounded hover:bg-slate-100 text-slate-500 cursor-pointer",
      buttonHidden:  "hidden group-hover:flex",
      icon:          "More",
      iconWrapper:   "size-4",
      menuWrapper:       "bg-white border border-zinc-950/10 w-80 p-1 min-h-[60px] rounded-[8px] shadow-lg",
      menuHeaderWrapper: "flex px-2 py-1 justify-between items-center",
      menuTitle:         "font-display uppercase text-[11px] tracking-wide text-slate-500",
      menuItemsWrapper:  "max-h-[60vh] overflow-y-auto",
      menuItem:                "group flex w-full gap-2 items-center justify-between px-2.5 py-1.5 rounded-[6px] text-[13px] text-slate-700",
      menuItemHover:           "hover:bg-slate-50 hover:text-[#0F1722]",
      menuItemIconLabelWrapper:"flex flex-1 items-center gap-2",
      menuItemIconWrapper:     "size-4 text-slate-500 group-hover:text-slate-700",
      menuItemLabel:           "text-slate-700",
      menuCloseIconWrapper:    "hover:cursor-pointer size-4",
      subMenuIcon:        "ChevronRight",
      subMenuIconWrapper: "size-3.5 text-slate-400",
      valueWrapper:       "px-1.5 rounded bg-slate-100 text-slate-700 text-[12px]",
      valueSubmenuIconWrapper: "flex gap-0.5",
      separator:          "w-full border-b border-zinc-950/5 my-1",
    },
    {
      name: "dark",
      menuWrapper:           "bg-[#1a2029] border border-[#3a4555] w-60 p-1 min-h-[60px] rounded-[8px] shadow-2xl",
      menuItem:              "group flex w-full gap-2 items-center justify-between px-2.5 py-1.5 rounded-[6px] text-[13px] text-slate-300",
      menuItemHover:         "hover:bg-[#2a3545] hover:text-white",
      menuItemLabel:         "text-slate-300",
      menuItemIconWrapper:   "size-4 text-slate-400 group-hover:text-slate-200",
      separator:             "w-full border-b border-[#3a4555] my-1",
    },
    {
      name: "dock",
      menuWrapper: "rounded-full bg-[#1a2029] text-white inline-flex items-center gap-3 px-3 h-10 shadow-2xl",
      menuItem:    "size-6 flex items-center justify-center text-slate-300 hover:text-[#FACC15] cursor-pointer",
    },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────
// nestable / nestableInHouse
// ─────────────────────────────────────────────────────────────────────────────
const nestable = {
  options: { activeStyle: 0 },
  styles: [{
    name: "default",
    wrapper:     "flex flex-col text-[13px] font-proxima",
    item:        "flex items-center gap-2 px-2 py-1 hover:bg-slate-50 cursor-pointer text-slate-700",
    itemActive:  "flex items-center gap-2 px-2 py-1 bg-[#1F3F8F]/10 text-[#0F2D4D] font-medium cursor-pointer",
    handle:      "text-slate-300 hover:text-slate-500 cursor-grab",
    indent:      "pl-4",
    dropTarget:  "border-2 border-dashed border-[#FACC15] bg-amber-50/40 rounded-[4px]",
  }],
};

const nestableInHouse = { ...nestable };

// ─────────────────────────────────────────────────────────────────────────────
// dataCard — the workhorse Card primitive
// ─────────────────────────────────────────────────────────────────────────────
const dataCard = {
  options: { activeStyle: 0 },
  styles: [
    {
      name: "default",
      wrapper:                       "rounded-[8px] border border-zinc-950/10 bg-white shadow-sm overflow-hidden",
      cardsGrid:                     "grid gap-4",
      cellsGrid:                     "grid",
      subWrapper:                    "flex flex-col w-full",
      // Section chrome owns the card shape now: border / per-corner radius / bg
      // live on the section (sectionArray resolveBorder/resolveRadius/resolveBg),
      // not on the card. Keeping `rounded-[8px] bg-white` here painted a fully-
      // rounded white box over the section's per-corner radius, so fused compound
      // cards never showed their intended corners. Empty = defer to the section.
      // (The `context` style below keeps its own shell deliberately.)
      subWrapperCompactView:         "",
      header:                        "font-display text-[12.5px] tracking-[0.04em] text-slate-500 px-3 pt-3 pb-1",
      headerValueWrapper:            "flex flex-col w-full",
      headerValueWrapperFullBleed:   "w-full relative overflow-hidden",
      headerValueWrapperBorderBelow: "border-b border-zinc-950/5 rounded-none",
      value:                         "px-3 pb-3 text-[14px] text-[#0F1722]",
      valueWrapper:                  "min-h-[20px]",
      // header↔value layout (Card `headerValueLayout`): col = stacked (the default,
      // matching headerValueWrapper's `flex flex-col`), row = label-left / value-right.
      // The row variants use `flex-row!` so they override headerValueWrapper's baked-in
      // `flex-col`; without these keys `row` silently produced no direction (mis-stacked).
      itemFlexCol:                   "flex-col",
      itemFlexRow:                   "flex-row! items-center justify-between gap-3",
      itemFlexColReverse:            "flex-col-reverse",
      itemFlexRowReverse:            "flex-row-reverse! items-center justify-between gap-3",
      description:                   "font-proxima text-[12px] font-light text-slate-500 px-3 pb-2",
      itemBorder:                    "border border-zinc-950/5",
      cardBorder:                    "border border-zinc-950/10",
      cellBorderBelow:               "border-b border-zinc-950/5",
      // form-mode action rows (allowAdddNew "add" / allowEditInView save+cancel) — bottom-right,
      // like the mockups' modal/form footers. The wrapper is a cell in the card's cells GRID, so
      // it must span the full row (col-span-full) before justify-self-end can right-align it.
      formAddNewItemWrapper:         "col-span-full w-fit justify-self-end self-end pt-2",
      formEditButtonsWrapper:        "col-span-full w-fit justify-self-end self-end flex gap-1 pt-2",
      imgXS:      "max-w-16 max-h-16",
      imgSM:      "max-w-24 max-h-24",
      imgMD:      "max-w-32 max-h-32",
      imgXL:      "max-w-40 max-h-40",
      img2XL:     "max-w-48 max-h-48",
      img3XL:     "max-w-56 max-h-56",
      img4XL:     "max-w-64 max-h-64",
      img5XL:     "max-w-72 max-h-72",
      img6XL:     "max-w-80 max-h-80",
      img7XL:     "max-w-96 max-h-96",
      img8XL:     "max-w-[32rem] max-h-[32rem]",
      imgDefault: "max-w-[50px] max-h-[50px]",
      // Mirror of textSettings so Card cells can resolve a font-style by name
      displayHero: `${F_DISP} font-semibold text-[52px]! leading-[1.02] tracking-tight`,
      displayXL: `${F_DISP} font-semibold text-[44px]! leading-[1.05] tracking-tight`,
      displayLG: `${F_DISP} font-semibold text-[38px]! leading-[1.05] tracking-tight uppercase`,
      displayMD: `${F_DISP} font-semibold text-[28px]! leading-[1.1]`,
      displaySM: `${F_DISP} font-medium text-[22px]! leading-[1.2]`,
      displayXS: `${F_DISP} font-medium text-[18px]! leading-[1.25]`,
      proseLG: `${F_SANS} text-[16px]! leading-[1.65]`,
      prose: `${F_SANS} text-[14.5px]! leading-[1.65] text-slate-700!`,
      proseSM: `${F_SANS} text-[12.5px]! leading-[1.55] text-slate-500!`,
      proseXS: `${F_SANS} text-[11.5px]! leading-[1.5] text-slate-500!`,
      // ── Clamped cell prose — the design's `truncate` / fixed-line-budget row text.
      // ADDITIVE ON PURPOSE: `truncate` is NOT added to proseSM/proseXS above, because
      // those are shared by every card on the site and would start clipping all of them
      // (feedback_card_edits_bc). Opt in per column with valueFontStyle.
      //
      // Two things these tokens have to do that a plain font token does not:
      //  1. `line-clamp-N`, NOT `truncate` — `truncate`'s `white-space:nowrap` makes the cell's
      //     min-content the whole string, and the cell wrapper is a GRID ITEM with
      //     `min-width:auto`, so a `minmax(0,1fr)` track can no longer hold it and the row
      //     blows out sideways. `line-clamp` ellipsises at the same place while leaving
      //     min-content at the longest word. It also fixes the line box for free: on a LINK
      //     cell Card.jsx puts valueFontStyle on the INLINE <a>, so a font token's `leading`
      //     never reaches the line box (the value div's inherited 16px/24px strut sizes every
      //     line — a 2-line link cell costs 48px, not 2x17.25); `line-clamp`'s
      //     `display:-webkit-box` makes the <a> block-level and it lays out its own lines.
      //     ⚠ Do NOT also write `block` here: `display:block` beats `display:-webkit-box` in
      //     the compiled sheet, the clamp silently stops clamping, and you are left with a
      //     wrapping cell that merely hides its overflow (measured, 2026-08-13).
      //  2. an explicit line budget that matches the mockup's (1 line for a one-line row
      //     description, 2 for a stacked title+description row).
      proseSMClamp1: `${F_SANS} text-[12.5px]! leading-[1.55]! text-slate-500! line-clamp-1`,
      proseXSClamp2: `${F_SANS} text-[11.5px]! leading-[1.5]! text-slate-500! line-clamp-2`,
      // proseSMClamp2 — the template/result card's two-line description
      // (npmrds-reports.html: `font-proxima text-[12px] leading-[1.5] text-slate-600
      // line-clamp-2`). ADDITIVE, and NOT proseXSClamp2 with a different colour: that
      // token is 11.5px/slate-500 and is already in use, so tightening its colour
      // would change every card that clamps today (feedback_card_edits_bc). 12.5px is
      // the brand's `proseSM` rung; `text-slate-600` is the design's body ink, the
      // same disagreement proseSMInk exists to resolve.
      proseSMClamp2: `${F_SANS} text-[12.5px]! leading-[1.5]! text-slate-600! line-clamp-2`,
      // proseSMClamp3 — the same run at THREE lines: the template card's description once the
      // "N routes · N graphs" line was dropped (npmrds-reports.html REVISION 3.1, 2026-09-03) and
      // its row given to the copy. ADDITIVE beside proseSMClamp2, which the picker's result rows
      // still use at two lines.
      proseSMClamp3: `${F_SANS} text-[12.5px]! leading-[1.5]! text-slate-600! line-clamp-3`,
      // proseSMClamp2's ONE-LINE sibling, in the placeholder colour — the search trigger's
      // prompt. The mockup gives that prompt `truncate` (one line, ellipsis) because the
      // trigger is a fixed-height control; a Card value cell has no truncation knob at all
      // (`wrapText` only toggles `whitespace-pre-wrap`), so the prompt wrapped onto a second
      // line and pushed the header off the mockup's 40px row — measured 426.7px of text in a
      // 357.3px cell at 1480 (P7, 2026-08-20). `line-clamp-1` is the same mechanism
      // proseSMClamp2 already uses on this page's template cards. slate-500 because a
      // placeholder is not body copy (the mockup: `text-slate-500`). ADDITIVE.
      proseSMClamp1: `${F_SANS} text-[12.5px]! leading-[1.5]! text-slate-500! line-clamp-1`,
      // proseSMTrunc1 — `proseSMClamp1` plus `break-all`, i.e. the mockup's `truncate`
      // rendered faithfully. ADDITIVE, not a change to proseSMClamp1: the two differ in
      // where the ellipsis lands, and both are legitimate.
      //   · line-clamp alone breaks at WORD boundaries, so "Uncongested reference" in a
      //     118px box renders "Uncongested…" and leaves 44px of the track empty.
      //   · `word-break: break-all` lets the break fall mid-word, so the same cell reads
      //     "Uncongested refer…" — the design's own clipping (measured 2026-08-14; the
      //     mockup shows "Emissions · 6 pollut…", which this reproduces exactly).
      // It does NOT re-introduce `truncate`'s blowout: break-all leaves min-content at one
      // character, where `white-space:nowrap` makes it the whole string. Rows that fit are
      // unaffected — with one line there is no break point until the clip point.
      // Use it for a single-line row description; keep proseSMClamp1 where word-granular
      // clipping is wanted (e.g. multi-line prose that must stay readable).
      proseSMTrunc1: `${F_SANS} text-[12.5px]! leading-[1.55]! text-slate-500! line-clamp-1 break-all`,
      // proseSMInk — proseSM at the DOORWAY body colour. ADDITIVE, not a change to
      // proseSM: the two maps have always disagreed about this token's colour
      // (textSettings `proseSM` is slate-600, this mirror is slate-500), which was
      // invisible while the doorway prose was a LEXICAL paragraph resolving against
      // textSettings. Converting the doorway to a Card moves that paragraph into a
      // plain cell, where `valueFontStyle` resolves HERE — so without this token the
      // conversion would silently lighten the design's `text-slate-600` body copy.
      // Everything else matches proseSM exactly (npmrds-home.html doorway:
      // `font-proxima text-[12.5px] leading-[1.55] text-slate-600`).
      proseSMInk: `${F_SANS} text-[12.5px]! leading-[1.55] text-slate-600!`,
      // Row title inside a list-style card (mockup: `font-proxima text-[13px] font-medium
      // text-[#0f1722]`). `block` so the <a> lays out its own 19.5px line instead of paying
      // the value div's 24px strut — see (1) above for why a link cell needs this at all.
      proseRowSM: `${F_SANS} text-[13px]! font-medium leading-[1.5]! text-[#0f1722]! block`,
      metaMD: `${F_MONO} text-[12px]! leading-[1.45] tabular-nums text-slate-600!`,
      metaSM: `${F_MONO} text-[10.5px]! uppercase tracking-[0.18em] pb-1! text-slate-500!`,
      // ── Parity with textSettings (keep these in sync!): every token an author
      // can pick in Lexical should also exist here, because Card cells resolve
      // valueFontStyle/headerFontStyle against THIS map, not textSettings.
      statNum: `${F_MONO} text-[40px]! font-medium leading-[1.05] tabular-nums ${INK} pb-0!`,
      statXL: `${F_DISP} font-semibold text-[52px]! leading-[1.0] tracking-tight tabular-nums ${INK} pb-0!`,
      statLG: `${F_DISP} font-semibold text-[28px]! leading-[1.05] tabular-nums ${INK} pb-0!`,
      statMD: `${F_DISP} font-semibold text-[22px]! leading-[1.15] tabular-nums ${INK} pb-0!`,
      cardTitle: `${F_DISP} font-medium text-[18px]! leading-[1.15] tracking-tight uppercase ${INK}`,
      cardTitleSM: `${F_DISP} font-medium text-[15px]! leading-[1.15] tracking-tight uppercase ${INK}`,
      // Proper-case field label (modal/create-form headerFontStyle). Parity with textSettings —
      // was missing here, so headerFontStyle:"labelSM" silently fell back to textXS in Cards.
      labelSM: `${F_DISP} font-medium text-[12.5px]! leading-[1.3] text-slate-700!`,
      // Parity with textSettings (see there for why labelMD exists at all).
      labelMD: `${F_DISP} font-medium text-[15px]! leading-[1.3] ${INK}!`,
      // labelMD + the mockup's `truncate`, by the proseSMTrunc1 recipe: `line-clamp-1`
      // (never `truncate` — nowrap makes the cell's min-content the whole string and a
      // `minmax(0,1fr)` track blows out sideways) plus `break-all` so the ellipsis lands
      // mid-word exactly where the design's does. npmrds-home § 04 draws its measure
      // names `flex-1 min-w-0 truncate`, and "Non-Interstate NHS reliability" does not
      // fit the live 2-across panel at any track width.
      labelMDTrunc1: `${F_DISP} font-medium text-[15px]! leading-[1.3]! ${INK}! line-clamp-1 break-all`,
      // Parity with textSettings. stat_value reads unitFontStyle off textSettings, but
      // Card.jsx ALSO applies `theme[valueFontStyle]` to the value wrapper from this
      // map, so the token must exist in both or the wrapper falls back to textXS.
      statUnitSM: `${F_DISP} text-[12px]! font-medium text-slate-500!`,
      // Segmented-view toggle chips (QA ⇄ Design) — see textSettings. px/py `!` beat the
      // injected value-cell paddings, same trick as btnPrimary/btnOutline.
      toggleOn:  `${F_MONO} text-[10.5px]! uppercase tracking-wide inline-flex items-center w-fit h-7 px-3! py-0! rounded-md bg-[#1F3F8F] text-white! no-underline!`,
      toggleOff: `${F_MONO} text-[10.5px]! uppercase tracking-wide inline-flex items-center w-fit h-7 px-3! py-0! rounded-md border border-zinc-950/10 bg-slate-50 text-slate-500! hover:text-slate-800 no-underline! cursor-pointer`,
      // ── ctaRail* — the doorway card's FULL-BLEED bottom CTA, as a LINK CELL token.
      // The cell peer of the `button` styles `rail` / `railBlue` / `railSlate` /
      // `railGold` (same four product fields, same type, same gold arrow), for the
      // npmrds-home doorways now that they are Cards rather than lexical sections.
      // Deliberately NOT in textSettings: a lexical author already has the `button`
      // styles above; these exist only because Card.jsx resolves a link cell's
      // `valueFontStyle` against THIS map and puts it on the <a> itself.
      //
      // Four things here are load-bearing, all measured on /edit/home 2026-08-14:
      //  1. `flex` + `justify-between`: the sign type left, the ::after arrow right,
      //     exactly like the mockup's `h-11 px-5 flex items-center justify-between`
      //     rail. `flex` also satisfies resolveLinkAnchorStyle's "token declares its
      //     own display" guard, so the link-cell blockify fix leaves it alone.
      //  2. `w-[calc(100%+2px)] -mx-px -mb-px` — the full bleed, and BOTH halves are
      //     needed. (a) A v1-layout Card cell ships an always-on
      //     `border border-transparent` (Card.layout.js), which insets any child by
      //     1px on every side; the negative margins bleed back over it, the same
      //     trick `rail`'s own `-mx-1` uses against its section padding. (b) The
      //     explicit width is NOT redundant with `width:auto`: the cell's value div
      //     carries `justify-items-start` (theme `justifyTextLeft`), and current
      //     Chromium implements Box Alignment in BLOCK layout — so `justify-self`
      //     lands on every block-level child and shrink-wraps it. Measured on
      //     /edit/home: a bare `<div>` injected into a value div comes out **8px**
      //     wide inside a 239.3px box, and the CTA anchor rendered 152.2px until
      //     this width was added. That is also why `chip` above carries `w-full!`
      //     — same cause, discovered the same way.
      //  3. `rounded-b-[7px]`: the section paints the card at `rounded-[8px] border`,
      //     with `overflow: visible` — nothing clips a child. 8px outer − 1px border
      //     = the 7px INNER curve, so the rail's own bottom corners follow the card's.
      //  4. no `h-full`: the rail must stay 44px (`h-11`) while the row ABOVE it
      //     absorbs the card's leftover height (display.cellsRowsTemplate '… 1fr
      //     max-content'), which is what pins it flush to the bottom edge.
      // The hover tint is the one addition to the mockup (it draws none) and matches
      // the `rail*` button styles, so a doorway CTA behaves the same in both forms.
      ctaRail: `${F_DISP} flex items-center justify-between h-11 px-5 w-[calc(100%+2px)] -mx-px -mb-px rounded-b-[7px] bg-[#0F2D4D] hover:bg-[#1F3F8F] transition-colors text-white! uppercase text-[13px]! tracking-wide no-underline! cursor-pointer after:content-['→'] after:text-[#FACC15] after:text-[16px]`,
      ctaRailBlue: `${F_DISP} flex items-center justify-between h-11 px-5 w-[calc(100%+2px)] -mx-px -mb-px rounded-b-[7px] bg-[#1F3F8F] hover:bg-[#16307A] transition-colors text-white! uppercase text-[13px]! tracking-wide no-underline! cursor-pointer after:content-['→'] after:text-[#FACC15] after:text-[16px]`,
      ctaRailSlate: `${F_DISP} flex items-center justify-between h-11 px-5 w-[calc(100%+2px)] -mx-px -mb-px rounded-b-[7px] bg-[#37576B] hover:bg-[#1f3450] transition-colors text-white! uppercase text-[13px]! tracking-wide no-underline! cursor-pointer after:content-['→'] after:text-[#FACC15] after:text-[16px]`,
      ctaRailGold: `${F_DISP} flex items-center justify-between h-11 px-5 w-[calc(100%+2px)] -mx-px -mb-px rounded-b-[7px] bg-[#8A5F03] hover:bg-[#6d4b02] transition-colors text-white! uppercase text-[13px]! tracking-wide no-underline! cursor-pointer after:content-['→'] after:text-[#FACC15] after:text-[16px]`,
      metaAccent: `${F_MONO} text-[12px]! leading-[1.45] tabular-nums font-medium text-[#B45309]!`,
      metaStrong: `${F_MONO} text-[15px]! leading-[1.35] tabular-nums font-semibold ${INK}!`,
      metaStrongAccent: `${F_MONO} text-[15px]! leading-[1.35] tabular-nums font-semibold text-[#B45309]!`,
      // As-of / methodology badge. Full-width (fills its cell so stacked chips'
      // borders align) with symmetric vertical padding. The inner value wrapper
      // ships `text-end justify-items-end min-h-[20px]` (column justify:'right' +
      // theme.valueWrapper); the descendant overrides below force it to
      // `text-center` and drop the min-height so a single short line centers both
      // ways — scoped here (not via global justifyTextRight / valueWrapper, which
      // would hit every value cell). `!` beats theme.value's merged `px-3 pb-3`.
      chip: `${F_MONO} text-[9.5px]! uppercase tracking-[0.14em] leading-none text-slate-400! border border-zinc-950/10 rounded w-full! px-2! py-1! text-center! [&_div]:text-center [&_div]:min-h-0`,
      metaXS: `${F_MONO} text-[9.5px]! uppercase tracking-[0.18em] text-slate-400!`,
      // metaXSLink — metaXS in the brand's action blue, for a card's foot LINK
      // ("use template →", "open →"; npmrds-reports.html draws it
      // `font-mono text-[9.5px] uppercase tracking-[0.16em] text-[#1F3F8F]`). A link
      // cell's valueFontStyle is resolved against THIS map and lands on the anchor
      // itself, so the blue and the no-underline have to live here — the `button`
      // theme's linkMono* styles are only reachable from a Lexical button node.
      // ADDITIVE: metaXS is unchanged, so every meta cell renders as before.
      metaXSLink: `${F_MONO} text-[9.5px]! uppercase tracking-[0.18em] text-[#1F3F8F]! no-underline!`,
      // linkMonoFoot — the page FOOTER's link run as a Card LINK cell (npmrds-reports.html
      // footer: `font-mono text-[10.5px] uppercase tracking-[0.16em] text-slate-500
      // hover:text-slate-900`). Same reason metaXSLink exists: a link cell's token lands on
      // the anchor and only THIS map is reachable; the `button` theme's linkMono* styles are
      // Lexical-only. Additive (2026-09-03).
      linkMonoFoot: `${F_MONO} text-[10.5px]! uppercase tracking-[0.16em] text-slate-500! hover:text-slate-900 no-underline!`,
      // plateEmpty — patterns.html §14's "no preview" tile: the 4:5 plate footprint,
      // kept so the row stays on rhythm, saying what is missing rather than showing a
      // broken image. Box-shaped tokens must carry their own width (`w-full!`) and
      // beat theme.value's merged `px-3 pb-3` — same rules as `chip` above, which is
      // also why the `[&_div]` descendants are re-centred and un-min-heighted.
      // This is the fallback rung of the plate's preference order (a captured
      // thumbnail at usable resolution → a layout-derived shape → this); the first
      // two need a re-capture pipeline and a new column type (task Escalations).
      plateEmpty: `${F_MONO} text-[8px]! uppercase tracking-[0.14em] leading-none text-slate-400! border border-zinc-950/10 rounded-[4px] bg-[#ECEEF2] w-full! aspect-[4/5] flex items-center justify-center px-1! py-1! text-center! [&_div]:text-center [&_div]:min-h-0`,
      // ── Parity with textSettings — a Card cell resolves valueFontStyle HERE, so a
      // token that exists only in textSettings silently falls back to `textXS`.
      // These three were missing; adding them changes nothing that already renders.
      displayMDCaps: `${F_DISP} font-semibold text-[26px]! leading-[1.05] tracking-tight uppercase ${INK}`,
      btnPrimary: `inline-flex items-center w-fit h-9 px-3.5! py-0! bg-[#1F3F8F] hover:bg-[#16307A] border-b-4 border-[#0F2D4D] text-white! no-underline! ${F_DISP} font-medium uppercase text-[12px]! tracking-wide rounded-[6px] cursor-pointer`,
      btnOutline: `inline-flex items-center w-fit h-9 px-3.5! py-0! bg-white hover:bg-slate-50 border border-slate-200 text-slate-600! no-underline! ${F_DISP} font-medium uppercase text-[12px]! tracking-wide rounded-[6px] cursor-pointer`,
      // Parity with textSettings — the Reports header's controls-row tokens (see there). A Card
      // cell resolves valueFontStyle HERE, and these three exist FOR Card cells (the view
      // toggle's two static cells and the "New route" link cell), so this mirror is the one
      // that renders; the textSettings copy keeps the Lexical picker and the dropdown in sync.
      viewTabOn:  `inline-flex items-center w-fit h-10 px-3.5! py-0! ${F_DISP} uppercase text-[12px]! tracking-wide bg-[#37576B] border border-[#37576B] text-white! no-underline! rounded-l-[6px]`,
      viewTabOff: `inline-flex items-center w-fit h-10 px-3.5! py-0! ${F_DISP} uppercase text-[12px]! tracking-wide bg-white hover:bg-slate-50 border border-l-0 border-zinc-950/15 text-slate-500! hover:text-[#0f1722] no-underline! rounded-r-[6px] transition-colors`,
      // Parity with textSettings — see there for why these two POSITION-aware siblings exist
      // (the reports LIST page's toggle has the dark/active cell on the right).
      viewTabOffLeft: `inline-flex items-center w-fit h-10 px-3.5! py-0! ${F_DISP} uppercase text-[12px]! tracking-wide bg-white hover:bg-slate-50 border border-zinc-950/15 text-slate-500! hover:text-[#0f1722] no-underline! rounded-l-[6px] transition-colors`,
      viewTabOnRight: `inline-flex items-center w-fit h-10 px-3.5! py-0! ${F_DISP} uppercase text-[12px]! tracking-wide bg-[#37576B] border border-l-0 border-[#37576B] text-white! no-underline! rounded-r-[6px]`,
      btnOutlineLG: `inline-flex items-center w-fit h-10 px-3.5! py-0! whitespace-nowrap bg-white border border-zinc-950/15 hover:border-[#37576B] ${INK}! no-underline! ${F_DISP} uppercase text-[12px]! tracking-wide rounded-[6px] cursor-pointer transition-colors`,
      hairline: `block w-full h-px! min-h-0! my-0! overflow-hidden leading-none bg-zinc-950/10`,
      // ── Unit suffix in a list row (npmrds-home § 01: `ratio` / `veh-hr` / `tons/yr`).
      // ADDITIVE, not a change to metaXS: the design draws this run at `text-[9px]`
      // where metaXS is 9.5px, and metaXS is shared by as-of badges and card meta all
      // over the site (feedback_card_edits_bc). Half a pixel sounds like nothing, but
      // this run sits in a `max-content` grid TRACK shared by four rows, so the widest
      // unit's width is a tax on every description beside it: at 9.5px `TONS/YR` sizes
      // that track to 69px, at the design's 9px to 66.3px, and the 2.7px comes straight
      // back to the description column (horizontal-parity pass 2026-08-14).
      unitXS: `${F_MONO} text-[9px]! uppercase tracking-[0.18em] text-slate-400!`,
      kicker: `${F_MONO} text-[10.5px]! uppercase tracking-[0.2em] text-[#CA8A04]!`,
      textXS:           "text-[11px] font-medium",
      textXSReg:        "text-[11px] font-normal",
      textSM:           "text-[12.5px] font-medium",
      textSMReg:        "text-[12.5px] font-normal",
      textSMBold:       "text-[12.5px] font-bold",
      textSMSemiBold:   "text-[12.5px] font-semibold",
      // Parity with textSettings — see there for what these are for and why every class
      // carries a LEADING `!`. A Card cell resolves valueFontStyle against THIS map, so a
      // token that exists only in textSettings falls back to `textXS` for Cards.
      textXSBoldInk:      `!text-[11px] !font-bold !text-[#0F1722]`,
      textSMSemiBoldInk:  `!text-[12.5px] !font-semibold !text-[#0F1722]`,
      textMD:           "text-[15px] font-medium",
      textMDReg:        "text-[15px] font-normal",
      textMDBold:       "text-[15px] font-bold",
      textMDSemiBold:   "text-[15px] font-semibold",
      textXL: `text-[20px] font-medium ${F_DISP}`,
      textXLSemiBold: `text-[20px] font-semibold ${F_DISP}`,
      text2XL: `text-[24px] font-semibold ${F_DISP}`,
      text2XLReg: `text-[24px] font-normal ${F_DISP}`,
      text3XL: `text-[28px] font-semibold ${F_DISP}`,
      text3XLReg: `text-[28px] font-normal ${F_DISP}`,
      text4XL: `text-[34px] font-semibold ${F_DISP} tracking-tight`,
      text5XL: `text-[40px] font-semibold ${F_DISP} tracking-tight`,
      text6XL: `text-[52px] font-semibold ${F_DISP} tracking-tight`,
      text7XL: `text-[64px] font-semibold ${F_DISP} tracking-tight`,
      text8XL: `text-[80px] font-semibold ${F_DISP} tracking-tight`,
      numLG: `${F_MONO} text-[22px] font-medium tabular-nums text-[#0F1722]`,
      numXL: `${F_MONO} text-[28px] font-medium tabular-nums text-[#0F1722]`,
      num2XL: `${F_MONO} text-[40px] font-medium tabular-nums text-[#0F1722]`,
      justifyTextLeft:   "text-start justify-items-start",
      justifyTextRight:  "text-end justify-items-end",
      justifyTextCenter: "text-center justify-items-center",
      justifyTextFull:   "text-justify",
    },
    {
      name: "kpi",
      wrapper:     "rounded-[8px] border border-zinc-950/10 bg-white shadow-sm p-5 flex flex-col gap-2",
      header:      "font-display font-medium text-[15px] text-[#0f1722] leading-tight",
      value: `${F_MONO} text-[40px] font-medium tabular-nums text-[#0F1722]`,
      description: "font-proxima text-[12.5px] text-slate-600 leading-snug",
    },
    {
      name: "compliance",
      wrapper:     "rounded-[8px] border border-zinc-950/10 bg-white shadow-sm p-5 flex flex-col gap-3",
      header:      "font-display font-medium text-[15px] text-[#0f1722] leading-tight",
      value: `${F_MONO} text-[40px] font-medium tabular-nums text-[#0F1722]`,
    },
    {
      name: "editorial",
      wrapper: "rounded-[8px] border-2 border-dashed border-amber-300 bg-[#F5F1E8] p-6",
      header:  "font-display uppercase font-bold text-[14px] tracking-wide text-[#0F1722] border-b-2 border-[#EAAD43] inline-block pb-0.5",
      value:   "text-[13px] text-slate-700 mt-3 leading-[1.65]",
    },
    {
      name: "title_bar",
      wrapper: "rounded-[8px] border border-zinc-950/10 bg-white shadow-sm overflow-hidden",
      header:  "h-11 px-3 flex items-center gap-2 border-b border-zinc-950/10 bg-slate-50/60 font-display font-medium text-[14px] text-[#2D3E4C]",
      value:   "p-4 text-[14px] text-[#0F1722]",
    },
    {
      name: "compact",
      wrapper:     "rounded-[8px] border border-zinc-950/10 bg-white shadow-sm p-4 flex flex-col gap-2 relative",
      header:      "font-display uppercase text-[10.5px] tracking-[0.18em] text-slate-500",
      value: `${F_MONO} text-[24px] font-medium tabular-nums text-[#0F1722]`,
      description: "font-proxima text-[11.5px] text-slate-500",
    },
    {
      name: "dashboard",
      wrapper:     "rounded-[6px] border border-zinc-950/5 bg-white p-3 flex items-center gap-3",
      header:      "font-display uppercase text-[10.5px] tracking-[0.18em] text-slate-500",
      value: `${F_MONO} text-[18px] font-medium tabular-nums text-[#0F1722]`,
    },
    {
      // "context" — diagnostic / explainer card, no value-vs-target verdict.
      // Source: MAP-21 page §01 PHED card (`[data-dms-section="kpi-phed"]`).
      // Distinguished from `kpi` by a dashed slate shell + slate-50/60 tint
      // (vs solid white shadow). Pairs with a slate-tone pill ("UZA measure").
      //
      // Card.jsx UI primitive reads `subWrapperCompactView` + (cardBorder?
      // `cardBorder` : '') for the visible per-card chrome — NOT `wrapper`.
      // `wrapper` is the outer container around the cards grid; the per-card
      // shell is `subWrapperCompactView`, so the design tokens live there.
      //
      // `value` is intentionally empty so the column's `valueFontStyle` is
      // the sole font-size driver — declaring `text-[28px]` here would
      // collide with column-level `text-[12.5px]` (proseSM) since both
      // compile to the same Tailwind utility, and arbitrary-value ordering
      // picks the wrong winner.
      name: "context",
      subWrapperCompactView: "rounded-[8px] bg-slate-50/60 p-5",
      cardBorder:            "border border-dashed border-zinc-950/15",
      header:                "font-display font-medium text-[15px] text-[#0f1722] leading-tight",
      value:                 "",
    },
    {
      // "ink" — dark insight / callout card (the design's `.tny-card-ink`: #0F2D4D,
      // white text). Gold eyebrow, big white stat, muted-white meta, white prose. The
      // dark shell + inner padding live on `subWrapperCompactView` (Card.jsx reads that
      // for the visible per-card chrome, like `context`); the section needs no border/bg.
      // Inherits sizes/fonts from styles[0] and overrides only the shell + per-token
      // COLORS (each `!` so it wins over the column value wrapper). Authors pick it via
      // the section "Card style" control (display.cardStyle:'ink').
      name: "ink",
      subWrapperCompactView: "rounded-[8px] bg-[#0F2D4D] shadow-sm p-5 h-full flex flex-col gap-1.5",
      cardBorder:            "",
      value:                 "",  // drop default's px-3 pb-3 + dark ink color (shell owns padding)
      kicker:  `${F_MONO} text-[10px]! uppercase tracking-[0.2em] text-[#FACC15]!`,
      statXL:  `${F_DISP} font-semibold text-[44px]! leading-none tracking-tight tabular-nums text-white! pb-0!`,
      statLG:  `${F_DISP} font-semibold text-[28px]! leading-none tracking-tight tabular-nums text-white! pb-0!`,
      metaSM:  `${F_MONO} text-[11px]! uppercase tracking-wider text-white/60!`,
      metaXS:  `${F_MONO} text-[9.5px]! uppercase tracking-[0.18em] text-white/50!`,
      proseSM: `${F_SANS} text-[13px]! leading-[1.6] text-white/80!`,
    },
    {
      // "tile" — gallery preset tile (freight-atlas-gallery.html §gallery grid): each card
      // is a white shell with hover accent border and p-4 body; typography comes from the
      // column tokens (cardTitleSM / proseSM / metaXS). `linkMeta` is the tile's footer-link
      // token ("open in atlas →", brand blue) — columns opt in via valueFontStyle:'linkMeta'.
      // Pick via the section "Card style" control (display.cardStyle:'tile').
      name: "tile",
      subWrapperCompactView: "rounded-[8px] border border-zinc-950/10 bg-white shadow-sm overflow-hidden hover:border-[#37576B] transition-colors p-4 h-full",
      cardBorder: "",
      header: "",
      value:  "",
      linkMeta: `${F_MONO} text-[10px]! uppercase tracking-[0.18em] text-[#1F3F8F]!`,
      cardTitleSM: `${F_DISP} font-medium text-[16px]! leading-[1.2] tracking-tight uppercase text-[#0f1722]! pb-1`,
      proseSM: `${F_SANS} text-[12.5px]! leading-snug text-slate-600! pb-3`,
      metaXS: `${F_MONO} text-[10px]! uppercase tracking-[0.18em] text-slate-400!`,
    },
    {
      // "rowaligned" — for label-left / value-right fact rows (`headerValueLayout:'row'`). The default
      // header/value carry asymmetric vertical padding (header pt-3 pb-1, value pb-3) tuned for STACKED
      // cells; in a row that padding offsets the label vs the value text. Here both get horizontal-only
      // padding so, with the row's `items-center`, the label and value baselines align. Fonts come from
      // the column's headerFontStyle/valueFontStyle. Pick via the section "Card style" (display.cardStyle).
      name: "rowaligned",
      header: "px-3",
      value:  "px-3",
    },
    {
      // "flush" — for cells that must sit with ZERO gap against a neighbor (a segmented-control
      // pair like the reports view toggle: `cellsGridGap:0`, the cells' own borders/rounding
      // carry the seam). Found live, 2026-09-04: a LINK cell's wrapper div is a SEPARATE parent
      // of the <a> (`<div class="px-3 pb-3 ...">` wrapping `<a class="...px-3.5! ...">`), so the
      // token's own `!important` padding can only win on the <a> itself — it can't neutralize the
      // wrapper's `px-3`. A STATIC (non-link) cell doesn't have this problem: its wrapper classes
      // merge onto the SAME element the token classes land on, so `px-3.5!`/`py-0!` beat the
      // wrapper's plain `px-3 pb-3` there. `rowaligned` (above) only drops the vertical half
      // (`pb-3`); this drops both, so a link cell's pill sits flush against a `cellsGridGap:0`
      // neighbor exactly like a static cell's does. Pick via the section "Card style"
      // (`display.cardStyle:'flush'`). Only appropriate for a cell whose own token fully
      // self-styles (background/text/border) — unlike `rowaligned`, `value:""` drops the
      // default's `text-[14px] text-[#0F1722]` too, so a cell relying on that inherited text
      // styling (rather than its own valueFontStyle) would render unstyled text.
      //
      // `layoutModel:'v2'` — the SECOND, deeper layer of the same gap (found live, 2026-09-04,
      // after the `value:""` fix above still left ~2px). Card.layout.js's v1 model (the default
      // everywhere else in this theme) gives every cell an always-on `border border-transparent`
      // — reserved space for the edit-mode hover outline, +2px on every cell, undocumented at the
      // call site but explained in Card.layout.js's own header comment. v2 drops that border
      // entirely and draws edit-hover as a CSS `outline` instead, which takes no layout space.
      // Safe here because `cellBorder:false` is already this Card's default (`card()` helper) —
      // v2's `resolveCellBorderClass` only emits `theme.itemBorder` when `cellBorder` is true, so
      // with it false the cell chrome class is empty either way; only the +2px reservation goes
      // away in v2. (v2 also changes card-ROW packing for a multi-row `cardsGrid`, per that file's
      // own comment — irrelevant here, this Card has one row.)
      name: "flush",
      layoutModel: "v2",
      header: "",
      value: "",
    },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────
// card
// ─────────────────────────────────────────────────────────────────────────────
const card = {
  options: { activeStyle: 0 },
  styles: [{
    name: "default",
    wrapper: "rounded-[8px] border border-zinc-950/10 bg-white shadow-sm",
    header:  "px-4 py-3 border-b border-zinc-950/5 font-display uppercase text-[12.5px] tracking-wide text-slate-700",
    body:    "p-4 text-[14px] text-slate-700",
    footer:  "px-4 py-3 border-t border-zinc-950/5 text-[12px] text-slate-500",
  }],
};

// ─────────────────────────────────────────────────────────────────────────────
// pill — status / badge / token
// ─────────────────────────────────────────────────────────────────────────────
const pill = {
  options: { activeStyle: 0 },
  styles: [
    { name: "default", wrapper: "inline-flex items-center gap-1.5 px-2 h-6 rounded-[4px] text-[11.5px] font-medium border border-zinc-950/10 bg-slate-100 text-slate-700" },
    { name: "blue",    wrapper: "inline-flex items-center gap-1.5 px-2 h-6 rounded-[4px] text-[11.5px] font-medium border border-[#1F3F8F]/20 bg-[#1F3F8F]/10 text-[#0F2D4D]" },
    { name: "slate",   wrapper: "inline-flex items-center gap-1.5 px-2 h-6 rounded-[4px] text-[11.5px] font-medium border border-[#37576B]/20 bg-[#37576B]/10 text-[#0F2D4D]" },
    { name: "amber",   wrapper: "inline-flex items-center gap-1.5 px-2 h-6 rounded-[4px] text-[11.5px] font-medium border border-[#EAAD43]/30 bg-[#EAAD43]/15 text-[#7C5A12]" },
    { name: "green",   wrapper: "inline-flex items-center gap-1.5 px-2 h-6 rounded-[4px] text-[11.5px] font-medium border border-[#10B981]/30 bg-[#10B981]/10 text-[#065F46]" },
    { name: "red",     wrapper: "inline-flex items-center gap-1.5 px-2 h-6 rounded-[4px] text-[11.5px] font-medium border border-[#EF4444]/30 bg-[#EF4444]/10 text-[#991B1B]" },
    { name: "zinc",    wrapper: "inline-flex items-center gap-1.5 px-2 h-6 rounded-[4px] text-[11.5px] font-medium border border-zinc-950/10 bg-slate-100 text-slate-700" },
    { name: "ink",     wrapper: "inline-flex items-center gap-1.5 px-2 h-6 rounded-[4px] text-[11.5px] font-medium bg-[#0a0e13] text-white font-display uppercase tracking-wide" },
    { name: "beta",    wrapper: "inline-flex items-center px-2 h-6 rounded-[4px] text-[11px] font-medium bg-amber-100 text-amber-900 font-display uppercase tracking-wide" },
    { name: "admin",   wrapper: "inline-flex items-center px-2 h-6 rounded-[4px] text-[11px] font-medium bg-slate-900 text-white font-display uppercase tracking-wide" },
    // status_* — the card-design status pill: bordered tint + leading dot (::before) + uppercase mono, color-coded. Selected by the status_pill column type.
    { name: "status_good", wrapper: "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] border border-[#10B981]/30 bg-[#10B981]/10 font-mono text-[10px] uppercase tracking-[0.16em] text-[#065F46] [&::before]:content-[''] [&::before]:size-1.5 [&::before]:rounded-full [&::before]:bg-[#10B981]" },
    { name: "status_warn", wrapper: "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] border border-[#EAAD43]/30 bg-[#EAAD43]/15 font-mono text-[10px] uppercase tracking-[0.16em] text-[#7C5A12] [&::before]:content-[''] [&::before]:size-1.5 [&::before]:rounded-full [&::before]:bg-[#EAAD43]" },
    { name: "status_bad",  wrapper: "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] border border-[#EF4444]/30 bg-[#EF4444]/10 font-mono text-[10px] uppercase tracking-[0.16em] text-[#991B1B] [&::before]:content-[''] [&::before]:size-1.5 [&::before]:rounded-full [&::before]:bg-[#EF4444]" },
    { name: "status_na",   wrapper: "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] border border-zinc-950/10 bg-slate-100 font-mono text-[10px] uppercase tracking-[0.16em] text-slate-600 [&::before]:content-[''] [&::before]:size-1.5 [&::before]:rounded-full [&::before]:bg-slate-400" },
    { name: "route", wrapper: "inline-flex items-center gap-2 h-8 pl-2.5 pr-2 rounded-full bg-white text-slate-700 shadow-sm border border-zinc-950/5 text-[12.5px] font-proxima" },
    // chip_meta — the design's NEUTRAL metadata chip: a hairline box with mono
    // micro-caps and no status dot (npmrds-reports.html's difficulty chips, which
    // draw beginner / intermediate / advanced identically because difficulty is a
    // label, not a verdict). The status_* styles all carry a coloured ::before dot,
    // which would read as a state. ADDITIVE — appended, and `options.activeStyle`
    // still points at styles[0], so nothing that resolves a pill today moves.
    { name: "chip_meta", wrapper: "inline-flex items-center h-5 px-1.5 rounded-[3px] border border-zinc-950/15 bg-slate-50 font-mono text-[9.5px] uppercase tracking-[0.18em] text-slate-500" },
  ],
};

const pagination = {
  options: { activeStyle: 0 },
  styles: [{
    name: "default",
    wrapper:     "flex items-center gap-1 justify-between px-3 h-10 border-t border-zinc-950/5 bg-slate-50/40",
    info:        "font-mono text-[11px] uppercase tracking-wider text-slate-500",
    pageButton:  "h-7 min-w-7 px-2 inline-flex items-center justify-center text-[12px] text-slate-600 hover:bg-slate-100 rounded cursor-pointer",
    pageButtonActive: "h-7 min-w-7 px-2 inline-flex items-center justify-center text-[12px] text-[#0F1722] bg-white border border-zinc-950/10 rounded font-medium cursor-pointer",
    arrowButton: "h-7 w-7 inline-flex items-center justify-center rounded text-slate-500 hover:bg-slate-100 cursor-pointer",
  }],
};

// ─────────────────────────────────────────────────────────────────────────────
// table
// The Table component (dms/src/ui/components/table/index.jsx) renders a CSS
// grid of <div>s, NOT an HTML <table>, so the design tokens here use the
// component's actual class keys (tableContainer / headerCellContainer / cell /
// cellInner / cellBg / …). The earlier HTML-element keys (wrapper/thead/th/tr/
// td) were never read by anything.
//
// Three styles, sourced from the design system:
//   - default   — dms_design_system_v2/design-system/components.html "default ·
//                 dashboard · amber-hover" (font-display header, px-3 py-2)
//   - editorial — same components page "editorial" example (deep-navy header,
//                 printable, all-sides border on body)
//   - report    — the MAP-21 system performance page treatment (font-mono
//                 header, px-4 py-2.5, slate-50/60 header bg) — tighter,
//                 report-document look; used by §04/§05/§06 here
//
// Non-default styles inherit missing keys from styles[0] (see getComponentTheme).
// `default` therefore declares the full key set; `editorial` and `report`
// override only what differs.
// ─────────────────────────────────────────────────────────────────────────────

// Header / popup / menu chrome shared by every named style — admin-side only,
// invisible in the printed table but required by the component.
const tableHeaderChrome = {
  headerCellWrapper:              "relative w-full",
  headerCellBtn:                  "group inline-flex items-center w-full justify-between gap-x-1.5 rounded-md cursor-pointer",
  headerCellBtnActive:            "bg-slate-200",
  headerCellFnIconClass:          "text-slate-400",
  headerCellCountIcon:            "TallyMark",
  headerCellListIcon:             "LeftToRightListBullet",
  headerCellSumIcon:              "Sum",
  headerCellAvgIcon:              "Avg",
  headerCellGroupIcon:            "Group",
  headerCellSortAscIcon:          "SortAsc",
  headerCellSortDescIcon:         "SortDesc",
  headerCellMenuIcon:             "ArrowDown",
  headerCellMenuIconClass:        "text-slate-400 group-hover:text-slate-600 transition ease-in-out duration-200 print:hidden",
  headerCellIconWrapper:          "flex items-center",
  headerCellMenu:                 "py-0.5 flex flex-col gap-0.5 items-center px-1 text-xs text-slate-600 max-h-[500px] min-w-[180px] z-[10] overflow-auto scrollbar-sm bg-white divide-y divide-slate-100 rounded-md shadow-lg ring-1 ring-black ring-opacity-5",
  headerCellControlWrapper:       "w-full group px-2 py-1 flex justify-between items-center rounded-md hover:bg-slate-100",
  headerCellControlLabel:         "w-fit text-slate-500 cursor-default",
  headerCellControl:              "p-0.5 w-full rounded-md bg-white group-hover:bg-slate-100 cursor-pointer",
};

const tableOpenOutChrome = {
  openOutContainer:               "w-[330px] overflow-auto scrollbar-sm flex flex-col gap-[12px] p-[16px] bg-white h-full float-right",
  openOutContainerWrapper:        "fixed inset-0 right-0 h-full w-full z-[100]",
  openOutHeader:                  "font-semibold text-slate-600",
  openOutCloseIconContainer:      "w-full flex justify-end",
  openOutCloseIconWrapper:        "w-fit h-fit p-[8px] text-[#37576B] border border-[#E0EBF0] rounded-full cursor-pointer",
  openOutCloseIcon:               "XMark",
  openOutContainerWrapperBgColor: "#00000066",
  openOutIconWrapper:             "px-2 cursor-pointer bg-transparent text-slate-500 hover:text-slate-700",
};

const table = {
  // `report` is the brand default for now because §04/§05/§06 of the MAP-21
  // page are the active Spreadsheets on the site. When per-section style
  // picking lands (mirror of `display.filterStyle`), this can flip back to
  // `default` and authors will pick per-section.
  options: { activeStyle: "report" },
  styles: [
    {
      // dms_design_system_v2/design-system/components.html : "default ·
      // dashboard · amber-hover"
      name: "default",

      // Outer shell — rounded white card.
      tableContainer:                 "flex flex-col rounded-[8px] border border-zinc-950/10 bg-white shadow-sm overflow-x-auto overflow-y-auto max-h-[calc(78vh_-_10px)]",
      tableContainerNoPagination:     "",

      // Header row — font-display uppercase 11px, slate-50/80 bg.
      headerContainer:                "sticky top-0 grid z-[2]",
      headerLeftGutter:               "flex justify-between sticky left-0 z-[1]",
      headerWrapper:                  "flex justify-between",
      headerCellContainer:            "w-full px-3 py-2 content-center font-display uppercase text-[11px] tracking-wide",
      // Opaque on purpose: headerContainer is `sticky top-0`, so any alpha lets
      // body rows scroll through and show under the column labels (ticket #199).
      headerCellContainerBg:          "bg-slate-50 text-slate-600 border-b border-zinc-950/10",
      headerCellContainerBgSelected:  "bg-blue-100 text-[#0F1722]",
      colResizer:                     "z-5 -ml-2 w-[1px] hover:w-[2px] bg-zinc-950/5 hover:bg-zinc-950/15",
      headerCellLabel:                "truncate select-none",
      ...tableHeaderChrome,

      // Data cell — bottom hairline, 13px slate-700, px-3 py-2.
      wrapText:                       "whitespace-pre-wrap",
      cell:                           "relative flex items-center min-h-[36px] border-b border-zinc-950/5",
      cellInner:                      "w-full min-h-full flex flex-wrap items-center truncate py-2 px-3 font-[400] text-[13px] leading-[18px] text-slate-700",
      cellBg:                         "bg-white hover:bg-[#FFFBEB]",
      cellBgOdd:                      "bg-white hover:bg-[#FFFBEB]",
      cellBgEven:                     "bg-white hover:bg-[#FFFBEB]",
      cellBgSelected:                 "bg-blue-50 hover:bg-blue-100",
      cellInvalid:                    "bg-red-50 hover:bg-red-100",
      cellEditableTextBox:            "absolute border focus:outline-none min-w-[180px] min-h-[50px] z-[10] whitespace-pre-wrap",
      cellFrozenCol:                  "",

      // Active master-detail row (row_highlight 'accent' style): brand-blue tint + left edge.
      // The matched row's cells go transparent so this shows through (see TableCell/TableRow).
      rowHighlightAccent:             "bg-[#1F3F8F]/[0.06] shadow-[inset_3px_0_0_#1F3F8F]",

      // Total / striped / gutter.
      totalRow:                       "bg-slate-50 sticky bottom-0 z-[3] border-t border-zinc-950/10",
      totalCell:                      "hover:bg-slate-100 font-medium",
      stripedRow:                     "",
      gutterCellWrapper:              "flex items-center justify-center cursor-pointer sticky left-0 z-[1] font-mono text-[11px]",
      // Opaque for the same reason as the header: gutterCellWrapper is
      // `sticky left-0`, so alpha lets cells scroll through it horizontally.
      gutterCellWrapperNotSelected:   "bg-slate-50 text-slate-400",
      gutterCellWrapperSelected:      "bg-blue-100 text-[#0F1722]",

      pivotGroupHeader:               "bg-slate-100 text-slate-700 text-center border-b border-r border-zinc-950/5",

      // Pagination strip.
      paginationContainer:            "w-full px-3 py-2 flex items-center justify-between border-t border-zinc-950/5 bg-slate-50/40",
      paginationInfoContainer:        "",
      paginationPagesInfo:            "font-mono text-[11px] uppercase tracking-wider text-slate-500",
      paginationRowsInfo:             "font-mono text-[10px] text-slate-500",
      paginationControlsContainer:    "flex flex-row items-center overflow-hidden gap-0.5",
      pageRangeItem:                  "cursor-pointer px-2 py-1 text-[12px] text-slate-600 hover:bg-slate-100 rounded",
      pageRangeItemInactive:          "",
      pageRangeItemActive:            "bg-white border border-zinc-950/10 text-[#0F1722] font-medium",

      ...tableOpenOutChrome,
    },

    {
      // dms_design_system_v2/design-system/components.html : "editorial ·
      // deep-navy header · printable". Body has all-sides slate-200 hairlines.
      name: "editorial",
      tableContainer:                 "flex flex-col rounded-[8px] border border-zinc-950/10 bg-[#F5F1E8] shadow-sm overflow-x-auto overflow-y-auto max-h-[calc(78vh_-_10px)]",
      headerCellContainer:            "w-full px-3 py-2 content-center font-display font-semibold uppercase text-[11px] tracking-wide border border-white",
      headerCellContainerBg:          "bg-[#0F2D4D] text-white",
      cell:                           "relative flex items-center min-h-[34px] border border-slate-200",
      cellInner:                      "w-full min-h-full flex flex-wrap items-center truncate py-1.5 px-3 font-[400] text-[12.5px] leading-[18px] text-[#0F1722]",
      cellBg:                         "bg-[#F5F1E8] hover:bg-amber-50",
      cellBgOdd:                      "bg-[#F5F1E8] hover:bg-amber-50",
      cellBgEven:                     "bg-[#F5F1E8] hover:bg-amber-50",
    },

    {
      // MAP-21 system-performance page treatment — font-mono 10px header,
      // slate-50/60 bg, px-4 py-2.5 cells, Proxima 13px body. The "report"
      // style: tighter labels, more breathing room in the body, denser
      // information than the dashboard default.
      name: "report",
      headerCellContainer:            "w-full px-4 py-2.5 content-center font-mono text-[10px] font-normal uppercase tracking-[0.16em]",
      // Opaque — sticky header, see the `default` style's note (ticket #199).
      headerCellContainerBg:          "bg-slate-50 text-slate-500 border-b border-zinc-950/10",
      cell:                           "relative flex items-center min-h-[42px] border-b border-zinc-950/5",
      cellInner:                      "w-full min-h-full flex flex-wrap items-center truncate py-2.5 px-4 font-[400] text-[13px] leading-[18px] text-slate-700",
    },
    {
      // Flush table for COMPOSED CARDS — the section's compound card (border + radius)
      // frames the table, so the table drops its own container border / rounding / shadow
      // (keeps bg + scroll). Cells/header inherit the `report` treatment. Set per-section
      // via `display.tableStyle: "flush"`, pairing a padding-0 body section under a header
      // section so a lexical/Card title + the table read as one card (mockup panel look).
      name: "flush",
      tableContainer:                 "flex flex-col bg-white overflow-x-auto overflow-y-auto max-h-[calc(78vh_-_10px)]",
      headerCellContainer:            "w-full px-4 py-2.5 content-center font-mono text-[10px] font-normal uppercase tracking-[0.16em]",
      // Opaque — sticky header, see the `default` style's note (ticket #199).
      headerCellContainerBg:          "bg-slate-50 text-slate-500 border-b border-zinc-950/10",
      cell:                           "relative flex items-center min-h-[42px] border-b border-zinc-950/5",
      cellInner:                      "w-full min-h-full flex flex-wrap items-center truncate py-2.5 px-4 font-[400] text-[13px] leading-[18px] text-slate-700",
    },
    {
      // Heat-grid / dense data cells (data_color_cell, data_bar matrices). Minimal
      // Y padding so rows pack tight, a small X gap between cells, short rows. Set
      // per-section via `display.tableStyle: "heat"`. Inherits the rest from default.
      name: "heat",
      // No table chrome of its own — the section compound card frames it. Drop the
      // default tableContainer's border / rounding / shadow; keep bg + scroll.
      tableContainer:                 "flex flex-col bg-white overflow-x-auto overflow-y-auto max-h-[calc(78vh_-_10px)]",
      headerCellContainer:            "w-full px-[3px] py-1 content-center text-center font-mono text-[9.5px] font-normal uppercase tracking-[0.14em]",
      headerCellContainerBg:          "bg-white text-slate-400",
      cell:                           "relative flex items-center min-h-[26px] border-b border-transparent",
      cellInner:                      "w-full min-h-full flex items-center truncate py-[2px] px-[3px] font-[400] text-[12px] leading-[16px] text-slate-700",
    },
    {
      // List table (2026-10-14, ui-control-tables.md): the read-only lists in datasets (source
      // overview columns, task list, catalog, uploads) — the brand's own list look, from the
      // overview / catalog table strings it had. The surrounding card frames it.
      name: "list",
      tableContainer:                 "flex flex-col overflow-x-auto min-h-[40px] max-h-[calc(78vh_-_10px)] overflow-y-auto [contain:inline-size]",
      stickyHeader:                   "top-0 sticky z-[5] bg-slate-50",
      headerCellContainer:            "w-full px-4 py-2 content-center font-mono text-[10px] uppercase tracking-wider text-slate-500 font-medium whitespace-nowrap border-b border-zinc-950/10",
      headerCellContainerBg:          "bg-slate-50",
      headerCellContainerBgSelected:  "bg-slate-50",
      headerCellBtnActive:            "",
      colResizer:                     "z-5 -ml-2 w-[1px] bg-transparent",
      row:                            "group/row",
      cell:                           "relative flex items-center border-b border-zinc-950/5",
      cellInner:                      "w-full min-h-full flex flex-wrap items-center truncate px-4 py-2 font-proxima text-[12.5px] text-slate-700",
      cellBg:                         "bg-white group-hover/row:bg-slate-50/60",
      cellBgOdd:                      "bg-white group-hover/row:bg-slate-50/60",
      cellBgEven:                     "bg-white group-hover/row:bg-slate-50/60",
      cellBgSelected:                 "bg-white group-hover/row:bg-slate-50/60",
      stripedRow:                     "",
      emptyRow:                       "px-4 py-6 text-center font-proxima text-[12.5px] text-slate-400",
    },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────
// lexical
// ─────────────────────────────────────────────────────────────────────────────
const lexical = {
  options: { activeStyle: 0 },
  styles: [{
    name: "default",
    // h1 maps to displayLG (38 px uppercase, product-page title).
    // Reach displayHero (52 px) explicitly via styled-paragraph for
    // landing/marketing heroes. h2-h6 cascade. Margins tightened so
    // consecutive heading + paragraph blocks pack close together —
    // the codebase default mt-8 was creating a 32 px gap above every
    // h1 that read as "huge whitespace" on product page headers.
    heading_h1: `${F_DISP} font-semibold text-[38px] leading-[1.05] tracking-tight uppercase ${INK} mt-1 mb-2 scroll-mt-36`,
    heading_h2: `${F_DISP} font-semibold text-[28px] leading-[1.1] ${INK} mt-4 mb-2 scroll-mt-36`,
    heading_h3: `${F_DISP} font-semibold text-[22px] leading-[1.2] ${INK} mt-3 mb-2 scroll-mt-36`,
    heading_h4: `${F_DISP} font-medium text-[18px] leading-[1.25] ${INK} mt-2 mb-1 scroll-mt-36`,
    heading_h5: `${F_DISP} font-medium text-[16px] leading-[1.3] uppercase tracking-wide ${INK} mt-2 mb-1 scroll-mt-36`,
    heading_h6: `${F_DISP} font-medium text-[14px] leading-[1.4] uppercase tracking-[0.16em] text-slate-700 mt-2 mb-1 scroll-mt-36`,

    // Tight paragraph spacing — mb-1 (4 px) instead of mb-3 (12 px) —
    // so styled-paragraph + paragraph blocks (breadcrumb → kicker →
    // title → description) sit close together.
    paragraph:    `${F_SANS} text-[14.5px] leading-[1.55] text-slate-700 mb-1`,

    text_bold:    "font-semibold",
    text_italic:  "italic",
    text_underline: "underline underline-offset-2",
    text_code:    `${F_MONO} text-[0.92em] px-1.5 py-0.5 rounded bg-zinc-950/5 border border-zinc-950/6 text-[#37576B]`,

    // Tables (lexical TableNode) — the DS comparison-table treatment
    // (freight-atlas-about.html §what-changed): white card shell on the
    // scroll wrapper, hairline row dividers, slate header band. Cell
    // typography comes from the DS ladder; authors can still override
    // per-text-node with inline styles.
    tableScrollableWrapper: "overflow-x-auto max-w-full my-2 rounded-[8px] border border-zinc-950/10 bg-white shadow-sm",
    table: "border-collapse border-spacing-0 w-full",
    tableCell: `border-0 border-b border-zinc-950/5 align-top text-left px-4 py-2 relative outline-none min-w-[75px] ${F_SANS} text-[12.5px] text-slate-700`,
    tableCellHeader: "bg-slate-50 text-left border-b border-zinc-950/10",
    text_strikethrough: "line-through",

    list_ol:                 "list-decimal pl-6 space-y-1 text-[14.5px] text-slate-700",
    list_ul:                 "list-disc pl-6 space-y-1 text-[14.5px] text-slate-700",
    list_listitem:           "leading-[1.65]",
    list_nested_listitem:    "list-none",

    link:  "text-[#1F3F8F] underline underline-offset-2 hover:text-[#16307A]",
    quote: "border-l-4 border-[#EAAD43] pl-4 italic text-slate-600",
    code:  `${F_MONO} text-[12.5px] leading-[1.55] p-4 rounded-[6px] bg-[#0F1722] text-slate-100 overflow-x-auto block`,
    image: "rounded-[6px] my-4",

    layoutContainer: "grid gap-3 mt-2",
    layoutItem:      "min-w-0 max-w-full",
    layoutItemEditable: "border border-dashed border-zinc-950/10",
    layoutTemplates: [
      { label: "2 columns (equal)",     value: "grid-cols-1 md:grid-cols-2", count: 2 },
      { label: "2 columns (1/3 + 2/3)", value: "grid-cols-1 md:grid-cols-[1fr_2fr]", count: 2 },
      { label: "2 columns (2/3 + 1/3)", value: "grid-cols-1 md:grid-cols-[2fr_1fr]", count: 2 },
      { label: "3 columns (equal)",     value: "grid-cols-1 md:grid-cols-3", count: 3 },
      { label: "4 columns (equal)",     value: "grid-cols-1 md:grid-cols-2 lg:grid-cols-4", count: 4 },
      { label: "Prose + TOC",           value: "grid-cols-1 md:grid-cols-[1fr_220px]", count: 2 },
    ],
  }],
};

// ─────────────────────────────────────────────────────────────────────────────
// graph / avlGraph
// ─────────────────────────────────────────────────────────────────────────────
const graph = {
  options: { activeStyle: 0 },
  // Optional hook read by graph_new/index.jsx: supplies the DEFAULT text for a legend's title
  // slot when a section hasn't set `display.legend.title` itself. Lives beside `_measurePick`'s
  // own writer rather than in the library — see resolveLegendUnit.js's header for why.
  resolveLegendUnit,
  styles: [{
    name: "default",
    // Built-in chart padding (consumed by graph_new/GraphComponent's outer div) —
    // keeps the plot off the section/card edge without per-section margin tweaks.
    padding:      "p-4",
    text:         `${F_SANS} text-[12px] text-slate-600`,
    darkModeText: `${F_SANS} text-[12px] text-white bg-transparent`,
    headerWrapper:"flex items-baseline justify-between gap-3 mb-2",
    // shrink-0 keeps the title on one line; a long subtitle wraps instead.
    title:        "font-display uppercase text-[12.5px] tracking-wide text-slate-700 shrink-0",
    subtitle:     "font-mono text-[10.5px] uppercase tracking-wider text-slate-500 text-right",
    axis:         "stroke-zinc-950/15",
    grid:         "stroke-zinc-950/5",
    // Tooltip chrome. The authored value here used to be `bg-[#0F1722] text-white … px-2.5
    // py-1.5` — dead scaffolding that went live 2026-09-14 when the token was wired, and looked
    // wrong the moment it was seen against a real report: it was the ONLY dark surface in this
    // design system (every popover, modal, drawer and card is white + `border-zinc-950/10` + a
    // shadow), and `#0F1722` is otherwise an ink colour, not a fill. A dark fill also inverts
    // the contrast the series palettes were built for — they are chosen to sit on a white plot,
    // so pale greens glowed and dark reds sank.
    //
    // It now matches `navigableMenu`'s popover, the closest analogue: a small floating panel.
    // NOTE the absence of padding — the tooltip BODY carries its own `px-2 pt-1 pb-2`, so a
    // padded token double-pads the panel.
    tooltip:      "rounded-[8px] bg-white border border-zinc-950/10 text-slate-700 text-[12px] shadow-lg font-proxima",
    // ── The title: the hovered KEY, not a heading ───────────────────────────────────────────
    // The historical value was `font-bold text-lg leading-6 border-b-2` — an 18px bold heading
    // over 12px rows, which is what made the tooltip read as unfinished next to the themed
    // legend. Pass 1 (2026-09-14) made it a 12px semibold proxima line; this is pass 2.
    //
    // MONO, because of what this slot actually holds. It is `indexFormat(data.index)` /
    // `keyFormat(data.key)` — the hovered x value: `13:40`, `2024-03`, `Mon`. That is the SAME
    // value the axis tick directly beneath the cursor is showing, and this brand already renders
    // those ticks in the mono ladder (`chartDefaults.xAxis.tickFontFamily` = ui-monospace, 11px).
    // A proxima title meant the tooltip and the axis disagreed about the typeface of one
    // identical string. Mono also makes a column of times/dates line up, which proxima does not.
    //
    // Weight/colour stay assertive (medium, `#0F1722` ink) rather than dropping to the
    // `popSectionLabel` treatment: this is the reading's key, not a caption for the panel.
    // `pb-1` gives the text room above its own rule — `mb` is deliberately NOT set here, because
    // SeriesRowsHoverComp already appends its own `mb-1` outside the token and GridGraph relies
    // on its wrapper's `gap-1`, so a margin in the token would double on one of them.
    tooltipTitle: "font-mono text-[11px] font-medium tracking-wide text-[#0F1722] border-b border-zinc-950/10 pb-1",
    // Numerals in the mono ladder, same reasoning as the title: these are the values whose axis
    // ticks are already mono. `tabular-nums` keeps a column of them aligned on the decimal, which
    // is the whole point of a multi-row tooltip (13 TMC rows on a GridGraph column). 11.5px sits
    // a half-step under the 12px proxima labels so the number reads as data, not as more prose.
    tooltipValue: "text-right font-mono text-[11.5px] tabular-nums text-[#0F1722]",
    // Row padding. The row's 2px highlight border sits directly on the text with no vertical
    // padding of its own, so the active row reads as cramped rather than selected.
    tooltipRow:   "py-0.5",
    // The row highlight is `border-current`, so it would otherwise inherit whatever text colour
    // the container sets. Stated explicitly rather than inherited.
    //
    // Grey is a STANDING DECISION (2026-09-14: padding was tested in isolation from colour and
    // the owner accepted grey once the row had room to breathe), so this is not being swapped for
    // the design system's navy `popRouteRowOn` treatment. The addition is `bg-slate-50` only: on
    // a GridGraph column of 13 near-identical rows a 1px grey outline alone is genuinely hard to
    // locate, and a fill answers "which row is my cursor on" at a glance without changing the
    // colour that was agreed.
    tooltipRowActive: "border-slate-300 bg-slate-50",
    // Unset before this pass, which left the swatch on its historical `rounded-sm`. The size
    // (`w-5 h-5`) is emitted OUTSIDE the token by every hover comp and is therefore not
    // themeable — see the note in the task file about what that would take.
    //
    // The inset hairline is the real fix, and it is a contrast problem rather than decoration:
    // a GridGraph swatch is painted with the hovered cell's own colour off `seqSpeedPalette`,
    // whose light end is `#F2E18A`/`#A8D26B`, and it is drawn at 0.75 opacity on the panel's
    // white. A pale cell therefore had no edge at all and read as an empty gap in the swatch
    // column. `ring` rather than `border` because a ring is a box-shadow and cannot disturb the
    // absolutely-positioned 20px box the two stacked swatches share.
    tooltipSwatch: "rounded-[3px] ring-1 ring-inset ring-zinc-950/15",
    // These two were authored as DEAD scaffolding and went live 2026-09-10 when the legend
    // gained its class-token layer. Layout is component-owned now (the legend picks grid vs
    // flex from its own orientation), so `legend` must carry NO display/alignment class: the
    // original value led with `flex items-center`, which fought `grid grid-cols-1` on the
    // vertical variant. Spacing and typography only.
    legend:       "gap-4 font-mono text-[10.5px] uppercase tracking-wider text-slate-500",
    // A thin rule rather than a block swatch, as authored — but the token REPLACES the
    // historical `w-4 h-4 rounded mr-1`, so it has to carry its own gap or the dash abuts
    // the label.
    legendSwatch: "h-0.5 w-4 mr-2",
    // The gradient legend's unit/title line (see Legend.jsx's LegendTitle). Deliberately quieter
    // than the tick numerals it labels — it is a caption for the ramp, not a second data value.
    legendTitle:  "font-mono text-[9.5px] uppercase tracking-wider text-slate-400 mb-0.5",
    catPalette:     ["#6F6F6F", "#E5A646", "#94C24E", "#E160A4", "#F2CB3D"],
    seqSpeedPalette:["#D6453B", "#E8843F", "#F2E18A", "#A8D26B", "#3FA34D"],
    primary:        "#1F3F8F",
    primaryArea:    "rgba(31,63,143,0.15)",
    targetLine:     "stroke-amber-400 [stroke-dasharray:4_3]",
    targetLabel:    "font-mono text-[10.5px] uppercase tracking-wider text-amber-700",
    focusLine:      "stroke-[#0F1722] [stroke-dasharray:2_3]",
    peakDot:        "fill-white stroke-[#1F3F8F]",
    // Brand chart defaults consumed by the avlGraph component (merged under a section's
    // own display settings). Drives line/series colours, margins and axes for every
    // graph without per-section config. (See graph_new/theme.js ChartDefaults.)
    chartDefaults: {
      colors: { type: "palette", value: ["#10B981", "#1F3F8F", "#EAAD43", "#37576B", "#EF4444"] },
      // left 64 (was 56): fits horizontal-bar category labels ("Pipeline") as well as
      // numeric ticks, so sections don't need per-section margin overrides for labels.
      margin: { top: 16, right: 24, bottom: 40, left: 64 },
      height: 280,
      // Brand line look: a slightly bolder emerald line, smooth curve, faint
      // gridlines. `area`/`areaOpacity` stay opt-in (a section or yColumn turns the
      // gradient fill on) so non-trend graphs aren't forced into area mode.
      interpolation: "catmullrom",
      strokeWidth: 2,
      area: false,
      areaOpacity: 0.14,
      // Brand bars are solid (the translucent 0.75 CSS default reads washed-out).
      // A section can still override per-graph via display.barOpacity.
      barOpacity: 1,
      // Brand axis typography (CSS values, applied inline by the axis renderers). Ticks
      // use the mono numeric ladder (matches the report's metaSM/num treatment) — 11px
      // slate-500 monospace; axis labels use the Proxima sans, 13px medium slate-700.
      // Full set so the brand defines every new axis-font key (not just the visible tick).
      xAxis: { show: true, showGridLines: false, rotateLabels: false, tickDensity: 2, gridLineOpacity: 0.18, axisColor: "#0f172a26",
        tickFontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", tickFontSize: "11px", tickFontWeight: "400", tickColor: "#64748b",
        labelFontFamily: "Proxima Nova, 'Source Sans 3', system-ui, sans-serif", labelFontSize: "13px", labelFontWeight: "600", labelColor: "#334155" },
      yAxis: { show: true, showGridLines: true, format: "Integer", gridLineOpacity: 0.14, axisColor: "#0f172a26",
        tickFontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", tickFontSize: "11px", tickFontWeight: "400", tickColor: "#64748b",
        labelFontFamily: "Proxima Nova, 'Source Sans 3', system-ui, sans-serif", labelFontSize: "13px", labelFontWeight: "600", labelColor: "#334155" },
      legend: { show: false },
    },
  }, {
    // Report-page-only variant (2026-09-04, Ryan) — selected per-section via that
    // section's own `activeStyle` field (see `section.jsx`'s `value?.activeStyle` →
    // `graph_new/index.jsx`'s `getComponentTheme(contextTheme, 'avlGraph', activeStyle)`),
    // set ONLY by the two places that mint a brand-new Report-page graph section
    // (`report_build.mjs`'s `graphSectionData()` and `ReportRouteList/useAddGraphSection.js`).
    // Every other NPMRDS graph (Macro View, MAP-21 PM3, anything hand-authored elsewhere)
    // never sets `activeStyle`, so it stays on `"default"` above, untouched — this is
    // deliberately NOT the site-wide avlGraph default, because other NPMRDS graphs may
    // still want the old stacked title/legend look. Inherits every other key from
    // `"default"` (styles[0]) except the one below — NOT `headerWrapper`: GraphComponent.jsx
    // falls back to the normal standalone title render (using the default headerWrapper)
    // whenever there's no top-row legend to actually share a row with (legend hidden, or
    // positioned somewhere other than top/top-*), so the title is never silently dropped.
    name: "reportInlineTitle",
    titleInlineWithLegend: true,
  }],
};

const avlGraph = graph;

// ─────────────────────────────────────────────────────────────────────────────
// map
// ─────────────────────────────────────────────────────────────────────────────
// Shape follows ui/components/map/map.theme.js (legend / popup / hover objects
// consumed via useMapTheme + useMapLegendTheme by the Map section, mapeditor,
// and hover comps). Design source: freight-atlas-map.html legend card.
const map = {
  options: { activeStyle: 0 },
  styles: [{
    name: "transportny",
    zoomInIcon: "Plus",
    zoomOutIcon: "Minus",
    compassIcon: "NavigationArrow",
    mapStyleIcon: "MapLayers",
    homeIcon: "Home",
    loadingIcon: "Spinner",
    settingsIcon: "Settings",
    closeIcon: "XMark",
    legend: {
      panel: "p-4",
      panelInner: "relative w-72 min-h-10 max-h-[calc(100vh_-_111px)] overflow-auto rounded-[8px] border border-zinc-950/10 bg-white shadow-lg pointer-events-auto scrollbar-sm",
      // Opaque — the panel body scrolls under this sticky header (ticket #199 class).
      header: "h-9 px-3 flex items-center gap-2 border-b border-zinc-950/10 bg-slate-50 sticky top-0 z-10",
      headerTitle: `${F_DISP} font-medium text-[13px] text-[#2D3E4C] flex-1`,
      headerMeta: `${F_MONO} text-[9.5px] uppercase tracking-wider text-slate-500`,
      section: "",
      row: "px-3 pt-2.5 pb-2 border-b border-zinc-950/5 last:border-0",
      rowHover: "",
      rowActive: "bg-blue-500/5",
      titleRow: "group/title flex w-full items-center gap-2 mb-1.5",
      title: `flex-1 ${F_SANS} text-[12px] font-semibold text-[#0f1722] truncate`,
      columnTag: `${F_MONO} text-[9px] uppercase tracking-wider text-slate-400 shrink-0`,
      listRow: "flex w-full items-center",
      label: `flex h-5 flex-1 items-center truncate px-2 ${F_SANS} text-[11px] text-slate-600`,
      secondaryLabel: `${F_MONO} text-[9px] text-slate-500`,
      groupLabel: "truncate flex-1 font-medium text-slate-700",
      groupMetaLabel: "text-xs text-slate-500",
      symbolWrapper: "flex h-5 w-6 items-center",
      symbolFill: "h-2.5 w-3.5 rounded-sm",
      symbolCircle: "h-3 w-3 rounded-full border border-white shadow-sm",
      symbolLine: "h-1 w-4 rounded",
      rampTrack: "flex h-2 rounded overflow-hidden mb-1",
      rampTicks: `flex justify-between ${F_MONO} text-[9px] text-slate-500 tabular-nums`,
      horizontalPanel: "w-full max-h-[350px] overflow-x-auto scrollbar-sm",
      horizontalTrack: "flex w-full flex-1 p-2",
      loading: "flex w-full justify-center overflow-hidden pb-2",
      empty: "text-sm text-slate-500",
      infoIcon: "text-slate-400 group-hover/icon:text-[#1F3F8F]",
      infoButton: "size-5 shrink-0 inline-flex items-center justify-center rounded text-[#1F3F8F] hover:text-[#16307A] hover:bg-[#1F3F8F]/10 cursor-pointer",
      infoButtonFill: "fill-[#1F3F8F]",
      controlButton: "cursor-pointer transition-colors group-hover:fill-slate-500 group-hover:hover:fill-[#1F3F8F]",
      controlButtonActive: "fill-[#1F3F8F]",
      controlButtonInactive: "fill-slate-300",
      controlButtonReveal: "collapse group-hover:visible",
      selectorBox: "rounded-[6px] h-[36px] pl-0 flex w-full w-[216px] items-center border border-zinc-950/10 bg-white cursor-pointer hover:border-[#37576B]",
    },
    popup: {
      panel: "rounded-[8px] border border-zinc-950/10 bg-white shadow-lg",
      infoPanel: "flex w-64 flex-col gap-2 rounded-[8px] border border-zinc-950/10 bg-white px-3 py-3 shadow-lg",
      menuPanel: "divide-y divide-zinc-950/5 rounded-[8px] border border-zinc-950/10 bg-white shadow-lg",
      listPanel: "w-48 max-h-[250px] overflow-auto rounded-[8px] border border-zinc-950/10 bg-white p-2 shadow-lg",
      listItem: `group flex w-full items-center rounded-[4px] px-1 py-1 ${F_SANS} text-[13px] text-slate-700 hover:bg-[#1F3F8F]/10 hover:text-[#16307A]`,
      listItemText: "truncate flex items-center px-4 py-1 text-[13px]",
    },
    hover: {
      // DS treatment (patterns: .tny-card + .tny-active-bar): tint→white gradient
      // wash, amber active-rail on the left, Oswald-caps title like card headers.
      //
      // max-h-96 (24rem/384px), up from the `max-h-64` (256px) this inherited. The macro
      // view's popup grew from six rows to eight over ticket 2211480 (Length and AADT
      // joined Road/Direction/TMC/measure/County/Region), and each addition pushed it past
      // the cap - the worst kind of scrollbar, since nothing looks truncated but the last
      // field is out of sight.
      //
      // Measured in-page against these exact classes, not estimated: a row is 31px and the
      // panel's own chrome (title + p-3) is 50px, so height = 50 + 31n -> 6 rows 236px,
      // 7 rows 267px, 8 rows 298px. `max-h-80` (320px) would clear today's eight by 22px;
      // 384px is chosen instead because this cap is a guard against a pathological
      // hover-columns list covering the map, NOT a fit to the current row count - sizing it
      // to the row count is what made this need bumping twice in one sitting. It holds ten
      // rows and is still under 40% of a typical map canvas. `overflow-y-auto` (not the
      // core default's `-scroll`) means no scrollbar is drawn while the content fits.
      panel: "w-[300px] min-w-[300px] max-w-[300px] max-h-96 overflow-y-auto rounded-[8px] border border-zinc-950/10 border-l-[3px] border-l-[#FACC15] bg-[linear-gradient(180deg,#F7F8FA,#ffffff)] p-3 shadow-lg scrollbar-xs",
      title: `w-full border-b border-zinc-950/10 pb-1.5 mb-1 ${F_DISP} font-medium text-[13px] uppercase tracking-wide text-[#0f1722] truncate`,
      row: "flex border-b border-zinc-950/5 py-1 last:border-0",
      label: `flex-1 pl-1 ${F_MONO} text-[10px] uppercase tracking-wide text-slate-500 self-center`,
      value: `flex-1 pl-4 pr-1 text-right ${F_SANS} text-[12px] font-medium text-slate-800 tabular-nums`,
      removeButton: "rounded absolute inline-block top-0 bg-white text-slate-500 border border-zinc-950/10 shadow-sm cursor-pointer hover:text-[#1F3F8F]",
      pointer: "absolute w-6 h-6 rounded-bl rounded-tr bg-[#F7F8FA] border-r border-b border-zinc-950/10 top-0 left-0 z-10",
    },
  }],
};

// ─────────────────────────────────────────────────────────────────────────────
// icon
// ─────────────────────────────────────────────────────────────────────────────
const iconTheme = {
  iconWrapper: "",
  icon: "size-5",
};

// ─────────────────────────────────────────────────────────────────────────────
// attribution / filters
// ─────────────────────────────────────────────────────────────────────────────
const attribution = {
  wrapper: "w-full px-3 py-1.5 flex gap-2 text-[11px] text-slate-500 font-mono uppercase tracking-wide border-t border-zinc-950/5 bg-slate-50/40",
  label:   "",
  link:    "text-[#1F3F8F] hover:text-[#16307A]",
};

// filters — named filter DESIGNS (whole-filter styles). Each style bundles the
// wrapper + label + row layout + `placement` + `controlStyle` (the multiselect
// style its value control renders with). A Filter section picks one via
// display.filterStyle; ExternalFilters/RenderFilters resolve it with
// getComponentTheme(theme,'filters',style) and pass controlStyle → the control.
// Non-default styles inherit missing keys from styles[0] (panel).
const filters = {
  options: { activeStyle: 0 },
  styles: [
    { // 0 · panel — boxed multi-filter (default; label above, h-11 control)
      name: "panel",
      placement: "stacked",
      controlStyle: "default",
      filterLabel:                 "font-display uppercase text-[11px] tracking-wide text-slate-500 mb-1",
      loadingText:                 "text-[12px] text-slate-400",
      filterSettingsWrapperInline: "w-2/3",
      filterSettingsWrapperStacked:"w-full",
      labelWrapperInline:          "w-1/3 text-[12px]",
      labelWrapperStacked:         "w-full text-[12px]",
      conditionRowInline:          "w-full flex flex-row items-center gap-2",
      conditionRowStacked:         "w-full flex flex-col gap-1",
      conditionsGrid:              "grid",
      input:                       "w-full max-h-[150px] flex text-[12px] overflow-auto border border-zinc-950/10 rounded-[6px] bg-white p-2",
      settingPillsWrapper:         "flex flex-row flex-wrap gap-1",
      settingPill:                 "px-1.5 py-0.5 bg-[#EAAD43]/15 text-amber-800 hover:bg-[#EAAD43]/25 rounded-[4px] text-[11.5px]",
      settingLabel:                "text-slate-700 font-medium",
      filtersWrapper:              "w-full p-3 flex flex-col gap-2 rounded-[6px] bg-slate-50/60",
      toggleButton:                "hidden",
      toggleIcon:                  "hidden",
    },
    { // 1 · chip — compact inline; label sits INSIDE the bordered chip; borderless control
      name: "chip",
      placement: "inline",
      controlStyle: "filter_chip",
      filterLabel:                 "font-mono text-[10.5px] uppercase tracking-wider text-slate-500",
      filterSettingsWrapperInline: "min-w-0",
      labelWrapperInline:          "shrink-0 inline-flex items-center gap-1",
      conditionRowInline:          "inline-flex items-center gap-1.5 min-h-8 pl-2.5 pr-1.5 rounded-[6px] border border-zinc-950/10 hover:border-[#37576B] bg-white w-fit max-w-full transition-colors",
      filtersWrapper:              "w-full flex flex-wrap items-start gap-2",
    },
    { // 2 · labeled — stacked label above a compact control, no panel box
      name: "labeled",
      placement: "stacked",
      controlStyle: "compact",
      filterLabel:                 "font-mono text-[10.5px] uppercase tracking-wider text-slate-500 mb-1",
      filtersWrapper:              "w-full flex flex-col gap-2",
    },
    { // 3 · tone_bar — thin INLINE control on a tone band: white label BESIDE a
      // transparent bold value + caret ("Region: Statewide ▾"). Matches the TSMO
      // dashboard mockups (congestion/reliability/incidents/workzones). Pair with
      // the `tone_bar` LAYOUTGROUP band (thin h-12 flex) + controlStyle `tone_bar`.
      name: "tone_bar",
      placement: "inline",
      controlStyle: "tone_bar",
      filterLabel:                 "text-[12px] text-white/70 whitespace-nowrap",
      labelWrapperInline:          "shrink-0 inline-flex items-center",
      // flex-1 min-w-0: the value area takes ALL remaining width in the section cell.
      // The old `w-fit` sized the row from fit-content — but on a flex-WRAP control,
      // max-content is only the largest single child (the longest token), so the row
      // always came up short and the caret/× wrapped onto a second line even when the
      // cell had plenty of room ("the filter doesn't take up the room it's given").
      filterSettingsWrapperInline: "flex-1 min-w-0",
      conditionRowInline:          "flex items-center gap-2 w-full",
      // h-full + items-center → fill the (stretched) section cell and vertically center the control,
      // so the chips sit on the band's mid-line regardless of the tallest cell (e.g. a 2-line note).
      filtersWrapper:              "h-full w-full flex flex-wrap items-center gap-x-8 gap-y-2",
    },
    { // 4 · filter_panel — stacked white-box controls in a `filter_bar` band grid:
      // white label ABOVE a full-width multiselect_with_search control (chips with
      // × + clean dropdown search; `input` styles the keyword text box). For
      // filter-HEAVY explorer pages (incident_search). One control per Filter
      // section; the band's 12-col grid arranges them by section size.
      name: "filter_panel",
      placement: "stacked",
      controlStyle: "multiselect_with_search",
      filterLabel:                  "font-mono text-[10px] uppercase tracking-[0.16em] text-white/60 mb-1.5",
      labelWrapperStacked:          "w-full",
      conditionRowStacked:          "w-full flex flex-col gap-1",
      filterSettingsWrapperStacked: "w-full",
      filtersWrapper:               "w-full",
      input:                        "w-full h-10 px-3 flex items-center text-[13px] text-[#0F1722] placeholder:text-slate-400 border border-zinc-950/10 rounded-[6px] bg-white focus:outline-none focus:border-[#1F3F8F]",
    },
    { // 5 · filter_panel_light — filter_panel for LIGHT content bands (control-room
      // tickets): same stacked white-box controls, slate label instead of white
      // (filter_panel's white/60 label was tuned for the dark `filter_bar` band and
      // disappears on the gray content band). Keys restated — named styles inherit
      // from styles[0], not from filter_panel.
      name: "filter_panel_light",
      placement: "stacked",
      controlStyle: "multiselect_with_search",
      filterLabel:                  "font-mono text-[10px] uppercase tracking-[0.16em] text-slate-400 mb-1.5",
      labelWrapperStacked:          "w-full",
      conditionRowStacked:          "w-full flex flex-col gap-1",
      filterSettingsWrapperStacked: "w-full",
      filtersWrapper:               "w-full",
      input:                        "w-full h-10 px-3 flex items-center text-[13px] text-[#0F1722] placeholder:text-slate-400 border border-zinc-950/10 rounded-[6px] bg-white focus:outline-none focus:border-[#1F3F8F]",
    },
    { // 6 · header_search — a page CONTROLS ROW search box (npmrds-reports-list.html "the
      // search control"): the mockup draws ONE plain h-10 bordered box with the guidance copy
      // AS THE PLACEHOLDER (`<input placeholder="Search by name or description…">`), not a
      // separate label row — this style hides the label wrapper the other styles show above/
      // beside the control (the leaf's own `filter.placeholder`, RenderFilterValueSelector.jsx,
      // carries the copy instead) and fills+centers so the control lands on the row's mid-line beside
      // its h-10 neighbors (view toggle / New report / New route) instead of pinned to the
      // section's top — same `h-full` + flex-centering trick as `tone_bar` above, just on the
      // vertical (flex-col) axis since this band is white, not a `tone_bar`'s horizontal band.
      // NOTE: does NOT touch `input:` — the actual `<input>` box for a 'like' leaf is styled by
      // the top-level `input` theme (Input.jsx → theme.input, a flat h-11 map here, not h-10 like
      // this row's other controls), not this key — `theme.filters.input` is dropped unused by
      // TextEdit (columnTypes/text.jsx destructures `className` but never applies it). Left as a
      // known, minor (4px) residual rather than restructuring the shared `input` theme.
      //
      // `filterRowWrapper: ""` — this section's config is authored in the v1 `columns[].filters[]`
      // shape (full-text-search-filter.md's recipe), which routes through
      // `RenderFilterValueSelector.jsx`, NOT `ExternalFilters.jsx`/`ConditionValueInput.jsx` (this
      // page's `filters.groups` tree is empty, so `ExternalFilters` renders null). That component
      // wraps every row in `theme.filters.filterRowWrapper` (default `p-1 relative text-xs`,
      // +8px). FOUND LIVE, 2026-09-04: this override was initially a no-op —
      // `RenderFilterValueSelector.jsx` re-resolved its OWN `theme` with no style selector
      // (`getComponentTheme(themeFromContext,'filters')`, dropping every key of this named style
      // except `controlStyle`, which `RenderFilters.jsx` threads separately) — FIXED at the
      // source (`RenderFilterValueSelector.jsx`/`RenderFilters.jsx`, same session): `RenderFilters`
      // now passes its own already-selector-resolved `theme` down as a prop instead of the child
      // re-deriving one. This key now actually reaches the rendered row.
      name: "header_search",
      labelWrapperStacked: "hidden",
      filtersWrapper: "h-full w-full flex flex-col justify-center",
      filterRowWrapper: "",
    },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────
// pages.* — pattern-level chrome
// ─────────────────────────────────────────────────────────────────────────────
const pages = {
  section: {
    options: { activeStyle: 0 },
    styles: [{
      name: "default",
      wrapper:       "",
      wrapperHidden: "hidden",
      topBar:        "flex w-full",
      topBarSpacer:  "flex-1",
      menuPosition:  "absolute top-2 right-2 items-center",
      editIcon:      "hover:text-[#1F3F8F] size-5",
      contentWrapper:"h-full",
      // Layout only, no background — the gray "head-band" seen in the design
      // audit screenshots turned out to belong to a separate, sibling Card
      // section's own "title_bar" style (see avl-graph-quick-controls.md's
      // "Open visual question" note), not this row, so there's nothing to
      // visually match here.
      // `pt-2` is not symmetry for its own sake: a titleless graph section (the common
      // report-card shape — the title Card stacks above, so `showHeader` is false) renders
      // this row as the FIRST thing inside the card, so with no top padding the pills sat
      // flush on the card's own top border.
      //
      // `empty:hidden` is what keeps that padding out of VIEW mode. section.jsx gates this
      // wrapper on `headerExtensions.length`, which is not a render signal — an extension
      // builder returns a node whose component may render null, and Quick Controls do exactly
      // that outside page-edit mode (`QuickControlsRow`'s `editPageMode` check). So in view
      // mode the div is emitted with zero children, and its padding became visible dead space
      // at the top of every graph card the moment `pt-2` was added. React renders nothing for
      // a null child, so the div genuinely matches `:empty` and CSS can collapse it — no
      // library change, and no way for a row that DOES render to be hidden by accident.
      headerExtensionsRow: "empty:hidden px-3 pt-2 pb-2",
    },
    {
      // ── Report graph card (2026-09-11) ────────────────────────────────────
      // The graph-card contract's clause 1, drawn in npmrds-report.html:677-686:
      // "Header h-10, one line: title · measure chip · quick-control pills right ·
      // kebab last. No separate section title above the card — the header IS the
      // title." Selected per-section by `value.activeStyle: "reportCard"`, stamped
      // only by the paths that mint a report graph section (report_build.mjs,
      // useAddGraphSection.js, the converter). NOT site-wide on purpose: npmrds_docs
      // has 133 titled sections and `status` 26, and a documentation page has no
      // business wearing a bordered card band.
      //
      // Every other key is inherited from styles[0] (getComponentTheme merges the
      // default style under a named one), so this block is only the delta.
      //
      // An un-regenerated report section carries `activeStyle: "reportInlineTitle"`,
      // which matches no style here and therefore resolves to styles[0] — the old
      // look, unchanged, with no guard needed. That is the whole no-backfill story.
      name: "reportCard",
      // One 40px row. `pr-10` is not decoration: the section's Settings kebab is
      // absolutely positioned at the wrapper's top-right (`menuPosition`, top-2/right-2)
      // and would otherwise sit on top of whatever ends the row.
      // `group/sechdr` is a CSS hook with no visual effect (NAMED, so it cannot be picked up
      // by a bare `group-*` variant anywhere inside): it lets `headerKicker` below see whether
      // the Quick Controls actually rendered.
      //
      // `pr-4`, not the `pr-10` this carried before. That 40px was reserving room for the
      // section's Settings kebab (`menuPosition`, absolutely positioned top-right) — but
      // measured live, that button occupies x=1532..1560 against a card whose right edge is
      // 1555, i.e. 23px of the card, and it renders at all only on hover in page-edit mode.
      // So the band was paying 40px permanently, in BOTH modes, for an overlay that is absent
      // in view mode entirely. The clearance moved to `headerExtensionsInlineRow` below, which
      // is the only thing ever under the kebab, leaving this row symmetric (16px/16px).
      headerRow:       "group/sechdr flex w-full items-center gap-3 h-10 pl-4 pr-4 border-b border-zinc-950/10",
      // Drops styles[0]'s `uppercase` and its `pb-2`: the contract renders this title
      // sentence-case, and vertical rhythm is the row's fixed height now.
      headerInner:     "flex-1 min-w-0 flex flex-row items-center gap-3",
      headerTitleWrap: "flex-1 min-w-0",
      // Deliberately NOT the `cardTitleSM` text token, which is the same 15px face but
      // UPPERCASE — see the contract: "rendered sentence-case".
      //
      // The leading is load-bearing, not taste: `truncate` brings `overflow: hidden`, so a line
      // box shorter than the font's full ink height CLIPS descenders. At `leading-none` the box
      // was exactly 15px against 18px of Oswald ink, and every g/p/y on every card lost its tail
      // (measured: clientHeight 15, scrollHeight 18). The row is `items-center`, so a taller line
      // box stays vertically centred — there was never anything to gain by tightening it.
      headerTitle:     `${F_DISP} font-medium text-[15px] leading-[1.4] tracking-tight ${INK} truncate`,
      // The right-hand meta line, fed by the section's `description`. Quiet on purpose:
      // it is a caption for the card, not a second title. Amber is reserved for band
      // heads (a `kicker` paragraph naming a GROUP of graphs) — a `// NN` on every card
      // would stop meaning anything.
      //
      // This slot is shared with the Quick Controls, which render only in page-edit mode, and a
      // card cannot hold the title, the meta line and four pills at once. It used to yield by
      // BREAKPOINT (`hidden xl:block`) — a proxy for "edit mode is probably crowding me", which
      // got it wrong in both directions: on a wide screen the caption and the pills both showed
      // (the crowding this was meant to prevent), and in view mode, where nothing competes at
      // all, the caption vanished below 1280px for no reason.
      //
      // It now yields to the actual condition. `headerExtensionsInlineRow` below is emitted in
      // both modes but is EMPTY in view mode (an extension builder returns a node whose
      // component renders null — Quick Controls do exactly that outside page-edit mode), so
      // `:has(.dms-qc-row > *)` is true precisely when the pills really drew something.
      headerKicker:    "shrink-0 font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400 group-has-[.dms-qc-row>*]/sechdr:hidden",
      // `empty:hidden`: this div renders whether or not the section has tags or help text, and
      // an empty flex item still consumes `headerInner`'s `gap-3` — 12px of phantom inset that
      // pushed the kicker away from the card's right edge on every card that has neither.
      headerActions:   "flex items-center shrink-0 empty:hidden",
      // Quick Controls move INTO the row (they render only in page-edit mode, see
      // QuickControls/index.jsx's `editPageMode` gate, so in view mode this slot is the
      // kicker's alone and nothing competes).
      headerExtensionsInline: true,
      // `dms-qc-row` is the marker `headerKicker` keys off; `empty:hidden` stops this row from
      // eating a `gap-3` in view mode, where it renders with no children. `pr-3` is the Settings
      // kebab clearance that used to live on `headerRow` — it belongs here because these pills
      // are the only thing ever positioned under that button (measured: the button starts 23px
      // inside the card, the last pill now ends 28px inside, so they no longer overlap).
      headerExtensionsInlineRow: "dms-qc-row shrink-0 flex items-center justify-end gap-1.5 pr-3 empty:hidden",
    }],
  },

  // The sticky in-page-nav rail (the mockup's "on this page" <aside>). A distinct
  // layout region rendered as the content LayoutGroup's outerChildren, themed
  // entirely here. sectionGroup.jsx reads it via getComponentTheme(theme,
  // 'pages.sectionGroup', group.theme) so a band's own theme name selects the style;
  // InPageNav.jsx reads the same key with no selector (always styles[0]) but only
  // ever renders when a band has navLabel'd sections, so this doesn't matter for a
  // 'flush' rail band, which has none. Rail = a nav card + any sidebar-group sections
  // stacked below.
  // options.activeStyle + styles[] follows the standard getComponentTheme convention
  // (see @availabs/dms/CLAUDE.md). sectionGroup.jsx passes the band's own `group.theme`
  // as the selector — a band opts into "flush" by setting its theme name to 'flush';
  // every other band's group.theme (undefined, 'default', 'content', ...) falls through
  // to styles[0], so this is additive and doesn't touch any existing page's rendering.
  sectionGroup: {
    options: { activeStyle: 0 },
    styles: [
      {
        name: "default",
        // content ↔ rail row (inside the band's max-w-[1480px] content container).
        // items-stretch keeps the rail column full-height so its inner sticky pins.
        // min-h-screen: the band fills at least the viewport so a short results column
        // doesn't leave the sidebar rail floating in a short area; the rail's own
        // overflow-y-auto (sideNavContainer2) still scrolls only when its content
        // genuinely exceeds the viewport. min-height is BC-safe — tall bands are unaffected.
        contentRow: "flex flex-row gap-10 items-stretch min-h-screen",
        contentCol: "flex-1 min-w-0",
        sideNavContainer1: "w-[302px] shrink-0 hidden xl:block",
        sideNavContainer2: "sticky top-[60px] h-[calc(100vh_-_68px)] overflow-y-auto pr-2",
        sideNavContainer3: "flex flex-col gap-4",
        // "On this page" nav card
        navWrapper:    "rounded-[8px] border border-zinc-950/10 bg-white p-4",
        navLabelText:  "On this page",
        navLabel:      "font-mono uppercase text-[10px] tracking-[0.16em] text-slate-500 mb-3",
        navList:       "flex flex-col gap-0.5",
        navItem:       "block w-full text-left font-proxima text-[13px] text-slate-600 hover:text-[#0F2D4D] py-1.5 pl-3 border-l-2 border-transparent transition-colors cursor-pointer",
        navItemActive: "block w-full text-left font-proxima text-[13px] text-[#0F2D4D] font-medium py-1.5 pl-3 border-l-2 border-[#EAAD43] bg-slate-50/60 transition-colors cursor-pointer",
      },
      {
        // npmrds-report.html's rail: fixed 340px flex sibling of the content column,
        // no padding (hugs the content area's left edge — the content column supplies
        // the inset, not this container), sticky top-0 h-svh (exact tab height — safe
        // only because this page carries no sticky chrome above the rail, e.g. no
        // breadcrumb band; a page that keeps one needs its own top-offset variant).
        // contentRow drops to gap-0 to match (no gap between rail and content column).
        name: "flush",
        contentRow: "flex flex-row gap-0 items-stretch min-h-screen",
        // The band no longer supplies an inset (layoutGroup styles[1] 'flush' has no
        // pl-12/pr-8), so the content column carries its own px-8 py-8 here, exactly
        // per the mockup's content-column div. The rail stays flush at x=0 — only
        // the content side gets the inset.
        contentCol: "flex-1 min-w-0 px-8 py-8",
        sideNavContainer1: "w-[340px] shrink-0 hidden xl:block bg-white border-r border-zinc-950/10",
        sideNavContainer2: "sticky top-0 h-svh overflow-hidden",
        sideNavContainer3: "flex flex-col h-full",
      },
    ],
  },

  sectionArray: {
    options: { activeStyle: 0 },
    styles: [{
      name: "default",
      _replace: ["sizes"],

      // ── Grid container ──
      wrapper:        "relative",
      gridOverlay:    "absolute inset-0 pointer-events-none",
      // Compound-card model: the band grid is gap-0; spacing is per-section PADDING
      // (no margins — they fight grid/flex). The section wrapper's padding is the
      // gutter; removing it on a shared edge lets a section sit flush with a neighbor.
      container:      "w-full grid grid-cols-12 gap-0",
      gridSize:       12,
      defaultSize:    "12",
      sectionPadding: "p-3",        // fallback gutter (un-migrated path)
      defaultPaddingStep: "3",      // per-side gutter default → 24px between sections
      layouts: {
        centered:  "max-w-[1480px] mr-auto",
        fullwidth: "",
      },

      // ── Section wrappers ──
      // The `group` class is LOAD-BEARING: every group-hover:* utility
      // on overlays + the add-section button below depends on it. The
      // codebase default ships `relative group` and we keep that.
      //
      // `hover:bg-…` here gives the section a subtle blue wash on
      // hover that sits UNDER content (since the wrapper paints first,
      // then children paint on top). This is the right place for the
      // hover tint because sectionEditWrapper is applied to every
      // section regardless of its `border` setting — `border.full` is
      // only applied when v.border === 'full', so putting the hover
      // tint there would silently no-op on the (default) 'none'
      // sections.
      sectionEditWrapper: "relative group hover:bg-[#1F3F8F]/6 transition-colors rounded-[8px]",
      sectionViewWrapper: "relative group",

      // ── Edit-mode overlays ──
      // These three are sibling divs INSIDE sectionEditWrapper and need
      // `absolute inset-0` to render as full-bleed overlays. Without
      // absolute positioning the div has zero size and the styling
      // never paints anywhere. (Previous v2 used `outline …` here,
      // which is why hover/highlight didn't appear.)
      //   • sectionEditHover  — visible only on group-hover (transparent
      //     border until parent is hovered, then brand amber).
      //   • sectionEditing    — always visible on the section currently
      //     being edited.
      //   • sectionHighlight  — always visible on URL-hash deeplink
      //     (clicked TOC link → section flashes amber).
      // Edit/hover/highlight overlays — outline only, no bg tint.
      // The bg tint lives on `border.full` below (via group-hover for
      // hover, and the wrapper's own classes can't differentiate
      // editing vs highlight without JS, so those states rely on the
      // outline alone to differentiate). Overlay still sits on top
      // (z-10) but it's transparent except for the dashed line at
      // the edge — content paints undisturbed.
      sectionEditHover: "absolute inset-0 outline-1 outline-dashed outline-transparent group-hover:outline-[#1F3F8F]/70 pointer-events-none z-10 rounded-[8px] transition-colors",
      sectionEditing:   "absolute inset-0 outline-1 outline-dashed outline-[#1F3F8F] pointer-events-none z-10 rounded-[8px]",
      sectionHighlight: "absolute inset-0 outline-1 outline-dashed outline-[#EAAD43] pointer-events-none z-10 rounded-[8px]",

      // ── Add-section button ──
      // Sits ABOVE each section (`absolute -top-5`), hidden until the
      // parent's group-hover fires. The icon→text expansion uses a
      // nested `group/icon` so the "+" pill grows into an "Add" label
      // when the user hovers the pill itself (a small but nice tell).
      // The Icon name "Plus" is hardcoded in the JSX — `addSectionIcon`
      // is the class string on that <Icon>, NOT a name string.
      addSectionButton:      "cursor-pointer flex items-center w-full -ml-4 my-2 hidden group-hover:flex absolute -top-5 z-20",
      spacer:                "flex-1",
      addSectionIconWrapper: "flex items-center group/icon cursor-pointer",
      addSectionIcon:        "size-6 p-1.5 text-white bg-[#1F3F8F] rounded-full group-hover/icon:hidden",
      addSectionTextWrapper: "hidden group-hover/icon:flex items-center",
      addSectionText:        "px-2.5 py-1 text-white text-[12px] font-display uppercase tracking-wide bg-[#1F3F8F] rounded-full",

      // ── Grid view (overlay mode) ──
      gridviewGrid: "z-0 bg-slate-50 h-full",
      gridviewItem: "border-x bg-white border-slate-100/75 border-dashed h-full p-[6px]",
      defaultOffset: 16,

      // ── Sizes (12-col, _replace'd above) ──
      sizes: {
        "1":  { className: "col-span-12 md:col-span-1",  iconSize: 8.3 },
        "2":  { className: "col-span-12 md:col-span-2",  iconSize: 16.7 },
        "3":  { className: "col-span-12 md:col-span-3",  iconSize: 25 },
        "4":  { className: "col-span-12 md:col-span-4",  iconSize: 33.3 },
        "5":  { className: "col-span-12 md:col-span-5",  iconSize: 41.7 },
        "6":  { className: "col-span-12 md:col-span-6",  iconSize: 50 },
        "7":  { className: "col-span-12 md:col-span-7",  iconSize: 58.3 },
        "8":  { className: "col-span-12 md:col-span-8",  iconSize: 66.7 },
        "9":  { className: "col-span-12 md:col-span-9",  iconSize: 75 },
        "10": { className: "col-span-12 md:col-span-10", iconSize: 83.3 },
        "11": { className: "col-span-12 md:col-span-11", iconSize: 91.7 },
        "12": { className: "col-span-12 md:col-span-12", iconSize: 100 },
      },

      // ── Rowspans ──
      // Codebase reads `theme?.rowspans?.["1"]?.className` — must be
      // {className} objects, NOT flat strings. Previous v2 shipped
      // flat strings which silently broke row spans.
      rowspans: {
        "1": { className: "" },
        "2": { className: "md:row-span-2" },
        "3": { className: "md:row-span-3" },
        "4": { className: "md:row-span-4" },
        "5": { className: "md:row-span-5" },
        "6": { className: "md:row-span-6" },
        "7": { className: "md:row-span-7" },
        "8": { className: "md:row-span-8" },
      },

      // ── Section borders (per-section frame variants) ──
      // Applied only when `v.border` is set on a section (default is
      // 'none'). The hover tint is on sectionEditWrapper above, not
      // here, so it fires for every section regardless of border.
      border: {
        none:       "",
        full:       "rounded-[8px] border border-zinc-950/10 bg-white shadow-sm",
        openLeft:   "rounded-r-[8px] border border-zinc-950/10 border-l-transparent bg-white shadow-sm",
        openRight:  "rounded-l-[8px] border border-zinc-950/10 border-r-transparent bg-white shadow-sm",
        openTop:    "rounded-b-[8px] border border-zinc-950/10 border-t-transparent bg-white shadow-sm",
        openBottom: "rounded-t-[8px] border border-zinc-950/10 border-b-transparent bg-white shadow-sm",
        borderX:    "border border-zinc-950/10 border-y-transparent",
      },
      // ── Compound-card per-edge controls (the author tools; literal classes so
      // Tailwind generates them). Border line = the brand hairline; radius = 8px. ──
      borderSides: {
        top:    "border-t border-zinc-950/10",
        right:  "border-r border-zinc-950/10",
        bottom: "border-b border-zinc-950/10",
        left:   "border-l border-zinc-950/10",
      },
      radiusCorners: {
        tl: "rounded-tl-[8px]", tr: "rounded-tr-[8px]", bl: "rounded-bl-[8px]", br: "rounded-br-[8px]",
      },
      // Inner-card background options (per-side border carries no bg of its own).
      backgrounds: {
        none: "", white: "bg-white", tint: "bg-slate-50/60",
      },
      // Drop-shadow options for the inner card box (report-page redesign Gap 03 —
      // the granular per-side border/radius/bg path had no shadow knob at all;
      // the old report tool's cards read as one unified box partly because of a
      // visible shadow). `none` preserves today's default (unset → no shadow).
      shadows: {
        none: "", sm: "shadow-sm", md: "shadow-md",
      },
      // Curated gutter steps (fewer = wider, more usable buttons): flush / tight /
      // default(3) / comfortable / loose / wide.
      paddings: {
        top:    { "0":"pt-0","2":"pt-2","3":"pt-3","4":"pt-4","6":"pt-6","8":"pt-8" },
        right:  { "0":"pr-0","2":"pr-2","3":"pr-3","4":"pr-4","6":"pr-6","8":"pr-8" },
        bottom: { "0":"pb-0","2":"pb-2","3":"pb-3","4":"pb-4","6":"pb-6","8":"pb-8" },
        left:   { "0":"pl-0","2":"pl-2","3":"pl-3","4":"pl-4","6":"pl-6","8":"pl-8" },
      },
    }],
  },

  sectionGroupsPane: {
    wrapper:        "w-72 bg-white border-l border-zinc-950/10 p-4 overflow-y-auto",
    title:          "font-display uppercase text-[12.5px] tracking-wide text-slate-700 mb-3",
    groupRow:       "flex items-center gap-2 px-2 py-1.5 rounded-[4px] hover:bg-slate-50 cursor-pointer text-[13px] text-slate-700",
    groupRowActive: "flex items-center gap-2 px-2 py-1.5 rounded-[4px] bg-[#1F3F8F]/10 text-[#0F2D4D] cursor-pointer text-[13px] font-medium",
  },

  searchButton: {
    options: { activeStyle: 0 },
    styles: [{
      name: "default",
      button:      "w-full h-9 px-3 rounded-full bg-[#1a2029] border border-[#2a3545] hover:border-[#3a4555] flex items-center gap-2 text-slate-400 hover:text-slate-300 cursor-pointer",
      buttonText:  "font-proxima text-[13px] flex-1 text-left",
      iconWrapper: "size-4",
      icon:        "Search",
    }],
  },

  searchPallet: {
    options: { activeStyle: 0 },
    styles: [{
      name: "default",
      backdrop:          "fixed inset-0 bg-black/60",
      dialogContainer:   "fixed inset-0 z-50 w-screen overflow-y-auto p-6 sm:p-20 flex items-start justify-center",
      dialogPanel:       "relative w-full max-w-2xl flex flex-col gap-2 rounded-[12px] bg-[#1a2029] border border-[#3a4555] p-4 shadow-2xl",
      inputWrapper:      "flex items-center gap-2 px-4 h-12 bg-[#12181F] rounded-[8px] border border-[#2a3545]",
      input:             "flex-1 bg-transparent text-white text-[14px] focus:outline-none placeholder:text-slate-500",
      searchIcon:        "Search",
      searchIconClass:   "text-slate-400 size-5",
      resultsWrapper:    "bg-[#12181F] rounded-[8px] divide-y divide-[#2a3545] max-h-[400px] overflow-y-auto",
      pageResultWrapper: "flex items-center gap-2 px-4 py-3 hover:bg-[#1e2530] cursor-pointer",
      pageTitle:         "font-display uppercase text-[14px] text-slate-200",
      sectionTitle:      "font-proxima text-[13px] text-slate-400",
    }],
  },

  complexFilters: {
    wrapper:     "rounded-[8px] border border-zinc-950/10 bg-slate-50/60 p-3",
    headerRow:   "flex items-center gap-2 mb-2",
    headerLabel: "font-display uppercase text-[11px] tracking-wide text-slate-600",
    addButton:   "ml-auto text-[12px] text-[#1F3F8F] hover:text-[#16307A] cursor-pointer",
    filterRow:   "flex items-center gap-2 px-2 py-1.5 bg-white rounded-[4px] border border-zinc-950/5 text-[13px] text-slate-700",
    operator:    "font-mono text-[11px] uppercase tracking-wide text-slate-500 px-2",
  },

  attribution: { ...attribution },

  pageTree: {
    wrapper:    "flex flex-col text-[13px] font-proxima",
    item:       "flex items-center gap-2 px-2 py-1 hover:bg-slate-50 cursor-pointer text-slate-700",
    itemActive: "flex items-center gap-2 px-2 py-1 bg-[#1F3F8F]/10 text-[#0F2D4D] font-medium cursor-pointer",
    handle:     "text-slate-300 hover:text-slate-500 cursor-grab",
  },

  // userMenu — reverted to v1 (transportny-responsive). The v1 block
  // has full `@container` + `@[120px]:` responsive behavior tuned for
  // both the compact (64px) and full (256px) sidenav widths — collapses
  // the email/group block when narrow and expands it when wide. The v2
  // design system version was a simpler always-shown card.
  userMenu: {
    options: { activeStyle: 0 },
    styles: [{
      name: "transportny-responsive",
      userMenuContainer: "@container flex flex-1 flex-row w-full items-center justify-center @[120px]:justify-start rounded-lg bg-transparent @[120px]:bg-[#1a2029] @[120px]:mx-2 @[120px]:mb-2 p-1 @[120px]:p-2",
      avatarWrapper:     "flex justify-center items-center",
      avatar:            "size-10 border-2 border-[#3a4555] rounded-full flex items-center justify-center bg-[#2a3545] hover:bg-[#3a4555] cursor-pointer",
      avatarIcon:        "size-5 @[120px]:size-6 fill-slate-400",
      infoWrapper:       "hidden @[120px]:flex flex-col flex-1 px-2",
      emailText:         "text-xs font-normal text-slate-400 tracking-tight text-left truncate",
      groupText:         "text-sm font-medium text-white tracking-wide text-left",
      editControlWrapper:"flex justify-center items-center mt-2 @[120px]:mt-0",
      iconWrapper:       "size-10 @[120px]:size-8 flex items-center justify-center rounded-full @[120px]:rounded-md hover:bg-[#2a3545] cursor-pointer",
      icon:              "text-slate-400 hover:text-white size-5",
      viewIcon:          "ViewPage",
      editIcon:          "EditPage",
      loginWrapper:      "flex items-center transition-all cursor-pointer border-l-[3px] border-transparent text-slate-300 hover:text-white hover:bg-[#1e2530] justify-center py-3 @[120px]:justify-start @[120px]:px-4 @[120px]:py-2.5 @[120px]:gap-3",
      loginLink:         "",
      loginIconWrapper:  "",
      loginIcon:         "size-6 @[120px]:size-5 flex-shrink-0 text-slate-400",
      loginText:         "hidden @[120px]:inline font-['Proxima_Nova'] font-[400] text-[15px]",
      authContainer:     "@container w-full",
      authWrapper:       "flex flex-col-reverse @[120px]:flex-row p-1 @[120px]:p-2 items-center gap-2",
      userMenuWrapper:   "flex flex-col @[120px]:flex-row items-center @[120px]:flex-1 w-full",
    }],
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// datasets.*
// ─────────────────────────────────────────────────────────────────────────────
const datasets = {
  breadcrumbs: {
    nav:       "w-full bg-white border-b border-zinc-950/10",
    ol:        "mr-auto w-full max-w-[1480px] pl-12 pr-8 h-11 flex items-center font-mono text-[10.5px] uppercase tracking-[0.18em]",
    li:        "flex items-center",
    separator: "px-2 text-slate-300",
    homeLink:  "inline-flex items-center gap-1.5 text-slate-500 hover:text-[#0f1722]",
    homeIcon:  "size-4 relative -top-[2px] text-[#37576B]",
    homeLabel: "",
    link:      "text-slate-500 hover:text-[#0f1722]",
    current:   "text-[#0f1722]",
  },
  datasetsList: {
    categorySwatches: ["#1F3F8F", "#B45309", "#37576B", "#047857", "#0F2D4D", "#7C3AED", "#0E7490", "#9D174D"],
    pageWrapper:    "w-full",
    iconMd:         "size-5 text-slate-500",
    header:         "w-full bg-white border-b border-zinc-950/10 pl-12 pr-8 py-4 flex flex-col gap-2",
    count:          "font-mono text-[10.5px] uppercase tracking-[0.18em] text-slate-500",
    toolbar:        "flex flex-row items-center gap-2",
    toolbarSearch:  "flex-1 min-w-[240px]",
    viewSwitcher:   "inline-flex items-center gap-0.5 rounded-[8px] border border-zinc-950/10 bg-white p-1",
    viewBtnIcon:    "size-4",
    newBtn:         "inline-flex items-center text-slate-500 hover:text-[#1F3F8F]",
    body:           "flex flex-row gap-6 bg-[#ECEEF2] pl-12 pr-8 pt-6 pb-12",
    sidebar:        "w-60 shrink-0 rounded-[8px] border border-zinc-950/10 bg-white shadow-sm p-4 sticky top-4 self-start flex flex-col gap-0.5 max-h-[calc(100svh-7rem)] overflow-y-auto",
    sidebarItem:        "flex items-center gap-2 px-2 py-1.5 rounded-[6px] text-slate-700 font-proxima text-[13px] hover:bg-slate-50",
    sidebarItemActive:  "flex items-center gap-2 px-2 py-1.5 rounded-[6px] bg-[#1F3F8F]/10 text-[#1F3F8F] font-proxima text-[13px] font-semibold",
    sidebarItemText:    "flex-1 min-w-0 truncate flex items-center gap-2",
    sidebarDot:         "size-2 rounded-full shrink-0",
    sidebarBadge:       "ml-auto shrink-0 font-mono text-[11px] tabular-nums text-slate-400",
    sidebarSubItem:       "flex items-center pl-7 pr-2 py-1.5 rounded-[6px] text-slate-600 font-proxima text-[12.5px] hover:bg-slate-50",
    sidebarSubItemActive: "flex items-center pl-7 pr-2 py-1.5 rounded-[6px] bg-[#1F3F8F]/10 text-[#1F3F8F] font-proxima text-[12.5px] font-semibold",
    sourceGrid:     "flex-1 grid grid-cols-1 md:grid-cols-2 gap-3 content-start",
    sourceStack:    "flex-1 flex flex-col gap-3",
    card:           "group relative flex flex-col rounded-[8px] border border-zinc-950/10 bg-white shadow-sm p-5 hover:border-[#37576B] transition-colors",
    cardFull:       "group relative flex items-start gap-4 rounded-[8px] border border-zinc-950/10 bg-white shadow-sm p-5 hover:border-[#37576B] transition-colors",
    cardFullMain:   "flex-1 min-w-0",
    cardBadges:     "flex items-center flex-wrap gap-2 mb-2",
    typeBadge:      "inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] border border-zinc-950/10 bg-slate-50 font-mono text-[10px] uppercase tracking-wider text-slate-600",
    typeBadgeIcon:  "size-3",
    categoryPill:   "inline-flex items-center gap-1.5 px-2.5 h-6 rounded-[4px] bg-[var(--cat)] text-white font-display uppercase text-[11px] tracking-wide",
    categoryDot:    "hidden",
    subCategoryPill:"inline-flex items-center px-2 h-6 rounded-[4px] bg-slate-100 text-slate-600 font-proxima text-[11px] hover:bg-slate-200",
    cardTitle:      "block font-display font-medium text-[18px] leading-[1.25] text-[#0f1722] hover:text-[#1F3F8F]",
    cardDescription:"mt-2 font-proxima text-[12.5px] text-slate-600 leading-[1.55] line-clamp-2",
    cardView:       "shrink-0 mt-3 font-mono text-[10px] uppercase tracking-wider text-[#1F3F8F]",
    tableWrap:      "flex-1 rounded-[8px] border border-zinc-950/10 bg-white shadow-sm overflow-hidden self-start",
    tableStyle:     "list",   // the theme's own `table` 'list' style
    tdName:         "font-proxima font-medium text-[#0f1722] hover:text-[#1F3F8F]",
    descCell:       "font-proxima text-[12.5px] text-slate-500 truncate",
    tableCatWrap:   "flex flex-wrap items-center gap-x-3 gap-y-1",
    tableCatItem:   "inline-flex items-center gap-1.5 font-proxima text-[12.5px] text-slate-700 hover:text-[#1F3F8F]",
    tableCatDot:    "size-2 rounded-full",
  },
  sourcePage: {
    pageWrapper:   "w-full min-w-0 flex flex-col flex-1",
    // full-bleed gray content band — flex-1 fills to the page bottom; min-w-0 so a wide child
    // (Table) scrolls within itself rather than widening the page
    body:          "w-full min-w-0 bg-[#ECEEF2] flex-1 flex flex-col",
    // full-bleed white band; its bottom hairline is the tab-underline track
    header:        "w-full bg-white border-b border-zinc-950/10",
    headerInner:   "mr-auto w-full max-w-[1480px] pl-12 pr-8 pt-4 flex items-center justify-between gap-6",
    title:         "min-w-0 font-display font-semibold text-[26px] leading-none tracking-tight uppercase text-[#0F1722] truncate",
    headerRight:   "flex items-center gap-2 shrink-0",
    versionLabel:  "font-mono text-[10.5px] uppercase tracking-wider text-slate-500",
    versionSelectWrap: "w-48",
    tabBarWrap:    "mr-auto w-full max-w-[1480px] pl-12 pr-8 mt-3 border-b border-zinc-950/10 -mb-px",
    tabNav:        "flex items-end gap-1",
    tab:           "px-4 h-10 inline-flex items-center font-display uppercase text-[13px] tracking-wide border-b-[3px] -mb-px transition-colors",
    tabActive:     "border-[#FACC15] text-[#0f1722]",
    tabInactive:   "border-transparent text-slate-600 hover:text-[#0f1722]",
    loading:       "px-12 py-8 font-proxima text-slate-400",
  },
  sourceOverview: {
    // grid is the aligned inner container (matches breadcrumb/header max-w-[1480px] pl-12);
    // the gray band + bottom-fill live on the SourcePage `body` band.
    grid:        "mr-auto w-full max-w-[1480px] pl-12 pr-8 py-12 grid grid-cols-12 gap-6",
    mainCol:     "col-span-12 lg:col-span-8 space-y-6",
    sideCol:     "col-span-12 lg:col-span-4 space-y-6",

    eyebrow:   "font-mono text-[10px] uppercase tracking-[0.18em] text-slate-500 mb-2",
    editBtnWrap: "absolute top-4 right-4",
    editIcon:  "size-3.5",
    adminPill: "ml-1.5 inline-flex items-center px-1.5 h-4 rounded-[3px] text-[8.5px] bg-[#0a0e13] text-white uppercase tracking-wide",

    descCard:  "relative rounded-[8px] border border-zinc-950/10 bg-white shadow-sm p-6",
    descProse: "font-proxima text-[14px] leading-[1.7] text-slate-700 space-y-3 max-w-[68ch]",

    colCard:        "rounded-[8px] border border-zinc-950/10 bg-white shadow-sm overflow-hidden",
    colHeader:      "h-11 px-4 flex items-center gap-2 border-b border-zinc-950/10 bg-slate-50/60",
    colHeaderTitle: "font-display font-medium text-[14px] text-[#2D3E4C] flex-1",
    colEditBtn:     "h-7 inline-flex items-center px-2.5 rounded-[6px] border border-zinc-950/10 bg-white text-slate-600 font-mono text-[10px] uppercase tracking-wider hover:bg-slate-50",
    colMetaLink:    "h-7 inline-flex items-center px-2.5 rounded-[6px] font-mono text-[10px] uppercase tracking-wider text-[#1F3F8F] hover:bg-slate-50",
    tableStyle:     "list",   // the theme's own `table` 'list' style
    nameCell:       "font-mono text-[12px] text-[#0f1722]",
    typeCell:       "font-proxima text-[12.5px] text-slate-500",
    descCell:       "min-w-0 font-proxima text-[12.5px] text-slate-700",
    reqYes:         "text-[#10B981]",
    reqNo:          "text-slate-300",
    colFooterWrap:  "w-full px-4 py-2 border-t border-zinc-950/5 bg-slate-50/60 text-left",

    fileBody:       "px-4 py-3 space-y-3",
    fileRow:        "space-y-1",
    fileName:       "font-proxima text-[13px] font-medium text-[#0f1722]",
    fileUrl:        "block font-mono text-[12px] text-[#1F3F8F] hover:underline break-all",
    fileEmpty:      "py-3 text-center font-proxima text-[12.5px] text-slate-400",

    glanceCard:      "rounded-[8px] border border-zinc-950/10 bg-white shadow-sm p-4",
    glanceList:      "space-y-1.5 font-proxima text-[12.5px]",
    glanceRow:       "flex justify-between items-center",
    glanceLabel:     "text-slate-500",
    glanceValue:     "text-[#0f1722]",
    glanceValueNum:  "text-[#0f1722] font-mono tabular-nums",
    glanceValueEdit: "flex items-center gap-1 text-[#0f1722]",
    glanceInputWrap: "w-28",
    glanceEditWrap:  "inline-flex opacity-0 group-hover:opacity-100 focus-within:opacity-100",
    glanceEditIcon:  "size-3",

    catCard: "relative rounded-[8px] border border-zinc-950/10 bg-white shadow-sm p-4",
    catHelp: "mt-2 font-proxima text-[11.5px] text-slate-500 leading-[1.5]",
    catSwatches: ["#1F3F8F", "#B45309", "#37576B", "#047857", "#0F2D4D", "#7C3AED", "#0E7490", "#9D174D"],
    catPills:    "flex flex-wrap gap-1.5 items-center",
    catPill:     "inline-flex items-center gap-1.5 px-2 h-6 rounded-[4px] bg-[var(--cat)] text-white font-display uppercase text-[11px] tracking-wide",
    catDot:      "hidden",
    catSubPill:  "inline-flex items-center px-2 h-6 rounded-[4px] bg-slate-100 text-slate-600 font-proxima text-[11px]",
    catEmpty:    "font-proxima text-[12.5px] text-slate-400",

    verCard:               "rounded-[8px] border border-zinc-950/10 bg-white shadow-sm",
    verHeader:             "h-11 px-3 flex items-center gap-2 border-b border-zinc-950/10 bg-slate-50/60 rounded-t-[7px]",
    verHeaderTitle:        "font-display font-medium text-[14px] text-[#2D3E4C] flex-1",
    verHeaderCount:        "font-mono text-[10px] uppercase tracking-wider text-slate-500",
    verList:               "divide-y divide-zinc-950/5",
    verEmpty:              "p-4 font-proxima text-[12.5px] text-slate-400",
    verRow:                "p-3",
    verRowTop:             "flex items-center gap-2",
    verRowMain:            "flex-1 min-w-0",
    verNameRow:            "flex items-center gap-2",
    verName:               "font-display font-medium text-[13.5px] text-[#0f1722] hover:text-[#1F3F8F]",
    verCurrentBadge:       "inline-flex items-center px-1.5 h-4 rounded-[3px] border border-[#10B981]/30 bg-[#10B981]/10 font-mono text-[9px] uppercase tracking-wider text-[#065F46]",
    verMeta:               "font-mono text-[10px] uppercase tracking-wider text-slate-400 mt-0.5",
    verDownloadWrap:       "relative shrink-0",
    verDownloadBtn:        "h-8 inline-flex items-center gap-1.5 px-2.5 rounded-[6px] border border-zinc-950/15 bg-white text-slate-700 font-mono text-[10px] uppercase tracking-wider hover:bg-slate-50",
    verDownloadBtnPrimary: "h-8 inline-flex items-center gap-1.5 px-2.5 rounded-[6px] bg-[#1F3F8F] text-white font-mono text-[10px] uppercase tracking-wider hover:bg-[#16307A]",
    verDownloadIcon:       "size-3.5",
    verCaretIcon:          "size-3",
    verMenu:               "absolute right-0 top-full mt-1 z-20 w-48 p-1 rounded-[8px] border border-zinc-950/10 bg-white shadow-lg",
    verMenuItem:           "flex items-center gap-2 px-2.5 py-1.5 rounded-[5px] font-proxima text-[12.5px] text-[#0f1722] hover:bg-slate-50",
    verMenuIcon:           "size-3.5 text-slate-400",
    verMenuLabel:          "flex-1",

    // authoritative views (dms patterns/datasets/components/AuthorityControl.jsx)
    verAuthBadge:          "inline-flex items-center px-1.5 h-4 rounded-[3px] border border-[#1F3F8F]/30 bg-[#1F3F8F]/10 font-mono text-[9px] uppercase tracking-wider text-[#1F3F8F]",
    verUndecidedChip:      "inline-flex items-center px-1.5 h-4 rounded-[3px] border border-amber-500/30 bg-amber-500/10 font-mono text-[9px] uppercase tracking-wider text-amber-800",
    verAuthWrap:           "mt-1",
    verAuthNote:           "font-proxima text-[12px] text-slate-600 leading-snug",
    verAuthNoteText:       "italic",
    verAuthNoteBy:         "text-slate-400",
    verAuthActions:        "mt-1",
    verAuthForm:           "mt-2 p-3 rounded-[8px] border border-zinc-950/10 bg-slate-50 space-y-2",
    verAuthHint:           "font-proxima text-[12px] text-slate-600 leading-snug",
    verAuthCheck:          "flex items-start gap-2 font-proxima text-[12px] text-slate-700",
    verAuthKeys:           "space-y-1.5",
    verAuthKeyRow:         "flex items-center gap-2",
    verAuthError:          "font-proxima text-[12px] text-red-700",
    verAuthButtons:        "flex items-center gap-3",

    // view lineage + delete version (dms patterns/datasets/components/LineageControls.jsx, default/outputs.jsx)
    verInputsChangedChip:  "inline-flex items-center px-1.5 h-4 rounded-[3px] border border-violet-500/30 bg-violet-500/10 font-mono text-[9px] uppercase tracking-wider text-violet-800",
    linCard:               "rounded-[10px] border border-zinc-950/10 bg-white shadow-sm p-3 space-y-3",
    linSection:            "space-y-1",
    linLabel:              "font-mono text-[10px] uppercase tracking-wider text-slate-500",
    linList:               "flex flex-col gap-1",
    linItem:               "flex items-baseline gap-2 font-proxima text-[13px] text-[#0f1722]",
    linLink:               "font-proxima text-[13px] text-[#1F3F8F] hover:underline",
    linMeta:               "font-mono text-[10px] uppercase tracking-wider text-slate-400",
    linMissing:            "font-proxima text-[13px] text-slate-400",
    verDeleteDialog:       "space-y-3 p-1",
    verDeleteTitle:        "font-display uppercase text-[15px] tracking-wide text-[#0f1722]",
    verDeleteText:         "font-proxima text-[13px] text-slate-600 leading-snug",
    verDeleteRefusal:      "font-proxima text-[13px] text-red-700 bg-red-50 rounded-[6px] p-2 leading-snug",
    verDeleteButtons:      "flex items-center justify-end gap-3",
  },
  categories: {
    categoryItem:          "inline-flex items-center gap-1 pl-2 pr-1 h-6 rounded-[4px] bg-slate-100 text-slate-600 font-proxima text-[11.5px] my-0.5",
    categoryItemInner:     "truncate",
    removeIcon:            "size-3",
    categoryItemBold:      "inline-flex items-center gap-1 pl-2 pr-1 h-6 rounded-[4px] bg-[#37576B]/10 text-[#0F2D4D] font-display uppercase text-[11px] tracking-wide my-0.5",
    spanner:               "hidden",
    plus:                  "inline-flex items-center justify-center size-5 rounded-[4px] text-slate-400 hover:text-[#1F3F8F] hover:bg-slate-100 cursor-pointer",
    plusIcon:              "size-3",
    categoryListWrapper:        "flex flex-wrap items-center gap-1 py-0.5",
    categoryListWrapperEditing: "flex flex-wrap items-center gap-1 py-1.5 border-b border-zinc-950/5",
    categoryListRow:            "flex flex-wrap items-center gap-1",
    categoryListRowEditing:     "flex flex-wrap items-center gap-1",
    categoryListAddBtn:         "flex items-center",
    categoryListSubRow:         "flex flex-wrap items-center gap-1 ml-3",
    sourceCategoriesNewWrapper: "flex flex-col gap-2 mt-2 pt-2 border-t border-zinc-950/5",
    stopBtnWrap:                "w-fit",
    categoryAdderWrapper:       "w-full",
    categoryAdderInner:         "flex flex-col gap-0.5",
    categoryAdderInputRow:      "",
    categoryAdderHint:          "font-mono text-[10px] uppercase tracking-wider text-slate-400",
  },
  gisPages: {
    tableWrap:         "w-full max-w-full min-w-0 flex flex-col overflow-hidden bg-white border-t border-zinc-950/10",
    tableLoadingMsg:   "px-6 py-4 font-proxima text-slate-400",
    metaOuter:         "overflow-auto flex flex-1 w-full flex-col bg-white relative font-proxima p-4",
    metaInner:         "w-full",
  },
  gisMap: {
    mapPageWrapper:   "w-full",
    mapHeightWrapper: "w-full h-[calc(100svh-150px)] min-h-[460px]",
  },
  metadataComp: {
    wrapper:    "rounded-[8px] border border-zinc-950/10 bg-white p-6 shadow-sm",
    fieldRow:   "grid grid-cols-[200px_1fr] gap-6 py-3 border-b border-zinc-950/5",
    fieldLabel: "font-display uppercase text-[11px] tracking-wide text-slate-500",
    fieldValue: "font-proxima text-[13.5px] text-slate-700",
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// auth.*
// ─────────────────────────────────────────────────────────────────────────────
// The auth pages (authLogin.jsx / authSignup.jsx) are FIXED components styled via
// `theme.auth.authPages.sectionGroup.default.*` — that's the surface they actually
// read (authLogin.jsx:18). The earlier `auth.login` / `auth.signup` draft keys were
// wired to nothing and have been retired in favour of this surface. Keys here
// deep-merge over patterns/auth/defaultTheme.js.
//
// authLogin.jsx renders the extra mockup structure (brand line, kicker + headline +
// subtitle, "or" divider, SSO button, utility row) ONLY when the matching keys below
// are set — themes that omit them render the plain default form (backward-compatible).
// SSO has no provider wired yet; clicking it surfaces a "not available yet" notice.
const auth = {
  authPages: {
    // AuthLayout's "bare" path (no Layout, no LayoutGroup) — taken by every theme
    // that sets no `wrapper4ImgList`, which is this one. It never renders the
    // layoutGroup `auth` style, so the pane colour, centering and 400px column
    // that style carries have to be restated here. The library defaults are
    // tessera's: paper ground, a graph-paper overlay (`.t6-sheet-fade`, not
    // themeable, so hidden from the band) and an uncapped content column that
    // stretches TNY's w-full pageWrapper edge to edge. bareContent must stay
    // `relative` (it sits above the overlay).
    bareWrapper: "min-h-svh flex flex-col bg-[#ECEEF2]",
    bareBand:    "w-full flex-1 relative flex items-center justify-center px-6 py-12 [&>.t6-sheet-fade]:hidden",
    bareContent: "relative w-full max-w-[400px]",
    sectionGroup: {
      default: {
        // Split-path only (a theme with `wrapper4ImgList`) — unused here, kept so
        // a stray image list can't bring in the default hero panel.
        wrapper3: "w-full",
        wrapper4: "hidden",
        // AuthLogin / AuthSignup form content (single flex stack on the pane).
        pageWrapper:        "w-full flex flex-col gap-5",
        // `mergeTheme` deep-merges this object onto the library's own
        // `authPages.sectionGroup.default` — keys not set here still leak in
        // from there. Blanked so the base's generic tessera icon tile doesn't
        // render above TNY's own brand line + heading block.
        iconMarkWrapper:    "",
        iconMark:           "",
        // Brand line (mark + wordmark).
        brandWrapper:       "flex items-center gap-2.5",
        brandMark:          "inline-flex size-7 bg-[#1F3F8F] rounded text-white font-display font-bold text-[11px] items-center justify-center",
        brandMarkText:      "NY",
        brandName:          "font-display uppercase text-[#0F1722] text-[13px] tracking-[0.14em]",
        brandNameText:      "TransportNY",
        // Title block — kicker + headline (+ amber period accent) + subtitle. Setting
        // headingText switches the component from the plain `pageTitle` to this block.
        headingBlock:       "flex flex-col",
        kicker:             "font-mono text-[10.5px] uppercase tracking-[0.2em] text-[#CA8A04]",
        kickerText:         "// SIGN IN",
        heading:            "mt-2 font-display font-semibold text-[32px] leading-[1.05] tracking-tight text-[#0F1722]",
        headingText:        "Welcome back",
        headingAccent:      "text-[#CA8A04]",
        headingAccentText:  ".",
        subtitle:           "mt-2.5 font-proxima text-[13.5px] leading-[1.55] text-slate-600",
        subtitleText:       "Public dashboards don't require an account. Sign in to save reports and configure alerts.",
        // pageTitle is the BC fallback when headingText is unset (e.g. authSignup).
        pageTitle:          "font-display font-semibold text-[32px] leading-[1.05] tracking-tight text-[#0F1722]",
        forgotPasswordText: "font-proxima text-[12px] text-[#1F3F8F] hover:text-[#16307A] cursor-pointer",
        actionText:         "text-white font-display uppercase text-[13px] tracking-wide",
        // "or" divider + SSO button — DISABLED until NY.gov SSO exists. authLogin.jsx
        // only renders these when `divider` / `ssoButton` are set, so leaving them
        // commented hides the block. Uncomment to re-enable once a provider is wired.
        // divider:            "flex items-center gap-3 my-1 text-[10.5px] font-mono uppercase tracking-[0.18em] text-slate-400 before:flex-1 before:h-px before:bg-zinc-950/10 after:flex-1 after:h-px after:bg-zinc-950/10",
        // dividerText:        "or",
        // ssoButton:          "cursor-pointer w-full h-11 inline-flex items-center justify-center gap-2 rounded-[6px] border border-zinc-950/15 bg-white hover:bg-slate-50 font-proxima text-[13.5px] text-slate-800",
        // ssoMark:            "inline-flex size-5 rounded bg-[#1F3F8F] text-white font-display font-bold text-[10px] items-center justify-center",
        // ssoMarkText:        "NY",
        // ssoButtonText:      "Continue with NY.gov ID",
        prompt:             "mt-3 font-mono text-[11px] uppercase tracking-[0.16em] text-slate-500 flex gap-1",
        // Trailing utility row.
        utilityWrapper:     "mt-2 flex items-center justify-between font-mono text-[10.5px] uppercase tracking-[0.16em] text-slate-500",
        utilityLink:        "hover:text-slate-900 cursor-pointer",
        utilityLinks: [
          { text: "Browse without account →", to: "/" },
          { text: "Request access",           to: "#" },
        ],
      },
    },
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// fonts — theme-owned font loader.
// ─────────────────────────────────────────────────────────────────────────────
const fonts = [
  {
    type: "google",
    href: "https://fonts.googleapis.com/css2?family=Oswald:wght@300..700&family=Source+Sans+3:ital,wght@0,300..700;1,300..700&display=swap",
  },
  {
    type: "tailwind",
    id: "transportny-tw-theme",
    content: `
      @theme {
        --font-display: "Oswald", "Bebas Neue", sans-serif;
        --font-sans: "Proxima Nova", "Source Sans 3", system-ui, sans-serif;
        --font-mono: "ui-monospace", "SFMono-Regular", "Menlo", monospace;
        --default-font-family: "Proxima Nova", "Source Sans 3", system-ui, sans-serif;
      }
    `,
  },
  {
    type: "style",
    id: "transportny-font-stacks",
    content: `
      :root, :host {
        --font-display: "Oswald", "Bebas Neue", sans-serif;
        --font-sans: "Proxima Nova", "Source Sans 3", system-ui, sans-serif;
        --font-mono: "ui-monospace", "SFMono-Regular", "Menlo", monospace;
        --default-font-family: "Proxima Nova", "Source Sans 3", system-ui, sans-serif;
      }
      html, body { font-family: var(--font-sans); }
      /* The library's dms-default-tokens (2026-09-22) set :root { color-scheme: light },
         which forces a light page scrollbar. TNY shipped with it unset, so the browser
         draws its native scrollbar (dark under a dark OS preference). html:root outranks
         :root, so this holds whichever style block is injected first. */
      html:root { color-scheme: normal; }
      .font-display, .font-oswald { font-family: var(--font-display); }
      .font-sans, .font-proxima { font-family: var(--font-sans); }
      .font-mono { font-family: var(--font-mono); }
    `,
  },
  {
    // Brand surface utilities that can't be pure Tailwind class strings
    // (stacked gradients, :active margin-shift). Ported from the design
    // system's _shared.css so classes referenced in the theme (tny-hero-topo
    // on the hero band, tny-press on every brand button) actually render live.
    type: "style",
    id: "transportny-surfaces",
    content: `
      .tny-hero-topo {
        background:
          radial-gradient(circle at 25% 30%, rgba(15, 23, 42, 0.04), transparent 40%),
          radial-gradient(circle at 75% 70%, rgba(15, 23, 42, 0.05), transparent 50%),
          repeating-linear-gradient(28deg, transparent 0 30px, rgba(15, 23, 42, 0.035) 30px 31px, transparent 31px 60px),
          repeating-linear-gradient(-30deg, transparent 0 36px, rgba(15, 23, 42, 0.028) 36px 37px, transparent 37px 70px),
          #EEF1F3;
      }
      .tny-press        { border-bottom-width: 4px; transition: all 0.08s; }
      .tny-press:active { border-bottom-width: 2px; margin-bottom: 2px; }
    `,
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// navOptions — preserved from original theme.js
// ─────────────────────────────────────────────────────────────────────────────
const navOptions = {
  authMenu: {
    navItems: [
      { name: "Datasets",    icon: "Database", path: "/datasources", type: "link" },
      // Control room (npmrds subdomain). `groups` = core userMenu per-item gating (2026-07-17):
      // an item renders only when `user.groups` intersects its `groups`. Items without the key
      // render as before. Old bundled cores ignore the key (item shows ungated) until the dms
      // git sync lands.
      { name: "Site Manager", icon: "Settings", path: "/sitemgmt", type: "link",
        groups: ["AVAIL", "NYSDOT Admin"] },
      // DMS admin dashboard (manage patterns/pages/sources/themes) at the app's adminPath /
      // BASE_URL (default "/list"). AVAIL-only (2026-07-17, Alex).
      { name: "Admin", icon: "Lock", path: "/list", type: "link",
        groups: ["AVAIL"] },
    ],
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// pageComponents — preserved page-section types from original theme.js
// ─────────────────────────────────────────────────────────────────────────────
const pageComponents = {
  AddPageButton,
  Header,
  ReportRouteList,
  ReportPageHeader,
  RouteComparison,
  CreateReportButton,
  ChooseReportButton,
  ChooseRouteButton,
  ReportsListRail,
};

// ─────────────────────────────────────────────────────────────────────────────
// sectionMenuExtensions — theme-supplied additional sectionMenu item-groups,
// keyed by ComponentRegistry component name. See sectionMenuExtensions.js /
// sectionMenu.jsx in the dms submodule for the generic extension point.
// ─────────────────────────────────────────────────────────────────────────────
// Keyed by the resolved component's `.name`, which differs by element-type
// despite both resolving to the same graph_new component (see
// ComponentRegistry/index.jsx): legacy-migrated sections keep `.name: 'Graph'`,
// but the "AVL Graph" registry entry force-overrides `.name` back to
// 'AVL Graph' — which is what virtually every real report graph (RRL's
// "+ Add Graph", the Report Page template's starter graph, every converted
// report) actually resolves to. Both keys must be registered or these
// extensions silently stop firing for real graphs.
const sectionMenuExtensions = {
  "Graph": [npmrdsMeasureMenu],
  "AVL Graph": [npmrdsMeasureMenu],
  "Card": [calloutStatMenu],
};

// ─────────────────────────────────────────────────────────────────────────────
// sectionHeaderExtensions — theme-supplied inline header content, keyed by
// ComponentRegistry component name. See sectionHeaderExtensions.js / section.jsx
// in the dms submodule for the generic extension point (siblings to
// sectionMenuExtensions above, but rendered inline in the header band instead
// of the Settings drawer). npmrdsQuickControls reuses the exact same
// Measure/Comparison Mode state as npmrdsMeasureMenu above — see
// components/QuickControls and components/MeasurePicker's applyMeasurePick.
// ─────────────────────────────────────────────────────────────────────────────
// Design push #2 (2026-08-06): QuickControls' Routes/Measure/When/Aggregate pills apply to
// Table (Spreadsheet) and Map cards too, not just chart types (Mode is the one pill that hides
// itself there — see QuickControlsRow's own `hasMode`). The older Settings-drawer Measure
// item-group (sectionMenuExtensions below) stays chart-only on purpose — Quick Controls fully
// covers Table/Map editing on its own, no reason to wire a second surface for them.
const sectionHeaderExtensions = {
  "Graph": [npmrdsQuickControls],
  "AVL Graph": [npmrdsQuickControls],
  "Spreadsheet": [npmrdsQuickControls],
  "Map": [npmrdsQuickControls],
};

// ─────────────────────────────────────────────────────────────────────────────
// widgets — preserved widget registry from original theme.js
// ─────────────────────────────────────────────────────────────────────────────
const widgets = {
  LogoNav:    { label: "Logo Nav",    component: LogoNav },
  QuickLinks: { label: "Quick Links", component: QuickLinks },
};

// ─────────────────────────────────────────────────────────────────────────────
// THE THEME OVERLAY
// ─────────────────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────────
// iconStyles — named box treatments for the lexical IconNode. An icon node with
// `styleKey: "productChip"` renders its SVG inside this padded, tinted square.
// Resolved in IconNode.decorate via config.theme.iconStyles[styleKey].
// ─────────────────────────────────────────────────────────────────────────────
const iconStyles = {
  productChip: {
    box:  "inline-flex size-12 rounded bg-[#1F3F8F]/10 items-center justify-center text-[#1F3F8F] mb-1",
    icon: "w-6 h-6",
  },
  // per-product tints for the landing product cards
  productChipNavy: {
    box:  "inline-flex size-12 rounded bg-[#0F2D4D]/10 items-center justify-center text-[#0F2D4D] mb-1",
    icon: "w-6 h-6",
  },
  productChipSlate: {
    box:  "inline-flex size-12 rounded bg-[#37576B]/12 items-center justify-center text-[#37576B] mb-1",
    icon: "w-6 h-6",
  },
  // solid "shield" variants — white icon on the product's field (landing panels)
  productShieldNavy: {
    box:  "inline-flex size-14 rounded-[10px] bg-[#0F2D4D] items-center justify-center text-white align-middle mr-3",
    icon: "w-8 h-8",
  },
  productShieldSlate: {
    box:  "inline-flex size-14 rounded-[10px] bg-[#37576B] items-center justify-center text-white align-middle mr-3",
    icon: "w-8 h-8",
  },
  productShieldBlue: {
    box:  "inline-flex size-14 rounded-[10px] bg-[#1F3F8F] items-center justify-center text-white align-middle mr-3",
    icon: "w-8 h-8",
  },
  // Gold shield — the fourth product field in the NPMRDS category set
  // (npmrds-home.html § 03 "Route comparison" doorway, #8a5f03). Additive: the
  // three shields above are untouched, so every existing card is byte-identical.
  productShieldGold: {
    box:  "inline-flex size-14 rounded-[10px] bg-[#8A5F03] items-center justify-center text-white align-middle mr-3",
    icon: "w-8 h-8",
  },
  // Row affordance chevron — the 12px slate glyph at the right edge of a list row
  // (npmrds-home.html § 02 ready-made report rows: `size-3 text-slate-300 shrink-0`).
  // Unstyled icon nodes render at the IconNode default (~28px here), which both looks
  // wrong and eats ~16px of the row's text column. Additive: no existing style changes.
  rowChevron: {
    box:  "inline-flex items-center justify-center text-slate-300 align-middle",
    icon: "w-3 h-3",
  },
};

// The lexical IconNode resolves chip boxes from the LEXICAL editor theme
// (config.theme.iconStyles) — attach the map to the lexical style too.
lexical.styles[0].iconStyles = iconStyles;

// data_bar column type — brand-coloured horizontal bars. `fills` maps the
// data-driven colour key (a sibling column value) to a brand fill; the bar scale
// is data-driven via the column's `barMaxColumn`. Read by the dataBar columnType
// via getComponentTheme(theme, 'dataBar').
const dataBar = {
  wrapper: "w-full flex items-center gap-2",
  track:   "relative flex-1 min-w-0 h-3 rounded-[3px] bg-slate-100 overflow-hidden",
  fill:    "absolute inset-y-0 left-0 rounded-[3px] transition-[width] duration-300",
  value:   "shrink-0 font-mono text-[10.5px] tabular-nums text-slate-500 pl-1 pr-2",  // pr-2: breathing room from the cell edge
  fills: {
    primary: "bg-[#1F3F8F]",   // region-rank: top-N
    muted:   "bg-[#37576B]",   // region-rank: rest
    warn:    "bg-[#E8843F]",   // corridor WZ share < 50%
    alert:   "bg-[#D6453B]",   // corridor WZ share ≥ 50%
    success: "bg-[#10B981]",   // resolution / completion progress (control-room tickets)
  },
};

// flow_step column type — lifecycle flow-strip boxes (control-room tickets summary).
// Brand pass over the columnType's neutral defaults: Oswald labels/counts, ink figures.
// Read via getComponentTheme(theme, 'flowStep').
const flowStep = {
  wrapper: "w-full h-full flex items-center",
  box: "flex-1 min-w-0 h-full rounded-md border border-slate-200 bg-slate-50/60 p-3 flex items-center gap-2",
  boxTint: "flex-1 min-w-0 h-full rounded-md border border-emerald-200 bg-emerald-50/50 p-3 flex items-center gap-2",
  dot: "size-2.5 rounded-full shrink-0",
  dots: { neutral: "bg-slate-300", info: "bg-sky-400", warn: "bg-amber-400", done: "bg-emerald-500" },
  label: `${F_DISP} font-medium text-[12.5px] text-slate-700 truncate`,
  count: `ml-auto pl-2 ${F_DISP} font-semibold text-[18px] tabular-nums text-[#0F1722]`,
  connector: "shrink-0 text-slate-300 text-[16px] pl-1 -mr-1 select-none",
};

// stacked_bar column type — segmented distribution bars (control-room overview: stage
// distribution + tickets open/done per pattern). Track/legend get the brand voice (mockup's
// 8px #e2e8f0 track + metaXS legend); segment colours come from each column's `segments`
// config (inline hex — the control-room stage palette), with `fills` as the themed keys.
// Read via getComponentTheme(theme, 'stackedBar').
const stackedBar = {
  wrapper: "w-full",
  track: "w-full flex h-2 rounded-[4px] bg-[#e2e8f0] overflow-hidden",
  segment: "h-full shrink-0",
  legend: `pt-1.5 ${F_MONO} text-[10px] uppercase tracking-[0.18em] text-slate-400 tabular-nums`,
  empty: `pt-1.5 ${F_MONO} text-[10px] uppercase tracking-[0.18em] text-slate-400`,
  fills: {
    primary: "bg-[#1F3F8F]",
    muted:   "bg-[#37576B]",
    success: "bg-[#10B981]",
    alert:   "bg-[#FCA5A5]",   // open tickets (mockup's soft red)
  },
};

// data_color_cell column type — the seasonality heat grid's 5-stop amber scale,
// shaded within each region row. Read via getComponentTheme(theme, 'dataColorCell').
const dataColorCell = {
  wrapper: "w-full h-5 flex items-center justify-center px-[2px]", // outer: a couple px of horizontal breathing room between tiles
  cell:    "w-full h-full rounded-[2px] flex items-center justify-center", // inner: the colour swatch
  value:   "text-[10px] tabular-nums leading-none text-slate-700",
  palette: ["#FEF3C7", "#FDE68A", "#FBBF24", "#D97706", "#7C2D12"],
};

// Datasets states the pre-v6 pages never had (owner 2026-10-08: render them, in TransportNY's own
// colours) — catalog empty state, source not-found / version-tab cards (StatePanel), no-tasks card.
const TNY_BTN = "inline-flex items-center gap-1.5 h-8 px-3 rounded-[6px] border border-zinc-950/10 bg-white font-proxima text-[12.5px] text-[#0F1722] hover:border-[#37576B] cursor-pointer";
const TNY_STATE_TITLE = "font-display font-medium text-[#0F1722]";
const TNY_STATE_TEXT = "font-proxima text-[12.5px] leading-[1.55] text-slate-600";
const tnyDatasetStates = {
  datasetsList: {
    emptyWrap: "flex-1 min-w-0 self-start flex flex-col items-center text-center border border-dashed border-zinc-950/15 rounded-[8px] bg-white px-6 py-12",
    emptyIconClass: "size-6 text-slate-400",
    emptyTitle: `${TNY_STATE_TITLE} text-[18px] mt-3`,
    emptyText: `${TNY_STATE_TEXT} mt-1 max-w-[60ch]`,
    emptyLink: "text-[#1F3F8F] underline underline-offset-2",
  },
  sourcePage: {
    notFound: "mr-auto w-full max-w-[1480px] pl-12 pr-8 py-6",
    notFoundCard: "rounded-[8px] border border-zinc-950/10 bg-white shadow-sm",
    notFoundBtn: TNY_BTN,
  },
  errorPage: {
    panelIconBrick: "bg-red-50 text-red-700",
    panelIconAmber: "bg-[#B45309]/10 text-[#B45309]",
    panelTitle: `mt-4 ${TNY_STATE_TITLE} text-[20px]`,
    panelText: `mt-1.5 max-w-[48ch] ${TNY_STATE_TEXT}`,
    actionBtn: TNY_BTN,
  },
  udaTaskList: {
    emptyWrapper: "m-4 flex flex-col items-center text-center border border-dashed border-zinc-950/15 rounded-[8px] px-6 py-10",
    emptyTitle: `${TNY_STATE_TITLE} text-[15px]`,
    emptyText: `${TNY_STATE_TEXT} mt-1 max-w-[52ch]`,
  },
  // GIS create: a layer with no features (2026-10-15)
  gisCreate: {
    layerAnalysisEmpty: "w-1/2 mx-auto my-2.5 flex flex-col items-center text-center border border-dashed border-zinc-950/15 rounded-[8px] bg-white px-6 py-8",
    layerAnalysisEmptyTitle: `${TNY_STATE_TITLE} text-[15px]`,
    layerAnalysisEmptyText: `${TNY_STATE_TEXT} mt-1 max-w-[52ch]`,
  },
};
// key-by-key so the theme's own datasets blocks keep their keys
const mergeDatasetStates = (own = {}) => {
  const out = { ...own };
  for (const [k, v] of Object.entries(tnyDatasetStates)) out[k] = { ...(own[k] || {}), ...v };
  return out;
};

// Page-pattern failure states (pages/errorPage.theme.js, page 18) — owner 2026-10-13: the branded
// panel in TransportNY's own colours instead of the pre-v6 bare line, with the site nav (and its
// logo) kept.
const tnyPageStates = {
  keepNav: "yes",
  statePanel: "yes",
  page: "mr-auto w-full max-w-[1480px] px-4 sm:pl-12 sm:pr-8 py-6",
  card: tnyDatasetStates.sourcePage.notFoundCard,
  ...tnyDatasetStates.errorPage,
  panelIconNeutral: "bg-slate-100 text-slate-600",
};

// PDF Generator section (ExportPdf.jsx, library default pages.pdfExport = tessera v6) in TransportNY's own
// type and colours (owner 2026-10-31). Only the colour / type keys: the layout keys come from the library default.
const TNY_RULE = "border-zinc-950/10";
const TNY_META = `${F_MONO} text-[10px] uppercase tracking-wider text-slate-500`;
const TNY_HINT = `${F_SANS} text-[12px] leading-[1.5] text-slate-500`;
const TNY_CHIP = `inline-flex items-center flex-none rounded-full px-1.5 ${F_SANS} text-[10.5px] leading-4`;
const tnyPdfExport = {
  planStatic: `${F_SANS} text-[14px] font-medium text-[#0F1722]`,
  planSlug: `${F_MONO} text-[11px] text-slate-500 ml-1.5`,
  card: `@container flex flex-col min-w-0 bg-white border ${TNY_RULE} rounded-[8px] shadow-sm`,
  cardTitle: `${TNY_STATE_TITLE} text-[15px]`,
  count: TNY_META,
  sep: "text-slate-300",
  row: "flex items-center gap-2 h-8 pr-2 rounded-[6px] hover:bg-slate-50 text-[#0F1722]",
  rowDraft: "flex items-center gap-2 h-8 pr-2 rounded-[6px] text-slate-400",
  chevron: "inline-flex items-center justify-center size-5 flex-none rounded-sm text-slate-400 hover:text-[#0F1722] cursor-pointer",
  rowTitle: `flex-1 min-w-0 truncate ${F_SANS} text-[13.5px] text-left cursor-pointer`,
  rowTitleDraft: `flex-1 min-w-0 truncate ${F_SANS} text-[13.5px]`,
  markDraft: `${TNY_CHIP} text-[#B45309] bg-[#B45309]/10`,
  markHidden: `${TNY_CHIP} text-slate-500 bg-slate-100`,
  treeEmpty: `px-2 py-6 text-center ${TNY_STATE_TEXT}`,
  hint: `block mt-1 ${TNY_HINT}`,
  helpIcon: 'size-3.5 text-slate-400',
  seg: `inline-flex p-0.5 gap-0.5 rounded-[6px] border ${TNY_RULE} bg-slate-50`,
  fileExt: `${F_MONO} text-[11px] text-slate-500`,
  // one line of settings and the page list beside "In this PDF" from a 576 px card (MNY / TNY width 1, owner
  // 2026-11-02); wraps on smaller screens
  settings: `grid grid-cols-1 @sm:grid-cols-2 @xl:grid-cols-[minmax(0,1fr)_auto_auto_minmax(0,1fr)] gap-x-4 gap-y-4 items-start px-4 py-4 border-b ${TNY_RULE}`,
  body: 'grid grid-cols-1 @xl:grid-cols-[minmax(0,1fr)_240px] @4xl:grid-cols-[minmax(0,1fr)_340px]',
  paper: `block ${TNY_META}`,
  summary: `block ${F_SANS} text-[13.5px] font-medium text-[#0F1722] truncate`,
  outlinePane: `min-w-0 flex flex-col gap-1 px-2 pt-3 border-t @xl:border-t-0 @xl:border-l ${TNY_RULE} bg-slate-50 [&>span]:px-2`,
  outlineItem: "flex items-center gap-2 h-7 pr-2 text-slate-700",
  outlineMuted: "flex items-center gap-2 h-7 pr-2 text-slate-400",
  outlineIcon: "size-3.5 flex-none text-slate-400",
  outlineText: `flex-1 min-w-0 truncate ${F_SANS} text-[13px]`,
  outlineEmpty: `px-2 ${TNY_STATE_TEXT}`,
  bar: `border-t ${TNY_RULE} px-4 py-3 bg-slate-50 rounded-b-[8px]`,
  statusGo: "text-emerald-600",
  statusBrick: "text-red-700",
  statusAmber: "text-[#B45309]",
  statusTitle: `block ${F_SANS} text-[13.5px] font-medium text-[#0F1722] break-words`,
  statusText: `block ${F_SANS} text-[12.5px] text-slate-600`,
  spinner: "inline-block size-4 mt-0.5 flex-none rounded-full border-2 border-slate-400 border-t-transparent animate-spin",
  elapsed: `${F_MONO} text-[11px] text-slate-500 tabular-nums mr-1`,
  progressTrack: "block h-1 rounded-full bg-slate-200 mt-2 overflow-hidden",
  progressBar: "block h-full bg-[#1F3F8F] rounded-full transition-[width] duration-500",
  skippedList: `mt-2 ${F_SANS} text-[12.5px] text-slate-600 list-disc pl-5 max-h-32 overflow-auto`,
  empty: "flex flex-col items-center text-center border border-dashed border-zinc-950/15 rounded-[8px] px-6 py-10",
  emptyTitle: `${TNY_STATE_TITLE} text-[15px]`,
  emptyText: `${TNY_STATE_TEXT} mt-1 max-w-[52ch]`,
};

const transportnyTheme = {
  // Foundation
  textSettings,
  iconStyles,
  Icons: icons,
  fonts,

  // Composition
  layout,
  layoutGroup,

  // Navigation
  topnav,
  sidenav,
  navigableMenu,
  nestable,
  nestableInHouse,
  logo,
  logoNav,

  // Interaction
  button,
  input,
  multiselect,
  tabs,
  switch: switchTheme,
  field,
  label: labelTheme,

  // Overlays
  dialog,
  modal,
  drawer,
  deleteModal,
  popup,

  // Containers / atoms
  dataCard,
  card,
  pill,
  dataBar,
  dataColorCell,
  flowStep,
  stackedBar,
  pagination,
  icon: iconTheme,

  // Rich content
  richtext: { contentPadding: 'p-4' },
  lexical,
  graph,
  avlGraph,
  map,
  table,

  // Data-section chrome
  attribution,
  filters,

  // Pattern-level
  pages: withLegacyPages({ ...pages, errorPage: { ...(pages.errorPage || {}), ...tnyPageStates }, pdfExport: tnyPdfExport }),
  datasets: withLegacyDatasets(mergeDatasetStates(datasets)),
  auth,
  // Admin surfaces (Sites/Themes/Pattern Editor + Users/Groups/Profile) keep
  // the library default look; they take only this `admin` key from the theme
  // the auth pattern selects (dms getAdminTheme) — here, just the logo.
  // Masked NYS mark (the white/blue svgs are single-color) so it reads on the
  // admin sidenav in light and dark; the mask copy crops the viewBox padding.
  admin: {
    logo: {
      img: "",
      logoAltImg: "inline-flex h-7 w-[46px] shrink-0 bg-[var(--t-ink)] [mask:url('/themes/transportny/nys_logo_mask.svg')_left_center/contain_no-repeat] [-webkit-mask:url('/themes/transportny/nys_logo_mask.svg')_left_center/contain_no-repeat]",
      title: "TransportNY",
    },
  },

  // Preserved from original
  navOptions,
  pageComponents,
  sectionMenuExtensions,
  sectionHeaderExtensions,
  widgets,

  // Report graph title/caption live-resolution (dynamic-reports-authoring-gaps.md — "Static
  // graph text vs. live route resolution") — a plain top-level hook, not namespaced under
  // `pages`/`avlGraph`, so both section.jsx (core, no `avlGraph` theme scope) and
  // graph_new/index.jsx (core, scoped to `avlGraph`) can read it directly off the root theme
  // object they both already have in scope. See resolveReportDisplayText.js's own doc comment
  // for why calling this unconditionally from core is safe for every other section/site.
  resolveReportDisplayText,
};

export default transportnyTheme;
