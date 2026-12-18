/**
 * The map editor pattern as an app-registered pattern type: what its registration
 * gives the library (routes, the page pattern's Map section type, `theme.mapeditor`,
 * site-theme map plugins), and the Map section's own contracts that moved here
 * with it from the library (share-state page variables, floatMapActions wiring).
 *
 * See src/dms/planning/tasks/current/pluggable-patterns-mapeditor-extraction.md.
 *
 * Run: npx vitest run src/plugins/mapeditor/mapeditor.test.js
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import "../index.js"; // this app's registration (registerPatternTypes({ mapeditor }))
import { getPatternType, listPatternTypes, adminConfig } from "~/dms/packages/dms/src";
import { getRegisteredComponents } from "~/dms/packages/dms/src/patterns/page/components/sections/componentRegistry";
import { deriveSectionPageVariables } from "~/dms/packages/dms/src/patterns/page/pages/_utils";
import { pattern2routes } from "~/dms/packages/dms/src/render/spa/utils/index.js";
import defaultTheme from "~/dms/packages/dms/src/ui/defaultTheme";
import { pattern as adminPatternFormat } from "~/dms/packages/dms/src/patterns/admin/admin.format.js";
import { PluginLibrary, registerMapPlugins } from "./MapEditor/pluginRegistry";
import { damaMapTheme } from "./section/map.theme";

const dmsConfig = adminConfig[0]({ app: "test-app", type: "prod", baseUrl: "/list" });
const routesFor = (patterns, themes = { default: {} }) =>
    pattern2routes([{ id: 1, patterns }], { dmsConfig, adminPath: "/list", themes, host: "localhost" });
const authRow = { id: 10, pattern_type: "auth", base_url: "auth", subdomain: "*" };

describe("registration", () => {
    it("registers the mapeditor pattern type, after the built-ins", () => {
        expect(getPatternType("mapeditor")?.label).toBe("Map Editor");
        expect(listPatternTypes().map(d => d.name)).toContain("mapeditor");
    });

    it("routes a mapeditor pattern row", () => {
        const routes = routesFor([authRow, { id: 11, pattern_type: "mapeditor", base_url: "/mapeditor", subdomain: "*", type: "prod|map_editor_test:pattern" }]);
        expect(routes.some(r => r.path?.startsWith("/mapeditor"))).toBe(true);
    });

    it("adds the page pattern's Map section type, and the hidden legacy alias", () => {
        const components = getRegisteredComponents();
        expect(components.Map?.name).toBe("Map");
        expect(components["Map: Dama Map"]?.hideInSelector).toBe(true);
        expect(components.Map.managesOwnState).toBe(true);
        expect(typeof components["Map: Dama Map"].derivePageVariables).toBe("function");
    });

    it("mounts its default theme at theme.mapeditor (not under the page pattern's key)", () => {
        expect(defaultTheme.mapeditor.damaMap).toEqual(damaMapTheme);
        expect(defaultTheme.pages.damaMap).toBeUndefined();
    });

    it("is offered in the admin pattern-type select", () => {
        const options = adminPatternFormat.attributes.find(a => a.key === "pattern_type").options;
        expect(options).toContainEqual({ value: "mapeditor", label: "Map Editor" });
    });
});

describe("map plugins", () => {
    it("registerMapPlugins adds name → plugin entries", () => {
        const plugin = { id: "test_direct" };
        registerMapPlugins({ test_direct: plugin });
        expect(PluginLibrary.test_direct).toBe(plugin);
    });

    it("registers the plugins any loaded site theme ships under mapeditor.mapPlugins, at route build", () => {
        const plugin = { id: "test_theme_plugin" };
        routesFor([authRow], { default: {}, site: { mapeditor: { mapPlugins: { test_theme_plugin: plugin } } } });
        expect(PluginLibrary.test_theme_plugin).toBe(plugin);
    });

    it("no longer reads the old top-level theme.mapPlugins key", () => {
        routesFor([authRow], { default: {}, site: { mapPlugins: { test_old_key: { id: "test_old_key" } } } });
        expect(PluginLibrary.test_old_key).toBeUndefined();
    });
});

// moved from the library's tests/sectionPageVariables.test.js with the Map section
describe("Map share-state page variables (derivePageVariables)", () => {
    const section = (type, data) => ({ element: { "element-type": type, "element-data": JSON.stringify(data) } });
    const shareableMap = {
        display: { shareableState: true },
        symbologies: { s1: { symbology: { layers: { l1: { "interactive-filters": [{}], searchParamKey: "variant" } } } } },
    };

    it("collects a shareable Map's `layers` + interactive searchParamKey", () => {
        const vars = deriveSectionPageVariables({ sections: [section("Map", shareableMap)] });
        expect(vars.map(v => v.searchKey)).toEqual(["layers", "variant"]);
        expect(vars.every(v => v.auto && v.type === "map_share" && v.useSearchParams && v.liveOnly)).toBe(true);
    });

    it("registers nothing for a map without shareableState", () => {
        expect(deriveSectionPageVariables({ sections: [section("Map", { display: {} })] })).toEqual([]);
    });

    it("covers the legacy `Map: Dama Map` alias and draft sections", () => {
        const vars = deriveSectionPageVariables({ draft_sections: [section("Map: Dama Map", shareableMap)] });
        expect(vars.map(v => v.searchKey)).toEqual(["layers", "variant"]);
    });

    it("two shareable maps share one `layers`", () => {
        const second = { ...shareableMap, symbologies: { s2: { symbology: { layers: { l: { "interactive-filters": [{}], searchParamKey: "other" } } } } } };
        const vars = deriveSectionPageVariables({ sections: [section("Map", shareableMap), section("Map", second)] });
        expect(vars.map(v => v.searchKey)).toEqual(["layers", "variant", "other"]);
    });
});

// moved from the library's tests/avlMapFloatActions.test.js with the Map section
// The Map SECTION is what turns the prop on, and it does so from the plugin registry —
// a plugin whose own panels are pinned to the map's edges declares
// `fullWidthOverlay: true` (theme-side, e.g. transportny's macroview) instead of the page
// author having to edit a published section. A source contract, in the style of
// cardLayout.test.js: the section renders inside a falcor/immer/context stack that a unit
// test cannot stand up, but the two lines that make the opt-in reachable must not drift.
describe("Map section → floatMapActions wiring", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const source = fs.readFileSync(
    path.join(here, "section/index.jsx"),
    "utf8"
  );

  it("passes the prop to AvlMap", () => {
    expect(source).toMatch(/floatMapActions=\{\s*floatMapActions\s*\}/);
  });

  it("derives it from a registered plugin's fullWidthOverlay flag", () => {
    expect(source).toMatch(/PluginLibrary\[pluginName\]\?\.fullWidthOverlay/);
    // …over the section's own plugins, so an unrelated map with no plugins gets false.
    expect(source).toMatch(/symb\?\.symbology\?\.plugins \|\| \{\}/);
  });

  it("is false for a section with no plugins at all (the derivation, replayed)", () => {
    // Same expression as the component, evaluated against representative state so the
    // default-off claim is exercised and not just pattern-matched.
    const derive = (symbologies, PluginLibrary) => Object.values(symbologies || {})
      .some(symb => Object.keys(symb?.symbology?.plugins || {})
        .some(pluginName => Boolean(PluginLibrary[pluginName]?.fullWidthOverlay)));

    const library = { macroview: { fullWidthOverlay: true }, other_plugin: {} };
    expect(derive({}, library)).toBe(false);
    expect(derive({ a: { symbology: { layers: { l1: {} } } } }, library)).toBe(false);
    expect(derive({ a: { symbology: { plugins: { other_plugin: {} } } } }, library)).toBe(false);
    expect(derive({ a: { symbology: { plugins: { not_registered: {} } } } }, library)).toBe(false);
    expect(derive({ a: { symbology: { plugins: { macroview: {} } } } }, library)).toBe(true);
    expect(derive(
      { a: { symbology: { layers: { l1: {} } } }, b: { symbology: { plugins: { macroview: {} } } } },
      library
    )).toBe(true);
  });
});
