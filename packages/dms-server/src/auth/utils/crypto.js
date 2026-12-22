const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const DEV_SECRET = 'dms-dev-secret-change-in-production';
const JWT_SECRET = process.env.JWT_SECRET || DEV_SECRET;

/** What is wrong with this server's signing secret, or null. Said at startup (index.js); it never stops the server. */
const secretProblem = (secret = process.env.JWT_SECRET) =>
  !secret || secret === DEV_SECRET ? 'JWT_SECRET is not set: sign-ins are signed with the development default, which is public'
    : secret.length < 16 ? 'JWT_SECRET is shorter than 16 characters'
    : null;
// 30 days: a session renews every time the client checks it (POST /auth signs a fresh token), so this is how long
// a device stays signed in UNUSED. Sign-out-everywhere bumps users.session_version (auth-sessions-renew-on-use.md).
const JWT_EXPIRY = process.env.JWT_EXPIRY || '30d';

const hashPassword = (password) => bcrypt.hashSync(password, 10);

const comparePassword = (password, hash) => bcrypt.compareSync(password, hash);

const signToken = (payload, expiresIn = JWT_EXPIRY) =>
  new Promise((resolve, reject) => {
    jwt.sign(payload, JWT_SECRET, { expiresIn }, (err, token) => {
      if (err) reject(err);
      else resolve(token);
    });
  });

const verifyToken = (token) =>
  new Promise((resolve, reject) => {
    jwt.verify(token, JWT_SECRET, (err, decoded) => {
      if (err) reject('Token cannot be verified');
      else resolve(decoded);
    });
  });

// A login token has to stop working when its user's password changes, so it carries a stamp of the password
// hash it was issued against. It used to carry the hash itself, which anyone holding the token (it lives in
// localStorage and the session cookie) could read and attack offline. The stamp is a keyed hash of it: it
// changes with the password and reveals nothing without the server's secret.
//
// The stamp also folds in the user's `session_version` (users.session_version): bumping it ("sign out of all
// devices") changes the stamp, so every token issued before stops verifying, with no password change. Version
// 0 (every user until they first sign out everywhere) gives the same stamp as before the version existed, so
// tokens issued before it shipped keep working.
const passwordStamp = (passwordHash, sessionVersion = 0) => {
  const v = Number(sessionVersion) || 0;
  const input = v ? `${passwordHash}:${v}` : String(passwordHash);
  return crypto.createHmac('sha256', JWT_SECRET).update(input).digest('base64url').slice(0, 22);
};

// `expiresIn` (seconds or a jsonwebtoken string): the OAuth token endpoint (auth/oauth.js) signs shorter ones
const createUserToken = (email, passwordHash, project = null, sessionVersion = 0, expiresIn = JWT_EXPIRY) =>
  signToken({ email: email.toLowerCase(), pw: passwordStamp(passwordHash, sessionVersion), project }, expiresIn);

/** Was this decoded login token issued against the user's current password and session version? */
const tokenMatchesPassword = (decoded, passwordHash, sessionVersion = 0) => {
  if (!decoded || !passwordHash) return false;
  if (decoded.pw) return decoded.pw === passwordStamp(passwordHash, sessionVersion);
  // tokens issued before the stamp carry the hash itself; accepted until they expire (JWT_EXPIRY).
  // Remove this branch one release after the stamp ships. Signing out everywhere refuses them too.
  return !(Number(sessionVersion) || 0) && decoded.password === passwordHash;
};

// ---- Password reset codes (handlers/auth.js passwordReset / passwordResetConfirm)
// A forgotten password is replaced with a code from the account's own inbox, never before. The code is
// not stored: it is a keyed hash of the account's current password hash and session version and of the
// half hour it was made in. So it stops working once the password changes (single use), and after the
// next half hour ends (30 to 60 minutes).
const RESET_SLICE_MS = 30 * 60 * 1000;
const RESET_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789'; // no 0/O, 1/I/L, U
const resetCodeAt = (email, passwordHash, sessionVersion, slice) => {
  const mac = crypto.createHmac('sha256', JWT_SECRET)
    .update(`password-reset|${String(email).toLowerCase()}|${passwordHash}|${Number(sessionVersion) || 0}|${slice}`).digest();
  let code = '';
  for (let i = 0; i < 8; i++) code += RESET_ALPHABET[mac[i] % RESET_ALPHABET.length];
  return code;
};
/** The reset code for an account now. */
const resetCode = (email, passwordHash, sessionVersion = 0, now = Date.now()) =>
  resetCodeAt(email, passwordHash, sessionVersion, Math.floor(now / RESET_SLICE_MS));
/** Whether `code` is the account's reset code for this half hour or the one before. Spaces, dashes and case are ignored. */
const resetCodeMatches = (code, email, passwordHash, sessionVersion = 0, now = Date.now()) => {
  const given = Buffer.from(String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));
  const slice = Math.floor(now / RESET_SLICE_MS);
  return [slice, slice - 1].some((s) => {
    const want = Buffer.from(resetCodeAt(email, passwordHash, sessionVersion, s));
    return given.length === want.length && crypto.timingSafeEqual(given, want);
  });
};

const passwordGen = () => {
  const numbers = '0123456789';
  const lowers = 'abcdefghijklmnopqrstuvwxyz';
  const uppers = lowers.toUpperCase();
  const specials = '!@#%&?';
  const pick = (s) => s[Math.floor(Math.random() * s.length)];

  const s = [pick(specials), pick(specials), pick(specials)];
  return [
    ...s,
    pick(numbers), pick(numbers), pick(numbers),
    pick(lowers), pick(uppers), pick(lowers), pick(uppers), pick(lowers),
    pick(numbers), pick(numbers), pick(numbers),
    ...s.reverse()
  ].join('');
};

module.exports = {
  secretProblem,
  hashPassword,
  comparePassword,
  signToken,
  verifyToken,
  createUserToken,
  tokenMatchesPassword,
  passwordGen,
  resetCode,
  resetCodeMatches,
  JWT_SECRET,
  JWT_EXPIRY,
};
