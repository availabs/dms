// ── Page variables a Map section registers from its "share state" (?layers= / searchParamKey) ──
// The Map's `derivePageVariables` registry hook (config.jsx); the page collects it from every
// section (pages/_utils getPageVariableRegistry → deriveSectionPageVariables).
//
// A map section with display.shareableState owns URL params for which symbologies are
// visible (`layers`, held as ONE comma-joined value so the existing `?layers=a,b` URL
// shape is preserved — the map splits it) and each interactive layer's selected variant.
// The map used to write these to the URL itself (useSearchParams), which fought the page's
// URL ownership and — under React Compiler — looped. We instead AUTO-REGISTER them as page
// variables so the page owns the URL and the map reads/writes them through pageState like
// every other component. `values` are managed by the map; the page-variable system just
// round-trips searchKey ⇄ URL and surfaces them in the Settings tab.
//
// The legacy "Map: Dama Map" alias key registers this same hook (patterns/index.js pageComponents +
// Map.migrate.js) — its stored element-type never changes to "Map", so a migrated section that
// turns on `display.shareableState` gets its variables too.
export const deriveMapShareVariables = (cfg) => {
    if (!cfg?.display?.shareableState) return [];
    // `layers` is registered once even if a page has >1 shareable map — the page dedupes by
    // searchKey, which also means multiple shareable maps on ONE page would SHARE the `layers`
    // var (and any colliding `searchParamKey`s) and fight over it. Multi-shareable-map per
    // page is unsupported for now; namespacing per map (e.g. `layers`/`layers_2`) is a future
    // enhancement. Single shareable map per page is the intended use.
    // `liveOnly`: only the (live) map reads these, so on an islands page a change to them alone needs no
    // new server render — the page keeps the map it has and the layer is added or removed in place
    // (render/islands/islandData.js isLiveOnlyMove; islands-live-only-page-variables.md).
    const vars = [{ id: 'map_share_layers', searchKey: 'layers', values: [],
                    useSearchParams: true, type: 'map_share', auto: true, liveOnly: true }];
    // UNIFY: an interactive symbology shares its SELECTED variant through the interactive
    // layer's own `searchParamKey` page variable (the same binding a county-template map uses
    // to select a variant), NOT a separate `f_<symId>` URL param. Register each interactive
    // layer's `searchParamKey`. (A shareable interactive symbology with no `searchParamKey`
    // authored simply isn't shared.)
    Object.values(cfg.symbologies || {}).forEach(symb => {
        Object.values(symb?.symbology?.layers || {}).forEach(layer => {
            const hasInteractive = (layer['interactive-filters'] || []).length;
            const key = layer.searchParamKey;
            if (!hasInteractive || !key) return;
            vars.push({ id: `map_share_${key}`, searchKey: key, values: [],
                        useSearchParams: true, type: 'map_share', auto: true, liveOnly: true });
        });
    });
    return vars;
};
