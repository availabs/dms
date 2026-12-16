# Design system, step 4: `ds-nav.js`, one navigation for every page

A reviewer opens any one page and must be able to reach **every other page**: the pages beside it in one click,
anything else in two. One shared script does this. It is scaffolding for the review: it never appears on the
live site and is not part of the theme.

## The rules

1. **One file.** `ds-nav.js` at the app's root. Every page loads it, last in `<body>`. No page carries the
   widget's markup of its own. Adding a page is one line in `ds-nav.js`, nothing else.
2. **One page list.** The script declares the pages in **sections** (a product area, not just a folder) in
   `var SECTIONS = [{ label, dir, pages: [{ f, t }] }]`. Keep it a plain list, with no code in it: `design_check`
   reads it without running the script. A section opens on its first page.
3. **Exactly one `aria-current`.** In the floating panel, the current page's link carries `aria-current="page"`.
   No other link does, and no page writes `aria-current` itself. Links the script puts in a page's slots mark the
   current page with `data-active`.
4. **Every link resolves.** Hrefs are built from the list, never typed by hand, so a page in a folder and a page
   at the root both get the right `../`.
5. **It behaves like a real control.** A button with `aria-expanded`; closes on `Escape` and on a click outside.
6. **The floating widget styles itself inline,** from the token variables (`var(--color-primary)`), so it shows
   whatever the page's CSS does. The links it puts in slots use token classes only.

## Start from the one `design_create` wrote

`design_create` writes a working `ds-nav.js`. **Edit it; don't write your own.**
`static_app_read_file { app, path: "ds-nav.js" }`, then change:

- `TITLE`, the name in the panel;
- `SECTIONS`, one `{ f, t }` line per page you add;
- `CLASSES`, the token classes of the links it puts in the slots, so they match the TopNav and SideNav demos on
  `components.html`.

It does two things:

**It fills slots.** A page's chrome holds empty elements; the script fills each one it finds:

| Slot | Gets |
|---|---|
| `<nav data-ds-nav="topnav">` | the current section's pages, the current one marked `data-active` |
| `<span data-ds-nav="counter">` | "3 / 5" |
| `<nav data-ds-nav="sidenav">` | every section; the current one open with its pages, the current page marked `data-active` |
| `<nav data-ds-nav="footer">` | previous and next in the current section |

The design pages' own TopNav and SideNav carry these slots, so the brand's chrome is used, not just shown. An
example page in `pages/` shows the product's navigation instead, and needs no slots.

**It adds the floating button** (bottom right, `id="ds_nav"`), whose panel lists every page by section, the
current one with `aria-current="page"`.

## How it works: a minimal version

For reading, not copying: the same idea with only the floating panel, which lists the current section and
links to the others' first pages.

```js
/* ds-nav.js: the design system's navigation. Review scaffolding only; never part of the theme. */
(function () {
  var TITLE = 'Harbor design system';
  var SECTIONS = [
    { label: 'Design system', dir: '', pages: [
      { f: 'index.html', t: 'Overview' } ] },
    { label: 'Foundations', dir: 'design-system', pages: [
      { f: 'theme.html', t: 'Theme tokens' }, { f: 'layouts.html', t: 'Layouts' },
      { f: 'grid.html', t: 'Grid' }, { f: 'components.html', t: 'Components' },
      { f: 'patterns.html', t: 'Patterns' } ] },
    { label: 'Example pages', dir: 'pages', pages: [
      { f: 'home.html', t: 'Home' }, { f: 'visit.html', t: 'Plan a visit' } ] },
  ];

  // Which page is this? Match folder + file first, then file alone.
  var parts = location.pathname.split('/');
  var file = parts.pop() || 'index.html';
  var folder = parts.pop() || '';
  var current = null, currentPage = null;
  SECTIONS.forEach(function (s) {
    s.pages.forEach(function (p) {
      if (p.f === file && (s.dir === '' || s.dir.split('/').pop() === folder) && !current) { current = s; currentPage = p; }
    });
  });
  if (!current) SECTIONS.forEach(function (s) { s.pages.forEach(function (p) { if (!current && p.f === file) { current = s; currentPage = p; } }); });
  if (!current) current = SECTIONS[0];

  // Depth comes from the table, not the URL.
  var up = current.dir ? new Array(current.dir.split('/').length + 1).join('../') : '';
  function href(s, p) { return up + (s.dir ? s.dir + '/' : '') + p.f; }

  var css = {
    button: 'position:fixed;right:20px;bottom:20px;z-index:9999;width:40px;height:40px;border:0;border-radius:var(--radius-control,8px);'
      + 'background:var(--color-ink,#222);color:var(--color-surface,#fff);cursor:pointer;font:600 18px/1 system-ui',
    panel: 'position:fixed;right:20px;bottom:70px;z-index:9999;width:260px;max-height:72vh;overflow-y:auto;padding:12px;'
      + 'background:var(--color-surface,#fff);color:var(--color-ink,#222);border:1px solid var(--color-line,#ddd);'
      + 'border-radius:var(--radius-card,10px);box-shadow:0 12px 28px rgba(0,0,0,.18);font:14px/1.4 system-ui;'
      + 'transition:opacity .15s,transform .15s',
    heading: 'margin:8px 4px 4px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--color-ink-muted,#666)',
    link: 'display:block;padding:6px 8px;border-radius:6px;color:inherit;text-decoration:none',
    active: 'display:block;padding:6px 8px;border-radius:6px;text-decoration:none;font-weight:600;'
      + 'color:var(--color-primary,#1f4e79);background:color-mix(in srgb,var(--color-primary,#1f4e79) 12%,transparent)',
  };

  function el(tag, style, text) { var e = document.createElement(tag); if (style) e.style.cssText = style; if (text) e.textContent = text; return e; }

  var panel = el('nav', css.panel);
  panel.setAttribute('aria-label', TITLE);
  panel.appendChild(el('div', css.heading, TITLE + ' · ' + current.label));
  current.pages.forEach(function (p, i) {
    var a = el('a', p === currentPage ? css.active : css.link, (i + 1) + '. ' + p.t);
    a.href = href(current, p);
    if (p === currentPage) a.setAttribute('aria-current', 'page');
    panel.appendChild(a);
  });
  var others = SECTIONS.filter(function (s) { return s !== current; });
  if (others.length) panel.appendChild(el('div', css.heading, 'Jump to section'));
  others.forEach(function (s) {
    var a = el('a', css.link, s.label + ' (' + s.pages.length + ') →');
    a.href = href(s, s.pages[0]);
    panel.appendChild(a);
  });

  var button = el('button', css.button, '☰');
  button.type = 'button';
  button.setAttribute('aria-label', 'Design system pages');
  button.setAttribute('aria-expanded', 'false');
  function setOpen(open) {
    panel.style.opacity = open ? '1' : '0';
    panel.style.transform = open ? 'none' : 'translateY(8px)';
    panel.style.pointerEvents = open ? 'auto' : 'none';
    button.setAttribute('aria-expanded', String(open));
  }
  button.onclick = function (e) { e.stopPropagation(); setOpen(button.getAttribute('aria-expanded') !== 'true'); };
  document.addEventListener('click', function (e) { if (!panel.contains(e.target)) setOpen(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setOpen(false); });
  setOpen(false);

  function mount() { document.body.appendChild(panel); document.body.appendChild(button); }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
```

## Adding a page

1. Write the page with the standard shape ([files.md](./files.md)).
2. Add one line to its section in `SECTIONS`: `{ f: 'visit.html', t: 'Plan a visit' }`. List each page once.

A workflow of linked pages (sign-up, then a form, then a confirmation) is its own section, in its own folder
(`dir: 'pages/signup'`). A filename may repeat across folders; the folder match keeps them apart.

## Nav demos are not navigation

The TopNav and SideNav demos on `components.html`, and the product navigation on example pages, are page
content. Mark their active items `data-active` ([files.md](./files.md)), never `aria-current`.

## Check it

`design_check` reads `SECTIONS` and reports, under `navigation`: a page that isn't listed (no link is active on
it), a page listed twice (two are), a listed page that isn't a file, a page that writes `aria-current` or the
widget's markup itself. Under `links_resolve` it reports any relative link or file reference, on any page, that
isn't a file of the app. Run it after every page you add.

Next: [theme_page.md](./theme_page.md).
