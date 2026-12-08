const sideNavTheme = {
  "options": {
    "activeStyle": 0
  },
  "styles": [
    {
      name: 'default',
      // Layout containers
      layoutContainer1: 'lg:pl-60',
      layoutContainer2: 'fixed inset-y-0 left-0 w-60 max-lg:hidden',
      // Logo area
      logoWrapper: "flex items-center h-14 px-4 border-b border-[var(--t-rule)] bg-[var(--t-paper)]",
      // Main sidebar wrapper
      sidenavWrapper: "flex flex-col w-60 h-full bg-[var(--t-paper)] border-r border-[var(--t-rule)]",
      // Menu structure
      menuItemWrapper: "flex flex-1 flex-col gap-px",
      menuItemWrapper_level_1: '',
      // Child pages: ONE hairline down the left of the group (subMenuWrapper_N), not one per item.
      menuItemWrapper_level_2: '',
      menuItemWrapper_level_3: '',
      menuItemWrapper_level_4: '',
      // Nav items — tessera v6 (page-view.html sidenav), 2026-10-08. SideNavItem renders an item's
      // sub-menu INSIDE its own row wrapper, so a background / padding on navitemSide* would cover
      // the children too. The row chrome therefore targets only the item's own row
      // (`[&>div>div:first-child]` = navItemRow) — the active page gets a well background in ink,
      // its child pages stay outside it. No accent colour (was cobalt).
      navitemSide: `
        group w-full flex flex-col font-sans text-sm font-normal text-[var(--t-graphite)] cursor-pointer
        [&>div>div:first-child]:px-2 [&>div>div:first-child]:py-1.5 [&>div>div:first-child]:rounded-md
        [&>div>div:first-child:hover]:bg-[var(--t-well)] [&>div>div:first-child:hover]:text-[var(--t-ink)]
        transition-colors duration-150`,
      navitemSideActive: `
        group w-full flex flex-col font-sans text-sm font-normal text-[var(--t-graphite)] cursor-pointer
        [&>div>div:first-child]:px-2 [&>div>div:first-child]:py-1.5 [&>div>div:first-child]:rounded-md
        [&>div>div:first-child]:bg-[var(--t-well)] [&>div>div:first-child]:text-[var(--t-ink)] [&>div>div:first-child]:font-medium`,
      // Depth-2/3/4 variants use a NAMED group (`group/lvl2` etc.) instead of
      // the plain `group` every level shares by default. A submenu item's row
      // nests inside its parent's own `group`-classed row (SideNavItem renders
      // SubMenu's children inside the parent's own wrapper) — CSS `:hover`
      // bubbles up through ancestors, so hovering ANY child also puts the
      // parent's plain `.group` into `:hover`, and `.group:hover .icon` then
      // matches every sibling icon under that same parent, not just the one
      // under the cursor (the "hovering one item highlights all its siblings'
      // icons" bug, found 2026-09-17). A depth-specific name scopes the
      // selector to that level's own row only, since it no longer matches the
      // ancestor's unnamed `.group`.
      // Child rows sit on the group's hairline: a transparent 2px left edge pulled over the line
      // (-ml-px), ink on the active page.
      navitemSide_level_2: `
        group/lvl2 w-full flex flex-col text-sm font-normal text-[var(--t-graphite)] cursor-pointer
        [&>div>div:first-child]:pl-4 [&>div>div:first-child]:pr-2 [&>div>div:first-child]:py-1 [&>div>div:first-child]:-ml-px [&>div>div:first-child]:border-l-2 [&>div>div:first-child]:border-transparent
        [&>div>div:first-child:hover]:text-[var(--t-ink)] transition-colors duration-150`,
      navitemSideActive_level_2: `
        group/lvl2 w-full flex flex-col text-sm font-normal text-[var(--t-graphite)] cursor-pointer
        [&>div>div:first-child]:pl-4 [&>div>div:first-child]:pr-2 [&>div>div:first-child]:py-1 [&>div>div:first-child]:-ml-px [&>div>div:first-child]:border-l-2 [&>div>div:first-child]:border-[var(--t-ink)]
        [&>div>div:first-child]:text-[var(--t-ink)] [&>div>div:first-child]:font-medium`,
      navitemSide_level_3: `
        group/lvl3 w-full flex flex-col text-sm font-normal text-[var(--t-graphite)] cursor-pointer
        [&>div>div:first-child]:pl-4 [&>div>div:first-child]:pr-2 [&>div>div:first-child]:py-1 [&>div>div:first-child]:-ml-px [&>div>div:first-child]:border-l-2 [&>div>div:first-child]:border-transparent
        [&>div>div:first-child:hover]:text-[var(--t-ink)] transition-colors duration-150`,
      navitemSideActive_level_3: `
        group/lvl3 w-full flex flex-col text-sm font-normal text-[var(--t-graphite)] cursor-pointer
        [&>div>div:first-child]:pl-4 [&>div>div:first-child]:pr-2 [&>div>div:first-child]:py-1 [&>div>div:first-child]:-ml-px [&>div>div:first-child]:border-l-2 [&>div>div:first-child]:border-[var(--t-ink)]
        [&>div>div:first-child]:text-[var(--t-ink)] [&>div>div:first-child]:font-medium`,
      navitemSide_level_4: `
        group/lvl4 w-full flex flex-col text-xs font-normal text-[var(--t-graphite)] cursor-pointer
        [&>div>div:first-child]:pl-4 [&>div>div:first-child]:pr-2 [&>div>div:first-child]:py-1 [&>div>div:first-child]:-ml-px [&>div>div:first-child]:border-l-2 [&>div>div:first-child]:border-transparent
        [&>div>div:first-child:hover]:text-[var(--t-ink)] transition-colors duration-150`,
      navitemSideActive_level_4: `
        group/lvl4 w-full flex flex-col text-xs font-normal text-[var(--t-graphite)] cursor-pointer
        [&>div>div:first-child]:pl-4 [&>div>div:first-child]:pr-2 [&>div>div:first-child]:py-1 [&>div>div:first-child]:-ml-px [&>div>div:first-child]:border-l-2 [&>div>div:first-child]:border-[var(--t-ink)]
        [&>div>div:first-child]:text-[var(--t-ink)] [&>div>div:first-child]:font-medium`,
      // Icons
      menuIconSide: "w-4 h-4 text-[var(--t-graphite)] group-hover:text-[var(--t-ink)] transition-colors duration-150",
      menuIconSideActive: "w-4 h-4 text-[var(--t-ink)]",
      // Matching named group-hover for the level_2/3/4 rows above.
      menuIconSide_level_2: "w-4 h-4 text-[var(--t-graphite)] group-hover/lvl2:text-[var(--t-ink)] transition-colors duration-150",
      menuIconSide_level_3: "w-4 h-4 text-[var(--t-graphite)] group-hover/lvl3:text-[var(--t-ink)] transition-colors duration-150",
      menuIconSide_level_4: "w-4 h-4 text-[var(--t-graphite)] group-hover/lvl4:text-[var(--t-ink)] transition-colors duration-150",
      // Forced icon (displayed when navItem has no icon)
      forcedIcon: "",
      forcedIcon_level_1: "",
      forcedIcon_level_2: "",
      forcedIcon_level_3: "",
      forcedIcon_level_4: "",
      // Items container
      itemsWrapper: "flex-1 overflow-y-auto px-2 py-4",
      // The icon + label + submenu-indicator row inside a nav item. Needs its
      // own gap — `navitemSide`'s gap-2.5 lives one level up (on the row that
      // wraps this plus the submenu itself), so it never reached the icon and
      // label, which sat flush against each other.
      navItemRow: "flex-1 flex items-center justify-between gap-2.5",
      // Nav item content
      navItemContent: "flex items-center gap-2 flex-1",
      navItemContent_level_1: '',
      navItemContent_level_2: '',
      navItemContent_level_3: '',
      navItemContent_level_4: '',
      // Indicator icons for expandable items. Plain "Arrow*" — despite the
      // name these ARE simple chevron carets (icons/icon_defs.jsx); there is
      // no registered "ChevronRight"/"ChevronDown" (only the boxed
      // "ChevronDownSquare"/"ChevronUpSquare"), so that used to silently miss
      // the registry and fall through to Icon.jsx's generic DefaultIcon glyph
      // — SideNavItem's OWN inline fallback (`theme?.indicatorIcon ||
      // 'ArrowDown'`) already assumed these exact names (2026-09-20).
      indicatorIcon: "ArrowRight",
      indicatorIconOpen: "ArrowDown",
      indicatorIconWrapper: "w-4 h-4 text-[var(--t-pencil)] transition-transform duration-150",
      // The click target around that caret. It is drawn on every item, caret or not, so it takes
      // room in the row even when empty (was a literal `pr-2` in SideNav.jsx until 2026-11-17).
      indicatorWrapper: "pr-2",
      // Submenu wrappers
      subMenuWrapper_1: "ml-4 my-1 flex flex-col border-l border-[var(--t-rule)]",
      subMenuWrapper_2: "ml-4 my-1 flex flex-col border-l border-[var(--t-rule)]",
      subMenuWrapper_3: "ml-4 my-1 flex flex-col border-l border-[var(--t-rule)]",
      subMenuOuterWrapper: '',
      subMenuParentWrapper: "flex flex-col",
      subMenuTitle: 'hidden',
      // Bottom section (user menu, etc.)
      bottomMenuWrapper: 'mt-auto border-t border-[var(--t-rule)] px-5 py-1 bg-[var(--t-paper)] flex flex-col items-start gap-2.5',
      // Section divider
      sectionDivider: 'my-3 border-t border-[var(--t-rule)]',
      // Section heading
      sectionHeading: 'px-2 pb-2 pt-4 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--t-pencil)]',
      // Phone menu (SideNavMobile, when the layout has no top nav): a bar with a menu button, opening the rail as a
      // drawer. `mobileBar`'s breakpoint matches layoutContainer2's `max-lg:hidden`; a style that hides the rail at
      // another width changes both. No background or colour of its own: SideNavMobile gives the bar the page's
      // background, and the rule is the text colour faded, so it fits a theme that doesn't style the bar.
      mobileBar: 'lg:hidden sticky top-0 z-30 flex items-center gap-2 h-14 px-3 border-b border-current/15',
      mobileBarMenu: 'flex items-center min-w-0 overflow-hidden [&>*]:shrink-0',
      mobileButtonStyle: 'navMobile',
      menuOpenIcon: 'Menu',
      menuCloseIcon: 'XMark',
      mobileDrawer: 'lg:hidden fixed inset-0 z-50 flex',
      mobileBackdrop: 'absolute inset-0 bg-black/50',
      mobileDrawerPanel: 'relative max-w-[85vw] overflow-y-auto shadow-xl',
      mobileCloseWrapper: 'absolute top-2 right-2 z-10',
      // Topnav styles (for mobile toggle)
      topnavWrapper: `w-full h-14 flex items-center px-4`,
      topnavContent: `flex items-center w-full h-full bg-[var(--t-paper)] justify-between`,
      topnavMenu: `hidden lg:flex items-center flex-1 h-full overflow-visible`,
      topmenuRightNavContainer: "flex items-center gap-2",
      topnavMobileContainer: "bg-[var(--t-paper)] border-b border-[var(--t-rule)]"
    },
    // Matches the admin mockups' "control room" rail (design_system_v6/pages/
    // admin-*.html) — mono `t-metaMD` labels + a left-rule active state,
    // instead of 'default''s docs-site look (font-sans, rounded pill). Only
    // the keys that actually differ are listed — getComponentTheme fills in
    // everything else (logoWrapper, itemsWrapper, icons, submenu wrappers,
    // topnav mobile fallback, …) from styles[0] automatically. Selected via
    // `sideNavActiveStyle="admin"` on the admin/manage-pages <Layout>s
    // (patterns/admin/siteConfig.jsx, patterns/auth/siteConfig.jsx's
    // AdminLayout) — 2026-09-20.
    {
      name: 'admin',
      navitemSide: `
        group w-full flex items-center gap-2.5 pl-3 pr-2 py-1.5
        border-l-2 border-transparent
        t-metaMD text-[var(--t-graphite)]
        hover:text-[var(--t-ink)] hover:border-[var(--t-rule-strong)]
        cursor-pointer transition-colors duration-150`,
      navitemSideActive: `
        group w-full flex items-center gap-2.5 pl-3 pr-2 py-1.5
        border-l-2 border-transparent bg-[var(--t-well)]
        t-metaMD text-[var(--t-ink)]
        cursor-pointer`,
      navitemSide_level_2: `
        group/lvl2 w-full flex items-center gap-2.5 pl-3 pr-2 py-1.5
        border-l-2 border-transparent
        t-metaMD text-[var(--t-graphite)]
        hover:text-[var(--t-ink)] hover:border-[var(--t-rule-strong)]
        cursor-pointer transition-colors duration-150`,
      navitemSideActive_level_2: `
        group/lvl2 w-full flex items-center gap-2.5 pl-3 pr-2 py-1.5
        border-l-2 border-transparent bg-[var(--t-well)]
        t-metaMD text-[var(--t-ink)]
        cursor-pointer`,
      navitemSide_level_3: `
        group/lvl3 w-full flex items-center gap-2.5 pl-3 pr-2 py-1.5
        border-l-2 border-transparent
        t-metaMD text-[var(--t-graphite)]
        hover:text-[var(--t-ink)] hover:border-[var(--t-rule-strong)]
        cursor-pointer transition-colors duration-150`,
      navitemSideActive_level_3: `
        group/lvl3 w-full flex items-center gap-2.5 pl-3 pr-2 py-1.5
        border-l-2 border-transparent bg-[var(--t-well)]
        t-metaMD text-[var(--t-ink)]
        cursor-pointer`,
      navitemSide_level_4: `
        group/lvl4 w-full flex items-center gap-2.5 pl-3 pr-2 py-1.5
        border-l-2 border-transparent
        t-metaMD text-[var(--t-graphite)]
        hover:text-[var(--t-ink)] hover:border-[var(--t-rule-strong)]
        cursor-pointer transition-colors duration-150`,
      navitemSideActive_level_4: `
        group/lvl4 w-full flex items-center gap-2.5 pl-3 pr-2 py-1.5
        border-l-2 border-transparent bg-[var(--t-well)]
        t-metaMD text-[var(--t-ink)]
        cursor-pointer`,
      // navItemContent_level_2/3/4's `default` style hardcodes font-sans —
      // it sits on the INNER Link/label div, nested inside navitemSide_level_N
      // above, so its own font-family class would otherwise win over the
      // ancestor's t-metaMD.
      // The default style's child-group / icon values changed 2026-10-08 (one hairline per group,
      // ink active icon); the admin rail keeps the values it was designed against.
      menuItemWrapper_level_2: 'ml-4 border-l border-[var(--t-rule)]',
      menuItemWrapper_level_3: 'ml-4 border-l border-[var(--t-rule)]',
      menuItemWrapper_level_4: 'ml-4',
      subMenuWrapper_1: "mt-px space-y-px",
      subMenuWrapper_2: "mt-px space-y-px",
      subMenuWrapper_3: "mt-px space-y-px",
      menuIconSideActive: "w-4 h-4 text-[var(--t-ink)]",
      navItemContent_level_2: 't-metaMD',
      navItemContent_level_3: 't-metaMD',
      navItemContent_level_4: 't-metaMD',
      // A navItem with no path/onClick/subMenus renders as this plain,
      // inert label (SideNavItem's "label row" branch) — used for a group
      // heading like "pattern · <name>" above a pattern's own tab links
      // (patterns/admin/siteConfig.jsx's patternConfig). No theme set this
      // before now (2026-09-20) — matches design_system_v6's own
      // `t-metaXS text-pencil px-3 pt-5 pb-1.5 truncate` group-heading style.
      navLabel: 't-metaXS text-[var(--t-pencil)] px-3 pt-5 pb-1.5 truncate',
    },
    // Matches the chat mockups' site rail (design_system_v6/pages/chat*.html, 2026-10-20): the
    // site nav narrowed to icons, because a chat workspace spends its width on panes and the
    // site's own nav is the first thing that should give up its labels. Sparse, like 'admin' —
    // getComponentTheme fills everything else in from styles[0].
    //
    // Two things worth knowing before reusing it:
    //
    // 1. ACTIVE IS A RAISED TILE, not an accent. The rail sits on `well` (furniture), and the
    //    active item is a `panel` tile with a border — the same figure/ground move the mockups
    //    use. No cobalt: on a chat surface the accent means "unread", and two meanings for one
    //    colour is how a nav stops being readable.
    // 2. THE LABEL STILL RENDERS, invisibly. SideNavItem puts the icon and the label-link side
    //    by side (the icon is NOT inside the link), so hiding the label outright would leave the
    //    icon unclickable. Instead the link is stretched over the whole row and its text made
    //    transparent: the row stays one click target, and the accessible name stays in the DOM
    //    for screen readers. A real hover tooltip needs markup SideNav doesn't have yet (a
    //    `title` on the link) — the mockups show one; this style does without.
    {
      name: 'icon rail',
      // the rail's own width, in both the content offset and the fixed column
      layoutContainer1: 'lg:pl-14',
      layoutContainer2: 'fixed inset-y-0 left-0 w-14 max-lg:hidden',
      sidenavWrapper: 'flex flex-col items-center w-14 h-full bg-[var(--t-well)] border-r border-[var(--t-rule)]',
      // Logo renders <Link><img|mark/>{title && <div/>}</Link> — hide only the TITLE (the second
      // div, present only when the theme sets one) and cap the mark, so a wordmark doesn't try to
      // fit in 56px. The mockups keep the mark alone at the top of the rail.
      // The logo row: the mark alone, centred; the site's title ("Admin", a brand name) has no room
      // in 56px. The Logo widget draws its own band (Logo.theme.js), so this reaches into it:
      // `a > div + div` is the title. `contents` keeps the wrapper out of the column's layout.
      topMenuWrapper: 'contents [&_a]:justify-center [&_a]:px-0 [&_a]:w-full [&_a>div+div]:hidden [&_img]:size-6 [&_img]:object-contain',
      itemsWrapper: 'flex-1 w-full overflow-y-auto overflow-x-hidden py-4 flex flex-col items-center gap-1',
      menuItemWrapper: 'flex flex-col',
      // a 44px tile with a 24px glyph: the rail's items are the only labels it has, so they are
      // drawn large (owner, 2026-11-17)
      navItemRow: 'relative size-11 flex items-center justify-center rounded-md',
      // the stretched, transparent label — see note 2 above
      navItemContent: 'absolute inset-0 z-10 text-transparent overflow-hidden',
      navitemSide: `
        group w-full flex flex-col cursor-pointer
        [&>div>div:first-child]:border [&>div>div:first-child]:border-transparent
        [&>div>div:first-child:hover]:bg-[var(--t-paper)]
        transition-colors duration-150`,
      navitemSideActive: `
        group w-full flex flex-col cursor-pointer
        [&>div>div:first-child]:border [&>div>div:first-child]:border-[var(--t-rule)]
        [&>div>div:first-child]:bg-[var(--t-panel)]`,
      menuIconSide: 'size-6 text-[var(--t-graphite)] group-hover:text-[var(--t-ink)] transition-colors duration-150',
      menuIconSideActive: 'size-6 text-[var(--t-ink)]',
      // an icon rail has no room for child pages, group headings or carets
      indicatorIconWrapper: 'hidden',
      // the caret's empty 8px box would push the glyph off centre in the tile
      indicatorWrapper: 'hidden',
      sectionHeading: 'hidden',
      sectionDivider: 'my-2 w-6 border-t border-[var(--t-rule)]',
      navLabel: 'hidden',
      subMenuWrapper_1: 'hidden',
      subMenuWrapper_2: 'hidden',
      subMenuWrapper_3: 'hidden',
      // ThemeToggle / UserMenu stack at the foot of the rail
      bottomMenuWrapper: 'mt-auto w-full border-t border-[var(--t-rule)] px-2 py-3 bg-[var(--t-well)] flex flex-col items-center gap-2',
    },
  ]
}

export default sideNavTheme

export const sideNavsettings =  (theme) => [
  {
    label: "Sidenav Styles",
    type: 'inline',
    controls: [
      {
        label: 'Style',
        type: 'MultiSelect',
        singleSelectOnly: true,
        searchable: false,
        options: (theme?.sidenav?.styles || [{}])
          .map((k, i) => ({ label: k?.name || i, value: i })),
        path: `sidenav.options.activeStyle`,
      },
      {
        label: 'Add Style',
        type: 'Button',
        children: <div>Add Style</div>,
        onClick: (e, setState) => {
          setState(draft => {
            draft.sidenav.styles.push({ ...draft.sidenav.styles[0], name: 'new style', })
            //draft.sidenav.options.activeStyle = draft.sidenav.styles.length
          })
          console.log('add style', e)
        }
        //path: `sidenav.styles[${activeStyle}].outerWrapper`,
      },
      {
        label: 'Remove Style',
        type: 'Button',
        children: <div>Remove Style</div>,
        //disabled:
        onClick: (e, setState) => {
          setState(draft => {
            if (draft.sidenav.styles.length > 1) {
              draft.sidenav.styles.splice(theme.sidenav.options.activeStyle, 1)
              draft.sidenav.options.activeStyle = 0
            }
          })
        }
        //path: `sidenav.styles[${activeStyle}].outerWrapper`,
      },
    ]
  },
  {
    label: "Side Nav",
    type: 'inline',
    controls: [
      ...Object.keys(theme?.sidenav?.styles?.[theme?.sidenav?.options?.activeStyle || 0] )
        .map(k => {
          return {
            label: k,
            type: 'Textarea',
            path: `sidenav.styles[${theme?.sidenav?.options?.activeStyle}].${k}`
          }
        })
    ]
  }
]
// const sideNavTheme = {
//   fixed: "lg:ml-42",
//   logoWrapper: "w-42 bg-neutral-100 text-slate-800",
//   sidenavWrapper: "flex flex-col w-42 h-full z-20",
//   menuItemWrapper: "flex flex-col ",
//   menuIconSide: "group w-6 mr-2 text-blue-500  group-hover:text-blue-800",
//   menuIconSideActive: "group w-6 mr-2 text-blue-500  group-hover:text-blue-800",
//   itemsWrapper: "pt-12 flex-1 ",
//   navItemContent: "transition-transform duration-300 ease-in-out",
//   navitemSide: `
//    group  flex flex-col
//    group flex px-3 py-1.5 text-[14px] font-light hover:bg-blue-50 text-slate-700 mx-2  undefined
//    focus:outline-none focus:text-gray-800 focus:bg-gray-50 focus:border-gray-300
//    transition-all cursor-pointer`,
//   navitemSideActive: `
//    group  flex flex-col
//    px-3 py-1.5 text-[14px] font-light hover:bg-blue-50 text-slate-700  mx-2
//      focus:outline-none focus:text-gray-800 focus:bg-gray-50 focus:border-gray-300
//    transition-all cursor-pointer`,
//   indicatorIcon: "ArrowRight",
//   indicatorIconOpen: "ArrowDown",
//   subMenuWrapper: "pl-2 w-full",
//   subMenuParentWrapper: "flex flex-col w-full",
//   bottomMenuWrapper: 'border-t'
// }
