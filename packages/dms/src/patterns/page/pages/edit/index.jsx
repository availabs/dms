import React, {useEffect, useRef} from 'react';
import { Link, Navigate, useNavigate, useLocation, useSearchParams} from "react-router";
import {cloneDeep} from "lodash-es";
import {useImmer} from "use-immer";
import { ThemeContext, mergeTheme, getComponentTheme as getThemeKey } from "../../../../ui/useTheme";
import { errorPageTheme } from "../errorPage.theme";
import { PageStateScreen } from "../../components/PageStatePanel";
import { CMSContext, PageContext, DataSourceContext } from '../../context';
import { MountContext } from '../../../../ui/mountContext';
import { pageVariableIndex } from '../../../../utils/nav';
import {
    sectionsEditBackill, dataItemsNav, nav2Level, mergeFilters, getPageVariableRegistry, detectNavLevel, getInPageNav,
    buildSearchString, updatePageStateFiltersOnSearchParamChange, initNavigateUsingSearchParams, getPageAuthPermissions,
    resolveClearedPageVariables
} from '../_utils'
import SectionGroup from '../../components/sections/sectionGroup'
import SearchButton from '../../components/search'
import LinkPageNotice from '../../components/LinkPageNotice'
import PageControls from './editPane'
import { useRuntimeTailwind } from './useRuntimeTailwind'

function PageEdit ({format, item, dataItems: allDataItems, updateAttribute, attributes, apiLoad, apiUpdate, reqPermissions, busy}) {
	const navigate = useNavigate();
	const [searchParams] = useSearchParams();
	const { pathname = '/edit', search } = useLocation();
	// classes an author types are styled before they're saved (view pages use the site's compiled sheet)
	useRuntimeTailwind();

	const { theme: fullTheme, UI, getComponentTheme } = React.useContext(ThemeContext);
	const {  Menu, baseUrl, user, patternFilters=[], can, authBaseUrl, API_HOST, app } = React.useContext(CMSContext) || {};
	const dataItems = allDataItems.filter(d => !d.authPermissions || can(reqPermissions, { authPermissions: d.authPermissions }));

	const [ pageState, setPageState ] = useImmer({ ...item, filters: getPageVariableRegistry(item, patternFilters) });
	const [ editPane, setEditPane ] = React.useState({ open: false, index: 1, showGrid: false });
	const [ draftDataSources, setDraftDataSources ] = useImmer(item.draft_dataSources || {});

	const dataSourceActions = React.useMemo(() => ({
		dataSources: draftDataSources,

		setDataSource: (id, updater) => {
			setDraftDataSources(draft => {
				if (typeof updater === 'function') {
					updater(draft[id]);
				} else {
					draft[id] = { ...(draft[id] || {}), ...updater };
				}
			});
		},

		removeDataSource: (id) => {
			setDraftDataSources(draft => { delete draft[id]; });
		},

		createDataSource: (config = {}) => {
			const id = `ds-${crypto.randomUUID().slice(0, 8)}`;
			const newSource = { id, name: config.name || 'New Source', ...config };
			setDraftDataSources(draft => { draft[id] = newSource; });
			return id;
		},

		saveDataSources: () => {
			apiUpdate({ data: { id: item.id, draft_dataSources: draftDataSources } });
		},
	}), [draftDataSources, apiUpdate, item.id]);

	const { Layout } = UI;
	const theme = mergeTheme(fullTheme, item?.theme || {});
	// console.log('edit theme merge', fullTheme.layout, item.theme, theme.layout)

	const menuItems = React.useMemo(() => dataItemsNav(dataItems,baseUrl,true), [dataItems]);
	// each page's URL variables, so a link can carry the ones its destination accepts (ui/useCarryPageVariables.js)
	const parentMount = React.useContext(MountContext);
	const mountValue = React.useMemo(
		() => ({ ...parentMount, baseUrl: parentMount?.baseUrl ?? baseUrl, pageVariables: pageVariableIndex(dataItems, baseUrl) }),
		[parentMount, dataItems, baseUrl]);

	const menuItemsSecondNav = React.useMemo(() => {
		let items = dataItemsNav(theme?.navOptions?.secondaryNav?.navItems || [],baseUrl,true)
		return items
	}, [theme?.navOptions?.secondaryNav?.navItems])

	const resolveNav = React.useCallback((navDepth, navTitle) => {
		return nav2Level(menuItems, navDepth, pathname, baseUrl, navTitle)
	}, [menuItems, pathname, baseUrl])

	// console.log('-----------render edit----------------', item.draft_sections.length, item.draft_section_groups.length)

	// const level = item?.index == '999' || theme?.navOptions?.topNav?.nav !== 'main' ? 1 : detectNavLevel(dataItems, baseUrl);
	// const inPageNav = getInPageNav(item, theme);
	// const sectionAttr = attributes?.['sections']?.attributes || {}

	React.useEffect(() => {
		// `/edit` alone opens the first page's editor. An address that names a page that isn't there does
		// not: it shows "This page does not exist" below, not some other page's editor.
		const bareEdit = pathname.replace(/\/+$/, '') === `${baseUrl || ''}/edit`
		if(!item?.url_slug && bareEdit) {
			let defaultItem = dataItems
				.sort((a,b) => a.index-b.index)
				.find(d=> !d.parent && d.url_slug);
			if(!defaultItem) return;

			const defaultUrl = `${baseUrl}/edit/${defaultItem?.url_slug}`;

			if(defaultUrl && pathname !== defaultUrl){
				navigate(defaultUrl)
			}
		}
	},[])

	React.useEffect(() => {
		// -------------------------------------------------------------------
		// -- This on load effect backfills pages created before sectionGroups
		// -------------------------------------------------------------------]
		// Require url_slug (every real page row has one — see siteConfig.jsx's
		// filter.attributes) alongside id. Without this, a not-yet-resolved `item`
		// (e.g. sync's local mirror hasn't caught up with this specific page, so
		// EditWrapper's initial pick falls back to an unrelated row that still has
		// a real `id` but no `url_slug` — a component/section row, not a page) both
		// writes bogus draft_section_groups/draft_sections onto that WRONG row and
		// navigates to a literal `.../edit/undefined` URL via sectionsEditBackill's
		// own apiUpdate call.
		if(!item.draft_section_groups && item?.id && item?.url_slug) {
			console.log('backfill------------------')
			sectionsEditBackill(item,baseUrl,apiUpdate, search, theme)
		}

	},[])


	// Debounced save for data source changes
	const draftDataSourcesRef = React.useRef(item.draft_dataSources || {});
	useEffect(() => {
		// Skip initial render and no-change cases
		if (draftDataSources === draftDataSourcesRef.current) return;
		draftDataSourcesRef.current = draftDataSources;
		// item.id can be 'no-access' (the server's blocked-row placeholder — every field
		// on a restricted item is scrubbed to this literal string, not just id) or falsy
		// (not yet resolved). Writing against either produces a request the server can
		// never honor: 'no-access' 500s forever and — under sync — gets durably queued
		// in pending_mutations, retrying on every future page load in that browser
		// profile until manually cleared (found live 2026-09-09, a stuck no-access
		// mutation spamming /sync/push). A falsy id is worse: dmsDataEditor treats a
		// missing id as a CREATE, silently spawning a junk row instead of just failing.
		if (!item?.id || item.id === 'no-access') return;
		const timeout = setTimeout(() => {
			apiUpdate({ data: { id: item.id, draft_dataSources: draftDataSources } });
		}, 500);
		return () => clearTimeout(timeout);
	}, [draftDataSources]);

	useEffect(() => {
		updatePageStateFiltersOnSearchParamChange({searchParams, item, patternFilters, setPageState})
		// Depend on item?.id (+ sections length), not just item?.filters: a page's
		// DERIVED page vars (e.g. a map's `layers`) come from item.sections and
		// item.filters is usually undefined, so on SPA navigation this URL→state
		// mapping must re-run when the item resolves — else params only register on
		// a full reload. See view.jsx for the matching fix.
	}, [searchParams, item?.id, item?.filters, item?.sections?.length]);

	useEffect(() => {
		initNavigateUsingSearchParams({pageState, search, navigate, baseUrl, item})
	}, [])

	const pageAuthPermissions = getPageAuthPermissions(pageState?.authPermissions);
	const isEditDenied = item?.id === 'no-access' ||
		!can(reqPermissions) ||
		(pageAuthPermissions && !can(reqPermissions, { authPermissions: pageAuthPermissions }));

	const hasTrackedVisitRef = useRef(null);
	useEffect(() => {
		if (!item?.id || !app || !API_HOST || user?.isAuthenticating) return;
		if (hasTrackedVisitRef.current === item.id) return;
		const urlFilters = (pageState?.filters || []).filter(f => f.useSearchParams);
		if (urlFilters.length && !search) return;
		const action = isEditDenied ? 'denied' : 'edit';
		fetch(`${API_HOST}/track/visit`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Authorization: user?.token },
			body: JSON.stringify({ app, pageId: item.id === 'no-access' ? null : item.id, url: window.location.href, action }),
		}).catch(() => {});
		hasTrackedVisitRef.current = item.id;
	}, [item?.id, user?.isAuthenticating, search]);

	const setActionParam = React.useCallback((key, value) => {
		setPageState(draft => {
			const existing = draft.filters.find(f => f.searchKey === key && f.type === 'action');
			const arrayValue  = Array.isArray(value) ? value : [value];
			if (existing) {
				existing.values = arrayValue;
			} else {
				draft.filters.push({ searchKey: key, values: arrayValue, useSearchParams: false, type: 'action' });
			}
		});
	}, [setPageState]);

	const clearActionParam = React.useCallback((key) => {
		setPageState(draft => {
			const idx = draft.filters.findIndex(f => f.searchKey === key && f.type === 'action');
			if (idx !== -1) draft.filters.splice(idx, 1);
		});
	}, [setPageState]);

	const updatePageStateFilters = (filters, removeFilter={}) => {
		// A cleared URL-bound variable with a registered default resets to that default instead of
		// emptying (see resolveClearedPageVariables) — rewrite those keys as a set-to-default.
		const resets = resolveClearedPageVariables(removeFilter, pageState.filters, getPageVariableRegistry(item, patternFilters));
		const resetKeys = Object.keys(resets);
		if(resetKeys.length){
			filters = [...filters.filter(f => !resets[f.searchKey]), ...resetKeys.map(searchKey => ({searchKey, values: resets[searchKey]}))];
			removeFilter = Object.fromEntries(Object.entries(removeFilter).filter(([searchKey]) => !resets[searchKey]));
		}
		const searchParamFilters = pageState.filters.filter(f => f.useSearchParams && !removeFilter[f.searchKey]).map(f => filters.find(updatedFilter => updatedFilter.searchKey === f.searchKey) || f)
		const nonSearchParamFilters = filters
			.filter(({searchKey}) => {
				const matchingFilter = (pageState.filters || []).find(f => f.searchKey === searchKey);
				return matchingFilter && !matchingFilter.useSearchParams
			})
		// set non navigable filters
		const searchKeysToRemove = Object.keys(removeFilter).filter(searchKey => removeFilter[searchKey])
		if(nonSearchParamFilters?.length || searchKeysToRemove?.length || resetKeys.length){
			setPageState(page => {
				nonSearchParamFilters.forEach(f => {
					const idx = page.filters.findIndex(({searchKey}) => searchKey === f.searchKey);
					if(idx >= 0) {
						page.filters[idx].values = f.values;
					}
				})

				searchKeysToRemove.forEach(sk => {
					const idx = page.filters.findIndex(({searchKey}) => searchKey === sk);
					if(idx >= 0) {
						page.filters[idx].values = [];
					}
				})

				// Written even when the URL already carries the default (so there is no navigation and no
				// URL→pageState pass): the clearing control has already emptied its own leaf and only
				// re-syncs from a pageState.filters change (usePageFilterSync). A fresh array guarantees one.
				resetKeys.forEach(sk => {
					const idx = page.filters.findIndex(({searchKey}) => searchKey === sk);
					if(idx >= 0) {
						page.filters[idx].values = [...resets[sk]];
					}
				})
			})
		}

		// navigate
		if(searchParamFilters?.length || true){
			const filtersObject = searchParamFilters
				.reduce((acc, curr) => ({...acc, [curr.searchKey]: typeof curr.values === 'string' ? [curr.values] : curr.values}), {});
			const url = buildSearchString(filtersObject);
			if(url !== search){
				navigate(`${baseUrl}/edit/${item.url_slug}${url}`)
			}
		}
	}


	const getSectionGroups =  ( sectionName ) => {
		// A blocked item comes back with every field — including this one —
		// scrubbed to the literal string 'no-access' (see dmsPageFactory.jsx's
		// loader), not an array. `|| []` doesn't catch that (a non-empty
		// string is truthy), so check the real shape instead. This branch is
		// now reachable on every render, including a no-access one, since the
		// useMemo calls that call this were hoisted above the early returns
		// below (see the comment there) to satisfy Rules of Hooks.
		return (Array.isArray(item?.draft_section_groups) ? item.draft_section_groups : [])
			.filter((g,i) => g.position === sectionName)
			.sort((a,b) => a?.index - b?.index)
			.map((group,i) => (
				<SectionGroup
					key={group?.name || i}
					group={group}
					attributes={ attributes }
					edit={true}
				/>
			))
	}

	// Hoisted above the early returns below on purpose: a render that takes
	// one of those returns (e.g. item?.id === 'no-access') must still call
	// exactly the same hooks, in the same order, as a render that reaches
	// the full JSX — otherwise React throws "Rendered fewer hooks than
	// expected" the next time a render takes a different path than the
	// previous one. `EditWrapper` (dms-manager/wrapper.jsx) resolves `item`
	// in two phases on mount (an initial synchronous guess, then a
	// corrective effect that can swap in a real no-access stub), so that
	// path-change is a real, common transition here, not a hypothetical one.
	//
	// Deps include item?.draft_sections alongside item?.draft_section_groups —
	// the group LAYOUT (names/positions) almost never changes independent of
	// item?.draft_sections (the actual section CONTENT, which does change on
	// every add/delete/edit). When only draft_sections changed, memoizing on
	// draft_section_groups alone returned the exact same cached React element
	// tree, and React's reconciler bails out of re-rendering an unchanged
	// memoized subtree entirely — so SectionGroup/sectionArray.jsx, nested
	// inside, never re-rendered to read the fresh PageContext value, even
	// though item itself was already correctly up to date one level up. This
	// is why a remote edit's data would land correctly in local IndexedDB and
	// even in this component's own `item` state, yet never appear on screen
	// without a hard reload (which remounts everything fresh instead of
	// relying on this memo). See
	// planning/tasks/current/concurrent-page-editing-data-loss.md.
	const headerChildren = React.useMemo(() => getSectionGroups('top'), [item?.draft_section_groups, item?.draft_sections]);
	const footerChildren = React.useMemo(() => getSectionGroups('bottom'), [item?.draft_section_groups, item?.draft_sections]);
	const contentChildren = React.useMemo(() => getSectionGroups('content'), [item?.draft_section_groups, item?.draft_sections]);

	// LINK PAGE (`nav_link`, page.format.js): no sections by design, so the canvas is
	// replaced with a notice naming the destination. Edit does NOT redirect the way
	// pages/view.jsx does — that is the whole point, it keeps the page openable so the
	// link can be changed. Declared after the memos above to keep hook order stable.
	const isLinkPage = Boolean(item?.nav_link);
	// the band style its content would use: the first content band's theme ('default' when unset,
	// as SectionGroup does), or 'content' — the band a new page is created with — when there's none
	const firstContentBand = (Array.isArray(item?.draft_section_groups) ? item.draft_section_groups : [])
		.filter(g => (g?.position || 'content') === 'content')
		.sort((a, b) => (a?.index ?? 0) - (b?.index ?? 0))[0];
	const linkNoticeBand = firstContentBand ? (firstContentBand.theme || 'default') : 'content';

	// v6 failure states: a titled panel inside the page's own Layout (pages.errorPage.statePanel;
	// '' → the old one-line text). Not a hook — safe after the memos above.
	const errT = { ...errorPageTheme, ...getThemeKey(fullTheme, 'pages.errorPage') };
	const noAccess = errT.statePanel
		? <PageStateScreen navItems={menuItems} resolveNav={resolveNav} secondNav={menuItemsSecondNav}
			icon="Lock" tone="neutral" title="You do not have permission to view this page"
			text="Ask an admin of this site for access.">
			<Link to={baseUrl || '/'} className={errT.actionBtn}>Go to home</Link>
		</PageStateScreen>
		: <div>You do not have permission to view this page. <Link to={baseUrl}>Click here to visit Home</Link></div>;
	if (item?.id === 'no-access') {
		if (user?.isAuthenticating) return null;
		if (!user?.authed) {
			return <Navigate to={`${authBaseUrl}/login`} state={{ from: pathname + search }} replace />;
		}
		return noAccess;
	}
	if(!item?.id) return errT.statePanel
		? <PageStateScreen navItems={menuItems} resolveNav={resolveNav} secondNav={menuItemsSecondNav}
			icon="Search" tone="amber" title="This page does not exist"
			text="It may have been deleted or renamed.">
			<Link to={baseUrl || '/'} className={errT.actionBtn}>Go to home</Link>
		</PageStateScreen>
		: <div>page does not exist.</div>;

	// the placeholder user (groups still loading) would fail this and be sent to the view page: wait for it
	if (user?.isAuthenticating) return null;
	if( !can(reqPermissions) || !can(reqPermissions, { authPermissions: pageAuthPermissions }) ){
		if (user?.authed) {
			return <Navigate to={`${baseUrl}/${item.url_slug}${search}`} />;
		}
		return noAccess
	}

	return (
		<MountContext.Provider value={mountValue}>
		<DataSourceContext.Provider value={dataSourceActions}>
		<PageContext.Provider value={{
			item,
			pageState,
			setPageState,
			updatePageStateFilters,
			setActionParam,
			clearActionParam,
			dataItems,
			// every page row the loader returned, including ones `dataItems` hides from this user: a page
			// delete lists (and is blocked by) descendants the user can't see (safe-delete-removes-rows.md)
			allDataItems,
			apiLoad, apiUpdate,
			updateAttribute,
			editPane, setEditPane,
			format,
			busy,
      baseUrl,
      // Page-level edit mode — true for the whole /edit/... route, independent of any
      // individual section's own `isEdit` prop (which only means "this section's own
      // settings editor is open" — a per-component flag from dataWrapper's Edit/View,
      // almost never true in normal interactive use). A component that needs to know
      // whichever sections array (`draft_sections` vs `sections`) its siblings are
      // actually rendering from right now must key off this, not its own `isEdit`
      // prop. Absent (falsy) on view.jsx's PageContext.
      editPageMode: true
		}}>
			<ThemeContext.Provider value={{theme, UI, getComponentTheme}}>
				<PageControls />
				<Layout
              navItems={menuItems}
              resolveNav={resolveNav}
              secondNav={menuItemsSecondNav}
              headerChildren={headerChildren}
              footerChildren={footerChildren}
          >
            {isLinkPage ? <LinkPageNotice navLink={item.nav_link} groupTheme={linkNoticeBand} /> : contentChildren}
        </Layout>
			</ThemeContext.Provider>
		</PageContext.Provider>
		</DataSourceContext.Provider>
		</MountContext.Provider>
	)
}

export default PageEdit
