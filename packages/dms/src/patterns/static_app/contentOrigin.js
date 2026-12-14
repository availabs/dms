// Where the server serves app files from: another origin than the page's (dms-server src/app_content,
// `GET /_app_content/origin`). Asked once per API host; `null` when the server has none set up.
const asked = new Map()

export function contentOriginFor(apiHost = '') {
  const key = apiHost || ''
  if (!asked.has(key)) {
    asked.set(key, fetch(`${key}/_app_content/origin`)
      .then(r => (r.ok ? r.json() : null))
      .then(j => (j && typeof j.origin === 'string' && /^https?:\/\/[^/]+$/.test(j.origin) ? j.origin : null))
      .catch(() => { asked.delete(key); return null }))
  }
  return asked.get(key)
}
