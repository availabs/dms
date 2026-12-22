/**
 * Two per-cell Card settings (Card.config.jsx column controls):
 *   - "Hide when empty": in view, a cell leaves the grid when its own value, or a named sibling column's, is empty.
 *   - "Tooltip column": a cell carries another column's text as a hover card (ui/components/Tooltip.jsx).
 *
 * Run: npx vitest run src/dms/packages/dms/tests/cardCellTooltipAndHide.test.jsx
 */
import React from "react";
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { Window } from "happy-dom";

let Card, createRoot, act, container, root;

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
    Card = (await import("../src/ui/components/Card.jsx")).default;
});

afterEach(() => { act(() => root?.unmount()); container?.remove(); });

const render = async (columns, row, isEdit = false) => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
        root.render(<Card columns={columns} data={[row]} display={{ usePagination: false }} isEdit={isEdit} sourceInfo={{ columns: [] }} />);
    });
    return container;
};
const text = (name, o = {}) => ({ name, show: true, type: "text", ...o });

describe("Card cell: Hide when empty", () => {
    const columns = [
        text("place"),
        { name: "label", origin: "static", staticValue: "Compared with", show: true, type: "text", hideWhenEmpty: "compared" },
        text("compared", { hideWhenEmpty: true }),
    ];
    it("drops the cell, and a label that follows it, when the value is empty", async () => {
        const el = await render(columns, { place: "Berlin town", compared: null });
        expect(el.textContent).toContain("Berlin town");
        expect(el.textContent).not.toContain("Compared with");
        expect(el.textContent).not.toContain("compared");
    });
    it("keeps both when there is a value", async () => {
        const el = await render(columns, { place: "Berlin town", compared: "Coeymans town" });
        expect(el.textContent).toContain("Compared with");
        expect(el.textContent).toContain("Coeymans town");
    });
    it("keeps a zero", async () => {
        const plain = (await render([text("n", { customName: "Count" })], { n: 0 })).innerHTML;
        act(() => root.unmount()); container.remove();
        const el = await render([text("n", { customName: "Count", hideWhenEmpty: true })], { n: 0 });
        // a zero is a value: the cell is there, exactly as without the setting
        expect(el.textContent).toContain("Count");
        expect(el.innerHTML).toBe(plain);
    });
});

describe("Card cell: Tooltip column", () => {
    const columns = [text("place", { tooltipColumn: "tip", hideHeader: true }), { name: "tip", show: true, selectOnly: true, type: "text" }];
    const hover = async (el, type) => act(async () => {
        const target = [...el.querySelectorAll("div")].reverse().find((d) => d.textContent === "Berlin town" && d.onmouseenter !== undefined) || el.querySelector("div");
        // React listens for mouseover/mouseout to synthesize enter/leave
        let node = [...el.querySelectorAll("*")].find((n) => n.children.length === 0 && n.textContent === "Berlin town");
        node.dispatchEvent(new window.MouseEvent(type, { bubbles: true }));
        void target;
    });
    it("shows the other column's text while the cell is hovered", async () => {
        const el = await render(columns, { place: "Berlin town", tip: "Berlin town · 1,800 · region 4%" });
        expect(document.querySelector('[role="tooltip"]')).toBeNull();
        await hover(el, "mouseover");
        expect(document.querySelector('[role="tooltip"]')?.textContent).toBe("Berlin town · 1,800 · region 4%");
        await hover(el, "mouseout");
        expect(document.querySelector('[role="tooltip"]')).toBeNull();
    });
    it("shows nothing when the tooltip column is empty", async () => {
        const el = await render(columns, { place: "Berlin town", tip: "" });
        await hover(el, "mouseover");
        expect(document.querySelector('[role="tooltip"]')).toBeNull();
    });
});
