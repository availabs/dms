import React from "react";
import {merge, cloneDeep} from "lodash-es"

import {getComponentTheme, ThemeContext} from '../useTheme.js';
import layoutTheme from './Layout.theme';
import { AuthContext } from '../../patterns/auth/context';
import { filterNavByGroups } from '../../utils/nav';
/*
  // Example
  <Layout
      navItems={menuItems}
      secondNav={menuItemsSecondNav}
      headerChildren={getSectionGroups('top')}
      footerChildren={getSectionGroups('bottom')}
  >
      {getSectionGroups('content')}
  </Layout>
*/


//--- Components and Widgets ------
import TopNav from './TopNav';
import SideNav, { SideNavMobile } from './SideNav';

//--------------
// Widgets
// -------------
const NoComp = () => <div className='h-12'/>
// A slot entry may be limited to groups ({ type, options, groups }), as a nav link can.
const getMenu = (menu = [], widgets = {}, userGroups = []) => {
    return <>{(filterNavByGroups(menu, userGroups) || []).map((widget, i) => getWidget(widget, i, widgets))}</>
}
const getWidget = ({type, options = {}}, index, widgets = {}) => {
    let Comp = widgets?.[type]?.component || NoComp
    return <Comp key={index} {...options} />
}
//-------------------------------------------------

const Layout = ({
                    children,
                    headerChildren,
                    footerChildren,
                    navItems = [],
                    secondNav,
                    resolveNav,
                    activeStyle: activeStyleForLayout,
                    sideNavActiveStyle,
                    topNavActiveStyle
                }) => {

    const {theme: defaultTheme} = React.useContext(ThemeContext);
    const {sideNav = {}, topNav = {}, activeStyle, headerPosition} = cloneDeep(defaultTheme?.layout.options) || {}
    // Where the page's `header` bands (headerChildren) go (design_to_live_page_round_2.md, P1):
    //   'below_nav'  between the site nav and the content: under the top nav, or at the top of the content
    //                column beside a side nav. The library default (Layout.theme.jsx), so a site whose pattern
    //                takes its layout options from its theme gets it.
    //   anything else ('above_nav', or unset: a pattern that stored its layout options before this option
    //                existed) — the old order, above every wrapper and the nav, full-bleed. The lab's sites with
    //                header bands (MitigateNY, WCDB, TransportNY) keep it.
    const headerBelowNav = headerPosition === 'below_nav'
    const topNavShown = topNav.size !== 'none'
    const theme = getComponentTheme(defaultTheme, 'layout', activeStyleForLayout || activeStyle)
    // A page's "Page Background" setting (settingsPane.jsx) is stored at item.theme.page.container
    // and merged into defaultTheme.page.container per-page. It overrides the layout style's
    // outerWrapper, which otherwise only carries the site-wide default background.
    const outerWrapper = defaultTheme?.page?.container || theme?.outerWrapper;
    //merge(cloneDeep(defaultTheme?.layout?.styles?.[activeStyle || 0] || defaultTheme))
    const widgets = defaultTheme?.widgets || {}
    // Nav items gated to groups (utils/nav.js filterNavByGroups) follow the viewer, or
    // the user an admin is viewing as (patterns/auth/providers.jsx).
    const { user, viewAsUser } = React.useContext(AuthContext) || {}
    const viewerGroups = (viewAsUser ?? user)?.groups || []
    // console.log('Theme', theme, sideNav, activeStyle)
    const navs = (nav) => {
        return {
            "main": filterNavByGroups((resolveNav
                    ? resolveNav(+nav.navDepth, nav?.navTitle)
                    : navItems
            ).filter(page => !page.hideInNav), viewerGroups),
            "secondary": filterNavByGroups(secondNav, viewerGroups)
        }
    }

    // console.log('Layout', topNav, navs[topNav?.nav])
    return (
        // data-dms-topnav / data-dms-sidenav say which navs the layout draws, so a theme class can follow them:
        // a band capped and left-aligned to hug a side nav (`mr-auto`) adds `in-data-[dms-sidenav=none]:ml-auto`
        // to centre when there is none (otherwise it leaves an empty strip on the right).
        <div className={outerWrapper}
             data-dms-topnav={topNavShown ? 'shown' : 'none'}
             data-dms-sidenav={sideNav.size !== 'none' ? 'shown' : 'none'}>
            {headerBelowNav ? null : headerChildren}
            <div className={theme?.wrapper}>
                <div className={theme?.wrapper2}>
                    {/* data-dms-chrome marks the site's navigation for the PDF exporter, which hides it.
                        display: contents keeps the wrapper out of layout, so the page renders as before. */}
                    {topNavShown && (
                        <div data-dms-chrome="topnav" style={{ display: 'contents' }}>
                            <TopNav
                                activeStyle={topNavActiveStyle || topNav?.activeStyle}
                                leftMenu={getMenu(topNav?.leftMenu, widgets, viewerGroups)}
                                menuItems={navs(topNav)?.[topNav?.nav] || []}
                                rightMenu={getMenu(topNav?.rightMenu, widgets, viewerGroups)}
                            />
                        </div>
                    )}
                    {headerBelowNav && topNavShown ? headerChildren : null}
                    {/* No top nav, but a side nav: below the desktop breakpoint the rail is hidden, so its phone menu
                        (a bar and a drawer) takes the top nav's place, above the rail/page row. */}
                    {topNav.size === 'none' && sideNav.size !== 'none' && (
                        <div data-dms-chrome="sidenav-mobile" style={{ display: 'contents' }}>
                            <SideNavMobile
                                activeStyle={sideNavActiveStyle || sideNav?.activeStyle}
                                topMenu={getMenu(sideNav?.topMenu, widgets, viewerGroups)}
                                menuItems={navs(sideNav)?.[sideNav?.nav] || []}
                                bottomMenu={getMenu(sideNav?.bottomMenu, widgets, viewerGroups)}
                            />
                        </div>
                    )}
                    <div className={`${theme?.wrapper3}`}>
                        {sideNav.size !== 'none' && (
                            <div data-dms-chrome="sidenav" style={{ display: 'contents' }}>
                                <SideNav
                                    activeStyle={sideNavActiveStyle || sideNav?.activeStyle}
                                    topMenu={getMenu(sideNav?.topMenu, widgets, viewerGroups)}
                                    menuItems={navs(sideNav)?.[sideNav?.nav] || []}
                                    bottomMenu={getMenu(sideNav?.bottomMenu, widgets, viewerGroups)}
                                />
                            </div>
                        )}
                        <div className={`${theme?.childWrapper}`}>
                            {headerBelowNav && !topNavShown ? headerChildren : null}
                            {children}
                        </div>
                    </div>
                </div>
            </div>
            {footerChildren}
        </div>
    );
};

export default Layout;
