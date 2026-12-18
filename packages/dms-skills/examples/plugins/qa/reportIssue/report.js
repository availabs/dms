// Report an issue: whether the current page is one a QA install covers, and the tickets row a report
// becomes. No browser imports, so it's tested with plain data (tests/qaReportIssue.test.js); the
// widget (./ReportIssue.jsx) and its form (./ReportIssueForm.jsx) pass in their reads.
import { coveredSites, coversPattern, slugAllowed } from '../tracking.js'
import { installFields, fieldsShownIn } from '../fields.js'
import { reportForm } from './reportForm.js'

// The install's two datasets a report needs: covered sites (read) and tickets (written). From its full
// settings for a user granted on it, else from the row's `public.qaIntake` (intake.js), which the
// server's no-access stub carries and which holds just these two. Null when neither has both.
export function intakeRefs(install) {
  const { tickets, patterns } = install?.qa?.datasets || install?.public?.qaIntake || {}
  return tickets && patterns ? { tickets, patterns } : null
}

// The install's own fields the form asks for (fields.js), from its full settings, else from
// `public.qaIntake.fields` (the form's fields only).
export const intakeFields = (install) => fieldsShownIn(
  installFields(install?.qa?.fields ? install : { qa: { fields: install?.public?.qaIntake?.fields } }), 'form',
)

// The form's wording and its two questions' options (reportForm.js), from the install's full settings,
// else from `public.qaIntake.form`; today's form when it has none.
export const intakeForm = (install) => reportForm(install?.qa?.datasets ? install.qa.report_form : install?.public?.qaIntake?.form)

// Whether a required field is still empty. `values`: { [name]: value }.
export const missingRequired = (fields = [], values = {}) => fields.some((f) => f.required && !`${values[f.name] ?? ''}`.trim())

// The covering install, its covered-sites row and its intake refs for a page, or null. `installs`: the
// site's qa pattern rows (tracking.js pageTracking). `patternKeys`: the ways a covered-sites row
// can name the page's pattern (id, name, instance). `loadSites(install, refs)` → that install's
// covered-sites rows.
export async function findCoveringSite({ installs = [], patternKeys = [], slug = '', loadSites }) {
  for (const install of installs) {
    const refs = intakeRefs(install)
    if (!refs) continue
    const site = coveredSites(await loadSites(install, refs)).find((s) => coversPattern(s, patternKeys))
    if (site && slugAllowed(site, slug)) return { install, site, refs }
  }
  return null
}

// A problem's severity when the reporter's answer names none. The form's questions and their options
// are the install's (reportForm.js).
export const DEFAULT_REPORT_SEVERITY = 'Minor'

// The row's create-time fills, in the column shape applyCreateDefaults takes
// (page/components/sections/components/dataWrapper/getData.js): the same ones Page QA's New ticket
// form sets (pages/pageQa.js), plus the reporter's email in its own column.
export const REPORT_DEFAULTS = [
  { name: 'ticket_id', autoNumber: true, autoNumberStart: 101 },
  { name: 'status', defaultValue: 'Triage' },
  { name: 'source', defaultValue: 'client' },
  { name: 'reporter', defaultFn: 'user' },
  { name: 'reporter_email', defaultFn: 'user' },
  { name: 'opened', defaultFn: 'now' },
  { name: 'updated', defaultFn: 'now' },
]

// The tickets row for a report, before REPORT_DEFAULTS. Keyed to the page the way track-on-publish
// keys its pages row (`<surface>:<slug>`, tracking.js trackedPageRow), so the ticket lands on that
// page in Page QA. `kind`: the "What is it?" option picked (reportForm.js); one that doesn't ask how
// much it gets in the way files as its own severity, else `severity` (the answer's). It files its
// category when it has one. `env`: what the browser can tell about where the report was made.
// `fields` and `values`: the install's form fields and what was entered in them (an empty one is
// left out).
export function reportRow({ kind, severity, title = '', description = '', site, page, env, fields = [], values = {} }) {
  const slug = page?.url_slug || ''
  return {
    title: title.trim(),
    description: description.trim(),
    severity: kind && !kind.ask_severity && kind.severity ? kind.severity : (severity || DEFAULT_REPORT_SEVERITY),
    ...(kind?.category ? { category: kind.category } : {}),
    page_key: `${site.surface}:${slug}`,
    surface: site.surface,
    page_route: `/${slug}`,
    page_name: page?.title || slug,
    ...(env ? { env: JSON.stringify(env) } : {}),
    ...Object.fromEntries(fields.map((f) => [f.name, `${values[f.name] ?? ''}`.trim()]).filter(([, v]) => v)),
  }
}

// The tickets dataset as a write format (apiUpdate's config.format, as track-on-publish writes the
// pages dataset) and as a source (applyCreateDefaults' externalSource, as the QA pages bind it).
export const ticketsFormat = (app, ref) => ({
  app, type: `${ref.slug}|${ref.view_id}:data`, isDms: true, source_id: ref.source_id, view_id: ref.view_id, env: `${app}+${ref.slug}`,
})
export const ticketsSource = (app, ref) => ({
  isDms: true, app, type: ref.slug, source_id: ref.source_id, view_id: ref.view_id,
})
