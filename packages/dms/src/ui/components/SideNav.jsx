import React, { useState } from "react";
import { useNavigate, Link, useLocation, matchPath } from "react-router";
import Icon from './Icon'
import Button from './Button'
import { ThemeContext, getComponentTheme } from '../useTheme'
import { ABSOLUTE_URL } from '../../utils/nav'
import { useCarryPageVariables } from '../useCarryPageVariables'
// import menu from "../../patterns/datasets/components/menu";

const NOOP = () => { return {} }

// Below the desktop breakpoint the rail is hidden (`layoutContainer2`'s `max-lg:hidden`), so a layout whose only
// navigation is the side nav (no top nav: an admin pattern) had no way to reach it on a phone. This is that way: a
// bar with a menu button, opening the same rail (its top menu, items and bottom menu, in `sidenavWrapper`'s look) as
// a drawer. Layout renders it in the top nav's place when `topNav.size` is 'none'; it sits above the row that holds
// the rail and the page, so it never squeezes the page sideways. Closes on navigation, Escape or the backdrop.
// Theme keys: mobileBar (which carries the breakpoint: keep it matching layoutContainer2), mobileBarMenu,
// mobileButtonStyle (a UI.Button style), menuOpenIcon, menuCloseIcon, mobileDrawer, mobileBackdrop,
// mobileDrawerPanel, mobileCloseWrapper.
export const SideNavMobile = ({
	activeStyle,
	topMenu = null,
	mainMenu = null,
	bottomMenu = null,
	menuItems = [],
}) => {
	const [open, setOpen] = useState(false);
	const { theme: fullTheme } = React.useContext(ThemeContext);
	const theme = getComponentTheme(fullTheme, 'sidenav', activeStyle);
	const { pathname } = useLocation();
	React.useEffect(() => { setOpen(false); }, [pathname]);
	React.useEffect(() => {
		if (!open) return;
		const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [open]);
	// The bar is sticky, so page content scrolls under it and it needs a solid background. A theme can give it one
	// (`mobileBar`); the default gives none, and the bar takes the background of the nearest ancestor that has one
	// (the page's), so it matches whatever colours the site's theme sets without naming them.
	const barRef = React.useRef(null);
	React.useEffect(() => {
		const bar = barRef.current;
		if (!bar) return;
		const clear = (c) => !c || c === 'transparent' || /^rgba\(.*,\s*0\)$/.test(c);
		bar.style.backgroundColor = '';
		if (!clear(getComputedStyle(bar).backgroundColor)) return;
		for (let el = bar.parentElement; el; el = el.parentElement) {
			const c = getComputedStyle(el).backgroundColor;
			if (!clear(c)) { bar.style.backgroundColor = c; return; }
		}
	}, [theme?.mobileBar]);
	mainMenu = mainMenu ? mainMenu : <VerticalMenu menuItems={menuItems} activeStyle={activeStyle} />;

	return (
		<>
			<div ref={barRef} className={theme?.mobileBar}>
				<Button activeStyle={theme?.mobileButtonStyle} onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open}>
					<Icon icon={theme?.menuOpenIcon || 'Menu'} className='size-5' />
				</Button>
				<div className={theme?.mobileBarMenu}>{topMenu}</div>
			</div>
			{open && (
				<div className={theme?.mobileDrawer} role="dialog" aria-modal="true" aria-label="Menu">
					<div className={theme?.mobileBackdrop} onClick={() => setOpen(false)} />
					<div className={`${theme?.sidenavWrapper} ${theme?.mobileDrawerPanel}`}>
						<div className={theme?.mobileCloseWrapper}>
							<Button activeStyle='iconTool' onClick={() => setOpen(false)} aria-label="Close menu">
								<Icon icon={theme?.menuCloseIcon || 'XMark'} className='size-5' />
							</Button>
						</div>
						<div className={theme?.topMenuWrapper || 'contents'}>{topMenu}</div>
						<nav className={theme?.itemsWrapper}>{mainMenu}</nav>
						<div className={theme?.bottomMenuWrapper}>{bottomMenu}</div>
					</div>
				</div>
			)}
		</>
	);
};

const DesktopSidebar = ({
	menuItems = [],
	topMenu,
	mainMenu,
	bottomMenu,
	toggle,
	open,
	mobile,
	activeStyle,
	subMenuActivate='onClick',
	subMenuStyle,
	...props }) => {
	const { theme: fullTheme } = React.useContext(ThemeContext);
	const theme = getComponentTheme(fullTheme, 'sidenav',activeStyle)
	// console.log('test 123', theme, fullTheme['sidenav'])
	mainMenu = mainMenu ? mainMenu : <VerticalMenu menuItems={menuItems} activeStyle={activeStyle} />

	return (
		<>
      <div className={`${theme?.layoutContainer1}`}>
    		<div className={`${theme?.layoutContainer2}`}>
     			<div className={`${theme?.sidenavWrapper}`}>
        		{/* `topMenuWrapper`: a style's hold on the logo row (the Logo widget draws its own band) */}
        		<div className={theme?.topMenuWrapper || 'contents'}>{topMenu}</div>
    				<nav className={`${theme?.itemsWrapper}`}>
     					{mainMenu}
    				</nav>
    				<div className={theme?.bottomMenuWrapper}>
      				{bottomMenu}
    				</div>
     			</div>
        </div>
      </div>
			{/*mobile === 'side' ? '' :
				<div className={`${theme?.topnavWrapper} md:hidden`}>
			      <div className={`${theme?.topnavContent} justify-between`}>
			        <div>{topMenu}</div>
			        <div className="flex items-center justify-center h-full">
			          <div className={`${theme?.topmenuRightNavContainer}`}>{bottomMenu}</div>


			          <button
			            type="button"
			            className={theme?.mobileButton}
			            onClick={() => toggle(!open)}
			          >
			            <span className="sr-only">Open main menu</span>
			            <div className={`flex justify-center items-center text-2xl`}>
			              <span
			                className={!open ? theme?.menuOpenIcon : theme?.menuCloseIcon}
			              />
			            </div>
			          </button>
			        </div>
			      </div>
			   </div>
			*/}
		</>
	);
};

// The rail itself, from the desktop breakpoint up. The phone menu is SideNavMobile (rendered by Layout). The old
// `mobile` prop's paths (a topnav-style MobileMenu nothing could open, and a drawer with no visible toggle) are gone.
export default function SideNav (props) {
	return <DesktopSidebar {...props} />;
};

export const VerticalMenu = ({ menuItems = [], activeStyle }) => {
  const theme = getComponentTheme(React.useContext(ThemeContext),'layout', activeStyle)
  return menuItems.map((item, i) => (
		<div key={i} className={item.sectionClass}>
  		<SideNavItem
  			key={i}
  			navItem={item}
  			className={item.className}
  			onClick={item.onClick}
        activeStyle={activeStyle}
        // `item.active`: the caller knows the item is current when its path alone can't say
        // (chat's Home is current on every channel, not only at the install's root)
        active={!!item.active}
  			subMenuActivate={theme?.sideNav?.subMenuActivate}
  			subMenus={item?.subMenus || []}
  		/>
		</div>
	))
}

export const SideNavItem = ({
	depth = 0,
	navItem,
	className = null,
	active = false,
	subMenus = [],
	activeStyle,

}) => {
  const { theme: fullTheme } = React.useContext(ThemeContext);
  const theme = getComponentTheme(fullTheme, 'sidenav', activeStyle)
  const subMenuActivate = theme?.subMenuActivate || 'onClick'
  //console.log('sidenavItem', theme)
	const navigate = useNavigate();
	// page variables the destination accepts follow the reader (utils/nav.js carryPageVariables);
	// `To` stays the bare path, which is what the active match compares
	const carry = useCarryPageVariables();

	const To = React.useMemo(() => {
		if (!Array.isArray(navItem?.path)) {
			return [navItem?.path];
		}
		return navItem.path;
	}, [navItem?.path]);

	const { pathname } = useLocation();

	// Absolute destinations (a `rootPath` cross-pattern item resolved to a full URL, or
	// an authored external link) are not router paths, so matchPath can't take them
	// directly. Match same-origin ones by pathname so the item still highlights while
	// you're browsing that section; foreign origins never match.
	const toPathname = React.useCallback((p) => {
		if (!ABSOLUTE_URL.test(p || '')) return p || '';
		try {
			const u = new URL(p, typeof window === 'undefined' ? 'http://x' : window.location.origin);
			return (typeof window === 'undefined' || u.origin === window.location.origin) ? u.pathname : '';
		} catch { return ''; }
	}, []);

	// A leaf item (no subMenus) matches its own path EXACTLY — appending a
	// wildcard would also match every route nested under the same prefix,
	// which for a root-level item (e.g. an admin pattern's "Sites" item,
	// whose own path IS the admin baseUrl and therefore a literal prefix of
	// every other admin page) meant it showed "always active" once the
	// sidenav's active state became visually loud (2026-09-20). A parent
	// header (has subMenus) matches if pathname is under ANY of its
	// children's paths — not just the first, which is what the previous
	// single `subTos[0]` pick actually checked; for a header with no path of
	// its own (e.g. "Auth", which is pure subMenus) that pick landed on
	// `undefined` for its OWN slot and matched literally everything.
	const ownPath = toPathname(To[0]);
	const routeMatch = React.useMemo(() => {
		if (ownPath && matchPath({ path: subMenus.length ? `${ownPath}/*` : ownPath, end: true }, pathname)) {
			return true;
		}
		return subMenus.some(c => {
			const paths = Array.isArray(c.path) ? c.path : (c.path ? [c.path] : []);
			return paths.some(p => {
				const cp = toPathname(p);
				return cp && matchPath({ path: `${cp}/*`, end: true }, pathname);
			});
		});
	}, [ownPath, subMenus, pathname, toPathname]);

	const linkClasses = theme?.[`navitemSide_level_${depth+1}`] || theme?.navitemSide;
	const activeClasses = theme?.[`navitemSideActive_level_${depth+1}`] || theme?.navitemSideActive

	const isActive = routeMatch || active
	const navClass = isActive ? activeClasses : linkClasses;
  const icon = navItem.icon || theme?.[`forcedIcon_level_${depth + 1}`] || theme?.forcedIcon;

  // `navItem.defaultOpen`: an author can pin a parent header's submenu open
  // regardless of the current route (e.g. admin's "Auth" group) — otherwise
  // unchanged, still gated by subMenuActivate for the onHover case.
  const [showSubMenu, setShowSubMenu] = React.useState(navItem?.defaultOpen || (routeMatch && subMenuActivate !== 'onHover'));

	// Label / section-divider row: an item with no navigable target, no onClick,
	// and no subMenus renders as plain styled text — no Link, no hover chrome.
	// Items with subMenus fall through so the submenu toggle still works.
	// A style's `navLabel` outranks the author's className: labels are usually
	// authored against the wide rail, and a compact/icon rail needs to restyle
	// them (no theme in the codebase set sidenav.navLabel before this, so
	// existing themes keep the className). Forced icons are for giving LINK
	// rows a click glyph in icon-only rails — labels never take them.
	// With neither, a label takes the style's `sectionHeading` (a heading authored in
	// the Pattern Editor's Menus → side nav carries no className), before falling back
	// to a link's text style.
	if (!To[0] && !navItem?.onClick && !subMenus.length) {
		return (
			<div className={theme?.navLabel || className || theme?.sectionHeading || theme?.navItemContent}>
				{!navItem.icon ? null : <Icon icon={navItem.icon} className={theme?.menuIconSide} />}
				{navItem?.name}
			</div>
		);
	}

	return (
			<div className={theme?.subMenuParentWrapper}
        onMouseLeave={() => {
          if (subMenuActivate === 'onHover' && showSubMenu) {
              setShowSubMenu(false)
          }
        }}
				 onMouseEnter={() => {
          if (subMenuActivate === 'onHover' && !showSubMenu) {
              setShowSubMenu(true)
          }
        }}
			>
				<div
					className={`${navClass}`}
				>
					<div className={theme?.[`menuItemWrapper_level_${depth+1}`] || theme?.menuItemWrapper}>
          <div className={theme?.navItemRow}>
						{ !icon ? null : (
								<Icon
									icon={icon}
									className={ isActive
										? (theme?.[`menuIconSideActive_level_${depth+1}`] || theme?.menuIconSideActive)
										: (theme?.[`menuIconSide_level_${depth+1}`] || theme?.menuIconSide)
									}
								/>
              )
            }
							{navItem?.onClick || !To[0] ?
              (<div className={`${theme?.navItemContent} ${theme?.[`navItemContent_level_${depth+1}`]}`}
									onClick={(e) => {
										e.stopPropagation();
										if (navItem?.onClick) return navItem.onClick(To[0]);
										if (To[0]) navigate(carry(To[0], { link: !!navItem?.keepPageVariables, atClick: true }));
									}}
								>
									{navItem?.name}
								</div>) :
								(<Link to={carry(To[0], { link: !!navItem?.keepPageVariables })}
									className={`${className ? className : theme?.navItemContent} ${theme?.[`navItemContent_level_${depth+1}`]}`}
								>
									{navItem?.name}
								</Link>)
							}

							<div
								className={theme?.indicatorWrapper ?? 'pr-2'}
								onClick={() => {
									if (subMenuActivate === 'onClick') {
										//console.log('click ', to )
										// localStorage.setItem(`${to}_toggled`, `${!showSubMenu}`);
										setShowSubMenu(!showSubMenu);
									}
								}}
							>
								{
									subMenus.length ?
										<Icon
											className={theme?.indicatorIconWrapper}
											icon={showSubMenu ? theme?.indicatorIconOpen || 'ArrowRight' : theme?.indicatorIcon || 'ArrowDown'}/>
										: null
								}

							</div>
						</div>
						<div className={theme?.subMenuOuterWrapper}>
						{	subMenus.length ?
								<SubMenu
                depth={depth}
                showSubMenu={showSubMenu}
                subMenuActivate={subMenuActivate}
                active={routeMatch}
                subMenus={subMenus}
                className={className}
                parent={navItem}
                activeStyle={activeStyle}

								/> : ''
						}
						</div>
					</div>
				</div>
			</div>
	);
};

const SubMenu = ({ depth, showSubMenu, subMenus, parent, activeStyle }) => {
  // const { theme: fullTheme  } = React.useContext(CMSContext)
  // const theme = (fullTheme?.['sidenav'] || {})
  const { theme: fullTheme } = React.useContext(ThemeContext);
  const theme = getComponentTheme(fullTheme, 'sidenav', activeStyle)

  if ((!showSubMenu || !subMenus.length)) {
    return null;
  }

  // console.log('subMenu theme', subMenus, theme)

  return (
    <div className={theme?.[`subMenuWrapper_${depth+1}`]}>
      <div className={theme?.subMenuTitle}>{parent.name}</div>
      {subMenus.map((sm, i) => (
					<SideNavItem
						depth={depth+1}
						key={i}
						to={sm.path}
						icon={sm.icon}
						navItem={sm}
						className={sm.className}
						onClick={sm.onClick}
						subMenus={sm.subMenus}
						activeStyle={activeStyle}
					/>
				))}
		</div>
	);
};
