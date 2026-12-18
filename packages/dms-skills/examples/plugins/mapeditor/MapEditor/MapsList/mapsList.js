// Helpers for the Maps List page (MapEditor/MapsList/index.jsx): the list rows as cards need them, search, sort,
// dates, and the one write that is more than a call (duplicate). Task:
// planning/shared/tasks/current/mapeditor-map-view-and-maps-list-pages.md (Phase 2).
import { get } from "lodash-es";
import { mapAccess } from "../access";

// The editor's local draft of a map (MapEditor/index.jsx LOCAL_STORAGE_KEY_BASE — not imported from there: that
// module pulls maplibre into this page, which draws no map). Delete clears it, as the editor's delete does.
export const LOCAL_STORAGE_KEY_BASE = 'mapeditor_symbology_';

// the rail's "Uncategorized" filter: a `?cat=` value no real category can have
export const UNCATEGORIZED = '__uncategorized__';

// the list row's `data ->> 'key'` values arrive as text: JSON arrays / objects come as strings
export const parseJson = (v, fallback) => {
  if (v === null || v === undefined || v === '') return fallback;
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v) ?? fallback; } catch { return fallback; }
};

// `[[cat, sub…], …]`; a bare string is a top-level category alone
const parseCategories = (v) => {
  const cats = parseJson(v, []);
  return (Array.isArray(cats) ? cats : [])
    .map(c => (Array.isArray(c) ? c : [c]).filter(s => typeof s === 'string' && s))
    .filter(c => c.length);
};

// One list row → what a card shows, with what this user may do to it (task D6) and whether anyone may view it.
export function toMap(item, { user, app, patternAuthPermissions, siteAuthPermissions }) {
  const categories = parseCategories(item?.categories);
  const layerNames = parseJson(item?.layer_names, []);
  const count = item?.layer_count === null || item?.layer_count === undefined || item?.layer_count === ''
    ? null : Number(item.layer_count);
  const mapAuthPermissions = item?.authPermissions;
  const { canView, canEdit } = mapAccess({ user, app, patternAuthPermissions, siteAuthPermissions, mapAuthPermissions });
  // public: a signed-out reader (the `public` group) may open it
  const { canView: isPublic } = mapAccess({ user: { groups: ['public'] }, app, patternAuthPermissions, mapAuthPermissions });
  const names = Array.isArray(layerNames) ? layerNames.filter(n => typeof n === 'string') : [];
  return {
    id: item?.id,
    name: item?.name || '',
    description: typeof item?.description === 'string' ? item.description : '',
    categories,
    thumbnail: item?.thumbnail || '',
    layerCount: Number.isFinite(count) ? count : null,
    layerNames: names,
    updatedAt: item?.updated_at || null,
    canView, canEdit, isPublic,
    // search covers the name, the description, the categories and the layer names (task D1)
    searchText: [item?.name, item?.description, ...categories.flat(), ...names]
      .filter(s => typeof s === 'string').join(' ').toLowerCase(),
  };
}

const time = (m) => { const t = Date.parse(m?.updatedAt || ''); return Number.isFinite(t) ? t : 0; };
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

// the sort menu: key → label + order
export const SORTS = [
  { key: 'updated', label: 'recently updated', compare: (a, b) => time(b) - time(a) || byName(a, b) },
  { key: 'name', label: 'name, A–Z', compare: byName },
  { key: 'nameDesc', label: 'name, Z–A', compare: (a, b) => byName(b, a) },
];

// "nov 28" this year, "nov 28, 2024" before it
export function formatUpdated(value) {
  const d = value ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  const opts = d.getFullYear() === new Date().getFullYear()
    ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' };
  return d.toLocaleDateString('en-US', opts).toLowerCase();
}

// "4 layers · nov 28" — no count for a map not saved since the summary was added (task D1)
export function cardMeta(m) {
  const parts = [];
  if (m.layerCount !== null) parts.push(`${m.layerCount} ${m.layerCount === 1 ? 'layer' : 'layers'}`);
  const date = formatUpdated(m.updatedAt);
  if (date) parts.push(date);
  return parts.join(' · ');
}

// Duplicate: the list never loads `symbology` (~20 kB a map), so the whole row is read by id now, then created as a
// new map with fresh layer ids (as the editor's "save as new" does) and the name marked as a copy. Returns the new id.
export async function duplicateMap({ falcor, app, type, id }) {
  const res = await falcor.get(["dms", "data", app, "byId", id, "data"]);
  const data = parseJson(get(res, ["json", "dms", "data", app, "byId", id, "data"]), null);
  if (!data || typeof data !== 'object') throw new Error('the map could not be read');
  let copy = JSON.stringify({ ...data, name: `${data.name || 'map'} (copy)` });
  Object.keys(data?.symbology?.layers || {}).forEach(oldLayerId => {
    const newLayerId = Math.random().toString(36).replace(/[^a-z]+/g, '');
    copy = copy.replaceAll(oldLayerId, newLayerId);
  });
  const created = await falcor.call(["dms", "data", "create"], [app, type, copy]);
  const [newId] = Object.keys(get(created, ["json", "dms", "data", "byId"], {}));
  return newId;
}

// What the page shows for the rail's `cat`, the search and the sort (task D4: hidden categories):
//   - `pool`: "All maps" — every listed map, less those in a hidden category unless `showHidden`;
//   - `categories`: the rail's visible top-level categories, counted in the pool, each with its subcategories;
//   - `hidden`: the hidden categories that hold maps, counted over every map (the rail shows them to authors);
//   - `shown`: the maps for `cat` (a hidden one reaches every map, a visible one the pool), then the search
//     (every word must match), sorted.
export function catalog({ maps, hiddenSet, showHidden, cat, query, sortKey }) {
  const isHidden = m => m.categories.some(c => hiddenSet.has(c[0]));
  const pool = showHidden ? maps : maps.filter(m => !isHidden(m));
  const tally = (list, keep) => {
    const out = new Map();
    for (const m of list) {
      for (const top of new Set(m.categories.map(c => c[0]))) {
        if (!keep(top)) continue;
        const entry = out.get(top) || { name: top, count: 0, subs: new Set() };
        entry.count++;
        out.set(top, entry);
      }
      for (const c of m.categories) if (c[1] && out.has(c[0])) out.get(c[0]).subs.add(c[1]);
    }
    return [...out.values()]
      .map(e => ({ ...e, subs: [...e.subs].sort((a, b) => a.localeCompare(b)) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  };
  const categories = tally(pool, top => !hiddenSet.has(top));
  const hidden = tally(maps, top => hiddenSet.has(top));
  const uncategorizedCount = maps.filter(m => !m.categories.length).length;

  const parts = cat && cat !== UNCATEGORIZED ? cat.split('/') : [];
  const base = cat === UNCATEGORIZED ? maps.filter(m => !m.categories.length)
    : parts.length ? (hiddenSet.has(parts[0]) ? maps : pool).filter(m => m.categories.some(c => parts.every((p, i) => c[i] === p)))
    : pool;
  const words = query.trim().length > 2 ? query.toLowerCase().split(/\s+/).filter(Boolean) : [];
  const compare = (SORTS.find(s => s.key === sortKey) || SORTS[0]).compare;
  const shown = base.filter(m => words.every(w => m.searchText.includes(w))).sort(compare);
  return { pool, categories, hidden, uncategorizedCount, shown, searching: words.length > 0 };
}
