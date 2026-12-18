import Message from './components/Message'
import AudioPlayer from './components/AudioPlayer'
import { withLegacyDatasets } from '../_legacy/datasets';
import { withLegacyPages } from '../_legacy/pages';

const availTheme = {
  pageComponents: {
    "Message": Message,
    "Audio Player": AudioPlayer
  },
  "admin": {
    "navOptions": {
      "logo": "",
      "sideNav": {
        "size": "compact",
        "logo": "top",
        "dropdown": "none",
        "position": "fixed",
        "nav": "main"
      },
      "topNav": {
        "size": "none",
        "dropdown": "right",
        "logo": "left",
        "position": "sticky",
        "nav": "none"
      }
    },
    "page": {
      "pageWrapper": "w-full h-full flex-1 flex flex-row p-2",
      "pageWrapper2": "grow p-6 lg:rounded-lg lg:bg-white lg:p-10 lg:shadow-xs lg:ring-1 lg:ring-zinc-950/5 dark:lg:bg-zinc-900 dark:lg:ring-white/10"
    }
  },
  "pages": {
    "sectionGroup": {
      "sideNavContainer1": "w-[302px] hidden xl:block",
      "sideNavContainer2": "w-[302px] sticky top-[120px] hidden xl:block h-[calc(100vh_-_128px)] pr-2",
      "sideNavContainer3": "shadow-md rounded-lg overflow-hidden h-full"
    }
  },
  "compatibility": "border-[#191919]",
  "heading": {
    "1": "text-blue-500 font-bold text-xl tracking-wider py-1 pl-1",
    "2": "text-lg tracking-wider",
    "3": "text-md tracking-wide",
    "base": "p-2 w-full font-sans font-medium text-md bg-transparent",
    "default": ""
  },
  "textSettings": {
    "options": { "activeStyle": 0 },
    "styles": [{
      "name": "default",
      "textXS": "text-xs font-medium",
      "textXSReg": "text-xs font-normal",
      "textXSBold": "text-xs font-bold",
      "textSM": "text-sm font-medium",
      "textSMReg": "text-sm font-normal",
      "textSMBold": "text-sm font-bold",
      "textSMSemiBold": "text-sm font-semibold",
      "textBase": "text-base font-normal",
      "textBaseMedium": "text-base font-medium",
      "textBaseBold": "text-base font-bold",
      "textLG": "text-lg font-medium",
      "textLGReg": "text-lg font-normal",
      "textLGBold": "text-lg font-bold",
      "textXL": "text-xl font-medium",
      "textXLReg": "text-xl font-normal",
      "textXLSemiBold": "text-xl font-semibold",
      "textXLBold": "text-xl font-bold",
      "text2XL": "text-2xl font-medium",
      "text2XLReg": "text-2xl font-normal",
      "text2XLSemiBold": "text-2xl font-semibold",
      "text2XLBold": "text-2xl font-bold",
      "text3XL": "text-3xl font-medium",
      "text3XLReg": "text-3xl font-normal",
      "text3XLSemiBold": "text-3xl font-semibold",
      "text3XLBold": "text-3xl font-bold",
      "text4XL": "text-4xl font-medium",
      "text4XLBold": "text-4xl font-bold",
      "text5XL": "text-5xl font-medium",
      "text5XLBold": "text-5xl font-bold",
      "text6XL": "text-6xl font-medium",
      "text7XL": "text-7xl font-medium",
      "text8XL": "text-8xl font-medium",
      "h1": "font-semibold text-3xl scroll-mt-36 font-display",
      "h2": "font-medium text-xl scroll-mt-36 font-display",
      "h3": "font-medium text-lg scroll-mt-36 font-display",
      "h4": "font-medium scroll-mt-36 font-display",
      "h5": "scroll-mt-36 font-display",
      "h6": "scroll-mt-36 font-display",
      "body": "text-base font-normal",
      "bodySmall": "text-sm font-normal",
      "caption": "text-xs font-normal text-gray-500",
      "label": "text-sm font-medium",
      "button": ""
    }]
  },
  "sectionArray": {
    "container": "w-full grid grid-cols-6 ",
    "gridSize": 6,
    "layouts": {
      "centered": "max-w-[1020px] mx-auto",
      "fullwidth": ""
    },
    "sectionEditWrapper": "relative group",
    "sectionEditHover": "absolute inset-0 group-hover:border border-blue-300 border-dashed pointer-events-none z-10",
    "sectionViewWrapper": "relative group",
    "sectionPadding": "p-4",
    "gridviewGrid": "z-0 bg-slate-50 h-full",
    "gridviewItem": "border-x bg-white border-slate-100/75 border-dashed h-full p-[6px]",
    "defaultOffset": 16,
    "sizes": {
      "1": {
        "className": "col-span-6 md:col-span-6",
        "iconSize": 100
      },
      "1/3": {
        "className": "col-span-6 md:col-span-2",
        "iconSize": 33
      },
      "1/2": {
        "className": "col-span-6 md:col-span-3",
        "iconSize": 50
      },
      "2/3": {
        "className": "col-span-6 md:col-span-4",
        "iconSize": 66
      }
    },
    "rowspans": {
      "1": {
        "className": ""
      },
      "2": {
        "className": "md:row-span-2"
      },
      "3": {
        "className": "md:row-span-3"
      },
      "4": {
        "className": "md:row-span-4"
      },
      "5": {
        "className": "md:row-span-5"
      },
      "6": {
        "className": "md:row-span-6"
      },
      "7": {
        "className": "md:row-span-7"
      },
      "8": {
        "className": "md:row-span-8"
      }
    },
    "border": {
      "none": "",
      "full": "border border-[#E0EBF0] rounded-lg",
      "openLeft": "border border-[#E0EBF0] border-l-transparent rounded-r-lg",
      "openRight": "border border-[#E0EBF0] border-r-transparent rounded-l-lg",
      "openTop": "border border-[#E0EBF0] border-t-transparent rounded-b-lg",
      "openBottom": "border border-[#E0EBF0] border-b-transparent rounded-t-lg",
      "borderX": "border border-[#E0EBF0] border-y-transparent"
    }
  },
  "layout": {
    "options": {
      "activeStyle": 0,
      "sideNav": {
        "size": "none",
        "nav": "main",
        "activeStyle": null,
        "topMenu": [],
        "bottomMenu": []
      },
      "topNav": {
        "size": "compact",
        "nav": "main",
        "activeStyle": null,
        "leftMenu": [
          {
            "type": "Logo"
          }
        ],
        "rightMenu": [
          {
            "type": "UserMenu"
          }
        ]
      },
      "widgets": [
        {
          "label": "Logo",
          "value": "Logo"
        },
        {
          "label": "User Menu",
          "value": "UserMenu"
        },
        {
          "label": "Search Button",
          "value": "SearchButton"
        }
      ]
    },
    "styles": [
      {
        "outerWrapper": "bg-[#fdfbf5] p-[1rem]",
        "wrapper": "border border-[#191919] relative isolate flex min-h-svh w-full max-lg:flex-col overflow-hidden text-[#191919]\n    ",
        "wrapper2": "flex-1 flex items-start flex-col items-stretch max-w-full min-h-screen",
        "wrapper3": "flex flex-1",
        "childWrapper": "flex-1 h-full",
        "name": "main"
      }
    ]
  },
  "layoutGroup": {
    "options": {
      "activeStyle": 0
    },
    "styles": [
      {
        "name": "content",
        "wrapper1": "w-full h-full flex-1 flex flex-row ",
        "wrapper2": "flex flex-1 w-full  flex-col  shadow-md  relative text-md font-light leading-7 p-4 h-full min-h-[200px]",
        "wrapepr3": ""
      },
      {
        "name": "header",
        "wrapper1": "w-full h-full flex-1 flex flex-row",
        "wrapper2": "flex flex-1 w-full  flex-col  relative min-h-[200px]",
        "wrapepr3": ""
      }
    ]
  },
  "nestable": {
    "container": "max-w-full max-h-full  pb-6 ",
    "navListContainer": "h-full border-l  pt-3 pl-2 overflow-auto max-h-[calc(100vh_-_155px)] min-h-[calc(100vh_-_155px)]",
    "navItemContainer": "text-slate-600 border-l border-y rounded border-transparent flex items-center gap-1 cursor-pointer group group-hover:bg-blue-100",
    "navItemContainerActive": "bg-white text-blue-500  border-l rounded border-y border-slate-300 flex items-center gap-1 cursor-pointer group group-hover:bg-blue-100",
    "navLink": "flex-1 px-4 py-2 font-light text-elipses",
    "subList": "pl-[30px]",
    "collapseIcon": "text-gray-400 hover:text-gray-500",
    "dragBefore": "before:absolute before:top-0 before:left-0 before:right-0 before:bottom-0 before:bg-blue-300 before:border-dashed before:rounded before:border before:border-blue-600"
  },
  "navigableMenu": {
    "options": {
      "activeStyle": 0
    },
    "styles": [
      {
        "name": "default",
        "button": "px-1 py-0.5 hover:cursor-pointer text-gray-500 hover:text-gray-700",
        "buttonHidden": "flex sm:hidden group-hover:flex",
        "icon": "Menu",
        "iconWrapper": "size-6",
        "menuWrapper": "bg-white border w-80 p-1 min-h-[75px] rounded-md shadow-md",
        "menuHeaderWrapper": "flex px-2 py-1 justify-between",
        "menuHeaderContent": "flex gap-2 items-center w-full",
        "menuTitle": "font-semibold text-gray-900",
        "backIcon": "ArrowLeft",
        "backIconWrapper": "size-4",
        "menuCloseIcon": "XMark",
        "menuCloseIconWrapper": "hover:cursor-pointer size-4",
        "menuItemsWrapper": "max-h-[80vh] overflow-y-auto scrollbar-sm",
        "menuItem": "group flex w-full gap-1 items-center justify-between px-2 py-1 rounded-md text-sm text-slate-800",
        "menuItemHover": "hover:bg-blue-300",
        "menuItemIconLabelWrapper": "flex flex-1 items-center gap-1",
        "menuItemIconWrapper": "min-w-5 size-5 stroke-slate-500 group-hover:stroke-slate-800",
        "menuItemLabel": "",
        "menuItemLabelLink": "cursor-pointer",
        "subMenuIcon": "ArrowRight",
        "subMenuIconWrapper": "place-self-center",
        "valueSubmenuIconWrapper": "flex gap-0.5",
        "valueWrapper": "p-0.5 rounded-md bg-gray-100 text-gray-900 text-sm whitespace-nowrap overflow-hidden text-ellipsis max-w-[120px]",
        "separator": "w-full border-b",
        "breadcrumbWrapper": "flex items-center flex-wrap gap-1 px-2 py-1 text-sm text-gray-500 overflow-x-auto",
        "breadcrumbItem": "font-semibold text-gray-900 hover:text-blue-500 cursor-pointer whitespace-nowrap",
        "breadcrumbItemActive": "text-gray-700 whitespace-nowrap",
        "breadcrumbSeparator": "text-gray-300"
      }
    ]
  },
  "sidenav": {
    "options": {
      "activeStyle": 0
    },
    "styles": [
      {
        "name": "default",
        "layoutContainer1": "lg:mr-42",
        "layoutContainer2": "fixed inset-y-0 left-0 w-42 max-lg:hidden",
        "logoWrapper": "w-42 bg-neutral-100 text-slate-800",
        "sidenavWrapper": "flex flex-col w-42 h-full z-20",
        "menuItemWrapper": "flex flex-col",
        "menuItemWrapper_level_1": "",
        "menuItemWrapper_level_2": "",
        "menuItemWrapper_level_3": "",
        "menuItemWrapper_level_4": "",
        "navitemSide": "\n      group  flex flex-col\n      group flex px-3 py-1.5 text-[14px] font-light hover:bg-blue-50 text-slate-700 mx-2  undefined\n      focus:outline-none focus:text-gray-800 focus:bg-gray-50 focus:border-gray-300\n      transition-all cursor-pointer",
        "navitemSideActive": "\n      group  flex flex-col\n      px-3 py-1.5 text-[14px] font-light hover:bg-blue-50 text-slate-700  mx-2\n        focus:outline-none focus:text-gray-800 focus:bg-gray-50 focus:border-gray-300\n      transition-all cursor-pointer",
        "menuIconSide": "group w-6 mr-2 text-blue-500  group-hover:text-blue-800",
        "menuIconSideActive": "group w-6 mr-2 text-blue-500  group-hover:text-blue-800",
        "itemsWrapper": "pt-12 flex-1 ",
        "navItemContent": "transition-transform duration-300 ease-in-out",
        "navItemContent_level_1": "",
        "navItemContent_level_2": "",
        "navItemContent_level_3": "",
        "navItemContent_level_4": "",
        "indicatorIcon": "ArrowRight",
        "indicatorIconOpen": "ArrowDown",
        "indicatorIconWrapper": "size-4 text-zinc-400 transition-transform duration-200",
        "subMenuWrapper_1": "pl-2 w-full",
        "subMenuWrapper_2": "",
        "subMenuWrapper_3": "",
        "subMenuOuterWrapper": "",
        "subMenuParentWrapper": "flex flex-col w-full",
        "bottomMenuWrapper": "",
        "sectionDivider": "my-4 border-t border-zinc-200 dark:border-zinc-800",
        "sectionHeading": "px-3 py-2 text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider",
        "topnavWrapper": "w-full h-[50px] flex items-center pr-1",
        "topnavContent": "flex items-center w-full h-full bg-white lg:bg-zinc-100 dark:bg-zinc-900 dark:lg:bg-zinc-950 justify-between",
        "topnavMenu": "hidden  lg:flex items-center flex-1  h-full overflow-x-auto overflow-y-hidden scrollbar-sm",
        "topmenuRightNavContainer": "hidden md:flex h-full items-center",
        "topnavMobileContainer": "bg-slate-50"
      }
    ]
  },
  "topnav": {
    "options": {
      "activeStyle": 0
    },
    "styles": [
      {
        "layoutContainer1": "border-b border-[#191919] mx-10",
        "layoutContainer2": "w-full z-20 ",
        "topnavWrapper": "w-full py-[2rem] flex items-center pr-1",
        "topnavContent": "flex items-center w-full h-full  justify-between",
        "leftMenuContainer": "",
        "centerMenuContainer": "hidden  md:flex items-center flex-1  h-full overflow-x-auto justify-end overflow-y-hidden scrollbar-sm",
        "rightMenuContainer": "hidden min-w-[120px]  md:flex h-full items-center justify-end",
        "mobileNavContainer": "",
        "mobileButton": "md:hidden inline-flex items-center justify-center cursor-pointer p-2 hover:text-slate-800 00  text-gray-400 ",
        "menuOpenIcon": "Menu",
        "menuCloseIcon": "XMark",
        "navitemWrapper": "flex",
        "navitemContent": "flex-1 flex items-center gap-[2px]",
        "navitem": "w-fit group font-display whitespace-nowrapmenuItemWrapper\n        flex tracking-widest items-center font-[Oswald] font-medium text-slate-700 text-[11px] px-2 h-12\n        focus:outline-none focus:text-gray-800 focus:bg-gray-50 focus:border-gray-300\n        transition cursor-pointer\n    ",
        "navitemActive": " w-fit group font-display whitespace-nowrap\n        flex tracking-widest items-center font-[Oswald] font-medium text-slate-700 text-[11px] px-2 h-12 text-blue\n        focus:outline-none focus:text-gray-800 focus:bg-gray-50 focus:border-gray-300\n        transition cursor-pointer\n      ",
        "navIcon": "",
        "navIconActive": "",
        "navitemName": "uppercase text-lg font-[300]",
        "navitemName_level_2": "",
        "navitemName_level_3": "w-full text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-white py-2 px-3 rounded-md transition-colors",
        "navitemDescription": "hidden",
        "navitemDescription_level_2": "",
        "navitemDescription_level_3": "text-xs text-zinc-500 dark:text-zinc-400 mt-0.5",
        "indicatorIconWrapper": "size-3",
        "indicatorIcon": "ArrowDown",
        "indicatorIconOpen": "ArrowDown",
        "subMenuWrapper": "absolute top-20 left-0 right-0 normal-case z-10 px-10 pb-10   pt-[45px] cursor-default",
        "subMenuWrapper2": "bg-[#fdfbf5] border-[#191919]  border-x border-b flex items-stretch p-4",
        "subMenuWrapper_level_2": "absolute left-full top-0 ml-2 z-50",
        "subMenuWrapper2_level_2": "bg-white dark:bg-zinc-900 rounded-xl shadow-lg ring-1 ring-zinc-950/5 dark:ring-white/10 py-1 min-w-[200px]",
        "subMenuItemsWrapperParent": "flex flex-col",
        "subMenuParentWrapper": "hidden",
        "subMenuParentContent": "px-3 py-2 border-b border-zinc-100 dark:border-zinc-800 mb-1",
        "subMenuParentName": "text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide",
        "subMenuParentDesc": "text-xs text-zinc-400 dark:text-zinc-500 mt-0.5",
        "subMenuParentLink": "text-xs text-zinc-900 dark:text-white hover:underline mt-1 inline-block",
        "subMenuWrapperChild": "divide-x overflow-x-auto max-w-[1400px] mx-auto",
        "subMenuWrapperTop": "hidden",
        "subMenuWrapperInactiveFlyout": "absolute left-0 right-0  mt-8 normal-case bg-white shadow-lg z-10 p-2",
        "subMenuWrapperInactiveFlyoutBelow": " absolute ml-40 normal-case bg-white shadow-lg z-10 p-2",
        "subMenuWrapperInactiveFlyoutDirection": "grid grid-cols-4",
        "topnavMenu": "hidden  lg:flex items-center flex-1  h-full justify-end overflow-x-auto overflow-y-hidden scrollbar-sm",
        "topmenuRightNavContainer": "hidden min-w-[120px] md:flex h-full items-center",
        "topnavMobileContainer": "bg-slate-50",
        "menuItemWrapper": "flex",
        "navitemTop": "\n        w-fit group font-display whitespace-nowrapmenuItemWrapper\n        flex tracking-widest items-center font-[Oswald] font-medium text-slate-700 text-[11px] px-2 h-12\n        focus:outline-none focus:text-gray-800 focus:bg-gray-50 focus:border-gray-300\n        transition cursor-pointer\n    ",
        "navitemTopActive": " w-fit group font-display whitespace-nowrap\n        flex tracking-widest items-center font-[Oswald] font-medium text-slate-700 text-[11px] px-2 h-12 text-blue\n        focus:outline-none focus:text-gray-800 focus:bg-gray-50 focus:border-gray-300\n        transition cursor-pointer\n      ",
        "navItemContent_level_1": "uppercase text-lg font-[300]",
        "navItemContent_level_2": "uppercase font-[Oswald] text-[14px] flex items-center p-1",
        "navItemDescription_level_1": "hidden",
        "navItemDescription_level_2": "text-[16px] font-['Proxima_Nova'] font-[400] text-[#37576B] text-wrap",
        "subMenuItemsWrapper": "flex justify-end w-full"
      }
    ]
  },
  "logo": {
    "logoWrapper": "h-8 flex px-4 items-center",
    "logoAltImg": "rounded-full h-8 w-8 bg-blue-500 border-2 border-blue-300 hover:bg-blue-600",
    "imgWrapper": "-m-8",
    "img": "https://i.ibb.co/ym626S3X/avail-logo.png",
    "imgClass": "",
    "titleWrapper": "text-2xl ",
    "title": "Two Curses",
    "linkPath": "/"
  },
  "button": {
    "options": { "activeStyle": 0 },
    "styles": [
      {
        "name": "default Buttons",
        "button": "cursor-pointer inline-flex items-center justify-center gap-2 px-6 py-2.5 text-xs uppercase tracking-widest font-medium text-zinc-900 bg-white border border-zinc-300 rounded-md hover:bg-zinc-100 transition-colors focus:outline-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
      },
      {
        "name": "plain",
        "button": "cursor-pointer inline-flex items-center justify-center gap-2 px-4 py-2 text-xs uppercase tracking-widest font-medium text-zinc-700 bg-transparent rounded-md hover:bg-zinc-100 transition-colors focus:outline-none"
      },
      {
        "name": "active",
        "button": "cursor-pointer inline-flex items-center justify-center gap-2 px-6 py-2.5 text-xs uppercase tracking-widest font-medium text-white bg-zinc-900 rounded-md shadow-sm hover:bg-zinc-800 transition-colors focus:outline-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
      }
    ]
  },
  "input": {
    "input": "relative w-full block appearance-none rounded-md px-3 py-2 sm:py-1.5 text-sm text-[#191919] placeholder:text-[#191919]/30 bg-transparent border-b border-[#191919]/15 hover:border-[#191919]/30 focus:border-[#191919]/50 focus:outline-none transition-colors aria-invalid:border-red-500 disabled:opacity-50",
    "inputContainer": "group flex relative w-full",
    "textarea": "relative block h-full w-full appearance-none rounded-md px-3 py-2 sm:py-1.5 text-sm text-[#191919] placeholder:text-[#191919]/30 bg-transparent border-b border-[#191919]/15 hover:border-[#191919]/30 focus:border-[#191919]/50 focus:outline-none transition-colors aria-invalid:border-red-500 disabled:opacity-50 resize-y",
    "confirmButtonContainer": "absolute right-0 hidden group-hover:flex items-center",
    "editButton": "py-1.5 px-2 text-[#191919]/40 hover:text-[#191919] cursor-pointer",
    "cancelButton": "text-[#191919]/40 hover:text-red-600 cursor-pointer py-1.5 pr-1",
    "confirmButton": "text-green-600 hover:text-white hover:bg-green-600 cursor-pointer rounded-full"
  },
  "icon": {
    "iconWrapper": "",
    "icon": "size-6"
  },
  "field": {
    "field": "pb-3",
    "label": "select-none text-xs font-medium tracking-wide text-[#191919]/50 uppercase",
    "description": "text-xs text-[#191919]/40"
  },
  "dialog": {
    "backdrop": "fixed inset-0 bg-zinc-950/25 pointer-events-none dark:bg-zinc-950/50",
    "dialogContainer": "fixed z-50 inset-0 w-screen overflow-y-auto pt-6 sm:pt-0",
    "dialogContainer2": "relative grid min-h-full grid-rows-[1fr_auto] justify-items-center sm:grid-rows-[1fr_auto_3fr] sm:p-4",
    "dialogPanel": "\n    row-start-2 w-full min-w-0 rounded-t-3xl bg-white p-[--gutter] shadow-lg ring-1 ring-zinc-950/10 [--gutter:theme(spacing.8)] sm:mb-auto sm:rounded-2xl dark:bg-zinc-900 dark:ring-white/10 forced-colors:outline\n  ",
    "sizes": {
      "xs": "sm:max-w-xs",
      "sm": "sm:max-w-sm",
      "md": "sm:max-w-md",
      "lg": "sm:max-w-lg",
      "xl": "sm:max-w-xl",
      "2xl": "sm:max-w-2xl",
      "3xl": "sm:max-w-3xl",
      "4xl": "sm:max-w-4xl",
      "5xl": "sm:max-w-5xl"
    }
  },
  "dialogActions": {
    "wrapper": "flex items-center justify-end gap-2 mt-6 pt-4 border-t border-zinc-200"
  },
  "modal": {
    "options": {
      "activeStyle": 0
    },
    "styles": [
      {
        "name": "default",
        "panel": "relative transform overflow-hidden rounded-lg bg-white px-4 pb-4 pt-5 text-left shadow-xl sm:my-8 sm:w-full sm:max-w-lg sm:p-6"
      },
      {
        "name": "wide",
        "panel": "relative transform overflow-hidden rounded-lg bg-white px-4 pb-4 pt-5 text-left shadow-xl sm:my-8 sm:w-full sm:max-w-7xl sm:p-6"
      }
    ]
  },
  "label": {
    "labelWrapper": "px-3 pt-2 pb-1.5",
    "label": "inline-flex items-center text-xs font-medium tracking-wide text-[#191919]/50 uppercase"
  },
  "pill": {
    "options": { "activeStyle": 0 },
    "styles": [
      { "name": "default", "wrapper": "inline-flex items-center gap-x-1.5 rounded-md px-1.5 py-0.5 text-sm/5 font-regular sm:text-xs/5 forced-colors:outline text-gray-400" },
      { "name": "gray",    "wrapper": "inline-flex items-center gap-x-1.5 rounded-md px-1.5 py-0.5 text-sm/5 font-regular sm:text-xs/5 forced-colors:outline text-gray-400" },
      { "name": "orange",  "wrapper": "inline-flex items-center gap-x-1.5 rounded-md px-1.5 py-0.5 text-sm/5 font-regular sm:text-xs/5 forced-colors:outline bg-orange-500/15 text-orange-700 hover:bg-orange-500/25" },
      { "name": "blue",    "wrapper": "inline-flex items-center gap-x-1.5 rounded-md px-1.5 py-0.5 text-sm/5 font-regular sm:text-xs/5 forced-colors:outline bg-blue-500/15 text-blue-700 hover:bg-blue-500/25" },
      { "name": "green",   "wrapper": "inline-flex items-center gap-x-1.5 rounded-md px-1.5 py-0.5 text-sm/5 font-regular sm:text-xs/5 forced-colors:outline bg-green-500/15 text-green-700 hover:bg-green-500/25" },
      { "name": "red",     "wrapper": "inline-flex items-center gap-x-1.5 rounded-md px-1.5 py-0.5 text-sm/5 font-regular sm:text-xs/5 forced-colors:outline bg-red-500/15 text-red-700 hover:bg-red-500/25" },
      { "name": "status_good", "wrapper": "inline-flex items-center gap-1.5 text-sm text-emerald-700 [&::before]:content-[''] [&::before]:size-1.5 [&::before]:rounded-full [&::before]:mr-0.5 [&::before]:bg-emerald-500" },
      { "name": "status_warn", "wrapper": "inline-flex items-center gap-1.5 text-sm text-amber-700 [&::before]:content-[''] [&::before]:size-1.5 [&::before]:rounded-full [&::before]:mr-0.5 [&::before]:bg-amber-400" },
      { "name": "status_bad",  "wrapper": "inline-flex items-center gap-1.5 text-sm text-rose-700 [&::before]:content-[''] [&::before]:size-1.5 [&::before]:rounded-full [&::before]:mr-0.5 [&::before]:bg-rose-500" },
      { "name": "status_na",   "wrapper": "inline-flex items-center gap-1.5 text-sm text-slate-500 [&::before]:content-[''] [&::before]:size-1.5 [&::before]:rounded-full [&::before]:mr-0.5 [&::before]:bg-slate-400" }
    ]
  },
  "multiselect": {
    "options": {
      "activeStyle": 0
    },
    "styles": [
      {
        "name": "default",
        "view": "w-full h-full",
        "mainWrapper": "group relative block w-full h-full",
        "disabled": "opacity-50 pointer-events-none cursor-not-allowed",
        "inputWrapper": "relative flex flex-wrap items-center gap-1 w-full min-h-11 sm:min-h-9 rounded-lg cursor-pointer pl-[calc(theme(spacing[3.5])-1px)] pr-[calc(theme(spacing.7)-1px)] sm:pl-[calc(theme(spacing.3)-1px)] py-[calc(theme(spacing[2.5])-1px)] sm:py-[calc(theme(spacing[1.5])-1px)] border border-zinc-950/10 hover:border-zinc-950/20 dark:border-white/10 dark:hover:border-white/20 bg-white dark:bg-white/5 text-base/6 sm:text-sm/6 text-zinc-950 dark:text-white focus-within:ring-2 focus-within:ring-blue-500 focus-within:ring-inset transition-colors duration-150 ease-in-out",
        "caretWrapper": "pointer-events-none absolute inset-y-0 right-0 flex items-center pr-2",
        "caretIcon": "size-5 sm:size-4 stroke-zinc-500 dark:stroke-zinc-400",
        "input": "block w-full appearance-none rounded-md focus:outline-none px-[calc(theme(spacing[3.5])-1px)] py-[calc(theme(spacing[2.5])-1px)] sm:px-[calc(theme(spacing.3)-1px)] sm:py-[calc(theme(spacing[1.5])-1px)] text-base/6 sm:text-sm/6 border border-zinc-950/10 hover:border-zinc-950/20 dark:border-white/10 bg-white text-zinc-950 placeholder:text-zinc-500 dark:bg-white/5 dark:text-white focus:ring-2 focus:ring-blue-500 focus:ring-inset",
        "statusWrapper": "flex items-center text-base/6 sm:text-sm/6 text-zinc-700 dark:text-zinc-300",
        "singleValue": "truncate text-base/6 sm:text-sm/6 text-zinc-950 dark:text-white",
        "singlePlaceholder": "truncate text-base/6 sm:text-sm/6 text-zinc-500 dark:text-zinc-400",
        "singleClearWrapper": "absolute inset-y-0 right-6 flex items-center cursor-pointer text-zinc-500 hover:text-red-600",
        "tokenWrapper": "inline-flex items-center gap-x-1 rounded-md px-1.5 py-0.5 text-sm/5 sm:text-xs/5 font-medium bg-zinc-600/10 text-zinc-700 hover:bg-zinc-600/20 dark:bg-white/5 dark:text-zinc-300 dark:hover:bg-white/10 transition-colors duration-150 ease-in-out whitespace-nowrap",
        "removeIcon": "inline-flex items-center self-center cursor-pointer text-zinc-500 hover:text-red-600",
        "removeIconName": "XMark",
        "removeIconClass": "size-3.5 sm:size-3",
        "menuWrapper": "isolate min-w-[var(--button-width,8rem)] p-1 rounded-xl bg-white/95 backdrop-blur-xl dark:bg-zinc-800/95 shadow-lg ring-1 ring-zinc-950/10 dark:ring-inset dark:ring-white/10",
        "alwaysOpenMenuWrapper": "w-full p-1 rounded-xl z-20 bg-white dark:bg-zinc-800 ring-1 ring-zinc-950/10 dark:ring-inset dark:ring-white/10",
        "tabularMenuWrapper": "flex flex-row flex-wrap gap-1.5 p-1.5 w-full rounded-xl z-20 bg-white dark:bg-zinc-800 ring-1 ring-zinc-950/10 dark:ring-inset dark:ring-white/10",
        "optionsWrapper": "mt-1 max-h-[300px] overflow-auto scrollbar-sm",
        "menuItem": "flex items-center gap-2 rounded-md cursor-pointer outline-none pl-2 pr-3.5 py-2.5 sm:pl-1.5 sm:pr-3 sm:py-1.5 text-base/6 sm:text-sm/6 text-zinc-950 dark:text-white hover:bg-blue-500 hover:text-white transition-colors duration-100 ease-in-out",
        "smartMenuWrapper": "flex flex-wrap gap-1",
        "smartMenuItem": "inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-medium cursor-pointer bg-blue-500/10 text-blue-700 hover:bg-blue-500/20 dark:bg-blue-500/15 dark:text-blue-300 dark:hover:bg-blue-500/25 transition-colors duration-150 ease-in-out",
        "error": "p-1 text-xs text-red-700 dark:text-red-400 font-medium",
        "selectedValueIconName": "CircleCheck",
        "selectedValueIcon": "size-4 text-blue-600 dark:text-blue-400"
      }
    ]
  },
  "table": {
    "options": {
      "activeStyle": 0
    },
    "styles": [
      {
        "name": "default",
        "tableContainer": "flex flex-col overflow-x-auto min-h-[40px] max-h-[calc(78vh_-_10px)] overflow-y-auto",
        "tableContainerNoPagination": "",

        "headerContainer": "sticky top-0 grid",
        "headerLeftGutter": "flex justify-between sticky left-0 z-[1]",
        "headerWrapper": "flex justify-between",
        "headerCellContainer": "w-full px-4 py-2.5 content-center text-xs font-medium tracking-wide uppercase text-[#191919]/50 border-b border-[#191919]/10",
        "headerCellContainerBgSelected": "bg-[#191919]/5 text-[#191919]",
        "headerCellContainerBg": "bg-[#fdfbf5] text-[#191919]/50",
        "colResizer": "z-5 -ml-2 w-[1px] hover:w-[2px] bg-[#191919]/10 hover:bg-[#191919]/30",

        "wrapText": "whitespace-pre-wrap",
        "cell": "relative flex items-center min-h-[40px] border-b border-[#191919]/5",
        "cellInner": "w-full min-h-full flex flex-wrap items-center truncate py-2 px-4 font-normal text-sm leading-5 text-[#191919]/80",
        "cellBgOdd": "bg-transparent hover:bg-[#191919]/[0.03]",
        "cellBgEven": "bg-transparent hover:bg-[#191919]/[0.03]",
        "cellBg": "bg-transparent hover:bg-[#191919]/[0.03]",
        "cellBgSelected": "bg-[#191919]/[0.03] hover:bg-[#191919]/[0.05]",
        "totalCell": "hover:bg-[#191919]/[0.03]",
        "cellEditableTextBox": "absolute border border-[#191919]/15 focus:outline-none min-w-[180px] min-h-[50px] z-[10] whitespace-pre-wrap bg-[#fdfbf5]",
        "cellFrozenCol": "",
        "cellInvalid": "bg-red-50 hover:bg-red-100",
        "gutterCellWrapper": "flex text-xs items-center justify-center cursor-pointer sticky left-0 z-[1]",
        "gutterCellWrapperNotSelected": "bg-[#fdfbf5] text-[#191919]/50",
        "gutterCellWrapperSelected": "bg-[#191919]/5 text-[#191919]",

        "paginationInfoContainer": "",
        "paginationPagesInfo": "font-medium text-xs uppercase text-[#191919]/50 tracking-wide leading-5",
        "paginationRowsInfo": "text-xs text-[#191919]/40",
        "paginationContainer": "w-full p-3 flex items-center justify-between",
        "paginationControlsContainer": "flex flex-row items-center overflow-hidden gap-0.5",
        "pageRangeItem": "cursor-pointer px-3 py-1 text-xs text-[#191919]/60 hover:bg-[#191919]/5 font-medium rounded tracking-wide uppercase leading-5",
        "pageRangeItemInactive": "",
        "pageRangeItemActive": "bg-[#191919]/5 text-[#191919]",

        "totalRow": "bg-[#191919]/5 sticky bottom-0 z-[3]",
        "stripedRow": "even:bg-[#191919]/[0.02]",

        "openOutContainer": "w-[330px] overflow-auto scrollbar-sm flex flex-col gap-3 p-4 bg-[#fdfbf5] h-full float-right",
        "openOutContainerWrapper": "fixed inset-0 right-0 h-full w-full z-[100]",
        "openOutHeader": "font-medium text-[#191919]/60",
        "openOutCloseIconContainer": "w-full flex justify-end",
        "openOutCloseIconWrapper": "w-fit h-fit p-2 text-[#191919]/60 border border-[#191919]/10 rounded-full cursor-pointer",
        "openOutCloseIcon": "XMark",
        "openOutContainerWrapperBgColor": "#00000066",
        "openOutIconWrapper": "px-2 cursor-pointer bg-transparent text-[#191919]/40 hover:text-[#191919]/60",

        "headerCellWrapper": "relative w-full",
        "headerCellBtn": "group inline-flex items-center w-full justify-between gap-x-1.5 rounded-md cursor-pointer",
        "headerCellLabel": "truncate select-none",
        "headerCellBtnActive": "bg-[#191919]/10",
        "headerCellFnIconClass": "text-[#191919]/30",
        "headerCellCountIcon": "TallyMark",
        "headerCellListIcon": "LeftToRightListBullet",
        "headerCellSumIcon": "Sum",
        "headerCellAvgIcon": "Avg",
        "headerCellGroupIcon": "Group",
        "headerCellSortAscIcon": "SortAsc",
        "headerCellSortDescIcon": "SortDesc",
        "headerCellMenuIcon": "ArrowDown",
        "headerCellMenuIconClass": "text-[#191919]/30 group-hover:text-[#191919]/60 transition ease-in-out duration-200 print:hidden",
        "headerCellIconWrapper": "flex items-center",
        "headerCellMenu": "py-0.5 flex flex-col gap-0.5 items-center px-1 text-xs text-[#191919]/60 font-regular max-h-[500px] min-w-[180px] z-[10] overflow-auto scrollbar-sm bg-[#fdfbf5] divide-y divide-[#191919]/5 rounded-md shadow-lg ring-1 ring-[#191919]/10",
        "headerCellControlWrapper": "w-full group px-2 py-1 flex justify-between items-center rounded-md hover:bg-[#191919]/5",
        "headerCellControlLabel": "w-fit font-regular text-[#191919]/50 cursor-default",
        "headerCellControl": "p-0.5 w-full rounded-md bg-transparent group-hover:bg-[#191919]/[0.03] cursor-pointer"
      }
    ]
  },
  "tabs": {
    "options": {
      "activeStyle": 0
    },
    "styles": [
      {
        "tabGroup": "flex flex-col-reverse",
        "tablist": "flex gap-4",
        "tab": "\n    py-1 px-3 font-semibold text-slate-600 focus:outline-none border-b-2 border-white text-xs hover:text-slate-900\n    aria-selected:border-blue-500 aria-selected:bg-white/10 hover:bg-white/5 aria-selected:hover:bg-white/10 focus-visible:outline-1 focus-visible:outline-white\n  ",
        "tabpanels": "w-full h-screen max-h-screen overflow-y-auto scrollbar-sm",
        "tabpanel": "rounded-xl bg-white/5"
      },
      {
        "tabGroup": "flex flex-row divide-x divide-slate-300",
        "tablist": "flex flex-col gap-1 pt-12",
        "tab": "\n    p-3 font-semibold text-slate-600 focus:outline-none border-b-2 border-white text-xs hover:text-slate-900\n    aria-selected:bg-blue-600 aria-selected:text-white hover:bg-white/5 focus-visible:outline-1 focus-visible:outline-white cursor-pointer\n  ",
        "tabpanels": "w-full h-screen max-h-screen overflow-y-auto scrollbar-sm",
        "tabpanel": "rounded-xl bg-white/5 divide-y divide-slate-300",
        "tabTitle": "p-2 text-lg"
      },
      {
        "name": "panel",
        "tabGroup": "flex flex-col-reverse",
        "tablist": "flex border-b",
        "tab": "mx-1 text-sm p-2 cursor-pointer text-slate-400 aria-selected:text-slate-600 aria-selected:font-medium aria-selected:border-b aria-selected:border-slate-600 focus:outline-none",
        "tabpanels": "w-full",
        "tabpanel": ""
      }
    ]
  },
  "lexical": {
    options: { activeStyle: 0 },
    styles: [{
      name: "default",

      // Top-level editor styles
      editorScroller: "min-h-[150px] border-0 flex relative outline-0 z-0 resize-y",
      viewScroller: "border-0 flex relative outline-0 z-0 resize-none",
      editorContainer: "relative block min-h-[50px]",
      editorShell: "font-['Proxima_Nova'] font-[400] text-[1rem] text-slate-700 leading-[22.4px]",
      card: 'overflow-hidden p-[12px] shadow-[0px_0px_6px_0px_rgba(0,0,0,0.02),0px_2px_4px_0px_rgba(0,0,0,0.08)]',
      paragraph: "-ml-8 pl-8 relative",
      contentEditable: 'border-none relative [tab-size:1] outline-none outline-0',
      quote: "m-0 mb-2 font-['Oswald'] text-[30px] leading-[36px] text-[#2D3E4C] border-l-4 border-[#37576B] pl-4 pb-[12px]",

      // Headings (flat)
      heading_h1: "font-semibold text-3xl scroll-mt-36 font-display",
      heading_h2: "font-medium text-xl scroll-mt-36 font-display",
      heading_h3: "font-medium text-lg scroll-mt-36 font-display",
      heading_h4: "font-medium scroll-mt-36 font-display",
      heading_h5: "scroll-mt-36 font-display",
      heading_h6: "scroll-mt-36 font-display",

      // Text formatting (flat)
      text_bold: "font-[700]",
      text_code: "bg-gray-200 px-1 py-0.5 font-mono text-[94%]",
      text_italic: "italic",
      text_strikethrough: "line-through",
      text_subscript: "align-sub text-[0.8em]",
      text_superscript: "align-super text-[0.8em]",
      text_underline: "underline",
      text_underlineStrikethrough: "underline line-through",

      // Block cursor
      blockCursor: `block pointer-events-none absolute content-[''] after:absolute after:-top-[2px] after:w-[20px] after:border-t-[1px_solid_black]`,
      characterLimit: "inline !bg-[#ffbbbb]",
      layoutContainer: 'grid gap-[10px]',
      layoutItem: "px-2 py-4 min-w-0 max-w-full",
      layoutItemEditable: "border border-dashed border-slate-300 rounded-lg",

      // Code block
      code: `bg-[rgb(240,_242,_245)] font-[Menlo,_Consolas,_Monaco,_monospace] block pl-[52px] pr-[8px] py-[8px] leading-[1.53] text-[13px] m-0 mt-[8px] mb-[8px] [tab-size:2] relative after:content-[attr(data-gutter)] after:absolute after:bg-[#eee] after:left-[0] after:top-[0] after:border-r-[1px_solid_#ccc] after:p-[8px] after:text-[#777] after:whitespace-pre-wrap after:text-right after:min-w-[25px]`,

      // Code highlight (flat)
      codeHighlight_atrule: "text-[#07a]",
      codeHighlight_attr: "text-[#07a]",
      codeHighlight_boolean: "text-[#905]",
      codeHighlight_builtin: "text-[#690]",
      codeHighlight_cdata: "text-[slategray]",
      codeHighlight_char: "text-[#690]",
      codeHighlight_class: "text-[#dd4a68]",
      codeHighlight_className: "text-[#dd4a68]",
      codeHighlight_comment: "text-[slategray]",
      codeHighlight_constant: "text-[#905]",
      codeHighlight_deleted: "text-[#905]",
      codeHighlight_doctype: "text-[slategray]",
      codeHighlight_entity: "text-[#9a6e3a]",
      codeHighlight_function: "text-[#dd4a68]",
      codeHighlight_important: "text-[#e90]",
      codeHighlight_inserted: "text-[#690]",
      codeHighlight_keyword: "text-[#07a]",
      codeHighlight_namespace: "text-[#e90]",
      codeHighlight_number: "text-[#905]",
      codeHighlight_operator: "text-[#9a6e3a]",
      codeHighlight_prolog: "text-[slategray]",
      codeHighlight_property: "text-[#905]",
      codeHighlight_punctuation: "text-[#999]",
      codeHighlight_regex: "text-[#e90]",
      codeHighlight_selector: "text-[#690]",
      codeHighlight_string: "text-[#690]",
      codeHighlight_symbol: "text-[#905]",
      codeHighlight_tag: "text-[#905]",
      codeHighlight_url: "text-[#9a6e3a]",
      codeHighlight_variable: "text-[#e90]",

      // Embed block (flat)
      embedBlock_base: "select-none",
      embedBlock_focus: "outline-[2px_solid_rgb(60,_132,_244)]",

      hashtag: "bg-[rgba(88,_144,_255,_0.15)] border-b-[1px_solid_rgba(88,_144,_255,_0.3)]",
      image: "editor-image",
      indent: "PlaygroundEditorTheme__indent",
      inlineImage: "inline-editor-image",
      link: "text-[rgb(33,111,219)] no-underline inline-block hover:underline hover:cursor-pointer",

      // List (flat)
      list_listitem: "mx-[32px]",
      list_listitemChecked: "PlaygroundEditorTheme__listItemChecked",
      list_listitemUnchecked: "PlaygroundEditorTheme__listItemUnchecked",
      list_nested_listitem: "list-none before:hidden after:hidden",
      list_olDepth_0: "list-outside list-decimal m-0 p-0",
      list_olDepth_1: "m-0 p-0 list-outside list-alpha",
      list_olDepth_2: "m-0 p-0 list-outside list-lower-alpha",
      list_olDepth_3: "m-0 p-0 list-outside list-upper-roman",
      list_olDepth_4: "m-0 p-0 list-outside list-lower-roman",
      list_ul: "m-0 p-0 list-outside list-disc",

      // Token (flat)
      token_comment: "text-slate-500",
      token_punctuation: "text-gray-400",
      token_property: "text-[#905]",
      token_selector: "text-[#690]",
      token_operator: "text-[#9a6e3a]",
      token_attr: "text-[#07a]",
      token_variable: "text-[#e90]",
      token_function: "text-[#dd4a68]",

      ltr: "text-left",

      // Mark (flat)
      mark_base: "bg-[rgba(255, 212, 0, 0.14)] border-b-2 border-[rgba(255, 212, 0, 0.3)] pb-0.5",
      mark_selected: "bg-[rgba(255, 212, 0, 0.5)] border-b-2 border-[rgba(255, 212, 0, 1)]",

      // Mark overlap (flat)
      markOverlap_base: "bg-[rgba(255,212,0,0.3)] border-b-2 border-b-[rgba(255,212,0,0.7)]",
      markOverlap_selected: "bg-[rgba(255,212,0,0.7)] border-b-2 border-b-[rgba(255,212,0,0.7)]",

      rtl: "text-right",
      tableScrollableWrapper: "PlaygroundEditorTheme__tableScrollableWrapper overflow-x-auto max-w-full my-7",
      table: "border-collapse border-spacing-0 table-fixed w-full",
      tableAddColumns: "relative top-0 w-[20px] bg-gray-200 h-full right-0 animate-[table-controls_0.2s_ease] border-0 cursor-pointer hover:bg-[#c9dbf0] after:content-[''] after:absolute after:top-0 after:left-0 after:w-full after:h-full after:bg-[url(/images/icons/plus.svg)] after:bg-center after:bg-no-repeat after:bg-contain after:opacity-40",
      tableAddRows: "absolute bottom-[-25px] w-[calc(100%-25px)] bg-gray-200 h-[20px] left-0 animate-[table-controls_0.2s_ease] border-0 cursor-pointer hover:bg-[#c9dbf0] after:content-[''] after:absolute after:top-0 after:left-0 after:w-full after:h-full after:bg-[url(/images/icons/plus.svg)] after:bg-center after:bg-no-repeat after:bg-contain after:opacity-40",
      tableCell: "border border-gray-400 min-w-[75px] align-top text-left px-2 py-[6px] relative cursor-default outline-none",
      tableCellActionButton: "bg-gray-200 block border-0 rounded-full w-5 h-5 text-gray-900 cursor-pointer hover:bg-gray-300",
      tableCellActionButtonContainer: "block absolute right-1 top-1.5 z-40 w-5 h-5",
      tableCellEditing: "shadow-[0_0_5px_rgba(0,0,0,0.4)] rounded-[3px]",
      tableCellHeader: "bg-[#f2f3f5] text-left",
      tableCellPrimarySelected: "border-2 border-[rgb(60,132,244)] absolute h-[calc(100%-2px)] w-[calc(100%-2px)] left-[-1px] top-[-1px] z-2",
      tableCellResizer: "absolute right-[-4px] h-full w-[8px] cursor-ew-resize z-10 top-0",
      tableCellSelected: "bg-[#c9dbf0]",
      tableCellSortedIndicator: "block opacity-50 absolute bottom-0 left-0 w-full h-[4px] bg-[#999]",
      tableResizeRuler: "block absolute w-[1px] bg-[rgb(60,132,244)] h-full top-0",
      tableSelected: "outline outline-2 outline-[rgb(60,132,244)]",
      charLimit: "inline bg-[#ffbbbb] !important",

      // Editor section styles
      editorEditTreeView: "rounded-none",
      editorViewContainer: "relative block",
      editorViewTreeView: "rounded-none",
      editorPlanText: "rounded-t-[10px]",
      testRecorderOutput: "my-5 mx-auto w-full",
      treeViewOutput: "block bg-gray-900 text-white p-0 text-xs my-[1px] mx-auto mb-[10px] relative overflow-hidden rounded-lg",

      // Editor dev button (flat)
      editorDevButton_base: "relative block w-10 h-10 text-xs rounded-[20px] border-none cursor-pointer outline-none shadow-[0px_1px_10px_rgba(0,0,0,0.3)] bg-gray-700 hover:bg-gray-600 after:content-[''] after:absolute after:top-[10px] after:right-[10px] after:bottom-[10px] after:left-[10px] after:block after:bg-contain after:filter invert",
      editorDevButton_active: "bg-red-600",

      testRecorderToolbar: "flex",

      // Test recorder button (flat)
      testRecorderButton_base: "relative block w-8 h-8 text-xs p-[6px] rounded-md border-none cursor-pointer outline-none shadow-md bg-gray-800 transition-shadow duration-75 ease-out after:content-[''] after:absolute after:top-2 after:right-2 after:bottom-2 after:left-2 after:block after:bg-contain after:filter-invert",
      testRecorderButton_active: "shadow-lg",

      componentPickerMenu: "w-[200px]",
      mentionsMenu: "w-[250px]",
      autoEmbedMenu: "w-[150px]",
      emojiMenu: "w-[200px]",

      // Icons (flat)
      icon_plus: "bg-[url(/images/icons/plus.svg)]",
      icon_caretRight: "bg-[url(/images/icons/caret-right-fill.svg)]",
      icon_columns: "bg-[url(/images/icons/3-columns.svg)]",
      icon_dropdownMore: "bg-[url(/images/icons/dropdown-more.svg)]",
      icon_fontColor: "bg-[url(/images/icons/font-color.svg)]",
      icon_fontFamily: "bg-[url(/images/icons/font-family.svg)]",
      icon_bgColor: "bg-[url(/images/icons/bg-color.svg)]",
      icon_table: "bg-[#6c757d] bg-[url(/images/icons/table.svg)] mask-[url(/images/icons/table.svg)] mask-no-repeat mask-size-contain",
      icon_paragraph: "bg-[url(/images/icons/text-paragraph.svg)]",
      icon_h1: "bg-[url(/images/icons/type-h1.svg)]",
      icon_h2: "bg-[url(/images/icons/type-h2.svg)]",
      icon_h3: "bg-[url(/images/icons/type-h3.svg)]",
      icon_h4: "bg-[url(/images/icons/type-h4.svg)]",
      icon_h5: "bg-[url(/images/icons/type-h5.svg)]",
      icon_h6: "bg-[url(/images/icons/type-h6.svg)]",
      icon_bulletList: "bg-[url(/images/icons/list-ul.svg)]",
      icon_bullet: "bg-[url(/images/icons/list-ul.svg)]",
      icon_checkList: "bg-[url(/images/icons/square-check.svg)]",
      icon_check: "bg-[url(/images/icons/square-check.svg)]",
      icon_numberedList: "bg-[url(/images/icons/list-ol.svg)]",
      icon_number: "bg-[url(/images/icons/list-ol.svg)]",
      icon_quote: "bg-[url(/images/icons/chat-square-quote.svg)]",
      icon_code: "bg-[url(/images/icons/code.svg)]",
      icon_strikethrough: "bg-[url(/images/icons/type-strikethrough.svg)]",
      icon_subscript: "bg-[url(/images/icons/type-subscript.svg)]",
      icon_superscript: "bg-[url(/images/icons/type-superscript.svg)]",
      icon_palette: "bg-[url(/images/icons/palette.svg)]",
      icon_bucket: "bg-[url(/images/icons/paint-bucket.svg)]",
      icon_bold: "bg-[url(/images/icons/type-bold.svg)]",
      icon_italic: "bg-[url(/images/icons/type-italic.svg)]",
      icon_clear: "bg-[url(/images/icons/trash.svg)]",
      icon_underline: "bg-[url(/images/icons/type-underline.svg)]",
      icon_link: "bg-[url(/images/icons/link.svg)]",
      icon_horizontalRule: "bg-[url(/images/icons/horizontal-rule.svg)]",
      icon_centerAlign: "bg-[url(/images/icons/text-center.svg)]",
      icon_rightAlign: "bg-[url(/images/icons/text-right.svg)]",
      icon_justifyAlign: "bg-[url(/images/icons/justify.svg)]",
      icon_indent: "bg-[url(/images/icons/indent.svg)]",
      icon_markdown: "bg-[url(/images/icons/markdown.svg)]",
      icon_outdent: "bg-[url(/images/icons/outdent.svg)]",
      icon_undo: "bg-[url(/images/icons/arrow-counterclockwise.svg)]",
      icon_redo: "bg-[url(/images/icons/arrow-clockwise.svg)]",
      icon_sticky: "bg-[url(/images/icons/sticky.svg)]",
      icon_mic: "bg-[url(/images/icons/mic.svg)]",
      icon_import: "bg-[url(/images/icons/upload.svg)]",
      icon_export: "bg-[url(/images/icons/download.svg)]",
      icon_diagram2: "bg-[url(/images/icons/diagram-2.svg)]",
      icon_user: "bg-[url(/images/icons/user.svg)]",
      icon_equation: "bg-[url(/images/icons/plus-slash-minus.svg)]",
      icon_gif: "bg-[url(/images/icons/filetype-gif.svg)]",
      icon_copy: "bg-[url(/images/icons/copy.svg)]",
      icon_success: "bg-[url(/images/icons/success.svg)]",
      icon_prettier: "bg-[url(/images/icons/prettier.svg)]",
      icon_prettierError: "bg-[url(/images/icons/prettier-error.svg)]",
      icon_image: "bg-[url(/images/icons/file-image.svg)]",
      icon_close: "bg-[url(/images/icons/close.svg)]",
      icon_figma: "bg-[url(/images/icons/figma.svg)]",
      icon_poll: "bg-[url(/images/icons/card-checklist.svg)]",
      icon_tweet: "bg-[url(/images/icons/tweet.svg)]",
      icon_youtube: "bg-[url(/images/icons/youtube.svg)]",
      icon_leftAlign: "bg-[url(/images/icons/text-left.svg)]",

      iconChevronDown: "bg-transparent bg-contain inline-block h-[8px] w-[8px] bg-[url(/images/icons/chevron-down.svg)]",

      // Switch (flat)
      switch_base: "block text-gray-700 my-[5px] bg-gray-200 bg-opacity-70 py-[5px] px-[10px] rounded-lg",
      switch_richTextSwitch: "absolute right-0",
      switch_characterCountSwitch: "absolute right-[130px]",
      switch_label: "mr-1 line-height-[24px] w-[100px] text-[14px] inline-block align-middle",
      switch_button: "bg-[rgb(206,208,212)] h-[24px] box-border rounded-[12px] w-[44px] inline-block align-middle relative outline-none cursor-pointer transition-colors duration-[100ms] border-[2px] border-transparent focus-visible:border-blue-500",
      switch_buttonSpan: "absolute top-0 left-0 block w-[20px] h-[20px] rounded-[12px] bg-white transition-transform duration-[200ms]",
      switch_buttonChecked: "bg-[rgb(24,119,242)]",
      switch_buttonCheckedSpan: "translate-x-[20px]",

      // Link editor (flat)
      linkEditor_base: "flex absolute top-0 left-0 z-10 max-w-[400px] w-full opacity-0 bg-white shadow-lg rounded-b-lg transition-opacity duration-500 will-change-transform",
      linkEditor_button_active: "bg-[rgb(223,232,250)]",
      linkEditor_button_base: "w-[20px] h-[20px] inline-block p-[6px] rounded-lg cursor-pointer mx-[2px]",
      linkEditor_button_hovered: "w-[20px] h-[20px] inline-block bg-gray-200",
      linkEditor_button_i: "bg-contain inline-block h-[20px] w-[20px] align-middle",
      linkEditor_linkInput_base: "block w-[calc(100%-75px)] box-border m-3 p-2 rounded-[15px] bg-[#eee] text-[15px] text-[rgb(5,5,5)] border-0 outline-0 relative font-inherit",
      linkEditor_linkInput_a: "text-[rgb(33,111,219)] underline whitespace-nowrap overflow-hidden mr-[30px] overflow-ellipsis hover:underline",
      linkEditor_linkView_base: "block w-[calc(100%-24px)] m-2 p-2 rounded-[15px] text-[15px] text-[rgb(5,5,5)] border-0 outline-0 relative font-inherit",
      linkEditor_linkView_a: "block break-words w-[calc(100%-33px)]",
      linkEditor_div_linkEdit: "bg-[url(/images/icons/pencil-fill.svg)] bg-[length:16px] bg-center bg-no-repeat w-[35px] align-middle absolute right-[30px] top-0 bottom-0 cursor-pointer",
      linkEditor_div_linkTrash: "bg-[url(/images/icons/trash.svg)] bg-[length:16px] bg-center bg-no-repeat w-[35px] align-middle absolute right-0 top-0 bottom-0 cursor-pointer",
      linkEditor_div_linkCancel: "bg-[url(/images/icons/close.svg)] bg-[length:16px] bg-center bg-no-repeat w-[35px] align-middle absolute right-0 top-0 bottom-0 cursor-pointer mr-[28px]",
      linkEditor_div_linkConfirm: "bg-[url(/images/icons/success-alt.svg)] bg-[length:16px] bg-center bg-no-repeat w-[35px] align-middle absolute right-0 top-0 bottom-0 cursor-pointer mr-[2px]",
      linkEditor_fontSizeWrapper: "flex mx-[4px]",
      linkEditor_fontFamilyWrapper: "flex mx-[4px]",
      linkEditor_select: "p-[6px] border-0 bg-[rgba(0,0,0,0.075)] rounded-[4px]",
      linkEditor_buttonHovered: "w-5 h-5 inline-block bg-gray-200",
      linkEditor_icon: "bg-contain inline-block h-5 w-5 align-middle",

      // Mention (flat)
      mention_focus: "shadow-[0_0_0_2px_rgb(180,213,255)] outline-none",

      // Block controls (flat)
      blockControls_base: "absolute right-2 top-4 w-8 h-8 box-border shadow-md z-10 rounded-lg border border-gray-300 overflow-hidden",
      blockControls_button_base: "border border-white bg-white block transition-colors duration-100 ease-in cursor-pointer outline-none rounded-lg p-1 hover:bg-gray-200",
      blockControls_button_focusVisible: "focus-visible:border-blue-500",
      blockControls_span_base: "block w-[18px] h-[18px] m-[2px] bg-contain",
      blockControls_span_paragraph: "bg-[url(/images/icons/text-paragraph.svg)]",
      blockControls_span_h1: "bg-[url(/images/icons/type-h1.svg)]",
      blockControls_span_h2: "bg-[url(/images/icons/type-h2.svg)]",
      blockControls_span_quote: "bg-[url(/images/icons/chat-square-quote.svg)]",
      blockControls_span_ul: "bg-[url(/images/icons/list-ul.svg)]",
      blockControls_span_ol: "bg-[url(/images/icons/list-ol.svg)]",
      blockControls_span_code: "bg-[url(/images/icons/code.svg)]",

      // Characters limit (flat)
      charactersLimit_base: "text-gray-400 text-xs text-right block absolute left-3 bottom-1",
      charactersLimit_exceeded: "text-red-500",

      // Dropdown (flat)
      dropdown_base: "z-10 block fixed shadow-lg rounded-[8px] min-h-[40px] bg-white",
      dropdown_item_base: "m-0 mx-2 p-2 text-[#050505] cursor-pointer leading-4 text-[15px] flex items-center flex-row flex-shrink-0 justify-between bg-white rounded-lg border-0 max-w-[250px] min-w-[100px] hover:bg-gray-200",
      dropdown_item_fontSizeItem: "min-w-unset",
      dropdown_item_fontSizeText: "min-w-unset",
      dropdown_item_active: "flex w-5 h-5 bg-contain",
      dropdown_item_firstChild: "mt-2",
      dropdown_item_lastChild: "mb-2",
      dropdown_item_text: "flex leading-5 flex-grow min-w-[150px]",
      dropdown_item_icon: "flex w-5 h-5 select-none mr-3 leading-4 bg-contain bg-center bg-no-repeat",
      dropdown_divider: "w-auto bg-gray-200 my-1 h-[1px] mx-2",

      switchbase: "block text-gray-700 my-1 bg-[rgba(238,_238,_238,_0.7)] p-1 px-[10px] rounded-lg",
      switchlabel: "mr-1 leading-6 w-[100px] text-sm inline-block align-middle",
      switchbutton: "bg-gray-300 h-[24px] box-border rounded-full w-[44px] inline-block align-middle relative outline-none cursor-pointer transition-colors duration-100 border-2 border-transparent",
      switchbuttonFocus: "focus-visible:border-blue-500",
      switchbuttonSpan: "absolute top-0 left-0 block w-[20px] h-[20px] rounded-full bg-white transition-transform duration-200",
      switchbuttonChecked: "bg-blue-600",
      switchbuttonCheckedSpan: "translate-x-[20px]",

      // Editor (flat)
      editor_base: "flex-auto relative resize-y z-negative",
      editor_image_base: "inline-block relative cursor-default select-none",
      editor_image_img_base: "max-w-full cursor-default",
      editor_image_img_focused: "outline outline-2 outline-blue-600",
      editor_image_img_draggable_base: "cursor-grab",
      editor_image_img_draggable_active: "cursor-grabbing",
      editor_image_captionContainer: "block absolute bottom-1 left-0 right-0 p-0 m-0 border-t border-white bg-opacity-90 bg-white min-w-[100px] text-black overflow-hidden",
      editor_image_captionButton: "block absolute bottom-5 left-0 right-0 w-[30%] mx-auto p-2 border border-white/30 rounded bg-black bg-opacity-50 min-w-[100px] text-white cursor-pointer select-none hover:bg-blue-500",
      editor_image_resizer_base: "block w-[7px] h-[7px] absolute bg-blue-600 border border-white",
      editor_image_resizer_n: "z-[10] top-[-6px] left-[48%] cursor-n-resize",
      editor_image_resizer_ne: "z-[10] top-[-6px] right-[-6px] cursor-ne-resize",
      editor_image_resizer_e: "z-[10] bottom-[48%] right-[-6px] cursor-e-resize",
      editor_image_resizer_se: "z-[10] bottom-[-2px] right-[-6px] cursor-se-resize",
      editor_image_resizer_s: "z-[10] bottom-[-2px] left-[48%] cursor-s-resize",
      editor_image_resizer_sw: "z-[10] bottom-[-2px] left-[-6px] cursor-sw-resize",
      editor_image_resizer_w: "z-[10] bottom-[48%] left-[-6px] cursor-w-resize",
      editor_image_resizer_nw: "z-[10] top-[-6px] left-[-6px] cursor-nw-resize",
      editor_inlineImage_base: "inline-block relative z-10 cursor-default select-none",
      editor_inlineImage_img_base: "cursor-default",
      editor_inlineImage_img_focused: "outline outline-2 outline-blue-600",
      editor_inlineImage_img_draggable_base: "cursor-grab",
      editor_inlineImage_img_draggable_active: "cursor-grabbing",
      editor_inlineImage_captionContainer: "block bg-gray-200 min-w-full text-black overflow-hidden",
      editor_inlineImage_editButton_base: "block absolute top-3 right-3 py-[6px] px-[8px] border border-white/30 rounded-md bg-black/50 min-w-[60px] text-white cursor-pointer select-none hover:bg-blue-500",
      editor_inlineImage_editButton_hide: "hidden",
      editor_inlineImage_position_full: "my-4",
      editor_inlineImage_position_left: "float-left w-fit mx-1 mb-0",
      editor_inlineImage_position_right: "float-right w-fit mb-0 mx-1",
      editor_inlineImage_resizer_base: "block w-[7px] h-[7px] absolute bg-blue-600 border border-white",
      editor_inlineImage_resizer_n: "top-[-6px] left-[48%] cursor-n-resize",
      editor_inlineImage_resizer_ne: "top-[-6px] right-[-6px] cursor-ne-resize",
      editor_inlineImage_resizer_e: "bottom-[48%] right-[-6px] cursor-e-resize",
      editor_inlineImage_resizer_se: "bottom-[-2px] right-[-6px] cursor-se-resize",
      editor_inlineImage_resizer_s: "bottom-[-2px] left-[48%] cursor-s-resize",
      editor_inlineImage_resizer_sw: "bottom-[-2px] left-[-6px] cursor-sw-resize",
      editor_inlineImage_resizer_w: "bottom-[48%] left-[-6px] cursor-w-resize",
      editor_inlineImage_resizer_nw: "top-[-6px] left-[-6px] cursor-nw-resize",

      keyword: "text-[#f1765e] font-bold",

      // Table disable cell (flat)
      tableDisableCell_disableSelection_base: "",
      tableDisableCell_disableSelection_selectedSpan: "bg-transparent",
      tableDisableCell_disableSelection_selectedBr: "bg-transparent",

      cellActionButtonContainer: "absolute top-0 left-0 will-change-transform",
      cellActionButton: "bg-none flex justify-center items-center border-0 relative rounded-[15px] text-[#222] inline-block cursor-pointer",

      // Action button (flat)
      actionButton_base: "bg-[#eee] border-0 px-3 py-2 relative ml-[5px] rounded-[15px] text-[#222] inline-block cursor-pointer hover:bg-[#ddd] hover:text-black",
      actionButton_disabled: "bg-gray-200 cursor-not-allowed opacity-60",

      // Typeahead popover (flat)
      typeaheadPopover_base: "bg-white shadow-[0_5px_10px_rgba(0,0,0,0.3)] rounded-[8px] mt-[25px]",
      typeaheadPopover_ul_base: "p-0 list-none m-0 rounded-[8px] max-h-[200px] overflow-y-scroll scrollbar-none",
      typeaheadPopover_ul_li_base: "m-0 min-w-[180px] text-[14px] outline-none cursor-pointer rounded-[8px] hover:bg-gray-200",
      typeaheadPopover_ul_li_selected: "bg-gray-200",
      typeaheadPopover_ul_li_item: "p-[8px] text-[#050505] cursor-pointer leading-[16px] text-[15px] flex items-center shrink-0 rounded-[8px] border-0",
      typeaheadPopover_ul_li_active: "flex w-[20px] h-[20px] bg-contain",
      typeaheadPopover_ul_li_firstChild: "rounded-t-[8px]",
      typeaheadPopover_ul_li_lastChild: "rounded-b-[8px]",
      typeaheadPopover_ul_li_hover: "bg-gray-200",
      typeaheadPopover_ul_li_text: "flex items-center leading-[20px] grow min-w-[150px]",
      typeaheadPopover_ul_li_icon: "flex w-[20px] h-[20px] select-none mr-[8px] leading-[16px] bg-contain bg-no-repeat bg-center",
      typeaheadPopover_li: "m-0 mx-2 p-2 text-[#050505] cursor-pointer leading-4 text-[15px] flex items-center flex-row flex-shrink-0 bg-white rounded-lg border-0",

      // Debug timetravel panel (flat)
      debugTimetravelPanel_base: "overflow-hidden p-0 pb-2.5 m-auto flex",
      debugTimetravelPanel_slider: "p-0 flex-[8]",
      debugTimetravelPanel_button: "p-0 border-0 bg-none flex-[1] text-white text-xs hover:underline",

      debugTimetravelButton: "absolute top-2.5 right-3 border-0 p-0 text-xs text-white bg-transparent hover:underline",
      debugTreetypeButton: "absolute top-2.5 right-[85px] border-0 p-0 text-xs text-white bg-transparent hover:underline",
      connecting: "absolute top-2.5 left-2.5 text-[15px] text-gray-400 overflow-hidden text-ellipsis whitespace-nowrap pointer-events-none",

      // Toolbar (flat)
      toolbar_base: "flex flex-wrap h-fit overflow-hidden mb[1px] p-1 rounded-tl-lg rounded-tr-lg sticky top-0 items-center",
      toolbar_toolbarItem_base: "border-0 flex bg-none rounded-lg p-2 cursor-pointer align-middle flex-shrink-0 items-center justify-between hover:bg-gray-200",
      toolbar_toolbarItem_disabled_base: "cursor-not-allowed",
      toolbar_toolbarItem_disabled_icon: "opacity-20",
      toolbar_toolbarItem_disabled_text: "opacity-20",
      toolbar_toolbarItem_disabled_iconFormat: "opacity-60",
      toolbar_toolbarItem_disabled_chevronDown: "opacity-20",
      toolbar_toolbarItem_spaced: "mr-2",
      toolbar_toolbarItem_iconFormat: "flex h-[18px] w-[18px] opacity-60 custom-vertical-align",
      toolbar_toolbarItem_active_base: "bg-[rgba(223,232,250,0.3)]",
      toolbar_toolbarItem_active_i: "opacity-100",
      toolbar_toolbarItem_fontFamilyText: "block max-w-[10rem]",
      toolbar_toolbarItem_text: "flex leading-[20px] custom-vertical-align text-[14px] text-gray-500 truncate overflow-hidden h-[20px] text-left pr-[10px]",
      toolbar_toolbarItem_icon: "flex w-5 h-5 select-none mr-2 leading-4 bg-contain",
      toolbar_codeLanguage: "w-[150px]",
      toolbar_chevronDownIcon: "mt-1 w-4 h-4 flex select-none",
      toolbar_chevronDownIconInside: "w-4 h-4 flex ml-6 mt-2.5 mr-2 pointer-events-none",
      toolbar_divider: "w-[1px] bg-[#eee] mx-[4px] h-[35px]",

      // Sticky note container (flat)
      stickyNoteContainer_base: "absolute z-9 w-[120px] inline-block",
      stickyNoteContainer_dragging: "transition-none",

      // Sticky note (flat)
      stickyNote_base: "relative block cursor-move text-left w-[120px] m-6 p-[20px] border border-[#e8e8e8] font-[Reenie_Beanie] text-[24px] rounded-br-[60px]",
      stickyNote_contentEditable: "min-h-[20px] border-0 resize-none cursor-text text-[24px] caret-black block relative tab-[1] outline-none p-[10px] select-text whitespace-pre-wrap break-words",
      stickyNote_placeholder: "text-[24px] text-gray-500 overflow-hidden absolute truncate top-[30px] left-[20px] w-[120px] select-none whitespace-nowrap inline-block pointer-events-none",
      stickyNote_after: "absolute z-[-1] right-0 bottom-[20px] w-[120px] h-[25px] bg-black/20 shadow-[2px_15px_5px_rgba(0,0,0,0.4)] transform -scale-x-100",
      stickyNote_yellow: "border-t border-[#fdfd86] bg-gradient-to-br from-[#ffff88] to-[#ffffc6]",
      stickyNote_pink: "border-t border-[#e7d1e4] bg-gradient-to-br from-[#f7cbe8] to-[#e7bfe1]",
      stickyNote_div: "cursor-text",
      stickyNote_delete: "absolute top-[8px] right-[10px] text-[10px] border-0 bg-none cursor-pointer opacity-50 hover:font-bold hover:opacity-100",
      stickyNote_color: "absolute top-[8px] right-[25px] border-0 bg-none opacity-50 hover:opacity-100",
      stickyNote_colorIcon: "block w-[12px] h-[12px] bg-contain",

      // Excalidraw button (flat)
      excalidrawButton_base: "border-0 p-0 m-0 bg-transparent",
      excalidrawButton_selected: "outline outline-2 outline-[rgb(60,132,244)] user-select-none",

      // HR (flat)
      hr_base: "p-[2px] border-none my-4 cursor-pointer relative",
      hr_after: "absolute left-0 right-0 h-[2px] bg-[#ccc] leading-[2px]",
      hr_selected: "outline-[2px] outline-solid outline-[#3c84f4] select-none",

      spacer: "tracking[-2px]",

      // Editor equation (flat)
      editorEquation_base: "cursor-default select-none",
      editorEquation_focused: "outline-2 outline-solid outline-[#3c84f4]",

      buttonItemIcon: "opacity-60",
      dropdownItemActive: "bg-[#dfe8fa4d]",
      dropdownItemActiveIcon: "opacity-100",
      tableNodeContentEditable: "min-h-[20px] border-0 resize-none cursor-text block relative tab-size-1 outline-0 p-0 select-text text-[15px] whitespace-pre-wrap break-words z-3",

      // Nestable (flat)
      nestable_base: "relative",
      nestable_list: "p-0 list-none",
      nestable_listDirectChild: "p-0",
      nestable_item: "m-0",
      nestable_itemFirstChild: "mt-0",
      nestable_itemList: "mt-0",
      nestable_isDragging_list: "pointer-events-none",
      nestable_isDragging_allElements: "opacity-0",
      nestable_isDragging_before: "absolute inset-0 rounded-md",
      nestable_itemIcon: "mr-1 cursor-pointer",
      nestable_dragLayer: "fixed top-0 left-0 z-[100] pointer-events-none",
      nestable_dragLayerList: "absolute top-0 left-0 p-0",
      nestable_icon_base: "relative inline-block w-5 h-5 bg-transparent bg-center bg-no-repeat",
      nestable_icon_before: "hidden",
      nestable_iconPlusGray: "w-5 h-5 bg-[url('data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2714%27 height=%2713%27 viewBox=%270 0 14 13%27%3E%3Cpath fill=%27%23979797%27 d=%27M7 0a1 1 0 011 1v4.5h4.5a1 1 0 110 2H8V12a1 1 0 11-2 0V7.5H1.5a1 1 0 010-2H6V1a1 1 0 011-1z%27/%3E%3C/svg%3E')]",
      nestable_iconMinusGray: "w-5 h-5 bg-[url('data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2713%27 height=%273%27 viewBox=%270 0 13 3%27%3E%3Crect fill=%27%23979797%27 width=%2713%27 height=%272%27 rx=%271%27/%3E%3C/svg%3E')]",

      // Draggable block menu (flat)
      draggableBlockMenu_base: "rounded-md p-0.5 cursor-grab opacity-0 absolute -left-8 top-0 will-change-transform hover:bg-gray-200",
      draggableBlockMenu_icon: "w-4 h-4 opacity-30 bg-[url(/images/icons/draggable-block-menu.svg)]",
      draggableBlockMenu_active: "cursor-grabbing",

      // Draggable block target line (flat)
      draggableBlockTargetLine_base: "pointer-events-none bg-blue-500 h-1 absolute left-0 top-0 opacity-0 will-change-transform",

      // Floating text format popup (flat)
      floatingTextFormatPopup_base: "flex bg-white p-1 align-middle absolute top-0 left-0 z-10 opacity-0 shadow-md rounded-lg transition-opacity duration-500 h-11 will-change-transform",
      floatingTextFormatPopup_popupItem_base: "border-0 flex bg-transparent rounded-lg p-2 cursor-pointer align-middle",
      floatingTextFormatPopup_popupItem_disabled: "cursor-not-allowed",
      floatingTextFormatPopup_popupItem_spaced: "mr-[2px]",
      floatingTextFormatPopup_popupItem_icon: "bg-contain inline-block h-[18px] w-[18px] mt-[2px] flex opacity-60",
      floatingTextFormatPopup_popupItem_disabledIcon: "opacity-20",
      floatingTextFormatPopup_popupItem_active: "bg-[rgba(223,232,250,0.3)]",
      floatingTextFormatPopup_popupItem_activeIcon: "opacity-100",
      floatingTextFormatPopup_popupItem_hover: "hover:bg-gray-200",
      floatingTextFormatPopup_select_base: "border-0 flex bg-transparent rounded-lg p-2 w-18 text-sm text-gray-500 truncate appearance-none",
      floatingTextFormatPopup_select_codeLanguage: "capitalize w-32",
      floatingTextFormatPopup_text: "flex items-center text-[14px] text-gray-500 leading-[20px] w-[70px] h-[20px] overflow-hidden text-left truncate",
      floatingTextFormatPopup_icon: "flex w-5 h-5 select-none mr-2 leading-4 bg-contain",
      floatingTextFormatPopup_chevronDown: "mt-0.75 w-4 h-4 flex select-none",
      floatingTextFormatPopup_chevronInside: "w-4 h-4 flex ml-[-6.25rem] mt-[11px] mr-[10px] pointer-events-none",
      floatingTextFormatPopup_divider: "w-px bg-gray-200 mx-1",
      floatingTextFormatPopup_insertComment: "hidden md:block",

      // Collapsible (flat)
      collapsible_container: "bg-[#fcfcfc] border border-gray-200 rounded-lg mb-2",
      collapsible_containerOpen: "bg-transparent border-none",
      collapsible_title: "scroll-mt-24 cursor-pointer p-1.25 pl-5 relative font-bold list-none outline-none",
      collapsible_titleBefore: "absolute left-1.75 top-1/2 transform -translate-y-1/2 border border-solid border-transparent border-l-black border-t-[4px] border-b-[4px] border-l-[6px] border-r-[6px]",
      collapsible_titleBeforeClosed: "border-[0.25rem_0.375rem_0.25rem_0.375rem]",
      collapsible_titleBeforeOpen: "border-[0.375rem_0.25rem_0_0.25rem] border-t-black bg-transparent",
      collapsible_content: "p-0 pl-5 pb-[5px]",
      collapsible_collapsedContent: "hidden select-none",

      // Table of contents (flat)
      tableOfContents_container: "fixed top-52 right-[-35px] p-[10px] w-[250px] flex flex-row justify-start z-10 h-[300px] text-[#65676b]",
      tableOfContents_headings: "list-none mt-0 ml-[10px] p-0 overflow-scroll w-[200px] h-[220px] overflow-x-hidden overflow-y-auto scrollbar-hide",
      tableOfContents_heading1: "text-black font-bold cursor-pointer",
      tableOfContents_heading2: "ml-[10px]",
      tableOfContents_heading3: "ml-5",
      tableOfContents_normalHeading: "cursor-pointer leading-5 text-base",
      tableOfContents_selectedHeading: "text-[#3578e5] relative",
      tableOfContents_selectedHeadingWrapper: "relative",
      tableOfContents_selectedHeadingBefore: "absolute inline-block left-[-30px] top-1 z-10 h-1 w-1 bg-[#3578e5] border-4 border-white rounded-full",
      tableOfContents_normalHeadingWrapper: "ml-8 relative",

      // Image node (flat)
      imageNode_contentEditable: "min-h-[20px] border-0 resize-none cursor-text caret-[#050505] block relative tab-[1] outline-0 p-[10px] select-text text-[12px] w-[calc(100%-20px)] whitespace-pre-wrap break-words",
      imageNode_placeholder: "text-[12px] text-gray-500 overflow-hidden absolute text-ellipsis top-[10px] left-[10px] select-none whitespace-nowrap inline-block pointer-events-none",

      imageControlWrapperResizing: "touch-none",

      // Actions (flat)
      actions_base: "absolute text-right m-[10px] bottom-0 right-0",
      actions_treeView: "rounded-bl-none rounded-br-none",
      actions_i_base: "bg-contain inline-block h-[15px] w-[15px] align-[-0.25em]",
      actions_i_indent: "bg-[url(/images/icons/indent.svg)]",
      actions_i_outdent: "bg-[url(/images/icons/outdent.svg)]",
      actions_i_lock: "bg-[url(/images/icons/lock-fill.svg)]",
      actions_i_unlock: "bg-[url(/images/icons/lock.svg)]",
      actions_i_image: "bg-[url(/images/icons/file-image.svg)]",
      actions_i_table: "bg-[url(/images/icons/table.svg)]",
      actions_i_leftAlign: "bg-[url(/images/icons/text-left.svg)]",
      actions_i_centerAlign: "bg-[url(/images/icons/text-center.svg)]",
      actions_i_rightAlign: "bg-[url(/images/icons/text-right.svg)]",
      actions_i_justifyAlign: "bg-[url(/images/icons/justify.svg)]",
      actions_i_disconnect: "bg-[url(/images/icons/plug.svg)]",
      actions_i_connect: "bg-[url(/images/icons/plug-fill.svg)]",
    },
    // Style 1: Dark (white text on dark backgrounds)
    {
      name: "Dark",
      contentEditable: 'border-none relative [tab-size:1] outline-none',
      editorScroller: "min-h-[150px] border-0 flex relative outline-0 z-0 resize-y",
      viewScroller: "border-0 flex relative outline-0 z-0 resize-none",
      editorContainer: "relative block min-h-[50px]",
      editorShell: "font-['Proxima_Nova'] font-[400] text-[16px] text-white leading-[22.4px]",
      heading_h1: "pt-[8px] font-[500] text-[64px] text-white leading-[40px] uppercase font-['Oswald'] pb-[12px]",
      heading_h2: "pt-[8px] font-[500] text-[24px] text-white leading-[24px] scroll-mt-36 font-['Oswald']",
      heading_h3: "pt-[8px] font-[500] text-[16px] text-white font-['Oswald']",
      heading_h4: "pt-[8px] font-medium scroll-mt-36 text-white font-display",
      heading_h5: "scroll-mt-36 font-display",
      heading_h6: "scroll-mt-36 font-display",
    }]
  },
  "dataCard": {
    "columnControlWrapper": "grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-x-1 gap-y-0.5",
    "columnControlHeaderWrapper": "px-1 font-semibold border border-[#191919]/10 bg-[#fdfbf5] text-[#191919]/60",
    "mainWrapperCompactView": "grid",
    "mainWrapperSimpleView": "flex flex-col",
    "subWrapper": "w-full",
    "subWrapperCompactView": "flex flex-col rounded-lg",
    "subWrapperSimpleView": "grid",
    "headerValueWrapper": "w-full rounded-lg flex items-center justify-center p-2",
    "headerValueWrapperCompactView": "py-0",
    "headerValueWrapperSimpleView": "",
    "headerValueWrapperBorderBelow": "border-b border-[#191919]/10 rounded-none",
    "componentWrapper": "w-full",
    "valueWrapper": "min-h-[20px]",
    "itemBorder": "border border-[#191919]/10",
    "itemFlexCol": "flex-col",
    "itemFlexRow": "flex-row",
    "itemFlexColReverse": "flex-col flex-col-reverse",
    "itemFlexRowReverse": "flex-row flex-row-reverse",
    "iconAndColorValues": "flex items-center gap-1.5 uppercase",
    "formEditButtonsWrapper": "self-end flex gap-1 text-sm py-1",
    "formEditSaveButton": "bg-[#191919] hover:bg-[#191919]/80 text-[#fdfbf5] rounded px-3 py-1 text-xs font-medium tracking-wide transition-colors",
    "formEditCancelButton": "bg-transparent hover:bg-[#191919]/5 text-[#191919]/60 border border-[#191919]/15 rounded px-3 py-1 text-xs font-medium tracking-wide transition-colors",
    "formAddNewItemButton": "bg-[#191919] hover:bg-[#191919]/80 text-[#fdfbf5] rounded px-3 py-1 text-xs font-medium tracking-wide self-end transition-colors",
    "justifyTextLeft": "text-start justify-items-start rounded-md",
    "justifyTextRight": "text-end justify-items-end rounded-md",
    "justifyTextCenter": "text-center justify-items-center rounded-md",
    "textXS": "text-xs font-medium",
    "textXSReg": "text-xs font-normal",
    "textSM": "text-sm font-medium",
    "textSMReg": "text-sm font-normal",
    "textSMBold": "text-sm font-normal",
    "textSMSemiBold": "text-sm font-semibold",
    "textMD": "text-md font-medium",
    "textMDReg": "text-md font-normal",
    "textMDBold": "text-md font-bold",
    "textMDSemiBold": "text-md font-semibold",
    "textXL": "text-xl font-medium",
    "textXLSemiBold": "text-xl font-semibold",
    "text2XL": "text-2xl font-medium",
    "text2XLReg": "text-2xl font-regular",
    "text3XL": "text-3xl font-medium",
    "text3XLReg": "text-3xl font-normal",
    "text4XL": "text-4xl font-medium",
    "text5XL": "text-5xl font-medium",
    "text6XL": "text-6xl font-medium",
    "text7XL": "text-7xl font-medium",
    "text8XL": "text-8xl font-medium",
    "imgXS": "max-w-16 max-h-16",
    "imgSM": "max-w-24 max-h-24",
    "imgMD": "max-w-32 max-h-32",
    "imgXL": "max-w-40 max-h-40",
    "img2XL": "max-w-48 max-h-48",
    "img3XL": "max-w-56 max-h-56",
    "img4XL": "max-w-64 max-h-64",
    "img5XL": "max-w-72 max-h-72",
    "img6XL": "max-w-80 max-h-80",
    "img7XL": "max-w-96 max-h-96",
    "img8XL": "max-w-128 max-h-128",
    "header": "w-full capitalize text-[#191919]/50",
    "value": "w-full text-[#191919]",
    "description": "w-full text-xs font-light text-[#191919]/40"
  },
  "attribution": {
    "wrapper": "w-full p-1 flex gap-1 text-xs text-gray-900",
    "label": "",
    "link": ""
  },
  "filters": {
    "filterLabel": "py-0.5 text-gray-500 font-medium",
    "loadingText": "pl-0.5 font-thin text-gray-500",
    "filterSettingsWrapperInline": "w-2/3",
    "filterSettingsWrapperStacked": "w-full",
    "labelWrapperInline": "w-1/3 text-xs",
    "labelWrapperStacked": "w-full text-xs",
    "input": "w-full max-h-[150px] flex text-xs overflow-auto scrollbar-sm border rounded-md bg-white p-2 text-nowrap",
    "settingPillsWrapper": "flex flex-row flex-wrap gap-1",
    "settingPill": "px-1 py-0.5 bg-orange-500/15 text-orange-700 hover:bg-orange-500/25 rounded-md",
    "settingLabel": "text-gray-900 font-regular min-w-fit",
    "filtersWrapper": "w-full py-6 flex flex-col rounded-md"
  },
  "graph": {
    "text": "font-regular text-[12px]",
    "darkModeText": "bg-transparent text-white",
    "headerWrapper": "grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-x-1 gap-y-0.5",
    "columnControlWrapper": "px-1 font-semibold border bg-gray-50 text-gray-500",
    "scaleWrapper": "flex rounded-md p-1 divide-x border w-fit",
    "scaleItem": "font-semibold text-gray-500 hover:text-gray-700 px-2 py-1"
  },
  "avlGraph": {
    "options": {
      "activeStyle": 0
    },
    "styles": [
      {
        "name": "Light Mode",
        "bgColor": "bg-white",
        "textColor": "text-slate-800",
        "padding": "p-4",
        "chartDefaults": {
          "colors": { "type": "palette", "value": ["#2166ac", "#67a9cf", "#d1e5f0", "#fddbc7", "#ef8a62", "#b2182b"] },
          "margin": { "top": 20, "right": 20, "bottom": 50, "left": 100 },
          "height": 300,
          "interpolation": "catmullrom",
          "strokeWidth": 1,
          "area": false,
          "areaOpacity": 0.15,
          "xAxis": { "show": true, "showGridLines": false, "rotateLabels": false, "tickDensity": 2, "gridLineOpacity": 0.25, "axisColor": "currentColor",
            "tickFontSize": "0.75rem", "tickFontFamily": "inherit", "tickFontWeight": "normal", "tickColor": "currentColor",
            "labelFontSize": "1rem", "labelFontFamily": "inherit", "labelFontWeight": "bold", "labelColor": "currentColor" },
          "yAxis": { "show": true, "showGridLines": true, "format": "Integer", "gridLineOpacity": 0.25, "axisColor": "currentColor",
            "tickFontSize": "0.75rem", "tickFontFamily": "inherit", "tickFontWeight": "normal", "tickColor": "currentColor",
            "labelFontSize": "1rem", "labelFontFamily": "inherit", "labelFontWeight": "bold", "labelColor": "currentColor" },
          "legend": { "show": true }
        },
        "text": "text-base font-regular",
        "headerWrapper": "grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-x-1 gap-y-0.5",
        "columnControlWrapper": "px-1 font-semibold border bg-gray-50 text-gray-500",
        "scaleWrapper": "flex rounded-md p-1 divide-x border w-fit",
        "scaleItem": "font-semibold text-gray-500 hover:text-gray-700 px-2 py-1"
      },
      {
        "name": "Dark Mode",
        "bgColor": "bg-transparent",
        "textColor": "text-white",
        "padding": "p-4",
        "chartDefaults": {
          "colors": { "type": "palette", "value": ["#2166ac", "#67a9cf", "#d1e5f0", "#fddbc7", "#ef8a62", "#b2182b"] },
          "margin": { "top": 20, "right": 20, "bottom": 50, "left": 100 },
          "height": 300,
          "interpolation": "catmullrom",
          "strokeWidth": 1,
          "area": false,
          "areaOpacity": 0.15,
          "xAxis": { "show": true, "showGridLines": false, "rotateLabels": false, "tickDensity": 2, "gridLineOpacity": 0.25, "axisColor": "currentColor",
            "tickFontSize": "0.75rem", "tickFontFamily": "inherit", "tickFontWeight": "normal", "tickColor": "currentColor",
            "labelFontSize": "1rem", "labelFontFamily": "inherit", "labelFontWeight": "bold", "labelColor": "currentColor" },
          "yAxis": { "show": true, "showGridLines": true, "format": "Integer", "gridLineOpacity": 0.25, "axisColor": "currentColor",
            "tickFontSize": "0.75rem", "tickFontFamily": "inherit", "tickFontWeight": "normal", "tickColor": "currentColor",
            "labelFontSize": "1rem", "labelFontFamily": "inherit", "labelFontWeight": "bold", "labelColor": "currentColor" },
          "legend": { "show": true }
        },
        "text": "text-base font-regular",
        "headerWrapper": "grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-x-1 gap-y-0.5",
        "columnControlWrapper": "px-1 font-semibold border bg-gray-50 text-gray-500",
        "scaleWrapper": "flex rounded-md p-1 divide-x border w-fit",
        "scaleItem": "font-semibold text-gray-500 hover:text-gray-700 px-2 py-1"
      }
    ]
  },
  "Icons": {},
  "docs": {
    "PageView": {
      "title": "Page - View",
      "props": {
        "user": {
          "groups": [
            "AVAIL"
          ],
          "authed": "true"
        },
        "item": {
          "id": "1437075",
          "index": "0",
          "title": "Layout",
          "icon": "Settings",
          "parent": null,
          "history": [
            {
              "id": "1437074",
              "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|page-edit",
              "time": "Mon Aug 25 2025 21:44:06 GMT-0400 (Eastern Daylight Time)",
              "type": " created Page.",
              "created_at": "2025-08-26 01:44:08.888335+00",
              "updated_at": "2025-08-26 01:44:08.888335+00",
              "created_by": null,
              "updated_by": null
            },
            {
              "id": "1437076",
              "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|page-edit",
              "time": "Mon Aug 25 2025 21:44:13 GMT-0400 (Eastern Daylight Time)",
              "type": "published changes.",
              "user": "user",
              "created_at": "2025-08-26 01:44:14.272728+00",
              "updated_at": "2025-08-26 01:44:14.272728+00",
              "created_by": null,
              "updated_by": null
            },
            {
              "id": "1437078",
              "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|page-edit",
              "time": "Mon Aug 25 2025 21:44:26 GMT-0400 (Eastern Daylight Time)",
              "type": "added section 1",
              "user": "user",
              "created_at": "2025-08-26 01:44:27.138665+00",
              "updated_at": "2025-08-26 01:44:27.138665+00",
              "created_by": null,
              "updated_by": null
            },
            {
              "id": "1437079",
              "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|page-edit",
              "time": "Mon Aug 25 2025 21:44:28 GMT-0400 (Eastern Daylight Time)",
              "type": "published changes.",
              "user": "user",
              "created_at": "2025-08-26 01:44:28.548237+00",
              "updated_at": "2025-08-26 01:44:28.548237+00",
              "created_by": null,
              "updated_by": null
            },
            {
              "id": "1441061",
              "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|page-edit",
              "time": "Fri Aug 29 2025 15:27:10 GMT-0400 (Eastern Daylight Time)",
              "type": "edited section 1",
              "user": "user",
              "created_at": "2025-08-29 19:27:10.736895+00",
              "updated_at": "2025-08-29 19:27:10.736895+00",
              "created_by": null,
              "updated_by": null
            },
            {
              "id": "1441062",
              "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|page-edit",
              "time": "Fri Aug 29 2025 15:27:15 GMT-0400 (Eastern Daylight Time)",
              "type": "published changes.",
              "user": "user",
              "created_at": "2025-08-29 19:27:15.070169+00",
              "updated_at": "2025-08-29 19:27:15.070169+00",
              "created_by": null,
              "updated_by": null
            },
            {
              "id": "1441064",
              "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|page-edit",
              "time": "Fri Aug 29 2025 15:27:43 GMT-0400 (Eastern Daylight Time)",
              "type": "changed page title to Layout",
              "user": "user",
              "created_at": "2025-08-29 19:27:43.764682+00",
              "updated_at": "2025-08-29 19:27:43.764682+00",
              "created_by": null,
              "updated_by": null
            },
            {
              "id": "1441075",
              "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|page-edit",
              "time": "Fri Aug 29 2025 15:37:52 GMT-0400 (Eastern Daylight Time)",
              "type": "edited section 1",
              "user": "user",
              "created_at": "2025-08-29 19:37:53.039067+00",
              "updated_at": "2025-08-29 19:37:53.039067+00",
              "created_by": null,
              "updated_by": null
            },
            {
              "id": "1441092",
              "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|page-edit",
              "time": "Fri Aug 29 2025 15:57:43 GMT-0400 (Eastern Daylight Time)",
              "type": "published changes.",
              "user": "user",
              "created_at": "2025-08-29 19:57:43.5284+00",
              "updated_at": "2025-08-29 19:57:43.5284+00",
              "created_by": null,
              "updated_by": null
            }
          ],
          "sections": [
            {
              "id": "1441093",
              "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|cms-section",
              "group": "default",
              "element": {
                "element-data": "{\"bgColor\":\"rgba(0,0,0,0)\",\"text\":{\"root\":{\"children\":[{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"excepturi aut quisquam animi?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h1\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Lorem ipsum dolor sit amet. Et itaque laboreNon dolorum et velit sequi vel enim facilis ut incidunt iusto qui amet molestiae. Aut recusandae commodiCum iste sed quia nesciunt et ipsum voluptas ut necessitatibus rerum est voluptatem repellat? Eum quis animi sit repudiandae aliquidUt molestiae et quas perferendis. Sed rerum nisiUt fugit est incidunt voluptatem est magni eligendi et totam explicabo! Qui harum libero \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Ab tempore\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" eum doloribus iste. 33 nulla minus et repellat eaquequo quia At neque iure aut galisum veritatis. At cumque quia et quia galisum \",\"type\":\"text\",\"version\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eum deleniti qui odio laboriosam et dolores adipisci\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"link\",\"version\":1,\"rel\":null,\"target\":\"_blank\",\"title\":null,\"url\":\"https://www.loremipzum.com/\"},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\".\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Qui magni ratione aut similique laudantium non quod omnis.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h2\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Id fugiat voluptas sit enim assumendaAd modi est facilis enim et iusto dolorem ad neque beatae ut enim voluptas! Id internos porro est dolore sintEt internos non obcaecati incidunt ut iusto reprehenderit. Est sunt tenetur \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Ex quos non fuga nihil eum quae laboriosam\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" eos dolor itaque nam omnis quam. Ea dolorum quae id autem assumendaeos similique ea asperiores consequatur 33 perspiciatis dolorem. Est sequi sintUt velit vel incidunt minima in voluptas excepturi est sint autem. Sed distinctio doloribus qui molestiae laborumet similique. 33 illo aperiam ut veniam maiores \",\"type\":\"text\",\"version\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed fugit eos similique minus in dolores officia\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"link\",\"version\":1,\"rel\":null,\"target\":\"_blank\",\"title\":null,\"url\":\"https://www.loremipzum.com/\"},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\".\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Est maxime excepturi 33 totam assumenda et temporibus maxime.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Et eligendi perferendis rem pariatur galisum qui ullam sequi.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":2},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Qui quia ducimus non facilis architecto et illo voluptatum?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":3}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"list\",\"version\":1,\"listType\":\"number\",\"start\":1,\"tag\":\"ol\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Aut omnis molestiae vel amet molestiae et earum earum ea aliquid maxime vel ipsum dolor et magni omnis.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"quote\",\"version\":1},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Aut similique necessitatibus hic illum numquam ab facere velit.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h3\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed numquam officia in quaerat reprehenderit \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":1,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Est facilis et dolorem similique est praesentium ipsa est voluptatum optio\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" vel dolores eligendi. Sit dolore quibusdam qui nobis dolorumAut galisum ex dolorem excepturi aut impedit quia ut amet repellendus. Qui consequatur nobisUt soluta sed ipsam repellat At consequatur ullam sit autem nihil sit reprehenderit quisquam ut placeat dolorum. Cum laborum maxime qui fuga modi \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Et laudantium est dolorem accusantium\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" ut doloremque magnam aut delectus molestias eum modi sequi! Et optio temporeAb dolores non blanditiis unde sit voluptas galisum rem eveniet consequatur aut expedita autem ex quaerat nesciunt. Sit provident architecto aut rerum officiiset eveniet. Ut consequatur aliquamUt incidunt ex autem expedita est quisquam quisquam ex consequuntur veniam. Hic blanditiis assumenda aut omnis inventoreest voluptate. 33 consequatur culpaEt voluptas hic autem corrupti non distinctio galisum?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[],\"direction\":null,\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Qui molestiae provident ea velit labore et dolorem quasi.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed temporibus vitae et soluta rerum sit natus cupiditate aut sequi nemo.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":2},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed illo libero a dolores quas.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":3},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Rem iusto sapiente in maxime autem?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":4},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed accusantium possimus quo illo quod.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":5}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"list\",\"version\":1,\"listType\":\"bullet\",\"start\":1,\"tag\":\"ul\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"A commodi rerum ut fuga quod.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h4\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Ut dolorem culpa ut eius velitaut tempore? Ad voluptas odio \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eos voluptas non soluta omnis\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\". Et omnis quod et obcaecati magnirem facilis. Qui possimus laborum qui ullam voluptatemUt expedita et quia quod sit aspernatur galisum! Qui eveniet mollitiaQuo modi non voluptate sunt non necessitatibus sapiente est velit voluptatibus ut iure sint et molestias quia? Ut dolor excepturiEum iste et voluptatem consequatur et voluptatum minima et cupiditate dolorum. Qui perspiciatis quod non doloribus galisumQui earum est optio quas et magnam quos 33 officiis voluptates. Eum quia nihil in optio consequunturEos porro qui voluptatibus delectus est harum ducimus non nostrum voluptatum. Aut minima voluptate qui quia dictaId libero eum dolore dolorem qui quisquam tempore ex possimus magnam.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eos Quis labore qui voluptate consequatur.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Aut necessitatibus quisquam At laudantium illo eos inventore nihil sed animi reiciendis.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Est sunt necessitatibus quo cumque doloribus.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eum repellendus cumque eos magni sapiente et deleniti animi.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"root\",\"version\":1}},\"isCard\":\"\"}",
                "element-type": "lexical"
              },
              "trackingId": "e06e2735-a29d-44a6-8d01-8836dd1ca578",
              "created_at": "2025-08-29 19:57:43.551898+00",
              "updated_at": "2025-08-29 19:57:43.551898+00",
              "created_by": null,
              "updated_by": null
            }
          ],
          "url_slug": "layout",
          "published": null,
          "has_changes": false,
          "draft_sections": [
            {
              "id": "1437077",
              "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|cms-section",
              "group": "default",
              "element": {
                "element-data": "{\"bgColor\":\"rgba(0,0,0,0)\",\"text\":{\"root\":{\"children\":[{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"excepturi aut quisquam animi?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h1\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Lorem ipsum dolor sit amet. Et itaque laboreNon dolorum et velit sequi vel enim facilis ut incidunt iusto qui amet molestiae. Aut recusandae commodiCum iste sed quia nesciunt et ipsum voluptas ut necessitatibus rerum est voluptatem repellat? Eum quis animi sit repudiandae aliquidUt molestiae et quas perferendis. Sed rerum nisiUt fugit est incidunt voluptatem est magni eligendi et totam explicabo! Qui harum libero \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Ab tempore\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" eum doloribus iste. 33 nulla minus et repellat eaquequo quia At neque iure aut galisum veritatis. At cumque quia et quia galisum \",\"type\":\"text\",\"version\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eum deleniti qui odio laboriosam et dolores adipisci\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"link\",\"version\":1,\"rel\":null,\"target\":\"_blank\",\"title\":null,\"url\":\"https://www.loremipzum.com/\"},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\".\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Qui magni ratione aut similique laudantium non quod omnis.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h2\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Id fugiat voluptas sit enim assumendaAd modi est facilis enim et iusto dolorem ad neque beatae ut enim voluptas! Id internos porro est dolore sintEt internos non obcaecati incidunt ut iusto reprehenderit. Est sunt tenetur \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Ex quos non fuga nihil eum quae laboriosam\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" eos dolor itaque nam omnis quam. Ea dolorum quae id autem assumendaeos similique ea asperiores consequatur 33 perspiciatis dolorem. Est sequi sintUt velit vel incidunt minima in voluptas excepturi est sint autem. Sed distinctio doloribus qui molestiae laborumet similique. 33 illo aperiam ut veniam maiores \",\"type\":\"text\",\"version\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed fugit eos similique minus in dolores officia\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"link\",\"version\":1,\"rel\":null,\"target\":\"_blank\",\"title\":null,\"url\":\"https://www.loremipzum.com/\"},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\".\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Est maxime excepturi 33 totam assumenda et temporibus maxime.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Et eligendi perferendis rem pariatur galisum qui ullam sequi.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":2},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Qui quia ducimus non facilis architecto et illo voluptatum?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":3}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"list\",\"version\":1,\"listType\":\"number\",\"start\":1,\"tag\":\"ol\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Aut omnis molestiae vel amet molestiae et earum earum ea aliquid maxime vel ipsum dolor et magni omnis.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"quote\",\"version\":1},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Aut similique necessitatibus hic illum numquam ab facere velit.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h3\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed numquam officia in quaerat reprehenderit \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":1,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Est facilis et dolorem similique est praesentium ipsa est voluptatum optio\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" vel dolores eligendi. Sit dolore quibusdam qui nobis dolorumAut galisum ex dolorem excepturi aut impedit quia ut amet repellendus. Qui consequatur nobisUt soluta sed ipsam repellat At consequatur ullam sit autem nihil sit reprehenderit quisquam ut placeat dolorum. Cum laborum maxime qui fuga modi \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Et laudantium est dolorem accusantium\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" ut doloremque magnam aut delectus molestias eum modi sequi! Et optio temporeAb dolores non blanditiis unde sit voluptas galisum rem eveniet consequatur aut expedita autem ex quaerat nesciunt. Sit provident architecto aut rerum officiiset eveniet. Ut consequatur aliquamUt incidunt ex autem expedita est quisquam quisquam ex consequuntur veniam. Hic blanditiis assumenda aut omnis inventoreest voluptate. 33 consequatur culpaEt voluptas hic autem corrupti non distinctio galisum?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[],\"direction\":null,\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Qui molestiae provident ea velit labore et dolorem quasi.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed temporibus vitae et soluta rerum sit natus cupiditate aut sequi nemo.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":2},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed illo libero a dolores quas.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":3},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Rem iusto sapiente in maxime autem?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":4},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed accusantium possimus quo illo quod.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":5}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"list\",\"version\":1,\"listType\":\"bullet\",\"start\":1,\"tag\":\"ul\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"A commodi rerum ut fuga quod.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h4\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Ut dolorem culpa ut eius velitaut tempore? Ad voluptas odio \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eos voluptas non soluta omnis\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\". Et omnis quod et obcaecati magnirem facilis. Qui possimus laborum qui ullam voluptatemUt expedita et quia quod sit aspernatur galisum! Qui eveniet mollitiaQuo modi non voluptate sunt non necessitatibus sapiente est velit voluptatibus ut iure sint et molestias quia? Ut dolor excepturiEum iste et voluptatem consequatur et voluptatum minima et cupiditate dolorum. Qui perspiciatis quod non doloribus galisumQui earum est optio quas et magnam quos 33 officiis voluptates. Eum quia nihil in optio consequunturEos porro qui voluptatibus delectus est harum ducimus non nostrum voluptatum. Aut minima voluptate qui quia dictaId libero eum dolore dolorem qui quisquam tempore ex possimus magnam.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eos Quis labore qui voluptate consequatur.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Aut necessitatibus quisquam At laudantium illo eos inventore nihil sed animi reiciendis.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Est sunt necessitatibus quo cumque doloribus.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eum repellendus cumque eos magni sapiente et deleniti animi.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"root\",\"version\":1}},\"isCard\":\"\"}",
                "element-type": "lexical"
              },
              "trackingId": "e06e2735-a29d-44a6-8d01-8836dd1ca578",
              "created_at": "2025-08-26 01:44:27.077009+00",
              "updated_at": "2025-08-29 19:37:53.017996+00",
              "created_by": null,
              "updated_by": null
            }
          ],
          "section_groups": [
            {
              "name": "default",
              "index": 0,
              "theme": "content",
              "position": "content"
            }
          ],
          "draft_section_groups": [
            {
              "name": "default",
              "index": 0,
              "theme": "content",
              "position": "content"
            }
          ],
          "app": "avail",
          "type": "8b636b33-04f4-4500-b88a-06bb5612b6a2",
          "description": null,
          "navOptions": null,
          "hide_in_nav": null,
          "updated_at": "2025-08-29 19:57:43.569796+00",
          "created_at": "2025-08-26 01:44:08.928005+00",
          "filters": null,
          "sidebar": null,
          "theme": null
        },
        "dataItems": [
          {
            "id": "1437075",
            "index": "0",
            "title": "Layout",
            "icon": "Settings",
            "url_slug": "layout",
            "parent": null,
            "history": [
              {
                "id": "1437074",
                "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|page-edit",
                "time": "Mon Aug 25 2025 21:44:06 GMT-0400 (Eastern Daylight Time)",
                "type": " created Page.",
                "created_at": "2025-08-26 01:44:08.888335+00",
                "updated_at": "2025-08-26 01:44:08.888335+00",
                "created_by": null,
                "updated_by": null
              },
              {
                "id": "1437076",
                "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|page-edit",
                "time": "Mon Aug 25 2025 21:44:13 GMT-0400 (Eastern Daylight Time)",
                "type": "published changes.",
                "user": "user",
                "created_at": "2025-08-26 01:44:14.272728+00",
                "updated_at": "2025-08-26 01:44:14.272728+00",
                "created_by": null,
                "updated_by": null
              },
              {
                "id": "1437078",
                "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|page-edit",
                "time": "Mon Aug 25 2025 21:44:26 GMT-0400 (Eastern Daylight Time)",
                "type": "added section 1",
                "user": "user",
                "created_at": "2025-08-26 01:44:27.138665+00",
                "updated_at": "2025-08-26 01:44:27.138665+00",
                "created_by": null,
                "updated_by": null
              },
              {
                "id": "1437079",
                "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|page-edit",
                "time": "Mon Aug 25 2025 21:44:28 GMT-0400 (Eastern Daylight Time)",
                "type": "published changes.",
                "user": "user",
                "created_at": "2025-08-26 01:44:28.548237+00",
                "updated_at": "2025-08-26 01:44:28.548237+00",
                "created_by": null,
                "updated_by": null
              },
              {
                "id": "1441061",
                "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|page-edit",
                "time": "Fri Aug 29 2025 15:27:10 GMT-0400 (Eastern Daylight Time)",
                "type": "edited section 1",
                "user": "user",
                "created_at": "2025-08-29 19:27:10.736895+00",
                "updated_at": "2025-08-29 19:27:10.736895+00",
                "created_by": null,
                "updated_by": null
              },
              {
                "id": "1441062",
                "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|page-edit",
                "time": "Fri Aug 29 2025 15:27:15 GMT-0400 (Eastern Daylight Time)",
                "type": "published changes.",
                "user": "user",
                "created_at": "2025-08-29 19:27:15.070169+00",
                "updated_at": "2025-08-29 19:27:15.070169+00",
                "created_by": null,
                "updated_by": null
              },
              {
                "id": "1441064",
                "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|page-edit",
                "time": "Fri Aug 29 2025 15:27:43 GMT-0400 (Eastern Daylight Time)",
                "type": "changed page title to Layout",
                "user": "user",
                "created_at": "2025-08-29 19:27:43.764682+00",
                "updated_at": "2025-08-29 19:27:43.764682+00",
                "created_by": null,
                "updated_by": null
              }
            ],
            "sections": [
              {
                "id": "1441063",
                "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|cms-section",
                "group": "default",
                "element": {
                  "element-data": "{\"bgColor\":\"rgba(0,0,0,0)\",\"text\":{\"root\":{\"children\":[{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eum corrupti praesentium non dignissimos excepturi aut quisquam animi?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h1\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Lorem ipsum dolor sit amet. Et itaque laboreNon dolorum et velit sequi vel enim facilis ut incidunt iusto qui amet molestiae. Aut recusandae commodiCum iste sed quia nesciunt et ipsum voluptas ut necessitatibus rerum est voluptatem repellat? Eum quis animi sit repudiandae aliquidUt molestiae et quas perferendis. Sed rerum nisiUt fugit est incidunt voluptatem est magni eligendi et totam explicabo! Qui harum libero \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Ab tempore\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" eum doloribus iste. 33 nulla minus et repellat eaquequo quia At neque iure aut galisum veritatis. At cumque quia et quia galisum \",\"type\":\"text\",\"version\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eum deleniti qui odio laboriosam et dolores adipisci\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"link\",\"version\":1,\"rel\":null,\"target\":\"_blank\",\"title\":null,\"url\":\"https://www.loremipzum.com/\"},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\".\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Qui magni ratione aut similique laudantium non quod omnis.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h2\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Id fugiat voluptas sit enim assumendaAd modi est facilis enim et iusto dolorem ad neque beatae ut enim voluptas! Id internos porro est dolore sintEt internos non obcaecati incidunt ut iusto reprehenderit. Est sunt tenetur \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Ex quos non fuga nihil eum quae laboriosam\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" eos dolor itaque nam omnis quam. Ea dolorum quae id autem assumendaeos similique ea asperiores consequatur 33 perspiciatis dolorem. Est sequi sintUt velit vel incidunt minima in voluptas excepturi est sint autem. Sed distinctio doloribus qui molestiae laborumet similique. 33 illo aperiam ut veniam maiores \",\"type\":\"text\",\"version\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed fugit eos similique minus in dolores officia\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"link\",\"version\":1,\"rel\":null,\"target\":\"_blank\",\"title\":null,\"url\":\"https://www.loremipzum.com/\"},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\".\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Est maxime excepturi 33 totam assumenda et temporibus maxime.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Et eligendi perferendis rem pariatur galisum qui ullam sequi.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":2},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Qui quia ducimus non facilis architecto et illo voluptatum?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":3}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"list\",\"version\":1,\"listType\":\"number\",\"start\":1,\"tag\":\"ol\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Aut omnis molestiae vel amet molestiae et earum earum ea aliquid maxime vel ipsum dolor et magni omnis.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"quote\",\"version\":1},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Aut similique necessitatibus hic illum numquam ab facere velit.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h3\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed numquam officia in quaerat reprehenderit \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":1,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Est facilis et dolorem similique est praesentium ipsa est voluptatum optio\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" vel dolores eligendi. Sit dolore quibusdam qui nobis dolorumAut galisum ex dolorem excepturi aut impedit quia ut amet repellendus. Qui consequatur nobisUt soluta sed ipsam repellat At consequatur ullam sit autem nihil sit reprehenderit quisquam ut placeat dolorum. Cum laborum maxime qui fuga modi \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Et laudantium est dolorem accusantium\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" ut doloremque magnam aut delectus molestias eum modi sequi! Et optio temporeAb dolores non blanditiis unde sit voluptas galisum rem eveniet consequatur aut expedita autem ex quaerat nesciunt. Sit provident architecto aut rerum officiiset eveniet. Ut consequatur aliquamUt incidunt ex autem expedita est quisquam quisquam ex consequuntur veniam. Hic blanditiis assumenda aut omnis inventoreest voluptate. 33 consequatur culpaEt voluptas hic autem corrupti non distinctio galisum?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[],\"direction\":null,\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Qui molestiae provident ea velit labore et dolorem quasi.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed temporibus vitae et soluta rerum sit natus cupiditate aut sequi nemo.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":2},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed illo libero a dolores quas.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":3},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Rem iusto sapiente in maxime autem?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":4},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed accusantium possimus quo illo quod.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":5}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"list\",\"version\":1,\"listType\":\"bullet\",\"start\":1,\"tag\":\"ul\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"A commodi rerum ut fuga quod.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h4\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Ut dolorem culpa ut eius velitaut tempore? Ad voluptas odio \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eos voluptas non soluta omnis\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\". Et omnis quod et obcaecati magnirem facilis. Qui possimus laborum qui ullam voluptatemUt expedita et quia quod sit aspernatur galisum! Qui eveniet mollitiaQuo modi non voluptate sunt non necessitatibus sapiente est velit voluptatibus ut iure sint et molestias quia? Ut dolor excepturiEum iste et voluptatem consequatur et voluptatum minima et cupiditate dolorum. Qui perspiciatis quod non doloribus galisumQui earum est optio quas et magnam quos 33 officiis voluptates. Eum quia nihil in optio consequunturEos porro qui voluptatibus delectus est harum ducimus non nostrum voluptatum. Aut minima voluptate qui quia dictaId libero eum dolore dolorem qui quisquam tempore ex possimus magnam.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eos Quis labore qui voluptate consequatur.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Aut necessitatibus quisquam At laudantium illo eos inventore nihil sed animi reiciendis.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Est sunt necessitatibus quo cumque doloribus.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eum repellendus cumque eos magni sapiente et deleniti animi.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"root\",\"version\":1}},\"isCard\":\"\"}",
                  "element-type": "lexical"
                },
                "trackingId": "e06e2735-a29d-44a6-8d01-8836dd1ca578",
                "created_at": "2025-08-29 19:27:15.08844+00",
                "updated_at": "2025-08-29 19:27:15.08844+00",
                "created_by": null,
                "updated_by": null
              }
            ],
            "published": null,
            "has_changes": false,
            "draft_sections": [
              {
                "id": "1437077",
                "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|cms-section",
                "group": "default",
                "element": {
                  "element-data": "{\"bgColor\":\"rgba(0,0,0,0)\",\"text\":{\"root\":{\"children\":[{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eum corrupti praesentium non dignissimos excepturi aut quisquam animi?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h1\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Lorem ipsum dolor sit amet. Et itaque laboreNon dolorum et velit sequi vel enim facilis ut incidunt iusto qui amet molestiae. Aut recusandae commodiCum iste sed quia nesciunt et ipsum voluptas ut necessitatibus rerum est voluptatem repellat? Eum quis animi sit repudiandae aliquidUt molestiae et quas perferendis. Sed rerum nisiUt fugit est incidunt voluptatem est magni eligendi et totam explicabo! Qui harum libero \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Ab tempore\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" eum doloribus iste. 33 nulla minus et repellat eaquequo quia At neque iure aut galisum veritatis. At cumque quia et quia galisum \",\"type\":\"text\",\"version\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eum deleniti qui odio laboriosam et dolores adipisci\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"link\",\"version\":1,\"rel\":null,\"target\":\"_blank\",\"title\":null,\"url\":\"https://www.loremipzum.com/\"},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\".\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Qui magni ratione aut similique laudantium non quod omnis.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h2\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Id fugiat voluptas sit enim assumendaAd modi est facilis enim et iusto dolorem ad neque beatae ut enim voluptas! Id internos porro est dolore sintEt internos non obcaecati incidunt ut iusto reprehenderit. Est sunt tenetur \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Ex quos non fuga nihil eum quae laboriosam\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" eos dolor itaque nam omnis quam. Ea dolorum quae id autem assumendaeos similique ea asperiores consequatur 33 perspiciatis dolorem. Est sequi sintUt velit vel incidunt minima in voluptas excepturi est sint autem. Sed distinctio doloribus qui molestiae laborumet similique. 33 illo aperiam ut veniam maiores \",\"type\":\"text\",\"version\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed fugit eos similique minus in dolores officia\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"link\",\"version\":1,\"rel\":null,\"target\":\"_blank\",\"title\":null,\"url\":\"https://www.loremipzum.com/\"},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\".\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Est maxime excepturi 33 totam assumenda et temporibus maxime.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Et eligendi perferendis rem pariatur galisum qui ullam sequi.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":2},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Qui quia ducimus non facilis architecto et illo voluptatum?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":3}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"list\",\"version\":1,\"listType\":\"number\",\"start\":1,\"tag\":\"ol\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Aut omnis molestiae vel amet molestiae et earum earum ea aliquid maxime vel ipsum dolor et magni omnis.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"quote\",\"version\":1},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Aut similique necessitatibus hic illum numquam ab facere velit.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h3\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed numquam officia in quaerat reprehenderit \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":1,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Est facilis et dolorem similique est praesentium ipsa est voluptatum optio\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" vel dolores eligendi. Sit dolore quibusdam qui nobis dolorumAut galisum ex dolorem excepturi aut impedit quia ut amet repellendus. Qui consequatur nobisUt soluta sed ipsam repellat At consequatur ullam sit autem nihil sit reprehenderit quisquam ut placeat dolorum. Cum laborum maxime qui fuga modi \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Et laudantium est dolorem accusantium\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" ut doloremque magnam aut delectus molestias eum modi sequi! Et optio temporeAb dolores non blanditiis unde sit voluptas galisum rem eveniet consequatur aut expedita autem ex quaerat nesciunt. Sit provident architecto aut rerum officiiset eveniet. Ut consequatur aliquamUt incidunt ex autem expedita est quisquam quisquam ex consequuntur veniam. Hic blanditiis assumenda aut omnis inventoreest voluptate. 33 consequatur culpaEt voluptas hic autem corrupti non distinctio galisum?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[],\"direction\":null,\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Qui molestiae provident ea velit labore et dolorem quasi.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed temporibus vitae et soluta rerum sit natus cupiditate aut sequi nemo.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":2},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed illo libero a dolores quas.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":3},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Rem iusto sapiente in maxime autem?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":4},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed accusantium possimus quo illo quod.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":5}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"list\",\"version\":1,\"listType\":\"bullet\",\"start\":1,\"tag\":\"ul\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"A commodi rerum ut fuga quod.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h4\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Ut dolorem culpa ut eius velitaut tempore? Ad voluptas odio \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eos voluptas non soluta omnis\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\". Et omnis quod et obcaecati magnirem facilis. Qui possimus laborum qui ullam voluptatemUt expedita et quia quod sit aspernatur galisum! Qui eveniet mollitiaQuo modi non voluptate sunt non necessitatibus sapiente est velit voluptatibus ut iure sint et molestias quia? Ut dolor excepturiEum iste et voluptatem consequatur et voluptatum minima et cupiditate dolorum. Qui perspiciatis quod non doloribus galisumQui earum est optio quas et magnam quos 33 officiis voluptates. Eum quia nihil in optio consequunturEos porro qui voluptatibus delectus est harum ducimus non nostrum voluptatum. Aut minima voluptate qui quia dictaId libero eum dolore dolorem qui quisquam tempore ex possimus magnam.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eos Quis labore qui voluptate consequatur.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Aut necessitatibus quisquam At laudantium illo eos inventore nihil sed animi reiciendis.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Est sunt necessitatibus quo cumque doloribus.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eum repellendus cumque eos magni sapiente et deleniti animi.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"root\",\"version\":1}},\"isCard\":\"\"}",
                  "element-type": "lexical"
                },
                "trackingId": "e06e2735-a29d-44a6-8d01-8836dd1ca578",
                "created_at": "2025-08-26 01:44:27.077009+00",
                "updated_at": "2025-08-29 19:27:10.679262+00",
                "created_by": null,
                "updated_by": null
              }
            ],
            "section_groups": [
              {
                "name": "content",
                "index": 0,
                "theme": "content",
                "position": "content"
              }
            ],
            "draft_section_groups": [
              {
                "name": "default",
                "index": 0,
                "theme": "content",
                "position": "content"
              }
            ],
            "app": "avail",
            "type": "8b636b33-04f4-4500-b88a-06bb5612b6a2",
            "description": null,
            "navOptions": null,
            "hide_in_nav": null,
            "updated_at": "2025-08-29 19:27:43.785753+00",
            "created_at": "2025-08-26 01:44:08.928005+00",
            "filters": null,
            "sidebar": null,
            "theme": null
          },
          {
            "id": "1437077",
            "index": "1",
            "title": "Projects",
            "icon": "",
            "url_slug": "projects"
          },
          {
            "id": "1437079",
            "index": "8",
            "title": "Project One",
            "icon": "",
            "url_slug": "project_one",
            "parent": "1437077"
          },
          {
            "id": "1437075",
            "index": "2",
            "title": "Layout",
            "icon": "Settings",
            "url_slug": "layout",
            "parent": null,
            "history": [],
            "sections": [
              {
                "id": "1441063",
                "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|cms-section",
                "group": "default",
                "element": {
                  "element-data": "{\"bgColor\":\"rgba(0,0,0,0)\",\"text\":{\"root\":{\"children\":[{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eum corrupti praesentium non dignissimos excepturi aut quisquam animi?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h1\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Lorem ipsum dolor sit amet. Et itaque laboreNon dolorum et velit sequi vel enim facilis ut incidunt iusto qui amet molestiae. Aut recusandae commodiCum iste sed quia nesciunt et ipsum voluptas ut necessitatibus rerum est voluptatem repellat? Eum quis animi sit repudiandae aliquidUt molestiae et quas perferendis. Sed rerum nisiUt fugit est incidunt voluptatem est magni eligendi et totam explicabo! Qui harum libero \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Ab tempore\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" eum doloribus iste. 33 nulla minus et repellat eaquequo quia At neque iure aut galisum veritatis. At cumque quia et quia galisum \",\"type\":\"text\",\"version\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eum deleniti qui odio laboriosam et dolores adipisci\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"link\",\"version\":1,\"rel\":null,\"target\":\"_blank\",\"title\":null,\"url\":\"https://www.loremipzum.com/\"},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\".\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Qui magni ratione aut similique laudantium non quod omnis.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h2\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Id fugiat voluptas sit enim assumendaAd modi est facilis enim et iusto dolorem ad neque beatae ut enim voluptas! Id internos porro est dolore sintEt internos non obcaecati incidunt ut iusto reprehenderit. Est sunt tenetur \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Ex quos non fuga nihil eum quae laboriosam\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" eos dolor itaque nam omnis quam. Ea dolorum quae id autem assumendaeos similique ea asperiores consequatur 33 perspiciatis dolorem. Est sequi sintUt velit vel incidunt minima in voluptas excepturi est sint autem. Sed distinctio doloribus qui molestiae laborumet similique. 33 illo aperiam ut veniam maiores \",\"type\":\"text\",\"version\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed fugit eos similique minus in dolores officia\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"link\",\"version\":1,\"rel\":null,\"target\":\"_blank\",\"title\":null,\"url\":\"https://www.loremipzum.com/\"},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\".\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Est maxime excepturi 33 totam assumenda et temporibus maxime.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Et eligendi perferendis rem pariatur galisum qui ullam sequi.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":2},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Qui quia ducimus non facilis architecto et illo voluptatum?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":3}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"list\",\"version\":1,\"listType\":\"number\",\"start\":1,\"tag\":\"ol\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Aut omnis molestiae vel amet molestiae et earum earum ea aliquid maxime vel ipsum dolor et magni omnis.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"quote\",\"version\":1},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Aut similique necessitatibus hic illum numquam ab facere velit.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h3\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed numquam officia in quaerat reprehenderit \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":1,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Est facilis et dolorem similique est praesentium ipsa est voluptatum optio\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" vel dolores eligendi. Sit dolore quibusdam qui nobis dolorumAut galisum ex dolorem excepturi aut impedit quia ut amet repellendus. Qui consequatur nobisUt soluta sed ipsam repellat At consequatur ullam sit autem nihil sit reprehenderit quisquam ut placeat dolorum. Cum laborum maxime qui fuga modi \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Et laudantium est dolorem accusantium\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" ut doloremque magnam aut delectus molestias eum modi sequi! Et optio temporeAb dolores non blanditiis unde sit voluptas galisum rem eveniet consequatur aut expedita autem ex quaerat nesciunt. Sit provident architecto aut rerum officiiset eveniet. Ut consequatur aliquamUt incidunt ex autem expedita est quisquam quisquam ex consequuntur veniam. Hic blanditiis assumenda aut omnis inventoreest voluptate. 33 consequatur culpaEt voluptas hic autem corrupti non distinctio galisum?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[],\"direction\":null,\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Qui molestiae provident ea velit labore et dolorem quasi.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed temporibus vitae et soluta rerum sit natus cupiditate aut sequi nemo.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":2},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed illo libero a dolores quas.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":3},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Rem iusto sapiente in maxime autem?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":4},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed accusantium possimus quo illo quod.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":5}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"list\",\"version\":1,\"listType\":\"bullet\",\"start\":1,\"tag\":\"ul\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"A commodi rerum ut fuga quod.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h4\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Ut dolorem culpa ut eius velitaut tempore? Ad voluptas odio \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eos voluptas non soluta omnis\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\". Et omnis quod et obcaecati magnirem facilis. Qui possimus laborum qui ullam voluptatemUt expedita et quia quod sit aspernatur galisum! Qui eveniet mollitiaQuo modi non voluptate sunt non necessitatibus sapiente est velit voluptatibus ut iure sint et molestias quia? Ut dolor excepturiEum iste et voluptatem consequatur et voluptatum minima et cupiditate dolorum. Qui perspiciatis quod non doloribus galisumQui earum est optio quas et magnam quos 33 officiis voluptates. Eum quia nihil in optio consequunturEos porro qui voluptatibus delectus est harum ducimus non nostrum voluptatum. Aut minima voluptate qui quia dictaId libero eum dolore dolorem qui quisquam tempore ex possimus magnam.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eos Quis labore qui voluptate consequatur.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Aut necessitatibus quisquam At laudantium illo eos inventore nihil sed animi reiciendis.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Est sunt necessitatibus quo cumque doloribus.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eum repellendus cumque eos magni sapiente et deleniti animi.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"root\",\"version\":1}},\"isCard\":\"\"}",
                  "element-type": "lexical"
                },
                "trackingId": "e06e2735-a29d-44a6-8d01-8836dd1ca578",
                "created_at": "2025-08-29 19:27:15.08844+00",
                "updated_at": "2025-08-29 19:27:15.08844+00",
                "created_by": null,
                "updated_by": null
              }
            ],
            "published": null,
            "has_changes": false,
            "draft_sections": [],
            "section_groups": [
              {
                "name": "content",
                "index": 0,
                "theme": "content",
                "position": "content"
              }
            ],
            "draft_section_groups": [
              {
                "name": "default",
                "index": 0,
                "theme": "content",
                "position": "content"
              }
            ],
            "app": "avail",
            "type": "8b636b33-04f4-4500-b88a-06bb5612b6a2",
            "description": null,
            "navOptions": null,
            "hide_in_nav": null,
            "updated_at": "2025-08-29 19:27:43.785753+00",
            "created_at": "2025-08-26 01:44:08.928005+00",
            "filters": null,
            "sidebar": null,
            "theme": null
          },
          {
            "id": "1437075",
            "index": "2",
            "title": "Layout",
            "icon": "Settings",
            "parent": null,
            "history": [],
            "sections": [
              {
                "id": "1441063",
                "ref": "avail+8b636b33-04f4-4500-b88a-06bb5612b6a2|cms-section",
                "group": "default",
                "element": {
                  "element-data": "{\"bgColor\":\"rgba(0,0,0,0)\",\"text\":{\"root\":{\"children\":[{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eum corrupti praesentium non dignissimos excepturi aut quisquam animi?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h1\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Lorem ipsum dolor sit amet. Et itaque laboreNon dolorum et velit sequi vel enim facilis ut incidunt iusto qui amet molestiae. Aut recusandae commodiCum iste sed quia nesciunt et ipsum voluptas ut necessitatibus rerum est voluptatem repellat? Eum quis animi sit repudiandae aliquidUt molestiae et quas perferendis. Sed rerum nisiUt fugit est incidunt voluptatem est magni eligendi et totam explicabo! Qui harum libero \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Ab tempore\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" eum doloribus iste. 33 nulla minus et repellat eaquequo quia At neque iure aut galisum veritatis. At cumque quia et quia galisum \",\"type\":\"text\",\"version\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eum deleniti qui odio laboriosam et dolores adipisci\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"link\",\"version\":1,\"rel\":null,\"target\":\"_blank\",\"title\":null,\"url\":\"https://www.loremipzum.com/\"},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\".\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Qui magni ratione aut similique laudantium non quod omnis.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h2\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Id fugiat voluptas sit enim assumendaAd modi est facilis enim et iusto dolorem ad neque beatae ut enim voluptas! Id internos porro est dolore sintEt internos non obcaecati incidunt ut iusto reprehenderit. Est sunt tenetur \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Ex quos non fuga nihil eum quae laboriosam\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" eos dolor itaque nam omnis quam. Ea dolorum quae id autem assumendaeos similique ea asperiores consequatur 33 perspiciatis dolorem. Est sequi sintUt velit vel incidunt minima in voluptas excepturi est sint autem. Sed distinctio doloribus qui molestiae laborumet similique. 33 illo aperiam ut veniam maiores \",\"type\":\"text\",\"version\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed fugit eos similique minus in dolores officia\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"link\",\"version\":1,\"rel\":null,\"target\":\"_blank\",\"title\":null,\"url\":\"https://www.loremipzum.com/\"},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\".\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Est maxime excepturi 33 totam assumenda et temporibus maxime.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Et eligendi perferendis rem pariatur galisum qui ullam sequi.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":2},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Qui quia ducimus non facilis architecto et illo voluptatum?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":3}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"list\",\"version\":1,\"listType\":\"number\",\"start\":1,\"tag\":\"ol\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Aut omnis molestiae vel amet molestiae et earum earum ea aliquid maxime vel ipsum dolor et magni omnis.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"quote\",\"version\":1},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Aut similique necessitatibus hic illum numquam ab facere velit.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h3\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed numquam officia in quaerat reprehenderit \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":1,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Est facilis et dolorem similique est praesentium ipsa est voluptatum optio\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" vel dolores eligendi. Sit dolore quibusdam qui nobis dolorumAut galisum ex dolorem excepturi aut impedit quia ut amet repellendus. Qui consequatur nobisUt soluta sed ipsam repellat At consequatur ullam sit autem nihil sit reprehenderit quisquam ut placeat dolorum. Cum laborum maxime qui fuga modi \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Et laudantium est dolorem accusantium\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\" ut doloremque magnam aut delectus molestias eum modi sequi! Et optio temporeAb dolores non blanditiis unde sit voluptas galisum rem eveniet consequatur aut expedita autem ex quaerat nesciunt. Sit provident architecto aut rerum officiiset eveniet. Ut consequatur aliquamUt incidunt ex autem expedita est quisquam quisquam ex consequuntur veniam. Hic blanditiis assumenda aut omnis inventoreest voluptate. 33 consequatur culpaEt voluptas hic autem corrupti non distinctio galisum?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[],\"direction\":null,\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Qui molestiae provident ea velit labore et dolorem quasi.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":1},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed temporibus vitae et soluta rerum sit natus cupiditate aut sequi nemo.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":2},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed illo libero a dolores quas.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":3},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Rem iusto sapiente in maxime autem?\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":4},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Sed accusantium possimus quo illo quod.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"listitem\",\"version\":1,\"value\":5}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"list\",\"version\":1,\"listType\":\"bullet\",\"start\":1,\"tag\":\"ul\"},{\"children\":[],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"A commodi rerum ut fuga quod.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"heading\",\"version\":1,\"tag\":\"h4\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Ut dolorem culpa ut eius velitaut tempore? Ad voluptas odio \",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":2,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eos voluptas non soluta omnis\",\"type\":\"text\",\"version\":1},{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\". Et omnis quod et obcaecati magnirem facilis. Qui possimus laborum qui ullam voluptatemUt expedita et quia quod sit aspernatur galisum! Qui eveniet mollitiaQuo modi non voluptate sunt non necessitatibus sapiente est velit voluptatibus ut iure sint et molestias quia? Ut dolor excepturiEum iste et voluptatem consequatur et voluptatum minima et cupiditate dolorum. Qui perspiciatis quod non doloribus galisumQui earum est optio quas et magnam quos 33 officiis voluptates. Eum quia nihil in optio consequunturEos porro qui voluptatibus delectus est harum ducimus non nostrum voluptatum. Aut minima voluptate qui quia dictaId libero eum dolore dolorem qui quisquam tempore ex possimus magnam.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eos Quis labore qui voluptate consequatur.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Aut necessitatibus quisquam At laudantium illo eos inventore nihil sed animi reiciendis.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Est sunt necessitatibus quo cumque doloribus.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"},{\"children\":[{\"detail\":0,\"format\":0,\"mode\":\"normal\",\"style\":\"\",\"text\":\"Eum repellendus cumque eos magni sapiente et deleniti animi.\",\"type\":\"text\",\"version\":1}],\"direction\":\"ltr\",\"format\":\"start\",\"indent\":0,\"type\":\"paragraph\",\"version\":1,\"textFormat\":0,\"textStyle\":\"\"}],\"direction\":\"ltr\",\"format\":\"\",\"indent\":0,\"type\":\"root\",\"version\":1}},\"isCard\":\"\"}",
                  "element-type": "lexical"
                },
                "trackingId": "e06e2735-a29d-44a6-8d01-8836dd1ca578",
                "created_at": "2025-08-29 19:27:15.08844+00",
                "updated_at": "2025-08-29 19:27:15.08844+00",
                "created_by": null,
                "updated_by": null
              }
            ],
            "url_slug": "layout",
            "published": null,
            "has_changes": false,
            "draft_sections": [],
            "section_groups": [
              {
                "name": "content",
                "index": 0,
                "theme": "content",
                "position": "content"
              }
            ],
            "draft_section_groups": [
              {
                "name": "default",
                "index": 0,
                "theme": "content",
                "position": "content"
              }
            ],
            "app": "avail",
            "type": "8b636b33-04f4-4500-b88a-06bb5612b6a2",
            "description": null,
            "navOptions": null,
            "hide_in_nav": null,
            "updated_at": "2025-08-29 19:27:43.785753+00",
            "created_at": "2025-08-26 01:44:08.928005+00",
            "filters": null,
            "sidebar": null,
            "theme": null
          }
        ]
      }
    },
    "Input": {
      "doc_name": "example 1",
      "type": "text",
      "placeholder": "Please Enter value..."
    },
    "Select": {
      "options": [
        {
          "label": "Option 1",
          "value": 1
        },
        {
          "label": "Option 2",
          "value": 2
        },
        {
          "label": "Option 3",
          "value": 3
        },
        {
          "label": "Option 4",
          "value": 4
        }
      ],
      "multiple": false
    },
    "Table": {
      "columns": [
        {
          "name": "first_name",
          "display_name": "First Name",
          "show": true,
          "type": "text"
        },
        {
          "name": "last_name",
          "display_name": "Last Name",
          "show": true,
          "type": "text"
        },
        {
          "name": "email",
          "display_name": "Email Address",
          "show": true,
          "type": "text"
        },
        {
          "name": "city",
          "display_name": "City",
          "show": true,
          "type": "text"
        }
      ],
      "data": [
        {
          "first_name": "Alice",
          "last_name": "Johnson",
          "email": "alice.johnson@example.com",
          "city": "New York"
        },
        {
          "first_name": "Bob",
          "last_name": "Smith",
          "email": "bob.smith@example.com",
          "city": "Los Angeles"
        },
        {
          "first_name": "Carol",
          "last_name": "Davis",
          "email": "carol.davis@example.com",
          "city": "Chicago"
        },
        {
          "first_name": "David",
          "last_name": "Brown",
          "email": "david.brown@example.com",
          "city": "Houston"
        }
      ]
    },
    "Card": [
      {
        "columns": [
          {
            "name": "first_name",
            "display_name": "First Name",
            "show": true,
            "type": "text"
          },
          {
            "name": "last_name",
            "display_name": "Last Name",
            "show": true,
            "type": "text"
          },
          {
            "name": "email",
            "display_name": "Email Address",
            "show": true,
            "type": "text"
          },
          {
            "name": "city",
            "display_name": "City",
            "show": true,
            "type": "text"
          }
        ],
        "data": [
          {
            "first_name": "Alice",
            "last_name": "Johnson",
            "email": "alice.johnson@example.com",
            "city": "New York"
          },
          {
            "first_name": "Bob",
            "last_name": "Smith",
            "email": "bob.smith@example.com",
            "city": "Los Angeles"
          },
          {
            "first_name": "Carol",
            "last_name": "Davis",
            "email": "carol.davis@example.com",
            "city": "Chicago"
          },
          {
            "first_name": "David",
            "last_name": "Brown",
            "email": "david.brown@example.com",
            "city": "Houston"
          }
        ],
        "display": {
          "compactView": true
        }
      },
      {
        "columns": [
          {
            "name": "first_name",
            "display_name": "First Name",
            "show": true,
            "type": "text"
          },
          {
            "name": "last_name",
            "display_name": "Last Name",
            "show": true,
            "type": "text"
          },
          {
            "name": "email",
            "display_name": "Email Address",
            "show": true,
            "type": "text"
          },
          {
            "name": "city",
            "display_name": "City",
            "show": true,
            "type": "text"
          }
        ],
        "data": [
          {
            "first_name": "Alice",
            "last_name": "Johnson",
            "email": "alice.johnson@example.com",
            "city": "New York"
          },
          {
            "first_name": "Bob",
            "last_name": "Smith",
            "email": "bob.smith@example.com",
            "city": "Los Angeles"
          },
          {
            "first_name": "Carol",
            "last_name": "Davis",
            "email": "carol.davis@example.com",
            "city": "Chicago"
          },
          {
            "first_name": "David",
            "last_name": "Brown",
            "email": "david.brown@example.com",
            "city": "Houston"
          }
        ],
        "display": {
          "compactView": false
        }
      }
    ],
    "Graph": [
      {
        "columns": [
          {
            "name": "month",
            "display_name": "Month",
            "type": "text",
            "xAxis": true,
            "show": true
          },
          {
            "name": "sales",
            "display_name": "Sales ($)",
            "type": "number",
            "yAxis": true,
            "fn": "sum",
            "show": true
          },
          {
            "name": "region",
            "display_name": "Region",
            "type": "text"
          }
        ],
        "data": [
          {
            "month": "January",
            "sales": 12000,
            "region": "North"
          },
          {
            "month": "February",
            "sales": 15000,
            "region": "South"
          },
          {
            "month": "March",
            "sales": 13000,
            "region": "East"
          },
          {
            "month": "April",
            "sales": 17000,
            "region": "West"
          },
          {
            "month": "May",
            "sales": 16000,
            "region": "North"
          }
        ],
        "display": {
          "graphType": "BarGraph",
          "groupMode": "stacked",
          "orientation": "vertical",
          "showAttribution": true,
          "title": {
            "title": "",
            "position": "start",
            "fontSize": 32,
            "fontWeight": "bold"
          },
          "description": "",
          "bgColor": "#ffffff",
          "textColor": "#000000",
          "height": 300,
          "margins": {
            "marginTop": 20,
            "marginRight": 20,
            "marginBottom": 50,
            "marginLeft": 100
          },
          "legend": {
            "show": true,
            "label": ""
          },
          "tooltip": {
            "show": true,
            "fontSize": 12
          }
        }
      }
    ],
    "Modal": {
      "children": {
        "type": "div",
        "key": null,
        "props": {
          "children": "modal content"
        },
        "_owner": null,
        "_store": {}
      },
      "open": true
    },
    "SideNav": {
      "menuItems": [
        {
          "name": "Nav Item 1",
          "to": "/one"
        },
        {
          "name": "Nav Item 2",
          "to": "/two"
        },
        {
          "name": "Nav Item 3",
          "to": "/three"
        },
        {
          "name": "Nav Item 4",
          "to": "/four"
        },
        {
          "name": "Nav Item 5",
          "to": "/five"
        }
      ]
    },
    "TopNav": {
      "menuItems": [
        {
          "name": "Nav Item 1",
          "to": "/one"
        },
        {
          "name": "Nav Item 2",
          "to": "/two"
        },
        {
          "name": "Nav Item 3",
          "to": "/three"
        },
        {
          "name": "Nav Item 4",
          "to": "/four"
        },
        {
          "name": "Nav Item 5",
          "to": "/five"
        }
      ]
    },
    "Icon": [
      {
        "icon": "Default"
      },
      {
        "icon": "ArrowDown"
      }
    ],
    "Button": [
      {
        "type": "default",
        "children": "Button",
        "doc_name": "Default Button"
      },
      {
        "type": "plain",
        "children": "Button",
        "doc_name": "Plain Button"
      },
      {
        "type": "active",
        "children": "Button",
        "doc_name": "Active Button"
      },
      {
        "type": "inactive",
        "children": "Button",
        "doc_name": "Inactive Button"
      }
    ],
    "Dialog": {
      "size": "lg",
      "open": true,
      "children": {
        "type": "div",
        "key": null,
        "props": {
          "children": "Dialog"
        },
        "_owner": null,
        "_store": {}
      }
    },
    "Label": {
      "text": "Label Text"
    },
    "Popover": {
      "anchor": "bottom"
    },
    "Pill": [
      {
        "color": "orange",
        "text": "text"
      },
      {
        "color": "blue",
        "text": "text"
      }
    ],
    "Menu": {
      "children": {
        "type": "div",
        "key": null,
        "props": {
          "children": "menu btn"
        },
        "_owner": null,
        "_store": {}
      }
    },
    "FieldSet": {
      "themeKey": "field",
      "components": [
        {
          "label": "field 1",
          "description": "this is field 1."
        },
        {
          "label": "field 2",
          "description": "this is field 2."
        }
      ]
    },
    "Switch": [
      {
        "enabled": false,
        "size": "xs",
        "doc_name": "x-small inactive"
      },
      {
        "enabled": true,
        "size": "xs",
        "doc_name": "x-small active"
      },
      {
        "enabled": false,
        "size": "small",
        "doc_name": "small inactive"
      },
      {
        "enabled": true,
        "size": "small",
        "doc_name": "small active"
      },
      {
        "enabled": false,
        "size": "medium",
        "doc_name": "medium inactive"
      },
      {
        "enabled": true,
        "size": "medium",
        "doc_name": "medium active"
      }
    ],
    "Tabs": {
      "tabs": [
        {
          "name": "Tab1"
        },
        {
          "name": "Tab2"
        }
      ]
    },
    "Drawer": {
      "open": true,
      "children": {
        "type": "div",
        "key": null,
        "props": {
          "children": "drawer content"
        },
        "_owner": null,
        "_store": {}
      }
    },
    "Dropdown": [
      {
        "doc_name": "hover",
        "control": {
          "type": "div",
          "key": null,
          "props": {
            "children": "hover me!"
          },
          "_owner": null,
          "_store": {}
        },
        "children": {
          "type": "div",
          "key": null,
          "props": {
            "children": "content"
          },
          "_owner": null,
          "_store": {}
        }
      },
      {
        "doc_name": "click",
        "control": {
          "type": "div",
          "key": null,
          "props": {
            "children": "hover me!"
          },
          "_owner": null,
          "_store": {}
        },
        "children": {
          "type": "div",
          "key": null,
          "props": {
            "children": "content"
          },
          "_owner": null,
          "_store": {}
        },
        "openType": "click"
      }
    ],
    "DeleteModal": {
      "title": "title",
      "prompt": "Prompt",
      "open": true
    },
    "DraggableNav": {
      "themeKey": "nestable",
      "dataItems": [
        {
          "id": 1,
          "index": 0,
          "title": "Parent One",
          "url_slug": "/parent-one"
        },
        {
          "id": 2,
          "index": 1,
          "title": "Child One A",
          "url_slug": "/parent-one/child-a",
          "parent": 1
        },
        {
          "id": 3,
          "index": 2,
          "title": "Child One B",
          "url_slug": "/parent-one/child-b",
          "parent": 1
        },
        {
          "id": 4,
          "index": 3,
          "title": "Parent Two",
          "url_slug": "/parent-two"
        },
        {
          "id": 5,
          "index": 4,
          "title": "Child Two A",
          "url_slug": "/parent-two/child-a",
          "parent": 4
        },
        {
          "id": 6,
          "index": 5,
          "title": "Parent Three",
          "url_slug": "/parent-three"
        },
        {
          "id": 7,
          "index": 6,
          "title": "Child Three A",
          "url_slug": "/parent-three/child-a",
          "parent": 6
        },
        {
          "id": 8,
          "index": 7,
          "title": "Child Three B",
          "url_slug": "/parent-three/child-b",
          "parent": 6
        }
      ]
    },
    "Pagination": {
      "themeKey": "table",
      "totalLength": 100,
      "pageSize": 10,
      "usePagination": true,
      "currentPage": 0
    },
    "NavigableMenu": []
  }
}

export default { ...availTheme, pages: withLegacyPages(availTheme.pages), datasets: withLegacyDatasets(availTheme.datasets) }
