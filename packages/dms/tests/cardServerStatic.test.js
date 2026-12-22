/**
 * Whether a Card renders as static HTML on an islands page (Card.config.jsx `serverStatic`). A column the reader
 * uses keeps it live, and which column types those are is asked of the registry (`interactive`), never by name:
 * the nydos theme's search field was static HTML, so Enter reloaded the page (opdgig, 2026-12-02).
 *
 * Run: npx vitest run src/dms/packages/dms/tests/cardServerStatic.test.js
 */
import { describe, it, expect, beforeAll } from "vitest";
import { Window } from "happy-dom";

let serverStatic, registerColumnType;

beforeAll(async () => {
    const window = new Window({ url: "http://localhost/" });
    globalThis.window = window;
    globalThis.document = window.document;
    for (const k of ["Element", "HTMLElement", "Node", "Event", "CustomEvent", "MutationObserver", "getComputedStyle", "localStorage", "sessionStorage"]) {
        if (!(k in globalThis) && window[k] !== undefined) globalThis[k] = typeof window[k] === "function" && k === "getComputedStyle" ? window[k].bind(window) : window[k];
    }
    ({ registerColumnType } = await import("../src/ui/columnTypes/index.jsx"));
    serverStatic = (await import("../src/patterns/page/components/sections/components/ComponentRegistry/Card.config.jsx")).default.serverStatic;
});

const card = (columns) => JSON.stringify({ display: { usePagination: false }, columns });

describe("a Card on an islands page", () => {
    it("is static with plain columns", () => {
        expect(serverStatic(card([{ name: "a", type: "text" }]))).toBe(true);
    });
    it("stays live with a column whose type declares itself interactive", () => {
        registerColumnType("probe_search", { ViewComp: () => null, interactive: true });
        expect(serverStatic(card([{ name: "q", type: "probe_search" }]))).toBe(false);
    });
    it("is static with a registered column type that doesn't", () => {
        registerColumnType("probe_chip", { ViewComp: () => null });
        expect(serverStatic(card([{ name: "c", type: "probe_chip" }]))).toBe(true);
    });
    it("stays live with a cell that has a Tooltip column", () => {
        expect(serverStatic(card([{ name: "a", type: "text", show: true, tooltipColumn: "tip" }, { name: "tip", selectOnly: true }]))).toBe(false);
    });
    it("is static with a cell hidden when empty", () => {
        expect(serverStatic(card([{ name: "a", type: "text", hideWhenEmpty: true }]))).toBe(true);
    });
    it("stays live with a liveEdit column", () => {
        expect(serverStatic(card([{ name: "a", type: "text", liveEdit: true }]))).toBe(false);
    });
});
