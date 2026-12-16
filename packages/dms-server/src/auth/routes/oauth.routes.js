// The consent page's calls for an OAuth sign-in to /mcp (auth/oauth.js; patterns/auth/pages/authDevice.jsx)
const oauth = require('../oauth');

module.exports = [
  { route: '/oauth/consent/show', method: 'post', handler: oauth.consentShow },
  { route: '/oauth/consent/approve', method: 'post', handler: oauth.consentApprove },
  { route: '/oauth/consent/deny', method: 'post', handler: oauth.consentDeny },
];
