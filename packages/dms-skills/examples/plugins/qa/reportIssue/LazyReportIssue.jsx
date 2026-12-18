// The "Report an issue" nav widget for entries that don't load the plugins up front (the islands browser entry;
// registered by src/widgets.js). It fetches the real widget on first render. ReportIssue itself renders
// nothing until it has found the QA install covering the page, so the server's HTML and this first render agree.
import React from 'react'

let loaded = null

export default function LazyReportIssue(props) {
  const [Comp, setComp] = React.useState(() => loaded)
  React.useEffect(() => {
    if (Comp) return
    import('./ReportIssue').then((m) => { loaded = m.default; setComp(() => m.default) })
  }, [Comp])
  return Comp ? <Comp {...props} /> : null
}
