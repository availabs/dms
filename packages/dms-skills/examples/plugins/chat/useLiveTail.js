import React from 'react'
import { channelType } from './channels.js'

/**
 * The live tail: new messages arriving over the sync WebSocket.
 *
 * Three facts about that socket shape this hook, all of them measured rather than assumed
 * (chat-pattern-implementation.md, Phase 0):
 *
 * 1. **A broadcast is a trigger, not a payload.** `ws.js`'s `stripSplitRowData` removes `data`
 *    from a split-row change and sets `dataOmitted: true`, so a message's body never arrives on
 *    the socket. We learn an id and re-read the window (19 ms) — never "append the item".
 * 2. **Subscriptions are filters, and ours has to be added.** A client that holds ANY pattern
 *    subscription only receives types matching one of them, and `sync-manager` subscribes for the
 *    patterns IT loaded — which never includes chat's, since this pattern reads through falcor
 *    directly. So we send our own `subscribe` frames on the shared socket. The server keeps a set,
 *    so this adds to the tab's filters rather than replacing them.
 * 3. **There is no catch-up for messages.** `/sync/delta` excludes `:data` types, so a missed
 *    broadcast is missed for good — the mirror cannot heal it. Hence the re-read on reconnect and
 *    on tab-visible, which is a correctness requirement here and not an optimisation.
 *
 * Since Phase 3 each channel is a source of its own, so a message type is `<sourceSlug>|<viewId>:data`
 * and the server's filter (`typeMatchesPattern`: equal, or `pattern|…`) needs one subscription per
 * channel the reader holds. `sourceSlugs` is that list; a channel made while the tab is open is
 * subscribed when the list grows.
 */
const send = (ws, app, pattern) => {
  if (!ws || ws.readyState !== 1) return
  ws.send(JSON.stringify({ type: 'subscribe', app, pattern }))
}

export function useLiveTail({ app, instance, sourceSlugs = [], enabled = true, onMessage, onChannelRow, onResync }) {
  // keep the callbacks in a ref: the socket handler is attached once, and re-attaching it on every
  // render would churn listeners on the shared socket
  const cbs = React.useRef({ onMessage, onChannelRow, onResync })
  cbs.current = { onMessage, onChannelRow, onResync }
  const slugs = React.useRef(new Set())
  const socketRef = React.useRef(null)
  const slugKey = [...sourceSlugs].filter(Boolean).sort().join(',')

  // a new channel in the list: subscribe to it on the live socket (the attach below covers reconnects)
  React.useEffect(() => {
    const next = new Set(slugKey.split(',').filter(Boolean))
    for (const s of next) if (!slugs.current.has(s)) send(socketRef.current, app, s)
    slugs.current = next
  }, [app, slugKey])

  React.useEffect(() => {
    if (!enabled || typeof window === 'undefined') return

    const rowType = channelType(instance)       // <instance>|channel  (and |member, same prefix)
    let socket = null

    const subscribe = ws => {
      if (!ws || ws.readyState !== 1) return
      for (const pattern of [...slugs.current, rowType]) send(ws, app, pattern)
    }

    const onSocketMessage = e => {
      let msg
      try { msg = JSON.parse(e.data) } catch { return }
      if (msg?.type !== 'change' || !msg.item?.type) return
      const { type, id } = msg.item
      if (type.endsWith(':data') && slugs.current.has(type.split('|')[0])) {
        cbs.current.onMessage?.({ messageType: type, id: +id, action: msg.action })
      } else if (type === rowType || type.startsWith(`${rowType.split('|')[0]}|`)) {
        cbs.current.onChannelRow?.({ type, id: +id, action: msg.action })
      }
    }

    // The sync API is published on `globalThis.__dmsSyncAPI` by dmsSiteFactory AFTER initSync
    // resolves, which is usually later than this effect's first run — so wait for it instead of
    // bailing once. (Bailing is what made the first version silently tailless: the hook ran,
    // found nothing, and never looked again. The socket was connected the whole time.)
    let off = null
    let waiting = null
    const attach = sync => {
      off = sync.onWSChange(ws => {
        if (socket === ws) return
        if (socket) socket.removeEventListener('message', onSocketMessage)
        socket = ws
        socketRef.current = ws
        if (!ws) return
        ws.addEventListener('message', onSocketMessage)
        subscribe(ws)
        // a reconnect means we may have missed broadcasts that delta will never replay (fact 3)
        cbs.current.onResync?.('reconnect')
      })
    }

    const sync = window.__dmsSyncAPI
    if (sync?.onWSChange) {
      attach(sync)
    } else {
      // sync may also be OFF entirely (VITE_DMS_SYNC unset) — then this simply never fires and
      // the pattern works without a tail, which is the correct degraded behaviour.
      waiting = setInterval(() => {
        const api = window.__dmsSyncAPI
        if (!api?.onWSChange) return
        clearInterval(waiting); waiting = null
        attach(api)
      }, 250)
    }

    // same reasoning for a tab that was hidden: the socket may have been a zombie
    const onVisible = () => { if (document.visibilityState === 'visible') cbs.current.onResync?.('visible') }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      if (waiting) clearInterval(waiting)
      if (socket) socket.removeEventListener('message', onSocketMessage)
      socketRef.current = null
      off?.()
    }
  }, [app, instance, enabled])
}

export default useLiveTail
