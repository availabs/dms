const handlers = require('../handlers/access');

// The Access pages' reads (planning/tasks/current/access-pages-build-from-v6-designs.md). All read-only.
module.exports = [
  { route: '/access/summary', method: 'post', handler: handlers.summary },
  { route: '/access/mine', method: 'post', handler: handlers.mine },
  { route: '/access/signins', method: 'post', handler: handlers.signIns },
  // the whole auth database: the platform group only
  { route: '/access/all/people', method: 'post', handler: handlers.allPeople },
  { route: '/access/all/groups', method: 'post', handler: handlers.allGroups },
  { route: '/access/all/sites', method: 'post', handler: handlers.allSites },
  { route: '/access/all/signins', method: 'post', handler: handlers.allSignIns },
];
