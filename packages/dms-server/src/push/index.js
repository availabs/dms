'use strict';
/**
 * Web Push: notifications that reach a device with the site closed or the phone locked
 * (src/dms/planning/tasks/current/web-push-and-write-hook.md).
 *
 * A SUBSCRIPTION is what a browser's PushManager hands back for one device: an endpoint at the browser
 * vendor's push service and two keys. It is stored in the auth database (`push_subscriptions`), one row
 * per device per TOPIC, under the signed-in user's email. A topic is a string the caller owns
 * (e.g. a chat install, `chat:<app>:<instance>`); the library never reads it, only matches it. `url` is
 * the page the device subscribed from, so a sender can build a link back to the right site.
 *
 * A subscription belongs to the DEVICE, not to the session: a push reaches it whether or not the
 * reader's token is still valid. Signing out on that device drops it (the client calls /push/unsubscribe
 * with the endpoint; patterns/auth/pages/authLogout.jsx). The endpoint is the capability: whoever holds it
 * can push to the device, so it is only ever shown to its own user.
 *
 * Keys: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (documentation/dms-server-env.md). Without all
 * three, push is off: /push/key answers `publicKey: null` and nothing is sent.
 */
const webpush = require('web-push');
const { getDb } = require('../db');

const MAX_PER_USER_TOPIC = 20;   // devices per user per topic; the oldest goes first
const TOPIC = /^[\w:.+-]{1,200}$/;

function vapid() {
  const publicKey = process.env.VAPID_PUBLIC_KEY, privateKey = process.env.VAPID_PRIVATE_KEY, subject = process.env.VAPID_SUBJECT;
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
}
const enabled = () => !!vapid();
const publicKey = () => vapid()?.publicKey || null;

const authDb = () => getDb(process.env.DMS_AUTH_DB_ENV || 'auth-sqlite');
const bad = (message) => Object.assign(new Error(message), { status: 400 });

function checkTopic(topic) {
  if (typeof topic !== 'string' || !TOPIC.test(topic)) throw bad('A push topic is letters, digits and : . + - _ (up to 200).');
  return topic;
}

/** The parts of a PushSubscription (its toJSON()) this server keeps, checked. */
function checkSubscription(sub) {
  const endpoint = sub?.endpoint, p256dh = sub?.keys?.p256dh, auth = sub?.keys?.auth;
  let u;
  try { u = new URL(endpoint); } catch { throw bad('A push subscription needs its endpoint.'); }
  if (u.protocol !== 'https:' || endpoint.length > 1000) throw bad('A push endpoint is an https address.');
  if (typeof p256dh !== 'string' || typeof auth !== 'string' || p256dh.length > 200 || auth.length > 100) throw bad('A push subscription needs its keys.');
  return { endpoint, p256dh, auth };
}

function checkUrl(url) {
  if (url == null || url === '') return null;
  let u;
  try { u = new URL(url); } catch { throw bad('The page address is not a URL.'); }
  if (!/^https?:$/.test(u.protocol) || url.length > 500) throw bad('The page address is an http(s) address.');
  return url;
}

/** Store this device for `email` under `topic` (replacing what the same device stored before). */
async function subscribe(db, email, { subscription, topic, url = null, label = null }) {
  const { endpoint, p256dh, auth } = checkSubscription(subscription);
  checkTopic(topic);
  const page = checkUrl(url);
  const name = label == null ? null : String(label).slice(0, 100);
  await db.query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND topic = $2', [endpoint, topic]);
  await db.query(
    `INSERT INTO push_subscriptions (endpoint, topic, user_email, p256dh, auth, url, label)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [endpoint, topic, email, p256dh, auth, page, name]
  );
  // a user who keeps subscribing new browsers keeps the newest MAX_PER_USER_TOPIC
  const { rows } = await db.query(
    'SELECT endpoint FROM push_subscriptions WHERE user_email = $1 AND topic = $2 ORDER BY created_at DESC, endpoint',
    [email, topic]
  );
  for (const r of rows.slice(MAX_PER_USER_TOPIC)) {
    await db.query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND topic = $2', [r.endpoint, topic]);
  }
}

/** Drop a device: from one topic, or (no topic) from every one. Resolves with the topics it still has. */
async function unsubscribe(db, { endpoint, topic = null }) {
  if (typeof endpoint !== 'string' || !endpoint) throw bad('Which device? (its endpoint)');
  if (topic) await db.query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND topic = $2', [endpoint, checkTopic(topic)]);
  else await db.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
  const { rows } = await db.query('SELECT topic FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
  return rows.map(r => r.topic);
}

/** A user's devices under one topic, newest first. */
async function devices(db, email, topic) {
  const { rows } = await db.query(
    `SELECT endpoint, url, label, created_at FROM push_subscriptions
     WHERE user_email = $1 AND topic = $2 ORDER BY created_at DESC`,
    [email, checkTopic(topic)]
  );
  return rows;
}

/** Whether `email` has any device under `topic` (a sender's cheap check before doing any work). */
async function hasDevices(email, topic, db = authDb()) {
  if (!email || !vapid()) return false;
  const { rows } = await db.query('SELECT 1 AS one FROM push_subscriptions WHERE user_email = $1 AND topic = $2 LIMIT 1', [email, checkTopic(topic)]);
  return rows.length > 0;
}

/** user id -> email, for the ids a caller knows people by (DMS rows store auth user ids). */
async function emailsByUserId(ids, db = authDb()) {
  const want = [...new Set(ids.map(Number).filter(Number.isFinite))];
  if (!want.length) return {};
  const { rows } = await db.query(`SELECT id, email FROM users WHERE id IN (${want.map((_, i) => `$${i + 1}`).join(', ')})`, want);
  return Object.fromEntries(rows.map(r => [String(r.id), r.email]));
}

/**
 * Send `payload` (an object; the service worker shows `title`, `body`, `tag`, `url`, `icon`) to every
 * device `email` has under `topic`. `urlFor(subscription)` may give each device its own link (the
 * page it subscribed from). A device the push service no longer knows (404 / 410) is removed.
 * Resolves with how many devices took it. Never throws for a single device's failure.
 */
async function sendToUser({ email, topic, payload, urlFor = null, ttl = 60 * 60, urgency = 'normal' }, db = authDb()) {
  const keys = vapid();
  if (!keys || !email) return 0;
  const { rows } = await db.query(
    'SELECT endpoint, p256dh, auth, url FROM push_subscriptions WHERE user_email = $1 AND topic = $2',
    [email, checkTopic(topic)]
  );
  let sent = 0;
  for (const s of rows) {
    const body = JSON.stringify(urlFor ? { ...payload, url: urlFor(s) || payload.url } : payload);
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        body,
        { vapidDetails: keys, TTL: ttl, urgency, timeout: 10000 }
      );
      sent++;
    } catch (e) {
      if (e?.statusCode === 404 || e?.statusCode === 410) {
        await db.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [s.endpoint]);
        console.log(`[push] removed a device the push service no longer knows (${e.statusCode}) for ${email}`);
      } else {
        console.warn(`[push] send to a device of ${email} failed: ${e?.statusCode || ''} ${e?.body || e?.message || e}`);
      }
    }
  }
  return sent;
}

module.exports = { enabled, publicKey, subscribe, unsubscribe, devices, hasDevices, sendToUser, emailsByUserId, checkTopic };
