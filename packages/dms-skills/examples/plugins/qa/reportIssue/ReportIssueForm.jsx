import React from 'react'
import { ThemeContext, getComponentTheme } from '~/dms/packages/dms/src/ui/useTheme'
import { applyCreateDefaults } from '~/dms/packages/dms/src/patterns/page/components/sections/components/dataWrapper/getData'
import { REPORT_DEFAULTS, reportRow, ticketsFormat, ticketsSource, missingRequired } from './report'
import { reportForm } from './reportForm'
import { reportIssueTheme } from './ReportIssue.theme'

const labelsByValue = (options) => Object.fromEntries(options.map((o) => [o.value, o.label]))
// A question's options for the Select, keyed by position: two options may file as the same severity.
const choices = (options) => options.map((o, i) => ({ label: o.label, value: `${i}` }))

// The Report an issue form (opened by ./ReportIssue.jsx): a small modal built from the shared UI parts,
// so it takes the host theme's look. It creates one row in the covering install's tickets dataset
// (`tickets`), with the create-time fills Page QA's New ticket form uses (number, status, reporter,
// dates). `form`: the install's wording and question options (report.js intakeForm). `fields`: the
// install's own form fields (report.js intakeFields), asked after the description.
//
// The questions are numbered steps: the next one to answer is marked, an answered one shows a tick.
// Both choice questions start unanswered, and the rest of the form opens once "What is it?" has an
// answer (with one option there's nothing to pick, so it's all open). Send waits for every question
// shown, the summary, the description and the required fields.
export default function ReportIssueForm({ open, setOpen, tickets, form = reportForm(), fields: formFields = [], site, page, app, user, apiLoad, apiUpdate }) {
  const { UI, theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
  const t = { ...reportIssueTheme, ...getComponentTheme(themeFromContext, 'qa.reportIssue') }
  const { Modal, FieldLabel, Select, Input, Textarea, Button, Icon } = UI
  const stepId = React.useId()

  const { text, kinds, severities } = form
  const [kindAt, setKindAt] = React.useState(kinds.length === 1 ? '0' : '')
  const [severityAt, setSeverityAt] = React.useState('')
  const kind = kindAt === '' ? null : kinds[+kindAt] || null
  const asksSeverity = !!kind?.ask_severity
  const [title, setTitle] = React.useState('')
  const [description, setDescription] = React.useState('')
  const [values, setValues] = React.useState({})
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')
  const [sent, setSent] = React.useState(false)

  const canSend = !!kind && (!asksSeverity || severityAt !== '') && !!title.trim() && !!description.trim()
    && !missingRequired(formFields, values) && !busy && !!apiUpdate

  const send = async () => {
    if (!canSend) return
    setBusy(true)
    setError('')
    try {
      const env = {
        url: window.location.href,
        browser: navigator.userAgent,
        window: `${window.innerWidth}×${window.innerHeight}`,
      }
      const data = await applyCreateDefaults({
        columns: REPORT_DEFAULTS,
        newItem: reportRow({ kind, severity: severityAt === '' ? undefined : severities[+severityAt]?.severity, title, description, site, page, env, fields: formFields, values }),
        apiLoad,
        externalSource: ticketsSource(app, tickets),
        user,
      })
      const res = await apiUpdate({ data, config: { format: ticketsFormat(app, tickets) } })
      if (res?.error) throw new Error(res.error)
      setSent(true)
    } catch (e) {
      setError(e?.message || 'The report could not be sent. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  // The steps: { key, label, hint, required, done, control(id) }. "What is it?" only when there's a choice
  // to make; the rest once it's answered. Each step draws its own label (UI.FieldLabel), hint and control.
  const pick = (value, onChange, options, required) => (id) => (
    <Select id={id} value={value} onChange={onChange} placeholder={text.choose}
      options={required ? options : [{ label: '—', value: '' }, ...options]} meta={labelsByValue(options)} />
  )
  const typed = (Comp, value, onChange, props = {}) => (id) => <Comp id={id} value={value} onChange={(e) => onChange(e.target.value)} {...props} />
  const filled = (v) => !!`${v ?? ''}`.trim()
  const steps = [
    ...(kinds.length > 1 ? [{
      key: 'kind', label: text.kind_question, hint: kind ? '' : text.kind_hint, required: true, done: !!kind,
      control: pick(kindAt, setKindAt, choices(kinds), true),
    }] : []),
    ...(!kind ? [] : [
      ...(asksSeverity ? [{
        key: 'severity', label: text.severity_question, required: true, done: severityAt !== '',
        control: pick(severityAt, setSeverityAt, choices(severities), true),
      }] : []),
      {
        key: 'summary', label: text.summary_label, required: true, done: filled(title),
        control: typed(Input, title, setTitle, { placeholder: text.summary_placeholder }),
      },
      {
        key: 'description', label: kind.description_label, required: true, done: filled(description),
        control: typed(Textarea, description, setDescription, { rows: 4, placeholder: kind.description_placeholder || undefined }),
      },
      // the install's own fields; a required one is marked and holds Send back until it's filled
      ...formFields.map((f) => {
        const value = values[f.name] ?? ''
        const set = (v) => setValues((prev) => ({ ...prev, [f.name]: v }))
        const control = f.type === 'pick_one'
          ? pick(value, set, f.options.map((o) => ({ label: o, value: o })), f.required)
          : f.type === 'long_text'
            ? typed(Textarea, value, set, { rows: 3 })
            : typed(Input, value, set, { type: { number: 'number', date: 'date' }[f.type] || 'text' })
        return { key: `field_${f.name}`, label: f.required ? `${f.label} (required)` : f.label, required: f.required, done: filled(value), control }
      }),
    ]),
  ]
  const nextAt = steps.findIndex((st) => st.required && !st.done)

  return (
    <Modal open={open} setOpen={setOpen}>
      {sent ? (
        <div className={t.form}>
          <div className={t.header}>
            <div className={t.title}>{text.sent_title}</div>
            <div className={t.sentText}>{text.sent_text}</div>
          </div>
          <div className={t.actions}>
            <Button activeStyle={t.sendStyle} onClick={() => setOpen(false)}>Close</Button>
          </div>
        </div>
      ) : (
        <div className={t.form}>
          <div className={t.header}>
            <div className={t.title}>{text.title}</div>
            <div className={t.subtitle}>on {page?.title || page?.url_slug || 'this page'}</div>
          </div>
          <div className={t.steps}>
            {steps.map((st, i) => (
              <div key={st.key} className={t.step}>
                <span className={st.done ? t.stepDone : i === nextAt ? t.stepNext : t.stepNumber} aria-hidden>
                  {st.done ? <Icon icon={'Check'} className={t.stepIcon} /> : i + 1}
                </span>
                <div className={t.stepFields}>
                  <FieldLabel htmlFor={`${stepId}-${st.key}`} activeStyle={t.questionLabelStyle} text={st.label} />
                  {st.hint ? <p className={t.questionHint}>{st.hint}</p> : null}
                  {st.control(`${stepId}-${st.key}`)}
                </div>
              </div>
            ))}
          </div>
          <div className={t.note}>{text.note}</div>
          {error ? <div className={t.error}>{error}</div> : null}
          <div className={t.actions}>
            <Button activeStyle={t.cancelStyle} onClick={() => setOpen(false)}>Cancel</Button>
            <Button activeStyle={t.sendStyle} onClick={send} disabled={!canSend}>
              {busy ? 'Sending…' : text.send}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
