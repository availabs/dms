/*
 * dms-bridge.js: the DMS bridge for a static app. Load it from the app's own origin:
 *
 *   <script src="/_app/_dms/bridge.js"></script>
 *
 *   const me = await dms.user()                          // { id, email, groups } or null
 *   const rows = await dms.rows('character').list()      // [{ id, kind, ...fields, created_by, ... }]
 *   const row = await dms.rows('character').get(id)
 *   const made = await dms.rows('character').create({ name: 'Vex', hp: 10 })
 *   await dms.rows('character').update(made.id, { hp: 9 })
 *   await dms.rows('character').delete(made.id)
 *   const stop = dms.rows('character').subscribe(rows => …)   // polls list(); returns a stop function
 *
 * A refused call rejects with an Error whose `code` is one of: sign_in_required, refused (the server said
 * no: the user lacks the permission, or the row isn't theirs), forbidden (the same, with the server's
 * reason), kind_not_declared, not_found, bad_request, too_large, not_in_dms (the page isn't inside a DMS
 * host), failed. Only kinds listed in the app's dms-app.json can be used.
 *
 * Each call is a postMessage to the DMS page that frames this app. That page checks where the message
 * came from and what it asks for, then makes the request as the signed-in user; this script never sees
 * the user's sign-in token. Messages go only to the page that answered the handshake, and replies are
 * taken only from it.
 */
(function () {
  'use strict';
  if (window.dms && window.dms.__bridge) return;
  var TAG = 'dms_bridge', VERSION = 1;
  var hostOrigin = null;
  var pending = {};
  var seq = 0;
  var readyResolve;
  var ready = new Promise(function (res) { readyResolve = res; });
  var framed = window.parent && window.parent !== window;

  function msg(type, extra) { var m = { type: type }; m[TAG] = VERSION; for (var k in extra) m[k] = extra[k]; return m; }

  window.addEventListener('message', function (e) {
    if (!framed || e.source !== window.parent) return;
    var d = e.data;
    if (!d || typeof d !== 'object' || d[TAG] !== VERSION) return;
    if (d.type === 'welcome') {
      if (hostOrigin === null) { hostOrigin = e.origin; readyResolve(true); }
      return;
    }
    if (e.origin !== hostOrigin || d.type !== 'response' || !pending[d.id]) return;
    var p = pending[d.id];
    delete pending[d.id];
    if (d.ok) p.resolve(d.result);
    else {
      var err = new Error((d.error && d.error.message) || 'The request failed.');
      err.code = (d.error && d.error.code) || 'failed';
      p.reject(err);
    }
  });

  // say hello until the host answers (it may still be loading); the hello carries nothing
  if (framed) {
    var tries = 0;
    (function hello() {
      if (hostOrigin !== null || tries++ > 50) return;
      window.parent.postMessage(msg('hello', {}), '*');
      setTimeout(hello, 200);
    })();
  }

  function call(op, kind, args) {
    if (!framed) {
      var e = new Error('This app is not running inside a DMS page.');
      e.code = 'not_in_dms';
      return Promise.reject(e);
    }
    return ready.then(function () {
      return new Promise(function (resolve, reject) {
        var id = 'r' + (++seq) + '_' + Date.now().toString(36);
        pending[id] = { resolve: resolve, reject: reject };
        window.parent.postMessage(msg('request', { id: id, op: op, kind: kind, args: args || [] }), hostOrigin);
      });
    });
  }

  function rows(kind) {
    return {
      list: function () { return call('list', kind); },
      get: function (id) { return call('get', kind, [id]); },
      create: function (data) { return call('create', kind, [data]); },
      update: function (id, patch) { return call('update', kind, [id, patch]); },
      delete: function (id) { return call('delete', kind, [id]); },
      // no push channel yet: re-reads every `ms` (default 5 s) and calls fn when the list changed
      subscribe: function (fn, ms) {
        var last = null, stopped = false, timer = null;
        function tick() {
          if (stopped) return;
          call('list', kind).then(function (r) {
            var s = JSON.stringify(r);
            if (!stopped && s !== last) { last = s; fn(r); }
          }, function () {}).then(function () { if (!stopped) timer = setTimeout(tick, ms || 5000); });
        }
        tick();
        return function () { stopped = true; if (timer) clearTimeout(timer); };
      },
    };
  }

  window.dms = {
    __bridge: VERSION,
    ready: ready,
    user: function () { return call('user'); },
    rows: rows,
  };
})();
