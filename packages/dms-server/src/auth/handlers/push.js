/**
 * Web Push handlers (src/push/index.js; web-push-and-write-hook.md).
 * Each function takes (db, body) where body is req.body from Express.
 */

const { verifyAndGetUserData } = require('./auth');
const push = require('../../push');

/** POST /push/key — the server's VAPID public key, or null when push is not set up. Open. */
async function pushKey() {
  return { publicKey: push.publicKey() };
}

/** POST /push/subscribe — store this device for the signed-in user under a topic. */
async function pushSubscribe(db, { token, subscription, topic, url, label }) {
  const user = await verifyAndGetUserData(db, token);
  if (!push.enabled()) throw new Error('Push notifications are not set up on this server.');
  await push.subscribe(db, user.email, { subscription, topic, url, label });
  return { ok: true };
}

/**
 * POST /push/unsubscribe — drop a device, from one topic or (no topic) from all. Needs no token: the
 * endpoint itself is the device's secret, and a device signing out has no token left to send.
 */
async function pushUnsubscribe(db, { endpoint, topic }) {
  return { ok: true, topics: await push.unsubscribe(db, { endpoint, topic }) };
}

/** POST /push/devices — the signed-in user's devices under a topic. */
async function pushDevices(db, { token, topic }) {
  const user = await verifyAndGetUserData(db, token);
  return { devices: await push.devices(db, user.email, topic) };
}

/** POST /push/devices/remove — the signed-in user removes one of their own devices. */
async function pushDeviceRemove(db, { token, endpoint, topic }) {
  const user = await verifyAndGetUserData(db, token);
  const mine = (await push.devices(db, user.email, topic)).some(d => d.endpoint === endpoint);
  if (!mine) throw new Error('No such device.');
  return { ok: true, topics: await push.unsubscribe(db, { endpoint, topic }) };
}

/** POST /push/test — a test notification to the signed-in user's devices under a topic. */
async function pushTest(db, { token, topic, title, body, url }) {
  const user = await verifyAndGetUserData(db, token);
  if (!push.enabled()) throw new Error('Push notifications are not set up on this server.');
  const sent = await push.sendToUser({
    email: user.email, topic,
    payload: { title: String(title || 'Test notification').slice(0, 100), body: String(body || '').slice(0, 200), tag: `${topic}:test` },
    // `url` is a path under the page the device subscribed from (e.g. a settings page)
    urlFor: s => s.url && url ? `${String(s.url).replace(/\/+$/, '')}/${String(url).replace(/^\/+/, '')}` : s.url,
  }, db);
  return { sent };
}

module.exports = { pushKey, pushSubscribe, pushUnsubscribe, pushDevices, pushDeviceRemove, pushTest };
