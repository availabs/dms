/**
 * Web Push in the browser: subscribe this device, list and remove a user's devices, and drop this device
 * when its user signs out (dms-server src/push; planning/tasks/current/web-push-and-write-hook.md).
 *
 * The service worker is the site's own `/sw.js` (dms-server routes/appSettings), which shows what the
 * server pushes and opens its link on a tap. It is served only by a dms-server hosting the site, so on
 * any other host (Vite dev, a static build elsewhere) registering it fails and `subscribePush` says so.
 *
 * Every call takes `AuthAPI` (patterns/auth/api.js getAPI), whose `callAuthServer(path, body)` reaches the
 * auth routes. A TOPIC is the caller's own name for what the device subscribes to (e.g. one chat install);
 * one browser subscription serves every topic on the site.
 */

const SW_URL = '/sw.js'

const isIos = () => typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
const isStandalone = () => {
  try { return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true } catch { return false }
}

/**
 * What this browser can do: 'ok'; 'home-screen' (an iPhone or iPad in Safari: push needs the site added
 * to the Home Screen, iOS 16.4+); 'unsupported'.
 */
export function pushSupport() {
  if (typeof window === 'undefined') return 'unsupported'
  const ok = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  if (ok) return 'ok'
  return isIos() && !isStandalone() ? 'home-screen' : 'unsupported'
}

/** This browser's push subscription on this site, or null. */
export async function currentSubscription() {
  if (pushSupport() !== 'ok') return null
  try {
    const reg = await navigator.serviceWorker.getRegistration('/')
    return (await reg?.pushManager?.getSubscription()) || null
  } catch { return null }
}

const keyBytes = (b64url) => {
  const s = (b64url + '='.repeat((4 - b64url.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(s), c => c.charCodeAt(0))
}
const sameKey = (buf, b64url) => {
  if (!buf) return false
  const a = new Uint8Array(buf), b = keyBytes(b64url)
  return a.length === b.length && a.every((x, i) => x === b[i])
}

const answer = (res) => { if (res?.error) throw new Error(res.error); return res }

/**
 * Subscribe this device for the signed-in user under `topic`. Ask for notification permission first,
 * from a click (askPermission in the caller): browsers refuse a prompt that no gesture started.
 * `url` is the page a notification should lead back to (usually where the reader subscribed);
 * `label` names the device in the reader's list. Resolves with the subscription.
 */
export async function subscribePush(AuthAPI, { token, topic, url = null, label = null }) {
  if (pushSupport() !== 'ok') throw new Error('This browser cannot receive push notifications.')
  const { publicKey } = answer(await AuthAPI.callAuthServer('/push/key', {}))
  if (!publicKey) throw new Error('Push notifications are not set up on this server.')
  let reg
  try {
    reg = await navigator.serviceWorker.register(SW_URL)
    await navigator.serviceWorker.ready
  } catch {
    throw new Error('This site has no service worker here, so it cannot receive push notifications.')
  }
  let sub = await reg.pushManager.getSubscription()
  // made with another key (the server's keys were replaced): it can't be pushed to any more
  if (sub && !sameKey(sub.options?.applicationServerKey, publicKey)) {
    await sub.unsubscribe().catch(() => {})
    sub = null
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) })
  answer(await AuthAPI.callAuthServer('/push/subscribe', { token, subscription: sub.toJSON(), topic, url, label }))
  return sub
}

/**
 * Stop this device's pushes for `topic`. The browser's subscription itself is dropped once no topic uses
 * it any more.
 */
export async function unsubscribePush(AuthAPI, { topic }) {
  const sub = await currentSubscription()
  if (!sub) return
  const res = answer(await AuthAPI.callAuthServer('/push/unsubscribe', { endpoint: sub.endpoint, topic }))
  if (!res.topics?.length) await sub.unsubscribe().catch(() => {})
}

/** The signed-in user's devices under `topic`, newest first; `current` marks this one. */
export async function listPushDevices(AuthAPI, { token, topic }) {
  const [res, sub] = await Promise.all([AuthAPI.callAuthServer('/push/devices', { token, topic }), currentSubscription()])
  return (answer(res).devices || []).map(d => ({ ...d, current: !!sub && d.endpoint === sub.endpoint }))
}

/** Remove one of the signed-in user's devices (another browser, an old phone). */
export async function removePushDevice(AuthAPI, { token, topic, endpoint }) {
  answer(await AuthAPI.callAuthServer('/push/devices/remove', { token, topic, endpoint }))
  const sub = await currentSubscription()
  if (sub && sub.endpoint === endpoint) {
    const left = await AuthAPI.callAuthServer('/push/unsubscribe', { endpoint, topic }).catch(() => null)
    if (!left?.topics?.length) await sub.unsubscribe().catch(() => {})
  }
}

/** Ask the server to push a test notification to the user's devices under `topic`. Resolves with how many took it. */
export async function testPush(AuthAPI, { token, topic, title, body, url }) {
  return answer(await AuthAPI.callAuthServer('/push/test', { token, topic, title, body, url })).sent || 0
}

/**
 * Signing out: this device stops receiving pushes for anyone (every topic). Best effort; signing out
 * never waits on it failing.
 */
export async function dropPushOnSignOut(AuthAPI) {
  try {
    const sub = await currentSubscription()
    if (!sub) return
    await AuthAPI.callAuthServer('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {})
    await sub.unsubscribe().catch(() => {})
  } catch { /* nothing to drop */ }
}
