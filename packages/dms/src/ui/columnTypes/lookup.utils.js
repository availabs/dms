// The lookup column type's data handling (ui/columnTypes/lookup.jsx), kept apart from the component.
// A lookup is described entirely by the column's `lookup` setting (planning/tasks/current/
// lookup-field-row-reorder-owner-rows.md, part B):
//   { search: { url: 'https://…?q={q}', items: 'data' },
//     show:   { title: 'title', subtitle: 'artist.name', image: 'cover_medium' },
//     fill:   { album: 'title', artist: 'artist.name' },            // column name -> path in a result
//     detail: { url: 'https://…/album/{id}', fill: { genre: 'genres.data.0.name' } },
//     minChars: 2, debounceMs: 300, addOnPick: false }
// Paths are dotted; a number picks an array element. `{q}` in a URL is the typed text; any other `{path}` is
// read from the picked result. The server only calls hosts its operator listed (DMS_LOOKUP_HOSTS).

export function parseLookupConfig(raw) {
    if (!raw) return null;
    if (typeof raw === 'object') return raw;
    try { return JSON.parse(raw); } catch { return null; }
}

export function getPath(obj, path) {
    if (obj == null || path == null || path === '') return undefined;
    return String(path).split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}

export function fillUrl(template, { q, item } = {}) {
    return String(template || '').replace(/\{([^{}]+)\}/g, (_, key) => {
        const v = key === 'q' ? q : getPath(item, key);
        return encodeURIComponent(v == null ? '' : String(v));
    });
}

/** The row values a picked result gives, from a `fill` map (column -> path). Empty values are left out. */
export function fillFrom(item, fill) {
    const out = {};
    for (const [col, path] of Object.entries(fill || {})) {
        const v = getPath(item, path);
        if (v !== undefined && v !== null && v !== '') out[col] = typeof v === 'object' ? JSON.stringify(v) : v;
    }
    return out;
}

/** The server route that makes the outside call: `GET <API_HOST>/_dms/lookup?url=…`. */
export function lookupRouteUrl(apiHost, target) {
    return `${apiHost || ''}/_dms/lookup?url=${encodeURIComponent(target)}`;
}
