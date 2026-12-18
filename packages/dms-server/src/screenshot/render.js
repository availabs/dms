'use strict';
/**
 * Headless Chromium for page_screenshot (./index.js): one browser for the process, launched on the first screenshot
 * and closed when idle; a new, empty browser context per width, so nothing (cookies, storage, cache) carries from one
 * screenshot to the next.
 *
 * Every request the page makes goes through ./origins.js requestPolicy: this server's origins are fetched with
 * redirects stopped and checked (a redirect to anywhere else is refused); a public https sub-resource is fetched by
 * the server through the file intake guard and handed to the page; everything else is refused. Service workers,
 * downloads, pop-ups and dialogs are off.
 *
 * A draft render (`hideEditChrome`, page_screenshot of a page's draft through its edit route) hides every element marked
 * `data-dms-edit-chrome` (the page editor's own controls), as `data-dms-loading` marks what the render waits for.
 *
 * playwright-core is an optional peer dependency (as puppeteer-core is for PDF export): loaded on the first
 * screenshot, so a server without it starts and answers with what to install. The browser: DMS_SCREENSHOT_CHROME,
 * else PUPPETEER_EXECUTABLE_PATH, the usual system paths, then Playwright's own download.
 */
const fs = require('fs');
const { requestPolicy } = require('./origins');
const { COOKIE } = require('../auth/session');

const IDLE_CLOSE_MS = 60_000;
const QUIET_MS = 600;
const STREAM_MS = 15_000;
// after its response a request counts this much longer at most: Chrome never reports a body the page doesn't read
// (a fire-and-forget fetch, like the session sync) as finished
const BODY_MS = 1_500;
const PROXY_MAX_BYTES = 5 * 1024 * 1024;
const PROXY_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 dms-server-screenshot';

const INSTALL = 'page_screenshot needs a headless browser on the server. In the app folder (beside @availabs/dms-server): '
  + 'npm install playwright-core; then a Chromium: set DMS_SCREENSHOT_CHROME to its path, or install the system package '
  + '(apt install chromium), or run npx playwright install chromium.';

const noBrowser = (detail) => Object.assign(new Error(detail ? `${INSTALL} (${detail})` : INSTALL), { status: 501, code: 'no_browser' });

/** playwright-core's chromium, or a 501 saying what to install. */
function loadChromium() {
  try {
    return require('playwright-core').chromium;
  } catch (e) {
    if (e.code === 'MODULE_NOT_FOUND' && /playwright-core/.test(e.message)) throw noBrowser();
    throw e;
  }
}

const CHROME_PATHS = () => [
  process.env.DMS_SCREENSHOT_CHROME,
  process.env.PUPPETEER_EXECUTABLE_PATH,
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
].filter(Boolean);

function executablePath(chromium) {
  const set = process.env.DMS_SCREENSHOT_CHROME;
  if (set && !fs.existsSync(set)) throw noBrowser(`DMS_SCREENSHOT_CHROME is ${set}, which doesn't exist`);
  const found = CHROME_PATHS().find((p) => fs.existsSync(p));
  if (found) return found;
  try { const p = chromium.executablePath(); if (p && fs.existsSync(p)) return p; } catch { /* none downloaded */ }
  throw noBrowser('no Chromium found');
}

let browserP = null;
let idleTimer = null;
let active = 0;

async function browser() {
  clearTimeout(idleTimer);
  if (!browserP) {
    const chromium = loadChromium();
    const exe = executablePath(chromium);
    const args = ['--disable-dev-shm-usage', '--disable-extensions', '--no-first-run', '--mute-audio', '--font-render-hinting=none'];
    if (process.getuid?.() === 0) args.push('--no-sandbox');
    browserP = chromium.launch({ executablePath: exe, headless: true, args }).then((b) => {
      b.on('disconnected', () => { browserP = null; });
      return b;
    }, (e) => { browserP = null; throw noBrowser(`Chromium at ${exe} didn't start: ${String(e.message).split('\n')[0]}`); });
  }
  return browserP;
}

function release() {
  if (--active > 0) return;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    const p = browserP;
    browserP = null;
    if (p) p.then((b) => b.close()).catch(() => {});
  }, IDLE_CLOSE_MS);
  idleTimer.unref?.();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Waits until no request is in flight and nothing carries data-dms-loading, for QUIET_MS straight; then fonts. */
async function settle(page, inflight, deadline) {
  let quietSince = Date.now();
  while (Date.now() < deadline) {
    const loading = await page.evaluate(() => !!document.querySelector('[data-dms-loading]')).catch(() => false);
    if (inflight() === 0 && !loading) { if (Date.now() - quietSince >= QUIET_MS) break; } else quietSince = Date.now();
    await sleep(150);
  }
  const left = Math.max(0, deadline - Date.now());
  await Promise.race([page.evaluate(() => document.fonts && document.fonts.ready.then(() => true)).catch(() => {}), sleep(Math.min(left, 3000))]);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))).catch(() => {});
}

/** A PNG made smaller, by drawing it in a plain page at a fraction of its size; JPEG when that is still too big. */
async function downscale(b, png, width, height, maxBytes) {
  const ctx = await b.newContext({ deviceScaleFactor: 1, javaScriptEnabled: false });
  try {
    let factor = Math.max(0.25, Math.min(0.9, Math.sqrt(maxBytes / png.length) * 0.9));
    let out = png, type = 'image/png', w = width, h = height;
    for (let i = 0; i < 3 && out.length > maxBytes; i++) {
      w = Math.max(1, Math.round(width * factor));
      h = Math.max(1, Math.round(height * factor));
      const p = await ctx.newPage({ viewport: { width: w, height: h } });
      await p.setContent(`<html><body style="margin:0"><img style="display:block;width:${w}px;height:${h}px" src="data:image/png;base64,${png.toString('base64')}"></body></html>`, { waitUntil: 'load' });
      out = await p.screenshot({ fullPage: true });
      type = 'image/png';
      if (out.length > maxBytes) { out = await p.screenshot({ fullPage: true, type: 'jpeg', quality: 72 }); type = 'image/jpeg'; }
      await p.close();
      factor *= 0.7;
    }
    return { data: out, mime: type, width: w, height: h };
  } finally { await ctx.close().catch(() => {}); }
}

/**
 * Renders `url` at each width. Options:
 *   allowed      Set of site origins the page may load from (its own, the server's), see origins.js
 *   siteApp      the app (for its content origins)
 *   token        a short-lived session for the caller, or null (signed out); given only to pages on `tokenOrigins`
 *   tokenOrigins the site origins that get the session (never a content origin)
 *   widths, fullPage, y, maxHeight, maxBytes, timeoutMs
 *   hideEditChrome  hide the elements marked data-dms-edit-chrome before the shot (a draft through the editor)
 *   proxy(url, accept) → { contentType, body }  fetches an allowed public sub-resource (the file intake guard)
 * Returns [{ width, viewport_height, height, page_height, truncated, scaled, mime, data (Buffer), status, final_url,
 * blocked: [url…], edit_chrome_hidden? }].
 */
async function renderShots(url, { allowed, siteApp, token = null, tokenOrigins = [], widths, fullPage = false, y = 0, maxHeight, maxBytes, timeoutMs, proxy, hideEditChrome = false }) {
  active++;
  try {
    const b = await browser();
    const deadline = Date.now() + timeoutMs;
    const out = [];
    for (const width of widths) {
      const mobile = width < 600;
      const vh = mobile ? 844 : 800;
      const ctx = await b.newContext({
        viewport: { width, height: vh }, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile,
        serviceWorkers: 'block', acceptDownloads: false, colorScheme: 'light', locale: 'en-US',
      });
      const blocked = [];
      try {
        if (token) {
          const target = new URL(url);
          if (tokenOrigins.includes(target.origin)) {
            await ctx.addCookies([{ name: COOKIE, value: encodeURIComponent(token), url: target.origin, httpOnly: true, sameSite: 'Lax' }]);
          }
          await ctx.addInitScript(({ t, origins }) => {
            try { if (origins.includes(location.origin)) localStorage.setItem('userToken', t); } catch { /* storage off */ }
          }, { t: token, origins: tokenOrigins });
        }
        const policyOf = (req) => requestPolicy(req.url(), { allowed, siteApp, navigation: req.isNavigationRequest(), method: req.method() });
        await ctx.route('**/*', async (route, req) => {
          const rule = policyOf(req);
          try {
            if (rule === 'refuse') { blocked.push(req.url()); return await route.abort('blockedbyclient'); }
            if (rule === 'proxy') {
              let got;
              try { got = await proxy(req.url(), req.headers().accept); } catch { blocked.push(req.url()); return await route.abort('blockedbyclient'); }
              return await route.fulfill({ status: 200, contentType: got.contentType || 'application/octet-stream', body: got.body, headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' } });
            }
            const res = await route.fetch({ maxRedirects: 0, timeout: Math.max(1000, deadline - Date.now()) });
            const status = res.status();
            if (status >= 300 && status < 400) {
              const loc = res.headers().location;
              let next = null;
              try { next = loc ? new URL(loc, req.url()).href : null; } catch { /* bad location */ }
              if (!next || requestPolicy(next, { allowed, siteApp, navigation: true }) !== 'allowed') { blocked.push(next || req.url()); return await route.abort('blockedbyclient'); }
            }
            return await route.fulfill({ response: res });
          } catch {
            return route.abort('failed').catch(() => {});
          }
        });
        await ctx.routeWebSocket(/.*/, (ws) => {
          if (requestPolicy(ws.url(), { allowed, siteApp }) === 'allowed') ws.connectToServer();
          else { blocked.push(ws.url()); ws.close({ code: 1008, reason: 'not allowed' }); }
        });
        const page = await ctx.newPage();
        ctx.on('page', (p) => { if (p !== page) p.close().catch(() => {}); });
        page.on('dialog', (d) => d.dismiss().catch(() => {}));
        const inflight = new Map();
        page.on('request', (r) => inflight.set(r, Date.now() + STREAM_MS));
        page.on('response', (res) => { const r = res.request(); if (inflight.has(r)) inflight.set(r, Math.min(inflight.get(r), Date.now() + BODY_MS)); });
        const done = (r) => inflight.delete(r);
        page.on('requestfinished', done);
        page.on('requestfailed', done);
        const busy = () => { const now = Date.now(); let n = 0; for (const until of inflight.values()) if (now < until) n++; return n; };

        let status = null;
        try {
          const res = await page.goto(url, { waitUntil: 'load', timeout: Math.max(1000, deadline - Date.now()) });
          status = res ? res.status() : null;
        } catch (e) {
          if (!/Timeout/i.test(e.message)) throw Object.assign(new Error(`The page didn't load: ${String(e.message).split('\n')[0]}`), { status: 502, code: 'load_failed' });
        }
        await settle(page, busy, deadline);
        const finalUrl = page.url();
        if (requestPolicy(finalUrl, { allowed, siteApp, navigation: true }) !== 'allowed') {
          throw Object.assign(new Error('The page went to an address outside this site.'), { status: 400, code: 'left_site' });
        }
        let chromeHidden = null;
        if (hideEditChrome) {
          chromeHidden = await page.evaluate(() => {
            const n = document.querySelectorAll('[data-dms-edit-chrome]').length;
            const st = document.createElement('style');
            st.textContent = '[data-dms-edit-chrome]{display:none !important}';
            document.head.appendChild(st);
            return n;
          }).catch(() => 0);
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))).catch(() => {});
        }
        const pageHeight = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)).catch(() => vh);
        let shot, height, truncated = false;
        if (fullPage) {
          height = Math.min(pageHeight, maxHeight);
          truncated = pageHeight > maxHeight;
          shot = await page.screenshot({ fullPage: true, clip: { x: 0, y: 0, width, height }, timeout: Math.max(1000, deadline - Date.now()) });
        } else {
          const top = Math.max(0, Math.min(y, Math.max(0, pageHeight - vh)));
          height = vh;
          shot = await page.screenshot({ fullPage: true, clip: { x: 0, y: top, width, height: Math.min(vh, Math.max(1, pageHeight - top)) }, timeout: Math.max(1000, deadline - Date.now()) });
        }
        let img = { data: shot, mime: 'image/png', width, height };
        let scaled = false;
        if (shot.length > maxBytes) { img = await downscale(b, shot, width, height, maxBytes); scaled = true; }
        out.push({
          width, viewport_height: vh, height: img.height, image_width: img.width, page_height: pageHeight, truncated, scaled,
          mime: img.mime, data: img.data, status, final_url: finalUrl, blocked: [...new Set(blocked)].slice(0, 20),
          ...(chromeHidden != null ? { edit_chrome_hidden: chromeHidden } : {}),
        });
      } finally {
        await ctx.close().catch(() => {});
      }
    }
    return out;
  } finally {
    release();
  }
}

async function closeBrowser() {
  clearTimeout(idleTimer);
  const p = browserP;
  browserP = null;
  if (p) await p.then((b) => b.close()).catch(() => {});
}

module.exports = { renderShots, closeBrowser, loadChromium, executablePath, INSTALL, PROXY_MAX_BYTES, PROXY_UA };
