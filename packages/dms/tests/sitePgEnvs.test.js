/**
 * A site's pgEnvs come from its env rows (pgenv-config-on-the-site-row.md, Phase 1): the `:dmsenv` rows listed in
 * `dms_envs` that name a pgEnv, in that order. The build's list (the `pgEnvs` prop, VITE_DMS_PG_ENVS) is kept for a
 * site that lists none. On the hub every tenant shares one build, so the prop can't know what a tenant attached
 * (opdgig asked `hazmit_dama` for its `nysdos` sources, 2026-12-02).
 *
 * Run: npx vitest run src/dms/packages/dms/tests/sitePgEnvs.test.js
 */
import { describe, it, expect, beforeAll } from "vitest";
import { Window } from "happy-dom";

let pattern2routes;
const seen = [];

beforeAll(async () => {
    const window = new Window({ url: "http://localhost/" });
    globalThis.window = window;
    globalThis.document = window.document;
    for (const k of ["Element", "HTMLElement", "Node", "Event", "CustomEvent", "MutationObserver", "getComputedStyle", "localStorage", "sessionStorage"]) {
        if (!(k in globalThis) && window[k] !== undefined) globalThis[k] = typeof window[k] === "function" && k === "getComputedStyle" ? window[k].bind(window) : window[k];
    }
    const P = await import("../src/plugins/index.js");
    ({ pattern2routes } = await import("../src/render/spa/utils/index.js"));
    // a pattern type whose config records the pgEnv and external datasources it was given
    P.registerPlugin({ name: "pgenv_probe", version: "1.0.0", api: "^1", activation: "default-on", register(host) {
        host.registerPatternTypes({ pgenv_probe_type: { label: "probe", siteConfig: [(props) => {
            seen.push({ pgEnv: props.pgEnv, external: (props.datasources || []).filter(d => d.type === "external").map(d => d.env) });
            return { baseUrl: props.baseUrl || "/", children: [] };
        }] } });
    } });
});

const build = (dms_envs, pgEnvs) => {
    seen.length = 0;
    pattern2routes([{
        id: 1, app: "t", type: "s:site", dms_envs,
        patterns: [{ id: 11, pattern_type: "pgenv_probe_type", base_url: "/p", subdomain: "*", name: "P" }],
    }], { dmsConfig: { app: "t", type: "s", format: {} }, host: "localhost", themes: { default: {} }, pgEnvs });
    return seen[0];
};

describe("a site's pgEnvs", () => {
    it("are the listed env rows that name one, in dms_envs order, over the build's list", () => {
        const envs = [
            { id: 7, name: "datasets_env", sources: [] },          // an internal env: no pgEnv
            { id: 349, name: "nysdos", pgEnv: "nysdos", sources: [] },
            { id: 350, name: "other", pgEnv: "other_dama", sources: [] },
        ];
        expect(build(envs, ["hazmit_dama", "npmrds2"])).toEqual({ pgEnv: "nysdos", external: ["nysdos", "other_dama"] });
    });
    it("fall back to the build's list when the site lists none", () => {
        expect(build([{ id: 7, name: "datasets_env", sources: [] }], ["hazmit_dama", "npmrds2"]))
            .toEqual({ pgEnv: "hazmit_dama", external: ["hazmit_dama", "npmrds2"] });
        expect(build(undefined, ["hazmit_dama"])).toEqual({ pgEnv: "hazmit_dama", external: ["hazmit_dama"] });
    });
    it("are none when neither names one", () => {
        expect(build([], [])).toEqual({ pgEnv: "", external: [] });
    });
});
