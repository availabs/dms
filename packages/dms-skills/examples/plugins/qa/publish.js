import { pageTracking, trackPublishedPage } from './tracking.js'
import { datasetRows } from './datasets'

// The qa type's onPagePublish (patterns/registry.js): adds a just-published page to the installs that
// cover its pattern (tracking.js). Its reads go through the page's apiLoad (they skip falcor's cache, so
// a page another tab just added isn't added twice), and its row is created through apiUpdate with the
// pages dataset's format, as a section's add-row does. Returns [{install, page_key}], or nothing on a
// site without an install.
export async function trackOnPublish({ page, pattern, sitePatterns, type, app, baseUrl, apiLoad, apiUpdate }) {
  const tracking = pageTracking({ sitePatterns, pattern, type })
  if (!tracking) return []
  return trackPublishedPage({
    page, patternKeys: tracking.patternKeys, qaInstalls: tracking.installs,
    url: `${window.location.origin}${baseUrl}/${page.url_slug}`,
    loadRows: (ref, columns) => datasetRows(apiLoad, app, ref, columns),
    createRow: (ref, data) => apiUpdate({
      data,
      config: { format: { app, type: `${ref.slug}|${ref.view_id}:data`, isDms: true, source_id: ref.source_id, view_id: ref.view_id, env: `${app}+${ref.slug}` } },
    }),
  })
}
