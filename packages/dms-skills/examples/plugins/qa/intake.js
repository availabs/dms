import { settledReportForm } from './reportIssue/reportForm.js'

// What a QA install shows people who aren't granted on it: the two datasets the Report an issue widget
// reads (covered sites) and writes (tickets), the install's own fields its form asks for (only what
// the form needs of them), and the form's wording and options when the install changed them. It's
// kept on the row's `public` settings, which dms-server copies onto a pattern row's no-access stub,
// so a user not granted on the install can still file from a page it covers. The rest of the
// install's settings stay out. Undefined until both datasets are set up.
export function qaIntake(data) {
  const { tickets, patterns } = data?.qa?.datasets || {}
  if (!tickets || !patterns) return undefined
  const fields = (Array.isArray(data?.qa?.fields) ? data.qa.fields : [])
    .filter((f) => f?.show?.form)
    .map(({ name, label, type, options, required }) => ({ name, label, type, options, required: !!required, show: { form: true } }))
  const form = settledReportForm(data?.qa?.report_form)
  return { tickets, patterns, ...(fields.length ? { fields } : {}), ...(form ? { form } : {}) }
}

// The row's `public` settings with its intake rebuilt from `data` (the row as it is about to be
// written). Every write of the install's datasets, fields or report form goes through this
// (install.js installQa, the Configure tab's Save), so the copy can't fall behind them.
export function publicSettings(data) {
  const { qaIntake: _stale, ...rest } = data?.public || {}
  const intake = qaIntake(data)
  return { ...rest, ...(intake ? { qaIntake: intake } : {}) }
}
