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
    const {sideNav = {}, topNav = {}, activeStyle} = cloneDeep(defaultTheme?.layout.options) || {}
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
        <div className={outerWrapper}>
            {headerChildren}
            <div className={theme?.wrapper}>
                <div className={theme?.wrapper2}>
                    {/* data-dms-chrome marks the site's navigation for the PDF exporter, which hides it.
                        display: contents keeps the wrapper out of layout, so the page renders as before. */}
                    {topNav.size !== 'none' && (
                        <div data-dms-chrome="topnav" style={{ display: 'contents' }}>
                            <TopNav
                                activeStyle={topNavActiveStyle || topNav?.activeStyle}
                                leftMenu={getMenu(topNav?.leftMenu, widgets, viewerGroups)}
                                menuItems={navs(topNav)?.[topNav?.nav] || []}
                                rightMenu={getMenu(topNav?.rightMenu, widgets, viewerGroups)}
                            />
                        </div>
                    )}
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
