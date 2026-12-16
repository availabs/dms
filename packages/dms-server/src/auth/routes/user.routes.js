const handlers = require('../handlers/user');

module.exports = [
  { route: '/users', method: 'post', handler: handlers.getUsers },
  { route: '/users/bygroup', method: 'post', handler: handlers.getUsersByGroup },
  { route: '/users/byProject', method: 'post', handler: handlers.getUsersByProject },
  { route: '/user/group/assign', method: 'post', handler: handlers.assignToGroup },
  { route: '/user/group/remove', method: 'post', handler: handlers.removeFromGroup },
  { route: '/user/delete', method: 'post', handler: handlers.deleteUser },
  { route: '/user/project/remove', method: 'post', handler: handlers.removeFromProject },
  // Read-only preview of the route above (a destructive route never takes a preview flag).
  { route: '/user/project/remove/plan', method: 'post', handler: handlers.planRemoveFromProject },
  // "Disable account": remove from every group on every site (the platform group only), and its preview
  { route: '/user/disable', method: 'post', handler: handlers.disableUser },
  { route: '/user/disable/plan', method: 'post', handler: handlers.planDisableUser },
  // An account with a known password, and setting someone's password: each its own site verb
  // (`create-user`, `set-user-password`), each its own route. No flag on another route does either.
  { route: '/user/create', method: 'post', handler: handlers.createWithPassword },
  { route: '/user/password/set', method: 'post', handler: handlers.setPassword },
  { route: '/user/password/set/check', method: 'post', handler: handlers.checkSetPassword },
  { route: '/user/create/fake', method: 'post', handler: handlers.createFake },
  { route: '/users/preferences', method: 'post', handler: handlers.getUsersPreferences },
];
