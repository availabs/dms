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
        // an authored link's own opt-in to carry page variables (carryPageVariables below)
        if (d.keepPageVariables) item.keepPageVariables = true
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
            if (d.keepPageVariables) item.keepPageVariables = true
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

// ---------------------------------------------------------------------------------------------
// Links that carry page variables (planning: dms-nav-keep-search-params)
//
// A link carries, from the current address, only the URL page variables its DESTINATION page
// declares, and only when someone opted in:
//   - on the destination's variable (`carry: true` on a `filters` row, "Keep from the previous
//     page" in the Filters pane): every nav link to that page carries it;
//   - on the link (`keepPageVariables`): that link carries every URL variable the destination
//     declares.
// Nothing is carried by default. The rule is written once, in carryPageVariables below.
// ---------------------------------------------------------------------------------------------

const parseFilters = (filters) => {
    if (Array.isArray(filters)) return filters;
    if (typeof filters !== 'string' || !filters) return [];
    try { const parsed = JSON.parse(filters); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
};

const pathKey = (pathname = '') => pathname.replace(/\/+$/, '') || '/';

/**
 * Each page's URL variables, by the page's nav path: `{ [path]: { carry: [keys], url: [keys] } }`.
 * `url` is every variable the page reads from the address; `carry` the ones marked to follow the
 * reader. Pages with no URL variable are left out, so a link to them stays bare.
 */
export const pageVariableIndex = (dataItems = [], baseUrl = '') => {
    const index = {};
    (dataItems || []).forEach(d => {
        if (!d || d.nav_link) return;
        const vars = parseFilters(d.filters).filter(f => f?.useSearchParams && f?.searchKey && !f.derivedFrom);
        if (!vars.length) return;
        const path = navPath(d, baseUrl, false);
        if (ABSOLUTE_URL.test(path)) return;
        index[pathKey(path)] = { url: vars.map(f => f.searchKey), carry: vars.filter(f => f.carry).map(f => f.searchKey) };
    });
    return index;
};

/**
 * `path` with the page variables its destination accepts added from `search` (the current
 * address's query string).
 *   index:    pageVariableIndex's result
 *   link:     this link opted in (`keepPageVariables`): carry every URL variable of the destination
 *   baseUrl:  the pattern's mount, so an `/edit` link finds the same page
 * A value already on the link wins. An absolute or unknown destination is returned unchanged.
 */
export const carryPageVariables = (path, search, index, { link = false, baseUrl = '' } = {}) => {
    if (typeof path !== 'string' || !path || !index || !search || ABSOLUTE_URL.test(path)) return path;
    const hashAt = path.indexOf('#');
    const hash = hashAt === -1 ? '' : path.slice(hashAt);
    const noHash = hashAt === -1 ? path : path.slice(0, hashAt);
    const qAt = noHash.indexOf('?');
    const pathname = qAt === -1 ? noHash : noHash.slice(0, qAt);
    const key = pathKey(pathname);
    const editPrefix = `${baseUrl}/edit`;
    const entry = index[key]
        || (key === editPrefix || key.startsWith(`${editPrefix}/`) ? index[pathKey(`${baseUrl}${key.slice(editPrefix.length)}`)] : undefined);
    if (!entry) return path;
    const keys = link ? entry.url : entry.carry;
    if (!keys?.length) return path;
    const here = new URLSearchParams(search);
    const own = new URLSearchParams(qAt === -1 ? '' : noHash.slice(qAt + 1));
    let added = false;
    keys.forEach(k => {
        const v = here.get(k);
        if (v === null || v === '' || own.has(k)) return;
        own.set(k, v);
        added = true;
    });
    return added ? `${pathname}?${own.toString()}${hash}` : path;
};
