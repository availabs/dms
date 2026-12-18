import React from 'react'
// from the library's own modules, not its index: this widget is on every page of a site with a QA install, and
// the index brings the whole library with it
import { CMSContext, PageContext } from '~/dms/packages/dms/src/patterns/page/context'
import { useAuth } from '~/dms/packages/dms/src/patterns/auth/context'
import { ThemeContext, getComponentTheme } from '~/dms/packages/dms/src/ui/useTheme'
import { lazyComponent } from '~/dms/packages/dms/src/utils/lazyComponent'
import { datasetRows } from '../datasets'
import { COVERED_SITE_COLUMNS, pageTracking } from '../tracking'
import { findCoveringSite, intakeFields, intakeForm } from './report'
import { reportIssueTheme } from './ReportIssue.theme'

// The form is its own chunk: every page with the widget in its nav carries only this button.
const ReportIssueForm = lazyComponent('qa/ReportIssueForm', () => import('./ReportIssueForm'))

// Each install's covered-sites rows, read once per page load and shared by every page and nav slot that
// shows the widget. A Configure save shows on the next load.
const coveredSitesByInstall = new Map()

// The "Report an issue" nav widget (registered in ../siteConfig.jsx). A theme places it in any nav slot:
// { type: 'ReportIssue', options: { iconOnly, icon, label, activeStyle } }. The icon, the words beside it
// and the tooltip come from the covering install's form (report.js intakeForm): no words shows the icon
// alone, with the form's title as its tooltip. A slot's `icon` and `label` override the form's, and its
// `iconOnly` leaves the words out. The button style is the theme's `qa.reportIssue` (`iconButtonStyle`
// for the icon alone), unless the slot names one. It shows only to a signed-in user on a page a QA
// install covers, and files into that install's tickets, whether or not the user is granted on the
// install (the server's stub for an install carries its intake refs). Signed-out filing is deferred
// (qa-pattern-type.md, "Phases 6–7"). Renders nothing until coverage is known, so the server render and
// the first client render match.
export default function ReportIssue({ label: labelOption, icon: iconOption, iconOnly, activeStyle }) {
  const { UI, theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
  const t = { ...reportIssueTheme, ...getComponentTheme(themeFromContext, 'qa.reportIssue') }
  // The signed-in user from AuthContext, as UserMenu reads it: CMSContext's copy can stay the boot-time
  // placeholder (isAuthenticating) on a first load, which would keep the widget hidden.
  const { user } = useAuth() || {}
  const { sitePatterns, pattern, type, app, apiLoad: cmsApiLoad } = React.useContext(CMSContext) || {}
  const qaTracking = React.useMemo(() => pageTracking({ sitePatterns, pattern, type }), [sitePatterns, pattern, type])
  const { item: page, apiLoad: pageApiLoad, apiUpdate } = React.useContext(PageContext) || {}
  const apiLoad = pageApiLoad || cmsApiLoad
  const signedIn = !!user?.authed && !user?.isAuthenticating
  const slug = page?.url_slug || ''
  const [covering, setCovering] = React.useState(null)
  const [open, setOpen] = React.useState(false)

  React.useEffect(() => {
    setCovering(null)
    if (!signedIn || !qaTracking?.installs?.length || !apiLoad) return
    let live = true
    findCoveringSite({
      installs: qaTracking.installs,
      patternKeys: qaTracking.patternKeys,
      slug,
      loadSites: (install, refs) => {
        if (!coveredSitesByInstall.has(install.id)) {
          const read = datasetRows(apiLoad, app, refs.patterns, COVERED_SITE_COLUMNS)
          coveredSitesByInstall.set(install.id, read.catch((e) => {
            coveredSitesByInstall.delete(install.id)
            throw e
          }))
        }
        return coveredSitesByInstall.get(install.id)
      },
    })
      .then((found) => { if (live) setCovering(found) })
      .catch((e) => console.warn('Report an issue: reading the QA install failed', e))
    return () => { live = false }
  }, [signedIn, qaTracking, slug, app])

  const form = React.useMemo(() => (covering ? intakeForm(covering.install) : null), [covering])

  if (!covering || !UI) return null
  const { Button, Icon } = UI
  const words = iconOnly ? '' : (labelOption || form.text.button)
  const tooltip = labelOption || form.text.button || form.text.title

  return (
    <>
      <Button activeStyle={activeStyle ?? (words ? t.buttonStyle : t.iconButtonStyle)} onClick={() => setOpen(true)} title={tooltip} aria-label={tooltip}>
        <Icon icon={iconOption || form.icon} className={t.icon} />
        {words ? <span className={t.label}>{words}</span> : null}
      </Button>
      {open ? (
        <ReportIssueForm
          open={open}
          setOpen={setOpen}
          tickets={covering.refs.tickets}
          form={form}
          fields={intakeFields(covering.install)}
          site={covering.site}
          page={page}
          app={app}
          user={user}
          apiLoad={apiLoad}
          apiUpdate={apiUpdate}
        />
      ) : null}
    </>
  )
}
