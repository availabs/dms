/**
 * The Access pages' reads: what a site's grants say, who signs in, and the directory across every
 * site. Each function takes (db, body, ctx) like the other auth handlers; none of them writes.
 *
 * Two audiences, two checks:
 *   - one site:   `auth-users` or `auth-groups` on its site row (permissions.js authority)
 *   - every site: `all-sites` on the calling site's row (permissions.js allSitesAuthority)
 * `mine` is the exception: anyone signed in may read what names them.
 */

const { verifyAndGetUserData } = require('./auth');
const q = require('../utils/queries');
const { AUTH_USERS, AUTH_GROUPS, authority, allSitesAuthority } = require('../utils/permissions');
const { peopleOfProject, peopleCounts, toMs } = require('./user');
const { narrowTo } = require('../../routes/auth/summary');

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKS = 12;

async function siteManager(db, body, ctx) {
  const userData = await verifyAndGetUserData(db, body.token);
  const a = await authority(db, userData, body, ctx, { perm: [AUTH_USERS, AUTH_GROUPS] });
  if (!a.byPermission) throw new Error(`You do not have the authority to see access for ${a.project || 'this site'}.`);
  return { userData, a };
}

async function platformAdmin(db, body, ctx) {
  const userData = await verifyAndGetUserData(db, body.token);
  if (!(await allSitesAuthority(db, userData, body, ctx))) throw new Error('You do not have the authority to see every site.');
  return userData;
}

/** POST /access/summary — the site's grants, by container, with the rows that depart from them (routes/auth/summary.js). */
async function summary(db, body, ctx) {
  const { a } = await siteManager(db, body, ctx);
  if (!ctx.siteAccess) throw new Error('The access summary is unavailable.');
  return ctx.siteAccess.summary(a.project, ctx.subdomain || '');
}

/** POST /access/mine — the same, narrowed to what names the caller: their id, their groups here, everyone, anyone signed in. */
async function mine(db, body, ctx) {
  const userData = await verifyAndGetUserData(db, body.token);
  const app = body.app || body.project;
  if (!app) throw new Error('Name the site (app).');
  if (!ctx.siteAccess) throw new Error('The access summary is unavailable.');
  const { rows } = await q.getUserGroups(db, userData.email, app);
  const groups = rows.map(r => r.name);
  return { groups, ...narrowTo(await ctx.siteAccess.summary(app, ctx.subdomain || ''), { id: userData.id, groups }) };
}

// ---- sign-ins -------------------------------------------------------------------------------------

/** A cutoff as the database stores timestamps: SQLite keeps UTC text, Postgres takes an ISO string. */
const since = (db, ms) => (db.type === 'sqlite' ? new Date(ms).toISOString().slice(0, 19).replace('T', ' ') : new Date(ms).toISOString());
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

/** `days` consecutive UTC days ending today, each `{ day, count }`. */
function perDay(times, days, now) {
  const out = [];
  const index = {};
  for (let i = days - 1; i >= 0; i--) { const day = dayOf(now - i * DAY_MS); index[day] = out.length; out.push({ day, count: 0 }); }
  for (const t of times) { const i = index[dayOf(t)]; if (i !== undefined) out[i].count++; }
  return out;
}

/** WEEKS counts, oldest first; the last is the seven days ending now. */
function perWeek(times, now) {
  const out = new Array(WEEKS).fill(0);
  for (const t of times) {
    const back = Math.floor((now - t) / (7 * DAY_MS));
    if (back >= 0 && back < WEEKS) out[WEEKS - 1 - back]++;
  }
  return out;
}

const clampDays = (days) => Math.min(Math.max(parseInt(days, 10) || 30, 1), WEEKS * 7);

/**
 * POST /access/signins — sign-ins on one site: per day for `days` (default 30, at most 84), per person
 * (count in the range, 12 weekly counts, last sign-in), and the people of the site who did not sign in
 * during the range. `logins` holds one row per sign-in, with its site.
 */
async function signIns(db, body, ctx, now = Date.now()) {
  const { a } = await siteManager(db, body, ctx);
  const days = clampDays(body.days);
  const { rows } = await db.query(
    'SELECT user_email, created_at FROM logins WHERE project_name = $1 AND created_at >= $2',
    [a.project, since(db, now - WEEKS * 7 * DAY_MS)]);
  const from = now - days * DAY_MS;
  const byEmail = {};
  for (const r of rows) (byEmail[r.user_email] = byEmail[r.user_email] || []).push(toMs(r.created_at));

  const people = await peopleOfProject(db, a.project);
  const signedIn = [];
  const idle = [];
  for (const p of people.filter(x => x.account)) {
    const times = byEmail[p.email] || [];
    const count = times.filter(t => t >= from).length;
    if (count) signedIn.push({ id: p.id, email: p.email, groups: p.groups, count, weeks: perWeek(times, now), last_login: p.last_login });
    else idle.push({ id: p.id, email: p.email, groups: p.groups, last_login: p.last_login });
  }
  signedIn.sort((x, y) => y.count - x.count || x.email.localeCompare(y.email));
  const inRange = rows.map(r => toMs(r.created_at)).filter(t => t >= from);
  return { days: perDay(inRange, days, now), total: inRange.length, people: signedIn, idle };
}

/**
 * POST /access/all/signins — the same across every site, by site, plus failed sign-ins per day.
 * `failed_logins` has no site (a failure happens before the site is checked), so it is not split by site.
 */
async function allSignIns(db, body, ctx, now = Date.now()) {
  await platformAdmin(db, body, ctx);
  const days = clampDays(body.days);
  const cutoff = since(db, now - WEEKS * 7 * DAY_MS);
  const from = now - days * DAY_MS;
  const { rows } = await db.query('SELECT user_email, project_name, created_at FROM logins WHERE created_at >= $1', [cutoff]);
  const { rows: failed } = await db.query('SELECT attempted_at FROM failed_logins WHERE attempted_at >= $1', [since(db, from)]);
  const { rows: projects } = await q.getProjects(db);
  const { rows: last } = await db.query('SELECT project_name, MAX(created_at) AS last_login FROM logins GROUP BY project_name');
  const { rows: members } = await db.query(
    `SELECT gip.project_name, COUNT(DISTINCT uig.user_email) AS people
     FROM users_in_groups AS uig INNER JOIN groups_in_projects AS gip ON uig.group_name = gip.group_name
     GROUP BY gip.project_name`);
  const lastOf = Object.fromEntries(last.map(r => [r.project_name, r.last_login]));
  const peopleOf = Object.fromEntries(members.map(r => [r.project_name, +r.people]));

  const bySite = {};
  for (const r of rows) (bySite[r.project_name] = bySite[r.project_name] || []).push({ t: toMs(r.created_at), email: r.user_email });
  const sites = projects.map(({ name }) => {
    const all = bySite[name] || [];
    const recent = all.filter(x => x.t >= from);
    return {
      project: name, count: recent.length, signed_in: new Set(recent.map(x => x.email)).size,
      people: peopleOf[name] || 0, weeks: perWeek(all.map(x => x.t), now), last_login: lastOf[name] || null,
    };
  }).sort((x, y) => y.count - x.count || x.project.localeCompare(y.project));
  const inRange = rows.map(r => toMs(r.created_at)).filter(t => t >= from);
  return {
    days: perDay(inRange, days, now), total: inRange.length,
    failed: perDay(failed.map(r => toMs(r.attempted_at)), days, now), failed_total: failed.length,
    sites,
  };
}

// ---- every site -----------------------------------------------------------------------------------

/**
 * POST /access/all/people — every account, with where it is: each site it is on (through a group, a
 * sign-in or an open request there; user.js peopleOfProject states the rule) and its groups on no
 * site. `counts.no_site`: accounts on no site at all, the ones a site's own People list cannot show.
 * Invites for an email with no account are listed under their site (`account: false`).
 */
async function allPeople(db, body, ctx) {
  await platformAdmin(db, body, ctx);
  const { rows: users } = await db.query('SELECT id, email, created_at FROM users ORDER BY email');
  const { rows: projects } = await q.getProjects(db);
  const { rows: memberships } = await db.query('SELECT user_email, group_name FROM users_in_groups');
  const { rows: linked } = await db.query('SELECT DISTINCT group_name FROM groups_in_projects');
  const onASite = new Set(linked.map(r => r.group_name));

  const people = {};
  for (const u of users) people[u.email] = { ...u, account: true, sites: [], loose_groups: [] };
  for (const m of memberships) {
    if (people[m.user_email] && !onASite.has(m.group_name)) people[m.user_email].loose_groups.push(m.group_name);
  }
  for (const { name } of projects) {
    for (const p of await peopleOfProject(db, name)) {
      const person = people[p.email] || (people[p.email] = { id: null, email: p.email, created_at: null, account: false, sites: [], loose_groups: [] });
      person.sites.push({ project: name, groups: p.groups, last_login: p.last_login, sign_ins: p.sign_ins, request: p.request });
    }
  }
  const list = Object.values(people).sort((x, y) => x.email.localeCompare(y.email));
  const accounts = list.filter(p => p.account);
  return {
    people: list,
    counts: {
      total: accounts.length,
      no_site: accounts.filter(p => !p.sites.length).length,
      no_group: accounts.filter(p => p.sites.length && p.sites.every(s => !s.groups.length) && !p.loose_groups.length).length,
      invited: list.length - accounts.length,
    },
  };
}

/** POST /access/all/groups — every group, with its people count and the sites it is on. */
async function allGroups(db, body, ctx) {
  await platformAdmin(db, body, ctx);
  const { rows: groups } = await db.query('SELECT name, meta, created_at, created_by FROM groups ORDER BY name');
  const { rows: links } = await db.query('SELECT group_name, project_name FROM groups_in_projects ORDER BY project_name');
  const { rows: members } = await db.query('SELECT group_name, COUNT(1) AS count FROM users_in_groups GROUP BY group_name');
  const sitesOf = {};
  for (const l of links) (sitesOf[l.group_name] = sitesOf[l.group_name] || []).push(l.project_name);
  const countOf = Object.fromEntries(members.map(r => [r.group_name, +r.count]));
  const list = groups.map(g => ({ ...g, num_members: countOf[g.name] || 0, projects: sitesOf[g.name] || [] }));
  return {
    groups: list,
    counts: {
      total: list.length,
      no_site: list.filter(g => !g.projects.length).length,
      shared: list.filter(g => g.projects.length > 1).length,
      empty: list.filter(g => !g.num_members).length,
    },
  };
}

/** POST /access/all/sites — every site: its people (peopleCounts), its groups, its admins group's size, its last sign-in. */
async function allSites(db, body, ctx) {
  await platformAdmin(db, body, ctx);
  const { rows: projects } = await q.getProjects(db);
  const { rows: links } = await db.query('SELECT project_name, COUNT(1) AS count FROM groups_in_projects GROUP BY project_name');
  const { rows: last } = await db.query('SELECT project_name, MAX(created_at) AS last_login FROM logins GROUP BY project_name');
  const groupsOf = Object.fromEntries(links.map(r => [r.project_name, +r.count]));
  const lastOf = Object.fromEntries(last.map(r => [r.project_name, r.last_login]));
  const sites = [];
  for (const { name, created_at } of projects) {
    const people = await peopleOfProject(db, name);
    sites.push({
      project: name, created_at, counts: peopleCounts(people), groups: groupsOf[name] || 0,
      admins: people.filter(p => p.groups.includes(`${name} Admin`)).length, last_login: lastOf[name] || null,
    });
  }
  return { sites };
}

module.exports = { summary, mine, signIns, allSignIns, allPeople, allGroups, allSites, perDay, perWeek };
