import React from 'react'
import { ThemeContext, getComponentTheme } from '../../ui/useTheme'
import { getParent } from '../../utils/type-utils'
import { appViewTheme } from './AppView.theme'
import { MANIFEST_PATH, parseManifest, whereDataEquals } from './appFiles'
import { contentOriginFor } from './contentOrigin'
import { StaticAppContext } from './context'
import {
  BRIDGE_TAG, BRIDGE_VERSION, acceptMessage, handleRequest, errorReply, toAppUser,
} from './bridgeHost'

// The app, in a sandboxed frame on the content origin, and the host half of its bridge (./bridgeHost.js).
//
// The frame is drawn only in the browser, after the content origin is known: a server render of this route
// holds no frame and runs none of the app's code. The app's manifest (`dms-app.json`) is the one file row this
// route loads; it says the entry file and the row kinds the app may use.
export default function AppView({ dataItems, apiLoad, apiUpdate, user, format }) {
  const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
  const { API_HOST = '' } = React.useContext(StaticAppContext) || {}
  const t = { ...appViewTheme, ...getComponentTheme(themeFromContext, 'static_app.appView') }

  const app = format?.app
  // the format's type is `<instance>|file`: the pattern instance is its parent segment
  const instance = getParent(format?.type || '')
  const recordFormat = (format?.registerFormats || []).find(f => /\|record$/.test(f?.type || ''))
  const manifestRow = (Array.isArray(dataItems) ? dataItems : []).find(r => r?.path === MANIFEST_PATH && r.id !== 'no-access')
  const { manifest, problem } = parseManifest(manifestRow)
  const kindsKey = (manifest?.kinds || []).join(',')

  const [contentOrigin, setContentOrigin] = React.useState(undefined)
  React.useEffect(() => {
    let live = true
    contentOriginFor(API_HOST).then(o => { if (live) setContentOrigin(o) })
    return () => { live = false }
  }, [API_HOST])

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

  const src = React.useMemo(() => (contentOrigin && manifest && app && instance
    ? `${contentOrigin}/_app/${encodeURIComponent(app)}/${encodeURIComponent(instance)}/${manifest.entry}`
    : null), [contentOrigin, manifest?.entry, app, instance])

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
