// report_probe --eval: Macro View download builder keeps its selection (ticket 2224870).
//
//   node src/themes/transportny/scripts/report_probe.mjs macro --auth --viewport 1920x911 --no-json \
//     --eval src/themes/transportny/scripts/report_probe_fixtures/evals/macro_download_selection.mjs
//
// EVERY create-download request is STUBBED with a 200 (CORS preflight included), so the builder's
// success branch runs without queueing an export on any DAMA host — locally that route 404s anyway
// (no pm3 datatype mounted). What is under test is the client's state handling, not the server.
//
// Steps: open the builder · add one measure by raw name (MV_COLUMN) · csv · + geometry · Build →
// reopen (same chips, button held while "building") → reload (same chips, read back from
// localStorage) → plant a retired column name in storage, reload (it is pruned).
// PASS looks like: `afterBuild.chips` and `afterReload.chips` both equal `beforeBuild.chips`;
// `afterBuild.submit` is "Building your file…" and disabled; `afterReload.submit` ends "· csv";
// `stale.chips` has no MV_STALE entry and `stale.stored` has dropped it; `posted` holds one body
// whose `columns` is that same set. Screenshots: <harness out dir>/macro_download_{1_after_build,2_after_reload}.png.

const COLUMN = process.env.MV_COLUMN || "ted_freeflow_anchored_all_xdelay_vhrs";
const STALE = process.env.MV_STALE || "zz_retired_column";
const OUT = process.env.MV_OUT || "scratchpad/npmrds-sub/tmp";
const KEY_PREFIX = "macroview.download.v1.";

const pill = (page) => page.getByRole("button", { name: /(Download .* rows|Preparing download)/ }).first();
const submit = (page) =>
  page.locator("button").filter({ hasText: /(rows · (csv|gpkg)|Building your file|Sending request)/ }).first();
const closeBtn = (page) =>
  page.locator('xpath=//span[normalize-space()="Download measure data"]/following-sibling::button[1]');

const readBuilder = async (page) => ({
  chips: await page.locator('button[title="remove this column"]').allTextContents(),
  submit: (await submit(page).textContent())?.trim(),
  submitDisabled: await submit(page).isDisabled(),
});

const stored = (page) =>
  page.evaluate((prefix) => {
    const out = {};
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k.startsWith(prefix)) out[k] = JSON.parse(localStorage.getItem(k));
    }
    return out;
  }, KEY_PREFIX);

const openBuilder = async (page) => {
  await pill(page).waitFor({ state: "visible", timeout: 60000 });
  await pill(page).click();
  await page.getByText("Download measure data").waitFor({ timeout: 10000 });
};

// The builder prunes against the source's column list, which loads after first paint — give the
// reloaded page time to fetch it before reading the chips.
const reloadAndSettle = async (page) => {
  await page.reload({ waitUntil: "domcontentloaded" });
  await pill(page).waitFor({ state: "visible", timeout: 90000 });
  await page.waitForTimeout(6000);
};

export default async (page) => {
  const posted = [];
  await page.route(
    (url) => url.href.includes("create-download"),
    (route) => {
      const req = route.request();
      const headers = {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "POST, OPTIONS",
        "content-type": "application/json",
      };
      if (req.method() === "POST") {
        try { posted.push(req.postDataJSON()); } catch { posted.push(req.postData()); }
      }
      return route.fulfill({ status: 200, headers, body: "{}" });
    }
  );

  await openBuilder(page);
  const initial = await readBuilder(page);

  await page.getByRole("button", { name: "Add measure column" }).click();
  await page.locator('[data-mv="column-search"]').fill(COLUMN);
  const rows = page.locator('[data-mv="column-row"]');
  const matchCount = await rows.count();
  if (matchCount) await rows.first().click();
  await page.getByRole("button", { name: "csv", exact: true }).click();
  const geo = page.locator("button").filter({ hasText: /\+ geometry/ }).first();
  if (await geo.count()) await geo.click();
  const beforeBuild = await readBuilder(page);

  await submit(page).click();
  await page.waitForTimeout(1500);
  const closedAfterBuild = !(await page.getByText("Download measure data").isVisible());

  await openBuilder(page);
  const afterBuild = await readBuilder(page);
  await page.screenshot({ path: `${OUT}/macro_download_1_after_build.png` });
  const storedAfterBuild = await stored(page);
  await closeBtn(page).click();

  await reloadAndSettle(page);
  await openBuilder(page);
  const afterReload = await readBuilder(page);
  await page.screenshot({ path: `${OUT}/macro_download_2_after_reload.png` });
  await closeBtn(page).click();

  // Plant a retired name alongside the real ones and confirm it never reaches the chips.
  const [key] = Object.keys(storedAfterBuild);
  if (key) {
    await page.evaluate(
      ([k, stale]) => {
        const v = JSON.parse(localStorage.getItem(k));
        v.columns = [...v.columns, stale];
        localStorage.setItem(k, JSON.stringify(v));
      },
      [key, STALE]
    );
  }
  await reloadAndSettle(page);
  await openBuilder(page);
  const staleRead = await readBuilder(page);
  const storedAfterStale = await stored(page);

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  return {
    column: COLUMN,
    matchCount,
    initial,
    beforeBuild,
    closedAfterBuild,
    afterBuild,
    afterReload,
    storedAfterBuild,
    stale: {
      chips: staleRead.chips,
      staleInChips: staleRead.chips.includes(STALE),
      stored: storedAfterStale,
      staleInStorage: JSON.stringify(storedAfterStale).includes(STALE),
    },
    posted: posted.map((b) => ({ columns: b?.columns, fileTypes: b?.fileTypes, hash: b?.uniqueFileNameBase })),
    verdict: {
      keptAfterBuild: same(afterBuild.chips, beforeBuild.chips),
      heldWhileBuilding: afterBuild.submitDisabled && /Building your file/.test(afterBuild.submit || ""),
      keptAfterReload: same(afterReload.chips, beforeBuild.chips),
      formatAfterReload: /· csv$/.test(afterReload.submit || ""),
      stalePruned: !staleRead.chips.includes(STALE) && !JSON.stringify(storedAfterStale).includes(STALE),
      postedSameSet: posted.length === 1 && same(posted[0]?.columns, beforeBuild.chips),
    },
  };
};
