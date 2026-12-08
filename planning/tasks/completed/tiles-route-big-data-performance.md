# Tiles route: slow on big datasets (BILD simplified, BILD points). Indexes, CRS, cache keying, measured

**Initiatives:** [plat_mapeditor_v6](../../../../../planning/initiatives/plat_mapeditor_v6.md) (primary), [mny_bild_update](../../../../../planning/initiatives/mny_bild_update.md) · **Status:** done · **Created by:** amuro@albany.edu · **Edited by:** —

**Topic:** dms-server / dama tiles · **Filed:** 2026-12-03. Owner, after the 2026-12-02 map editor demo: "the only
obvious user issue was that the tiles api route can be quite slow with big data. For example the Bild simplified or Bild
points data".

**Scope (owner, 2026-12-03):**
- assess and fix the spatial indexes;
- fix the coordinate system (CRS);
- make sure new datasets get both an index and a CRS when they're created;
- look at the server-side tile cache, which today starts cold whenever the requested columns change;
- **measure the exact impact** of each change.

**Out of scope:** PMTiles. It worked well in avail-falcor and is the next step, but rebuilding it is a separate task.

## Objective

Measured before / after numbers for the index and CRS fixes on the BILD tables. Creation paths that always produce a
GiST index and a typed, SRID-set geometry column. And an assessment of the tile cache and how it's keyed.

## Current state (2026-12-03, read-only look)

**Two tile servers.** A view's tile URL comes from its metadata (`metadata.tiles.sources[0].source.tiles[0]`). The map
editor only rewrites its query string (`getLayerTileUrl`: `cols=` from the data column, the filter group and the dynamic
filters; `filter=`).
- **The BILD views point at avail-falcor:** `https://graph.availabs.org/dama-admin/hazmit_dama/tiles/<view>/…`. Its
  route (`avail-falcor/dama/routes/tiles/tiles.routes.js`) memoises every tile to disk (`memoize-fs`,
  `var/data_cache/tile_cache`) keyed by all the arguments: pgEnv, view, z/x/y, the **cols array** and the **filter**.
  The entries never expire and are never invalidated. Responses say `Cache-Control: no-store`, so browsers keep nothing.
  - Measured once, on view 2357 at z14 / 4825 / 6156 (Albany): **14.7 s cold**, then **0.044 s** from the cache
    (92.8 KB).
  - So a new column, a reordered column list, a new filter or a newly published view is a cold cache, tile by tile.
    That's the owner's "changing columns resets the cache".
  - Never invalidated also means a view whose data changes keeps serving old tiles.
- **dms-server's route** (`packages/dms-server/src/dama/tiles/tiles.rest.js`, `/dama-admin/:pgEnv/tiles/...`, URLs
  written by `gis-publish.js`) has **no server cache**. It sends `Cache-Control: public, max-age=3600` (browser only).
  It runs the same query shape:
  - an SRID lookup subquery (the first row's `ST_SRID`);
  - `ST_Intersects` with the transformed tile envelope;
  - `ST_AsMVTGeom(ST_Transform(…, 3857))`, then `ST_AsMVT`;
  - no zoom limits, thinning or feature cap.

**The tables** (hazmit_dama, `gis_datasets`):

| Source / view | Name | Rows (est.) | Size | Column type (geometry_columns) | Actual rows (0.1% sample) | GiST |
|---|---|---|---|---|---|---|
| 1505 / 1978 | AVAIL BILD 2023 Parcels as Points | 7.06M | 32 GB | POINT, 4326 | — | **yes** |
| 1633 / 2327 | Bild simplified | 7.11M | 5.2 GB | GEOMETRY, 4326 | MULTIPOLYGON | **none** |
| 1650 / 2355, 2356 | BILD simplified v2 | 7.12M, 7.14M | 5.7, 5.9 GB | GEOMETRY, 4326 | — | **none** |
| 1651 / 2357 | AVAIL BILD Simplified | 7.11M | 6.1 GB | GEOMETRY, 4326 | MULTIPOLYGON | **none** (btree `bggeoid5, jur` only) |
| 1655 / 2361 | AVAIL BILD — Building Points | 7.12M | 4.2 GB | untyped `geometry` → SRID **0** | POINT, SRID 4326 | **none** |

- **1655's "SRID 0" is the column, not the data.** Its rows carry 4326 points inside NY's extent, but the column has
  no type modifier, so `geometry_columns` (and anything that reads it: QGIS, ogr2ogr, tippecanoe) reports SRID 0.
  The tile route reads the first row's SRID, so its tiles work. The fix is typing the column as `geometry(Point, 4326)`.
- `gis-publish.js` (~line 405) creates `<table>_gix USING GIST(wkb_geometry)`, so these tables were made by another path.

## Plan

### Phase 1: baseline (read-only) — DONE (2026-12-03)
- [x] Test tiles around Albany (-73.7562, 42.6526) at z8, z11, z13 and z15, for views 2327, 2357, 2361, and 1978 as the
      indexed control.
- [x] For each: dms-server's `getTileData` SQL (no `cols`) run directly in a read-only transaction, timed in node; the
      tile's bytes and feature count from the same pass (`octet_length(ST_AsMVT(…))`, `count(*)`); the plan's scan node
      from `EXPLAIN`. Two runs each. Harness: `scratchpad/tiles/bench.cjs` (session scratchpad), results
      `bench_before.json`.

Baseline (run 1 / run 2, seconds; bytes and features of the tile):

| View | z8 | z11 | z13 | z15 | Scan |
|---|---|---|---|---|---|
| 2327 Bild simplified | 19.60 / 16.37 (1.18 MB, 579k) | 13.99 / 14.03 (1.31 MB, 52k) | 13.56 / 13.58 (271 KB, 10k) | 13.34 / 13.38 (21 KB, 748) | Seq Scan |
| 2357 AVAIL BILD Simplified | 16.89 / 17.01 (1.18 MB, 580k) | 14.61 / 14.65 (1.31 MB, 52k) | 14.64 / 14.77 (271 KB, 10k) | 14.38 / 14.72 (21 KB, 748) | Seq Scan |
| 2361 Building Points | 17.19 / 17.27 (9.1 MB, 580k) | 15.90 / 16.22 (818 KB, 52k) | 16.01 / 15.93 (158 KB, 10k) | 15.86 / 15.83 (11 KB, 705) | Seq Scan |
| 1978 Parcels as Points (indexed) | 45.87 / 5.61 (9.1 MB, 577k) | 0.56 / 0.55 (789 KB, 51k) | 0.16 / 0.14 (150 KB, 10k) | 0.09 / 0.09 (10 KB, 682) | Index Scan |

- Without an index, the cost is the full scan: about 13–16 s at every zoom, whatever the tile holds.
- With one, z11–z15 tiles take 0.09–0.56 s.
- **z8 is slow even indexed:** about 580k features and 9 MB per tile for points; 1978 took 46 s cold (a 32 GB
  table) and 5.6 s warm. An index doesn't fix this. It needs zoom rules (a minzoom, or thinning at low zoom) or
  pre-built tiles, so it goes into the write-up.

### Phase 2: fix (writes to hazmit_dama, owner-approved 2026-12-03)
- [x] 1655: type the column as `geometry(Point, 4326)` (`ALTER … TYPE … USING ST_SetSRID(…)`, with
      `lock_timeout` 15 s). Checked first on every row: 7,114,308 rows, 0 null, 0 not SRID 4326, 0 not POINT, 0 outside
      NY. The ALTER took **37.4 s** (table rewrite under an exclusive lock). `geometry_columns` now reports POINT, 4326.
      Script `scratchpad/tiles/fix.cjs` (`check`, `crs`, `gist`).
- [x] GiST on 2327, 2355, 2356, 2357 and 2361: `CREATE INDEX CONCURRENTLY "<table>_gix" … USING GIST(wkb_geometry)`,
      then `ANALYZE`, one at a time (`maintenance_work_mem` 1 GB). Each took 23.5–27.9 s to build, plus about 1 s to
      analyze. All are valid, and each is 281 MB.
- [x] Find any other table that lacks a spatial index or has an untyped / SRID 0 column (catalog audit,
      `scratchpad/tiles/catalog.cjs` → `catalog.json`). **hazmit_dama: 861 geometry columns, 262 with no spatial index,
      28 SRID 0, 426 backing a DAMA view.** Large ones behind views (≥100k rows), besides BILD:
  - **Storm Events:** NOAA NCEI and AVAIL Enhanced, `severe_weather_new.details*`, 1.4–2.4M points each, about 12
    views. No index.
  - **AVAIL Fusion Events / fusion v3 test:** `open_fema_data.fusion_*`, about 1.6M points each, 7 views. No index.
  - **AVAIL Fusion County Summaries:** `open_fema_data.sheldus_1398/1532`, 388k multipolygons, 15 GB each. No index.
  - **NFIP Claims (Place- / Town-Coded):** `open_fema_data.fima_nfip_claims_v2_enhanced_*`, 1.8–2.75M rows, 6 views.
    No index and SRID 0.
  - **Enhanced Buildings Risk / AVAIL Building Footprints (2019):** `irvs.*`, 5.3M rows, SRID 0. 747, 842 and 848 have
    no index; 840 has one.
  - **test flood map:** `gis_datasets.s1577_*` and `s1656_*`, about 20 versions of 200–360k rows, 1.3–6.9 GB each.
    No index.
  - **Others:** Microsoft Building Elevations (4.8M points), HIFLD Facilities (Combined) (1.7M), the hazard loss pipeline
    parity tests (2M points). No index.
  - Not fixed: these wait on the owner's go-ahead.

### Phase 3: measure after — DONE (2026-12-03)
- [x] Repeated Phase 1 exactly (`bench_after.json`). Every tile is byte- and feature-identical to before, and every plan
      is now an Index Scan on the new `_gix`.

Tile query time, seconds, before → after (warm run):

| View | z8 | z11 | z13 | z15 |
|---|---|---|---|---|
| 2327 Bild simplified | 16.37 → **6.56** | 14.03 → **0.87** | 13.58 → **0.15** | 13.38 → **0.03** |
| 2357 AVAIL BILD Simplified | 17.01 → **6.89** | 14.65 → **0.95** | 14.77 → **0.16** | 14.72 → **0.04** |
| 2361 Building Points | 17.27 → **5.60** | 16.22 → **0.57** | 15.93 → **0.14** | 15.83 → **0.08** |
| 1978 Parcels as Points (control) | 5.61 → 5.89 | 0.55 → 0.56 | 0.14 → 0.14 | 0.09 → 0.08 |

- Street and town tiles (z13–z15): **about 100–450× faster**. County tiles (z11): about 16–28×. Statewide-region tiles
  (z8): about 2.5–3×, still 5.6–6.9 s, because a z8 tile around Albany holds about 580k features (1.2 MB of polygons,
  9 MB of points). That cost is `ST_AsMVT` over the features, not finding them.
- **End to end in production** (avail-falcor, `graph.availabs.org`), a z14 Syracuse tile the cache hadn't seen:
  2357 **0.15 s**, 2361 **0.21 s**, against 14.7 s cold for the Albany z14 tile before. Cached repeats take 0.04 s.
- The SRID fix on 1655 changes nothing in tile timing: the route reads the SRID from the first row, which was
  already 4326. It's a correctness fix for anything that reads `geometry_columns` (QGIS, ogr2ogr, tippecanoe/PMTiles).

### Phase 4: creation paths
- [ ] Find every path that creates a map table: gis-publish, the DAMA datatypes, derived views and rules such as
      `point_from_lat_lon`, and external scripts (the BILD builds). Say which add the GiST index and a typed, SRID-set
      column. So far:
  - **dms-server `gis-publish.js`:** correct. ogr2ogr runs with `-t_srs EPSG:4326`, the final table gets
    `wkb_geometry geometry(<detected type>, 4326)`, then `CREATE INDEX … USING GIST` and `ANALYZE`. A failed index build
    is only logged (`Spatial index note`), so a publish can finish without one. Should it fail, or retry?
  - **dms-server `metadata.js` clone:** `CREATE TABLE … (LIKE … INCLUDING ALL)` copies the indexes and the typmod.
  - **dms-server `csv-publish.js`:** no geometry.
  - **avail-falcor `dama/routes/geoprocessing/bild_simplified` / `bild_critical` workers:** the source of the BILD
    tables. `CREATE TABLE … AS SELECT` with no index. `bild_critical` selects `ST_PointOnSurface(wkb_geometry)`, an
    expression, so its column comes out untyped (SRID 0 in `geometry_columns`). These workers have no dms-server port.
  - **dms-template `data-types/`:** most geometry writers add GiST (excessive_delay, osm, TMAS stations, pm3, mny
    actions, npmrds, hazard_loss_pipeline stages, work_zone). Not yet audited table by table; the catalog audit above
    shows which tables actually lack one.
- [ ] Fix the dms-server paths that don't, and add tests. Note the external scripts for their owners.

### Phase 5: the tile cache
- [ ] Write up the avail-falcor cache: its keying, its growth on disk, and the lack of invalidation. Decide where caching
      should live for dms-server tiles.
- [ ] Assess a keying that a column change doesn't throw away. Options:
  - normalised (sorted, de-duplicated) cols;
  - a superset cache of all the columns a symbology uses;
  - caching the geometry per tile and adding properties separately;
  - per-view version stamps for invalidation.
- [ ] Recommend; the build is a follow-up task unless it's small.

## Constraints
- Writes only as listed in Phase 2. Indexes are built `CONCURRENTLY`, one at a time. Read-only transactions for
  everything else.
- No restarts of the owner's dev server. Spare-port servers are killed by PID only.
- `EXPLAIN ANALYZE` runs the query for real: one at a time, with a statement timeout.

## Files
- `packages/dms-server/src/dama/tiles/tiles.rest.js`, `packages/dms-server/src/dama/upload/workers/gis-publish.js`
- `avail-falcor/dama/routes/tiles/tiles.routes.js` (reference: the cache)
- Client URLs: `src/plugins/mapeditor/**/SymbologyViewLayer.jsx` `getLayerTileUrl` (dms-template)

## Progress log
- 2026-12-04 · **Closed by the owner after Phases 1–3** ("this is good enough for now"). Delivered: GiST indexes on
  the five BILD tables and 1655's column typed Point/4326 in hazmit_dama, measured before and after (Phase 3 table).
  Not done, and not carried into another task: Phase 4 (creation paths: gis-publish failing loudly on a missed
  index, the avail-falcor BILD workers) and Phase 5 (the tile cache keying write-up). The other 262 unindexed
  geometry columns in hazmit_dama were left as they are. PMTiles stays a separate future task.
- 2026-12-03 · **Phases 1–3 done** (baseline, the fix on hazmit_dama, after).
  - 1655's column is now typed Point/4326 (37 s).
  - GiST indexes on 2327 / 2355 / 2356 / 2357 / 2361, about 25 s each.
  - Tiles are 100–450× faster at z13–15 and 16–28× at z11; z8 is still 5.6–6.9 s (feature volume).
  - Production cold tiles are now 0.15–0.21 s.
  - Catalog audit: 262 geometry columns in hazmit_dama have no spatial index (listed under Phase 2), waiting on the
    owner.
  - Next: Phase 4 (creation paths), Phase 5 (the cache).
- 2026-12-03 · Scope set by the owner: indexes, the CRS, creation paths, cache keying, measured impact; PMTiles
  separate. Found that the BILD views tile through avail-falcor, whose disk cache is keyed by cols and filter (14.7 s
  cold, 0.04 s cached). dms-server's route has no cache. 1655's rows are 4326 points in an untyped column.
- 2026-12-03 · Task filed from the owner's demo feedback; read-only catalog look.
