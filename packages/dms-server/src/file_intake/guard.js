'use strict';
/**
 * A fetch of a file from the internet on someone's behalf, that can't be pointed at this server's own network
 * (agent-design-systems-full-method.md, P7: `file_import`).
 *
 *   - https only (every hop), on port 443 only
 *   - the host name is resolved here, EVERY address it resolves to must be a public unicast address, and the
 *     connection goes to the address that was checked (the socket's lookup is pinned to it), so a name that
 *     answers differently the second time (DNS rebinding) gets nowhere
 *   - redirects are followed by hand, at most MAX_REDIRECTS, each hop checked as the first
 *   - one deadline for the whole fetch, redirects included; a byte cap on the body, after decompression
 *   - no cookies, no credentials, no proxy
 *
 * Refused addresses (`isPublicAddress`): unspecified, loopback, private (RFC 1918), CGNAT (100.64/10),
 * link-local (cloud metadata lives at 169.254.169.254), benchmarking, documentation, multicast, reserved and
 * broadcast; on IPv6 the same kinds (::, ::1, fc00::/7, fe80::/10, fec0::/10, ff00::/8, documentation) and
 * every form that embeds an IPv4 address (v4-mapped ::ffff:0:0/96, v4-compatible, NAT64 64:ff9b::/96, 6to4
 * 2002::/16, Teredo 2001::/32), since what they reach can't be judged from the outside.
 */
const dns = require('dns');
const net = require('net');
const https = require('https');
const http = require('http');
const zlib = require('zlib');

const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 15000;

// two lists: a BlockList checks an IPv4 address against its IPv6 rules too (as ::ffff:a.b.c.d)
const blocked4 = new net.BlockList();
const blocked6 = new net.BlockList();
for (const [a, p] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked4.addSubnet(a, p, 'ipv4');
for (const [a, p] of [
  ['::', 128], ['::1', 128], ['::', 96], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64],
  ['2001::', 32], ['2001:2::', 48], ['2001:db8::', 32], ['2001:10::', 28], ['2001:20::', 28], ['2002::', 16],
  ['3fff::', 20], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
]) blocked6.addSubnet(a, p, 'ipv6');

/** Whether `address` (an IP literal) is a public unicast address this server may connect to for someone. */
function isPublicAddress(address) {
  const ip = String(address || '').replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  const family = net.isIP(ip);
  if (family === 4) return !blocked4.check(ip, 'ipv4');
  if (family === 6) {
    // only global unicast (2000::/3) at all, then the special ranges inside it
    const first = parseInt(ip.split(':')[0] || '0', 16);
    if (!ip.includes(':') || Number.isNaN(first) || (first & 0xe000) !== 0x2000) return false;
    return !blocked6.check(ip, 'ipv6');
  }
  return false;
}

const refuse = (message, code = 'refused') => Object.assign(new Error(message), { status: 400, code });

/** The addresses a host name resolves to, every one of them checked. Returns the first. */
async function resolvePublic(hostname, { isAllowed, lookup }) {
  const host = hostname.replace(/^\[|\]$/g, '');
  let addresses;
  if (net.isIP(host)) addresses = [{ address: host, family: net.isIP(host) }];
  else {
    try { addresses = await lookup(host); } catch (e) { throw refuse(`${hostname} doesn't resolve (${e.code || e.message}).`, 'dns'); }
  }
  if (!addresses.length) throw refuse(`${hostname} doesn't resolve.`, 'dns');
  for (const a of addresses) {
    if (!isAllowed(a.address)) throw refuse(`${hostname} is a private or local address (${a.address}); only public internet addresses can be fetched.`, 'private_address');
  }
  return addresses[0];
}

const defaultLookup = (host) => dns.promises.lookup(host, { all: true, verbatim: true });

/**
 * Fetches `url`. Returns { url (the final one), status, contentType, body (Buffer) } for a 200; throws an Error
 * with `status` 400 and a `code` for anything refused (bad URL, private address, too many redirects, too big,
 * timeout, an HTTP error).
 *
 * Options (the last three are for the tests only; the routes never pass them):
 *   maxBytes     the body's cap, after decompression (required)
 *   headers      extra request headers (User-Agent, Accept)
 *   isAllowed    (ip) => boolean, default isPublicAddress
 *   allowHttp    also take http:// (and any port)
 *   lookup       (host) => [{ address, family }]
 */
async function guardedFetch(url, { maxBytes, headers = {}, timeoutMs = TIMEOUT_MS, isAllowed = isPublicAddress, allowHttp = false, lookup = defaultLookup } = {}) {
  if (!Number.isInteger(maxBytes) || maxBytes <= 0) throw new Error('guardedFetch: maxBytes');
  const deadline = Date.now() + timeoutMs;
  let current = url;
  for (let hop = 0; ; hop++) {
    let u;
    try { u = new URL(current); } catch { throw refuse(`"${String(current).slice(0, 200)}" isn't a URL.`, 'bad_url'); }
    const okProtocol = u.protocol === 'https:' || (allowHttp && u.protocol === 'http:');
    if (!okProtocol) throw refuse(`Only https:// addresses can be fetched (got ${u.protocol}).`, 'not_https');
    if (u.username || u.password) throw refuse('Addresses with a user name or password are not fetched.', 'bad_url');
    if (!allowHttp && u.port && u.port !== '443') throw refuse(`Only the standard https port is fetched (got ${u.port}).`, 'bad_port');
    const target = await resolvePublic(u.hostname, { isAllowed, lookup });
    const left = deadline - Date.now();
    if (left <= 0) throw refuse('The fetch took too long.', 'timeout');
    const res = await requestOnce(u, target, { headers, timeoutMs: left, maxBytes });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      if (hop >= MAX_REDIRECTS) throw refuse(`More than ${MAX_REDIRECTS} redirects.`, 'redirects');
      if (!res.location) throw refuse(`A redirect (${res.status}) with no address.`, 'redirects');
      current = new URL(res.location, u).href;
      continue;
    }
    if (res.status !== 200) throw refuse(`${u.host} answered ${res.status}.`, 'http_status');
    return { url: u.href, status: res.status, contentType: res.contentType, body: res.body };
  }
}

/** One request to the checked address; the body read only for a 200. */
function requestOnce(u, target, { headers, timeoutMs, maxBytes }) {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request({
      protocol: u.protocol, hostname: u.hostname.replace(/^\[|\]$/g, ''), port: u.port || undefined,
      path: `${u.pathname}${u.search}`, method: 'GET', agent: false,
      // the connection goes to the address checked above, never to a second answer for the name
      lookup: (hostname, opts, cb) => (opts && opts.all ? cb(null, [{ address: target.address, family: target.family }]) : cb(null, target.address, target.family)),
      servername: net.isIP(u.hostname.replace(/^\[|\]$/g, '')) ? undefined : u.hostname,
      headers: { 'Accept-Encoding': 'gzip, br, deflate', 'User-Agent': 'dms-server file import', ...headers },
      timeout: timeoutMs,
    });
    const timer = setTimeout(() => req.destroy(refuse('The fetch took too long.', 'timeout')), timeoutMs);
    const done = (fn, v) => { clearTimeout(timer); fn(v); };
    req.on('timeout', () => req.destroy(refuse('The fetch took too long.', 'timeout')));
    req.on('error', (e) => done(reject, e.code === 'refused' || e.status ? e : refuse(`The fetch failed: ${e.message}`, 'network')));
    req.on('response', (res) => {
      const status = res.statusCode;
      if (status !== 200) {
        res.resume();
        return done(resolve, { status, location: res.headers.location || null });
      }
      const declared = parseInt(res.headers['content-length'], 10);
      const enc = String(res.headers['content-encoding'] || 'identity').toLowerCase().trim();
      if (enc === 'identity' && Number.isInteger(declared) && declared > maxBytes) {
        req.destroy();
        return done(reject, refuse(`The file is ${declared} bytes; at most ${maxBytes}.`, 'too_big'));
      }
      let stream = res;
      if (enc === 'gzip' || enc === 'x-gzip') stream = res.pipe(zlib.createGunzip());
      else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress());
      else if (enc === 'deflate') stream = res.pipe(zlib.createInflate());
      else if (enc !== 'identity') { req.destroy(); return done(reject, refuse(`Unknown content encoding ${enc}.`, 'encoding')); }
      const chunks = [];
      let size = 0;
      stream.on('data', (c) => {
        size += c.length;
        if (size > maxBytes) { req.destroy(); stream.destroy(); done(reject, refuse(`The file is larger than ${maxBytes} bytes.`, 'too_big')); return; }
        chunks.push(c);
      });
      stream.on('error', (e) => done(reject, e.status ? e : refuse(`The fetch failed: ${e.message}`, 'network')));
      stream.on('end', () => done(resolve, { status, contentType: String(res.headers['content-type'] || ''), body: Buffer.concat(chunks) }));
    });
    req.end();
  });
}

module.exports = { guardedFetch, isPublicAddress, MAX_REDIRECTS, TIMEOUT_MS };
