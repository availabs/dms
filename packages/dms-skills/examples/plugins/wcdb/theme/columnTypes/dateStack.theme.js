// Theme for the WCDB date_stack column type (MONTH / DAY / WEEKDAY). Registered in
// wcdb_theme.js under `theme.dateStack`.
//
// WEEKDAY / MONTH / DAY, packed together; the Card centres it beside the text.
export const dateStackTheme = {
  // Packed: WEEKDAY and MONTH over the numeral (owner, 2026-11-09:
  // both labels above the day, bigger type, less space between). `mr-[-0.18em]`
  // cancels the tracking after the last letter, so the labels centre on the numeral.
  wrapper: "flex flex-col items-center justify-start gap-0.5",
  month: "font-[family-name:var(--font-mono)] text-[16px] tracking-[0.18em] mr-[-0.18em] uppercase text-[color:var(--ink-2)] leading-[1.15]",
  day: "font-[family-name:var(--font-display)] font-black [font-stretch:76%] text-[64px] max-md:text-[54px] leading-[0.85] tracking-[-0.01em] text-[color:var(--ink-1)] tabular-nums mt-1",
  weekday: "font-[family-name:var(--font-mono)] text-[16px] tracking-[0.18em] mr-[-0.18em] uppercase text-[color:var(--ink-2)] leading-[1.15]",
};

export default dateStackTheme;
