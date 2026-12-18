// report_probe --eval: Macro View "Get to a segment" (ticket 2224873).
//
//   MV_TERM=120-07918 MV_WORST=1 node src/themes/transportny/scripts/report_probe.mjs macro \
//     --viewport 2400x1116 --no-json \
//     --eval src/themes/transportny/scripts/report_probe_fixtures/evals/macro_get_to_segment.mjs
//
// Types MV_TERM (default 120-07918) into "TMC or county…", lists the result rows, clicks the
// first match, and reports the maplibre camera + the selected-segment overlay before/after.
// MV_WORST=1 also opens "Worst 25 segments" and clicks row 3. Ends by clearing the selection.
// PASS looks like: one `search-result` row per real match (no "·" padding rows); zoom jumps
// to ~14 with `segmentFullyInView: true`; the four `macroview-selected-segment-*` layers sit
// on top (under `macroview-worst-points-circle` when that list is open); `quietStyledata` 0
// (no redraw loop between the two overlays); `clearedLayers` has no selected-segment layer
// (the worst-N circle layer stays while that list is open — correct). Needs --auth: the page
// renders the login screen ("Welcome back.") anonymously.
// Screenshots: <harness out dir>/macro_segment_{1_results,2_after_click,3_worst_click}.png.

const TERM = process.env.MV_TERM || "120-07918";
const WORST = process.env.MV_WORST === "1";
const OUT = process.env.MV_OUT || "scratchpad/npmrds-sub/tmp";

// The maplibre instance, found by walking React fibers up from the map container and
// scanning props/hook state for an object with getZoom + querySourceFeatures.
const camera = (page) => page.evaluate(() => {
  const el = document.querySelector(".maplibregl-map");
  if (!el) return { error: "no .maplibregl-map" };
  const key = Object.keys(el).find((k) => k.startsWith("__reactFiber"));
  const isMap = (v) => v && typeof v === "object" && typeof v.getZoom === "function" && typeof v.querySourceFeatures === "function";
  const scan = (obj, depth = 0) => {
    if (!obj || typeof obj !== "object" || depth > 3) return null;
    if (isMap(obj)) return obj;
    for (const k of Object.keys(obj)) {
      try { const r = scan(obj[k], depth + 1); if (r) return r; } catch {}
    }
    return null;
  };
  let f = el[key], map = window.__mvProbeMap || null;
  for (let i = 0; !map && f && i < 60; i += 1, f = f.return) {
    map = scan(f.memoizedProps) || (() => {
      let s = f.memoizedState;
      for (let j = 0; s && j < 30; j += 1, s = s.next) { const r = scan(s.memoizedState); if (r) return r; }
      return null;
    })();
  }
  if (!map) return { error: "map instance not found" };
  window.__mvProbeMap = map;
  if (window.__mvStyledata == null) {
    window.__mvStyledata = 0;
    map.on("styledata", () => { window.__mvStyledata += 1; });
  }
  const c = map.getCenter();
  const layers = (map.getStyle()?.layers || []).map((l) => l.id);
  const src = map.getSource("macroview-selected-segment");
  const geom = src?._data?.geometry || src?.serialize?.()?.data?.geometry || null;
  let inView = null;
  if (geom) {
    const b = map.getBounds();
    const pts = JSON.stringify(geom.coordinates).match(/-?\d+\.\d+,-?\d+\.\d+/g) || [];
    inView = pts.every((pr) => b.contains(pr.split(",").map(Number)));
  }
  return {
    zoom: +map.getZoom().toFixed(3),
    center: [+c.lng.toFixed(5), +c.lat.toFixed(5)],
    overlayTail: layers.slice(-6).filter((id) => id.startsWith("macroview-")),
    lineColor: map.getLayer("macroview-selected-segment-line")
      ? map.getPaintProperty("macroview-selected-segment-line", "line-color") : null,
    segmentFullyInView: inView,
    styledata: window.__mvStyledata,
  };
});

const quietStyledata = async (page, ms = 3000) => {
  const a = await page.evaluate(() => window.__mvStyledata);
  await page.waitForTimeout(ms);
  return (await page.evaluate(() => window.__mvStyledata)) - a;
};

export default async (page) => {
  // MapLibre (and the macroview chrome) draws only after a resize — traversing-report-pages.md
  const vp = page.viewportSize();
  await page.setViewportSize({ width: vp.width - 10, height: vp.height - 6 });
  await page.waitForTimeout(500);
  await page.setViewportSize(vp);
  await page.waitForTimeout(8000);

  const before = await camera(page);
  const input = page.locator('input[placeholder="TMC or county…"]');
  if (!(await input.count())) return { error: "search input not found", before };
  await input.fill(TERM);
  await page.waitForTimeout(3000);
  const rows = await page.$$eval('[data-mv="search-result"]', (els) =>
    els.map((el) => `${el.dataset.mvTmc ?? ""}|${el.innerText.replace(/\s+/g, " ").trim()}`));
  await page.screenshot({ path: `${OUT}/macro_segment_1_results.png` });

  const target = page.locator('[data-mv="search-result"]', { hasText: TERM }).first();
  const clicked = (await target.count()) ? (await target.getAttribute("data-mv-tmc")) : null;
  if (clicked) await target.click();
  await page.waitForTimeout(4000);
  const after = await camera(page);
  await page.screenshot({ path: `${OUT}/macro_segment_2_after_click.png` });
  const selected = await page.$eval('[data-mv="selected-segment"]', (el) => el.dataset.mvTmc).catch(() => null);
  const quietAfterClick = await quietStyledata(page);

  let worst = null;
  if (WORST) {
    await page.locator('[data-mv="worst-toggle"]').click();
    await page.waitForTimeout(4000);
    const row = page.locator('[data-mv="worst-row"]').nth(2);
    const clickedTmc = await row.getAttribute("data-mv-tmc");
    await row.click();
    await page.waitForTimeout(4000);
    const cam = await camera(page);
    const selectedTmc = await page.$eval('[data-mv="selected-segment"]', (el) => el.dataset.mvTmc).catch(() => null);
    await page.screenshot({ path: `${OUT}/macro_segment_3_worst_click.png` });
    worst = { clickedTmc, selectedTmc, camera: cam, quietStyledata: await quietStyledata(page) };
  }

  await page.locator('[data-mv="selected-segment"] button').click().catch(() => {});
  await page.waitForTimeout(1500);
  const cleared = await camera(page);

  return { term: TERM, before, rows, clicked, selected, after, quietAfterClick, worst, clearedLayers: cleared.overlayTail };
};
