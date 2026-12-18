/**
 * The QA install's Configure tab (phase 5): which patterns an install covers, under what short
 * key and label, and the published pages switching one on adds. Its logic is pure
 * (plugins/qa/configure.js), so it's tested here without a browser.
 *
 * See src/dms/planning/tasks/current/qa-pattern-type.md, "Phase 5".
 *
 * Run: npx vitest run src/plugins/qa/tests/qaConfigure.test.js
 */

import { describe, it, expect } from "vitest";
import {
  coverablePatterns, configureEntries, coveredSiteRow, configureWrites, usedKeys, keyLocked,
  coveredElsewhere, configureErrors, needsBackfill, backfillRows, patternKeysOf, saveConfigure,
  groupEntries, switchEntry, moveEntry, fieldEdited, describeEdits, overviewGroupNames,
} from "../configure";
import { datasetRows } from "../datasets";
import { siteLabelsFrom } from "../tracking";

const pat = (id, name, instance, pattern_type = "page", extra = {}) => ({ id, name, type: `qa_test|${instance}:pattern`, pattern_type, base_url: `/${instance}`, ...extra });
const ALPHA = pat(10, "AlphaPage", "alphapage");
const BETA = pat(11, "BetaPage", "betapage");
const DATA = pat(12, "Datasets", "datasets", "datasets");
const ADMIN = pat(13, "Admin", "admin", "admin", { base_url: "/list" });
const QA = pat(14, "QA", "qa", "qa");
const STUB = { id: "no-access", name: "Private", type: "qa_test|private:pattern", pattern_type: "page", no_access: true };
const SITE = [ALPHA, BETA, DATA, ADMIN, QA, STUB];

const row = (extra) => ({ id: 1, pattern: "alphapage", surface: "alphapage", surface_label: "AlphaPage", sort_order: 1, enabled: "yes", include_slugs: "", ...extra });

describe("coverablePatterns", () => {
  it("offers every type but admin and qa, and leaves out no-access stubs", () => {
    expect(coverablePatterns(SITE).map((p) => p.name)).toEqual(["AlphaPage", "BetaPage", "Datasets"]);
  });
});

describe("configureEntries", () => {
  it("matches each pattern to its row by instance, name or id; a pattern with none starts off", () => {
    const rows = [row(), row({ id: 2, pattern: "BetaPage", surface: "beta", surface_label: "Beta", enabled: "no" }), row({ id: 3, pattern: "12", surface: "data" })];
    const { entries, others } = configureEntries(SITE, rows);
    expect(entries.map((e) => [e.pattern.name, e.row?.id ?? null, e.enabled, e.surface])).toEqual([
      ["AlphaPage", 1, true, "alphapage"], ["BetaPage", 2, false, "beta"], ["Datasets", 3, true, "data"],
    ]);
    expect(others).toEqual([]);
  });

  it("starts a new entry with the instance as key and the name as label", () => {
    const { entries } = configureEntries([BETA], []);
    expect(entries[0]).toMatchObject({ row: null, enabled: false, surface: "betapage", surface_label: "BetaPage", include_slugs: "" });
  });

  it("returns rows that match no coverable pattern as others, untouched", () => {
    const orphan = row({ id: 9, pattern: "gone", surface: "gone" });
    const { others } = configureEntries(SITE, [row(), orphan]);
    expect(others).toEqual([orphan]);
  });
});

describe("configureWrites", () => {
  it("creates a row for a newly switched-on pattern, named by instance, after the last order", () => {
    const { entries } = configureEntries([ALPHA, BETA], [row({ app: "qa_test", base_url: "/alphapage", subdomain: "" })]);
    entries[1].enabled = true;
    const writes = configureWrites(entries, { app: "qa_test" });
    expect(writes).toHaveLength(1);
    expect(writes[0].data).toEqual({
      app: "qa_test", pattern: "betapage", surface: "betapage", surface_label: "BetaPage", sort_order: 2,
      enabled: "yes", subdomain: "", base_url: "/betapage", include_slugs: "", overview: "", overview_group: "",
    });
  });

  it("writes the Overview card as 'yes' or blank, and leaves a row from before the column alone", () => {
    // a row with no `overview` (written before the column) reads as no card, and writes nothing
    const { entries } = configureEntries([ALPHA, BETA], [row({ app: "qa_test", base_url: "/alphapage", subdomain: "" }), row({ id: 2, pattern: "betapage", surface: "betapage", app: "qa_test", base_url: "/betapage", subdomain: "", overview: "yes" })]);
    expect(entries.map((e) => e.overview)).toEqual([false, true]);
    expect(configureWrites(entries, { app: "qa_test" })).toEqual([]);
    entries[0].overview = true;
    entries[1].overview = false;
    expect(configureWrites(entries, { app: "qa_test" }).map((w) => [w.data.id, w.data.overview])).toEqual([[1, "yes"], [2, ""]]);
    expect(describeEdits(entries, configureEntries([ALPHA, BETA], [row(), row({ id: 2, pattern: "betapage", surface: "betapage", overview: "yes" })]).entries))
      .toEqual(["AlphaPage's Overview card", "BetaPage's Overview card"]);
  });

  it("writes the Overview group trimmed, keeps it while the card is off, and names it in the save bar", () => {
    const saved = [row({ app: "qa_test", base_url: "/alphapage", subdomain: "", overview: "yes" })];
    const { entries } = configureEntries([ALPHA], saved);
    expect(entries[0].overview_group).toBe("");
    entries[0].overview_group = " Counties ";
    expect(configureWrites(entries, { app: "qa_test" })[0].data).toMatchObject({ id: 1, overview: "yes", overview_group: "Counties" });
    expect(describeEdits(entries, configureEntries([ALPHA], saved).entries)).toEqual(["AlphaPage's Overview group"]);
    entries[0].overview = false;
    expect(configureWrites(entries, { app: "qa_test" })[0].data).toMatchObject({ overview: "", overview_group: "Counties" });
  });

  it("suggests the groups typed so far, each once in its first spelling", () => {
    expect(overviewGroupNames([{ overview_group: "Counties" }, { overview_group: " counties" }, { overview_group: "" }, { overview_group: "Cities" }, {}]))
      .toEqual(["Counties", "Cities"]);
  });

  it("updates an existing row only when a field changed, and keeps how it names its pattern", () => {
    const { entries } = configureEntries([ALPHA], [row({ pattern: "AlphaPage", app: "qa_test", base_url: "/alphapage", subdomain: "" })]);
    expect(configureWrites(entries, { app: "qa_test" })).toEqual([]);
    entries[0].surface_label = "Alpha";
    const [w] = configureWrites(entries, { app: "qa_test" });
    expect(w.data).toMatchObject({ id: 1, pattern: "AlphaPage", surface_label: "Alpha" });
  });

  it("writes enabled 'no' when a site is switched off, and nothing for one never on", () => {
    const { entries } = configureEntries([ALPHA, BETA], [row({ app: "qa_test", base_url: "/alphapage", subdomain: "" })]);
    entries[0].enabled = false;
    const writes = configureWrites(entries, { app: "qa_test" });
    expect(writes.map((w) => [w.data.id, w.data.enabled])).toEqual([[1, "no"]]);
  });
});

describe("usedKeys / keyLocked", () => {
  it("collects the keys pages and tickets use, from surface or the page key", () => {
    const used = usedKeys([{ surface: "alphapage", page_key: "alphapage:page_1" }], [{ page_key: "beta:page_1" }]);
    expect([...used].sort()).toEqual(["alphapage", "beta"]);
  });

  it("locks a saved key in use, never a new entry's", () => {
    const used = new Set(["alphapage"]);
    const { entries } = configureEntries([ALPHA, BETA], [row()]);
    expect(entries.map((e) => keyLocked(e, used))).toEqual([true, false]);
  });
});

describe("coveredElsewhere", () => {
  it("names the other install that covers a pattern with an enabled row", () => {
    const installs = [{ name: "Ops", rows: [row({ pattern: "11", surface: "beta" })] }, { name: "Old", rows: [row({ enabled: "no" })] }];
    expect(coveredElsewhere(SITE, installs)).toEqual({ 11: "Ops" });
  });
});

describe("configureErrors", () => {
  const entriesFor = (rows, patterns = [ALPHA, BETA]) => configureEntries(patterns, rows).entries;

  it("refuses switching on a pattern another install covers, and names it", () => {
    const entries = entriesFor([]);
    entries[1].enabled = true;
    expect(configureErrors(entries, { elsewhere: { 11: "Ops" } })).toEqual({ 11: "already covered by the Ops install" });
  });

  it("refuses an empty, malformed or duplicate key", () => {
    const entries = entriesFor([row()]);
    entries[1].enabled = true;
    entries[1].surface = "alphapage";
    expect(configureErrors(entries)[11]).toMatch(/also AlphaPage's/);
    entries[1].surface = "Beta:Page";
    expect(configureErrors(entries)[11]).toMatch(/lowercase/);
    entries[1].surface = " ";
    expect(configureErrors(entries)[11]).toBe("needs a short key");
  });

  it("refuses a key another covered-sites row already holds", () => {
    const entries = entriesFor([]);
    entries[0].enabled = true;
    entries[0].surface = "gone";
    expect(configureErrors(entries, { others: [row({ id: 9, pattern: "gone", surface: "gone" })] })[10]).toMatch(/taken/);
  });

  it("doesn't block on an old row's unchanged key or an off entry", () => {
    const entries = entriesFor([row({ surface: "Legacy-Key" })]);
    expect(configureErrors(entries)).toEqual({});
  });
});

describe("needsBackfill", () => {
  it("is true when switched on or the page limit changed, while on", () => {
    const { entries } = configureEntries([ALPHA, BETA], [row()]);
    expect(entries.map(needsBackfill)).toEqual([false, false]);
    entries[1].enabled = true;
    entries[0].include_slugs = "page_1";
    expect(entries.map(needsBackfill)).toEqual([true, true]);
    entries[0].enabled = false;
    expect(needsBackfill(entries[0])).toBe(false);
  });
});

describe("backfillRows", () => {
  const site = { surface: "alphapage", surface_label: "AlphaPage", include_slugs: "" };
  const now = "2026-10-02T00:00:00.000Z";
  const pages = [
    { url_slug: "page_1", title: "Page 1", published: "" },
    { url_slug: "page_2", title: "Page 2", published: "draft" },
    { url_slug: "page_3", title: "Page 3" },
    { url_slug: "page_4", title: "Page 4", published: "published" },
  ];

  it("adds published pages with no row yet, at the first stage", () => {
    const rows = backfillRows({ site, pages, existing: [{ page_key: "alphapage:page_4" }], urlFor: (p) => `/alphapage/${p.url_slug}`, now });
    expect(rows).toEqual([{
      page_key: "alphapage:page_1", surface: "alphapage", surface_label: "AlphaPage", name: "Page 1",
      route: "/page_1", url: "/alphapage/page_1", build: "Published", stage: "Proposed", updated: now,
    }]);
  });

  it("respects the page limit", () => {
    const rows = backfillRows({ site: { ...site, include_slugs: "page_4" }, pages, existing: [], now });
    expect(rows.map((r) => r.page_key)).toEqual(["alphapage:page_4"]);
  });
});

describe("siteLabelsFrom / patternKeysOf", () => {
  it("labels every row's key, switched-off sites too, falling back to the key", () => {
    expect(siteLabelsFrom([row(), row({ surface: "beta", surface_label: "", enabled: "no" })])).toEqual({ alphapage: "AlphaPage", beta: "beta" });
  });

  it("gives a pattern's id, name and instance", () => {
    expect(patternKeysOf(ALPHA)).toEqual([10, "AlphaPage", "alphapage"]);
  });
});

describe("saveConfigure", () => {
  const datasets = { patterns: { slug: "qa_patterns", source_id: 1, view_id: 2 }, pages: { slug: "qa_pages", source_id: 3, view_id: 4 } };
  const pagesOf = {
    alphapage: [{ url_slug: "page_1", title: "Page 1", published: "" }, { url_slug: "draft", title: "Draft", published: "draft" }],
    betapage: [{ url_slug: "page_1", title: "Page 1", published: "" }, { url_slug: "page_2", title: "Page 2", published: "" }],
  };
  const io = (existing = []) => {
    const log = [];
    return {
      log,
      loadRows: async (ref) => (ref.slug === "qa_pages" ? existing.map((page_key) => ({ page_key })) : []),
      createRow: async (ref, data) => { log.push(["create", ref.slug, data]); },
      updateRow: async (ref, data) => { log.push(["update", ref.slug, data]); },
      loadPages: async (p) => pagesOf[p.base_url.slice(1)] || [],
      urlFor: (p, page) => `${p.base_url}/${page.url_slug}`,
    };
  };
  const now = "2026-10-02T00:00:00.000Z";

  it("switching a site on writes its row, then adds its published pages that have no row", async () => {
    const f = io(["betapage:page_1"]);
    const { entries } = configureEntries([ALPHA, BETA], [row({ app: "qa_test", base_url: "/alphapage", subdomain: "" })]);
    entries[1].enabled = true;
    const result = await saveConfigure({ entries, datasets, app: "qa_test", now, ...f });
    expect(f.log.map(([op, slug, d]) => [op, slug, d.page_key || d.surface])).toEqual([
      ["create", "qa_patterns", "betapage"],
      ["create", "qa_pages", "betapage:page_2"],
    ]);
    expect(f.log[1][2]).toMatchObject({ url: "/betapage/page_2", stage: "Proposed", updated: now });
    expect(result).toEqual({ saved: 1, added: [{ pattern: "BetaPage", pages: 1 }] });
  });

  it("a second save with nothing changed writes nothing", async () => {
    const f = io();
    const { entries } = configureEntries([ALPHA], [row({ app: "qa_test", base_url: "/alphapage", subdomain: "" })]);
    expect(await saveConfigure({ entries, datasets, app: "qa_test", now, ...f })).toEqual({ saved: 0, added: [] });
    expect(f.log).toEqual([]);
  });

  it("switching a site off updates its row and adds nothing", async () => {
    const f = io();
    const { entries } = configureEntries([ALPHA], [row({ app: "qa_test", base_url: "/alphapage", subdomain: "" })]);
    entries[0].enabled = false;
    await saveConfigure({ entries, datasets, app: "qa_test", now, ...f });
    expect(f.log.map(([op, , d]) => [op, d.id, d.enabled])).toEqual([["update", 1, "no"]]);
  });
});

// The design pass's Configure (qa-pattern-type-archive.md, part 2, step 4): display order, switching,
// dragging, and the save bar's list of unsaved edits.
const GAMMA = pat(15, "Gamma", "gamma");
const loaded = () => configureEntries([ALPHA, BETA, GAMMA, DATA], [
  row({ id: 1, pattern: "alphapage", surface: "alphapage", surface_label: "AlphaPage", sort_order: 2 }),
  row({ id: 2, pattern: "betapage", surface: "betapage", surface_label: "BetaPage", sort_order: 1 }),
  row({ id: 3, pattern: "gamma", surface: "gamma", surface_label: "Gamma", sort_order: 3, enabled: "no" }),
]).entries;
const names = (list) => list.map((e) => e.pattern.name);

describe("groupEntries", () => {
  it("puts switched-on sites first in their order, then switched-off sites in site order", () => {
    const { on, off } = groupEntries(loaded());
    expect(names(on)).toEqual(["BetaPage", "AlphaPage"]);
    expect(names(off)).toEqual(["Gamma", "Datasets"]);
  });
});

describe("switchEntry", () => {
  it("adds a switched-on site at the end of the switched-on sites", () => {
    const entries = switchEntry(loaded(), 15, true);
    expect(names(groupEntries(entries).on)).toEqual(["BetaPage", "AlphaPage", "Gamma"]);
    expect(entries.find((e) => e.pattern.id === 15).sort_order).toBe(3);
  });

  it("puts a site that was on when loaded back where it was", () => {
    const off = switchEntry(loaded(), 10, false);
    expect(names(groupEntries(off).on)).toEqual(["BetaPage"]);
    const back = switchEntry(off, 10, true);
    expect(names(groupEntries(back).on)).toEqual(["BetaPage", "AlphaPage"]);
    expect(describeEdits(back, loaded())).toEqual([]);
  });
});

describe("moveEntry", () => {
  it("renumbers the switched-on sites 1..n in the dragged order", () => {
    const entries = moveEntry(loaded(), 1, 0);
    expect(names(groupEntries(entries).on)).toEqual(["AlphaPage", "BetaPage"]);
    expect(entries.filter((e) => e.enabled).map((e) => [e.pattern.name, e.sort_order])).toEqual([["AlphaPage", 1], ["BetaPage", 2]]);
    expect(entries.find((e) => e.pattern.id === 15).sort_order).toBe(3);
  });

  it("leaves the entries alone for an index past the end", () => {
    const entries = loaded();
    expect(moveEntry(entries, 5, 0)).toBe(entries);
  });
});

describe("fieldEdited / describeEdits", () => {
  it("names each edited field by site, and a switch as one edit", () => {
    let entries = loaded().map((e) => (e.pattern.id === 11 ? { ...e, surface_label: "BetaPage (beta)" } : e));
    entries = switchEntry(entries, 15, true);
    expect(describeEdits(entries, loaded())).toEqual(["BetaPage's label", "Gamma switched on"]);
    expect(fieldEdited(entries[1], loaded()[1], "surface_label")).toBe(true);
    expect(fieldEdited(entries[0], loaded()[0], "surface_label")).toBe(false);
  });

  it("counts a reorder once, and an order written as a string the same as the number", () => {
    expect(describeEdits(moveEntry(loaded(), 1, 0), loaded())).toEqual(["the order"]);
    const asStrings = loaded().map((e) => ({ ...e, sort_order: `${e.sort_order}` }));
    expect(describeEdits(asStrings, loaded())).toEqual([]);
  });

  it("is empty when nothing changed", () => {
    expect(describeEdits(loaded(), loaded())).toEqual([]);
  });
});

describe("datasetRows (apiLoad)", () => {
  const ref = { slug: "qa_patterns", source_id: 128, view_id: 129 };
  const fakeApiLoad = (rows) => {
    const calls = [];
    const apiLoad = async (config) => {
      calls.push(config);
      const [child] = config.children;
      if (child.action === "udaLength") return { $type: "atom", value: rows.length };
      return rows.map((r) => Object.fromEntries(child.filter.attributes.map((a) => [a, a === "id" ? r.id : { $type: "atom", value: r[a.split(" as ")[1]] }])));
    };
    return { apiLoad, calls };
  };

  it("reads the view's length, then every row's columns, unwrapped", async () => {
    const { apiLoad, calls } = fakeApiLoad([{ id: 7, surface: "alphapage" }, { id: 8, surface: "betapage" }]);
    expect(await datasetRows(apiLoad, "qa_test", ref, ["id", "surface"])).toEqual([{ id: 7, surface: "alphapage" }, { id: 8, surface: "betapage" }]);
    expect(calls[0].format).toEqual({ app: "qa_test", type: "qa_patterns|129:data", env: "qa_test+qa_patterns", view_id: 129 });
    expect(calls[1].children[0].filter).toEqual({ fromIndex: 0, toIndex: 1, options: "{}", attributes: ["id", "data->>'surface' as surface"] });
  });

  it("stops after the length for an empty dataset", async () => {
    const { apiLoad, calls } = fakeApiLoad([]);
    expect(await datasetRows(apiLoad, "qa_test", ref, ["id"])).toEqual([]);
    expect(calls.length).toBe(1);
  });
});
