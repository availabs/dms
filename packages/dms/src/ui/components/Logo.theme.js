// The library's mark (tessera v6: graph paper with one tile claimed), shipped inline as a data URI so it draws
// on every app. It used to be a mask over `/themes/tessera/tessera-mark-v6.svg`, a file only dms-template's
// public/ serves: elsewhere (an app from create-dms-app, a static_app's /design page) the request 404'd and the
// mark was blank (design_to_live_page_round_2.md P6). Black in the SVG: as a mask only its alpha counts.
const MARK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.5" stroke-linecap="round">'
  + '<path d="M8 2.5v19M16 2.5v19M2.5 8h19M2.5 16h19" opacity=".45"/>'
  + '<rect x="9.2" y="9.2" width="5.6" height="5.6" rx="1.1" fill="#000" stroke="none" transform="rotate(-8 12 12)"/></svg>';
const MARK_MASK = `url('data:image/svg+xml,${encodeURIComponent(MARK_SVG)}')_center/contain_no-repeat`;

export const logoTheme = {
  // This IS the actual rendered row (Logo.jsx wraps the icon+title in a
  // single <Link className={logoWrapper}> with nothing else around it — the
  // matching key on SideNav.theme.jsx is never read by SideNav.jsx, so
  // putting the row's real height/padding/border there did nothing visually;
  // it has to live here). Matches the mockups' sidenav header band exactly.
  logoWrapper: 'flex w-full items-center gap-2.5 h-14 px-4 border-b border-[var(--t-rule)] bg-[var(--t-paper)]',
  // tessera_v6 is this library's own default look now (not a placeholder for
  // some other project's brand), so its real mark is the default here too —
  // drawn as a CSS mask over a cobalt background (same technique as
  // tessera_v6's own `.t6-logo-mark`, inlined as an arbitrary value instead
  // of relying on that class, which only tessera_v6's own theme-extras CSS
  // defines) so it recolors correctly in dark mode instead of freezing a
  // baked light-mode color like a plain <img> would. The SVG is inline
  // (MARK_MASK above), so no app has to serve a file for it.
  // h-6/w-6 matches the mockups' sidenav-header mark size specifically (the
  // login page's larger h-10 mark is a different context this base library
  // doesn't render into — every place SideNav mounts this widget is the same
  // compact row).
  logoAltImg: `inline-flex h-6 w-6 bg-[var(--t-cobalt)] [mask:${MARK_MASK}] [-webkit-mask:${MARK_MASK}]`,
  imgWrapper: '',
  img: '',
  imgClass: 'h-6 w-auto',
  titleWrapper: 't-displaySM text-[var(--t-ink)]',
  // The library's own fallback brand name — shown wherever no site theme
  // provides its own `logo.title` (e.g. a pattern with no `selectedTheme`,
  // or the manage pages under that fallback). Every real project theme sets
  // its own value here already (mny/avail/transportny set a brand name or
  // an empty string; the real `tessera_v6` theme sets its own 'Tessera'), so
  // this only affects the unbranded/default path — "Admin" reads better
  // there than a specific product name.
  title: 'Admin',
  // Where the logo links. Empty: the home page of the pattern it is shown on (its base URL), or `/` where there is
  // none. A theme that names a path ('/', '/home', '~/') gets that path as written.
  linkPath: ''
}

export const logoSettings =  [{
  label: "Logo",
  type: 'inline',
  controls: Object.keys(logoTheme)
      .map(k => {
        return {
          label: k,
          type: 'Textarea',
          path: `logo.${k}`
        }
      })
}]
