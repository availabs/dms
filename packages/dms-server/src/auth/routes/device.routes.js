// Browser-approval ("device") sign-in: handlers/device.js
const handlers = require('../handlers/device');

module.exports = [
  { route: '/device/start', method: 'post', handler: handlers.deviceStart },
  { route: '/device/show', method: 'post', handler: handlers.deviceShow },
  { route: '/device/approve', method: 'post', handler: handlers.deviceApprove },
  { route: '/device/deny', method: 'post', handler: handlers.deviceDeny },
  { route: '/device/token', method: 'post', handler: handlers.deviceToken },
];
