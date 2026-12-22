import React from 'react';
import { set } from 'lodash-es';
import { AdminContext } from '../../context';
import { AuthContext } from '../../../auth/context';
import { ThemeContext, mergeTheme } from '../../../../ui/useTheme';
import defaultTheme from '../../../../ui/defaultTheme';
import { getInstance } from '../../../../utils/type-utils';
import { patternCan, EDIT_PATTERN } from '../../../../dms-manager/auth/admin';
import { sideNavEditorTheme } from './sideNavEditor.theme';
import MenusHeader from './menusHeader';

// Pattern Editor → Menus → side nav / top nav (menusTab.jsx; `target` is 'sideNav'
// or 'topNav'). What that nav shows:
//   none      hidden: layout.options.<target>.size 'none', the key Layout hides it
//             by; any other choice turns it back on (the theme's own size, else 'compact')
//   primary   ('main')      the list generated from the pattern's pages on every
//                           load (title, order, nesting, hide-in-nav: the Pages tab)
//   secondary ('secondary') a hand-made list: links, headings, one level of sub-links
//   widgets   (nav 'none')  the nav shows its widgets and no links
// Beside the choice: the nav's LOOK (`<target>.activeStyle`, one of the theme's named
// sidenav / topnav styles; empty = the theme's default) and, for pages, its DEPTH
// (`<target>.navDepth`, nav2Level: 1 = the whole tree, 2 = the pages under the
// top-level page being viewed, 3 = one level further). Layout reads both for either nav.
// Under the links, the nav's WIDGETS: the two slots Layout renders (getMenu), side nav
// topMenu / bottomMenu, top nav leftMenu / rightMenu. Each entry is { type, options?,
// groups? }: a registered widget (ui/widgets registerWidget), the settings it declares
// (`settings`, saved in `options`) and who sees it (Layout filters by `groups` as for links).
// The two navs share ONE custom list, as Layout always has (owner, 2026-12-07: keep
// today's setup). A link or sub-link can be limited to groups (`groups`, as in the user
// menu); Layout hides it from everyone else (utils/nav.js filterNavByGroups).
// All of it lives on the pattern row's theme, under keys the renderers already read
// (ui/components/Layout.jsx, utils/nav.js dataItemsNav):
//   theme.layout.options.<sideNav|topNav>.nav   'main' | 'secondary'
//   theme.layout.options.<sideNav|topNav>.size  'none' hides that nav
//   theme.layout.options.<…>.<slot>             the widget slots
//   theme.navOptions.secondaryNav.navItems   the secondary list
//   theme.navOptions.secondaryNav._replace   ['navItems']: a saved list REPLACES a
//                                            theme's own list (mergeTheme), never
//                                            merges with it position by position
// Links are the author's to keep right (owner, 2026-12-07): nothing tracks a
// page's rename. Saving shows after a reload (routes build once per load).
// Which choices a pattern type gets: its registry admin.navModes.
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
      if (Array.isArray(v) && !v.length) return;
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

const MODE_LABELS = { none: 'none', main: 'primary nav · pages', secondary: 'secondary nav · custom', widgets: 'widgets only' };
// navDepth choices (utils/nav.js nav2Level)
const DEPTHS = [
  { value: 1, label: 'the whole tree' },
  { value: 2, label: 'the section being viewed' },
  { value: 3, label: 'one level further down' },
];
const DEFAULT_STYLE = '__default__';
// The top nav preview is drawn at full size as on a desktop window (Tailwind's xl) and scrolls
// sideways in the preview column: drawn at the column's own width its links would wrap as they
// never do on a page, and scaled down to fit it's too small to read.
const TOP_CANVAS = { width: 1280, height: 300 };
const SLOTS = {
  sideNav: [{ key: 'topMenu', label: 'top' }, { key: 'bottomMenu', label: 'bottom' }],
  topNav: [{ key: 'leftMenu', label: 'left' }, { key: 'rightMenu', label: 'right' }],
};
// A slot entry as saved: editor-only keys (`_…`) and empty options, groups and settings left out.
const cleanWidget = (w) => {
  const options = Object.fromEntries(Object.entries(w?.options || {})
    .filter(([, v]) => v !== undefined && v !== null && `${v}`.trim() !== '')
    .map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
  return {
    ...Object.fromEntries(Object.entries(w || {}).filter(([k]) => !k.startsWith('_') && k !== 'options' && k !== 'groups')),
    ...(Object.keys(options).length ? { options } : {}),
    ...(Array.isArray(w?.groups) && w.groups.length ? { groups: w.groups } : {}),
  };
};
const cleanSlots = (slots) => Object.fromEntries(Object.entries(slots || {}).map(([k, list]) => [k, (list || []).map(cleanWidget)]));
// "preview as" option for a viewer in no particular group (signed in or not)
const ANY_VIEWER = '__any__';
const TOP_LEVEL = '__top__';

// A widget in the preview that throws draws as its name instead of taking the editor down.
class PreviewBoundary extends React.Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e) { console.error('<SideNavEditor:preview widget>', e); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export default function SideNavEditor({ value, apiLoad, apiUpdate, modes = ['main', 'secondary'], target = 'sideNav', tabs = null }) {
  const themeCtx = React.useContext(ThemeContext);
  const { UI, theme } = themeCtx || {};
  const { Icon, MultiSelect, Button, Input, FieldLabel, SideNav, TopNav } = UI;
  const t = { ...sideNavEditorTheme, ...(theme?.admin?.sideNavEditor || {}) };
  const { app, user, themes, authPermissions } = React.useContext(AdminContext) || {};
  const { AuthAPI } = React.useContext(AuthContext) || {};

  const patternName = value?.name || 'this pattern';
  const hasPrimary = modes.includes('main');
  const isTop = target === 'topNav';
  const otherTarget = isTop ? 'sideNav' : 'topNav';
  const navName = isTop ? 'top nav' : 'side nav';
  const otherName = isTop ? 'side nav' : 'top nav';
  // either nav can be switched off, or show its widgets and no links
  const choices = ['none', ...modes, 'widgets'];
  const slots = SLOTS[target] || [];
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
  const [groups, setGroups] = React.useState([]);
  const [viewer, setViewer] = React.useState('');
  const [widgets, setWidgets] = React.useState({});
  const [openWidget, setOpenWidget] = React.useState(null);   // `${slot}:${index}`
  const [activeStyle, setActiveStyle] = React.useState('');
  const [navDepth, setNavDepth] = React.useState(1);
  // the top nav preview's frame: it opens scrolled to where the bar's first widget or link starts
  // (a top nav centres its content, so the left of a desktop-wide drawing is empty)
  const topFrame = React.useRef(null);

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
    const opts = layoutOptions?.[target] || {};
    const other = layoutOptions?.[otherTarget] || {};
    return {
      mode: opts.size === 'none' ? 'none' : opts.nav === 'none' ? 'widgets' : opts.nav === 'secondary' ? 'secondary' : 'main',
      // the other nav shows this same list (and is showing at all)
      otherShowsList: other.nav === 'secondary' && other.size !== 'none',
      otherOff: other.size === 'none',
      activeStyle: opts.activeStyle ?? '',
      navDepth: Math.max(1, Math.floor(+opts.navDepth) || 1),
      items: toEditorItems(Array.isArray(own) ? own : themeItems),
      widgets: Object.fromEntries((SLOTS[target] || []).map(({ key }) => [key, (Array.isArray(opts[key]) ? opts[key] : []).filter(w => w?.type)])),
    };
  }, [patternRow?.theme, baseTheme, target, otherTarget]);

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
      setError(`Could not load the ${navName}.`);
    } finally {
      setLoading(false);
    }
  }, [apiLoad, app, value?.id, value?.type, hasPrimary, navName]);

  React.useEffect(() => { load(); }, [load]);

  // the site's groups, for "who sees it" and "preview as" (as the user menu editor loads them)
  React.useEffect(() => {
    let cancelled = false;
    if (!user?.token || !AuthAPI?.getGroups) return;
    AuthAPI.getGroups({ user })
      .then(res => { if (!cancelled) setGroups((res?.groups || []).map(g => g?.name ?? g).filter(g => typeof g === 'string' && g !== 'public' && g !== 'authenticated')); })
      .catch(e => console.error('<SideNavEditor:groups>', e));
    return () => { cancelled = true; };
  }, [user?.token]);
  // groups already on a link or widget stay pickable even if the auth server doesn't list them
  const allGroups = React.useMemo(() => [...new Set([
    ...groups, ...items.flatMap(it => it?.groups || []), ...Object.values(widgets).flat().flatMap(w => w?.groups || []),
  ])], [groups, items, widgets]);
  // The theme this pattern's pages get (getPatternTheme): the selected theme with the
  // pattern's own keys over it. The preview draws the nav with it.
  const previewTheme = React.useMemo(
    () => mergeTheme(baseTheme.theme, parseJSON(patternRow?.theme) || {}),
    [baseTheme, patternRow?.theme],
  );
  // the theme's named looks for this nav (sidenav / topnav `styles`); saved by name, or by
  // position for an unnamed style (getComponentTheme takes either), as the Theme tab saved them
  const navStyles = React.useMemo(() => {
    const styles = previewTheme?.[isTop ? 'topnav' : 'sidenav']?.styles;
    return (Array.isArray(styles) ? styles : []).map((st, i) => ({ value: st?.name || i, label: st?.name || `style ${i + 1}`, index: i }));
  }, [previewTheme, isTop]);
  // a saved index or name, as the option it names
  const styleValue = (v) => {
    if (`${v}` === '') return DEFAULT_STYLE;
    const hit = navStyles.find(o => `${o.value}` === `${v}` || `${o.index}` === `${v}`);
    return hit ? `${hit.value}` : `${v}`;
  };
  // the registered widgets (ui/widgets), and any a site theme adds; internal ones aren't offered
  const widgetDefs = React.useMemo(() => ({ ...(defaultTheme?.widgets || {}), ...(theme?.widgets || {}) }), [theme?.widgets]);
  // and the ones the pattern's pages draw with (Layout reads its theme's `widgets`)
  const previewWidgets = React.useMemo(() => ({ ...widgetDefs, ...(previewTheme?.widgets || {}) }), [widgetDefs, previewTheme]);

  // Seed the draft from what's saved. A type without a primary list starts on
  // secondary even if its theme says 'main' (which shows nothing there).
  const savedModeForType = hasPrimary || saved.mode !== 'main' ? saved.mode : 'secondary';
  React.useEffect(() => {
    if (loading) return;
    setMode(savedModeForType);
    setItems(clone(saved.items));
    setWidgets(clone(saved.widgets));
    setActiveStyle(saved.activeStyle);
    setNavDepth(saved.navDepth);
  }, [loading, saved, savedModeForType]);

  React.useLayoutEffect(() => {
    const frame = topFrame.current;
    if (!frame) return;
    // the bar's visible leaves (a link's text, a widget's icon), not the full-width rows holding them
    const lefts = [...frame.querySelectorAll('nav *')]
      .filter(el => !el.children.length)
      .map(el => el.getBoundingClientRect())
      .filter(r => r.width > 0)
      .map(r => r.left - frame.getBoundingClientRect().left + frame.scrollLeft);
    if (lefts.length) frame.scrollLeft = Math.max(0, Math.min(...lefts) - 16);
  }, [isTop, loading, mode, activeStyle]);

  const fingerprint = (list) => JSON.stringify(toNavItems(list));
  const listChanged = fingerprint(items) !== fingerprint(saved.items);
  // A type without a primary list that's saved as 'main' needs a save to show anything.
  const modeChanged = mode !== saved.mode;
  const lookChanged = `${activeStyle}` !== `${saved.activeStyle}` || navDepth !== saved.navDepth;
  const slotsJSON = (w) => JSON.stringify(slots.map(({ key }) => (w?.[key] || []).map(cleanWidget)));
  const widgetsChanged = slotsJSON(widgets) !== slotsJSON(saved.widgets);
  const dirty = !loading && (modeChanged || (mode === 'secondary' && listChanged) || widgetsChanged || lookChanged);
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
  // `_restricted` is draft-only (toNavItems drops `_` keys): it keeps the group picker
  // open while the author is still choosing, as in the user menu editor.
  const setRestricted = (id, on) => update(next => { const it = next[at(next, id)]; it._restricted = on; if (!on) delete it.groups; });
  const setLinkGroups = (id, v) => update(next => {
    next[at(next, id)].groups = (Array.isArray(v) ? v : [v]).filter(g => typeof g === 'string' && g);
  });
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
  // ── widget edits ──
  const updateWidgets = (fn) => { if (readOnly) return; setJustSaved(false); setWidgets(prev => { const next = clone(prev); fn(next); return next; }); };
  const widgetAt = (next, key) => { const [slot, i] = key.split(':'); return next[slot]?.[+i]; };
  const addWidget = (slot, type) => {
    if (!type || Array.isArray(type)) return;
    const index = (widgets[slot] || []).length;
    updateWidgets(next => { next[slot] = [...(next[slot] || []), { type }]; });
    setOpenWidget(`${slot}:${index}`);
  };
  const removeWidget = (key) => { const [slot, i] = key.split(':'); updateWidgets(next => { next[slot].splice(+i, 1); }); setOpenWidget(null); };
  const moveWidget = (key, dir) => {
    const [slot, i] = key.split(':'); const j = +i + dir;
    if (j < 0 || j >= (widgets[slot] || []).length) return;
    updateWidgets(next => { const l = next[slot]; [l[+i], l[j]] = [l[j], l[+i]]; });
    setOpenWidget(`${slot}:${j}`);
  };
  const setWidgetRestricted = (key, on) => updateWidgets(next => { const w = widgetAt(next, key); w._restricted = on; if (!on) delete w.groups; });
  const setWidgetGroups = (key, v) => updateWidgets(next => { widgetAt(next, key).groups = (Array.isArray(v) ? v : [v]).filter(g => typeof g === 'string' && g); });
  const setWidgetOption = (key, opt, val) => updateWidgets(next => { const w = widgetAt(next, key); w.options = { ...(w.options || {}), [opt]: val }; });

  const toggleOpen = (id) => { if (readOnly) return; setOpenId(openId === id ? null : id); setPickerOpen(false); setIconQuery(''); };
  const switchMode = (m) => { if (readOnly || m === mode) return; setMode(m); setOpenId(null); setJustSaved(false); setConfirmCopy(false); };
  const discard = () => { setActiveStyle(saved.activeStyle); setNavDepth(saved.navDepth); setMode(savedModeForType); setItems(clone(saved.items)); setWidgets(clone(saved.widgets)); setOpenId(null); setOpenWidget(null); setPickerOpen(false); setConfirmCopy(false); };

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
      if (mode === 'none') {
        set(nextTheme, `layout.options.${target}.size`, 'none');
      } else {
        set(nextTheme, `layout.options.${target}.nav`, mode === 'widgets' ? 'none' : mode);
        // showing a nav that was off: the theme's own size, else 'compact' (a top nav
        // with no size shows nothing in some themes, so it gets one too)
        const size = nextTheme.layout.options[target]?.size;
        if (size === 'none' || (isTop && !size)) {
          const themeSize = baseTheme.theme?.layout?.options?.[target]?.size;
          set(nextTheme, `layout.options.${target}.size`, themeSize && themeSize !== 'none' ? themeSize : 'compact');
        }
      }
      if (lookChanged) {
        const opts = nextTheme.layout.options[target] || {};
        if (`${activeStyle}` === '') delete opts.activeStyle; else opts.activeStyle = activeStyle;
        if (navDepth > 1) opts.navDepth = navDepth; else delete opts.navDepth;
        set(nextTheme, `layout.options.${target}`, opts);
      }
      if (widgetsChanged) {
        Object.entries(cleanSlots(widgets)).forEach(([slot, list]) => set(nextTheme, `layout.options.${target}.${slot}`, list));
      }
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
      setOpenWidget(null);
      setJustSaved(true);
    } catch (e) {
      console.error('<SideNavEditor:save>', e);
      setError(`Could not save the ${navName}.`);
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

  // "who sees it" for a link or a widget: everyone, or members of any picked group
  const whoSeesIt = (entry, onRestrict, onGroups) => {
    const restricted = entry._restricted ?? (entry.groups || []).length > 0;
    return (
      <>
        <div className={t.labelCell}><FieldLabel activeStyle="inline" text="who sees it" /></div>
        <div className={t.audienceWrap}>
          <div className={t.segmented}>
            <Button activeStyle={!restricted ? 'segmentOn' : 'segment'} onClick={() => onRestrict(false)}>everyone</Button>
            <Button activeStyle={restricted ? 'segmentOn' : 'segment'} onClick={() => onRestrict(true)}>only some groups</Button>
          </div>
          {restricted && (
            <>
              <div className={t.groupSelect}>
                <MultiSelect
                  value={entry.groups || []}
                  options={allGroups.map(g => ({ label: g, value: g }))}
                  placeholder="search groups…"
                  searchable
                  onChange={onGroups}
                />
              </div>
              <p className={t.help}>{(entry.groups || []).length
                ? 'Shown to members of any selected group.'
                : 'No group picked yet, so everyone still sees it.'}</p>
            </>
          )}
        </div>
      </>
    );
  };
  const audience = (entry) => ((entry.groups || []).length ? (
    <span className={t.audienceChip} title={entry.groups.join(', ')}>
      <Icon icon="Lock" className={t.audienceChipIcon} />
      <span className={t.audienceChipText}>{entry.groups.length === 1 ? entry.groups[0] : `${entry.groups.length} groups`}</span>
    </span>
  ) : <span className={t.audienceAll}>everyone</span>);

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

          {!isHeading(it) && whoSeesIt(it, (on) => setRestricted(it.id, on), (v) => setLinkGroups(it.id, v))}

          {/* a link to one of this pattern's pages can bring the reader's page variables along
              (utils/nav.js carryPageVariables: only the URL variables that page declares) */}
          {kindOf(it) === 'page' && (
            <>
              <div className={t.labelCell}><FieldLabel activeStyle="inline" text="page variables" /></div>
              <div className={t.audienceWrap}>
                <div className={t.segmented}>
                  <Button activeStyle={!it.keepPageVariables ? 'segmentOn' : 'segment'} onClick={() => setField(it.id, 'keepPageVariables', undefined)}>start fresh</Button>
                  <Button activeStyle={it.keepPageVariables ? 'segmentOn' : 'segment'} onClick={() => setField(it.id, 'keepPageVariables', true)}>keep</Button>
                </div>
                <p className={t.help}>{it.keepPageVariables
                  ? 'Opens the page with the values the reader has now, for the variables that page reads from the URL.'
                  : 'Opens the page on its defaults, except variables the page itself keeps from the previous page.'}</p>
              </div>
            </>
          )}

          {canNest && (
            <>
              <div className={t.labelCell}><FieldLabel activeStyle="inline" text="sits under" /></div>
              <div>
                <div className={t.parentSelect}>
                  <MultiSelect
                    // a named value for "top level": the select shows nothing for ''
                    value={it.parent || TOP_LEVEL}
                    options={[{ label: 'top level', value: TOP_LEVEL }, ...parents.map(p => ({ label: p.name || 'untitled link', value: p.id }))]}
                    singleSelectOnly
                    searchable={parents.length > 8}
                    onChange={(v) => setParent(it.id, Array.isArray(v) || !v || v === TOP_LEVEL ? '' : v)}
                  />
                </div>
                <p className={t.help}>One level deep. Sub-links open under their link.</p>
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
        <div className={t.empty}>No links yet, so the {navName} would be empty.{hasPrimary ? ' Copy the pages to start, or add links one at a time.' : ''}</div>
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
                {!isHeading(it) && audience(it)}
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

  const widgetLabel = (type) => widgetDefs[type]?.label || type;
  const widgetsCard = () => {
    const inUse = new Set(slots.flatMap(({ key }) => (widgets[key] || []).map(w => w.type)));
    const addable = Object.entries(widgetDefs).filter(([type, d]) => !d?.internal && !inUse.has(type))
      .map(([type, d]) => ({ label: d?.label || type, value: type }));
    return (
      <div className={mode === 'widgets' ? t.widgetsCardSolo : t.widgetsCard}>
        <div className={t.cardHeader}><span className={t.cardTitle}>widgets</span></div>
        {slots.map(({ key: slot, label }) => {
          const list = widgets[slot] || [];
          return (
            <div key={slot} className={t.slotBlock}>
              <div className={t.slotHead}>
                <span className={t.slotLabel}>{label}</span>
                <span className={t.spacer} />
                {!readOnly && addable.length > 0 && (
                  <div className={t.slotAdd}>
                    <MultiSelect value="" options={addable} placeholder="add widget…" singleSelectOnly searchable={false} onChange={(v) => addWidget(slot, v)} />
                  </div>
                )}
              </div>
              {!list.length && <p className={t.slotEmpty}>Nothing here.</p>}
              {list.length > 0 && (
                <ol className={t.slotList}>
                  {list.map((w, i) => {
                    const key = `${slot}:${i}`;
                    const open = openWidget === key;
                    const settings = widgetDefs[w.type]?.settings || [];
                    return (
                      <li key={key} className={open ? t.widgetRowOpen : t.widgetRow}>
                        <div className={t.widgetRowHead} onClick={() => { if (!readOnly) setOpenWidget(open ? null : key); }}>
                          <span className={t.rowText}>
                            <span className={t.rowName}>{widgetLabel(w.type)}</span>
                            {settings.some(s => w.options?.[s.key]) && (
                              <span className={t.rowPath}>{settings.map(s => w.options?.[s.key]).filter(Boolean).join(' · ')}</span>
                            )}
                            {!widgetDefs[w.type] && <span className={t.rowPath}>not registered on this site</span>}
                          </span>
                          {audience(w)}
                          {!readOnly && <Icon icon={open ? 'CaretDown' : 'ArrowRight'} className={t.chevron} />}
                        </div>
                        {open && (
                          <div className={t.widgetEditor}>
                            <div className={t.fields}>
                              {settings.map(s => (
                                <React.Fragment key={s.key}>
                                  <div className={t.labelCell}><FieldLabel activeStyle="inline" htmlFor={`sw-${key}-${s.key}`} text={s.label || s.key} /></div>
                                  <div>
                                    <Input id={`sw-${key}-${s.key}`} value={w.options?.[s.key] ?? ''} placeholder={s.placeholder || ''}
                                      onChange={(e) => setWidgetOption(key, s.key, e.target.value)} />
                                    {s.help && <p className={t.help}>{s.help}</p>}
                                  </div>
                                </React.Fragment>
                              ))}
                              {whoSeesIt(w, (on) => setWidgetRestricted(key, on), (v) => setWidgetGroups(key, v))}
                            </div>
                            <div className={t.editorFooter}>
                              <Button activeStyle="linkMetaDanger" onClick={() => removeWidget(key)}>
                                <Icon icon="TrashCan" className={t.removeBtnIcon} />remove
                              </Button>
                              <span className={t.spacer} />
                              <Button activeStyle="small" onClick={() => moveWidget(key, -1)}>up</Button>
                              <Button activeStyle="small" onClick={() => moveWidget(key, 1)}>down</Button>
                              <Button activeStyle="small" onClick={() => setOpenWidget(null)}>done</Button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          );
        })}
      </div>
    );
  };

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

  // The nav as one viewer gets it: the side nav's rail or the top nav's bar, with
  // links gated to other groups left out (the same rule as Layout's filterNavByGroups).
  const preview = () => {
    const sees = (it) => !it?.groups?.length || (viewer && it.groups.includes(viewer));
    let hidden = 0;
    const list = [];
    let depthNote = '';
    // where each link goes (never followed here: the preview's clicks are stopped)
    const pagePath = (pg) => `/${pg.url_slug || ''}`;
    const linkPath = (it) => `${it.url_slug || ''}`.trim() || `#${it.id}`;
    if (mode === 'main' && navDepth > 1) {
      // what a page in the first section with sub-pages would show (nav2Level)
      const section = primaryTree.find(({ kids }) => kids.length);
      if (section) {
        depthNote = `As on a page under ${section.page.title || 'untitled'}.`;
        const grand = (k) => pages.filter(c => `${c.parent}` === `${k.id}` && c.published !== 'draft' && !c.hide_in_nav).sort((a, b) => (+a.index || 0) - (+b.index || 0));
        if (navDepth === 2) section.kids.forEach(k => list.push({ key: `p${k.id}`, name: k.title || 'untitled', icon: k.icon, path: pagePath(k), kids: grand(k).map(g => ({ key: g.id, name: g.title || 'untitled', path: pagePath(g) })) }));
        else {
          const k = section.kids.find(x => grand(x).length);
          if (k) { depthNote = `As on a page under ${k.title || 'untitled'}.`; grand(k).forEach(g => list.push({ key: `p${g.id}`, name: g.title || 'untitled', icon: g.icon, path: pagePath(g), kids: [] })); }
        }
      }
    } else if (mode === 'main') {
      primaryTree.forEach(({ page, kids }) => list.push({ key: `p${page.id}`, name: page.title || 'untitled', icon: page.icon, path: pagePath(page), kids: kids.map(k => ({ key: k.id, name: k.title || 'untitled', path: pagePath(k) })) }));
    } else {
      items.filter(it => !it.parent).forEach(it => {
        if (!isHeading(it) && !sees(it)) { hidden += 1 + items.filter(c => c.parent === it.id).length; return; }
        const kids = items.filter(c => c.parent === it.id).filter(c => { if (sees(c)) return true; hidden += 1; return false; });
        list.push({ key: it.id, heading: isHeading(it), name: it.name || (isHeading(it) ? '' : 'untitled link'), icon: it.icon, path: linkPath(it), kids: kids.map(c => ({ key: c.id, name: c.name || 'untitled link', path: linkPath(c) })) });
      });
    }
    const opened = list.find(x => x.kids.length);
    // the widget slots, as this viewer gets them (Layout's getMenu)
    let hiddenWidgets = 0;
    const slotFor = (slot) => (widgets[slot] || []).filter(w => { if (sees(w)) return true; hiddenWidgets += 1; return false; });
    const chip = (w, i) => <span key={i} className={t.previewWidget}>{w.options?.label || widgetLabel(w.type)}</span>;
    const [firstSlot, secondSlot] = slots.map(s => slotFor(s.key));
    const noLinks = mode === 'widgets';
    // the nav itself, drawn by the site's own SideNav / TopNav in the look picked above: the
    // first link stands for the page being viewed, and the first with sub-links is open
    const firstLink = list.find(x => !x.heading);
    const navItems = noLinks ? [] : list.map(x => (x.heading ? { name: x.name } : {
      name: x.name,
      icon: x.icon && x.icon !== 'none' ? x.icon : undefined,
      path: x.path,
      active: x === firstLink,
      defaultOpen: x === opened,
      subMenus: x.kids.map(k => ({ name: k.name, path: k.path })),
    }));
    // a widget as the site draws it; one that isn't registered here, or fails, as its name
    const widgetEl = (w, i) => {
      const Comp = previewWidgets[w.type]?.component;
      return Comp
        ? <PreviewBoundary key={i} fallback={chip(w, i)}><Comp {...(w.options || {})} /></PreviewBoundary>
        : chip(w, i);
    };
    const look = activeStyle === '' ? undefined : activeStyle;
    // links with no icon, for a look that draws only icons
    const links = noLinks ? [] : list.filter(x => !x.heading);
    const linkTotal = links.length;
    const noIcon = links.filter(x => !x.icon || x.icon === 'none').length;
    // links and buttons in the preview do nothing (it's a picture of the nav, not a way off this page)
    const stopClicks = (e) => { if (e.target.closest?.('a,button')) { e.preventDefault(); e.stopPropagation(); } };
    const hiddenNote = [hidden ? `${hidden} ${hidden === 1 ? 'link' : 'links'}` : '', hiddenWidgets ? `${hiddenWidgets} ${hiddenWidgets === 1 ? 'widget' : 'widgets'}` : '']
      .filter(Boolean).join(' and ');
    return (
      <div className={t.previewCard}>
        <div className={t.previewHeader}>
          <span className={t.previewTitle}>preview as</span>
          <span className={t.spacer} />
          <div className={t.viewerSelect}>
            <MultiSelect
              value={viewer || ANY_VIEWER}
              options={[{ label: 'anyone', value: ANY_VIEWER }, ...allGroups.map(g => ({ label: g, value: g }))]}
              placeholder="search groups…"
              singleSelectOnly
              searchable
              onChange={(v) => setViewer(v && v !== ANY_VIEWER && !Array.isArray(v) ? v : '')}
            />
          </div>
        </div>
        <div className={t.previewBody}>
          <ThemeContext.Provider value={{ ...(themeCtx || {}), theme: previewTheme }}>
            {isTop ? (
              <div ref={topFrame} className={t.previewFrameTop} onClickCapture={stopClicks}>
                <div className={t.previewTopCanvas} style={{ width: TOP_CANVAS.width, height: TOP_CANVAS.height }}>
                  <TopNav
                    activeStyle={look}
                    leftMenu={<>{firstSlot.map(widgetEl)}</>}
                    menuItems={navItems}
                    rightMenu={<>{secondSlot.map(widgetEl)}</>}
                  />
                </div>
              </div>
            ) : (
              <div className={t.previewFrameSide} onClickCapture={stopClicks}>
                <SideNav
                  activeStyle={look}
                  topMenu={<>{firstSlot.map(widgetEl)}</>}
                  menuItems={navItems}
                  bottomMenu={<>{secondSlot.map(widgetEl)}</>}
                />
              </div>
            )}
          </ThemeContext.Provider>
          {!isTop && <p className={t.previewNarrowNote}>On a narrow screen the side nav opens from a menu button; widen the window to see the rail.</p>}
          {!noLinks && !list.length && <p className={t.previewNote}>No links yet.</p>}
          {depthNote && <p className={t.previewNote}>{depthNote}</p>}
          {noIcon > 0 && look !== undefined && <p className={t.previewNote}>{noIcon} of {linkTotal} {linkTotal === 1 ? 'link has' : 'links have'} no icon. A look that shows only icons leaves them blank; set icons in the Pages tab or on each link.</p>}
          {hiddenNote && <p className={t.previewNote}>{hiddenNote} hidden from this viewer.</p>}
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
          {choices.length > 1 && (
            <div className={t.modeRow}>
              <span className={t.modeLabel}>{navName} shows</span>
              <div className={t.segmented}>
                {choices.map(c => (
                  <Button key={c} disabled={readOnly} activeStyle={mode === c ? 'segmentOn' : 'segment'} onClick={() => switchMode(c)}>{MODE_LABELS[c]}</Button>
                ))}
              </div>
            </div>
          )}
          {mode !== 'none' && (navStyles.length > 1 || mode === 'main') && (
            <div className={t.lookRow}>
              {navStyles.length > 1 && (
                <div className={t.lookField}>
                  <span className={t.modeLabel}>look</span>
                  <div className={t.lookSelect}>
                    <MultiSelect
                      value={styleValue(activeStyle)}
                      options={[{ label: "the theme's default", value: DEFAULT_STYLE }, ...navStyles.map(o => ({ label: o.label, value: `${o.value}` }))]}
                      singleSelectOnly
                      searchable={false}
                      disabled={readOnly}
                      onChange={(v) => {
                        if (readOnly || Array.isArray(v)) return;
                        const hit = navStyles.find(o => `${o.value}` === `${v}`);
                        setJustSaved(false);
                        setActiveStyle(!v || v === DEFAULT_STYLE ? '' : hit ? hit.value : v);
                      }}
                    />
                  </div>
                </div>
              )}
              {mode === 'main' && (
                <div className={t.lookField}>
                  <span className={t.modeLabel}>pages from</span>
                  <div className={t.lookSelect}>
                    <MultiSelect
                      value={`${navDepth}`}
                      options={DEPTHS.map(d => ({ label: d.label, value: `${d.value}` }))}
                      singleSelectOnly
                      searchable={false}
                      disabled={readOnly}
                      onChange={(v) => { if (readOnly || Array.isArray(v) || !v) return; setJustSaved(false); setNavDepth(+v || 1); }}
                    />
                  </div>
                </div>
              )}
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
          {mode === 'none' && saved.otherOff && (
            <div className={t.warnNotice}>
              <Icon icon="Alert" className={t.warnNoticeIcon} />
              <span>{"Neither nav shows, so visitors can't move between pages."}</span>
            </div>
          )}
          {mode === 'widgets' && !slots.some(({ key }) => (widgets[key] || []).length) && (
            <div className={t.warnNotice}>
              <Icon icon="Alert" className={t.warnNoticeIcon} />
              <span>No widgets yet, so the {navName} would be an empty bar.</span>
            </div>
          )}
          {mode === 'secondary' && saved.otherShowsList && (
            <div className={t.warnNotice}>
              <Icon icon="Alert" className={t.warnNoticeIcon} />
              <span>The {otherName} shows this list too, so changes here show in both.</span>
            </div>
          )}

          {mode !== 'none' && <div className={t.grid}>
            <div className={t.listCol}>
              {mode === 'main' ? primaryCard() : mode === 'secondary' ? secondaryCard() : null}
              <div className={t.footerLinks}>
                {mode === 'main' && hasPrimary && !readOnly && primaryTree.length > 0 && (
                  <Button
                    activeStyle="linkMeta"
                    // a saved list is never replaced without asking: switch over and ask there
                    onClick={() => { if (items.length) { switchMode('secondary'); setConfirmCopy(true); } else copyFromPages(); }}
                  >start a secondary nav from these pages</Button>
                )}
              </div>
              {widgetsCard()}
            </div>
            <div className={t.previewCol}>{preview()}</div>
          </div>}
        </>
      )}
    </div>
  );
}
