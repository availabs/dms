/**
 * Project management handlers.
 * Each function takes (db, body) where body is req.body from Express.
 */

const { verifyAndGetUserData } = require('./auth');
const q = require('../utils/queries');
const { allSitesAuthority } = require('../utils/permissions');

/**
 * POST /projects — list projects: a holder of `all-sites` on the calling site sees all; anyone else
 * sees the projects they belong to.
 */
async function getProjects(db, body, ctx) {
  const { token } = body;
  const userData = await verifyAndGetUserData(db, token);

  if (await allSitesAuthority(db, userData, body, ctx)) {
    const { rows } = await q.getProjects(db);
    return rows;
  }

  const { rows } = await db.query(
    `SELECT DISTINCT p.*
     FROM projects AS p
     INNER JOIN groups_in_projects AS gip ON p.name = gip.project_name
     INNER JOIN users_in_groups AS uig ON gip.group_name = uig.group_name
     WHERE uig.user_email = $1`,
    [userData.email]
  );
  return rows;
}

/**
 * POST /project/create — create a project (`all-sites` on the calling site). It links no group: until
 * 2026-12-11 every new project got the group `AVAIL` at level 10 (owner: "We should stop adding AVAIL on
 * every project that gets created"). Links that exist are left alone.
 */
async function createProject(db, body, ctx) {
  const { token, name } = body;
  const userData = await verifyAndGetUserData(db, token);

  if (!(await allSitesAuthority(db, userData, body, ctx))) throw new Error('You do not have the required authority to create projects.');

  await q.createProject(db, name, userData.email);
  return { message: `Project ${name} was created.` };
}

/** POST /project/delete — delete project (`all-sites` on the calling site) */
async function deleteProject(db, body, ctx) {
  const { token, name } = body;
  const userData = await verifyAndGetUserData(db, token);

  if (!(await allSitesAuthority(db, userData, body, ctx))) throw new Error('You do not have the required authority to delete projects.');

  await q.deleteProject(db, name);
  return { message: `Project ${name} was deleted.` };
}

module.exports = {
  getProjects,
  createProject,
  deleteProject,
};
