import React from 'react';
import { set } from 'lodash-es';
import { AdminContext } from '../../context';
import { ThemeContext, mergeTheme } from '../../../../ui/useTheme';
import defaultTheme from '../../../../ui/defaultTheme';
import { getInstance } from '../../../../utils/type-utils';
import { patternCan, EDIT_PATTERN } from '../../../../utils/adminPermissions';
import { sideNavEditorTheme } from './sideNavEditor.theme';
import MenusHeader from './menusHeader';

// Pattern Editor → Menus → side nav (menusTab.jsx). What this pattern's side
// nav shows:
//   primary   ('main')      the list generated from the pattern's pages on every
//                           load (title, order, nesting, hide-in-nav: the Pages tab)
//   secondary ('secondary') a hand-made list: links, headings, one level of sub-links
// Both live on the pattern row's theme, under keys the renderers already read
// (ui/components/Layout.jsx, utils/nav.js dataItemsNav):
//   theme.layout.options.sideNav.nav         'main' | 'secondary'
//   theme.navOptions.secondaryNav.navItems   the secondary list
//   theme.navOptions.secondaryNav._replace   ['navItems']: a saved list REPLACES a
//                                            theme's own list (mergeTheme), never
//                                            merges with it position by position
// Links are the author's to keep right (owner, 2026-12-07): nothing tracks a
// page's rename. Saving shows after a reload (routes build once per load).
// Which choices a pattern type gets: its registry admin.sideNavModes.
// Design: design_system_v6/pages/admin-pattern-side-nav.html.

const clone = (v) => JSON.parse(JSON.stringify(v ?? null));
const parseJSON = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return undefined; } };
const isExternal = (p) => /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(p || '');
const isHeading = (it) => it?.type === 'label' || it?.noLink;
const kindOf = (it) => isHeading(it) ? 'label' : isExternal(it?.url_slug) ? 'url' : it?.rootPath ? 'path' : 'page';
let idSeq = 0;
const newId = () => `nav_${Date.now().toString(36)}_${(idSeq++).toString(36)}`;

// Saved navItems → the editor's flat list: top-level items in `index` order,
// each followed by its children in `index` order. A child whose parent is gone
// moves to the top level (dataItemsNav would drop it); keys the editor doesn't
// manage (className, sectionClass, …) ride along untouched.
function toEditorItems(navItems) {
  const list = (Array.isArray(navItems) ? navItems : [])
    .filter(it => it && typeof it === 'object')
    .map(it => {
      // eslint-disable-next-line no-unused-vars
      const { published, index, noLink, title, ...rest } = it;
      return {
        ...rest,
        _index: Number.isFinite(+index) ? +index : 0,
        id: it.id != null && it.id !== '' ? `${it.id}` : newId(),
        name: `${it.name ?? title ?? ''}`,
        ...(isHeading(it) ? { type: 'label' } : {}),
      };
    });
  const ids = new Set(list.map(it => it.id));
  list.forEach(it => { if (it.parent != null && (!ids.has(`${it.parent}`) || `${it.parent}` === it.id)) delete it.parent; else if (it.parent != null) it.parent = `${it.parent}`; });
  const byIndex = (a, b) => a._index - b._index;
  const tops = list.filter(it => it.parent == null).sort(byIndex);
  const out = [];
  tops.forEach(top => {
    out.push(top);
    // a heading can't have children (dataItemsNav renders it without any)
    list.filter(c => c.parent === top.id).sort(byIndex).forEach(c => { if (isHeading(top) || isHeading(c)) delete c.parent; out.push(c); });
  });
  out.forEach(it => { delete it._index; });
  return out;
}

// The editor's list → navItems: `index` is the position among siblings (that is
// what dataItemsNav sorts by), empty optional keys are dropped, and editor-only
// keys (leading `_`) never reach the row.
function toNavItems(items) {
  const clean = (it) => {
    const out = {};
    Object.entries(it).forEach(([k, v]) => {
      if (k.startsWith('_') || v === undefined || v === null || v === '' || v === false) return;
      out[k] = typeof v === 'string' ? v.trim() : v;
    });
    if (out.type === 'label') { delete out.url_slug; delete out.rootPath; }
    if (out.rootPath && isExternal(out.url_slug)) delete out.rootPath;
    return out;
  };
  const tops = items.filter(it => !it.parent);
  return tops.flatMap((top, i) => [
    { ...clean(top), index: i },
    ...items.filter(c => c.parent === top.id).map((c, j) => ({ ...clean(c), index: j })),
  ]);
}

export default function SideNavEditor({ value, apiLoad, apiUpdate, modes = ['main', 'secondary'], tabs = null }) {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Icon, MultiSelect, Button, Input, FieldLabel } = UI;
  const t = { ...sideNavEditorTheme, ...(theme?.admin?.sideNavEditor || {}) };
  const { app, user, themes, authPermissions } = React.useContext(AdminContext) || {};

  const patternName = value?.name || 'this pattern';
  const hasPrimary = modes.includes('main');
  const canEdit = patternCan(user, app, authPermissions, value, EDIT_PATTERN);
  const readOnly = !canEdit;

  const [patternRow, setPatternRow] = React.useState(null);
  const [pages, setPages] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [justSaved, setJustSaved] = React.useState(false);
  const [mode, setMode] = React.useState('main');
  const [items, setItems] = React.useState([]);
  const [openId, setOpenId] = React.useState(null);
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [iconQuery, setIconQuery] = React.useState('');
  const [confirmCopy, setConfirmCopy] = React.useState(false);
  const dragFrom = React.useRef(null);
  const [dragOver, setDragOver] = React.useState(null);

  // The theme this pattern selects, merged over the library default the way
  // getPatternTheme does (ui/useTheme.js): its layout options and its own list.
  const baseTheme = React.useMemo(() => {
    const selected = parseJSON(patternRow?.theme)?.selectedTheme || value?.theme?.selectedTheme || 'default';
    return { name: selected, theme: mergeTheme(defaultTheme, themes?.[selected] || {}) };
  }, [themes, patternRow?.theme, value?.theme?.selectedTheme]);

  // What's saved. A pattern with any layout.options of its own uses only those
  // (getPatternTheme), else the theme's.
  const saved = React.useMemo(() => {
    const pt = parseJSON(patternRow?.theme) || {};
    const layoutOptions = pt?.layout?.options || baseTheme.theme?.layout?.options || {};
    const own = pt?.navOptions?.secondaryNav?.navItems;
    const themeItems = baseTheme.theme?.navOptions?.secondaryNav?.navItems;
    return {
      mode: layoutOptions?.sideNav?.nav === 'secondary' ? 'secondary' : 'main',
      topNavSecondary: layoutOptions?.topNav?.nav === 'secondary',
      items: toEditorItems(Array.isArray(own) ? own : themeItems),
    };
  }, [patternRow?.theme, baseTheme]);

  const load = React.useCallback(async () => {
    if (!apiLoad || !app || !value?.id) return;
    setLoading(true);
    setError('');
    try {
      const instance = getInstance(value.type);
      const [patternRows, pageRows] = await Promise.all([
        apiLoad({
          format: { app, type: value.type, attributes: ['id', 'app', 'type', 'data'] },
          children: [{ type: () => {}, action: 'list', path: '/' }],
        }),
        hasPrimary && instance
          ? apiLoad({
              format: { app, type: `${instance}|page`, attributes: [] },
              children: [{ action: 'list', path: '/*' }],
            }, '/').catch(() => [])
          : Promise.resolve([]),
      ]);
      setPatternRow((patternRows || []).find(r => `${r?.id}` === `${value.id}`) || value);
      setPages((pageRows || []).filter(p => p?.id));
    } catch (e) {
      console.error('<SideNavEditor:load>', e);
      setError('Could not load the side nav.');
    } finally {
      setLoading(false);
    }
  }, [apiLoad, app, value?.id, value?.type, hasPrimary]);

  React.useEffect(() => { load(); }, [load]);

  // Seed the draft from what's saved. A type without a primary list starts on
  // secondary even if its theme says 'main' (which shows nothing there).
  React.useEffect(() => {
    if (loading) return;
    setMode(hasPrimary ? saved.mode : 'secondary');
    setItems(clone(saved.items));
  }, [loading, saved, hasPrimary]);

  const savedModeForType = hasPrimary ? saved.mode : 'secondary';
  const fingerprint = (list) => JSON.stringify(toNavItems(list));
  const listChanged = fingerprint(items) !== fingerprint(saved.items);
  // A type without a primary list that's saved as 'main' needs a save to show anything.
  const modeChanged = mode !== saved.mode;
  const dirty = !loading && (modeChanged || (mode === 'secondary' && listChanged));
  const linkCount = items.filter(it => !isHeading(it)).length;
  const incomplete = items.some(it => (isHeading(it) ? !`${it.name ?? ''}`.trim()
    : !`${it.name ?? ''}`.trim() || !`${it.url_slug ?? ''}`.trim()));
  const emptySecondary = mode === 'secondary' && linkCount === 0;
  const saveBlocked = mode === 'secondary' && (emptySecondary || incomplete);

  // ── pages (primary tree + page picker) ──
  const pageById = React.useMemo(() => new Map(pages.map(p => [`${p.id}`, p])), [pages]);
  const primaryTree = React.useMemo(() => {
    const shown = pages.filter(p => p.published !== 'draft' && !p.hide_in_nav);
    const byIndex = (a, b) => (+a.index || 0) - (+b.index || 0);
    return shown.filter(p => !p.parent || !pageById.has(`${p.parent}`)).sort(byIndex)
      .map(p => ({ page: p, kids: shown.filter(c => `${c.parent}` === `${p.id}`).sort(byIndex) }));
  }, [pages, pageById]);
  const notInNav = pages.filter(p => p.published === 'draft' || p.hide_in_nav);
  const pageOptions = React.useMemo(() => pages
    .slice().sort((a, b) => `${a.url_slug || ''}`.localeCompare(`${b.url_slug || ''}`))
    .map(p => ({ label: `${p.title || 'untitled'} · /${p.url_slug || ''}`, value: `${p.id}` })), [pages]);

  // ── edits ──
  const update = (fn) => { if (readOnly) return; setJustSaved(false); setItems(prev => { const next = clone(prev); fn(next); return next; }); };
  const at = (list, id) => list.findIndex(it => it.id === id);
  const setField = (id, key, val) => update(next => { next[at(next, id)][key] = val; });
  const setKind = (id, kind) => update(next => {
    const it = next[at(next, id)];
    delete it.rootPath;
    if (kind === 'path') it.rootPath = true;
    if (kind === 'url' && !isExternal(it.url_slug)) it.url_slug = 'https://';
    if (kind !== 'url' && isExternal(it.url_slug)) it.url_slug = '';
  });
  const pickPage = (id, pageId) => update(next => {
    const it = next[at(next, id)];
    const page = pageById.get(`${pageId}`);
    if (!page) return;
    it.url_slug = page.url_slug || '';
    delete it.rootPath;
    if (!`${it.name ?? ''}`.trim()) it.name = page.title || '';
  });
  // A child sits right after its parent's last child; back at the top level it goes to the end.
  const setParent = (id, parentId) => update(next => {
    const [it] = next.splice(at(next, id), 1);
    if (parentId) {
      it.parent = parentId;
      let pos = at(next, parentId);
      while (pos + 1 < next.length && next[pos + 1].parent === parentId) pos++;
      next.splice(pos + 1, 0, it);
    } else {
      delete it.parent;
      next.push(it);
    }
  });
  // Moves among siblings (same parent); a top-level item moves with its children.
  const move = (id, dir) => update(next => {
    const it = next[at(next, id)];
    const sibs = next.filter(x => (x.parent || null) === (it.parent || null));
    const j = sibs.indexOf(it) + dir;
    if (j < 0 || j >= sibs.length) return;
    const other = sibs[j];
    if (it.parent) {
      const a = at(next, it.id), b = at(next, other.id);
      next[a] = other; next[b] = it;
      return;
    }
    // swap two top-level blocks (item + its children)
    const block = (x) => [x, ...next.filter(c => c.parent === x.id)];
    const tops = next.filter(x => !x.parent);
    const ti = tops.indexOf(it);
    tops[ti] = other; tops[ti + dir] = it;
    const rebuilt = tops.flatMap(block);
    next.splice(0, next.length, ...rebuilt);
  });
  const dropOn = (targetId) => {
    const fromId = dragFrom.current;
    dragFrom.current = null;
    setDragOver(null);
    if (!fromId || fromId === targetId) return;
    update(next => {
      const from = next[at(next, fromId)], target = next[at(next, targetId)];
      // reorder within one level; "sits under" changes the level
      if ((from.parent || null) !== (target.parent || null)) return;
      if (from.parent) {
        next.splice(at(next, fromId), 1);
        next.splice(at(next, targetId), 0, from);
        return;
      }
      const block = (x) => [x, ...next.filter(c => c.parent === x.id)];
      const tops = next.filter(x => !x.parent && x.id !== fromId);
      tops.splice(tops.indexOf(target), 0, from);
      next.splice(0, next.length, ...tops.flatMap(block));
    });
  };
  const remove = (id) => { update(next => { next.splice(0, next.length, ...next.filter(x => x.id !== id && x.parent !== id)); }); setOpenId(null); };
  const addLink = () => { const id = newId(); update(next => { next.push({ id, name: '', url_slug: '' }); }); setOpenId(id); setPickerOpen(false); };
  const addHeading = () => { const id = newId(); update(next => { next.push({ id, type: 'label', name: '' }); }); setOpenId(id); setPickerOpen(false); };
  const copyFromPages = () => {
    const next = [];
    primaryTree.forEach(({ page, kids }) => {
      const pid = `page_${page.id}`;
      next.push({ id: pid, name: page.title || '', url_slug: page.url_slug || '', ...(page.icon && page.icon !== 'none' ? { icon: page.icon } : {}) });
      kids.forEach(k => next.push({ id: `page_${k.id}`, name: k.title || '', url_slug: k.url_slug || '', parent: pid, ...(k.icon && k.icon !== 'none' ? { icon: k.icon } : {}) }));
    });
    setJustSaved(false);
    setItems(next);
    setMode('secondary');
    setOpenId(null);
    setConfirmCopy(false);
  };
  const toggleOpen = (id) => { if (readOnly) return; setOpenId(openId === id ? null : id); setPickerOpen(false); setIconQuery(''); };
  const switchMode = (m) => { if (readOnly || m === mode) return; setMode(m); setOpenId(null); setJustSaved(false); setConfirmCopy(false); };
  const discard = () => { setMode(savedModeForType); setItems(clone(saved.items)); setOpenId(null); setPickerOpen(false); setConfirmCopy(false); };

  const save = async () => {
    if (!apiUpdate || saveBlocked) return;
    const row = patternRow || value;
    setSaving(true);
    setError('');
    try {
      const nextTheme = clone(parseJSON(row?.theme) || {});
      // A pattern with any layout.options uses only its own (getPatternTheme), so
      // writing just sideNav.nav into one that has none would drop the theme's
      // top nav, side nav size and menus. Start from the theme's, as the Theme tab does.
      if (!nextTheme.layout?.options) set(nextTheme, 'layout.options', clone(baseTheme.theme?.layout?.options || {}));
      set(nextTheme, 'layout.options.sideNav.nav', mode);
      // Back on primary the list stays saved, so switching again brings it back.
      if (mode === 'secondary') {
        const secondaryNav = nextTheme.navOptions?.secondaryNav || {};
        nextTheme.navOptions = {
          ...(nextTheme.navOptions || {}),
          secondaryNav: {
            ...secondaryNav,
            navItems: toNavItems(items),
            _replace: [...new Set([...(secondaryNav._replace || []), 'navItems'])],
          },
        };
      }
      await apiUpdate({ data: { id: row.id, theme: nextTheme }, config: { format: { app, type: row.type } } });
      setPatternRow({ ...row, theme: nextTheme });
      setOpenId(null);
      setJustSaved(true);
    } catch (e) {
      console.error('<SideNavEditor:save>', e);
      setError('Could not save the side nav.');
    } finally {
      setSaving(false);
    }
  };

  const iconNames = React.useMemo(() => Object.keys(theme?.Icons || {}).sort(), [theme?.Icons]);
  const iconMatches = React.useMemo(() => {
    const q = iconQuery.trim().toLowerCase();
    return (q ? iconNames.filter(n => n.toLowerCase().includes(q)) : iconNames).slice(0, 160);
  }, [iconNames, iconQuery]);

  const destText = (it) => {
    const k = kindOf(it);
    if (k === 'label') return '';
    if (!`${it.url_slug ?? ''}`.trim()) return 'no link yet';
    return k === 'page' ? `/${`${it.url_slug}`.replace(/^\//, '')}` : it.url_slug;
  };
  const kindLabel = { page: hasPrimary ? 'page' : 'pattern path', path: 'site path', url: 'other site', label: 'heading' };

  // ── render pieces ──
  // Owner, 2026-12-07: only the primary list gets a line; the other states need none.
  const modeNotice = hasPrimary && mode === 'main' && saved.mode === 'main'
    ? <>Built from this pattern's pages, in page order, on every load. Rename, reorder, nest or hide pages in the Pages tab.</>
    : null;

  const editorFor = (it) => {
    const k = kindOf(it);
    const children = items.filter(c => c.parent === it.id);
    const parents = items.filter(x => !x.parent && x.id !== it.id && !isHeading(x));
    const canNest = !isHeading(it) && !children.length;
    const segBtn = (val, label) => (
      <Button key={val} activeStyle={k === val ? 'segmentOn' : 'segment'} onClick={() => setKind(it.id, val)}>{label}</Button>
    );
    const matchingPage = k === 'page' ? pages.find(p => `${p.url_slug ?? ''}` === `${it.url_slug ?? ''}`.replace(/^\//, '')) : null;
    return (
      <div className={t.editor}>
        <div className={t.fields}>
          <div className={t.labelCell}><FieldLabel activeStyle="inline" htmlFor={`sn-${it.id}-name`} text={isHeading(it) ? 'heading' : 'label'} /></div>
          <Input id={`sn-${it.id}-name`} value={it.name || ''} autoFocus={!it.name} onChange={(e) => setField(it.id, 'name', e.target.value)} />

          {!isHeading(it) && (
            <>
              <div className={t.labelCell}><FieldLabel activeStyle="inline" text="goes to" /></div>
              <div className={t.audienceWrap}>
                <div className={t.segmented}>
                  {segBtn('page', hasPrimary ? 'a page here' : 'a path here')}
                  {segBtn('path', 'a site path')}
                  {segBtn('url', 'another site')}
                </div>
                {k === 'page' && hasPrimary && (
                  <div className={t.pageSelect}>
                    <MultiSelect
                      value={matchingPage ? `${matchingPage.id}` : ''}
                      options={pageOptions}
                      placeholder="pick a page…"
                      singleSelectOnly
                      searchable
                      onChange={(v) => { if (v && !Array.isArray(v)) pickPage(it.id, v); }}
                    />
                  </div>
                )}
                <Input
                  id={`sn-${it.id}-path`}
                  activeStyle="mono"
                  value={it.url_slug || ''}
                  placeholder={k === 'url' ? 'https://…' : k === 'path' ? '/data' : 'page-slug'}
                  onChange={(e) => setField(it.id, 'url_slug', e.target.value)}
                />
                <p className={t.help}>{k === 'url'
                  ? 'A full URL, to another site.'
                  : k === 'path'
                    ? 'Address on this site, like /data'
                    : hasPrimary
                      ? 'If the page\'s address changes, update this link.'
                      : 'A path inside this pattern.'}</p>
              </div>
            </>
          )}

          <div className={t.labelCell}><FieldLabel activeStyle="inline" text="icon" /></div>
          <div>
            <Button activeStyle="fieldTrigger" aria-expanded={pickerOpen} onClick={() => setPickerOpen(!pickerOpen)}>
              <span className={t.iconBtnTile}>{it.icon ? <Icon icon={it.icon} className={t.iconBtnIcon} /> : <span className={t.noIcon}>—</span>}</span>
              <span className={t.iconBtnName}>{it.icon || 'none'}</span>
              <Icon icon="CaretDown" className={t.iconBtnCaret} />
            </Button>
            {pickerOpen && (
              <div className={t.picker}>
                <div className={t.pickerSearch}>
                  <Icon icon="Search" className={t.pickerSearchIcon} />
                  <Input activeStyle="bare" placeholder="search icons…" value={iconQuery} autoFocus onChange={(e) => setIconQuery(e.target.value)} />
                </div>
                <div className={t.pickerGrid}>
                  <Button title="no icon" activeStyle={!it.icon ? 'iconPickOn' : 'iconPick'} onClick={() => { setField(it.id, 'icon', undefined); setPickerOpen(false); setIconQuery(''); }}>
                    <span className={t.noIcon}>—</span>
                  </Button>
                  {iconMatches.map(name => (
                    <Button key={name} title={name} activeStyle={name === it.icon ? 'iconPickOn' : 'iconPick'}
                      onClick={() => { setField(it.id, 'icon', name); setPickerOpen(false); setIconQuery(''); }}>
                      <Icon icon={name} className={t.pickerItemIcon} />
                    </Button>
                  ))}
                  {!iconMatches.length && <div className={t.pickerEmpty}>No icons match.</div>}
                </div>
              </div>
            )}
          </div>

          {canNest && (
            <>
              <div className={t.labelCell}><FieldLabel activeStyle="inline" text="sits under" /></div>
              <div>
                <div className={t.parentSelect}>
                  <MultiSelect
                    value={it.parent || ''}
                    options={[{ label: 'top level', value: '' }, ...parents.map(p => ({ label: p.name || 'untitled link', value: p.id }))]}
                    singleSelectOnly
                    searchable={parents.length > 8}
                    onChange={(v) => setParent(it.id, Array.isArray(v) ? '' : (v || ''))}
                  />
                </div>
                <p className={t.help}>One level deep. Sub-links open under their link in the side nav.</p>
              </div>
            </>
          )}
        </div>

        <div className={t.editorFooter}>
          <Button activeStyle="linkMetaDanger" onClick={() => remove(it.id)}>
            <Icon icon="TrashCan" className={t.removeBtnIcon} />
            remove{children.length ? ` (and ${children.length} sub-link${children.length === 1 ? '' : 's'})` : ''}
          </Button>
          <span className={t.spacer} />
          <Button activeStyle="small" onClick={() => move(it.id, -1)}>up</Button>
          <Button activeStyle="small" onClick={() => move(it.id, 1)}>down</Button>
          <Button activeStyle="small" onClick={() => toggleOpen(it.id)}>done</Button>
        </div>
      </div>
    );
  };

  const secondaryCard = () => (
    <div className={t.card}>
      <div className={t.cardHeader}>
        <span className={t.cardTitle}>links</span>
        <span className={t.count}>{linkCount}</span>
        <span className={t.spacer} />
        {!readOnly && (
          <>
            {hasPrimary && primaryTree.length > 0 && (confirmCopy ? (
              <span className={t.confirmRow}>
                <span className={t.confirmLabel}>Replace these {linkCount} links with the pages?</span>
                <Button activeStyle="linkMetaDanger" onClick={copyFromPages}>replace</Button>
                <Button activeStyle="linkMeta" onClick={() => setConfirmCopy(false)}>cancel</Button>
              </span>
            ) : (
              <Button activeStyle="small" onClick={() => (items.length ? setConfirmCopy(true) : copyFromPages())}>
                <Icon icon="Copy" className={t.ghostBtnIcon} />copy from pages
              </Button>
            ))}
            <Button activeStyle="small" onClick={addHeading}>
              <Icon icon="Minus" className={t.ghostBtnIcon} />heading
            </Button>
            <Button activeStyle="primary" onClick={addLink}>
              <Icon icon="Plus" className={t.addBtnIcon} />add link
            </Button>
          </>
        )}
      </div>

      {!items.length && (
        <div className={t.empty}>No links yet, so the side nav would be empty.{hasPrimary ? ' Copy the pages to start, or add links one at a time.' : ''}</div>
      )}

      <ol className={t.list}>
        {items.map(it => {
          const open = openId === it.id;
          const child = Boolean(it.parent);
          const dropProps = {
            onDragOver: (e) => { e.preventDefault(); if (dragOver !== it.id) setDragOver(it.id); },
            onDragLeave: () => setDragOver(null),
            onDrop: (e) => { e.preventDefault(); dropOn(it.id); },
          };
          return (
            <li key={it.id} className={`${open ? t.rowOpen : t.row} ${dragOver === it.id ? t.rowDragOver : ''}`} {...dropProps}>
              <div className={child ? t.childRowHead : t.rowHead} onClick={() => toggleOpen(it.id)}>
                {!readOnly && (
                  <span
                    className={t.grip}
                    draggable
                    title="drag to reorder"
                    onClick={(e) => e.stopPropagation()}
                    onDragStart={(e) => { dragFrom.current = it.id; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', it.id); } catch { /* some browsers refuse */ } }}
                  >
                    <Icon icon="Reorder" className={t.gripIcon} />
                  </span>
                )}
                {child && <span className={t.childTick} />}
                {isHeading(it)
                  ? <span className={t.headingTile}><Icon icon="Minus" className={t.rowIcon} /></span>
                  : <span className={t.rowIconTile}>{it.icon ? <Icon icon={it.icon} className={t.rowIcon} /> : <span className={t.noIconDot} />}</span>}
                <span className={t.rowText}>
                  {isHeading(it)
                    ? <span className={t.headingName}>{it.name || 'untitled heading'}</span>
                    : <span className={it.name ? t.rowName : t.rowNamePlaceholder}>{it.name || 'untitled link'}</span>}
                  {!isHeading(it) && <span className={t.rowPath}>{destText(it)}{kindOf(it) === 'url' ? ' ↗' : ''}</span>}
                </span>
                <span className={t.kindNote}>{kindLabel[kindOf(it)]}</span>
                {!readOnly && <Icon icon={open ? 'CaretDown' : 'ArrowRight'} className={t.chevron} />}
              </div>
              {open && editorFor(it)}
            </li>
          );
        })}
      </ol>
    </div>
  );

  const primaryCard = () => (
    <div className={t.card}>
      <div className={t.cardHeader}>
        <span className={t.cardTitle}>pages</span>
        <span className={t.count}>{pages.length}</span>
      </div>
      {!primaryTree.length && <div className={t.empty}>This pattern has no published pages in its nav yet.</div>}
      <ol className={t.list}>
        {primaryTree.map(({ page, kids }) => (
          <React.Fragment key={page.id}>
            <li className={t.treeRow}>
              <span className={t.rowIconTile}>{page.icon && page.icon !== 'none' ? <Icon icon={page.icon} className={t.rowIcon} /> : <span className={t.noIconDot} />}</span>
              <span className={t.rowText}>
                <span className={t.rowName}>{page.title || 'untitled'}</span>
                <span className={t.rowPath}>/{page.url_slug || ''}</span>
              </span>
            </li>
            {kids.map(k => (
              <li key={k.id} className={t.treeChildRow}>
                <span className={t.treeTick} />
                <span className={t.rowText}>
                  <span className={t.rowName}>{k.title || 'untitled'}</span>
                  <span className={t.rowPath}>/{k.url_slug || ''}</span>
                </span>
              </li>
            ))}
          </React.Fragment>
        ))}
      </ol>
      {notInNav.length > 0 && (
        <div className={t.notInNav}>
          <Icon icon="EyeOff" className={t.notInNavIcon} />
          <span>Not in the nav: {notInNav.slice(0, 12).map(p => `${p.title || 'untitled'} (${p.published === 'draft' ? 'draft' : 'hidden in nav'})`).join(' · ')}{notInNav.length > 12 ? ` · and ${notInNav.length - 12} more` : ''}</span>
        </div>
      )}
    </div>
  );

  const preview = () => {
    const railLink = (it, key) => (
      <div key={key} className={t.previewRailLink}>
        {it.icon && it.icon !== 'none' ? <Icon icon={it.icon} className={t.previewRailIcon} /> : <span className={t.previewRailIconBlank} />}
        <span className={t.previewRailName}>{it.name}</span>
        {it.external && <Icon icon="ArrowUpRight" className={t.previewRailIcon} />}
      </div>
    );
    const sub = (kids, key) => kids.length ? (
      <div key={key} className={t.previewRailSub}>
        {kids.map((k, i) => <div key={i} className={t.previewRailSubLink}>{k.name}</div>)}
      </div>
    ) : null;
    let rows = [];
    if (mode === 'main') {
      primaryTree.forEach(({ page, kids }) => {
        rows.push(railLink({ name: page.title || 'untitled', icon: page.icon }, `p${page.id}`));
        rows.push(sub(kids.map(k => ({ name: k.title || 'untitled' })), `s${page.id}`));
      });
    } else {
      items.filter(it => !it.parent).forEach(it => {
        if (isHeading(it)) { rows.push(<div key={it.id} className={t.previewRailHeading}>{it.name}</div>); return; }
        rows.push(railLink({ name: it.name || 'untitled link', icon: it.icon, external: kindOf(it) === 'url' }, it.id));
        rows.push(sub(items.filter(c => c.parent === it.id).map(c => ({ name: c.name || 'untitled link' })), `s${it.id}`));
      });
    }
    rows = rows.filter(Boolean);
    return (
      <div className={t.previewCard}>
        <div className={t.previewHeader}>
          <span className={t.previewTitle}>preview</span>
        </div>
        <div className={t.previewBody}>
          <div className={t.previewRail}>
            <div className={t.previewRailHead}><Icon icon="Tile" className={t.previewRailHeadIcon} />{patternName}</div>
            <div className={t.previewRailNav}>
              {rows.length ? rows : <p className={t.previewRailEmpty}>empty</p>}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className={t.wrapper}>
      <MenusHeader
        t={t}
        Icon={Icon}
        tabs={tabs}
        scopeIcon="Layers"
        scopeLabel={`saved on this pattern · only ${patternName}`}
        actions={
          <>
            {justSaved && !dirty && <span className={t.savedNote}>saved</span>}
            {dirty && <span className={t.dirtyNote}><span className={t.dirtyDot} />unsaved</span>}
            {dirty && <Button activeStyle="action" disabled={saving} onClick={discard}>discard</Button>}
            {dirty && (
              <Button
                activeStyle="primary"
                disabled={saving || saveBlocked}
                onClick={save}
              >{saving ? 'saving…' : 'save'}</Button>
            )}
          </>
        }
      />

      {error && <div className={t.error}>{error}</div>}

      {loading ? <div className={t.loading}>Loading…</div> : (
        <>
          {hasPrimary && (
            <div className={t.modeRow}>
              <span className={t.modeLabel}>side nav shows</span>
              <div className={t.segmented}>
                <Button disabled={readOnly} activeStyle={mode === 'main' ? 'segmentOn' : 'segment'} onClick={() => switchMode('main')}>primary nav · pages</Button>
                <Button disabled={readOnly} activeStyle={mode === 'secondary' ? 'segmentOn' : 'segment'} onClick={() => switchMode('secondary')}>secondary nav · custom</Button>
              </div>
            </div>
          )}

          {(modeNotice || readOnly) && (
            <div className={t.notice}>
              <Icon icon="InfoCircle" className={t.noticeIcon} />
              <span>
                {modeNotice}
                {readOnly && <> Only people who can edit this pattern can change it.</>}
              </span>
            </div>
          )}
          {mode === 'secondary' && saved.topNavSecondary && (
            <div className={t.warnNotice}>
              <Icon icon="Alert" className={t.warnNoticeIcon} />
              <span>The top nav shows this list too (Theme tab → layout → TopNav Menu), so changes here show in both.</span>
            </div>
          )}

          <div className={t.grid}>
            <div className={t.listCol}>
              {mode === 'main' ? primaryCard() : secondaryCard()}
              <div className={t.footerLinks}>
                {mode === 'main' && hasPrimary && !readOnly && primaryTree.length > 0 && (
                  <Button
                    activeStyle="linkMeta"
                    // a saved list is never replaced without asking: switch over and ask there
                    onClick={() => { if (items.length) { switchMode('secondary'); setConfirmCopy(true); } else copyFromPages(); }}
                  >start a secondary nav from these pages</Button>
                )}
              </div>
            </div>
            <div className={t.previewCol}>{preview()}</div>
          </div>
        </>
      )}
    </div>
  );
}
