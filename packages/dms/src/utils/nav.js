// Shared nav-item shaping — turns authored nav entries (page dataItems or a
// theme's navOptions.*.navItems) into the {name, path, icon, className,
// subMenus} shape SideNav/TopNav render. Lives in utils/ so every pattern can
// consume it (cross-pattern imports are forbidden); the page pattern binds its
// section-aware in-page rail via `getInPageMenuItems`, other patterns take the
// default (no in-page children).

import { matchRoutes } from 'react-router';
import { resolveSubdomainPath } from './subdomainPath';

// An already-absolute destination (a resolved `sub://` cross-subdomain link, or an
// author-supplied http(s)/protocol-relative URL) must NOT be treated as a slug
// relative to the pattern's baseUrl. react-router's Link handles the rest: it
// compares origins and renders a plain anchor for a different one, so a nav item
// pointing at another product's subdomain does a normal full page navigation.
export const ABSOLUTE_URL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

// `rootPath` items resolve to a FULL URL on the viewer's own origin (owner call
// 2026-08-26: cross-pattern nav links must be absolute, not relative) — the
// destination is another pattern's document, so the link leaves the SPA as a
// normal page load and stays subdomain-correct (a county subdomain links into
// its own county plan). SSR renders the bare root path; hydration upgrades it.
const toRootUrl = (slugOrPath) => {
    const path = `/${`${slugOrPath}`.replace(/^\//, '')}`;
    return typeof window === 'undefined' ? path : `${window.location.origin}${path}`;
};

// A nav row's destination. Shared by `dataItemsNav` (top level) and `getChildNav`
// (children) because the two hand-written copies had already drifted: children never
// got the ABSOLUTE_URL or `sub://` branches, so an authored child pointing at another
// site had `baseUrl` glued to the front and produced a dead link.
// Exported for code that lists pages outside the nav (the PDF exporter), so its paths match the nav's.
export const navPath = (d, baseUrl, edit) => {
    // LINK PAGES (`nav_link`, page.format.js): the page renders no content, it exists
    // only to carry this nav entry. The value is site-absolute by definition — another
    // pattern's page on this host, a `sub://` cross-subdomain target, or a full external
    // URL — so it takes neither the baseUrl nor the /edit prefix. Left as a plain path
    // when it is one (rather than resolved to a full URL the way `rootPath` does), so
    // react-router keeps SPA navigation and SideNav's `useMatch` still highlights it.
    if (d.nav_link) return resolveSubdomainPath(`${d.nav_link}`);

    const url = resolveSubdomainPath(`${d.url_slug || d.path || d.id}`);
    // Absolute destinations leave the app, so they take neither the baseUrl nor the
    // /edit prefix — they are already a complete URL. `rootPath` (authored navItems
    // only) marks another pattern's page — resolved to a full URL on the viewer's
    // origin (see toRootUrl).
    if (ABSOLUTE_URL.test(url)) return url;
    if (d.rootPath) return toRootUrl(url);
    return `${edit ? `${baseUrl}/edit` : baseUrl}${url?.startsWith('/') ? `` : `/`}${url}`;
};

export function getChildNav(item, dataItems, baseUrl = '', edit, getInPageMenuItems = () => []) {
    let children = dataItems
        .filter(d => item.id && d.parent === item.id)
        .sort((a, b) => a.index - b.index)

    let inPageChildren = getInPageMenuItems(item) || [];
    if (children.length === 0 && inPageChildren?.length === 0) return false
    if (children.length === 0 && inPageChildren?.length !== 0) return inPageChildren;

    const childrenToReturn = children
        .filter(d => !d?.hide_in_nav)
        .map((d, i) => {
        let item = {
            id: d.id,
            path: navPath(d, baseUrl, edit),
            // pages carry `title`; authored nav items (a theme's navOptions.*.navItems)
            // carry `name`, like the top level reads. With `title` alone an authored
            // sub-link had no name and the `.filter(d => d.name)` below dropped it.
            name: d.title || d.name,
            description: d.description,
            hideInNav: d.hide_in_nav
        }
        if(d?.icon && d?.icon !== 'none') {
                item.icon = d.icon
        }
        // authored nav items may be gated to groups (Layout's filterNavByGroups)
        if (Array.isArray(d.groups) && d.groups.length) item.groups = d.groups
        const childrenForD = getChildNav(d, dataItems, baseUrl, edit, getInPageMenuItems) || [];
        item.subMenus = childrenForD.filter(d => d.name)

        return item
    })

    return childrenToReturn?.length ? childrenToReturn : inPageChildren;
}

export function dataItemsNav(dataItems, baseUrl = '', edit = false, getInPageMenuItems = () => []) {
    // console.log('dataItemsnav', dataItems)
    // A copy: dataItems may be a theme's navOptions.secondaryNav.navItems, a shared
    // theme object that sorting in place would reorder for every reader.
    return [...dataItems]
        .sort((a, b) => a.index - b.index)
        .filter(d => !d.parent)
        .filter(d => (edit || d.published !== 'draft' ))
        .map((d, i) => {
            // Author-shaped label / section-divider row (e.g. a secondary-nav
            // section header): rendered with a custom className and NO link.
            // Carries no url_slug/path, so don't synthesize a navigable path.
            if (d.noLink || d.type === 'label') {
                const label = {
                    id: d.id,
                    name: `${d.title || d.name || ''}`.trim(),
                    className: d.className,
                    sectionClass: d.sectionClass,
                    hideInNav: d.hide_in_nav,
                }
                if (d?.icon && d?.icon !== 'none') label.icon = d.icon
                return label
            }
            let item = {
                id: d.id,
                path: navPath(d, baseUrl, edit),
                name: `${d.title || d.name} ${d.published === 'draft' ? '*' : ''}`,
                description: d.description,
                hideInNav: d.hide_in_nav
            }
            if(d?.icon && d?.icon !== 'none') {
                item.icon = d.icon
            }
            if (Array.isArray(d.groups) && d.groups.length) item.groups = d.groups
            // BC passthrough: author-supplied styling for a link row (the design's
            // icon+label rows). Standard page dataItems set neither, so unaffected.
            if (d.className) item.className = d.className
            if (d.sectionClass) item.sectionClass = d.sectionClass

            if (getChildNav(item, dataItems, baseUrl, edit, getInPageMenuItems)) {
                item.subMenus = getChildNav(d, dataItems, baseUrl, edit, getInPageMenuItems).filter(d => d.name)
            }

            return item
        })
    //return dataItems
}

// The nav items for a depth of the menu: level 1 is the whole tree; deeper levels are the sub-menu of the
// item the current path is under (Layout's resolveNav).
// Per-item group gating (Pattern Editor → Menus): an item with `groups` shows only to
// a user in at least one of them; items without show to everyone, signed in or not.
// The same rule as the user menu's links (patterns/page/components/userMenu.jsx). It
// hides the link only: the page behind it is still judged by its own permissions.
// A gated parent takes its sub-items with it.
export function filterNavByGroups(items, userGroups = []) {
  if (!Array.isArray(items)) return items;
  const allowed = (it) => !it?.groups?.length || it.groups.some(g => userGroups.includes(g));
  return items.filter(allowed).map(it => (Array.isArray(it.subMenus) && it.subMenus.length
    ? { ...it, subMenus: filterNavByGroups(it.subMenus, userGroups) }
    : it));
}

export function nav2Level(items, level = 1, path, baseUrl = '', navTitle = '') {
  let output = null
  if (level > 1) {
    let relativePath = path.endsWith('/edit') ? path.replace('/edit', '') : path.replace('/edit/', '/')
    if (baseUrl && relativePath.startsWith(baseUrl)) {
      relativePath = relativePath.slice(baseUrl.length)
    }
    let levelPath = baseUrl + '/' + relativePath.split('/').filter(d => d).filter((d, i) => i < level - 1).join('/')
    let matchItems = items.map(d => ({
      ...d, path: d?.path?.endsWith('/edit') ? d?.path?.replace('/edit', '') : d?.path?.replace('/edit/', '/')
    }))
    let matches = matchRoutes(matchItems, { pathname: levelPath })
    output = matches?.[0]?.route?.subMenus || []
    if (navTitle && matches?.[0]?.route?.name) {
      output = [{ name: matches?.[0]?.route?.name, path: matches?.[0]?.route?.path, className: navTitle }, ...output]
    }
  }
  return output || items
}
