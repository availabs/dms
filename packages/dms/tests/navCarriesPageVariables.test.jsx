/**
 * The nav components carry page variables to a destination that accepts them (utils/nav.js
 * carryPageVariables, read through MountContext by ui/useCarryPageVariables.js): the side nav's links
 * render the href, the top nav adds it on click. Nothing is carried without an opt-in.
 *
 * Run: npx vitest run src/dms/packages/dms/tests/navCarriesPageVariables.test.jsx
 */
import React from "react";
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { Window } from "happy-dom";

let createRoot, act, MemoryRouter, useLocation, ThemeContext, MountContext, SideNavItem, TopNav, nav, container, root;

beforeAll(async () => {
    const window = new Window({ url: "http://localhost/fusion/explore?hazard=flood&years=2015-2024&geoid=36" });
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    for (const k of ["Element", "HTMLElement", "Node", "Event", "CustomEvent", "MouseEvent", "MutationObserver", "getComputedStyle", "localStorage", "sessionStorage", "navigator", "requestAnimationFrame", "cancelAnimationFrame", "ResizeObserver"]) {
        if (!(k in globalThis) && window[k] !== undefined) globalThis[k] = typeof window[k] === "function" && ["getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"].includes(k) ? window[k].bind(window) : window[k];
    }
    ({ createRoot } = await import("react-dom/client"));
    ({ act } = await import("react"));
    ({ MemoryRouter, useLocation } = await import("react-router"));
    ({ ThemeContext } = await import("../src/ui/useTheme"));
    ({ MountContext } = await import("../src/ui/mountContext"));
    ({ SideNavItem } = await import("../src/ui/components/SideNav.jsx"));
    TopNav = (await import("../src/ui/components/TopNav.jsx")).default;
    nav = await import("../src/utils/nav");
});

afterEach(() => { act(() => root?.unmount()); container?.remove(); });

const v = (searchKey, carry) => ({ id: searchKey, searchKey, values: "", useSearchParams: true, ...(carry ? { carry: true } : {}) });
const pages = [
    { id: 1, index: 0, title: "Explore", url_slug: "explore", filters: [v("hazard", true), v("years", true)] },
    { id: 2, index: 1, title: "State", url_slug: "state", filters: [v("hazard", true), v("geoid")] },
    { id: 3, index: 2, title: "About", url_slug: "about" },
];
const HERE = "/fusion/explore?hazard=flood&years=2015-2024&geoid=36";

let where;
const Where = () => { const l = useLocation(); where = l.pathname + l.search; return null; };
const render = async (children, withIndex = true) => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const mount = { baseUrl: "/fusion", ...(withIndex ? { pageVariables: nav.pageVariableIndex(pages, "/fusion") } : {}) };
    await act(async () => {
        root.render(
            <MemoryRouter initialEntries={[HERE]}>
                <ThemeContext.Provider value={{ theme: {} }}>
                    <MountContext.Provider value={mount}><Where />{children}</MountContext.Provider>
                </ThemeContext.Provider>
            </MemoryRouter>
        );
    });
    return container;
};
const hrefs = (el) => Object.fromEntries([...el.querySelectorAll("a")].map(a => [a.textContent.trim(), a.getAttribute("href")]));

describe("side nav links", () => {
    const items = () => nav.dataItemsNav([...pages, { id: "x", index: 9, name: "State, kept", path: "/state", keepPageVariables: true }], "/fusion");
    const list = () => items().map(it => <SideNavItem key={it.id} to={it.path} navItem={it} />);

    it("carry what the destination marked, and everything it reads when the link opts in", async () => {
        expect(hrefs(await render(list()))).toEqual({
            "Explore": "/fusion/explore?hazard=flood&years=2015-2024",
            "State": "/fusion/state?hazard=flood",
            "About": "/fusion/about",
            "State, kept": "/fusion/state?hazard=flood&geoid=36",
        });
    });
    it("are bare when no page index is provided", async () => {
        expect(Object.values(hrefs(await render(list(), false)))).toEqual(["/fusion/explore", "/fusion/state", "/fusion/about", "/fusion/state"]);
    });
});

describe("top nav", () => {
    it("opens the page with the carried variables on click", async () => {
        const el = await render(<TopNav menuItems={nav.dataItemsNav(pages, "/fusion")} />);
        const state = [...el.querySelectorAll("*")].find(n => n.children.length === 0 && n.textContent.trim() === "State");
        expect(state).toBeTruthy();
        await act(async () => { state.dispatchEvent(new window.MouseEvent("click", { bubbles: true })); });
        expect(where).toBe("/fusion/state?hazard=flood");
    });
});
