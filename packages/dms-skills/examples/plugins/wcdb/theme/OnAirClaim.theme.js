// Theme for the WCDB OnAirClaim section — "I'm on air" / "Sign off" on the admin playlist. Transcribed from the
// design system: WCDB Design System/dms_design_system/pages/admin/playlist.html, SECTION · OnAirClaim:claim.
// Same anatomy as the review-queue card under it (icon disc · mono status · one line · actions right).
//
// The card frame (background, border, radius) is the SECTION's, set in the page editor like the playlist's other
// cards; this is what goes inside it. Tokens only; it follows the mode. Red only on live indicators (the pill and
// the mic disc while someone is on air); errors are ink.
export const onAirClaimTheme = {
  wrapper: "w-full min-w-0 flex flex-wrap items-center gap-x-6 gap-y-3 px-6 py-5 max-md:px-4",
  lead: "flex items-center gap-3 min-w-0",
  disc: "grid place-items-center size-[34px] rounded-full bg-[var(--bg-3)] text-[color:var(--ink-2)] shrink-0",
  discLive: "grid place-items-center size-[34px] rounded-full bg-[var(--on-air-soft)] text-[color:var(--on-air)] shrink-0",
  discIcon: "size-[16px]",
  body: "min-w-0 flex flex-col",
  statusRow: "flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0",
  // "No DJ on air": the review queue's mono label voice
  idle: "font-[family-name:var(--font-mono)] text-[10px] tracking-[0.12em] uppercase text-[color:var(--ink-3)]",
  times: "font-[family-name:var(--font-mono)] text-[10px] tracking-[0.10em] uppercase text-[color:var(--ink-3)] whitespace-nowrap",
  // a name inside a card row: display 700 at 88 %, not headline scale
  name: "font-[family-name:var(--font-display)] font-bold [font-stretch:88%] text-[19px] leading-[1.1] text-[color:var(--ink-1)] mt-1 truncate",
  you: "text-[color:var(--ink-3)] font-normal",
  note: "font-[family-name:var(--font-sans)] text-[13px] text-[color:var(--ink-2)] mt-0.5",

  livePill:
    "inline-flex items-center gap-1.5 rounded-full px-2 py-[2px] " +
    "font-[family-name:var(--font-mono)] text-[9px] tracking-[0.08em] uppercase whitespace-nowrap " +
    "bg-[var(--on-air-soft)] text-[color:var(--on-air)] border border-[rgba(255,59,47,0.3)]",
  liveDot: "size-[6px] rounded-full bg-[var(--on-air)] animate-[wcdb-pulse-dot_1.4s_ease-in-out_infinite]",

  actions: "flex items-center gap-3 ml-auto",
  // the page header's primary action: ink pill
  button:
    "inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[color:var(--ink-1)] text-[color:var(--page-bg)] " +
    "font-[family-name:var(--font-sans)] text-[13px] font-medium whitespace-nowrap hover:opacity-90 transition-opacity cursor-pointer",
  buttonBusy:
    "inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--bg-3)] text-[color:var(--ink-4)] " +
    "font-[family-name:var(--font-sans)] text-[13px] font-medium whitespace-nowrap cursor-wait",
  cancel: "font-[family-name:var(--font-mono)] text-[10px] tracking-[0.10em] uppercase text-[color:var(--ink-3)] hover:text-[color:var(--ink-1)] transition-colors cursor-pointer",
  error: "font-[family-name:var(--font-mono)] text-[10px] tracking-[0.08em] uppercase text-[color:var(--ink-2)] mt-1",
}
