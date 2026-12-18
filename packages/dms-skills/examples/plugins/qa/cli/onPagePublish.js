import { trackPublishedPage } from '../tracking.js'

// The qa type's hook for `dms page publish` (the CLI loads it from its `pagePublishHook` config, or
// DMS_PAGE_PUBLISH_HOOK): adds the just-published page to the site's QA installs that cover its
// pattern, as the page editor's Publish does (../publish.js). Plain Node ESM: it imports only
// tracking.js, and takes everything else from the CLI's `helpers`. The live URL is the page's path on
// its pattern's mount; the CLI can't tell the host, so a pattern on its own subdomain gets none. What it
// did is `qa_tracked` in the command's output, a failure included.
export default async function onPagePublish({ falcor, config, pattern, page, helpers }) {
  const { resolvePattern, parseData, patternInstance, loadDatasetRows } = helpers
  try {
    const qaInstalls = (await resolvePattern(falcor, config))
      .map((p) => ({ ...parseData(p.data), id: p.id }))
      .filter((p) => p.pattern_type === 'qa')
    if (!qaInstalls.length) return {}
    const { name, base_url, subdomain } = parseData(pattern.data)
    const path = `/${[`${base_url || ''}`.replace(/^\/+|\/+$/g, ''), page.url_slug].filter(Boolean).join('/')}`
    const tracked = await trackPublishedPage({
      page, qaInstalls,
      patternKeys: [pattern.id, name, patternInstance(pattern)],
      url: !subdomain || subdomain === '*' ? path : undefined,
      loadRows: (ref, columns) => loadDatasetRows(falcor, { env: `${config.app}+${ref.slug}`, viewId: ref.view_id, columns, fresh: true }),
      createRow: (ref, data) => falcor.call(['dms', 'data', 'create'], [config.app, `${ref.slug}|${ref.view_id}:data`, data]),
    })
    return tracked.length ? { qa_tracked: tracked } : {}
  } catch (error) {
    return { qa_tracked: [{ error: `adding the page to its QA install failed: ${error.message}` }] }
  }
}
