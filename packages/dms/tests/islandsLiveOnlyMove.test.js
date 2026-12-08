/**
 * A navigation that changes only page variables the server render doesn't read (`liveOnly`, e.g. a shareable
 * map's `layers`) is answered in the browser with the page already shown. Before, each layer toggle on opdgig's
 * /map_viewer fetched the page again and rebuilt the map (islands-live-only-page-variables.md, 2026-12-03).
 *
 * Run: npx vitest run src/dms/packages/dms/tests/islandsLiveOnlyMove.test.js
 */
import { describe, it, expect } from "vitest";
import { isLiveOnlyMove } from "../src/render/islands/islandData.js";
import { getPageVariableRegistry } from "../src/patterns/page/pages/_utils";
import { registerComponents } from "../src/patterns/page/components/sections/componentRegistryStore.js";

const at = (path) => new URL(path, "http://opdgig.localhost");
const island = { liveOnlyKeys: ["layers", "flood_variant"] };

describe("isLiveOnlyMove", () => {
    it("is true when only live-only keys change on the same path", () => {
        expect(isLiveOnlyMove(island, at("/map_viewer"), at("/map_viewer?layers=243"))).toBe(true);
        expect(isLiveOnlyMove(island, at("/map_viewer?layers=243"), at("/map_viewer?layers=243%7C%7C%7C251"))).toBe(true);
        expect(isLiveOnlyMove(island, at("/map_viewer?layers=243&year=2024"), at("/map_viewer?year=2024"))).toBe(true);
        expect(isLiveOnlyMove(island, at("/map_viewer?year=2024&layers=1"), at("/map_viewer?layers=2&flood_variant=x&year=2024"))).toBe(true);
    });
    it("is false when any other key changes", () => {
        expect(isLiveOnlyMove(island, at("/map_viewer?layers=1&year=2024"), at("/map_viewer?layers=2&year=2025"))).toBe(false);
        expect(isLiveOnlyMove(island, at("/map_viewer"), at("/map_viewer?year=2024"))).toBe(false);
    });
    it("is false for another path, the same URL, or a page with no live-only keys", () => {
        expect(isLiveOnlyMove(island, at("/map_viewer?layers=1"), at("/maps?layers=1"))).toBe(false);
        expect(isLiveOnlyMove(island, at("/map_viewer?layers=1"), at("/map_viewer?layers=1"))).toBe(false);
        expect(isLiveOnlyMove({}, at("/map_viewer"), at("/map_viewer?layers=1"))).toBe(false);
        expect(isLiveOnlyMove({ liveOnlyKeys: [] }, at("/map_viewer"), at("/map_viewer?layers=1"))).toBe(false);
        expect(isLiveOnlyMove(null, at("/map_viewer"), at("/map_viewer?layers=1"))).toBe(false);
    });
});

// what view.jsx puts in `island.liveOnlyKeys`
const liveOnlyKeys = (item) => getPageVariableRegistry(item, [])
    .filter(v => v?.liveOnly && v?.useSearchParams && v?.searchKey).map(v => v.searchKey);

describe("the page's live-only keys", () => {
    registerComponents({ "LiveOnlyProbe": { derivePageVariables: () => [
        { searchKey: "layers", values: [], useSearchParams: true, liveOnly: true, auto: true },
    ] } });
    const section = { element: { "element-type": "LiveOnlyProbe", "element-data": "{}" } };
    it("are the section-registered variables marked liveOnly", () => {
        expect(liveOnlyKeys({ sections: [section] })).toEqual(["layers"]);
    });
    it("leave out a key the author also declares: the authored entry wins and has no flag", () => {
        expect(liveOnlyKeys({ sections: [section], filters: [{ searchKey: "layers", values: [], useSearchParams: true }] })).toEqual([]);
    });
});
