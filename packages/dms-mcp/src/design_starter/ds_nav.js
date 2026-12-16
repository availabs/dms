/** ds-nav.js of a new design system: the one navigation widget every page loads. */
import { NAV_SECTIONS } from './spec.js';

/**
 * A JavaScript literal (objects, arrays, strings, numbers, true/false/null; bare or quoted keys, single or double
 * quotes, comments, trailing commas) as a value, without running it. Throws on anything else.
 */
export function parseJsLiteral(src) {
  let i = 0;
  let out = '';
  const n = src.length;
  const skip = () => {
    for (;;) {
      while (i < n && /\s/.test(src[i])) i++;
      if (src.startsWith('//', i)) { while (i < n && src[i] !== '\n') i++; continue; }
      if (src.startsWith('/*', i)) { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      return;
    }
  };
  while (i < n) {
    skip();
    if (i >= n) break;
    const c = src[i];
    if (c === '"' || c === "'" || c === '`') {
      let v = '';
      i++;
      while (i < n && src[i] !== c) {
        if (src[i] === '\\') { const e = src[i + 1]; v += ({ n: '\n', t: '\t', r: '\r' })[e] ?? e; i += 2; continue; }
        if (c === '`' && src.startsWith('${', i)) throw new Error('a template string with ${...} in it');
        v += src[i++];
      }
      i++;
      out += JSON.stringify(v);
    } else if (/[A-Za-z_$]/.test(c)) {
      const m = /^[A-Za-z_$][\w$]*/.exec(src.slice(i))[0];
      i += m.length;
      skip();
      if (src[i] === ':') out += JSON.stringify(m);
      else if (m === 'true' || m === 'false' || m === 'null') out += m;
      else throw new Error(`"${m}" is not a plain value`);
    } else if (/[-\d.]/.test(c)) {
      const m = /^-?[\d.]+(?:e[-+]?\d+)?/i.exec(src.slice(i))?.[0];
      if (!m) throw new Error(`unexpected "${c}"`);
      out += m;
      i += m.length;
    } else if (c === ',') {
      i++;
      skip();
      if (src[i] !== ']' && src[i] !== '}') out += ',';
    } else if ('[]{}:'.includes(c)) { out += c; i++; } else throw new Error(`unexpected "${c}"`);
  }
  return JSON.parse(out);
}

/** The SECTIONS list of a ds-nav.js (`var SECTIONS = [...]`), read without running the script. */
export function readNavSections(text) {
  const src = String(text || '');
  const m = /\bSECTIONS\s*=\s*\[/.exec(src);
  if (!m) return { error: 'no `var SECTIONS = [ ... ]` page list' };
  let depth = 0;
  let quote = null;
  let end = -1;
  for (let i = m.index + m[0].length - 1; i < src.length; i++) {
    const c = src[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if (src.startsWith('//', i)) i = src.indexOf('\n', i) < 0 ? src.length : src.indexOf('\n', i);
    else if (src.startsWith('/*', i)) i = src.indexOf('*/', i) < 0 ? src.length : src.indexOf('*/', i) + 1;
    else if (c === '[') depth++;
    else if (c === ']' && --depth === 0) { end = i; break; }
  }
  if (end < 0) return { error: 'the SECTIONS list never closes' };
  try {
    const sections = parseJsLiteral(src.slice(m.index + m[0].length - 1, end + 1));
    if (!Array.isArray(sections)) return { error: 'SECTIONS is not a list' };
    return { sections };
  } catch (e) {
    return { error: `SECTIONS must be a plain list of { label, dir, pages: [{ f, t }] } (${e.message})` };
  }
}

/** A value as a JavaScript literal: bare keys, single quotes. */
function jsLiteral(v, indent = '  ') {
  if (Array.isArray(v)) {
    const flat = v.every((x) => x && typeof x === 'object' && !Object.values(x).some((y) => typeof y === 'object'));
    if (flat) return `[\n${v.map((x) => `${indent}  ${jsLiteral(x)},`).join('\n')}\n${indent}]`;
    return `[\n${v.map((x) => `${indent}  ${jsLiteral(x, `${indent}  `)},`).join('\n')}\n${indent}]`;
  }
  if (v && typeof v === 'object') return `{ ${Object.entries(v).map(([k, x]) => `${k}: ${jsLiteral(x, indent)}`).join(', ')} }`;
  if (typeof v === 'string') return `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  return JSON.stringify(v);
}

export function dsNavJs(title = 'Design system', sections = NAV_SECTIONS) {
  return `/* ds-nav.js: the design system's navigation. Review scaffolding: it never ships on a live DMS site and is not
   part of the theme.

   Every page loads it last, after tokens.js and /_app/_dms/tailwind.js:
       <script src="../ds-nav.js"></script>          (src="ds-nav.js" from index.html)

   It fills the slots a page has, from the ONE page list below:
       <nav data-ds-nav="topnav">    the current section's pages, the current one marked
       <span data-ds-nav="counter">  "3 / 5"
       <nav data-ds-nav="sidenav">   every section; the current one open, with its pages; the current page marked
       <nav data-ds-nav="footer">    previous / next in the current section
   and adds a floating button (bottom right) that lists every page by section.

   Only the floating panel's link to the current page carries aria-current="page" (one per page); the slots mark
   theirs with data-active.

   To add a page: add ONE { f, t } line to a section of SECTIONS and the three script tags to the page. dir is the
   section's folder ('' for the root); a section opens on its first page. Keep SECTIONS a plain list (no code in
   it): design_check reads it without running the script. */
(function () {
  var TITLE = ${jsLiteral(title)};
  var SECTIONS = ${jsLiteral(sections, '  ')};

  // The link styles, in tokens only. They show the brand's TopNav and SideNav: keep them in step with the
  // TopNav / SideNav samples in design-system/components.html.
  var CLASSES = {
    topnavItem: 'rounded-control px-3 py-2 text-small text-ink-muted hover:bg-surface-alt hover:text-ink',
    topnavItemActive: 'rounded-control bg-primary/10 px-3 py-2 text-small font-semibold text-primary',
    counter: 'font-mono text-caption text-ink-muted',
    sidenavSection: 'flex items-center justify-between gap-2 rounded-control px-3 py-2 text-small font-semibold text-ink hover:bg-surface',
    sidenavSectionOpen: 'flex items-center justify-between gap-2 rounded-control px-3 py-2 text-small font-semibold text-primary',
    sidenavSub: 'mb-2 ml-3 space-y-1 border-l border-line pl-2',
    sidenavItem: 'block rounded-control px-3 py-1.5 text-small text-ink-muted hover:bg-surface hover:text-ink',
    sidenavItemActive: 'block rounded-control bg-primary/10 px-3 py-1.5 text-small font-semibold text-primary',
    sidenavIndicator: 'size-4 shrink-0',
    footer: 'flex flex-wrap items-center justify-between gap-4 border-t border-line pt-6 text-small',
    footerLink: 'text-primary hover:underline',
    footerMuted: 'text-ink-muted',
  };

  var CHEVRON_DOWN = '<svg class="' + CLASSES.sidenavIndicator + '" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M5.2 7.2a.75.75 0 0 1 1.06 0L10 10.94l3.74-3.74a.75.75 0 1 1 1.06 1.06l-4.27 4.27a.75.75 0 0 1-1.06 0L5.2 8.26a.75.75 0 0 1 0-1.06Z" clip-rule="evenodd"/></svg>';
  var CHEVRON_RIGHT = '<svg class="' + CLASSES.sidenavIndicator + '" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M7.2 14.8a.75.75 0 0 1 0-1.06L10.94 10 7.2 6.26a.75.75 0 1 1 1.06-1.06l4.27 4.27a.75.75 0 0 1 0 1.06L8.26 14.8a.75.75 0 0 1-1.06 0Z" clip-rule="evenodd"/></svg>';

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
  function full(s, p) { return (s.dir ? '/' + s.dir + '/' : '/') + p.f; }

  // The current page: the listed page whose folder and file end the address (the longest match wins).
  var path = decodeURI(location.pathname || '/');
  if (path.charAt(path.length - 1) === '/') path += 'index.html';
  var current = null, currentPage = null, best = -1;
  for (var i = 0; i < SECTIONS.length; i++) {
    for (var j = 0; j < SECTIONS[i].pages.length; j++) {
      var tail = full(SECTIONS[i], SECTIONS[i].pages[j]);
      if (path.slice(-tail.length) === tail && tail.length > best) { best = tail.length; current = SECTIONS[i]; currentPage = SECTIONS[i].pages[j]; }
    }
  }
  if (!current) current = SECTIONS[0];

  // Links are relative to the current section's folder, so they hold wherever the app is served.
  var up = current.dir ? new Array(current.dir.split('/').length + 1).join('../') : '';
  function href(s, f) { return up + (s.dir ? s.dir + '/' : '') + f; }
  function link(s, p, cls, activeCls, inner) {
    var active = p === currentPage;
    return '<a href="' + href(s, p.f) + '" data-ds-link' + (active ? ' data-active' : '') +
      ' class="' + (active ? activeCls : cls) + '">' + (inner || esc(p.t)) + '</a>';
  }

  function fill(name, html) {
    var slots = document.querySelectorAll('[data-ds-nav="' + name + '"]');
    for (var k = 0; k < slots.length; k++) slots[k].innerHTML = html;
  }

  var top = '';
  for (var a = 0; a < current.pages.length; a++) top += link(current, current.pages[a], CLASSES.topnavItem, CLASSES.topnavItemActive);
  fill('topnav', top);

  var idx = currentPage ? current.pages.indexOf(currentPage) : -1;
  fill('counter', idx >= 0 ? '<span class="' + CLASSES.counter + '">' + (idx + 1) + ' / ' + current.pages.length + '</span>' : '');

  var side = '';
  for (var b = 0; b < SECTIONS.length; b++) {
    var s = SECTIONS[b], open = s === current;
    side += '<a href="' + href(s, s.pages[0].f) + '" data-ds-section class="' + (open ? CLASSES.sidenavSectionOpen : CLASSES.sidenavSection) + '">' +
      '<span>' + esc(s.label) + '</span>' + (s.pages.length > 1 || open ? (open ? CHEVRON_DOWN : CHEVRON_RIGHT) : '') + '</a>';
    if (open && s.pages.length > 1) {
      side += '<div class="' + CLASSES.sidenavSub + '">';
      for (var c = 0; c < s.pages.length; c++) side += link(s, s.pages[c], CLASSES.sidenavItem, CLASSES.sidenavItemActive);
      side += '</div>';
    }
  }
  fill('sidenav', side);

  var prev = idx > 0 ? current.pages[idx - 1] : null, next = idx >= 0 && idx < current.pages.length - 1 ? current.pages[idx + 1] : null;
  fill('footer', '<div class="' + CLASSES.footer + '">' +
    (prev ? '<a href="' + href(current, prev.f) + '" class="' + CLASSES.footerLink + '">&larr; ' + esc(prev.t) + '</a>' : '<span></span>') +
    '<span class="' + CLASSES.footerMuted + '">' + esc(current.label) + (idx >= 0 ? ' &middot; ' + (idx + 1) + ' of ' + current.pages.length : '') + '</span>' +
    (next ? '<a href="' + href(current, next.f) + '" class="' + CLASSES.footerLink + '">' + esc(next.t) + ' &rarr;</a>' : '<span></span>') + '</div>');

  // The floating widget: inline styles from the tokens' CSS variables, so it shows even before Tailwind runs.
  var C = { panel: 'var(--color-surface, Canvas)', ink: 'var(--color-ink, CanvasText)', muted: 'var(--color-ink-muted, GrayText)',
    line: 'var(--color-line, GrayText)', accent: 'var(--color-primary, LinkText)', onAccent: 'var(--color-on-primary, Canvas)' };
  var list = '<div style="font:600 13px/1.4 var(--font-body, sans-serif);color:' + C.ink + ';padding:10px 14px 0;">' + esc(TITLE) + '</div>';
  for (var d = 0; d < SECTIONS.length; d++) {
    var sec = SECTIONS[d];
    list += '<div style="font:600 11px/1.4 var(--font-mono, monospace);letter-spacing:.08em;text-transform:uppercase;color:' + C.muted + ';padding:10px 14px 4px;">' + esc(sec.label) + '</div>';
    for (var e = 0; e < sec.pages.length; e++) {
      var pg = sec.pages[e], on = pg === currentPage;
      list += '<a href="' + href(sec, pg.f) + '" data-ds-link' + (on ? ' aria-current="page"' : '') +
        ' style="display:block;padding:6px 14px;text-decoration:none;font:' + (on ? '600' : '400') + ' 14px/1.4 var(--font-body, sans-serif);color:' +
        (on ? C.accent : C.ink) + ';border-left:3px solid ' + (on ? C.accent : 'transparent') + ';">' + esc(pg.t) + '</a>';
    }
  }
  var widget = document.createElement('div');
  widget.id = 'ds_nav';
  widget.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:9999;';
  widget.innerHTML =
    '<div id="ds_nav_panel" role="navigation" aria-label="' + esc(TITLE) + '" style="position:absolute;bottom:50px;right:0;min-width:240px;max-height:72vh;overflow-y:auto;background:' + C.panel +
      ';border:1px solid ' + C.line + ';border-radius:10px;box-shadow:0 12px 32px rgba(0,0,0,.2);padding:2px 0 8px;opacity:0;transform:translateY(6px);pointer-events:none;transition:opacity .15s,transform .15s;">' + list + '</div>' +
    '<button id="ds_nav_button" type="button" aria-label="All design system pages" aria-expanded="false" aria-controls="ds_nav_panel" style="width:40px;height:40px;border-radius:10px;border:0;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(0,0,0,.25);background:' + C.accent + ';color:' + C.onAccent + ';">' +
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>';

  function setOpen(open) {
    var panel = document.getElementById('ds_nav_panel'), button = document.getElementById('ds_nav_button');
    if (!panel || !button) return;
    panel.style.opacity = open ? '1' : '0';
    panel.style.transform = open ? 'translateY(0)' : 'translateY(6px)';
    panel.style.pointerEvents = open ? 'auto' : 'none';
    button.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  function mount() {
    document.body.appendChild(widget);
    var button = document.getElementById('ds_nav_button');
    button.addEventListener('click', function (ev) { ev.stopPropagation(); setOpen(button.getAttribute('aria-expanded') !== 'true'); });
    document.addEventListener('click', function (ev) { if (!widget.contains(ev.target)) setOpen(false); });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') setOpen(false); });
  }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
`;
}
