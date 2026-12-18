import { set } from "lodash-es"

const widgetOptions = (widgets = {}) =>
  Object.entries(widgets)
    .filter(([_, w]) => !w.internal)
    .map(([key, w]) => ({ label: w.label || key, value: key }))

export const layoutSettings = (theme) => {
  const activeStyle=theme?.layout?.options?.activeStyle
  const topNavOptions = [
    {
      label: 'TopNav Menu',
      type: 'MultiSelect',
      singleSelectOnly: true,
      searchable: false,
      options: [
        { label: 'none', value: 'none' },
        { label: 'main', value: 'main' },
        { label: 'secondary', value: 'secondary' }
      ],
      path: `layout.options.topNav.nav`,
    },
    {
      label: 'Active Style',
      type: 'MultiSelect',
      singleSelectOnly: true,
      searchable: false,
      options: [
        { label: 'default', value: "" },
        ...(theme?.topnav?.styles || [{}])
          .map((k, i) => ({ label: k?.name || i, value: i })),
      ],
      path: `layout.options.topNav.activeStyle`,
    },
    {
      label: "Top Nav - Left Menu",
      type: "MultiSelect",
      singleSelectOnly: true,
      searchable: false,
      options: widgetOptions(theme?.widgets),
      onChange:(value, setState) => {
        setState(draft => {
          draft.layout.options.topNav.leftMenu = draft?.layout?.options?.topNav.leftMenu || []
          draft?.layout?.options?.topNav?.leftMenu .push({ type: value })
        })
      }
    },
    {
      Label: "",
      type: "List",
      valueMap: (d) => d.type,
      onClick: (e, setState) => {
        setState(draft => {
          draft.layout.options.topNav.leftMenu.splice(e.index, 1)
        })
      },
      path: `layout.options.topNav.leftMenu`

    },
    {
      label: "Top Nav - Right Menu",
      type: "MultiSelect",
      singleSelectOnly: true,
      searchable: false,
      options: widgetOptions(theme?.widgets),
      onChange:(value, setState) => {
        setState(draft => {
          set(draft,'layout.options.topNav.rightMenu', draft?.layout?.options?.topNav.rightMenu || [])
          draft?.layout?.options?.topNav?.rightMenu .push({ type: value })
        })
      }
    },
    {
      Label: "",
      type: "List",
      valueMap: (d) => d.type,
      onClick: (e, setState) => {
        setState(draft => {
          draft.layout.options.topNav.rightMenu.splice(e.index, 1)
        })
      },
      path: `layout.options.topNav.rightMenu`
    }
  ]

  const sideNavOptions = [
    {
      label: 'Active Style',
      type: 'MultiSelect',
      singleSelectOnly: true,
      searchable: false,
      options: [
        { label: 'default', value: "" },
        ...(theme?.sidenav?.styles || [{}])
          .map((k, i) => ({ label: k?.name || i, value: i })),
      ],
      path: `layout.options.sideNav.activeStyle`,
    },
    {
      label: 'SideNav Menu',
      type: 'MultiSelect',
      singleSelectOnly: true,
      searchable: false,
      options: [
        { label: 'none', value: 'none' },
        { label: 'main', value: 'main' },
        { label: 'secondary', value: 'secondary' }
      ],
      path: `layout.options.sideNav.nav`,
    },
    {
      label: 'SideNav Menu Depth',
      type: 'Input',
      path: `layout.options.sideNav.navDepth`,
    },
    {
      label: "Side Nav - Top Menu",
      type: "MultiSelect",
      singleSelectOnly: true,
      searchable: false,
      options: widgetOptions(theme?.widgets),
      onChange:(value, setState) => {
        setState(draft => {
          set(draft,'layout.options.sideNav.topMenu', draft?.layout?.options?.sideNav.topMenu || [])
          draft.layout.options.sideNav.topMenu.push({ type: value })
        })
      }
    },
    {
      Label: "",
      type: "List",
      valueMap: (d) => d.type,
      onClick: (e, setState) => {
        setState(draft => {
          draft.layout.options.sideNav.topMenu.splice(e.index, 1)
        })
      },
      path: `layout.options.sideNav.topMenu`

    },
    {
      label: "Side Nav - Bottom Menu",
      type: "MultiSelect",
      singleSelectOnly: true,
      searchable: false,
      options: widgetOptions(theme?.widgets),
      onChange:(value, setState) => {
        setState(draft => {
          draft.layout.options.sideNav.bottomMenu = draft?.layout?.options?.sideNav?.bottomMenu || []
          draft?.layout?.options?.sideNav?.bottomMenu .push({ type: value })
        })
      }
    },
    {
      Label: "",
      type: "List",
      valueMap: (d) => d.type,
      onClick: (e, setState) => {
        setState(draft => {
          console.log('list remove click',e)
          draft.layout.options.sideNav.bottomMenu.splice(e.index, 1)
        })
      },
      path: `layout.options.sideNav.bottomMenu`

    }
  ]


  return [
    {
      label: "TopNav Options",
      type: "inline",
      controls: [
        {
          label: 'TopNav',
          type: 'MultiSelect',
      singleSelectOnly: true,
      searchable: false,
          options: [{ label: 'hide', value: 'none' },{ label: 'show', value: 'compact' }],
          path: `layout.options.topNav.size`,
        },
        ...(theme.layout.options.topNav.size !== 'none' ? topNavOptions : []),
      ]
    },
    {
      label: "SideNav Options",
      type: "inline",
      controls:[
        {
          label: 'Side Nav',
          type: 'MultiSelect',
      singleSelectOnly: true,
      searchable: false,
          options: [{ label: 'hide', value: 'none' },{ label: 'show', value: 'compact' }],
          path: `layout.options.sideNav.size`,
        },
        ...(theme.layout.options.sideNav.size !== 'none' ? sideNavOptions : []),
      ]
    },

    {
      label: "Header Bands",
      type: "inline",
      controls: [
        {
          label: 'Position',
          type: 'MultiSelect',
          singleSelectOnly: true,
          searchable: false,
          options: [
            { label: 'below the nav', value: 'below_nav' },
            { label: 'above the nav', value: 'above_nav' },
          ],
          path: `layout.options.headerPosition`,
        },
      ]
    },
    {
      label: "Layout Styles",
      type: "inline",
      controls:[
        {
          label: 'Style',
          type: 'MultiSelect',
      singleSelectOnly: true,
      searchable: false,
          options: (theme?.layout?.styles || [{}])
            .map((k,i) => ({ label: k?.name || i, value: i })),
          path: `layout.options.activeStyle`,
        },
        {
          label: 'Add Style',
          type: 'Button',
          children: <div>Add Style</div>,
          onClick: (e, setState) => {
            setState(draft => {
              draft.layout.styles.push({ ...draft.layout.styles[0], name: 'new style', })
              //draft.layout.options.activeStyle = draft.layout.styles.length
            })
            console.log('add style', e)
          }
            //path: `layout.styles[${activeStyle}].outerWrapper`,
        },
        {
          label: 'Remove Style',
          type: 'Button',
          children: <div>Remove Style</div>,
          //disabled:
          onClick: (e, setState) => {
            setState(draft => {
                 if (draft.layout.styles.length > 1) {
                   draft.layout.styles.splice(theme.layout.options.activeStyle, 1)
                   draft.layout.options.activeStyle = 0
                 }
              })
            }
            //path: `layout.styles[${activeStyle}].outerWrapper`,
        },
      ]
    },
    {
      label: `Layout ${activeStyle}`,
      type: 'inline',
      controls: [

        {
          label: 'Name',
          type: 'Input',
          path: `layout.styles[${activeStyle}].name`,
        },
        {
          label: 'OuterWrapper',
          type: 'Textarea',
          path: `layout.styles[${activeStyle}].outerWrapper`,
        },
        {
          label: 'Wrapper',
          type: 'Textarea',
          path: `layout.styles[${activeStyle}].wrapper`,
        },
        {
          label: 'Wrapper2',
          type: 'Textarea',
          path: `layout.styles[${activeStyle}].wrapper2`,
        },
        {
          label: 'Wrapper3',
          type: 'Textarea',
          path: `layout.styles[${activeStyle}].wrapper3`,
        },
        {
          label: 'ChildWrapper',
          type: 'Textarea',
          path: `layout.styles[${activeStyle}].childWrapper`,
        }
      ]
    }
  ];
}

export default  {
  "options": {
    "activeStyle": 0,
    // Where a page's `header` bands render (Layout.jsx): 'below_nav' (between the nav and the content) or
    // 'above_nav' (the old order: above the nav, full-bleed). Unset reads as 'above_nav', which keeps patterns
    // that stored their layout options before this existed as they were.
    "headerPosition": "below_nav",
    "sideNav": {
      "size": "compact",
      "nav": "main",
      "activeStyle": null,
      "_replace": ["topMenu", "bottomMenu"],
      "topMenu": [{ type: "Logo" }],
      // ThemeToggle sits next to the user's own menu by default — any site can
      // still drop it by overriding bottomMenu (wholesale replace, not merge).
      "bottomMenu": [{ type: "ThemeToggle" }, { type: "UserMenu" }]
    },
    "topNav": {
      "size": "none",
      "nav": "none",
      "activeStyle": null,
      "_replace": ["leftMenu", "rightMenu"],
      "leftMenu": [],
      "rightMenu": []
    },
  },
  "styles": [{
    "outerWrapper": 'bg-[var(--t-paper)] t6-page-grain',
    "wrapper": `relative isolate flex min-h-svh w-full max-lg:flex-col`,
    "wrapper2": 'flex-1 flex items-start flex-col items-stretch max-w-full min-h-screen',
    "wrapper3": 'flex flex-1 items-start',
    // `min-w-0` — without it, this flex-row item (sibling of SideNav in
    // wrapper3) can't shrink below its content's intrinsic width, so a wide
    // child (e.g. a Table with many columns) pushes the whole Layout wider
    // than the viewport instead of the child scrolling/wrapping inside it.
    // This was the actual root cause of the ~66px overflow LayoutGroup's
    // `adminContent` style used to paper over with a `max-w-[1200px]` cap
    // (see LayoutGroup.theme.jsx) — fixing it here let that cap come off
    // (2026-09-22, "overview/sites/themes/.../groups should be full width").
    "childWrapper": 'flex-1 flex flex-col h-full min-w-0'
  }]
}

// const oldTheme = {
//     outerWrapper: 'bg-slate-100',
//     wrapper: 'relative isolate flex min-h-svh w-full max-lg:flex-col bg-white lg:bg-zinc-100 dark:bg-zinc-900 dark:lg:bg-zinc-950 overflow-hidden',
//     wrapper2: 'flex-1 flex items-start flex-col items-stretch max-w-full',
//     wrapper3: 'flex flex-1',

//     // wrapper2: 'w-full h-full flex-1 flex flex-row lg:px-3', // inside page header, wraps sidebar
//     // wrapper3: 'grow p-6 lg:rounded-lg lg:bg-white lg:p-10 lg:shadow-sm lg:ring-1 lg:ring-zinc-950/5 dark:lg:bg-zinc-900 dark:lg:ring-white/10 relative ' ,

//     childWrapper: 'flex-1 h-full',
//     topnavContainer1:`h-[50px] -mb-1`,
//     topnavContainer2:`fixed w-full z-20 `,
//     sidenavContainer1: 'border-r -mr-3',
//     sidenavContainer2: 'fixed inset-y-0 left-0 w-64 max-lg:hidden',
//     navTitle: `flex-1 text-[24px] font-['Oswald'] font-[500] leading-[24px] text-[#2D3E4C] py-3 px-4 uppercase`
// }
