/**
 * Links carry the page variables their destination accepts (utils/nav.js): opt-in on the destination's
 * variable (`carry`, for nav links) or on the link (`link: true`, every URL variable of the destination).
 *
 * Run: npx vitest run src/dms/packages/dms/tests/carryPageVariables.test.js
 */
import { describe, it, expect } from "vitest";
import { pageVariableIndex, carryPageVariables, dataItemsNav } from "../src/utils/nav";

const v = (searchKey, o = {}) => ({ id: searchKey, searchKey, values: "", useSearchParams: true, ...o });
const pages = [
    { id: 1, index: 0, title: "Explore", url_slug: "explore", filters: [v("hazard", { carry: true }), v("years", { carry: true })] },
    { id: 2, index: 1, title: "State", url_slug: "state", filters: JSON.stringify([v("hazard", { carry: true }), v("geoid", { carry: true }), v("tab")]) },
    { id: 3, index: 2, title: "About", url_slug: "about" },
    { id: 4, index: 3, title: "Disaster", url_slug: "disaster", filters: [v("disaster"), v("fixed", { useSearchParams: false, carry: true }), v("yr", { derivedFrom: "month", derive: "yyyy", carry: true })] },
    { id: 5, index: 4, title: "Elsewhere", url_slug: "x", nav_link: "/other/page", filters: [v("hazard", { carry: true })] },
];
const search = "?hazard=flood%7C%7C%7Cwind&years=2015-2024&geoid=36&disaster=4085&tab=2";

describe("pageVariableIndex", () => {
    it("lists each page's URL variables and the marked ones, at the pattern's base URL", () => {
        expect(pageVariableIndex(pages, "/fusion")).toEqual({
            "/fusion/explore": { url: ["hazard", "years"], carry: ["hazard", "years"] },
            "/fusion/state": { url: ["hazard", "geoid", "tab"], carry: ["hazard", "geoid"] },
            "/fusion/disaster": { url: ["disaster"], carry: [] },
        });
        expect(Object.keys(pageVariableIndex(pages, "/hazards/data"))).toContain("/hazards/data/state");
        expect(Object.keys(pageVariableIndex(pages, ""))).toContain("/state");
    });
});

describe("carryPageVariables", () => {
    const index = pageVariableIndex(pages, "/fusion");
    const carry = (path, o) => carryPageVariables(path, search, index, { baseUrl: "/fusion", ...o });

    it("a nav link carries only what the destination marked", () => {
        expect(carry("/fusion/explore")).toBe("/fusion/explore?hazard=flood%7C%7C%7Cwind&years=2015-2024");
        expect(carry("/fusion/state")).toBe("/fusion/state?hazard=flood%7C%7C%7Cwind&geoid=36");
    });
    it("a page with no variables, or none marked, gets a bare link", () => {
        expect(carry("/fusion/about")).toBe("/fusion/about");
        expect(carry("/fusion/disaster")).toBe("/fusion/disaster");
    });
    it("a link that opted in carries every URL variable the destination declares, and no others", () => {
        expect(carry("/fusion/disaster", { link: true })).toBe("/fusion/disaster?disaster=4085");
        expect(carry("/fusion/state", { link: true })).toBe("/fusion/state?hazard=flood%7C%7C%7Cwind&geoid=36&tab=2");
        expect(carry("/fusion/about", { link: true })).toBe("/fusion/about");
    });
    it("the link's own value wins, and its hash is kept", () => {
        expect(carry("/fusion/state?geoid=09#losses")).toBe("/fusion/state?geoid=09&hazard=flood%7C%7C%7Cwind#losses");
    });
    it("finds the same page behind /edit and a trailing slash", () => {
        expect(carry("/fusion/edit/explore")).toBe("/fusion/edit/explore?hazard=flood%7C%7C%7Cwind&years=2015-2024");
        expect(carry("/fusion/explore/")).toBe("/fusion/explore/?hazard=flood%7C%7C%7Cwind&years=2015-2024");
    });
    it("leaves other sites, other patterns and an empty address alone", () => {
        expect(carry("https://example.org/fusion/explore")).toBe("https://example.org/fusion/explore");
        expect(carry("/other/page")).toBe("/other/page");
        expect(carryPageVariables("/fusion/explore", "", index)).toBe("/fusion/explore");
        expect(carryPageVariables("/fusion/explore", search, undefined)).toBe("/fusion/explore");
        expect(carryPageVariables("/fusion/explore", "?years=", index)).toBe("/fusion/explore");
    });
});

describe("dataItemsNav", () => {
    it("keeps an authored link's opt-in, and adds nothing to a page's path", () => {
        const items = dataItemsNav([{ id: "a", index: 0, name: "State", path: "/state", keepPageVariables: true }, ...pages], "/fusion");
        expect(items.find(i => i.id === "a").keepPageVariables).toBe(true);
        expect(items.find(i => i.id === 1)).not.toHaveProperty("keepPageVariables");
        expect(items.find(i => i.id === 1).path).toBe("/fusion/explore");
    });
});
