// The Report an issue widget's own look: only its layout and the few lines of text the shared UI parts
// don't draw. The button, the modal, the labels, the fields and the selects take the host theme's
// `button`, `modal`, `fieldLabel`, `input` and `multiselect`, so the form looks like the site it sits on.
// A site overrides any key here under `qa.reportIssue` in its theme (the pattern's defaultTheme.js
// registers this default there; the components also spread it under getComponentTheme). Colours come
// from the shared `--t-*` tokens, per the QA token rule (qa.theme.js).
export const reportIssueTheme = {
  // the nav-slot button: its `UI.Button` style with words beside the icon, and with the icon alone (the
  // install's form picks the icon and the words; a slot's `activeStyle` overrides these), then its icon
  // and its text
  buttonStyle: 'plain',
  iconButtonStyle: 'plain',
  icon: 'size-4 shrink-0',
  label: 'whitespace-nowrap',
  // `UI.Button` named styles (or indexes) for the form's two actions
  sendStyle: 'active',
  cancelStyle: 'plain',

  form: 'flex flex-col gap-5 text-left',
  header: 'flex flex-col gap-0.5',
  // the questions as numbered steps: a number in a ring, the next one to answer filled, an answered one
  // a tick; each step's field beside its number
  steps: 'flex flex-col gap-5',
  step: 'flex items-start gap-3',
  stepNumber: 'flex-none size-6 -mt-0.5 grid place-items-center rounded-full border border-[var(--t-rule-strong)] text-xs font-semibold tabular-nums text-[var(--t-pencil)]',
  stepNext: 'flex-none size-6 -mt-0.5 grid place-items-center rounded-full bg-[var(--t-cobalt)] text-xs font-semibold tabular-nums text-[var(--t-paper)]',
  stepDone: 'flex-none size-6 -mt-0.5 grid place-items-center rounded-full bg-[var(--t-go-soft)] text-[var(--t-go)]',
  stepIcon: 'size-3.5',
  stepFields: 'min-w-0 flex-1 flex flex-col gap-1.5',
  // each step's label (a UI.FieldLabel named style) and the hint under it (the first question's, until
  // it's answered); the controls take the host theme's `input` and `multiselect`
  questionLabelStyle: 'fieldSetLabel',
  questionHint: 'text-xs text-[var(--t-pencil)]',
  title: 'text-lg font-semibold text-[var(--t-ink)]',
  subtitle: 'text-sm text-[var(--t-pencil)]',
  note: 'text-xs text-[var(--t-pencil)]',
  error: 'text-sm text-[var(--t-brick)]',
  sentText: 'text-sm text-[var(--t-graphite)]',
  actions: 'flex justify-end gap-2',
}
