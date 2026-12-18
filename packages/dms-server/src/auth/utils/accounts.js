/**
 * Creating an account with a known password, and setting an account's password: the one implementation
 * of each. Called by the site-verb routes (`/user/create`, `/user/password/set`), the platform routes
 * (`/create/user`, `/password/force`) and the local command (`scripts/local-user.js`); each caller does
 * its own check first. Nothing here returns or logs a password.
 * Task: planning/tasks/completed/auth-create-user-and-set-password-verbs.md (library planning).
 */
const q = require('./queries');
const { hashPassword } = require('./crypto');

const MIN_PASSWORD_LENGTH = 10;

/** Throws unless `password` is a string of at least MIN_PASSWORD_LENGTH characters. */
function checkPassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`A password needs at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
}

/**
 * Creates the account `email` with `password`, in `group`. Refuses an email that already has an account:
 * this is never a second way to set a password.
 * @param {object} db - the auth database
 * @param {{ email: string, password: string, group: string, project?: string, by: string }} opts -
 *   `project`: an open signup request of the email there is marked accepted; `by`: who did it, for `created_by`
 * @returns {Promise<string>} the email as stored
 */
async function createAccount(db, { email, password, group, project = null, by }) {
  email = String(email || '').trim().toLowerCase();
  if (!email) throw new Error('An email is required.');
  const { rows } = await q.getUserByEmail(db, email);
  if (rows[0]) throw new Error(`${email} already has an account. Add them to a group instead.`);
  const passwordHash = hashPassword(password);
  await db.withTransaction(async (tx) => {
    await q.createUser(tx, email, passwordHash);
    await q.assignUserToGroup(tx, email, group, by);
    if (project) {
      await tx.query(
        "UPDATE signup_requests SET state = 'accepted', resolved_by = $1 WHERE user_email = $2 AND project_name = $3",
        [by, email, project]);
    }
  });
  return email;
}

/**
 * Sets the password of the account `email` and ends its sessions (a token carries a stamp of the
 * password and of `session_version`, so both changes make every token it holds stop verifying).
 * @returns {Promise<string>} the email as stored
 */
async function setAccountPassword(db, { email, password }) {
  email = String(email || '').trim().toLowerCase();
  const { rows } = await q.getUserByEmail(db, email);
  if (!rows[0]) throw new Error('Unknown email.');
  const passwordHash = hashPassword(password);
  await db.withTransaction(async (tx) => {
    await q.updateUserPassword(tx, email, passwordHash);
    await q.bumpSessionVersion(tx, email);
  });
  return email;
}

module.exports = { MIN_PASSWORD_LENGTH, checkPassword, createAccount, setAccountPassword };
