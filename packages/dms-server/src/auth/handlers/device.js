/**
 * Browser-approval ("device") sign-in, for a program that must act as a user without ever holding their
 * password: the dms MCP server (packages/dms-mcp), `dms login` in the CLI.
 *
 *   1. The program asks: POST /device/start { project } → { device_code, user_code, verification_url,
 *      interval, expires_in }.
 *   2. The person opens verification_url (the auth pattern's /auth/device?code=<user_code>), signed in to the
 *      same project, and approves: POST /device/approve { token, user_code }. Or denies: /device/deny.
 *   3. The program polls POST /device/token { device_code } every `interval` seconds and gets
 *      { state: 'pending' | 'slow_down' | 'denied' | 'expired' } until { state: 'approved', user } carries a
 *      session token: the same kind /login signs, so signing out everywhere (session_version) revokes it.
 *
 * Pending codes live in the auth database (`device_codes`, sql/auth/auth_tables*.sql), not in memory: the
 * server may run more than one process, and an approval made on one must be seen by a poll on another.
 * Only a hash of the device code is stored (the poll's secret); the user code is short and is what the
 * person types or follows, so it is kept as it is, unique among live codes. Each code works once: a token
 * is handed out at most one time, then the row is deleted. Codes last DEVICE_TTL_S (10 minutes).
 *
 * Task: planning/tasks/current/dms-mcp-server.md (library planning).
 */
const crypto = require('crypto');
const q = require('../utils/queries');
const { createUserToken } = require('../utils/crypto');
const { verifyAndGetUserData } = require('./auth');

const DEVICE_TTL_S = 10 * 60;
const POLL_INTERVAL_S = 5;
// An approval page (or a script) guessing user codes: wrong codes counted per signed-in user, in memory, as
// the password-reset limits are (handlers/auth.js). A restart forgets the counts.
const WRONG_CODES_PER_USER = 10;
const STARTS_PER_IP = 30;
const LIMIT_WINDOW_MS = DEVICE_TTL_S * 1000;
const counts = new Map();
function underLimit(key, max, now = Date.now()) {
  if (counts.size > 50000) for (const [k, v] of counts) if (now - v.since > LIMIT_WINDOW_MS) counts.delete(k);
  const cur = counts.get(key);
  if (!cur || now - cur.since > LIMIT_WINDOW_MS) { counts.set(key, { since: now, n: 1 }); return true; }
  cur.n++;
  return cur.n <= max;
}

// 8 letters from an alphabet with nothing to confuse (no 0/O, 1/I/L, U), shown as XXXX-XXXX
const USER_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
const newUserCode = () => {
  const bytes = crypto.randomBytes(8);
  let code = '';
  for (let i = 0; i < 8; i++) code += USER_CODE_ALPHABET[bytes[i] % USER_CODE_ALPHABET.length];
  return code;
};
/** A user code as typed: spaces, dashes and case ignored. */
const normalizeUserCode = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const showUserCode = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;
const hashDeviceCode = (deviceCode) => crypto.createHash('sha256').update(String(deviceCode)).digest('hex');

const fail = (message, code) => Object.assign(new Error(message), code ? { code } : {});

async function deleteExpired(db, now = Date.now()) {
  await db.query('DELETE FROM device_codes WHERE expires_at < $1', [now]);
}

/** The live row a user code names, or null. */
async function rowForUserCode(db, userCode, now = Date.now()) {
  const code = normalizeUserCode(userCode);
  if (code.length !== 8) return null;
  const { rows } = await db.query('SELECT * FROM device_codes WHERE user_code = $1 AND expires_at >= $2', [code, now]);
  return rows[0] || null;
}

/**
 * POST /device/start — a program asks to sign in. No sign-in needed: the codes are worth nothing until a
 * signed-in person approves them.
 * @param {string} body.project - the auth project (the site's app) the token will be for
 * @param {string} [body.client_name] - what the approval page calls the program, e.g. "dms-mcp"
 * @param {string} [body.verification_base] - where the program's site serves the auth pattern's device page,
 *   e.g. http://127.0.0.1:4892/auth/device. The program shows this URL to its own user, so it may choose it;
 *   without one the answer has `verification_path` only.
 */
async function deviceStart(db, { project, client_name, verification_base, clientIp }) {
  if (!project) throw fail('project is required.');
  if (!(await q.getProjectCount(db, project))) throw fail(`Project ${project} does not exist.`);
  if (!underLimit(`start:${clientIp || ''}`, STARTS_PER_IP)) throw fail('Too many sign-in requests. Try again later.', 'rate_limited');
  const now = Date.now();
  await deleteExpired(db, now);

  const deviceCode = crypto.randomBytes(32).toString('base64url');
  let userCode;
  for (let tries = 0; ; tries++) {
    userCode = newUserCode();
    const { rows } = await db.query('SELECT 1 AS one FROM device_codes WHERE user_code = $1', [userCode]);
    if (!rows.length) break;
    if (tries > 5) throw fail('Could not make a sign-in code. Try again.');
  }
  const clientName = String(client_name || 'a program').slice(0, 80);
  await db.query(
    `INSERT INTO device_codes (device_code_hash, user_code, project_name, client_name, state, created_at, expires_at, poll_interval)
     VALUES ($1, $2, $3, $4, 'pending', $5, $6, $7)`,
    [hashDeviceCode(deviceCode), userCode, project, clientName, now, now + DEVICE_TTL_S * 1000, POLL_INTERVAL_S]
  );
  const verificationPath = `/device?code=${showUserCode(userCode)}`;
  const base = typeof verification_base === 'string' && /^https?:\/\//.test(verification_base) ? verification_base.replace(/\/+$/, '') : null;
  return {
    device_code: deviceCode,
    user_code: showUserCode(userCode),
    ...(base ? { verification_url: `${base}?code=${showUserCode(userCode)}` } : {}),
    verification_path: verificationPath,
    interval: POLL_INTERVAL_S,
    expires_in: DEVICE_TTL_S,
  };
}

/** The signed-in caller and the live code they name, both checked; shared by show, approve and deny. */
async function callerAndCode(db, body) {
  const userData = await verifyAndGetUserData(db, body.token);
  const row = await rowForUserCode(db, body.user_code);
  if (!row) {
    if (!underLimit(`wrong:${userData.email}`, WRONG_CODES_PER_USER)) throw fail('Too many wrong codes. Try again later.', 'rate_limited');
    throw fail('No sign-in request has this code, or it has expired.', 'unknown_code');
  }
  // the token says which project it was signed in to; a code is approved only from the same one
  if (userData.project !== row.project_name) throw fail(`This request is for ${row.project_name}. Sign in there to approve it.`, 'wrong_project');
  if (!(await q.hasProjectAccess(db, userData.email, row.project_name))) throw fail(`You do not have access to project ${row.project_name}.`, 'wrong_project');
  return { userData, row };
}

/** POST /device/show — what the approval page shows before the person decides. */
async function deviceShow(db, body) {
  const { row } = await callerAndCode(db, body);
  return {
    user_code: showUserCode(row.user_code),
    client_name: row.client_name,
    project: row.project_name,
    state: row.state,
    expires_in: Math.max(0, Math.round((Number(row.expires_at) - Date.now()) / 1000)),
  };
}

/** POST /device/approve — the signed-in person lets the program act as them. */
async function deviceApprove(db, body) {
  const { userData, row } = await callerAndCode(db, body);
  const { rowCount } = await db.query(
    `UPDATE device_codes SET state = 'approved', user_email = $1, session_version = $2
     WHERE device_code_hash = $3 AND state = 'pending'`,
    [userData.email, Number(userData.session_version) || 0, row.device_code_hash]
  );
  if (!rowCount) throw fail('This request was already answered.', 'answered');
  return { message: `Approved. ${row.client_name} can act as ${userData.email} on ${row.project_name}.` };
}

/** POST /device/deny — the signed-in person refuses; the program's next poll is told so. */
async function deviceDeny(db, body) {
  const { userData, row } = await callerAndCode(db, body);
  const { rowCount } = await db.query(
    `UPDATE device_codes SET state = 'denied', user_email = $1 WHERE device_code_hash = $2 AND state = 'pending'`,
    [userData.email, row.device_code_hash]
  );
  if (!rowCount) throw fail('This request was already answered.', 'answered');
  return { message: 'Denied.' };
}

/**
 * POST /device/token — the program's poll. At most once per `interval` seconds: a faster poll gets
 * `slow_down` and a longer interval, and changes nothing else.
 */
async function deviceToken(db, { device_code }) {
  if (!device_code) throw fail('device_code is required.');
  const hash = hashDeviceCode(device_code);
  const now = Date.now();
  const { rows } = await db.query('SELECT * FROM device_codes WHERE device_code_hash = $1', [hash]);
  const row = rows[0];
  if (!row || Number(row.expires_at) < now) {
    if (row) await db.query('DELETE FROM device_codes WHERE device_code_hash = $1', [hash]);
    return { state: 'expired' };
  }
  const interval = Number(row.poll_interval) || POLL_INTERVAL_S;
  const last = Number(row.last_poll_at) || 0;
  if (last && now - last < interval * 1000) {
    await db.query('UPDATE device_codes SET poll_interval = $1, last_poll_at = $2 WHERE device_code_hash = $3', [interval + 5, now, hash]);
    return { state: 'slow_down', interval: interval + 5 };
  }
  await db.query('UPDATE device_codes SET last_poll_at = $1 WHERE device_code_hash = $2', [now, hash]);

  if (row.state === 'pending') return { state: 'pending', interval };
  if (row.state === 'denied') {
    await db.query('DELETE FROM device_codes WHERE device_code_hash = $1', [hash]);
    return { state: 'denied' };
  }
  if (row.state !== 'approved') return { state: 'expired' };

  // Single use: whichever poll deletes the approved row is the one that gets the token.
  const { rowCount } = await db.query("DELETE FROM device_codes WHERE device_code_hash = $1 AND state = 'approved'", [hash]);
  if (!rowCount) return { state: 'expired' };
  const { rows: users } = await q.getUserByEmail(db, row.user_email);
  const user = users[0];
  // signed out everywhere (or the user removed) between the approval and this poll: no token
  if (!user || (Number(user.session_version) || 0) !== (Number(row.session_version) || 0)) return { state: 'denied' };
  if (!(await q.hasProjectAccess(db, user.email, row.project_name))) return { state: 'denied' };
  await q.logLogin(db, user.email, row.project_name);
  const token = await createUserToken(user.email, user.password, row.project_name, user.session_version);
  return { state: 'approved', token, user: { id: user.id, email: user.email, project: row.project_name } };
}

module.exports = {
  deviceStart, deviceShow, deviceApprove, deviceDeny, deviceToken,
  // for tests
  normalizeUserCode, hashDeviceCode, DEVICE_TTL_S, POLL_INTERVAL_S,
};
