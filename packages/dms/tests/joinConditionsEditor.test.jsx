/**
 * The join editor's "Only rows where…" (sectionMenu.jsx) opens the section's condition builder on ONE join's own
 * conditions (ComplexFilters `joinSource`): the column list is the joined dataset's, and Save hands the tree back.
 *
 * Run: npx vitest run src/dms/packages/dms/tests/joinConditionsEditor.test.jsx
 */
import React from "react";
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { Window } from "happy-dom";

let ComplexFilters, ThemeContext, UI, createRoot, act, container, root;

beforeAll(async () => {
    const window = new Window({ url: "http://localhost/" });
    globalThis.window = window;
    globalThis.document = window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    for (const k of ["Element", "HTMLElement", "Node", "Event", "CustomEvent", "MouseEvent", "MutationObserver", "getComputedStyle", "localStorage", "sessionStorage", "navigator", "requestAnimationFrame", "cancelAnimationFrame", "ResizeObserver"]) {
        if (!(k in globalThis) && window[k] !== undefined) globalThis[k] = typeof window[k] === "function" && ["getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"].includes(k) ? window[k].bind(window) : window[k];
    }
    ({ createRoot } = await import("react-dom/client"));
    ({ act } = await import("react"));
    ({ ThemeContext } = await import("../src/ui/useTheme"));
    UI = (await import("../src/ui/index.js")).default;
    ({ ComplexFilters } = await import("../src/patterns/page/components/sections/ComplexFilters.jsx"));
});

afterEach(() => { act(() => root?.unmount()); container?.remove(); });

const base = [{ name: "base_only", type: "text" }];
const joined = [{ name: "geoid", type: "text" }, { name: "geo_level", type: "text" }];
const joinSource = { source: 2, view: 20, type: "left", mergeStrategy: "join", sourceInfo: { source_id: 2, columns: joined } };
const state = {
    externalSource: { source_id: 1, view_id: 10, columns: base },
    columns: [], filters: { op: "AND", groups: [{ col: "base_only", op: "filter", value: ["x"] }] },
    join: { sources: { q: joinSource } },
};

describe("ComplexFilters on a join's own conditions", () => {
    it("starts empty for a join with no conditions yet, not from the section's filters", async () => {
        container = document.createElement("div");
        document.body.appendChild(container);
        root = createRoot(container);
        await act(async () => {
            root.render(
                <ThemeContext.Provider value={{ theme: {}, UI }}>
                    <ComplexFilters state={state} setState={() => {}} joinSource={joinSource} value={undefined} onSave={() => {}} />
                </ThemeContext.Provider>
            );
        });
        expect(container.textContent).not.toContain("stale");
        expect(container.querySelectorAll("select").length).toBe(0);
    });
    it("starts from the join's tree, offers the joined dataset's columns, and saves the tree back", async () => {
        let saved;
        container = document.createElement("div");
        document.body.appendChild(container);
        root = createRoot(container);
        const value = { op: "AND", groups: [{ col: "geoid", op: "filter", value: [], source_id: 2, usePageFilters: true, searchParamKey: "compare" }] };
        await act(async () => {
            root.render(
                <ThemeContext.Provider value={{ theme: {}, UI }}>
                    <ComplexFilters state={state} setState={() => { throw new Error("must not write the section's filters"); }}
                                    joinSource={joinSource} value={value} onSave={(tree) => { saved = tree; }} />
                </ThemeContext.Provider>
            );
        });
        // the one condition is the join's, on the joined column — not the section's own filter
        expect(container.textContent).toContain("geoid");
        expect(container.textContent).not.toContain("base_only");
        expect(container.textContent).not.toContain("stale");

        const save = container.querySelector('[title^="Save"]');
        await act(async () => { save.dispatchEvent(new window.MouseEvent("click", { bubbles: true })); });
        expect(saved).toEqual(value);
    });
});
