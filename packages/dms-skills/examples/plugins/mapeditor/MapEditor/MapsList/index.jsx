/* eslint-disable react/prop-types -- the plugin declares no PropTypes (props are documented beside each component) */
// The Maps List (route ""): the catalog of saved maps, modelled on the datasets catalog — a toolbar (count, search,
// grid / list / table, sort, show hidden, settings, new map), a category rail and the maps, rendered 60 at a time.
// The route loads only what a card needs (siteConfig.jsx: never `symbology`). Lists the maps this user may view;
// Edit and the card menu need Edit on the map (task D6). The server stays the guard.
// Design: design_system_v6/pages/mapeditor-maps.html. Task:
// planning/shared/tasks/current/mapeditor-map-view-and-maps-list-pages.md (Phase 2).
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { Link, useRevalidator, useSearchParams } from "react-router";
import { ThemeContext } from "~/dms/packages/dms/src";
import { MapEditorContext } from "../../context";
import { mapAccess, patternAccess } from "../access";
import { mapsListTheme } from "./MapsList.theme";
import { SORTS, catalog, duplicateMap, parseJson, toMap } from "./mapsList";
import { MapCard, MapRow, MapsTable } from "./MapCard";
import { MapsRail } from "./MapsRail";
import { DeleteMapModal, NewMapModal, SettingsModal } from "./MapsListDialogs";

const VIEWS = [{ key: 'grid', icon: 'Grid' }, { key: 'list', icon: 'Menu' }, { key: 'table', icon: 'Table' }];

export default function MapsList({ dataItems }) {
  const { UI, theme } = useContext(ThemeContext) || {};
  const t = { ...mapsListTheme, ...(theme?.mapeditor?.mapsList || {}) };
  const { app, type, baseUrl, user, falcor, authPermissions, siteAuthPermissions, filteredCategories } = useContext(MapEditorContext);
  const { revalidate } = useRevalidator();
  const [searchParams] = useSearchParams();
  const cat = searchParams.get('cat') || '';

  // `?search=` seeds the search, so another page can link to results
  const [query, setQuery] = useState(() => searchParams.get('search') || '');
  const viewKey = `${app}-${type}-mapslist-view`;
  const [view, setView] = useState(() => {
    try { return window.localStorage.getItem(viewKey) || 'grid'; } catch { return 'grid'; }
  });
  const [sortKey, setSortKey] = useState('updated');
  const [showHidden, setShowHidden] = useState(false);
  // after a settings save, until the pattern row reloads
  const [savedHidden, setSavedHidden] = useState(null);
  // deleted here, gone at once (the list reloads behind them)
  const [removed, setRemoved] = useState(() => new Set());
  const [toDelete, setToDelete] = useState(null);
  const [newOpen, setNewOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notice, setNotice] = useState(null);

  // who may do what on the pattern: Create (new map, duplicate), Edit pattern (settings) — access.js
  const { canCreate, canEditPattern } = patternAccess({ user, app, patternAuthPermissions: authPermissions, siteAuthPermissions });
  // authors (Edit on the pattern's maps) see the hidden categories and "show hidden"
  const isAuthor = mapAccess({ user, app, patternAuthPermissions: authPermissions, siteAuthPermissions }).canEdit;

  const loading = !Array.isArray(dataItems);
  const maps = useMemo(() => (Array.isArray(dataItems) ? dataItems : [])
    .map(item => toMap(item, { user, app, patternAuthPermissions: authPermissions, siteAuthPermissions }))
    .filter(m => m.canView && !removed.has(String(m.id))),
  [dataItems, user, app, authPermissions, siteAuthPermissions, removed]);

  const hiddenSet = useMemo(() => {
    const list = savedHidden ?? parseJson(filteredCategories, []);
    return new Set(Array.isArray(list) ? list : []);
  }, [savedHidden, filteredCategories]);
  const { pool, categories, hidden, uncategorizedCount, shown, searching } = useMemo(
    () => catalog({ maps, hiddenSet, showHidden: isAuthor && showHidden, cat, query, sortKey }),
    [maps, hiddenSet, isAuthor, showHidden, cat, query, sortKey]);

  // Lazy pages (task D5): 60 at a time, more as the end comes into view or on "show more". Starts over when what's
  // shown changes.
  const filterKey = `${cat}|${query}|${sortKey}|${showHidden}|${view}`;
  const [paging, setPaging] = useState({ key: filterKey, limit: t.pageSize });
  const limit = paging.key === filterKey ? paging.limit : t.pageSize;
  const page = shown.slice(0, limit);
  const hasMore = shown.length > limit;
  const showMore = () => setPaging({ key: filterKey, limit: limit + t.pageSize });
  const sentinelRef = useRef(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!hasMore || !el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) setPaging({ key: filterKey, limit: limit + t.pageSize });
    }, { rootMargin: '600px 0px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, filterKey, limit, t.pageSize]);

  // after a write: the list's rows are stale in falcor's cache; reload the route
  const refresh = async () => {
    await falcor.invalidate(["dms", "data", `${app}+${type}`]);
    revalidate();
  };

  const onDuplicate = async (map) => {
    setNotice({ text: `Duplicating “${map.name}”…` });
    try {
      await duplicateMap({ falcor, app, type, id: map.id });
      setNotice(null);
      await refresh();
    } catch (e) {
      setNotice({ error: true, text: `“${map.name}” could not be duplicated: ${e?.message || 'the server refused it'}.` });
    }
  };

  const setViewPersist = v => {
    setView(v);
    try { window.localStorage.setItem(viewKey, v); } catch { /* storage blocked */ }
  };
  const sort = SORTS.find(s => s.key === sortKey) || SORTS[0];
  const allTops = [...new Set([...categories.map(c => c.name), ...hidden.map(c => c.name), ...hiddenSet])].sort((a, b) => a.localeCompare(b));

  const results = loading ? (
    <div className={t.grid}>
      {Array.from({ length: t.skeletonCount }, (_, i) => (
        <div key={i} className={t.skeletonCard}>
          <div className={t.skeletonThumb} />
          <div className={t.skeletonBody}>{t.skeletonLines.map((cls, j) => <span key={j} className={cls} />)}</div>
        </div>
      ))}
    </div>
  ) : !maps.length ? (
    <div className={t.empty}>
      <UI.Icon icon='Map' className={t.emptyIcon} />
      {canCreate ? (
        <>
          <p className={t.emptyTitle}>No maps yet</p>
          <p className={t.emptyTextNarrow}>A map is a set of dataset layers with their styling, legend and popups. Make one, then share its link or put it on a page.</p>
          <span className={t.emptyAction}>
            <UI.Button activeStyle='primary' onClick={() => setNewOpen(true)}><UI.Icon icon='Plus' className={t.toolIcon} />new map</UI.Button>
          </span>
        </>
      ) : <p className={t.emptyTitle}>No maps have been shared with you yet.</p>}
    </div>
  ) : !shown.length ? (
    <div className={t.empty}>
      <UI.Icon icon={searching ? 'Search' : 'Map'} className={t.emptyIcon} />
      {searching ? (
        <>
          <p className={t.emptyTitle}>No maps match “{query.trim()}”</p>
          <p className={t.emptyText}>Search covers map names, descriptions, categories and the names of their layers. Try fewer words, or <Link to='?' onClick={() => setQuery('')} className={t.emptyLink}>all maps</Link>.</p>
        </>
      ) : (
        <>
          <p className={t.emptyTitle}>No maps here yet</p>
          <p className={t.emptyText}>Nothing is filed under this category. <Link to='?' className={t.emptyLink}>See all maps</Link>.</p>
        </>
      )}
    </div>
  ) : (
    <>
      {view === 'table' ? <MapsTable maps={page} /> : view === 'list' ? (
        <div className={t.list}>{page.map(m => <MapRow key={m.id} map={m} />)}</div>
      ) : (
        <div className={t.grid}>
          {page.map(m => <MapCard key={m.id} map={m} canCreate={canCreate} onDuplicate={onDuplicate} onDelete={setToDelete} />)}
        </div>
      )}
      {hasMore ? (
        <div className={t.more}>
          <span ref={sentinelRef} className={t.moreSentinel} />
          <span className={t.moreText}>{page.length} of {shown.length} maps</span>
          <UI.Button activeStyle='action' onClick={showMore}>show more</UI.Button>
        </div>
      ) : null}
    </>
  );

  return (
    <div className={t.page}>
      <header className={t.topBar}>
        <Link to={baseUrl || '/'} className={t.topBarLink}><UI.Icon icon='Map' className={t.topBarIcon} />maps</Link>
      </header>

      <div className={t.header}>
        <div className={t.headerInner}>
          <p className={t.count}>
            {loading ? '…' : `${shown.length} ${shown.length === 1 ? 'map' : 'maps'} · ${categories.length} ${categories.length === 1 ? 'category' : 'categories'}`}
          </p>
          <div className={t.toolbar}>
            <label className={t.search}>
              <UI.Icon icon='Search' className={t.searchIcon} />
              <input value={query} onChange={e => setQuery(e.target.value)} aria-label='Search maps'
                className={t.searchInput} placeholder='search maps, categories or layers' />
            </label>
            <div className={t.viewSwitcher}>
              {VIEWS.map(v => (
                <UI.Button key={v.key} title={v.key} aria-label={v.key} aria-pressed={view === v.key}
                  activeStyle={view === v.key ? 'segmentIconOn' : 'segmentIcon'} onClick={() => setViewPersist(v.key)}>
                  <UI.Icon icon={v.icon} className={t.toolIcon} />
                </UI.Button>
              ))}
            </div>
            <UI.Popup button={
              <UI.Button activeStyle='iconTool' title={`Sort: ${sort.label}`} aria-label={`Sort: ${sort.label}`}>
                <UI.Icon icon='ChevronDown' className={t.toolIcon} />
              </UI.Button>
            }>
              {({ setOpen }) => (
                <div role='menu' className={t.sortMenu}>
                  <div className={t.sortMenuLabel}>sort</div>
                  {SORTS.map(s => (
                    <UI.Button key={s.key} role='menuitemradio' aria-checked={s.key === sortKey} activeStyle='menuItem'
                      onClick={() => { setSortKey(s.key); setOpen(false); }}>
                      {s.label}
                      {s.key === sortKey ? <UI.Icon icon='Check' className={t.sortCheck} /> : <span className={t.sortCheckSpace} />}
                    </UI.Button>
                  ))}
                </div>
              )}
            </UI.Popup>
            {isAuthor && hiddenSet.size ? (
              <UI.Button activeStyle={showHidden ? 'iconToolOn' : 'iconTool'} aria-pressed={showHidden}
                title={showHidden ? 'Leave hidden categories out' : 'Show hidden categories'}
                onClick={() => setShowHidden(!showHidden)}>
                <UI.Icon icon='Filter' className={t.toolIcon} />
              </UI.Button>
            ) : null}
            {canEditPattern || canCreate ? <span className={t.toolbarDivider} aria-hidden='true' /> : null}
            {canEditPattern ? (
              <UI.Button activeStyle='iconTool' title='Settings: hidden categories' aria-label='Settings'
                onClick={() => setSettingsOpen(true)}>
                <UI.Icon icon='Settings' className={t.toolIcon} />
              </UI.Button>
            ) : null}
            {canCreate ? (
              <UI.Button activeStyle='primary' onClick={() => setNewOpen(true)}>
                <UI.Icon icon='Plus' className={t.toolIcon} />new map
              </UI.Button>
            ) : null}
          </div>
          {notice ? <p className={notice.error ? t.noticeError : t.notice}>{notice.text}</p> : null}
        </div>
      </div>

      <div className={t.content}>
        <div className={t.contentInner}>
          <div className={t.body}>
            <MapsRail cat={cat} allCount={pool.length} uncategorizedCount={uncategorizedCount}
              categories={categories} hidden={isAuthor ? hidden : []} />
            <div className={t.results}>{results}</div>
          </div>
        </div>
      </div>

      <DeleteMapModal map={toDelete} setMap={setToDelete}
        onDone={({ deleted }) => { setRemoved(prev => new Set(prev).add(String(deleted))); refresh(); }} />
      <NewMapModal open={newOpen} setOpen={setNewOpen} />
      {settingsOpen ? (
        <SettingsModal open={settingsOpen} setOpen={setSettingsOpen} categories={allTops} hidden={[...hiddenSet]}
          onSaved={list => setSavedHidden(list)} />
      ) : null}
    </div>
  );
}
