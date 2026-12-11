/**
 * User management handlers.
 * Each function takes (db, body) where body is req.body from Express.
 */

const { verifyAndGetUserData } = require('./auth');
const q = require('../utils/queries');
const { hashPassword } = require('../utils/crypto');
const { sendEmail, buildEmailHtml } = require('../utils/email');
const { checkPassword, createAccount, setAccountPassword } = require('../utils/accounts');
const {
  AUTH_USERS, CREATE_USER, SET_USER_PASSWORD, authority, authScope, holdsOnSite, canManageGroup, canManageGroupIn,
  coversProjects, groupProjects, allSitesAuthority, holdsNamed, ALL_SITES,
} = require('../utils/permissions');

// Task permissions-auth-users-and-signup: each check runs in transition form, `auth-users` on the
// auth row the request names (permissions.js authority) or today's level rule.
const usersAuthority = (db, userData, body, ctx, minLevel) =>
  authority(db, userData, body, ctx, { perm: AUTH_USERS, minLevel });

/** Whether `email` belongs to a group of `project`. */
/** Every project a user belongs to, through any group. */
async function userProjectNames(db, email) {
  const { rows } = await db.query(
    `SELECT DISTINCT gip.project_name FROM users_in_groups AS uig
     INNER JOIN groups_in_projects AS gip ON uig.group_name = gip.group_name
     WHERE uig.user_email = $1`, [email]);
  return rows.map(r => r.project_name);
}

async function inProject(db, email, project) {
  const { rows } = await db.query(
    `SELECT count(1) AS count FROM users_in_groups AS uig
     INNER JOIN groups_in_projects AS gip ON uig.group_name = gip.group_name
     WHERE uig.user_email = $1 AND gip.project_name = $2`,
    [email, project]
  );
  return +(rows[0]?.count || 0) > 0;
}

/** POST /users — list users visible to authenticated user (filtered by authority) */
async function getUsers(db, body, ctx) {
  const userData = await verifyAndGetUserData(db, body.token);
  const a = await usersAuthority(db, userData, body, ctx, 5);

  // Get all users with their groups
  const { rows: allUsers } = await db.query(
    'SELECT email, id, created_at FROM users ORDER BY email'
  );

  // auth-users on the named auth row: the users of that project
  const visible = [];
  for (const user of allUsers) {
    const { rows: userGroupProjects } = await db.query(
      `SELECT gip.project_name, gip.auth_level
       FROM users_in_groups AS uig
       INNER JOIN groups_in_projects AS gip ON uig.group_name = gip.group_name
       WHERE uig.user_email = $1`,
      [user.email]
    );
    if (a.byPermission && userGroupProjects.some(({ project_name }) => project_name === a.project)) {
      // Get groups and projects for this user
      const { rows: groups } = await db.query(
        'SELECT DISTINCT group_name FROM users_in_groups WHERE user_email = $1',
        [user.email]
      );
      const { rows: projects } = await db.query(
        `SELECT gip.project_name, uig.group_name, gip.auth_level
         FROM users_in_groups AS uig
         INNER JOIN groups_in_projects AS gip ON uig.group_name = gip.group_name
         WHERE uig.user_email = $1`,
        [user.email]
      );
      visible.push({
        ...user,
        groups: groups.map(g => g.group_name),
        projects: projects.map(p => ({ project_name: p.project_name, group_name: p.group_name, auth_level: p.auth_level })),
      });
    }
  }
  return visible;
}

/** POST /users/bygroup — users in specified groups (filtered by authority) */
async function getUsersByGroup(db, body, ctx) {
  const { token, groups } = body;
  const userData = await verifyAndGetUserData(db, token);
  const a = await usersAuthority(db, userData, body, ctx, 5);

  // Get users in specified groups
  const result = await q.getUsersByGroup(db, groups);

  const filtered = [];
  for (const row of result.rows) {
    const { rows: gipRows } = await db.query(
      'SELECT project_name, auth_level FROM groups_in_projects WHERE group_name = $1',
      [row.group_name]
    );
    if (a.byPermission && gipRows.some(({ project_name }) => project_name === a.project)) filtered.push(row);
  }
  return filtered;
}

/** A stored timestamp as ms: Postgres gives a Date, SQLite a UTC 'YYYY-MM-DD HH:MM:SS'. */
const toMs = (v) => {
  if (v == null) return null;
  if (v instanceof Date) return v.getTime();
  const str = String(v);
  const ms = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(str) ? str : `${str.replace(' ', 'T')}Z`);
  return Number.isNaN(ms) ? null : ms;
};
const INACTIVE_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * The people of one project, for both lists of them (this site's, and one site of the all-sites view).
 *
 * A person is on a site through a group linked to it, or WITHOUT a group when they have signed in
 * there or hold a signup request or invite for it (owner 2026-12-10). The second half is what keeps
 * someone listed after their last group is removed. An invite for an email with no account yet is
 * listed too (`account: false`, `id: null`).
 *
 * @returns {Promise<Array<{ id, email, account, groups, created_at, last_login, sign_ins, request }>>}
 *   `request`: the signup request's state here (`awaiting` | `pending` | `accepted`), or null
 */
async function peopleOfProject(db, project) {
  const { rows: memberRows } = await db.query(
    `SELECT uig.user_email AS email, uig.group_name
     FROM users_in_groups AS uig
     INNER JOIN groups_in_projects AS gip ON uig.group_name = gip.group_name
     WHERE gip.project_name = $1`, [project]);
  const { rows: loginRows } = await db.query(
    `SELECT user_email AS email, MAX(created_at) AS last_login, COUNT(1) AS sign_ins
     FROM logins WHERE project_name = $1 GROUP BY user_email`, [project]);
  const { rows: requestRows } = await db.query(
    `SELECT user_email AS email, state FROM signup_requests
     WHERE project_name = $1 AND state <> 'rejected'`, [project]);

  const people = {};
  const at = (email) => (people[email] = people[email]
    || { id: null, email, account: false, groups: [], created_at: null, last_login: null, sign_ins: 0, request: null });
  for (const r of memberRows) at(r.email).groups.push(r.group_name);
  for (const r of loginRows) Object.assign(at(r.email), { last_login: r.last_login, sign_ins: +r.sign_ins });
  for (const r of requestRows) at(r.email).request = r.state;

  const emails = Object.keys(people);
  if (emails.length) {
    const { rows: accounts } = await db.query(
      `SELECT id, email, created_at FROM users WHERE email IN (${emails.map((_, i) => `$${i + 1}`).join(', ')})`, emails);
    for (const u of accounts) Object.assign(people[u.email], { id: u.id, created_at: u.created_at, account: true });
  }
  // a sign-in or an accepted request whose account is gone is nobody; an open invite is still someone
  return Object.values(people)
    .filter(p => p.account || (p.request && p.request !== 'accepted'))
    .sort((x, y) => x.email.localeCompare(y.email));
}

/**
 * The counts both the list's filters and the Overview's "to check" lines show: one function, so the
 * two cannot disagree. `now` is injectable for tests.
 */
function peopleCounts(people, now = Date.now()) {
  const counts = { total: people.length, no_group: 0, invited: 0, never_signed_in: 0, inactive: 0 };
  for (const p of people) {
    if (!p.account) { counts.invited++; continue; }
    if (!p.groups.length) counts.no_group++;
    const last = toMs(p.last_login);
    if (last == null) counts.never_signed_in++;
    else if (now - last > INACTIVE_MS) counts.inactive++;
  }
  return counts;
}

/**
 * POST /users/byProject — the people on a site (`auth-users`), those in no group included
 * (peopleOfProject). Each carries `manageable`: whether the caller may change every group the person is
 * in here (true for someone in none). The People page shows the others read-only; the write routes
 * check again. `counts` is peopleCounts over the same list.
 */
async function getUsersByProject(db, body, ctx) {
  const { token, project } = body;
  const userData = await verifyAndGetUserData(db, token);
  const a = await usersAuthority(db, userData, body, ctx, 10);

  if (!a.byPermission) throw new Error(`You do not have the authority to list users for project ${project}.`);

  const people = await peopleOfProject(db, project);

  const groupOk = {};
  for (const g of new Set(people.flatMap(p => p.groups))) {
    groupOk[g] = (a.byPermission && await canManageGroupIn(db, a.user, g, a.scope))
      || await coversProjects(db, userData, ctx, await groupProjects(db, g), AUTH_USERS);
  }
  const users = people.map(u => ({ ...u, manageable: u.groups.every(g => groupOk[g]) }));
  // what else the caller may do from the People page, so it offers only what the routes would allow
  const may = {
    createUser: a.user.groups.length > 0 && holdsOnSite(a.user, CREATE_USER, a.scope),
    setPassword: a.user.groups.length > 0 && holdsOnSite(a.user, SET_USER_PASSWORD, a.scope),
  };
  return { users, counts: peopleCounts(people), may };
}

/** POST /user/group/assign — add user to group (authority check) */
async function assignToGroup(db, body, ctx) {
  const { token, user_email, group_name } = body;
  const userData = await verifyAndGetUserData(db, token);

  await checkGroupAuthority(db, userData, group_name, body, ctx);

  await q.assignUserToGroup(db, user_email, group_name, userData.email);
  return `Assigned user ${user_email} to group ${group_name}.`;
}

/** POST /user/group/remove — remove user from group (authority check) */
async function removeFromGroup(db, body, ctx) {
  const { token, user_email, group_name } = body;
  const userData = await verifyAndGetUserData(db, token);

  await checkGroupAuthority(db, userData, group_name, body, ctx);

  await q.removeUserFromGroup(db, user_email, group_name);
  return `Removed user ${user_email} from group ${group_name}.`;
}

/** POST /user/delete — delete user (must have authority in all user's projects) */
async function deleteUser(db, body, ctx) {
  const { token, user_email } = body;
  const userData = await verifyAndGetUserData(db, token);

  // auth-users: the target belongs to this project and every group they're in (any project) is
  // manageable from this auth row, so a member of another project's group is out of reach.
  const a = await usersAuthority(db, userData, body, ctx, Infinity);
  if (a.byPermission && await inProject(db, user_email, a.project)) {
    const { rows: targetGroups } = await db.query(
      'SELECT DISTINCT group_name FROM users_in_groups WHERE user_email = $1', [user_email]);
    let all = true;
    for (const { group_name } of targetGroups) {
      if (!await canManageGroupIn(db, a.user, group_name, a.scope)) { all = false; break; }
    }
    if (all) {
      await q.deleteUser(db, user_email);
      return `Deleted user ${user_email}.`;
    }
  }

  // Level rule: ≥ the target's level in every project they're in. A user in no project is left to the
  // platform (an empty list used to let any signed-in user delete them).
  const { rows: [targetHasProject] } = await db.query(
    `SELECT count(1) AS count FROM users_in_groups AS uig
     INNER JOIN groups_in_projects AS gip ON uig.group_name = gip.group_name
     WHERE uig.user_email = $1`,
    [user_email]
  );
  // `auth-users` in EVERY project the target belongs to: deleting a user reaches into all of them.
  const targetProjects = (await db.query(
    `SELECT DISTINCT gip.project_name FROM users_in_groups AS uig
     INNER JOIN groups_in_projects AS gip ON uig.group_name = gip.group_name
     WHERE uig.user_email = $1`, [user_email])).rows.map(r => r.project_name);
  if (!+(targetHasProject?.count || 0)
    || !(await coversProjects(db, userData, ctx, targetProjects, AUTH_USERS))) {
    throw new Error(`You do not have the authority to delete user ${user_email}.`);
  }

  await q.deleteUser(db, user_email);
  return `Deleted user ${user_email}.`;
}

/**
 * POST /user/project/remove — "Remove from site" (owner 2026-10-25): what a site does instead of deleting
 * an account other sites may use. Strips the user's own grants from every row of the site (patterns,
 * pages, internal sources; through the DMS controller, so they're logged and synced), then removes them
 * from every group linked to the project, shared groups included (the plan names the other projects
 * those serve, for the confirm dialog). A pgEnv's sources are rows of the site too (their mirrors), so
 * the site's grants over them are stripped with the rest. The account stays. Its preview is /user/project/remove/plan
 * (planRemoveFromProject, reads only); a destructive route never takes a preview flag.
 *
 * Grants first, memberships last: two databases, no shared transaction, and a retry after a partial
 * failure finds the user still a member and finishes the job.
 */
async function planUserLeavesSite(db, body, ctx) {
  const { token, user_email } = body;
  const userData = await verifyAndGetUserData(db, token);
  const a = await usersAuthority(db, userData, body, ctx, Infinity);
  if (!a.project) throw new Error('Name the site (app) to remove the user from.');

  const { rows: groupRows } = await db.query(
    `SELECT DISTINCT uig.group_name FROM users_in_groups AS uig
     INNER JOIN groups_in_projects AS gip ON uig.group_name = gip.group_name
     WHERE uig.user_email = $1 AND gip.project_name = $2`,
    [user_email, a.project]
  );
  if (!groupRows.length) throw new Error(`${user_email} is not a member of ${a.project}.`);
  const groups = groupRows.map(r => r.group_name);
  for (const g of groups) {
    const ok = (a.byPermission && await canManageGroupIn(db, a.user, g, a.scope))
      || await coversProjects(db, userData, ctx, await groupProjects(db, g), AUTH_USERS);
    if (!ok) throw new Error(`You do not have the authority to remove ${user_email} from ${a.project}.`);
  }

  const sharedGroups = [];
  for (const g of groups) {
    const otherProjects = (await groupProjects(db, g)).filter(p => p !== a.project);
    if (otherProjects.length) sharedGroups.push({ group: g, otherProjects });
  }
  const { rows: [target] } = await q.getUserByEmail(db, user_email);
  if (!ctx.siteGrants) throw new Error('Site grants are unavailable.');
  const who = { users: target.id };
  const { grants, skipped } = await ctx.siteGrants.listSiteGrants(a.project, who);
  const plan = {
    user_email, project: a.project, groups, sharedGroups,
    siteGrants: grants.map(({ id, type }) => ({ id, type })), skippedGrants: skipped,
  };
  return { plan, actor: { id: userData.id, email: userData.email }, who };
}

/** POST /user/project/remove/plan — what /user/project/remove would do, for the confirm dialog. Never writes. */
async function planRemoveFromProject(db, body, ctx = {}) {
  return (await planUserLeavesSite(db, body, ctx)).plan;
}

async function removeFromProject(db, body, ctx = {}) {
  const { plan, actor, who } = await planUserLeavesSite(db, body, ctx);
  const stripped = await ctx.siteGrants.stripSiteGrants(plan.project, who, actor);
  plan.skippedGrants = stripped.skipped;
  await db.withTransaction(async (tx) => {
    for (const g of plan.groups) await q.removeUserFromGroup(tx, plan.user_email, g);
  });
  return { ...plan, message: `Removed ${plan.user_email} from ${plan.project}.` };
}

/**
 * "Disable account" — shorthand, for now, for removing the person from every group (owner 2026-12-10).
 * Platform group only. On each site they are on through a group it does what "Remove from site" does:
 * their own grants on the site's rows are stripped, then the memberships go. It does not stop them
 * signing in: the account stays, and so does whatever everyone signed in is given.
 *
 * Split like the other destructive routes: the plan only reads, and is all `/user/disable/plan` reaches.
 */
async function planDisable(db, body, ctx) {
  const { token, user_email } = body;
  const userData = await verifyAndGetUserData(db, token);
  if (!(await allSitesAuthority(db, userData, body, ctx))) throw new Error('You do not have the authority to disable accounts.');
  if (String(user_email || '').toLowerCase() === userData.email) throw new Error('You cannot disable your own account.');
  const { rows: [target] } = await q.getUserByEmail(db, user_email);
  if (!target) throw new Error(`No account ${user_email}.`);

  const { rows: memberships } = await db.query(
    `SELECT uig.group_name, gip.project_name
     FROM users_in_groups AS uig
     LEFT JOIN groups_in_projects AS gip ON uig.group_name = gip.group_name
     WHERE uig.user_email = $1 ORDER BY gip.project_name, uig.group_name`, [target.email]);
  const groups = [...new Set(memberships.map(m => m.group_name))];
  const bySite = {};
  for (const m of memberships) if (m.project_name) (bySite[m.project_name] = bySite[m.project_name] || []).push(m.group_name);

  if (!ctx.siteGrants) throw new Error('Site grants are unavailable.');
  const who = { users: target.id };
  const sites = [];
  for (const [project, siteGroups] of Object.entries(bySite)) {
    // a project with no site rows in this DMS database has no grants to strip
    const { grants, skipped } = await ctx.siteGrants.listSiteGrants(project, who).catch(() => ({ grants: [], skipped: [] }));
    sites.push({ project, groups: siteGroups, siteGrants: grants.map(({ id, type }) => ({ id, type })), skippedGrants: skipped });
  }
  return { plan: { user_email: target.email, groups, sites }, actor: { id: userData.id, email: userData.email }, who };
}

/** POST /user/disable/plan — what /user/disable would remove, per site. Never writes. */
async function planDisableUser(db, body, ctx = {}) {
  return (await planDisable(db, body, ctx)).plan;
}

/** POST /user/disable — see planDisable. Grants first, memberships last, as "Remove from site". */
async function disableUser(db, body, ctx = {}) {
  const { plan, actor, who } = await planDisable(db, body, ctx);
  for (const site of plan.sites) {
    site.skippedGrants = (await ctx.siteGrants.stripSiteGrants(site.project, who, actor)).skipped;
  }
  await db.withTransaction(async (tx) => {
    for (const g of plan.groups) await q.removeUserFromGroup(tx, plan.user_email, g);
  });
  return { ...plan, message: `Removed ${plan.user_email} from every group.` };
}

/** POST /user/create/fake — create test user (`all-sites` on the calling site) */
async function createFake(db, body, ctx) {
  const { token } = body;
  const userData = await verifyAndGetUserData(db, token);

  if (!(await allSitesAuthority(db, userData, body, ctx))) throw new Error('You do not have the authority to create fake users.');

  const { rows: fakeUsers } = await db.query(
    "SELECT email FROM users WHERE email LIKE 'fake.user.%@fake.email.com'"
  );

  const regex = /fake\.user\.(\d+)@fake\.email\.com/;
  let num = 0;
  for (const { email } of fakeUsers) {
    const match = regex.exec(email);
    if (match) num = Math.max(num, +match[1]);
  }

  const fakeEmail = `fake.user.${++num}@fake.email.com`;
  const fakePassword = 'Jedi21fake';
  const passwordHash = hashPassword(fakePassword);
  await db.query('INSERT INTO users (email, password) VALUES ($1, $2)', [fakeEmail, passwordHash]);

  return `New fake user created with email ${fakeEmail} and password ${fakePassword}.`;
}

/** POST /users/preferences — get preferences for specified users */
async function getUsersPreferences(db, body, ctx) {
  const { token, userEmails, preferenceKey } = body;
  const userData = await verifyAndGetUserData(db, token);
  const a = await usersAuthority(db, userData, body, ctx, Infinity);

  // Own preferences always; another user's with auth-users (they're in the project, or in every project they belong to).
  const results = [];
  for (const email of (userEmails || [])) {
    const visible = email === userData.email
      || (a.byPermission && await inProject(db, email, a.project))
      || await coversProjects(db, userData, ctx, await userProjectNames(db, email), AUTH_USERS);
    if (!visible) continue;
    const { rows } = await db.query(
      'SELECT user_email, preferences FROM user_preferences WHERE user_email = $1',
      [email]
    );
    if (rows[0]) {
      const prefs = rows[0].preferences;
      results.push({
        user_email: email,
        [preferenceKey || 'preferences']: preferenceKey && prefs ? prefs[preferenceKey] : prefs,
      });
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// Helpers: authority over a group / a user
// ---------------------------------------------------------------------------


// ---- Accounts with a known password (planning/tasks/current/auth-create-user-and-set-password-verbs.md)

/**
 * POST /user/create — create an account with the caller's choice of password, in a group of this site.
 * `create-user` on the site row (admins always), and the group must be this site's and one the caller
 * may manage, so nobody makes an admin without being one. An existing email is refused.
 */
async function createWithPassword(db, body, ctx) {
  const { token, email, password, group } = body;
  const userData = await verifyAndGetUserData(db, token);
  const a = await authority(db, userData, body, ctx, { perm: [] });
  if (!a.user.groups.length || !holdsOnSite(a.user, CREATE_USER, a.scope)) throw new Error('You do not have the authority to create users.');
  if (!group) throw new Error('A group is required.');
  if (!(await canManageGroupIn(db, a.user, group, a.scope))) {
    throw new Error(`You do not have the authority to add users to group ${group}.`);
  }
  checkPassword(password);
  const created = await createAccount(db, { email, password, group, project: a.project, by: userData.email });
  console.log(`[auth] ${userData.email} created user ${created} in ${group} on ${a.project}`);
  return { message: `${created} can now sign in.`, email: created };
}

/**
 * Whether the caller may set `target`'s password, and if not, why. The rule of /user/password/set:
 *  - `set-user-password` on this site's row (admins always);
 *  - not on oneself (that is /password/update, which asks for the current password);
 *  - the target is on this site, and the caller holds the verb in EVERY project the target belongs
 *    to: an admin of one site must not take over an account that administers another;
 *  - in each of those projects, the caller may manage every protected group the target is in: a user
 *    manager cannot set an admin's password and sign in as them.
 * @returns {Promise<{ allowed: boolean, reason?: string, project: string, target?: object }>}
 */
async function maySetPassword(db, userData, body, ctx) {
  const a = await authority(db, userData, body, ctx, { perm: [] });
  const no = (reason) => ({ allowed: false, reason, project: a.project });
  if (!a.user.groups.length || !holdsOnSite(a.user, SET_USER_PASSWORD, a.scope)) return no('You do not have the authority to set passwords.');
  const email = String(body.userEmail || '').trim().toLowerCase();
  const { rows } = await q.getUserByEmail(db, email);
  const target = rows[0];
  if (!target) return no('Unknown email.');
  if (email === String(userData.email).toLowerCase()) return no('Change your own password from your account page.');
  const projects = await userProjectNames(db, email);
  if (!projects.includes(a.project)) return no(`${email} is not on this site.`);
  for (const project of projects) {
    const { user, scope } = await authScope(db, userData, { project, app: project }, ctx);
    if (!user.groups.length || !holdsOnSite(user, SET_USER_PASSWORD, scope)) {
      return no(`${email} also belongs to ${project}, where you cannot set passwords.`);
    }
    const { rows: theirs } = await q.getUserGroups(db, email, project);
    const blocked = theirs.map(r => r.name).find(g => !canManageGroup(user, g, scope));
    if (blocked) return no(`${email} is in ${blocked}, which only an admin can manage.`);
    // someone named for every site on this site's row: only another holder sets their password
    if (holdsNamed({ id: target.id }, scope.grants, ALL_SITES) && !holdsNamed(user, scope.grants, ALL_SITES)) {
      return no(`${email} can open every site from ${project}. Only someone who can do the same sets their password.`);
    }
  }
  return { allowed: true, project: a.project, target };
}

/** POST /user/password/set/check — read-only: would /user/password/set pass for this person. */
async function checkSetPassword(db, body, ctx) {
  const userData = await verifyAndGetUserData(db, body.token);
  const { allowed, reason } = await maySetPassword(db, userData, body, ctx);
  return { allowed, ...(allowed ? {} : { reason }) };
}

/**
 * POST /user/password/set — set another person's password (maySetPassword). Their sessions end, the
 * server log says who did it to whom on which site, and they are mailed a notice when mail is set up.
 * The password is never returned, logged or mailed.
 */
async function setPassword(db, body, ctx) {
  const { token, password, emailTheme = {} } = body;
  const userData = await verifyAndGetUserData(db, token);
  const may = await maySetPassword(db, userData, body, ctx);
  if (!may.allowed) throw new Error(may.reason);
  checkPassword(password);
  const email = await setAccountPassword(db, { email: may.target.email, password });
  console.log(`[auth] ${userData.email} set the password of ${email} on ${may.project}`);
  const emailSent = await sendEmail(
    email,
    'Your password was changed',
    `${userData.email} set a new password for your account. If you did not expect this, contact your administrator.`,
    buildEmailHtml({
      title: 'Password changed',
      body: `${userData.email} set a new password for your account.`,
      footer: 'If you did not expect this, contact your administrator.',
      theme: emailTheme,
    })
  ).catch(() => false);
  return { message: `Password set for ${email}. They are signed out everywhere.`, emailSent };
}

/**
 * Membership changes (owner 2026-10-25: `auth-users` only): `auth-users` on the named auth row + the
 * group manageable from it. Throws when it does not pass.
 */
async function checkGroupAuthority(db, userData, group_name, body, ctx) {
  const a = await usersAuthority(db, userData, body, ctx, Infinity);
  if (a.byPermission && await canManageGroupIn(db, a.user, group_name, a.scope)) return;
  // or `auth-users` in every project the group belongs to
  if (await coversProjects(db, userData, ctx, await groupProjects(db, group_name), AUTH_USERS)) return;
  throw new Error(`You do not have the authority to manage group ${group_name}.`);
}

module.exports = {
  getUsers,
  getUsersByGroup,
  getUsersByProject,
  peopleOfProject,
  peopleCounts,
  toMs,
  assignToGroup,
  removeFromGroup,
  deleteUser,
  removeFromProject,
  planRemoveFromProject,
  disableUser,
  planDisableUser,
  createFake,
  createWithPassword,
  setPassword,
  checkSetPassword,
  getUsersPreferences,
};
