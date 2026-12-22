/**
 * A Card link column with "Keep Page Variables" brings the URL page variables its destination page
 * declares (utils/nav.js carryPageVariables, the page index read from MountContext).
 *
 * Run: npx vitest run src/dms/packages/dms/tests/cardLinkKeepsPageVariables.test.jsx
 */
import React from "react";
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { Window } from "happy-dom";

let Card, createRoot, act, MemoryRouter, MountContext, nav, container, root;

beforeAll(async () => {
    const window = new Window({ url: "http://localhost/fusion/explore?hazard=flood&years=2015-2024&measure=pr" });
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    for (const k of ["Element", "HTMLElement", "Node", "Event", "CustomEvent", "MouseEvent", "MutationObserver", "getComputedStyle", "localStorage", "sessionStorage", "navigator", "requestAnimationFrame", "cancelAnimationFrame", "ResizeObserver"]) {
        if (!(k in globalThis) && window[k] !== undefined) globalThis[k] = typeof window[k] === "function" && ["getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"].includes(k) ? window[k].bind(window) : window[k];
    }
    ({ createRoot } = await import("react-dom/client"));
    ({ act } = await import("react"));
    ({ MemoryRouter } = await import("react-router"));
    ({ MountContext } = await import("../src/ui/mountContext"));
    nav = await import("../src/utils/nav");
    Card = (await import("../src/ui/components/Card.jsx")).default;
});

afterEach(() => { act(() => root?.unmount()); container?.remove(); });

const v = (searchKey) => ({ id: searchKey, searchKey, values: "", useSearchParams: true });
const pages = [{ id: 2, index: 1, title: "State", url_slug: "state", filters: [v("hazard"), v("years"), v("geoid")] }];

const href = async (column) => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
        root.render(
            <MemoryRouter initialEntries={["/fusion/explore"]}>
                <MountContext.Provider value={{ baseUrl: "/fusion", pageVariables: nav.pageVariableIndex(pages, "/fusion") }}>
                    <Card columns={[{ name: "name", show: true, type: "text", isLink: true, location: "/fusion/state?geoid=", searchParams: "rawValue", searchParamsCol: "geoid", ...column },
                                    { name: "geoid", show: true, selectOnly: true, type: "text" }]}
                          data={[{ name: "New York", geoid: "36" }]} display={{ usePagination: false }} sourceInfo={{ columns: [] }} />
                </MountContext.Provider>
            </MemoryRouter>
        );
    });
    return container.querySelector("a")?.getAttribute("href");
};

describe("Card link column: Keep Page Variables", () => {
    it("is the link's own address without the setting", async () => {
        expect(await href({})).toBe("/fusion/state?geoid=36");
    });
    it("adds the variables the destination reads, and not the ones it doesn't", async () => {
        expect(await href({ keepPageVariables: true })).toBe("/fusion/state?geoid=36&hazard=flood&years=2015-2024");
    });
});
