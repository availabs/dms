// The Report an issue form's wording and its two questions' options. Today's text is the default; an
// admin changes it on the install's Configure tab ("report form" card). Stored on the install row as
// `qa.report_form`, holding only what differs from the default: a blank box keeps the default's text,
// and a list left as the default isn't stored. intake.js carries it to users not granted on the install.
// No browser imports, so it's tested with plain data (tests/qaReportForm.test.js).
//
// Stored shape (every part optional):
//   { text: { [key]: string }, icon: string,
//     kinds: [{ label, ask_severity, severity, category, description_label, description_placeholder }],
//     severities: [{ label, severity }] }
// - a kind ("What is it?") either asks "How much does it get in the way?" (`ask_severity`) or files as
//   its own `severity`; it files its `category` either way (blank: none).
// - a severity option is the reporter's words for one of the ticket's severities; two may share one.
// - both questions start unanswered: the form has no default answer.
import { QA_DATASETS } from '../datasets.js'

const ticketOptions = (name) => (QA_DATASETS.find((d) => d.key === 'tickets').attributes
  .find((a) => a.name === name)?.options || []).map((o) => o.value)

// The severities a "What is it?" option can file as without asking: every one the tickets take.
export const KIND_SEVERITIES = ticketOptions('severity')
// The severities a reporter's answer can file as: all but Feature, which is an idea's.
export const ANSWER_SEVERITIES = KIND_SEVERITIES.filter((s) => s !== 'Feature')
// The categories a "What is it?" option can file as: the tickets' fixed list, until the install's
// own lists (qa-pattern-type.md §5, step 2b) replace it.
export const REPORT_CATEGORIES = ticketOptions('category')

// The form's own words: each one's key, the part of the form it belongs to (the Configure card's sections:
// button, form, issue_type, severity, sent), the card's name for it, and today's text (a box's
// `placeholder` when that differs). "Issue type" is the first question ("What is it?"): its answer sets the
// ticket's category and whether severity is asked. The button text defaults to none: the icon alone, with
// the form's title as its tooltip.
export const REPORT_TEXT = [
  { key: 'button', group: 'button', label: 'button text', text: '', placeholder: 'none: just the icon', hint: "also the button's tooltip; with none, the form's title is" },
  { key: 'title', group: 'form', label: 'title', text: 'Report an issue' },
  { key: 'summary_label', group: 'form', label: 'summary label', text: 'Short summary' },
  { key: 'summary_placeholder', group: 'form', label: 'summary placeholder', text: 'What is it, in a few words?' },
  { key: 'choose', group: 'form', label: 'dropdown placeholder', text: 'Choose one…', hint: 'inside a dropdown until something is picked' },
  { key: 'note', group: 'form', label: 'footnote', text: "Automatically sent with your report: this page's address and your browser details." },
  { key: 'send', group: 'form', label: 'send button', text: 'Send report' },
  { key: 'kind_question', group: 'issue_type', label: 'question', text: 'What is it?' },
  { key: 'kind_hint', group: 'issue_type', label: 'hint', text: 'Pick one to see the rest of the form.', hint: 'a line under the question until it is answered' },
  { key: 'severity_question', group: 'severity', label: 'question', text: 'How much does it get in the way?' },
  { key: 'sent_title', group: 'sent', label: 'title', text: 'Report sent' },
  { key: 'sent_text', group: 'sent', label: 'message', text: 'Thanks for taking the time. The team that looks after this site will see it.' },
]
const DEFAULT_TEXT = Object.fromEntries(REPORT_TEXT.map((t) => [t.key, t.text]))

// A kind's description box when it names none.
export const DEFAULT_DESCRIPTION_LABEL = 'What happened?'

// The nav button's icon when the install picks none (an icon name in the theme's `Icons`).
export const DEFAULT_ICON = 'Alert'

export const DEFAULT_KINDS = [
  {
    label: "Something's wrong", ask_severity: true, severity: '', category: 'bug',
    description_label: 'What happened?', description_placeholder: 'What did you see? What did you expect?',
  },
  {
    label: 'An idea', ask_severity: false, severity: 'Feature', category: 'enhancement',
    description_label: 'What would help?', description_placeholder: 'What would you like the page to do?',
  },
]

export const DEFAULT_SEVERITIES = [
  { label: "I can't use the page", severity: 'Blocker' },
  { label: 'Something important is wrong', severity: 'Major' },
  { label: 'A small problem', severity: 'Minor' },
  { label: 'It looks off', severity: 'Polish' },
]

const str = (v) => (typeof v === 'string' ? v.trim() : '')

// One option as stored: trimmed, every key present, in a fixed order (so a list can be compared to
// the default's). A kind asks unless it names a severity it files as.
const settleKind = (o = {}) => {
  const ask = o.ask_severity !== false || !KIND_SEVERITIES.includes(o.severity)
  return {
    label: str(o.label),
    ask_severity: ask,
    severity: ask ? '' : o.severity,
    category: REPORT_CATEGORIES.includes(o.category) ? o.category : '',
    description_label: str(o.description_label),
    description_placeholder: str(o.description_placeholder),
  }
}
const settleSeverity = (o = {}) => ({
  label: str(o.label),
  severity: ANSWER_SEVERITIES.includes(o.severity) ? o.severity : '',
})
const sameList = (a, b, settle) => JSON.stringify(a.map(settle)) === JSON.stringify(b.map(settle))

// The form as an install stores it, from the card's draft: blank or default text dropped, lists equal
// to the default dropped. Undefined when nothing differs from the default.
export function settledReportForm(stored) {
  if (!stored || typeof stored !== 'object') return undefined
  const text = Object.fromEntries(Object.entries(stored.text || {})
    .map(([k, v]) => [k, str(v)])
    .filter(([k, v]) => k in DEFAULT_TEXT && v && v !== DEFAULT_TEXT[k]))
  const icon = str(stored.icon)
  const kinds = Array.isArray(stored.kinds) ? stored.kinds.map(settleKind) : null
  const severities = Array.isArray(stored.severities) ? stored.severities.map(settleSeverity) : null
  const out = {
    ...(Object.keys(text).length ? { text } : {}),
    ...(icon && icon !== DEFAULT_ICON ? { icon } : {}),
    ...(kinds && !sameList(kinds, DEFAULT_KINDS, settleKind) ? { kinds } : {}),
    ...(severities && !sameList(severities, DEFAULT_SEVERITIES, settleSeverity) ? { severities } : {}),
  }
  return Object.keys(out).length ? out : undefined
}

// The form the reporter sees, from what an install stores (`qa.report_form`, or the stub's copy):
// every text filled in, the icon, and each list the stored one (its usable options) or the default.
export function reportForm(stored) {
  const s = stored && typeof stored === 'object' ? stored : {}
  const text = Object.fromEntries(REPORT_TEXT.map(({ key }) => [key, str(s.text?.[key]) || DEFAULT_TEXT[key]]))
  const icon = str(s.icon) || DEFAULT_ICON
  // a list's options with wording (a severity option also needs its severity), else the default's
  const usable = (list, settle, keep, fallback) => {
    const rows = (Array.isArray(list) ? list : []).map(settle).filter(keep)
    return rows.length ? rows : fallback.map(settle)
  }
  const kinds = usable(s.kinds, settleKind, (o) => o.label, DEFAULT_KINDS)
    .map((k) => ({ ...k, description_label: k.description_label || DEFAULT_DESCRIPTION_LABEL }))
  const severities = usable(s.severities, settleSeverity, (o) => o.label && o.severity, DEFAULT_SEVERITIES)
  return { text, icon, kinds, severities }
}

// The card's rows: the draft's lists as typed, or the default's while it has none.
export const kindRows = (stored) => (Array.isArray(stored?.kinds) ? stored.kinds : DEFAULT_KINDS)
export const severityRows = (stored) => (Array.isArray(stored?.severities) ? stored.severities : DEFAULT_SEVERITIES)

// New rows, as the card's "add option" makes them.
export const newKind = () => ({ ...DEFAULT_KINDS[0], label: '', category: '', description_placeholder: '' })
export const newSeverity = () => ({ label: '', severity: 'Minor' })

// What's wrong with the card's rows, by index ('' when nothing), and with each list as a whole.
export function reportFormErrors(stored) {
  const kinds = kindRows(stored)
  const severities = severityRows(stored)
  const rowErrors = (rows) => {
    const labels = rows.map((o) => str(o.label).toLowerCase())
    return rows.map((o, i) => {
      if (!labels[i]) return 'Give the option its wording.'
      if (labels.indexOf(labels[i]) !== i) return `Another option already says "${str(o.label)}".`
      return ''
    })
  }
  const asks = kinds.some((k) => settleKind(k).ask_severity)
  return {
    kinds: rowErrors(kinds),
    severities: rowErrors(severities),
    kindsList: kinds.length ? '' : 'Keep at least one issue type.',
    severitiesList: asks && !severities.length
      ? 'An issue type has the reporter pick a severity, so this needs at least one option.' : '',
  }
}
export const hasReportFormErrors = (e) => !!(e.kindsList || e.severitiesList || e.kinds.some(Boolean) || e.severities.some(Boolean))

// The save bar's words for the form's changes, between two settled forms.
export function describeReportFormEdits(after, before) {
  const a = after || {}
  const b = before || {}
  const same = (x, y) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null)
  return [
    ...(!same(a.text, b.text) ? ["the report form's wording"] : []),
    ...(!same(a.icon, b.icon) ? ["the report form's icon"] : []),
    ...(!same(a.kinds, b.kinds) ? ['the issue types'] : []),
    ...(!same(a.severities, b.severities) ? ['the severity options'] : []),
  ]
}
