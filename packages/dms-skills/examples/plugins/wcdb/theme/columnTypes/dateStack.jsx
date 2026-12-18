import React from "react"
import { ThemeContext, getComponentTheme } from "../../lib"
import { dateStackTheme } from "./dateStack.theme"

// WCDB date_stack column type — a calendar date drawn as a stack:
//
//     SAT
//     NOV
//     14
//
// The look needs three type styles in one cell (mono month, display numeral, mono
// weekday), which a text column can't do: one cell, one valueFontStyle. So this is
// the small column type the themes guide allows for a single visual piece. The
// column is bound to a real `YYYY-MM-DD` date (events.date); with `cellRowSpan` it
// sits beside the event's text lines, centred by the Card.
//
// The date is a calendar date, not an instant: it is parsed as UTC and formatted
// as UTC, so no timezone can shift it a day.
const parse = (v) => {
  const s = String(v?.value ?? v ?? "").slice(0, 10)
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null
}

export const DateStackView = ({ value }) => {
  const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
  const t = { ...dateStackTheme, ...getComponentTheme(themeFromContext, "dateStack") }
  const d = parse(value)
  if (!d) return null
  const fmt = (opts) => d.toLocaleDateString("en-US", { ...opts, timeZone: "UTC" })
  return (
    <div className={t.wrapper} data-date-stack="1">
      <span className={t.weekday}>{fmt({ weekday: "short" })}</span>
      <span className={t.month}>{fmt({ month: "short" })}</span>
      <span className={t.day}>{String(d.getUTCDate()).padStart(2, "0")}</span>
    </div>
  )
}

export const DateStackEdit = DateStackView
