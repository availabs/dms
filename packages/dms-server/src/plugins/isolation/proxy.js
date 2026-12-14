/**
 * Forwards a request for an isolated plugin's routes to its process, over its Unix socket.
 * Task: src/dms/planning/tasks/current/plugin-isolation-level-2.md (design F, phase P3).
 *
 * Mounted where a data type's routes go (`/dama-admin/:pgEnv/<type>`), after the server's own checks: the write
 * gate (a non-GET route needs a signed-in user unless it is a declared open route) and enforce-mode auth.
 *
 * Going in: cookies, Authorization, CSRF and proxy headers are removed, and so is any header the caller sent that
 * looks like the server's own (`x-dms-plugin-*`). The server adds the per-process secret, a request id (the plugin
 * passes it back to have permissions checked for this user) and the user's id, email and groups, never a token.
 * Bodies the server already parsed are sent again as JSON (or as the original bytes / text); others stream.
 * Outside declared long routes a body is capped (DMS_PLUGIN_MAX_BODY_MB, 50) and the answer must come in 30 s.
 *
 * Coming back: Set-Cookie is dropped, `X-Content-Type-Options: nosniff` and a sandboxing Content-Security-Policy
 * are added, and HTML, SVG, JavaScript and XML answers are refused unless the admin accepted that permission
 * (`activeContent`), because they would run as this site for whoever opens them.
 */

const http = require('http');
const crypto = require('crypto');
const { recordRequest, forgetRequest, sanitizeUser } = require('./hostServer');
const { compileOpenRoute } = require('../../dama/datatypes/auth');
const { requestApp } = require('../../routes/auth/requestUser');

const DROP_IN = new Set(['cookie', 'authorization', 'proxy-authorization', 'x-csrf-token', 'x-xsrf-token', 'csrf-token',
  'connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'te', 'trailer', 'host', 'content-length', 'expect']);
// Response headers a plugin may send: an allow-list, so Clear-Site-Data, Refresh, Link, NEL / Report-To and the
// like never reach the site's visitors (security review finding 8). Location only to a path on this site.
const KEEP_OUT = new Set(['content-type', 'content-length', 'content-disposition', 'content-encoding', 'content-language',
  'content-range', 'accept-ranges', 'etag', 'last-modified', 'vary', 'retry-after', 'x-total-count']);
const ACTIVE = [
  { kind: 'html', re: /^(text\/html|application\/xhtml)/i },
  { kind: 'svg', re: /^image\/svg/i },
  { kind: 'javascript', re: /(java|ecma)script|^text\/jscript/i },
  { kind: 'html', re: /^(application|text)\/xml|\+xml/i },
];

function proxyFor(sup) {
  const spec = sup.spec;
  const longRoutes = spec.longRoutes.map(compileOpenRoute);
  return async function isolatedPluginProxy(req, res) {
    const maxBody = (Number(process.env.DMS_PLUGIN_MAX_BODY_MB) || 50) * 1024 * 1024;
    const isLong = longRoutes.some(o => o.method === req.method && o.re.test(req.path));
    try { await sup.ensure(); } catch (e) { return res.status(e.status || 503).json({ error: e.message }); }

    const requestId = crypto.randomUUID();
    const user = req.availAuthContext?.user || null;
    recordRequest(requestId, { plugin: spec.name, user, host: req.headers.host, pgEnv: req.params.pgEnv, app: requestApp(req) });

    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) {
      const key = k.toLowerCase();
      if (DROP_IN.has(key) || key.startsWith('x-dms-plugin-') || key.startsWith('x-forwarded-')) continue;
      headers[key] = v;
    }
    headers['x-dms-plugin-secret'] = sup.secret;
    headers['x-dms-plugin-request'] = requestId;
    headers['x-dms-plugin-host'] = String(req.headers.host || '');
    if (user) headers['x-dms-plugin-user'] = JSON.stringify(sanitizeUser(user));

    let body = null;
    if (req._body) {
      if (Buffer.isBuffer(req.body)) body = req.body;
      else if (typeof req.body === 'string') body = Buffer.from(req.body);
      else { body = Buffer.from(JSON.stringify(req.body ?? {})); headers['content-type'] = 'application/json'; }
      if (!isLong && body.length > maxBody) { forgetRequest(requestId); return res.status(413).json({ error: 'request body too large' }); }
      headers['content-length'] = String(body.length);
    }

    const target = `/dama-admin/${encodeURIComponent(req.params.pgEnv)}/${spec.dataType}${req.url === '/' ? '' : req.url}`;
    let done = false;
    const finish = () => { if (!done) { done = true; forgetRequest(requestId); } };
    res.on('close', finish);
    res.on('finish', finish);

    await sup.use(() => new Promise((resolve) => {
      const up = http.request({ socketPath: sup.socketPath, method: req.method, path: target, headers }, (pres) => {
        const type = String(pres.headers['content-type'] || '');
        const active = ACTIVE.find(a => a.re.test(type));
        if (active && !spec.activeContent.has(active.kind)) {
          pres.resume();
          if (!res.headersSent) res.status(502).json({ error: `plugin ${spec.name} answered ${type.split(';')[0]}, which it is not allowed to serve on this site` });
          return resolve();
        }
        const out = {};
        for (const [k, v] of Object.entries(pres.headers)) if (KEEP_OUT.has(k.toLowerCase())) out[k] = v;
        if (!out['content-type']) out['content-type'] = 'application/octet-stream';
        const loc = pres.headers.location;
        if (typeof loc === 'string' && /^\/(?![\/\\])/.test(loc) && !/[\r\n]/.test(loc)) out.location = loc;
        // a plugin's answer is never cached by a shared cache: it may depend on who asked
        out['cache-control'] = /no-store/i.test(String(pres.headers['cache-control'] || '')) ? 'private, no-store' : 'private';
        out['x-content-type-options'] = 'nosniff';
        out['content-security-policy'] = active ? "sandbox allow-scripts allow-forms; default-src 'self'" : "sandbox; default-src 'none'";
        res.writeHead(pres.statusCode || 502, out);
        pres.pipe(res);
        pres.on('end', resolve);
        pres.on('error', resolve);
      });
      const fail = (status, message) => {
        up.destroy();
        if (!res.headersSent) res.status(status).json({ error: message });
        else res.destroy();
        resolve();
      };
      up.on('error', (e) => fail(502, `plugin ${spec.name}: ${e.message}`));
      if (!isLong) up.setTimeout(30000, () => fail(504, `plugin ${spec.name} did not answer in 30 s`));
      res.on('close', () => { if (!res.writableEnded) up.destroy(); resolve(); });

      if (body) { up.end(body); return; }
      if (req.readableEnded || req.method === 'GET' || req.method === 'HEAD') { up.end(); return; }
      let size = 0;
      req.on('data', (chunk) => {
        size += chunk.length;
        if (!isLong && size > maxBody) { req.unpipe(up); fail(413, 'request body too large'); }
      });
      req.pipe(up);
    }));
  };
}

module.exports = { proxyFor };
