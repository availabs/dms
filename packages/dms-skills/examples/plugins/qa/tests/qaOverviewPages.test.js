/**
 * The `qa` install's Overview (its home page) and Page QA pages (phase 3b), ported from
 * TransportNY's control-room builders and bound to the install's own datasets.
 *
 * See src/dms/planning/tasks/current/qa-pattern-type.md.
 *
 * Run: npx vitest run src/plugins/qa/tests/qaOverviewPages.test.js
 */

import { describe, it, expect } from "vitest";
import { buildQaPages, coveredSites } from "../pages";
import { PAGE_STAGES } from "../ticketRecord";
import { QA_DATASETS } from "../datasets";
import { CLOSED_STATUSES } from "../pages/helpers";

const datasets = {
  tickets: { slug: "phase2_tickets", source_id: 43, view_id: 44 },
  pages: { slug: "phase2_pages", source_id: 45, view_id: 46 },
  stories: { slug: "phase2_stories", source_id: 47, view_id: 48 },
  patterns: { slug: "phase2_patterns", source_id: 49, view_id: 50 },
  history: { slug: "phase2_history", source_id: 51, view_id: 52 },
};
const pattern = { name: "Phase2", dmsEnvId: 42, qa: { version: 1, datasets } };
const sites = [
  { pattern: "alphapage", surface: "alphapage", surface_label: "AlphaPage", sort_order: "1", enabled: "yes", overview: "yes" },
  { pattern: "betapage", surface: "betapage", surface_label: "BetaPage", sort_order: "2", enabled: "yes", overview: "yes" },
];
const ctx = { app: "qa_test", baseUrl: "/phase2", sites };
const pageBySlug = (slug, c = ctx) => buildQaPages(pattern, c).find((p) => p.url_slug === slug);
const dataOf = (s) => JSON.parse(s.element["element-data"]);
const dataSections = (page) => page.sections.filter((s) => s.element["element-type"] !== "lexical");
const sourceSlugs = (page) => [...new Set(dataSections(page).map((s) => dataOf(s).externalSource.type))].sort();

describe("coveredSites", () => {
  it("keeps enabled rows with a surface, in sort order", () => {
    const rows = [
      { surface: "b", sort_order: "2", enabled: "yes" },
      { surface: "off", sort_order: "0", enabled: "no" },
      { surface: "a", sort_order: "1", enabled: "yes" },
      { surface: "", sort_order: "3", enabled: "yes" },
    ];
    expect(coveredSites(rows).map((r) => r.surface)).toEqual(["a", "b"]);
  });

  it("reads the columns the covered-sites dataset has", () => {
    const columns = QA_DATASETS.find((d) => d.key === "patterns").attributes.map((a) => a.name);
    ["pattern", "surface", "surface_label", "sort_order", "enabled"].forEach((c) => expect(columns).toContain(c));
  });
});

describe("Overview", () => {
  const overview = pageBySlug("overview");

  it("is the install's home page", () => {
    expect([overview.title, overview.index, overview.hide_in_nav]).toEqual(["Overview", 0, undefined]);
  });

  it("reads only the install's pages, tickets and change history datasets", () => {
    expect(sourceSlugs(overview)).toEqual(["phase2_history", "phase2_pages", "phase2_tickets"]);
  });

  it("counts only the covered sites in the header figures and the stage counts", () => {
    const ids = ["qa_overview_page_counts", "qa_overview_ticket_counts", "qa_overview_stages"];
    const surfaceFilter = (c) => ids.map((id) => dataOf(pageBySlug("overview", c).sections.find((s) => s.trackingId === id)).filters.groups);
    // one site of the two covered (the other switched off): only its rows count
    surfaceFilter({ ...ctx, sites: [sites[0]] }).forEach((g) => expect(g).toEqual([{ col: "surface", op: "filter", value: ["alphapage"] }]));
    // none covered, or not loaded yet: a value no short key can be, so nothing counts
    for (const c of [{ ...ctx, sites: [] }, { ...ctx, sites: null }]) {
      surfaceFilter(c).forEach((g) => expect(g).toEqual([{ col: "surface", op: "filter", value: ["(none)"] }]));
    }
  });

  describe("Recent activity", () => {
    const byId = (page, id) => page.sections.find((s) => s.trackingId === id);
    const list = dataOf(byId(overview, "qa_overview_activity_list"));
    const head = dataOf(byId(overview, "qa_overview_activity"));
    const chips = dataOf(byId(overview, "qa_overview_activity_filters"));
    const leaves = (d) => d.filters.groups;

    it("lists the tickets' change history, joined to their tickets, without a create's non-status rows", () => {
      expect(list.externalSource.type).toBe("phase2_history");
      const t = list.join.sources.t;
      expect([t.source, t.view, t.type]).toEqual([43, 44, "inner"]);
      expect(t.joinColumns).toEqual([{ dsColumn: "row_id", joinSourceColumn: "(t.id)::text as t_key" }]);
      expect(leaves(list).filter((l) => !l.usePageFilters)).toEqual([
        { col: "(case when (ds.data->>'field') = 'status' or ((ds.data->>'op') is null or (ds.data->>'op') = 'edit') then 'yes' else 'no' end) as a_shown", op: "filter", value: ["yes"] },
        { col: "ds.source_id", op: "filter", value: ["43"] },
        { col: "t.surface", op: "filter", value: ["alphapage", "betapage"] },
      ]);
    });

    it("shows each change as the ticket, its field, then old → new values (a create as Filed), newest first, ten a page", () => {
      const col = (alias) => list.columns.find((c) => c.normalName === alias);
      expect(col("a_sort")).toMatchObject({ sort: "desc", selectOnly: true });
      expect(col("a_field").name).toMatch(/^\(case ds\.data->>'field' .*when 'assignee' then 'Assignee'.* else \(ds\.data->>'field'\) end\) as a_field$/);
      expect(col("a_from").name).toMatch(/^\(case when \(\(ds\.data->>'op'\) is null or \(ds\.data->>'op'\) = 'edit'\) then \(case when \(ds\.data->>'old_value'\) is null.* else 'Filed' end\) as a_from$/);
      // the server's sanitizeName drops a SELECT expression containing the word "create"
      list.columns.filter((c) => c.show !== false).forEach((c) => expect(c.name).not.toMatch(/\b(select|create|drop|update|delete|insert|alter|exec|union|cast)\b/i));
      expect(col("a_to").name).toMatch(/then '—' else \(ds\.data->>'new_value'\) end\) as a_to$/);
      for (const alias of ["a_from", "a_to"]) {
        // each field's values as its own pills; free text (an assignee, '—') plain
        expect(col(alias)).toMatchObject({ type: "status_pill", pillColors: {
          Filed: "qa_tag", Resolved: "qa_status_done", Now: "qa_prio_now", Major: "qa_sev_major", bug: "qa_tag", Fixed: "qa_tag", "*": "qa_plain",
        } });
      }
      // the ticket leads the row: its number, then its title, both opening it
      for (const alias of ["a_num", "a_title"]) expect(col(alias)).toMatchObject({ isLink: true, location: "/phase2/ticket?id=", searchParamsCol: "a_tid", valueFontStyle: "qaBodyBold" });
      expect(list.columns.filter((c) => c.show && !c.selectOnly).map((c) => c.normalName).slice(0, 3)).toEqual(["a_num", "a_title", "a_field"]);
      expect(list.display).toMatchObject({ pageSize: 10, usePagination: true, cardsGridSize: 1, cardStyle: "qa_feed", cardBorder: true });
    });

    it("keeps to the covered sites, and the Site chip leaves out the switched-off ones", () => {
      const siteLabels = { alphapage: "AlphaPage", betapage: "BetaPage" };
      const page = pageBySlug("overview", { ...ctx, sites: [sites[0]], siteLabels });
      const d = (id) => dataOf(page.sections.find((s) => s.trackingId === id));
      expect(leaves(d("qa_overview_activity_list")).find((l) => l.col === "t.surface" && !l.usePageFilters).value).toEqual(["alphapage"]);
      const chipsData = d("qa_overview_activity_filters");
      expect(chipsData.filters.groups).toEqual([{ col: "surface", op: "filter", value: ["alphapage"] }]);
      expect(chipsData.columns.find((c) => c.name === "surface")).toMatchObject({ optionLabels: siteLabels, excludeOptionValues: ["betapage"] });
    });

    it("filters by site, page, category and status from URL page variables the chips write", () => {
      const keys = ["surface", "page_name", "category", "status"];
      expect(overview.filters.map((f) => f.searchKey)).toEqual(keys);
      const pageLeaves = (d) => leaves(d).filter((l) => l.usePageFilters).map((l) => [l.searchParamKey, l.col]);
      const expected = [["surface", "t.surface"], ["page_name", "t.page_name"], ["category", "t.category"], ["status", "ds.new_value"]];
      expect(pageLeaves(list)).toEqual(expected);
      // the count above the list reads the same rows
      expect(pageLeaves(head)).toEqual(expected);
      // every filter column is one of the section's own columns
      for (const d of [list, head]) for (const l of leaves(d)) expect(d.columns.map((c) => c.name)).toContain(l.col);
      // the chips list the tickets' own values, by plain column name
      expect(chips.externalSource.type).toBe("phase2_tickets");
      expect(chips.columns.filter((c) => c.type === "filter_control").map((c) => [c.name, c.searchParamKey])).toEqual(keys.map((k) => [k, k]));
    });

    it("without a history dataset, says set-up turns it on and registers no filters", () => {
      const { history, ...rest } = datasets;
      const page = buildQaPages({ ...pattern, qa: { version: 1, datasets: rest } }, ctx).find((p) => p.url_slug === "overview");
      const ids = page.sections.map((s) => s.trackingId).filter((id) => id.startsWith("qa_overview_activity"));
      expect(ids).toEqual(["qa_overview_activity"]);
      expect(page.filters).toEqual([]);
    });
  });

  it("counts pages per stage in one card, one live flow step per stage", () => {
    const card = dataOf(overview.sections.find((s) => s.trackingId === "qa_overview_stages"));
    const steps = card.columns.filter((c) => c.type === "flow_step");
    expect(steps.map((c) => c.display_name)).toEqual(PAGE_STAGES);
    steps.forEach((c, i) => expect(c.name).toContain(`= '${PAGE_STAGES[i]}'`));
    expect(card.display.cellsGridSize).toBe(PAGE_STAGES.length);
    // who does what: the library's default wording
    expect(steps.map((c) => c.stepNote)).toEqual([
      "product · scope the stories", "design · design the page", "our team · build the page",
      "our team · test and fix", "our team · internal sign-off", "you · review and approve",
    ]);
  });

  it("counts in SQL, not numbers baked into the page", () => {
    const counts = ["qa_overview_page_counts", "qa_overview_ticket_counts"].map((id) => dataOf(overview.sections.find((s) => s.trackingId === id)));
    counts.forEach((d) => expect(d.columns[0].name).toContain("count(*)"));
  });

  it("builds one card group per covered site, each section filtered by that site", () => {
    sites.forEach((site) => {
      const g = `overview_site_${site.surface}`;
      expect(overview.section_groups.map((x) => x.name)).toContain(g);
      const inGroup = overview.sections.filter((s) => s.group === g);
      // the header's two halves (pages | tickets) and the pages table
      expect(inGroup).toHaveLength(3);
      inGroup.forEach((s) => {
        const d = dataOf(s);
        // the pages table joins the tickets, so its filter column is alias-prefixed
        const surface = s.trackingId.endsWith("_pages") ? "ds.surface" : "surface";
        expect(d.filters.groups).toContainEqual({ col: surface, op: "filter", value: [site.surface] });
      });
    });
  });

  it("makes each site card collapsible and collapsed at first, its header staying in view", () => {
    sites.forEach((site) => {
      const g = overview.section_groups.find((x) => x.name === `overview_site_${site.surface}`);
      // the band draws the card, so the card holds whatever shows while collapsed
      expect(g).toMatchObject({ collapsible: true, startCollapsed: true, theme: "qa_site" });
      const shown = overview.sections.filter((s) => s.group === g.name && s.showWhenCollapsed).map((s) => s.trackingId);
      expect(shown).toEqual([`qa_overview_${site.surface}_title`, `qa_overview_${site.surface}_tickets`]);
    });
  });

  it("says so when no site is covered yet (and not while the sites are loading)", () => {
    const none = pageBySlug("overview", { ...ctx, sites: [] });
    expect(none.sections.map((s) => s.trackingId)).toContain("qa_overview_no_sites");
    expect(overview.sections.map((s) => s.trackingId)).not.toContain("qa_overview_no_sites");
    expect(pageBySlug("overview", { ...ctx, sites: null }).sections.map((s) => s.trackingId)).not.toContain("qa_overview_no_sites");
  });

  it("gives a card only to the sites their row picks; the figures and activity still count every covered site", () => {
    const mixed = [sites[0], { ...sites[1], overview: "" }];
    const page = pageBySlug("overview", { ...ctx, sites: mixed });
    expect(page.section_groups.map((g) => g.name).filter((n) => n.startsWith("overview_site_"))).toEqual(["overview_site_alphapage"]);
    const d = (id) => dataOf(page.sections.find((s) => s.trackingId === id));
    expect(d("qa_overview_ticket_counts").filters.groups).toEqual([{ col: "surface", op: "filter", value: ["alphapage", "betapage"] }]);
    expect(d("qa_overview_activity_list").filters.groups.find((l) => l.col === "t.surface").value).toEqual(["alphapage", "betapage"]);
    // the title line says how many have a card; Recent activity follows the last card
    expect(d("qa_overview_title").columns.find((c) => c.name === "sites").staticValue).toBe("2 sites covered · pages join as they're published · 1 shown below");
    expect(page.section_groups.find((g) => g.name === "overview_activity").index).toBe(3);
  });

  it("has no site cards when no covered site picks one, and says where they're picked", () => {
    const page = pageBySlug("overview", { ...ctx, sites: sites.map((s) => ({ ...s, overview: "" })) });
    expect(page.section_groups.map((g) => g.name).filter((n) => n.startsWith("overview_site_"))).toEqual([]);
    expect(dataOf(page.sections.find((s) => s.trackingId === "qa_overview_title")).columns.find((c) => c.name === "sites").staticValue).toMatch(/ · site cards are picked on Configure$/);
  });

  it("leaves out the site cards until the sites have loaded", () => {
    const loading = pageBySlug("overview", { ...ctx, sites: null });
    expect(loading.section_groups.map((g) => g.name).filter((n) => n.startsWith("overview_site_"))).toEqual([]);
  });

  it("sorts each site's pages by stage without a stored stage_order, and links to Page QA", () => {
    const table = dataOf(overview.sections.find((s) => s.trackingId === "qa_overview_alphapage_pages"));
    expect(table.columns[0]).toMatchObject({ normalName: "stage_rank", sort: "asc" });
    expect(table.columns.find((c) => c.customName === "Page")).toMatchObject({ location: "/phase2/page?key=", searchParamsCol: "ds.page_key" });
    const all = JSON.stringify(overview);
    ["stage_order", "open_bugs", "design?key", "sitemgmt", "npmrdsv5"].forEach((x) => expect(all).not.toContain(x));
  });
});

describe("Overview groups", () => {
  // three sites: two in one group (spelled two ways), the third its own card, between them in order
  const grouped = [
    { ...sites[0], overview_group: "Counties" },
    { pattern: "gammapage", surface: "gammapage", surface_label: "GammaPage", sort_order: "2", enabled: "yes", overview: "yes" },
    { ...sites[1], sort_order: "3", overview_group: " counties " },
  ];
  const page = pageBySlug("overview", { ...ctx, sites: grouped });
  const cards = page.section_groups.filter((g) => g.theme === "qa_site");
  const d = (id) => dataOf(page.sections.find((s) => s.trackingId === id));

  it("gives a group one card, where its first site sits, named as that site spells it", () => {
    expect(cards.map((g) => [g.name, g.displayName, g.index])).toEqual([
      ["overview_group_counties", "Counties", 2],
      ["overview_site_gammapage", "GammaPage", 3],
    ]);
    expect(page.section_groups.find((g) => g.name === "overview_activity").index).toBe(4);
    expect(cards[0]).toMatchObject({ collapsible: true, startCollapsed: true });
  });

  it("spans the group's sites in the card's stage and tickets bars, its header reading N sites · M pages", () => {
    const both = { col: "surface", op: "filter", value: ["alphapage", "betapage"] };
    expect(d("qa_overview_group_counties_title").filters.groups).toEqual([both]);
    expect(d("qa_overview_group_counties_tickets").filters.groups).toEqual([both]);
    expect(d("qa_overview_group_counties_title").columns.find((c) => c.normalName === "meta").name).toMatch(/^\('2 sites · ' \|\| count\(\*\)/);
    expect(d("qa_overview_group_counties_title").columns.find((c) => c.name === "ttl").staticValue).toBe("Counties");
  });

  it("lists a row per site from the covered sites, its pages and tickets joined on the short key", () => {
    const table = d("qa_overview_group_counties_sites");
    expect(table.externalSource.type).toBe("phase2_patterns");
    expect(Object.keys(table.join.sources)).toEqual(["ds", "p", "t"]);
    expect(table.join.sources.p.joinColumns).toEqual([{ dsColumn: "surface", joinSourceColumn: "surface" }]);
    expect(table.join.sources.t.joinColumns).toEqual([{ dsColumn: "surface", joinSourceColumn: "surface" }]);
    expect(table.filters.groups).toEqual([
      { col: "ds.surface", op: "filter", value: ["alphapage", "betapage"] },
      { col: "ds.enabled", op: "filter", value: ["yes"] },
    ]);
    // in Configure's order; the joined rows multiply, so the counts are distinct
    expect(table.columns[0]).toMatchObject({ normalName: "site_rank", sort: "asc" });
    expect(table.columns[0].name).toContain("when 'alphapage' then 1 when 'betapage' then 2");
    expect(table.columns.filter((c) => c.type === "calculated" && c.normalName !== "site_rank").map((c) => [c.customName, c.name.includes("count(distinct")]))
      .toEqual([["Pages", true], ["Client accepted", true], ["Open tickets", true]]);
  });

  it("opens a site's tickets from its name, and its open tickets from its open count", () => {
    const table = d("qa_overview_group_counties_sites");
    expect(table.columns.find((c) => c.customName === "Site")).toMatchObject({ isLink: true, location: "/phase2/tickets?surface=", searchParamsCol: "ds.surface" });
    const open = table.columns.find((c) => c.customName === "Open tickets");
    expect(open).toMatchObject({ isLink: true, searchParamsCol: "ds.surface" });
    expect(open.location).toMatch(/^\/phase2\/tickets\?status=Triage\|\|\|.*&surface=$/);
  });

  it("leaves the site cards as they were, and ignores a group on a site without a card", () => {
    expect(page.sections.filter((s) => s.group === "overview_site_gammapage").map((s) => s.trackingId))
      .toEqual(["qa_overview_gammapage_title", "qa_overview_gammapage_tickets", "qa_overview_gammapage_pages"]);
    const off = pageBySlug("overview", { ...ctx, sites: [grouped[0], { ...grouped[2], overview: "" }] });
    expect(off.section_groups.filter((g) => g.theme === "qa_site").map((g) => g.name)).toEqual(["overview_group_counties"]);
    expect(dataOf(off.sections.find((s) => s.trackingId === "qa_overview_group_counties_tickets")).filters.groups[0].value).toEqual(["alphapage"]);
  });

  it("keeps two names that read the same apart", () => {
    const two = pageBySlug("overview", { ...ctx, sites: [{ ...sites[0], overview_group: "A&B" }, { ...sites[1], overview_group: "A B" }] });
    expect(two.section_groups.filter((g) => g.theme === "qa_site").map((g) => g.name)).toEqual(["overview_group_a_b", "overview_group_a_b_2"]);
  });

  it("without a page inventory, keeps the group's rows: its sites and their open tickets", () => {
    const bare = buildQaPages({ ...pattern, qa: { ...pattern.qa, features: [] } }, { ...ctx, sites: grouped }).find((p) => p.url_slug === "overview");
    const table = dataOf(bare.sections.find((s) => s.trackingId === "qa_overview_group_counties_sites"));
    expect(Object.keys(table.join.sources)).toEqual(["ds", "t"]);
    expect(table.columns.filter((c) => c.show && !c.hideHeader).map((c) => c.customName)).toEqual(["Site", "Open tickets"]);
    expect(bare.section_groups.find((g) => g.name === "overview_group_counties")).toMatchObject({ collapsible: true });
    const header = dataOf(bare.sections.find((s) => s.trackingId === "qa_overview_group_counties_title"));
    expect(header.columns.find((c) => c.name === "meta").staticValue).toBe("2 sites");
  });
});

describe("Page QA", () => {
  const page = pageBySlug("page");

  it("is a hidden page with a right-hand rail and the key variable", () => {
    expect([page.url_slug, page.hide_in_nav, page.sidebar]).toEqual(["page", true, "right"]);
    expect(page.filters.map((f) => f.searchKey)).toEqual(["key"]);
    expect(page.section_groups.find((g) => g.name === "page_main").railHost).toBe(true);
    expect(page.section_groups.find((g) => g.name === "page_status").position).toBe("sidebar");
    expect(page.section_groups.find((g) => g.name === "page_add_ticket")).toMatchObject({ isModal: true, modalParamKey: "addticket" });
  });

  it("reads the install's pages, stories and tickets", () => {
    expect(sourceSlugs(page)).toEqual(["phase2_pages", "phase2_stories", "phase2_tickets"]);
  });

  it("keys every data section but the modal's on ?key=", () => {
    dataSections(page).filter((s) => !["qa_page_add_ticket", "qa_page_tickets_title"].includes(s.trackingId)).forEach((s) =>
      expect(dataOf(s).filters.groups).toContainEqual(expect.objectContaining({ col: "page_key", searchParamKey: "key", requireResolved: true })));
  });

  it("files new tickets from the modal with create-time defaults", () => {
    const form = dataOf(page.sections.find((s) => s.trackingId === "qa_page_add_ticket"));
    expect(form.display).toMatchObject({ allowAdddNew: true, closeModalOnAdd: "addticket" });
    const byName = Object.fromEntries(form.columns.map((c) => [c.name, c]));
    expect(byName.status.defaultValue).toBe("Triage");
    expect(byName.ticket_id).toMatchObject({ autoNumber: true, autoNumberStart: 101 });
    expect(byName.surface.defaultFrom).toEqual({ column: "page_key", split: ":", index: 0 });
    expect(byName.page_key).toMatchObject({ usePageParams: true, pageParamKey: "key", editable: false });
  });

  it("leaves out the Design toggle, and links tickets within the install", () => {
    const all = JSON.stringify(page);
    ["design?key", "toggleOn", "sitemgmt", "npmrdsv5"].forEach((x) => expect(all).not.toContain(x));
    const tickets = dataOf(page.sections.find((s) => s.trackingId === "qa_page_tickets"));
    expect(tickets.columns.find((c) => c.normalName === "num").location).toBe("/phase2/ticket?id=");
  });

  it("offers the page stages in the stage control", () => {
    const stage = dataOf(page.sections.find((s) => s.trackingId === "qa_page_stage")).columns.find((c) => c.name === "stage");
    expect(stage.options.map((o) => o.value)).toEqual(PAGE_STAGES);
  });

  it("stamps resolved_date from the tickets table, and refreshes the rail after a status or stage pick", () => {
    const section = (id) => dataOf(page.sections.find((s) => s.trackingId === id));
    const tickets = section("qa_page_tickets");
    expect(tickets.columns.find((c) => c.name === "status").setDateOnValue).toEqual({ field: "resolved_date", values: CLOSED_STATUSES });
    // the stored date is loaded (zero width) so Resolved → Closed keeps it
    expect(tickets.columns.find((c) => c.name === "resolved_date")).toMatchObject({ show: true, size: 0 });
    expect(tickets.display._functions.providers).toEqual([{ functionId: "save_publish", enabled: true, paramKey: "tickets_v" }]);
    expect(section("qa_page_work").display._functions.subscribers).toEqual([{ functionId: "data_refresh", enabled: true, paramKey: "tickets_v" }]);
    // the stage list saves on a pick and refetches on its own publish (its "n of 6" counter is a calc)
    const stage = section("qa_page_stage");
    expect(stage.display._functions.providers).toEqual([{ functionId: "save_publish", enabled: true, paramKey: "page_v" }]);
    expect(stage.display._functions.subscribers).toEqual([{ functionId: "data_refresh", enabled: true, paramKey: "page_v" }]);
    expect(stage.columns.find((c) => c.name === "stage")).toMatchObject({ type: "radio", activeStyle: "qa_steps", options: PAGE_STAGES.map((v) => ({ label: v, value: v })) });
  });
});

describe("page stages", () => {
  it("match the pages dataset's stage options", () => {
    const stage = QA_DATASETS.find((d) => d.key === "pages").attributes.find((a) => a.name === "stage");
    expect(stage.options.map((o) => o.value)).toEqual(PAGE_STAGES);
  });
});
