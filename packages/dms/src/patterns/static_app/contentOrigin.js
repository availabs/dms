// Where the server serves app files from: another origin than the page's (dms-server src/app_content,
// `GET /_app_content/origin`). With per-app origins (DMS_APP_CONTENT_ORIGIN a template, publish-to-the-hub.md
// D5) each app has its own, so the app and instance are part of the question. Asked once per API host and app;
// `null` when the server has none for it.
const asked = new Map()

export function contentOriginFor(apiHost = '', { app, instance } = {}) {
  const key = `${apiHost || ''}\n${app || ''}\n${instance || ''}`
  if (!asked.has(key)) {
    const q = app ? `?app=${encodeURIComponent(app)}&instance=${encodeURIComponent(instance || '')}` : ''
    asked.set(key, fetch(`${apiHost || ''}/_app_content/origin${q}`)
      .then(r => (r.ok ? r.json() : null))
      .then(j => (j && typeof j.origin === 'string' && /^https?:\/\/[^/]+$/.test(j.origin) ? j.origin : null))
      .catch(() => { asked.delete(key); return null }))
  }
  return asked.get(key)
}

/**
 * What the app page frames (dms-server src/app_content/releases.js, `GET /_dms/apps/:app/static/:instance/live`):
 * `{ origin, published, version, manifest }`, or null from a server without releases (then the working files
 * are what the content origin serves, as before).
 */
export async function liveAppFor(apiHost = '', { app, instance, fetcher = fetch } = {}) {
  try {
    const r = await fetcher(`${apiHost || ''}/_dms/apps/${encodeURIComponent(app)}/static/${encodeURIComponent(instance)}/live`)
    if (r.status === 404) {
      const j = await r.json().catch(() => null)
      // a server that knows the route says which app it didn't find; one that doesn't, isn't new enough
      return j && typeof j.error === 'string' && /^No app /.test(j.error) ? { missing: true } : null
    }
    if (!r.ok) return null
    const j = await r.json()
    return j && typeof j === 'object' ? j : null
  } catch {
    return null
  }
}
