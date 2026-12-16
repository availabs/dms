/**
 * Request/response between the server and a plugin process, both directions, over a framed stream (`framed`): a
 * 4-byte length then that many bytes of JSON. Not Node's built-in IPC channel: its reader buffers until a newline
 * with no limit, so a plugin writing bytes without one could grow the server's memory until it dies (security
 * review 2026-12-14, finding 3). Here a frame over MAX_MESSAGE ends the channel and `onViolation` kills the child.
 * Task: src/dms/planning/tasks/current/plugin-isolation-level-2.md (P3).
 *
 *   { t: 'call', id, method, args }    → handled by the other side's handler for `method`
 *   { t: 'ok', id, result } | { t: 'err', id, error: { message, status } }
 *   { t: 'note', method, args }        → one-way, no answer
 *
 * Values travel as JSON (`serialization: 'json'`): no functions, no Buffers (send base64), no Dates (send strings).
 * An error crosses as message and HTTP status only; its stack stays on the side that threw it.
 */

const EventEmitter = require('events');
const MAX_MESSAGE = 8 * 1024 * 1024;

/**
 * An endpoint over a duplex stream (a socketpair end): `send(msg)`, `connected`, events `message`, `disconnect`.
 * A frame larger than `max`, or one that is not JSON, ends it and emits `violation` with the reason.
 */
function framed(stream, { max = MAX_MESSAGE } = {}) {
  const ep = new EventEmitter();
  let buf = Buffer.alloc(0);
  let open = true;
  const end = (why) => {
    if (!open) return;
    open = false;
    if (why) ep.emit('violation', why);
    try { stream.destroy(); } catch {}
    ep.emit('disconnect');
  };
  stream.on('data', (chunk) => {
    if (!open) return;
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    while (open && buf.length >= 4) {
      const len = buf.readUInt32BE(0);
      if (len > max) return end(`a message of ${len} bytes (limit ${max})`);
      if (buf.length < 4 + len) {
        if (buf.length > max + 4) return end('a message over the limit');
        return;
      }
      const body = buf.subarray(4, 4 + len);
      buf = buf.subarray(4 + len);
      let msg;
      try { msg = JSON.parse(body.toString('utf8')); } catch { return end('a message that is not JSON'); }
      ep.emit('message', msg);
    }
  });
  stream.on('close', () => end());
  stream.on('error', () => end());
  Object.defineProperty(ep, 'connected', { get: () => open });
  ep.send = (msg) => {
    const body = Buffer.from(JSON.stringify(msg));
    const head = Buffer.alloc(4); head.writeUInt32BE(body.length, 0);
    stream.write(Buffer.concat([head, body]));
  };
  ep.close = () => end();
  return ep;
}

function createChannel(endpoint, { handlers = {}, timeoutMs = 60000, onUnknown, maxInFlight = 0 } = {}) {
  let next = 1;
  let active = 0;
  const pending = new Map();
  let closed = false;

  const send = (msg) => {
    if (closed || !endpoint.connected) throw Object.assign(new Error('the plugin process is not running'), { status: 503 });
    const size = Buffer.byteLength(JSON.stringify(msg));
    if (size > MAX_MESSAGE) throw Object.assign(new Error(`message too large (${size} bytes)`), { status: 413 });
    endpoint.send(msg);
  };

  const onMessage = async (msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'ok' || msg.t === 'err') {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.t === 'ok') p.resolve(msg.result);
      else p.reject(Object.assign(new Error(msg.error?.message || 'error'), { status: msg.error?.status }));
      return;
    }
    if (msg.t !== 'call' && msg.t !== 'note') return;
    const fn = typeof msg.method === 'string' && Object.hasOwn(handlers, msg.method) ? handlers[msg.method] : null;
    if (!fn) {
      if (msg.t === 'call') { try { send({ t: 'err', id: msg.id, error: { message: `unknown call ${msg.method}`, status: 404 } }); } catch {} }
      onUnknown?.(msg.method);
      return;
    }
    // a plugin may not hold more than maxInFlight of the server's handlers at once (finding 9)
    if (maxInFlight && active >= maxInFlight) {
      if (msg.t === 'call') { try { send({ t: 'err', id: msg.id, error: { message: `more than ${maxInFlight} calls at once`, status: 429 } }); } catch {} }
      return;
    }
    active++;
    try {
      const result = await fn(...(Array.isArray(msg.args) ? msg.args : []));
      if (msg.t === 'call') send({ t: 'ok', id: msg.id, result: result === undefined ? null : result });
    } catch (e) {
      if (msg.t === 'call') {
        try { send({ t: 'err', id: msg.id, error: { message: e?.message || String(e), status: e?.status || 500 } }); } catch {}
      }
    } finally { active--; }
  };
  endpoint.on('message', onMessage);

  const failAll = (why) => {
    closed = true;
    for (const [id, p] of pending) { clearTimeout(p.timer); p.reject(Object.assign(new Error(why), { status: 503 })); pending.delete(id); }
  };
  endpoint.on('disconnect', () => failAll('the plugin process ended'));
  endpoint.on('exit', () => failAll('the plugin process ended'));
  // handlers as an object without a prototype: `constructor`, `toString` are not calls
  handlers = Object.assign(Object.create(null), handlers);

  return {
    call(method, args = [], { timeout = timeoutMs } = {}) {
      return new Promise((resolve, reject) => {
        const id = next++;
        const timer = timeout ? setTimeout(() => {
          pending.delete(id);
          reject(Object.assign(new Error(`${method}: no answer in ${timeout} ms`), { status: 504 }));
        }, timeout) : null;
        pending.set(id, { resolve, reject, timer });
        try { send({ t: 'call', id, method, args }); } catch (e) { clearTimeout(timer); pending.delete(id); reject(e); }
      });
    },
    note(method, args = []) { try { send({ t: 'note', method, args }); } catch {} },
    handle(method, fn) { handlers[method] = fn; },
    get pending() { return pending.size; },
    close() { endpoint.off('message', onMessage); failAll('closed'); },
  };
}

module.exports = { createChannel, framed, MAX_MESSAGE };
