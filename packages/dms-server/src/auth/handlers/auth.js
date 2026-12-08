/**
 * Core auth handlers.
 * Each function takes (db, body) where body is req.body from Express.
 * Returns result data on success, throws on failure.
 * The route layer catches errors and formats { error: message } responses.
 */

const {
  verifyToken,
  tokenMatchesPassword,
  comparePassword,
  hashPassword,
  createUserToken,
  signToken,
  passwordGen
} = require('../utils/crypto');
const q = require('../utils/queries');
const { sendEmail, buildEmailHtml } = require('../utils/email');
const { AUTH_USERS, authority, canManageGroupIn, platformAuthority, groupProjects } = require('../utils/permissions');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Verify JWT token and get raw user data from DB. Throws if invalid. */
// A token the server refuses (bad signature, expired, password changed, signed out everywhere, user gone),
// as opposed to a failure of the server itself. The route layer returns `code` with the error, so a client
// can tell "this token is dead: sign out" from "try again later" (auth/index.js, patterns/auth/api.js).
const invalidToken = () => Object.assign(new Error('Token could not be verified.'), { code: 'invalid_token' });

/** Verify JWT token and get raw user data from DB. Throws if invalid. */
async function verifyAndGetUserData(db, token) {
  let decoded;
  try { decoded = await verifyToken(token); } catch { throw invalidToken(); }
  const { rows } = await q.getUserByEmail(db, decoded.email);
  const userData = rows[0];
  if (!userData || !tokenMatchesPassword(decoded, userData.password, userData.session_version)) {
    throw invalidToken();
  }
  return { ...decoded, ...userData };
}

/** Build the full user object returned to clients on login/auth. */
async function buildUserObject(db, email, passwordHash, project, id, sessionVersion = 0) {
  const { rows: groups } = project
    ? await q.getUserGroups(db, email, project)
    : { rows: [] };
  const authLevel = project
    ? await q.getUserAuthLevel(db, email, project)
    : 0;
  const token = await createUserToken(email, passwordHash, project, sessionVersion);
  return {
    id,
    email,
    authLevel,
    token,
    project,
    groups: groups.map(g => g.name),
    meta: groups.map(g => ({ group: g.name, meta: g.meta, authLevel: g.auth_level })),
    authed: true,
  };
}

/** The level a group has in a project (0 when unlinked). */
async function groupLevel(db, group_name, project_name) {
  const { rows } = await db.query(
    'SELECT auth_level FROM groups_in_projects WHERE group_name = $1 AND project_name = $2',
    [group_name, project_name]
  );
  return rows.length ? +rows[0].auth_level || 0 : 0;
}

/**
 * Whether the caller may put users into `group_name` of `project_name` (signup accept, invite, admin
 * add user). Transition form: `auth-users` on the named auth row + the group manageable from it, or
 * level ≥ 5 and ≥ the group's level (task permissions-auth-users-and-signup).
 */
async function mayAddToGroup(db, userData, body, ctx, group_name, project_name) {
  const a = await authority(db, userData, { ...body, project: project_name }, ctx, { perm: AUTH_USERS, minLevel: 5 });
  if (a.byPermission && await canManageGroupIn(db, a.user, group_name, a.scope)) return true;
  // Auth levels are deprecated (2026-11-03): a grant on the DMS auth object is the only authority.
  return false;
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

const LOCKOUT_INTERVAL = "30 minutes";
const MAXIMUM_LOGIN_ATTEMPTS = 5;

/** POST /login — verify credentials, check project access, return user object */
async function login(db, { email, password, project, clientIp }) {
  if (!email || !password || !project) throw new Error('Email, password, and project are required.');
  email = email.toLowerCase();

// console.log("dms-server/auth/handlers/auth::login::clientIp", clientIp);

  const isLocked = await q.checkIfIpIsLocked(db, clientIp, LOCKOUT_INTERVAL, MAXIMUM_LOGIN_ATTEMPTS);
  if (isLocked) {
    await q.insertFailedLoginAttempt(db, clientIp);
    throw new Error(`You have failed to login after ${ MAXIMUM_LOGIN_ATTEMPTS } or more attempts and have been locked out for ${ LOCKOUT_INTERVAL }.`);
  }

  const { rows } = await q.getUserByEmail(db, email);
  const userData = rows[0];
  if (!userData || !comparePassword(password, userData.password)) {
    await q.insertFailedLoginAttempt(db, clientIp);
    throw new Error('Incorrect email or password.');
  }

  const hasAccess = await q.hasProjectAccess(db, email, project);
  if (!hasAccess) throw new Error(`You do not have access to project ${project}.`);

  await q.logLogin(db, email, project);
  return { user: await buildUserObject(db, email, userData.password, project, userData.id, userData.session_version) };
}

/** POST /auth — verify existing token, optionally switch project */
async function auth(db, { token, project = null }) {
  const userData = await verifyAndGetUserData(db, token);
  const targetProject = project || userData.project;

  const hasAccess = await q.hasProjectAccess(db, userData.email, targetProject);
  if (!hasAccess) throw new Error(`You do not have access to project ${targetProject}.`);

  return { user: await buildUserObject(db, userData.email, userData.password, targetProject, userData.id, userData.session_version) };
}

/** POST /signup/request — create or process a signup request */
async function signupRequest(db, { email, project, addToGroup, sendEmail = true }) {
  if (!email || !project) throw new Error('You must supply an email and project.');
  email = email.toLowerCase();

  // Check project exists
  const projectCount = await q.getProjectCount(db, project);
  if (!projectCount) throw new Error(`Project ${project} does not exist.`);

  // Check user doesn't already have access
  const hasAccess = await q.hasProjectAccess(db, email, project);
  if (hasAccess) throw new Error('You already have access to this project.');

  // Check no pending request
  const pendingCount = await q.getPendingSignupCount(db, email, project);
  if (pendingCount > 0) throw new Error('You already have a pending request for this project. Ask an administrator to complete your request.');

  // Self-signup may join only the project's public group (owner 2026-10-25).
  if (addToGroup) {
    if (addToGroup !== `${project} Public`) throw new Error(`Self-signup can only join ${project} Public.`);

    // Check if user already exists
    const { rows: existingUsers } = await q.getUserByEmail(db, email);
    const existingUser = existingUsers[0];

    if (existingUser) {
      // User exists — add directly to group
      await q.assignUserToGroup(db, email, addToGroup, 'signup-verified');
      const user = await buildUserObject(db, email, existingUser.password, project, existingUser.id);
      return { user };
    } else {
      // User doesn't exist — create awaiting request, generate verification token
      await db.query("DELETE FROM signup_requests WHERE user_email = $1 AND project_name = $2 AND state = 'awaiting'", [email, project]);
      await q.createSignupRequest(db, email, project, 'awaiting');
      const token = await signToken({ group: addToGroup, project, email, from: 'signup-request-addToGroup' }, '24h');
      // Email would be sent here (Phase 5)
      if (!sendEmail) return { token };
      return { message: 'Your request has been received. You should receive an email shortly.' };
    }
  }

  // No addToGroup — create awaiting request for email verification
  await db.query("DELETE FROM signup_requests WHERE user_email = $1 AND project_name = $2 AND state = 'awaiting'", [email, project]);
  await q.createSignupRequest(db, email, project, 'awaiting');
  const token = await signToken({ project, email, from: 'signup-request' }, '24h');
  // Email would be sent here (Phase 5)
  if (!sendEmail) {
    // Auto-verify when email is disabled (matches reference behavior)
    await db.query("UPDATE signup_requests SET state = 'pending' WHERE user_email = $1 AND project_name = $2 AND state = 'awaiting'", [email, project]);
    return { message: 'Your email has been verified and your request is pending.' };
  }
  return { message: 'Your request has been received. You should receive an email shortly.' };
}

/** POST /email/verify — verify email from signup request */
async function verifyEmail(db, { token }) {
  const decoded = await verifyToken(token);
  const { project, email, from } = decoded;

  if (from !== 'signup-request') throw new Error('Invalid request.');

  // Check for awaiting request
  const { rows: awaiting } = await db.query(
    "SELECT count(1) AS count FROM signup_requests WHERE user_email = $1 AND project_name = $2 AND state = 'awaiting'",
    [email, project]
  );
  if (+(awaiting[0]?.count || 0) === 1) {
    await db.query(
      "UPDATE signup_requests SET state = 'pending' WHERE user_email = $1 AND project_name = $2 AND state = 'awaiting'",
      [email, project]
    );
    return { message: 'Your email has been verified and your request is pending.' };
  }

  // Check if already pending
  const { rows: pending } = await db.query(
    "SELECT count(1) AS count FROM signup_requests WHERE user_email = $1 AND project_name = $2 AND state = 'pending'",
    [email, project]
  );
  if (+(pending[0]?.count || 0) === 1) {
    return { message: 'Your email has already been verified and your request is pending.' };
  }

  throw new Error('Could not find request.');
}

/** POST /signup/request/verify — user sets password after signup-request-addToGroup */
async function signupRequestVerified(db, { token, password }) {
  const decoded = await verifyToken(token);
  const { project, group, email, from } = decoded;

  if (from !== 'signup-request-addToGroup') throw new Error('Invalid request.');

  if (group !== `${project} Public`) throw new Error(`You cannot be added to group ${group}.`);

  // Check awaiting request exists
  const { rows } = await db.query(
    "SELECT count(1) AS count FROM signup_requests WHERE state = 'awaiting' AND user_email = $1 AND project_name = $2",
    [email, project]
  );
  if (+(rows[0]?.count || 0) !== 1) throw new Error('Could not find request');

  // Transaction: accept request, create user, assign to group
  const passwordHash = hashPassword(password);
  await db.withTransaction(async (tx) => {
    await tx.query(
      "UPDATE signup_requests SET state = 'accepted', resolved_by = 'signup-verified' WHERE user_email = $1 AND project_name = $2",
      [email, project]
    );
    await q.createUser(tx, email, passwordHash);
    await q.assignUserToGroup(tx, email, group, 'signup-verified');
  });

  const { rows: users } = await q.getUserByEmail(db, email);
  const user = await buildUserObject(db, email, passwordHash, project, users[0]?.id);
  return { message: 'Your request has been completed.', user };
}

/** POST /signup/accept — admin accepts a signup request */
async function signupAccept(db, body, ctx) {
  const { token, group_name, project_name } = body;
  const user_email = body.user_email.toLowerCase();
  const userData = await verifyAndGetUserData(db, token);

  if (!await mayAddToGroup(db, userData, body, ctx, group_name, project_name)) {
    throw new Error(`You do not have authority to assign users to group ${group_name}.`);
  }

  // Check pending or rejected request exists
  const { rows: reqRows } = await db.query(
    "SELECT count(1) AS count FROM signup_requests WHERE (state = 'pending' OR state = 'rejected') AND user_email = $1 AND project_name = $2",
    [user_email, project_name]
  );
  if (+(reqRows[0]?.count || 0) !== 1) throw new Error('Could not find request.');

  await db.withTransaction(async (tx) => {
    await q.updateSignupRequest(tx, user_email, project_name, 'accepted', userData.email);

    // Check if user already exists
    const { rows: existingUsers } = await q.getUserByEmail(tx, user_email);
    if (existingUsers.length) {
      await q.assignUserToGroup(tx, user_email, group_name, userData.email);
      // Email notification would go here (Phase 5) — after the transaction, not inside it
    } else {
      // Create new user with generated password
      const newPassword = passwordGen();
      const newPasswordHash = hashPassword(newPassword);
      await q.createUser(tx, user_email, newPasswordHash);
      await q.assignUserToGroup(tx, user_email, group_name, userData.email);
      // Email with password would go here (Phase 5) — after the transaction, not inside it
    }
  });
  return { message: `Signup request for ${user_email} has been accepted.` };
}

/** POST /signup/reject — admin rejects a signup request */
async function signupReject(db, body, ctx) {
  const { token, project_name } = body;
  const user_email = body.user_email.toLowerCase();
  const userData = await verifyAndGetUserData(db, token);
  const a = await authority(db, userData, { ...body, project: project_name }, ctx, { perm: AUTH_USERS, minLevel: 5 });

  if (!a.byPermission) throw new Error(`You do not have the required authority to reject invites to ${project_name}.`);

  await q.updateSignupRequest(db, user_email, project_name, 'rejected', userData.email);
  // Email notification would go here (Phase 5)
  return { message: `Signup request for ${user_email} has been rejected.` };
}

/** POST /signup/delete — delete a rejected signup request */
async function deleteSignup(db, body, ctx) {
  const { token, project_name } = body;
  const user_email = body.user_email.toLowerCase();
  const userData = await verifyAndGetUserData(db, token);
  const a = await authority(db, userData, { ...body, project: project_name }, ctx, { perm: AUTH_USERS, minLevel: 5 });

  if (!a.byPermission) throw new Error(`You do not have the authority to delete requests for project ${project_name}.`);

  const { rows } = await db.query(
    "SELECT count(1) AS count FROM signup_requests WHERE user_email = $1 AND project_name = $2 AND state = 'rejected'",
    [user_email, project_name]
  );
  if (+(rows[0]?.count || 0) === 0) throw new Error('You may only delete rejected requests.');

  await db.query(
    "DELETE FROM signup_requests WHERE user_email = $1 AND project_name = $2 AND state = 'rejected'",
    [user_email, project_name]
  );
  return { message: 'Request deleted.' };
}

/** POST /invite — admin sends invite to user */
async function sendInvite(db, body, ctx) {
  const { token, group_name, project_name } = body;
  const userData = await verifyAndGetUserData(db, token);

  // The target group is now checked too (it wasn't: a level-5 user could invite into Admin).
  if (!await mayAddToGroup(db, userData, body, ctx, group_name, project_name)) {
    throw new Error(`You do not have the authority to invite user to project ${project_name}.`);
  }

  const user_email = body.user_email.toLowerCase();

  // Check user doesn't already exist
  const { rows: existingUsers } = await q.getUserByEmail(db, user_email);
  if (existingUsers.length) throw new Error(`User ${user_email} already exists.`);

  // Check no existing signup request
  const { rows: existingRequests } = await db.query(
    'SELECT count(1) AS count FROM signup_requests WHERE user_email = $1 AND project_name = $2',
    [user_email, project_name]
  );
  if (+(existingRequests[0]?.count || 0) > 0) throw new Error(`User ${user_email} has already been invited to project ${project_name}.`);

  await q.createSignupRequest(db, user_email, project_name, 'awaiting');
  const inviteToken = await signToken(
    { group: group_name, project: project_name, email: user_email, invited_by: userData.email, from: 'invite-request' },
    '24h'
  );
  // Email would be sent here (Phase 5)
  return { message: `Invite to project ${project_name} has been sent to ${user_email}.`, token: inviteToken };
}

/** POST /invite/accept — user accepts an invite */
async function acceptInvite(db, { token, password }) {
  const decoded = await verifyToken(token);
  const { project, group, email, from, invited_by } = decoded;

  if (from !== 'invite-request') throw new Error('Invalid request.');

  const { rows } = await db.query(
    "SELECT count(1) AS count FROM signup_requests WHERE state = 'awaiting' AND user_email = $1 AND project_name = $2",
    [email, project]
  );
  if (+(rows[0]?.count || 0) !== 1) throw new Error('Could not find awaiting request.');

  const passwordHash = hashPassword(password);
  await db.withTransaction(async (tx) => {
    await q.createUser(tx, email, passwordHash);
    await q.assignUserToGroup(tx, email, group, invited_by);
    await q.updateSignupRequest(tx, email, project, 'accepted', invited_by);
  });

  const { rows: users } = await q.getUserByEmail(db, email);
  const user = await buildUserObject(db, email, passwordHash, project, users[0]?.id);
  return { message: 'Your invite has been completed.', user };
}

/** POST /password/set — set initial password (from token link) */
async function passwordSet(db, { token, password }) {
  const userData = await verifyAndGetUserData(db, token);
  const passwordHash = hashPassword(password);
  await q.updateUserPassword(db, userData.email, passwordHash);
  const newToken = await createUserToken(userData.email, passwordHash, userData.project, userData.session_version);
  return { token: newToken, message: 'Your password has been set.' };
}

/** POST /password/force — a platform admin (AVAIL member) sets a user's password */
async function passwordForce(db, { token, userEmail, password }) {
  const userData = await verifyAndGetUserData(db, token);

  if (!(await platformAuthority(db, userData.email, 10))) throw new Error('You do not have the authority to set the password for other users.');

  const passwordHash = hashPassword(password);
  await q.updateUserPassword(db, userEmail, passwordHash);
  const newToken = await createUserToken(userData.email, userData.password, userData.project, userData.session_version);
  return { token: newToken, message: `You successfully set the password for user ${userEmail}.` };
}

/** POST /password/update — user changes own password */
async function passwordUpdate(db, { token, current, password, emailTheme = {} }) {
  const userData = await verifyAndGetUserData(db, token);

  if (!comparePassword(current, userData.password)) throw new Error('Incorrect password.');

  const passwordHash = hashPassword(password);
  await q.updateUserPassword(db, userData.email, passwordHash);
  const newToken = await createUserToken(userData.email, passwordHash, userData.project, userData.session_version);

  sendEmail(
    userData.email,
    'Your password has been changed',
    'Your password was successfully updated. If you did not make this change, contact your administrator.',
    buildEmailHtml({
      title: 'Password Changed',
      body: 'Your password was successfully updated.',
      footer: "If you didn't make this change, contact your administrator immediately.",
      theme: emailTheme,
    })
  ).catch(() => {});

  return { token: newToken, message: 'Your password has been updated.' };
}

/**
 * POST /sessions/revoke — sign the caller out of every device: bumps their session_version, which every token
 * they hold was stamped with, so all of them stop verifying. Returns a fresh token for the device asking, so
 * it stays signed in.
 */
async function sessionsRevoke(db, { token }) {
  const userData = await verifyAndGetUserData(db, token);
  const sessionVersion = await q.bumpSessionVersion(db, userData.email);
  const newToken = await createUserToken(userData.email, userData.password, userData.project, sessionVersion);
  return { token: newToken, message: 'You are signed out on every other device.' };
}

/** POST /sessions/revoke/user — a platform admin (the same authority as /password/force) signs a user out everywhere. */
async function sessionsRevokeUser(db, { token, userEmail }) {
  const userData = await verifyAndGetUserData(db, token);
  if (!(await platformAuthority(db, userData.email, 10))) throw new Error('You do not have the authority to sign out other users.');
  if (!userEmail) throw new Error('userEmail is required.');
  const { rows } = await q.getUserByEmail(db, userEmail);
  if (!rows[0]) throw new Error('Unknown email.');
  const sessionVersion = await q.bumpSessionVersion(db, userEmail);
  const self = userEmail.toLowerCase() === userData.email.toLowerCase();
  return {
    message: `${userEmail} is signed out on every device.`,
    // signing yourself out this way keeps the device asking signed in, as /sessions/revoke does
    ...(self ? { token: await createUserToken(userData.email, userData.password, userData.project, sessionVersion) } : {}),
  };
}

/**
 * POST /password/reset — generate a random password and email it. It needs no sign-in (forgot password), so the
 * response says nothing but that it was done: it used to return the new password and a login token, which let
 * anyone take over any account by its email (auth-sessions-renew-on-use.md; auth-invite-link-and-reset-hardening.md
 * Phase 1). The only way to the new password is the user's own inbox.
 */
async function passwordReset(db, { email, project_name, url, emailTheme = {} }) {
  email = email.toLowerCase();
  const { rows } = await q.getUserByEmail(db, email);
  const userData = rows[0];
  if (!userData) throw new Error('Unknown email.');

  const newPassword = passwordGen();
  const passwordHash = hashPassword(newPassword);
  await q.updateUserPassword(db, email, passwordHash);
  const loginUrl = url
    ? (url.startsWith('http') ? url : `${emailTheme.siteOrigin || ''}${url}`)
    : null;

  await sendEmail(
    email,
    'Your password has been reset',
    `Your password has been reset. Temporary password: ${newPassword}. Sign in and change it soon.`,
    buildEmailHtml({
      title: 'Password Reset',
      body: `Your password has been reset.<br><br>Your new temporary password is:<br><strong style="font-size:16px">${newPassword}</strong><br><br>Please sign in and update your password as soon as possible.`,
      ctaText: loginUrl ? 'Sign In' : undefined,
      ctaUrl:  loginUrl || undefined,
      footer: "If you didn't request a password reset, contact your administrator.",
      theme: emailTheme,
    })
  );

  return { message: 'Your password has been reset. You should receive an email shortly.' };
}

/**
 * POST /create/user — a platform admin (AVAIL member) creates a user in a group. The
 * group must exist, and belong to `project` when one is named (it used to take any name, existing or not).
 */
async function createUser(db, { token, email, password, project, group }) {
  const userData = await verifyAndGetUserData(db, token);

  if (!(await platformAuthority(db, userData.email, 10))) throw new Error('You do not have the authority to create users.');
  if (!group) throw new Error('A group is required.');
  const { rows: [g] } = await db.query('SELECT count(1) AS count FROM groups WHERE name = $1', [group]);
  if (!+(g?.count || 0)) throw new Error(`Group "${group}" does not exist.`);
  if (project && !(await groupProjects(db, group)).includes(project)) {
    throw new Error(`Group "${group}" is not in project ${project}.`);
  }

  email = email.toLowerCase();
  const passwordHash = hashPassword(password);

  await db.withTransaction(async (tx) => {
    await q.createUser(tx, email, passwordHash);
    await q.assignUserToGroup(tx, email, group, userData.email);
    // Update any existing signup request to accepted
    await tx.query(
      "UPDATE signup_requests SET state = 'accepted', resolved_by = $1 WHERE user_email = $2 AND project_name = $3",
      [userData.email, email, project]
    );
  });
  return { message: 'New user successfully created.' };
}

/** POST /init/setup — initial project setup (create project + admin + public groups + user) */
async function initSetup(db, { email, password, project }) {
  if (!email || !project) throw new Error('Invalid request.');
  email = email.toLowerCase();

  const groupAdmin = `${project} Admin`;
  const groupPublic = `${project} Public`;

  const userEmail = await db.withTransaction(async (tx) => {
    // A project with groups already linked is fully initialized — refuse, so
    // this endpoint can't be used to grab admin on an existing project.
    const { rows: linkRows } = await tx.query(
      'SELECT count(1) AS count FROM groups_in_projects WHERE project_name = $1',
      [project]
    );
    if (+(linkRows[0]?.count || 0) > 0) {
      throw new Error(`Project "${project}" is already initialized.`);
    }

    // Check if user already exists
    const { rows } = await q.getUserByEmail(tx, email);
    let userEmail;
    if (rows[0] && comparePassword(password, rows[0].password)) {
      userEmail = rows[0].email;
    } else if (rows[0]) {
      throw new Error('A user with this email already exists. Please use the correct password.');
    } else {
      const passwordHash = hashPassword(password);
      await q.createUser(tx, email, passwordHash);
      userEmail = email;
    }

    // Every step below is idempotent (ON CONFLICT DO NOTHING). Groups and the
    // project row are global and can survive a deleted project or an earlier
    // partial setup — this run completes whatever is missing instead of
    // aborting the whole transaction on the first duplicate key.
    await q.ensureGroup(tx, groupAdmin, null, 'init_setup_script');
    await q.ensureGroup(tx, groupPublic, null, 'init_setup_script');
    await q.ensureProject(tx, project, 'init_setup_script');
    await q.ensureGroupInProject(tx, groupAdmin, project, 10, 'init_setup_script');
    await q.ensureGroupInProject(tx, groupPublic, project, 0, 'init_setup_script');
    await q.ensureUserInGroup(tx, userEmail, groupAdmin, 'init_setup_script');

    return userEmail;
  });
  return { user: { email: userEmail } };
}

/** POST /requests — get signup requests visible to authenticated user */
async function getRequests(db, body, ctx) {
  const userData = await verifyAndGetUserData(db, body.token);
  // auth-users on the named auth row: that project's requests
  const a = await authority(db, userData, body, ctx, { perm: AUTH_USERS });
  if (!a.byPermission) return { requests: [] };
  const { rows } = await db.query('SELECT * FROM signup_requests WHERE project_name = $1', [a.project]);
  return { requests: rows };
}

/** POST /requests/byProject — get requests for a specific project */
async function getRequestsForProject(db, body, ctx) {
  const { token, project_name } = body;
  const userData = await verifyAndGetUserData(db, token);
  const a = await authority(db, userData, { ...body, project: project_name }, ctx, { perm: AUTH_USERS });
  if (!a.byPermission) return { requests: [] };
  const { rows } = await db.query(
    "SELECT * FROM signup_requests WHERE project_name = $1 AND state != 'accepted'",
    [project_name]
  );
  return { requests: rows };
}

/** POST /signup/assign/group — create user and assign to group */
async function signupAssignGroup(db, body, ctx) {
  let { email, password, project, group, url, emailTheme = {}, token } = body;
  if (!email || !project) throw new Error('Invalid request.');
  email = email.toLowerCase();
  const publicGroup = `${project} Public`;
  const groupName = group || publicGroup;
  let generatedPassword;

  // Anonymous self-signup: a password, and the project's public group only. Anything else (an admin's
  // "Add user" with a generated password, or another group) needs the caller's authority.
  if (token) {
    const userData = await verifyAndGetUserData(db, token);
    if (!await mayAddToGroup(db, userData, body, ctx, groupName, project)) {
      throw new Error(`You do not have authority to assign users to group ${groupName}.`);
    }
  } else if (!password || groupName !== publicGroup) {
    throw new Error(`Self-signup needs a password and can only join ${publicGroup}.`);
  }

  if (!password) {
    generatedPassword = passwordGen();
  }

  const userEmail = await db.withTransaction(async (tx) => {
    // Check if user exists
    const { rows } = await q.getUserByEmail(tx, email);
    let userEmail;
    if (rows[0] && password && comparePassword(password, rows[0].password)) {
      userEmail = rows[0].email;
    } else {
      const passwordHash = hashPassword(password || generatedPassword);
      await q.createUser(tx, email, passwordHash);
      userEmail = email;
    }

    // The public group is created if missing; any other group must already exist (creating groups is
    // auth-groups, not this route).
    const { rows: groupRows } = await tx.query('SELECT count(1) AS count FROM groups WHERE name = $1', [groupName]);
    if (+(groupRows[0]?.count || 0) === 0) {
      if (groupName !== publicGroup) throw new Error(`Group ${groupName} does not exist.`);
      await q.createGroup(tx, groupName, null, 'signup_accept_script');
      await q.assignGroupToProject(tx, groupName, project, 0, 'signup_accept_script');
    } else if (groupName === publicGroup) {
      // The default public group may exist globally (e.g. left over from a
      // deleted project) without being linked to this project. Without the
      // link, signup reports success but login fails with "no access".
      await q.ensureGroupInProject(tx, groupName, project, 0, 'signup_accept_script');
    }

    await q.assignUserToGroup(tx, userEmail, groupName, 'signup_accept_script');
    return userEmail;
  });

  // Committed — the email sends run outside the transaction (they are network calls).
  const loginUrl = url
    ? (url.startsWith('http') ? url : `${emailTheme.siteOrigin || ''}${url}`)
    : null;

  if (generatedPassword) {
    console.log('generated pwd')
    await sendEmail(
      userEmail,
      'Your account has been created',
      `Your account has been created. Temporary password: ${generatedPassword}. Please sign in and change it.`,
      buildEmailHtml({
        title: 'Welcome',
        body: `Your account has been created.<br><br>Your temporary password is:<br><strong style="font-size:16px">${generatedPassword}</strong><br><br>Please sign in and change your password.`,
        ctaText: loginUrl ? 'Sign In' : undefined,
        ctaUrl:  loginUrl || undefined,
        footer: 'You received this because an account was created for your email address.',
        theme: emailTheme,
      })
    );
  } else {
    console.log('pwd already set')
    await sendEmail(
      userEmail,
      'Your account has been created',
      'Your account has been created. You can now sign in.',
      buildEmailHtml({
        title: 'Welcome',
        body: 'Your account has been created. You can now sign in.',
        ctaText: loginUrl ? 'Sign In' : undefined,
        ctaUrl:  loginUrl || undefined,
        theme: emailTheme,
      })
    );
  }

  return { message: 'success!' };
}

module.exports = {
  login,
  auth,
  signupRequest,
  signupRequestVerified,
  signupAccept,
  signupReject,
  deleteSignup,
  sendInvite,
  acceptInvite,
  getRequests,
  getRequestsForProject,
  passwordSet,
  passwordForce,
  passwordUpdate,
  passwordReset,
  sessionsRevoke,
  sessionsRevokeUser,
  createUser,
  initSetup,
  verifyEmail,
  signupAssignGroup,
  // Expose helpers for use by other handlers
  verifyAndGetUserData,
  buildUserObject,
};
