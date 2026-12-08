const handlers = require('../handlers/push');

module.exports = [
  { route: '/push/key', method: 'post', handler: handlers.pushKey },
  { route: '/push/subscribe', method: 'post', handler: handlers.pushSubscribe },
  { route: '/push/unsubscribe', method: 'post', handler: handlers.pushUnsubscribe },
  { route: '/push/devices', method: 'post', handler: handlers.pushDevices },
  { route: '/push/devices/remove', method: 'post', handler: handlers.pushDeviceRemove },
  { route: '/push/test', method: 'post', handler: handlers.pushTest },
];
