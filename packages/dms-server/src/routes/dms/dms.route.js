const falcorJsonGraph = require("falcor-json-graph"),
  $atom = falcorJsonGraph.atom,
  $ref = falcorJsonGraph.ref,
  { createController, DATA_ATTRIBUTES } = require("./dms.controller.js"),
  FORMAT_ATTRIUBTES = ["app", "type", "attributes"];
const { rowTag } = require('../sync/rowTag');
const { getKind, getParent, isSplitType } = require('#db/type-utils.js');

// Every decision on this route comes from `routes/auth`: `authorize` for reads, `assertDataWrite` for writes.
const { assertDataWrite, authorize, applyMode, readableRows, readableSections, NO_CHANGE } = require('../auth');
const { requireFalcorUser } = require('../auth/requestUser');
const { checkWrite, checkMassEdit } = require('./write-checks');
const { AUTH_DATA_KEYS } = require('../auth/owners');
const { noAccessPattern } = require('../auth/noAccess');
const { parseJson, GRANT_KEYS, EXPLICIT_VERBS } = require('../auth/grants');

// What a by-id read fetches: the requested attributes, plus what the auth check judges a row by. With
// `data` requested the check reads it; otherwise only the auth keys of `data`, never the whole column.
// `dms.capabilities`: features a client may only offer when the server it talks to has them.
const SERVER_CAPABILITIES = Object.freeze({ reach: true });

const AUTH_DATA_ATTS = AUTH_DATA_KEYS.map(k => `data ->> '${k}'`);
const readAtts = (atts) => [...new Set([...atts, 'type', ...(atts.includes('data') ? [] : AUTH_DATA_ATTS)])];

// The row the auth check judges: the stored row's columns and the auth keys of its `data`, never the
// reply's projection (where `data ->> 'parent'` arrives as a top-level `parent`).
function authSubject(row, app) {
  const data = row.data !== undefined
    ? row.data
    : Object.fromEntries(AUTH_DATA_KEYS.filter(k => row[k] != null).map(k => [k, parseJson(row[k]) ?? row[k]]));
  return { id: row.id, app: row.app || app, type: row.type, data };
}

/*
 Controller Settings
*/
// Default routes using default controller
const controller = createController(process.env.DMS_DB_ENV || 'dms-sqlite')


/**
 * May this caller see the LISTING for `app+type`?
 *
 * Four Falcor routes answered this with five identical inline lines — `length`, `byIndex`,
 * `options[o].length`, `opts[o].byIndex`. One call now, and the verdict comes from whichever
 * implementation `routes/auth` selected.
 *
 * It stays COARSE and pattern-level: a caller who passes gets the full count and every ref,
 * including pages they cannot read (the per-row gate then stubs each one). So `length` still lies
 * in both directions — 0 when some pages were readable, the total when most are not. Making it the
 * AUTHORISED count needs per-row resolution across a whole listing and changes what clients see
 * rather than who may see it; the hub files that under Phase B, and keeping them apart means a
 * regression in one cannot be mistaken for the other.
 */
async function listingBlockedFor(controller, { app, type, user, subdomain }) {
  if (getKind(type) !== 'page') return false;
  // a page of this type with no grants of its own: readable when the pattern's grants allow it
  const d = await authorize({ row: { id: null, app, type, data: {} }, verb: 'read', user, subdomain, app });
  // DMS reads were enforced before the mode existed, and stay so
  return !applyMode(d, { guard: 'read', kind: 'read listing', target: type, user, app, mode: 'enforce' });
}

/**
 * Create DMS Falcor routes with a specific controller
 * @param {Object} controller - DMS controller instance (from createController)
 * @returns {Array} Falcor route definitions
 */
function createRoutes(controller = createController(process.env.DMS_DB_ENV || 'dms-sqlite')) {
  /**
   * Build Falcor response entries for byId data.
   * When app is provided, uses the app-namespaced path: dms.data[app].byId[id][att]
   * Otherwise uses legacy path: dms.data.byId[id][att]
   */
  // user=undefined → skip auth check (CALL routes returning freshly written rows)
  // user=null     → unauthenticated GET request
  // user={...}    → authenticated GET request
  const dataByIdResponse = async (rows, ids, atts, app = null, user = undefined, subdomain = '') => {
    const response = [];
    const closed = user === undefined ? new Set() : await closedSections(rows, app, user, subdomain);
    for (const id of ids) {
      const row = rows.reduce((a, c) => (c.id == id ? c : a), {});
      const idStr = String(id);

      if (user !== undefined && row.type) {
        const kind = getKind(row.type);
        const d = await authorize({ row: authSubject(row, app), verb: 'read', user, subdomain, app: app || row.app });
        // DMS reads were enforced before the mode existed, and stay so
        const blocked = closed.has(idStr)
          || !applyMode(d, { guard: 'read', kind: `read ${kind}`, target: `${idStr} ${row.type}`, user, app: app || row.app || '', mode: 'enforce' });

        if (blocked) {
          for (const att of atts) {
            const path = app
              ? ["dms", "data", app, "byId", idStr, att]
              : ["dms", "data", "byId", idStr, att];
            let value;
            if (att === 'app') value = row.app || app || null;
            else if (att === 'type') value = row.type || null;
            else if (kind === 'pattern' && att === 'data') {
              // routing info only, so the client can build the route and ask for a sign-in (routes/auth/noAccess.js)
              value = $atom(noAccessPattern(row.data));
            } else value = 'no-access';
            response.push({ path, value });
          }
          continue;
        }
      }

      for (const att of atts) {
        let getAtt = att;
        if(getAtt.includes('data ->> ')){
          getAtt = att.split('->>')[1].trim().replace(/[']/g, '')
        }
        let value = row[getAtt] ?? null;
        // Normalize id to string for consistent type across backends
        if (att === 'id' && value != null) value = String(value);
        const path = app
          ? ["dms", "data", app, "byId", idStr, att]
          : ["dms", "data", "byId", idStr, att];
        response.push({
          path,
          value: att === "data" ? $atom(value) : value,
        });
      }
    }
    return response;
  };

  // The ids of the sections among `rows` this caller may not read. A section's own rule says nothing about reads:
  // it is as private as the pages that list it (routes/auth readableItems). Other kinds are judged by their own rule.
  const closedSections = async (rows, app, user, subdomain) => {
    const closed = new Set();
    const typed = rows.filter((r) => r.type && (app || r.app));
    for (const a of new Set(typed.map((r) => app || r.app))) {
      const subjects = typed.filter((r) => (app || r.app) === a).map((r) => authSubject(r, a));
      const lookups = await controller.rowLookups(a, app ? null : controller.legacyTable());
      const ok = await readableSections(subjects, { app: a, user, subdomain, ...lookups });
      subjects.forEach((s, i) => { if (!ok[i]) closed.add(String(s.id)); });
    }
    return closed;
  };

  // The reply to an edit of a stored row. Whoever could read the row before the edit gets it back as saved, even
  // when the edit itself closed it to them; anyone else gets what a read would answer.
  const editReply = async (router, stored, rows, id, app = null) => {
    const a = app || stored.app;
    const typed = rows.map((r) => ({ ...r, type: r.type || stored.type, app: r.app || a }));   // a reply row with no type would go unjudged
    const reply = (...as) => dataByIdResponse(typed, [id], DATA_ATTRIBUTES, app, ...as);
    if (!a || !stored.type || isSplitType(stored.type)) return reply();
    const user = router.user || null;
    const subdomain = router.subdomain || '';
    try {
      const lookups = await controller.rowLookups(a, app ? null : controller.legacyTable());
      const [could] = await readableRows([authSubject(stored, a)], { app: a, user, subdomain, kind: 'edit reply', ...lookups });
      return await (could ? reply() : reply(user, subdomain));
    } catch (e) {
      // the edit is done: a check that fails here must not report it as failed, so the client is told to read again
      console.error('[dms.data.edit] reply check failed:', e.message);
      return [{ path: ['dms', 'data', ...(app ? [app] : []), 'byId', String(id)], invalidated: true }];
    }
  };

  // The rows a write touches, as stored, for assertDataWrite: a split type resolves its own table
  // (every row in it is that type); anything else is read from the app's main table, never trusting
  // the type the client names.
  const storedRows = async (app, ids, type) => {
    if (type && isSplitType(type)) {
      // judged on its stored data and its server-stamped creator (a rule may ask for either:
      // `user: '<field>'`, `creator: true`); a row not found is judged as before, with neither
      const found = new Map((await controller.getSplitRowsForWrite(app, type, ids)).map(r => [String(r.id), r]));
      return ids.map(id => {
        const r = found.get(String(id));
        return { id, type, data: r ? r.data : null, created_by: r ? r.created_by : null };
      });
    }
    const rows = await controller.getRowsForWrite(ids, app);
    return ids.map(id => rows.find(r => String(r.id) === String(id)) || { id, type: '', data: null, missing: true });
  };

  // Read → judge → write, with the write checking (in its transaction) that the row is still what was
  // judged; when it changed in between, read and judge again (3 tries). `write(stored, expect)`.
  // Split rows are never compared (their edit doesn't depend on the stored data). `legacy` checks
  // nothing, as before. → `{ stored, rows }`: the row as it was judged, and what the write returned.
  const judgedWrite = async (app, id, type, write) => {
    for (let attempt = 0; ; attempt++) {
      const [stored] = await storedRows(app, [id], type);
      const expect = (type && isSplitType(type)) ? null
        : stored.missing ? { missing: true } : { type: stored.type, dataText: stored.data_text };
      try {
        return { stored, rows: await write(stored, expect) };
      } catch (e) {
        if (e.code !== 'DMS_STALE_ROW' || attempt >= 2) throw e;
      }
    }
  };

  return [
    {
      // What this server supports that a client must not assume of an older one: `{ [feature]: true }`.
      // A server without the route answers an empty atom, so a client reads every flag as absent.
      // `reach`: `reach: { inherit, override }` in a row's grants is enforced (routes/auth, auth-reach.md);
      // a client offers the switches only when this says so, since an older server ignores them (fails open).
      route: "dms.capabilities",
      get: function() {
        return [{ path: ["dms", "capabilities"], value: $atom(SERVER_CAPABILITIES) }];
      },
    },
    {
      route: "dms.format[{keys:appKeys}]['app','type','attributes']",
      get: function(pathSet) {
        const [, , keys] = pathSet;
        return controller.getFormat(keys).then((rows) => {
          const response = [];
          keys.forEach((key) => {
            // `<site>+<format app>+<format type>`: the site, then the format's own key (routes/auth/formats.js)
            const app = key.slice(0, key.indexOf('+')), type = key.slice(key.indexOf('+') + 1),
              row = rows.reduce(
                (a, c) => (c.app == app && c.type === type ? c : a),
                {}
              );
            FORMAT_ATTRIUBTES.forEach((att) => {
              const value = row[att] ?? null;
              response.push({
                path: ["dms", "format", key, att],
                value: att === "attributes" ? $atom(value) : value,
              });
            });
          });
          return response;
        });
      },
    },
    {
      route: "dms.data[{keys:appKeys}].length",
      get: async function(pathSet) {
        const [, , keys] = pathSet;
        const user = this.user;
        const subdomain = this.subdomain;
        const rows = await controller.dataLength(keys);
        const response = [];
        for (const key of keys) {
          const [app, type] = key.split('+');
          if (await listingBlockedFor(controller, { app, type, user, subdomain })) {
            response.push({ path: ["dms", "data", key, "length"], value: 0 });
            continue;
          }
          response.push({
            path: ["dms", "data", key, "length"],
            value: rows.reduce((a, c) => (c.key === key ? c.length : a), 0),
          });
        }
        return response;
      },
    },
    {
      // The source a dataset name routes to in an app (controller.getSourceIdBySlug), or null.
      route: "dms.sourceIdBySlug[{keys:apps}][{keys:slugs}]",
      get: async function(pathSet) {
        const [, , apps, slugs] = pathSet;
        const response = [];
        for (const app of apps) {
          for (const slug of slugs) {
            const id = await controller.getSourceIdBySlug(app, slug);
            response.push({ path: ["dms", "sourceIdBySlug", app, slug], value: id ? +id : null });
          }
        }
        return response;
      },
    },
    {
      route: "dms.data[{keys:appKeys}].searchOne[{keys:searchkeys}]",
      get: function(pathSet) {
        const [, , keys,,searchkeys] = pathSet;
        return controller.dataSearch(keys,searchkeys)
          .then((rows) => {
            const response = []
            keys.map((key) => {
              const [app] = key.split('+');
              searchkeys.map((searchkey) => {
                const [{rows:[id = null]}] = rows.filter(d => d.key === `${key}|${searchkey}`)
                response.push({
                  path: ["dms", "data", key, "searchOne", searchkey],
                  value:  id ? $ref(["dms", "data", app, "byId", String(id)]) : null
                })
              })
            });
            return response
          });
      },
    },
    {
      route: "dms.data[{keys:appKeys}].byIndex[{integers:indices}]",
      get: async function(pathSet) {
        const [, , keys, , indices] = pathSet;
        const user = this.user;
        const subdomain = this.subdomain;
        const rows = await controller.dataByIndex(keys, indices);
        const response = [];
        for (const key of keys) {
          const [app, type] = key.split('+');
          if (await listingBlockedFor(controller, { app, type, user, subdomain })) {
            indices.forEach((i) => {
              response.push({ path: ["dms", "data", key, "byIndex", i], value: null });
            });
            continue;
          }
          const reduced = rows.reduce((a, c) => (c.key == key ? c.rows : a), []);
          indices.forEach((i) => {
            const id = reduced.reduce((a, c) => (c.i == i ? c.id : a), null);
            response.push({
              path: ["dms", "data", key, "byIndex", i],
              value: id ? $ref(["dms", "data", app, "byId", String(id)]) : null,
            });
          });
        }
        return response;
      },
    },
    {
      route: "dms.data[{keys:appKeys}].options[{keys:options}].length",
      get: async function(pathSet) {
        const [, , keys, , options] = pathSet;
        const user = this.user;
        const subdomain = this.subdomain;
        const response = [];

        for (const option of options) {
          const rows = await controller.filteredDataLength(keys, option);
          for (const key of keys) {
            const [app, type] = key.split('+');
            if (await listingBlockedFor(controller, { app, type, user, subdomain })) {
              response.push({ path: ["dms", "data", key, "options", option, "length"], value: 0 });
              continue;
            }
            const reduced = rows.reduce((a, c) => (c.key === key ? c.length : a), 0);
            response.push({
              path: ["dms", "data", key, "options", option, "length"],
              value: reduced || 0,
            });
          }
        }

        return response;
      },
    },
    {
      route: "dms.data[{keys:appKeys}].opts[{keys:options}].byIndex[{integers:indices}]",
      get: async function(pathSet) {
        try{
          const [, , keys, , options, , indices ] = pathSet;
          const user = this.user;
          const subdomain = this.subdomain;
          const response = [];

          for (const option of options) {
            const rows = await controller.filteredDataByIndex(keys, indices, option, ['id']);

            for (const key of keys) {
              const [app, type] = key.split('+');
              if (await listingBlockedFor(controller, { app, type, user, subdomain })) {
                indices.forEach((i) => {
                  response.push({ path: ["dms", "data", key, 'opts', option, "byIndex", i], value: null });
                });
                continue;
              }
              const reduced = rows.reduce((a, c) => (c.key == key ? c.rows : a), []);
              indices.forEach((i) => {
                const row = reduced.find(c => c.i == i) || {};
                response.push({
                  path: ["dms", "data", key, 'opts', option, "byIndex", i],
                  value: row?.id ? $ref(["dms", "data", app, "byId", String(row.id)]) : null,
                });
              });
            }
          }

          return response;
        } catch (err) {
          console.error(err);
          throw err;
        }
      },
    },
    {
      route: "dms.search[{keys:appKeys}][{keys:types}]",
      get: async function(pathSet) {
        try{
          const [, , keys, types] = pathSet;
          const response = [];

          for(const type of types){
            const rows = await controller.getTags(keys, type)

            keys.forEach((key) => {
              const reduced = rows.reduce(
                  (a, c) => (c.key == key ? c.rows : a),
                  []
              );

              response.push({
                path: ["dms", "search", key, type],
                value: $atom(reduced || [])
              });

            });
          }

          return response;
        } catch (err) {
          console.error(err);
          throw err;
        }
      },
    },
    {
      route: "dms.search[{keys:appKeys}][{keys:searchTypes}][{keys:tags}]",
      get: async function(pathSet) {
        try{
          const [, , keys, searchTypes, tags] = pathSet;
          const response = [];
          for(const searchType of searchTypes){
            for(const tag of tags){
              const rows = await controller.searchByTag(keys, tag, searchType)

              keys.forEach((key) => {
                const reduced = rows.reduce(
                    (a, c) => (c.key == key ? c.rows : a),
                    []
                );

                response.push({
                  path: ["dms", "search", key, searchType, tag],
                  value: $atom(reduced || [])
                });

              });
            }
          }

          return response;
        } catch (err) {
          console.error(err);
          throw err;
        }
      },
    },
    {
      route: "dms.data[{keys:appKeys}].sections",
      get: async function(pathSet) {
        try{
          const [, , keys] = pathSet;
          const response = [];

          const rows = await controller.getSections(keys);

          keys.forEach((key) => {
            const reduced = rows.reduce(
                (a, c) => (c.key == key ? c.rows : a),
                []
            );

            response.push({
              path: ["dms", "data", key, "sections"],
              value: $atom(reduced || [])
            });

          });

          return response;
        } catch (err) {
          console.error(err);
          throw err;
        }
      },
    },
    {
      // Legacy byId route — queries data_items (no app context)
      route: `dms.data.byId[{keys:ids}][{keys:attributes}]`,
      get: async function(pathSet) {
        const [, , , ids, atts] = pathSet;
        const user = this.user;
        const subdomain = this.subdomain;
        // The auth check keys off row.type and the auth keys of data — always fetch them. A `data`-only
        // request otherwise skips the check and leaks restricted rows.
        const rows = await controller.getDataById(ids, readAtts(atts));
        return await dataByIdResponse(rows, ids, atts, null, user, subdomain);
      },
    },
    {
      // App-namespaced byId route — resolves per-app table when in per-app mode
      route: `dms.data[{keys:apps}].byId[{keys:ids}][{keys:attributes}]`,
      get: async function(pathSet) {
        const [, , apps, , ids, atts] = pathSet;
        const user = this.user;
        const subdomain = this.subdomain;
        // The auth check keys off row.type and the auth keys of data — always fetch them. A `data`-only
        // request otherwise skips the check and leaks restricted rows.
        const fetchAtts = readAtts(atts);
        const results = await Promise.all(
          apps.map(app =>
            controller.getDataById(ids.filter(i => i !== 'no-access'), fetchAtts, app)
              .then(rows => dataByIdResponse(rows, ids.filter(i => i !== 'no-access'), atts, app, user, subdomain))
          )
        );
        return [].concat(...results);
      },
    },
    {
      route: "dms.data.edit",
      call: async function(callPath, args) {
        if (args.length >= 3) {
          // New format: [app, id, data] or [app, id, data, type] or [app, id, data, type, { base }]
          // When type is provided, the controller resolves the split table for dataset rows.
          const [app, id, rawData, type, opts] = args;
          // `parent_id` is not a client's to edit (routes/dms/parentId.js): out before the guard judges the patch
          const data = controller.withoutParentId(rawData);
          const { stored: before, rows } = await judgedWrite(app, id, type, async (stored, expect) => {
            // only what the guard judged is written (the selected implementation's planEdit); nothing changed → no write
            const judged = await assertDataWrite(this, 'edit', app, stored, data, { skipNoChange: true });
            // the stale-write guard (routes/sync/rowTag.js): a caller that names the version it edited is refused
            // when the row has changed since. Optional here; /sync/push is where queued, replayable edits arrive.
            if (opts && opts.base != null && opts.base !== rowTag(stored.data)) {
              throw Object.assign(new Error(`stale: row ${id} was changed since this edit was made; it was not saved`), { status: 409, code: 'DMS_STALE_BASE' });
            }
            if (judged === NO_CHANGE) return controller.getDataById([id], DATA_ATTRIBUTES, app);
            // the row kind's own check of the data, if it registered one (write-checks.js)
            const toWrite = await checkWrite('edit', { app, type: stored.type, data: judged, stored: stored.data });
            return controller.setDataById(id, toWrite, this.user, app, type || null, this.reqMeta, { changeHistory: true, expect });
          });
          return await editReply(this, before, rows, id, app);
        }
        // Legacy format: [id, data]
        const [id, rawData] = args;
        const data = controller.withoutParentId(rawData);
        const { stored: before, rows } = await judgedWrite(null, id, null, async (stored, expect) => {
          const judged = await assertDataWrite(this, 'edit', stored.app, stored, data, { skipNoChange: true });
          if (judged === NO_CHANGE) return controller.getDataById([id], DATA_ATTRIBUTES);
          const toWrite = await checkWrite('edit', { app: stored.app, type: stored.type, data: judged, stored: stored.data });
          return controller.setDataById(id, toWrite, this.user, null, null, this.reqMeta, { expect });
        });
        return await editReply(this, before, rows, id);
      },
    },
    {
      route: "dms.data.massedit",
      call: async function(callPath, args) {
        // the 5th argument (a user id) is ignored: updated_by is the token's user
        const [app, type, column, maps] = args;
        console.log('massedit', app, type, column, JSON.stringify(maps, null, 3))
        // every row of `type`: judged as one edit of that type
        await assertDataWrite(this, 'edit', app, { id: null, type, data: null }, { [column]: null });
        checkMassEdit(type, column);
        // a mass edit cannot be judged row by row: it may not hand out a verb only its holders give (grants.js)
        if (GRANT_KEYS.includes(column) && EXPLICIT_VERBS.some(v => JSON.stringify(maps || '').includes(`"${v}"`))) {
          throw new Error(`Not authorized: ${column} with ${EXPLICIT_VERBS.join(', ')} can't be mass-edited`);
        }
        const changed = await controller.setMassData(app, type, column, maps, this.user?.id ?? null);
        // the changed rows go back with their contents only to someone who may read them
        const main = isSplitType(type) ? [] : (changed || []).flat().filter((r) => r && r.type);
        if (main.length) {
          const ok = await readableRows(main.map((r) => authSubject(r, app)),
            { app, user: this.user || null, subdomain: this.subdomain || '', kind: 'edit reply', ...await controller.rowLookups(app) });
          main.forEach((r, i) => { if (!ok[i]) delete r.data; });
        }
        return [{
          path: ['dms', 'data', 'massedit'],
          value: $atom(changed)
        }];
      },
    },
    {
      route: "dms.type.edit",
      call: async function(callPath, args) {
        if (args.length >= 3) {
          // New format: [app, id, type]
          const [app, id, type] = args;
          const { stored: before, rows } = await judgedWrite(app, id, null, async (stored, expect) => {
            // a move: out of the old type (as a delete), into the new one (as a create)
            await assertDataWrite(this, 'delete', app, stored, null);
            await assertDataWrite(this, 'create', app, { id, type, data: stored.data }, null);
            return controller.setTypeById(id, type, this.user, app, this.reqMeta, { expect });
          });
          return await editReply(this, before, rows, id, app);
        }
        // Legacy format: [id, type]
        const [id, type] = args;
        const { stored: before, rows } = await judgedWrite(null, id, null, async (stored, expect) => {
          // a move: out of the old type (as a delete), into the new one (as a create)
          await assertDataWrite(this, 'delete', stored.app, stored, null);
          await assertDataWrite(this, 'create', stored.app, { id, type, data: stored.data }, null);
          return controller.setTypeById(id, type, this.user, null, this.reqMeta, { expect });
        });
        return await editReply(this, before, rows, id);
      },
    },
    {
      route: "dms.data.create",
      call: async function(callPath, args) {
        const [app, type, rawData] = args;
        await assertDataWrite(this, 'create', app, { id: null, type, data: rawData || {} }, null);
        // the row kind's own check of the data, if it registered one (write-checks.js)
        const data = await checkWrite('create', { app, type, data: rawData });
        if (data !== rawData) args = [app, type, data, ...args.slice(3)];
        const t0 = Date.now();
        console.log('[dms.data.create] START app=%s type=%s user=%s t=%d', app, type, this.user?.id || 'anon', t0);
        try {
          const rows = await controller.createData(args, this.user, this.reqMeta, { changeHistory: true });
          console.log('[dms.data.create] OK rows=%d id=%s elapsed=%dms', rows.length, rows[0]?.id, Date.now() - t0);
          const ids = rows.map(({ id }) => String(id));
          return [
            // Return at both paths so old and new clients can find the data
            ...await dataByIdResponse(rows, ids, DATA_ATTRIBUTES),
            ...await dataByIdResponse(rows, ids, DATA_ATTRIBUTES, app),
            { path: ["dms", "data", `${app}+${type}`], invalidated: true },
          ];
        } catch (e) {
          console.error('[dms.data.create] ERROR:', e);
          throw e;
        }
      },
    },
    {
      route: "dms.data.delete",
      call: async function(callPath, args) {
        // signed out is refused here too: with no stored row to judge, nothing below would refuse
        requireFalcorUser(this);
        const [app, type, ...ids] = args;
        for (const row of await storedRows(app, ids, type)) {
          await assertDataWrite(this, 'delete', app, row, null);
        }
        return controller.deleteData(app, type, ids, this.user, this.reqMeta, { changeHistory: true }).then((rows) => [
          // Invalidate both old and new paths
          ...ids.flatMap((id) => ([
            { path: ["dms", "data", "byId", id], invalidated: true },
            { path: ["dms", "data", app, "byId", id], invalidated: true },
          ])),
          { path: ["dms", "data", `${app}+${type}`], invalidated: true },
        ]);
      },
    },
  ];
}


module.exports = createRoutes(controller);
module.exports.createRoutes = createRoutes;
// The controller instance every Falcor route is actually served from. It is NOT the module
// default export of dms.controller.js — that one is a separate instance created at import
// time and never serves a request. `index.js` wires the sync WebSocket's notifyChange onto
// THIS object; setting it on the default instance leaves `_notifyChange` null here, so every
// Falcor write appends its change_log row and broadcasts nothing (found 2026-09-25 testing
// Bug 20, fixed 2026-10-21 — falcor-writes-not-broadcast.md).
module.exports.controller = controller;
