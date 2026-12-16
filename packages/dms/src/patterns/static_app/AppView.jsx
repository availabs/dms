import React from 'react'
import { ThemeContext, getComponentTheme } from '../../ui/useTheme'
import { getParent } from '../../utils/type-utils'
import { appViewTheme } from './AppView.theme'
import { MANIFEST_PATH, parseManifest, whereDataEquals } from './appFiles'
import { useSearchParams } from 'react-router'
import { contentOriginFor, liveAppFor } from './contentOrigin'
import { authHeaders } from '../../utils/authedFetch'
import { StaticAppContext } from './context'
import {
  BRIDGE_TAG, BRIDGE_VERSION, acceptMessage, handleRequest, errorReply, toAppUser,
} from './bridgeHost'

// The app, in a sandboxed frame on the content origin, and the host half of its bridge (./bridgeHost.js).
//
// The frame is drawn only in the browser, after the content origin is known: a server render of this route
// holds no frame and runs none of the app's code.
//
// What is framed (publish-to-the-hub.md, D4): the live release when the app has been published (its manifest
// from the server's `/live` answer, the frame on the version's immutable URL), else the working files (the
// manifest is the one file row this route loads). `?preview=working` on the page shows an editor the working
// files through a signed preview link (POST .../preview; refused to anyone without edit-app). The manifest says
// the entry file and the row kinds the app may use.
export default function AppView({ dataItems, apiLoad, apiUpdate, user, format }) {
  const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
  const { API_HOST = '' } = React.useContext(StaticAppContext) || {}
  const t = { ...appViewTheme, ...getComponentTheme(themeFromContext, 'static_app.appView') }

  const app = format?.app
  // the format's type is `<instance>|file`: the pattern instance is its parent segment
  const instance = getParent(format?.type || '')
  const recordFormat = (format?.registerFormats || []).find(f => /\|record$/.test(f?.type || ''))
  const manifestRow = (Array.isArray(dataItems) ? dataItems : []).find(r => r?.path === MANIFEST_PATH && r.id !== 'no-access')
  const [searchParams] = useSearchParams()
  const wantPreview = searchParams.get('preview') === 'working'

  // { origin, version, manifest (raw), previewUrl?, error? } once known; undefined while asking
  const [shown, setShown] = React.useState(undefined)
  const token = user?.token
  React.useEffect(() => {
    if (!app || !instance) return undefined
    let live = true
    const fetcher = (url, init = {}) => fetch(url, { ...init, headers: { ...authHeaders(user), ...(init.headers || {}) } })
    const base = `${API_HOST}/_dms/apps/${encodeURIComponent(app)}/static/${encodeURIComponent(instance)}`
    ;(async () => {
      if (wantPreview) {
        const r = await fetcher(`${base}/preview`, { method: 'POST' }).catch(() => null)
        const j = r ? await r.json().catch(() => ({})) : {}
        if (r && r.ok && typeof j.url === 'string') return { origin: new URL(j.url).origin, previewUrl: j.url }
        return { error: r && r.status === 401 ? "Sign in to preview this app's working files." : (j.error || "You can't preview this app's working files.") }
      }
      const info = await liveAppFor(API_HOST, { app, instance, fetcher })
      if (info && info.published) return { origin: info.origin || null, version: info.version, manifest: info.manifest || null, published: true }
      // never published, or a server without releases: the working files, from the app's own origin
      return { origin: info ? (info.origin || null) : await contentOriginFor(API_HOST, { app, instance }) }
    })().then(v => { if (live) setShown(v) })
    return () => { live = false }
  }, [API_HOST, app, instance, wantPreview, token])

  // the live release's manifest when published; else the working one
  const { manifest, problem } = shown?.published
    ? parseManifest(shown.manifest ? { content: JSON.stringify(shown.manifest) } : undefined)
    : parseManifest(manifestRow)
  const kindsKey = (manifest?.kinds || []).join(',')
  const contentOrigin = shown === undefined ? undefined : shown.origin || null

  const frameRef = React.useRef(null)
  // the latest of what a request is answered with, read by the one long-lived listener
  const latest = React.useRef({})
  latest.current = { user, apiLoad, apiUpdate, recordFormat, kinds: manifest?.kinds || [] }

  React.useEffect(() => {
    if (!contentOrigin || !recordFormat) return undefined
    const recordType = recordFormat.type
    const byKind = (kind) => ({
      format: recordFormat,
      children: [{ action: 'list', path: '/', filter: { options: whereDataEquals('kind', kind), fresh: true } }],
    })
    const reply = (msg) => frameRef.current?.contentWindow?.postMessage({ [BRIDGE_TAG]: BRIDGE_VERSION, ...msg }, contentOrigin)

    const onMessage = async (event) => {
      const req = acceptMessage(event, { contentOrigin, frameWindow: frameRef.current?.contentWindow })
      if (!req) return
      if (req.type === 'hello') { reply({ type: 'welcome' }); return }
      const { user: u, apiLoad: load, apiUpdate: update, kinds } = latest.current
      const api = {
        list: (kind) => load(byKind(kind), '/'),
        get: async (id) => (await load(byKind(req.kind), '/') || []).find(r => String(r.id) === String(id)) || null,
        create: (data) => update({ data, config: { format: recordFormat } }),
        update: (id, patch) => update({ data: { id, ...patch }, config: { format: recordFormat } }),
        remove: (id) => update({ data: { id }, config: { format: recordFormat }, requestType: 'delete' }),
      }
      try {
        const result = await handleRequest(req, { user: u, recordType, kinds, api })
        reply({ type: 'response', id: req.id, ok: true, result })
      } catch (e) {
        reply({ type: 'response', id: req.id, ok: false, error: errorReply(e, { signedIn: !!toAppUser(u) }) })
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [contentOrigin, recordFormat?.type, kindsKey])

  const src = React.useMemo(() => {
    if (!contentOrigin || !manifest || !app || !instance) return null
    const where = `${encodeURIComponent(app)}/${encodeURIComponent(instance)}/${manifest.entry}`
    if (shown?.previewUrl) return `${shown.previewUrl}${manifest.entry}`
    // a published version's files never change: framed on its own URL, cached for good
    if (shown?.published && shown.version) return `${contentOrigin}/_app_v/${shown.version}/${where}`
    return `${contentOrigin}/_app/${where}`
  }, [contentOrigin, manifest?.entry, app, instance, shown?.previewUrl, shown?.published, shown?.version])

  if (shown === undefined) return <div className={t.wrapper} />
  if (shown?.error) return <div className={t.wrapper}><p className={t.message}>{shown.error}</p></div>
  if (problem) return <div className={t.wrapper}><p className={t.message}>{problem} Upload the app's files with <code>dms app push</code>.</p></div>
  if (contentOrigin === null) return <div className={t.wrapper}><p className={t.message}>This server isn't set up to show apps. Set DMS_APP_CONTENT_PORT (or DMS_APP_CONTENT_ORIGIN) and restart it.</p></div>
  if (!src) return <div className={t.wrapper} />

  return (
    <div className={t.wrapper}>
      <iframe
        ref={frameRef}
        className={t.frame}
        src={src}
        title={manifest.name || instance}
        sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
        referrerPolicy="no-referrer"
        allow=""
      />
    </div>
  )
}
