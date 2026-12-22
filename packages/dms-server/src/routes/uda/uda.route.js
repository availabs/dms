const { atom: $atom, ref: $ref } = require("falcor-json-graph");
const {
  getResponseColumnName,

  getSourcesLength,
  getSourceIdsByIndex,
  getSourceById,
  updateSource,
  setAuthoritativeView,
  clearAuthoritativeView,
  setIndexColumn,
  setPrimaryKeyColumn,
  getSourcePrimaryKeyInfo,

  getViewLengthBySourceId,
  getViewsByIndexBySourceId,
  getViewById,
  updateView,
  getViewBySrcCategories,
  createSourceView,
  getViewLineageById,
  getSourceLineageById,

  simpleFilterLength,
  simpleFilter,
  dataById,
  clearViewData,
  createExternalRow,
  updateExternalRow,
  deleteExternalRow,
  setRowOwnership
} = require("./uda.controller");
const { authorizeExternalRowWrite } = require('./rowWriteAuth');
const { listSourceRules, setSourceRule, backfillSourceRule } = require("../../dama/rules");
const { listSourceIndexes, createSourceIndex, dropSourceIndex } = require("./source_indexes");
const { assertCan, canRead, readableSources, sourceOfView, authMode } = require('../auth');
const { redactSourceRow } = require('./sourceRedaction');

// ---- Reads (DMS_AUTH_MODE): a refused read answers null, never an error, so a page section or list
// renders empty instead of failing the whole batch. `app`: the site the request comes from (a named
// datasets pattern's, else `dms_app`), which locates an external env's row; it lends no grants.
const reader = (router) => ({ user: router.user, subdomain: router.subdomain || '', app: router.requestApp || null });
const canReadSource = (router, env, sourceId, kind) => canRead({ env, sourceId, kind, ...reader(router) });
const canReadView = (router, env, viewId, kind) => canRead({ env, viewId, kind, ...reader(router) });

// The env's catalog as this reader sees it, in order: under `enforce` only readable sources (so length and
// byIndex agree); otherwise null (the routes keep their own queries). Under `log` it still runs, to log.
async function readableCatalog(router, env, opts = {}) {
  const mode = authMode();
  const len = +(await getSourcesLength(env, opts)) || 0;
  const all = len ? await getSourceIdsByIndex(env, { from: 0, to: len - 1 }, opts) : [];
  const readable = await readableSources({ env, sourceIds: all.filter(id => id != null), kind: 'list', ...reader(router) });
  return mode === 'enforce' ? readable : null;
}

// A source write needs `update-source`, plus `edit-source-permissions` when it carries
// auth_permissions (decided per key; DMS keys are trimmed before they're written, so compare trimmed).
async function assertSourceWrite(router, env, sourceId, updates) {
  const keys = Object.keys(updates || {}).map(k => k.trim());
  if (keys.some(k => k !== 'auth_permissions')) {
    await assertCan(router, { env, source: sourceId, verb: 'update-source' });
  }
  if (keys.includes('auth_permissions')) {
    await assertCan(router, { env, source: sourceId, verb: 'edit-source-permissions' });
  }
}

// A source write. On a pgEnv source `auth_permissions` is the pgEnv's own column, like every other key:
// one set of grants for every app that uses the pgEnv (dama/pgEnv.js).
const writeSource = (router, env, sourceId, updates) => updateSource(env, sourceId, updates);

// A view write needs `update-source` on the view's source.
async function assertViewWrite(router, env, viewId) {
  await assertCan(router, { env, view: viewId, verb: 'update-source' });
}

// A source rule change needs `update-source`. The Rules page shows the refusal as is, so it reads as a sentence.
async function assertRuleWrite(router, env, sourceId) {
  try {
    await assertCan(router, { env, source: sourceId, verb: 'update-source' });
  } catch (err) {
    if (/^Not authorized/.test(err.message)) {
      throw new Error(`You don't have permission to change this source (update-source on source ${sourceId}).`);
    }
    throw err;
  }
}

// Creating or dropping an index needs `update-source`, always enforced (see sources.createIndex).
async function assertIndexWrite(router, env, sourceId) {
  try {
    await assertCan(router, { env, source: sourceId, verb: 'update-source', mode: 'enforce' });
  } catch (err) {
    if (/^Not authorized/.test(err.message)) {
      throw new Error(`You don't have permission to change this source's indexes (update-source on source ${sourceId}).`);
    }
    throw err;
  }
}

// ---- Values in a `set`. The router delivers a value to a set route only when it is a primitive or carries a
// `$type`: it walks into anything else as a branch, and since the path ends there, a plain object or array arrives
// as `{}` whatever it held (falcor-router jsongMerge). Writing that would empty the attribute and report success, so:
//   - JSON text, a number, a boolean or null is written as is
//   - `{ $type: 'atom', value }` writes `value`, stored as its JSON text would be
//   - anything else is refused before the route writes anything
// `metadata` is replaced whole, so send all of it. '{}' (or an atom holding {}) still clears it on purpose.
// sources.update / views.update take plain objects: a call's arguments don't go through that merge.

// Postgres array columns: the driver needs a real array here, and JSON text everywhere else.
const ARRAY_COLUMNS = ['category', 'source_dependencies', 'view_dependencies'];

function setValue(path, attribute, sent) {
  if (sent === null || typeof sent !== 'object') return sent;
  if (sent.$type !== 'atom' || sent.value === undefined) {
    throw new Error(`Nothing was saved: ${path}.${attribute} arrived with no usable value. A plain object or array can't be `
      + `sent through set. Send JSON.stringify(value), or { $type: 'atom', value }. To clear it, send '{}' or null.`);
  }
  const { value } = sent;
  if (value === null || typeof value !== 'object') return value;
  return Array.isArray(value) && ARRAY_COLUMNS.includes(attribute.trim()) ? value : JSON.stringify(value);
}

// The updates a set route was given, as { env: { id: { attribute: value } } }, every value checked.
const setUpdates = (jsonGraph, kind) => Object.fromEntries(Object.entries(jsonGraph.uda).map(([env, node]) => [
  env,
  Object.fromEntries(Object.entries(node[kind].byId).map(([id, attributes]) => [
    id,
    Object.fromEntries(Object.entries(attributes).map(([attribute, sent]) =>
      [attribute, setValue(`uda[${env}].${kind}.byId[${id}]`, attribute, sent)])),
  ])),
]));

// Echo every column of a written row at `basePath`.
const rowPathValues = (basePath, row) => Object.keys(row).map(key => ({
  path: [...basePath, key],
  value: row[key] !== null && typeof row[key] === "object" ? $atom(row[key]) : row[key],
}));

// ================================================= UDA Source Routes =================================================

module.exports = [

  // --------------------------------- sources.length ---------------------------------
  {
    route: `uda[{keys:envs}].sources.length`,
    get: async function(pathSet) {
      try {
        const { envs } = pathSet;
        const result = [];

        for (const env of envs) {
          const catalog = await readableCatalog(this, env);
          const numRows = catalog ? catalog.length : await getSourcesLength(env);
          result.push({
            path: ["uda", env, "sources", "length"],
            value: +numRows,
          });
        }
        return result;
      } catch (err) {
        console.error(err);
        throw err;
      }
    },
  },

  // --------------------------------- sources.byIndex ---------------------------------
  {
    route: `uda[{keys:envs}].sources.byIndex[{integers:indices}]`,
    get: async function(pathSet) {
      try {
        const { envs, indices } = pathSet;
        const result = [];

        for (const env of envs) {
          const catalog = authMode() === 'enforce' ? await readableCatalog(this, env) : null;
          const idsByIdx = catalog
            ? indices.map(i => catalog[i])
            : await getSourceIdsByIndex(env, { from: indices[0], to: indices[indices.length - 1] });

          indices.forEach((srcIdx, ii) => {
            const id = idsByIdx[ii];
            result.push({
              path: ["uda", env, "sources", "byIndex", srcIdx],
              value: $ref(["uda", env, "sources", "byId", id]),
            });
          });
        }
        return result;
      } catch (err) {
        console.error(err);
        throw err;
      }
    },
  },

  // --------------------------------- sourcesAll.length ---------------------------------
  // `sources` hides the env's `settings.hidden_source_types` (default
  // `file_upload`); `sourcesAll` is the same enumeration with nothing hidden,
  // for admin surfaces that ask for everything on purpose. Falcor routes are
  // static path patterns, so "include hidden" has to be a path segment rather
  // than an argument. Both collections resolve to the same `sources.byId`
  // rows, so nothing about attribute fetching changes.
  {
    route: `uda[{keys:envs}].sourcesAll.length`,
    get: async function(pathSet) {
      try {
        const { envs } = pathSet;
        const result = [];

        for (const env of envs) {
          const catalog = await readableCatalog(this, env, { includeHidden: true });
          const numRows = catalog ? catalog.length : await getSourcesLength(env, { includeHidden: true });
          result.push({
            path: ["uda", env, "sourcesAll", "length"],
            value: +numRows,
          });
        }
        return result;
      } catch (err) {
        console.error(err);
        throw err;
      }
    },
  },

  // --------------------------------- sourcesAll.byIndex ---------------------------------
  {
    route: `uda[{keys:envs}].sourcesAll.byIndex[{integers:indices}]`,
    get: async function(pathSet) {
      try {
        const { envs, indices } = pathSet;
        const result = [];

        for (const env of envs) {
          const catalog = authMode() === 'enforce' ? await readableCatalog(this, env, { includeHidden: true }) : null;
          const idsByIdx = catalog
            ? indices.map(i => catalog[i])
            : await getSourceIdsByIndex(
              env,
              { from: indices[0], to: indices[indices.length - 1] },
              { includeHidden: true }
            );

          indices.forEach((srcIdx, ii) => {
            const id = idsByIdx[ii];
            result.push({
              path: ["uda", env, "sourcesAll", "byIndex", srcIdx],
              value: $ref(["uda", env, "sources", "byId", id]),
            });
          });
        }
        return result;
      } catch (err) {
        console.error(err);
        throw err;
      }
    },
  },

  // --------------------------------- sources.byId ---------------------------------
  {
    route: `uda[{keys:envs}].sources.byId[{integers:ids}][{keys:attributes}]`,
    get: async function(pathSet) {
      try {
        const { envs, ids, attributes } = pathSet;
        const result = [];

        for (const env of envs) {
          const rows = await getSourceById(env, ids, attributes);
          for (const id of ids) {
            const readable = await canReadSource(this, env, id, 'source');
            const source = readable
              ? await redactSourceRow({ env, sourceId: id, row: { ...(rows.find(r => +r.id === +id) || {}) }, ...reader(this) })
              : {};

            for (const attribute of attributes) {
              const value = readable ? source[attribute] : null;
              result.push({
                path: ["uda", env, "sources", "byId", id, attribute],
                value: typeof value === 'object' ? $atom(value) : value,
              });
            }
          }
        }
        return result;
      } catch (err) {
        console.error(err);
        throw err;
      }
    },
    set: async function(jsonGraph) {
      try {
        const updates = setUpdates(jsonGraph, 'sources');
        const result = [];

        for (const pgEnv of Object.keys(updates)) {
          const sourcesById = updates[pgEnv];
          const ids = Object.keys(sourcesById);

          for (const sourceId of ids) {
            // A set can't name a datasets pattern, so an external source's pattern grants don't
            // count here; the client writes through the sources.update call, which can.
            await assertSourceWrite(this, pgEnv, sourceId, sourcesById[sourceId]);

            const rows = await writeSource(this, pgEnv, sourceId, sourcesById[sourceId]);
            const row = rows.find(r => +r.source_id === +sourceId || +r.id === +sourceId);

            if (!row) {
              result.push({
                path: ["uda", pgEnv, "sources", "byId", sourceId],
                value: $atom(null),
              });
            } else {
              for (const key in row) {
                result.push({
                  path: ["uda", pgEnv, "sources", "byId", sourceId, key],
                  value: typeof row[key] === "object" ? $atom(row[key]) : row[key],
                });
              }
            }
          }
        }
        return result;
      } catch (err) {
        console.error(err);
        throw err;
      }
    },
  },

  // --------------------------------- sources.byId.pkeyInfo ---------------------------------
  // Reports { hasPkey, pkeyColumn, isDetectedExisting } for a source's underlying table(s).
  {
    route: `uda[{keys:envs}].sources.byId[{integers:ids}].pkeyInfo`,
    get: async function(pathSet) {
      try {
        const { envs, ids } = pathSet;
        const result = [];

        for (const env of envs) {
          for (const id of ids) {
            const info = await canReadSource(this, env, id, 'source') ? await getSourcePrimaryKeyInfo(env, id) : null;
            result.push({
              path: ["uda", env, "sources", "byId", id, "pkeyInfo"],
              value: $atom(info),
            });
          }
        }
        return result;
      } catch (err) {
        console.error(err);
        throw err;
      }
    },
  },

  // --------------------------------- sources.byId.rulesInfo ---------------------------------
  // The source's rules (dama/rules, datasets-source-rules.md): { supported, available, attached
  // (+ per-table status read from the catalog), tables, latest (the newest table's columns and
  // geometry columns, for the Rules page's pickers) }. Fetch it in its own request: an older
  // server reads `rulesInfo` as a column and fails the batch.
  {
    route: `uda[{keys:envs}].sources.byId[{integers:ids}].rulesInfo`,
    get: async function(pathSet) {
      try {
        const { envs, ids } = pathSet;
        const result = [];
        for (const env of envs) {
          for (const id of ids) {
            const info = await canReadSource(this, env, id, 'source') ? await listSourceRules(env, id) : null;
            result.push({ path: ["uda", env, "sources", "byId", id, "rulesInfo"], value: $atom(info) });
          }
        }
        return result;
      } catch (err) {
        console.error('[uda] sources.byId.rulesInfo error:', err.message);
        throw err;
      }
    },
  },

  // --------------------------------- sources.byId.indexesInfo ---------------------------------
  // The source's indexes (source_indexes.js, setindex-composite-covering-indexes.md): the ones DMS
  // manages with their state per table (ready / building / failed / missing / dropping), and the ones
  // made outside DMS. Fetch it in its own request: an older server reads it as a column and fails the batch.
  {
    route: `uda[{keys:envs}].sources.byId[{integers:ids}].indexesInfo`,
    get: async function(pathSet) {
      try {
        const { envs, ids } = pathSet;
        const result = [];
        for (const env of envs) {
          for (const id of ids) {
            const info = await canReadSource(this, env, id, 'source') ? await listSourceIndexes(env, id) : null;
            result.push({ path: ["uda", env, "sources", "byId", id, "indexesInfo"], value: $atom(info) });
          }
        }
        return result;
      } catch (err) {
        console.error('[uda] sources.byId.indexesInfo error:', err.message);
        throw err;
      }
    },
  },

  // --------------------------------- sources.byId.lineage ---------------------------------
  // Derived roll-up of the source's views' lineage (dama/lineage.js#getSourceLineage): per view its
  // input sources, producer and whether its inputs changed; plus the unions. Never stored. Clients
  // fetch it in its own request: an older server reads `lineage` as a column and fails the batch.
  {
    route: `uda[{keys:envs}].sources.byId[{integers:ids}].lineage`,
    get: async function(pathSet) {
      try {
        const { envs, ids } = pathSet;
        const result = [];
        for (const env of envs) {
          const lineage = await getSourceLineageById(env, ids);
          for (const id of ids) {
            const readable = await canReadSource(this, env, id, 'source');
            result.push({ path: ["uda", env, "sources", "byId", id, "lineage"], value: $atom(readable ? lineage.get(+id) ?? null : null) });
          }
        }
        return result;
      } catch (err) {
        console.error(err);
        throw err;
      }
    },
  },

  // --------------------------------- sources.byId.views.length ---------------------------------
  {
    route: `uda[{keys:envs}].sources.byId[{integers:ids}].views.length`,
    get: async function(pathSet) {
      try {
        const { envs, ids } = pathSet;
        const result = [];

        for (const env of envs) {
          const rows = await getViewLengthBySourceId(env, ids);

          for (const id of ids) {
            const length = await canReadSource(this, env, id, 'source') ? rows.find(r => +r.id === +id)?.num_views || 0 : 0;
            result.push({
              path: ["uda", env, "sources", "byId", id, "views", "length"],
              value: length,
            });
          }
        }
        return result;
      } catch (err) {
        console.error(err);
        throw err;
      }
    },
  },

  // --------------------------------- sources.byId.views.byIndex ---------------------------------
  {
    route: `uda[{keys:envs}].sources.byId[{integers:ids}].views.byIndex[{integers:indices}]`,
    get: async function(pathSet) {
      try {
        const { envs, ids, indices } = pathSet;
        const result = [];

        for (const env of envs) {
          const rows = await getViewsByIndexBySourceId(env, ids, { from: indices[0], to: indices[indices.length - 1] });

          for (const id of ids) {
            const views = await canReadSource(this, env, id, 'source') ? rows.find(r => +r.id === +id)?.views || [] : [];
            indices.forEach((idx, ii) => {
              result.push({
                path: ["uda", env, "sources", "byId", id, "views", "byIndex", idx],
                value: $ref(["uda", env, "views", "byId", views?.[ii]]),
              });
            });
          }
        }
        return result;
      } catch (err) {
        console.error(err);
        throw err;
      }
    },
  },

  // ================================================= UDA View Routes ==================================================

  // --------------------------------- views.byId ---------------------------------
  {
    route: `uda[{keys:envs}].views.byId[{integers:ids}][{keys:attributes}]`,
    get: async function(pathSet) {
      try {
        const { envs, ids, attributes } = pathSet;
        const result = [];

        for (const env of envs) {
          const rows = await getViewById(env, ids, attributes);

          for (const id of ids) {
            const readable = await canReadView(this, env, id, 'view');
            const view = readable ? rows.find(r => +r.id === +id) || {} : {};

            for (const attribute of attributes) {
              const value = readable ? view[attribute] : null;
              result.push({
                path: ["uda", env, "views", "byId", id, attribute],
                value: typeof value === 'object' ? $atom(value) : value,
              });
            }
          }
        }
        return result;
      } catch (err) {
        console.error(err);
        throw err;
      }
    },
    set: async function(jsonGraph) {
      try {
        const updates = setUpdates(jsonGraph, 'views');
        const result = [];

        for (const pgEnv of Object.keys(updates)) {
          const viewsById = updates[pgEnv];
          const ids = Object.keys(viewsById);

          for (const viewId of ids) {
            await assertViewWrite(this, pgEnv, viewId);
            const rows = await updateView(pgEnv, viewId, viewsById[viewId]);
            const row = rows.find(r => +r.view_id === +viewId || +r.id === +viewId);

            if (!row) {
              result.push({
                path: ["uda", pgEnv, "views", "byId", viewId],
                value: $atom(null),
              });
            } else {
              for (const key in row) {
                result.push({
                  path: ["uda", pgEnv, "views", "byId", viewId, key],
                  value: typeof row[key] === "object" ? $atom(row[key]) : row[key],
                });
              }
            }
          }
        }
        return result;
      } catch (err) {
        console.error(err);
        throw err;
      }
    },
  },
  // --------------------------------- views.byId.lineage ---------------------------------
  // What the view was built from (`view_dependencies`), the run view that produced it
  // (`metadata.produced_by`) and, for a run view, the views it produced. Derived, read-only; null
  // for an unknown view. Fetched in its own request (see sources.byId.lineage).
  {
    route: `uda[{keys:envs}].views.byId[{integers:ids}].lineage`,
    get: async function(pathSet) {
      try {
        const { envs, ids } = pathSet;
        const result = [];
        for (const env of envs) {
          const lineage = await getViewLineageById(env, ids);
          for (const id of ids) {
            const readable = await canReadView(this, env, id, 'view');
            result.push({ path: ["uda", env, "views", "byId", id, "lineage"], value: $atom(readable ? lineage.get(+id) ?? null : null) });
          }
        }
        return result;
      } catch (err) {
        console.error(err);
        throw err;
      }
    },
  },
    // view.bySourceCategory
    // only for external sources
  {
    route: `uda[{keys:pgEnvs}].views.bySourceCategory[{keys:categories}]`,
    get: async function(pathSet) {
      try {
        const { pgEnvs, categories } = pathSet;
        const result = [];

        for (const pgEnv of pgEnvs) {
          for (const category of categories) {
            const all = await getViewBySrcCategories(pgEnv, category);
            const rows = [];
            for (const r of all || []) {
              if (r.source_id == null || await canReadSource(this, pgEnv, r.source_id, 'list')) rows.push(r);
            }
            result.push({
              path: ["uda", pgEnv, "views", "bySourceCategory", category],
              value: $atom(rows),
            });
          }
        }

        return result;
      } catch (err) {
        console.error(err);
        throw err;
      }
    },
  },
  // ============================================= UDA Data Query Routes =============================================

  // --------------------------------- options.length ---------------------------------
  {
    route: `uda[{keys:envs}].viewsById[{keys:viewIds}].options[{keys:options}].length`,
    get: async function(pathSet) {
      try {
        const { envs, viewIds, options } = pathSet;
        const result = [];

        for (const env of envs) {
          for (const viewId of viewIds) {
            for (const option of options) {
              const numRows = await canReadView(this, env, viewId, 'data') ? await simpleFilterLength(env, viewId, option, reader(this)) : 0;

              result.push({
                path: ["uda", env, "viewsById", viewId, "options", option, "length"],
                value: +numRows,
              });
            }
          }
        }
        return result;
      } catch (err) {
        console.error(err);
        throw err;
      }
    },
  },

  // --------------------------------- options.dataByIndex ---------------------------------
  {
    route: `uda[{keys:envs}].viewsById[{keys:viewIds}].options[{keys:options}].dataByIndex[{integers:indices}][{keys:attributes}]`,
    get: async function(pathSet) {
      try {
        const { envs, viewIds, options, indices, attributes } = pathSet;
        const result = [];

        for (const env of envs) {
          for (const viewId of viewIds) {
            for (const option of options) {
              const rows = await canReadView(this, env, viewId, 'data')
                ? await simpleFilter(env, viewId, option, attributes, { from: indices[0], to: indices[indices.length - 1] }, reader(this))
                : [];

              indices.forEach((i, ii) => {
                attributes.forEach(attribute => {
                  const modifiedName = getResponseColumnName(attribute);
                  const value = rows?.[ii]?.[modifiedName];

                  result.push({
                    path: ["uda", env, "viewsById", viewId, "options", option, "dataByIndex", i, attribute],
                    value: typeof value === 'object' ? $atom(value) : value,
                  });
                });
              });
            }
          }
        }
        return result;
      } catch (err) {
        console.error(err);
        throw err;
      }
    },
  },

  // --------------------------------- options.byIndex (returns $ref to dataById) ---------------------------------
  {
    route: `uda[{keys:envs}].viewsById[{keys:viewIds}].options[{keys:options}].byIndex[{integers:indices}]`,
    get: async function(pathSet) {
      try {
        const { envs, viewIds, options, indices } = pathSet;
        const result = [];

        for (const env of envs) {
          for (const viewId of viewIds) {
            for (const option of options) {
              const rows = await canReadView(this, env, viewId, 'data')
                ? await simpleFilter(env, viewId, option, ['id'], { from: indices[0], to: indices[indices.length - 1] }, reader(this))
                : [];

              indices.forEach((i, ii) => {
                const id = rows?.[ii]?.id;
                if (id) {
                  result.push({
                    path: ["uda", env, "viewsById", viewId, "options", option, "dataByIndex", i],
                    value: $ref(["uda", env, "viewsById", viewId, "dataById", id]),
                  });
                }
              });
            }
          }
        }
        return result;
      } catch (err) {
        console.error(err);
        throw err;
      }
    },
  },

  // --------------------------------- sources.update (call) ---------------------------------
  // Args: [env, sourceId, updates, pattern?]
  // The sources.byId set as a call, so it can name the datasets pattern (`pattern`, { app, id }) whose
  // grants an external source inherits. Same write (updateSource: column whitelist, authority kept)
  // and same gate. Echoes the row's columns at sources.byId, like the set.
  {
    route: `uda.sources.update`,
    call: async function(callPath, args) {
      try {
        const [env, sourceId, updates = {}, pattern] = args;
        await assertSourceWrite(this, env, sourceId, updates);
        const rows = await writeSource(this, env, sourceId, updates);
        const row = rows.find(r => +r.source_id === +sourceId || +r.id === +sourceId);
        return row ? rowPathValues(["uda", env, "sources", "byId", sourceId], row) : [];
      } catch (err) {
        console.error('[uda] sources.update error:', err.message);
        throw err;
      }
    },
  },

  // --------------------------------- views.update (call) ---------------------------------
  // Args: [env, viewId, updates, pattern?]. The views.byId set as a call; see sources.update.
  {
    route: `uda.views.update`,
    call: async function(callPath, args) {
      try {
        const [env, viewId, updates = {}, pattern] = args;
        await assertViewWrite(this, env, viewId);
        const rows = await updateView(env, viewId, updates);
        const row = rows.find(r => +r.view_id === +viewId || +r.id === +viewId);
        return row ? rowPathValues(["uda", env, "views", "byId", viewId], row) : [];
      } catch (err) {
        console.error('[uda] views.update error:', err.message);
        throw err;
      }
    },
  },

  // --------------------------------- sources.setIndex (call) ---------------------------------
  // Args: [env, sourceId, columnName, enable, pattern?]
  // Toggles isIndex on the named column. enable=true builds the column's index, enable=false drops it,
  // on every table behind the source — in the background on Postgres (source_indexes.js); the
  // Indexes page (indexesInfo) shows its state. The flag is only an index, never the feature id.
  // Needs `update-source`. A trailing `pattern` argument is still accepted (old clients send one) and
  // ignored: the env row of the site the request names (`dms_app`) lends to an external source.
  {
    route: `uda.sources.setIndex`,
    call: async function(callPath, args) {
      try {
        const [env, sourceId, columnName, enable = true, pattern] = args;
        await assertCan(this, { env, source: sourceId, verb: 'update-source' });
        await setIndexColumn(env, sourceId, columnName, enable);
        return [
          { path: ["uda", env, "sources", "byId", +sourceId], invalidated: true },
        ];
      } catch (err) {
        console.error('[uda] sources.setIndex error:', err.message);
        throw err;
      }
    },
  },

  // --------------------------------- sources.setPrimaryKey (call) ---------------------------------
  // Args: [env, sourceId, columnName, enable, pattern?]  (gate as setIndex)
  // External (DAMA) sources only. enable=true (default) validates the column (no NULLs, no
  // duplicates) across every physical table backing the source, then runs
  // ALTER TABLE ... ADD CONSTRAINT ... PRIMARY KEY. Throws (no partial DDL) if any table fails
  // validation. enable=false drops whatever the table's real PK constraint actually is and
  // clears isEditable (a source can't stay editable without a resolvable PK).
  {
    route: `uda.sources.setPrimaryKey`,
    call: async function(callPath, args) {
      try {
        const [env, sourceId, columnName, enable = true, pattern] = args;
        await assertCan(this, { env, source: sourceId, verb: 'update-source' });
        await setPrimaryKeyColumn(env, sourceId, columnName, enable);
        return [
          { path: ["uda", env, "sources", "byId", +sourceId], invalidated: true },
          { path: ["uda", env, "sources", "byId", +sourceId, "pkeyInfo"], invalidated: true },
        ];
      } catch (err) {
        console.error('[uda] sources.setPrimaryKey error:', err.message);
        throw err;
      }
    },
  },

  // --------------------------------- sources.createIndex / dropIndex (call) ---------------------------------
  // createIndex args: [env, sourceId, spec, pattern?]   spec: { columns, include?, where?, label? } or
  //                                                    { expression, where?, label? } (source_indexes.js)
  // dropIndex   args: [env, sourceId, key, pattern?]    key: a managed index's key from indexesInfo
  // Validate, record and build (or forget and drop) an index on every table behind the source. The
  // build runs in the background on Postgres; indexesInfo reports its state. Creating a spec that is
  // already managed rebuilds it (a failed build is dropped first).
  //
  // An expression or condition is author-written SQL that runs as DDL, so these are gated on
  // `update-source` under `enforce` whatever DMS_AUTH_MODE says: a site still on `log` can't let a
  // signed-in stranger through here. The outcome comes back as a value at
  // sources.byId[id].indexesCall ({ ok, error }), like setRule: a thrown message reaches the page
  // as "[object Object]" through the falcor HTTP client.
  {
    route: `uda.sources.createIndex`,
    call: async function(callPath, args) {
      const [env, sourceId, spec, pattern] = args;
      const resultPath = ["uda", env, "sources", "byId", +sourceId, "indexesCall"];
      try {
        await assertIndexWrite(this, env, sourceId);
        const info = await createSourceIndex(env, +sourceId, spec, this.user);
        return [
          { path: ["uda", env, "sources", "byId", +sourceId, "indexesInfo"], value: $atom(info) },
          { path: resultPath, value: $atom({ ok: true }) },
          { path: ["uda", env, "sources", "byId", +sourceId, "metadata"], invalidated: true },
        ];
      } catch (err) {
        console.error('[uda] sources.createIndex error:', err.message);
        return [{ path: resultPath, value: $atom({ ok: false, error: err.message }) }];
      }
    },
  },
  {
    route: `uda.sources.dropIndex`,
    call: async function(callPath, args) {
      const [env, sourceId, key, pattern] = args;
      const resultPath = ["uda", env, "sources", "byId", +sourceId, "indexesCall"];
      try {
        await assertIndexWrite(this, env, sourceId);
        const info = await dropSourceIndex(env, +sourceId, key);
        return [
          { path: ["uda", env, "sources", "byId", +sourceId, "indexesInfo"], value: $atom(info) },
          { path: resultPath, value: $atom({ ok: true }) },
          { path: ["uda", env, "sources", "byId", +sourceId, "metadata"], invalidated: true },
        ];
      } catch (err) {
        console.error('[uda] sources.dropIndex error:', err.message);
        return [{ path: resultPath, value: $atom({ ok: false, error: err.message }) }];
      }
    },
  },

  // --------------------------------- sources.setRule (call) ---------------------------------
  // Args: [env, sourceId, { id, params, replaceKey? } | { id, key }, enable = true, pattern?]
  // Attach / edit (enable) or remove a source rule. Runs DDL on every table behind the source, so
  // it is gated on `update-source`, like any other modification of the source. Returns the fresh
  // rulesInfo, so the page needs no refetch.
  //
  // The outcome comes back as a value at sources.byId[id].rulesCall — { ok: true } or
  // { ok: false, error } — instead of a thrown error: the falcor HTTP client turns a 500's JSON
  // body into `new Error(<object>)`, so a thrown message reaches the page as "[object Object]",
  // and these messages ("…must hold numbers", "not authorized") are the author's only guide.
  // Same pattern as uda.colorDomain.route.js.
  {
    route: `uda.sources.setRule`,
    call: async function(callPath, args) {
      const [env, sourceId, ruleArgs = {}, enable = true, pattern] = args;
      const resultPath = ["uda", env, "sources", "byId", +sourceId, "rulesCall"];
      try {
        if (!this.user) throw new Error('Sign in to change source rules');
        await assertRuleWrite(this, env, sourceId);
        const info = await setSourceRule(env, +sourceId, ruleArgs, enable !== false, this.user);
        return [
          { path: ["uda", env, "sources", "byId", +sourceId, "rulesInfo"], value: $atom(info) },
          { path: resultPath, value: $atom({ ok: true }) },
          { path: ["uda", env, "sources", "byId", +sourceId, "metadata"], invalidated: true },
        ];
      } catch (err) {
        console.error('[uda] sources.setRule error:', err.message);
        return [{ path: resultPath, value: $atom({ ok: false, error: err.message }) }];
      }
    },
  },

  // --------------------------------- sources.backfillRule (call) ---------------------------------
  // Args: [env, sourceId, key, pattern?]
  // Brings existing rows into line with an attached rule ("Apply to existing rows"). Returns the
  // per-table counts at sources.byId[id].rulesBackfill[key], and the outcome at rulesCall (see
  // setRule for why errors come back as a value). Same gate as setRule.
  {
    route: `uda.sources.backfillRule`,
    call: async function(callPath, args) {
      const [env, sourceId, key, pattern] = args;
      const resultPath = ["uda", env, "sources", "byId", +sourceId, "rulesCall"];
      try {
        if (!this.user) throw new Error('Sign in to apply a source rule');
        await assertRuleWrite(this, env, sourceId);
        const counts = await backfillSourceRule(env, +sourceId, key);
        return [
          { path: ["uda", env, "sources", "byId", +sourceId, "rulesBackfill", key], value: $atom(counts) },
          { path: resultPath, value: $atom({ ok: true }) },
        ];
      } catch (err) {
        console.error('[uda] sources.backfillRule error:', err.message);
        return [{ path: resultPath, value: $atom({ ok: false, error: err.message }) }];
      }
    },
  },

  // --------------------------------- sources.setAuthoritativeView (call) ---------------------------------
  // Args: [env, sourceId, { view_id, key?, note }, pattern?]
  // Marks the view pages should bind (see ./authority.js). Without `key` it is the source's single
  // authoritative view; with `key` (e.g. { year: '2024' }) it is the authoritative view for that
  // key value. Replaces the entry with the same key; `note` (why this view) is required.
  // Gated on `update-source`, like any other modification of the source. This is the only write
  // path for metadata.authority — generic metadata writes preserve it (updateSource).
  {
    route: `uda.sources.setAuthoritativeView`,
    call: async function(callPath, args) {
      try {
        const [env, sourceId, entry = {}, pattern] = args;
        await assertCan(this, { env, source: sourceId, verb: 'update-source' });
        const authority = await setAuthoritativeView(env, +sourceId, entry, this.user);
        return [
          { path: ['uda', env, 'sources', 'byId', +sourceId, 'authority'], value: $atom(authority) },
          { path: ['uda', env, 'sources', 'byId', +sourceId, 'metadata'], invalidated: true },
        ];
      } catch (err) {
        console.error('[uda] sources.setAuthoritativeView error:', err.message);
        throw err;
      }
    },
  },

  // --------------------------------- sources.clearAuthoritativeView (call) ---------------------------------
  // Args: [env, sourceId, { key? }, pattern?]
  // Removes the authoritative view for `key` (no key = the single entry). Same gate as set.
  {
    route: `uda.sources.clearAuthoritativeView`,
    call: async function(callPath, args) {
      try {
        const [env, sourceId, opts = {}, pattern] = args;
        await assertCan(this, { env, source: sourceId, verb: 'update-source' });
        const authority = await clearAuthoritativeView(env, +sourceId, opts);
        return [
          { path: ['uda', env, 'sources', 'byId', +sourceId, 'authority'], value: $atom(authority) },
          { path: ['uda', env, 'sources', 'byId', +sourceId, 'metadata'], invalidated: true },
        ];
      } catch (err) {
        console.error('[uda] sources.clearAuthoritativeView error:', err.message);
        throw err;
      }
    },
  },

  // --------------------------------- views.create (call) ---------------------------------
  // Args: [env, source_id, version, copy_from_view_id, pattern?]
  //
  // Creates a new VERSION of an external source: a data_manager.views row plus its own
  // physical table, cloned (structure only, or structure + rows) from an existing version.
  // `copy_from_view_id` null/absent → a blank version whose schema comes from the source's
  // newest view; set → a duplicate of that view, rows included.
  //
  // Gated on `create-view` (the grant named for this) or `update-source` (the gate it had before
  // create-view existed, kept so no grantee loses it).
  {
    route: `uda.views.create`,
    call: async function(callPath, args) {
      try {
        const [env, source_id, version, copy_from_view_id, pattern] = args;
        await assertCan(this, { env, source: source_id, verb: ['create-view', 'update-source'] });

        const view = await createSourceView(env, {
          source_id: +source_id,
          version,
          copy_from_view_id: copy_from_view_id ? +copy_from_view_id : null,
          user_id: this.user.id || this.user.user_id || null,
        });

        // The version LIST is derived from sources.byId[...].views — invalidate it or the
        // selector keeps showing the pre-create set until a reload.
        return [
          { path: ['uda', env, 'sources', 'byId', +source_id, 'views'], invalidated: true },
          { path: ['uda', env, 'views', 'byId', view.view_id, 'view_id'], value: view.view_id },
          { path: ['uda', env, 'views', 'byId', view.view_id, 'version'], value: view.version },
          { path: ['uda', env, 'views', 'byId', view.view_id, 'table_name'], value: view.table_name },
          { path: ['uda', env, 'views', 'byId', view.view_id, 'rowsCopied'], value: view.rowsCopied },
        ];
      } catch (err) {
        console.error('[uda] views.create error:', err.message);
        throw err;
      }
    },
  },

  // --------------------------------- viewsById.clearData (call) ---------------------------------
  // Args: [env, view_id, pattern?]
  // Truncates / deletes all rows in the split table for the given view. Needs `edit-source-data` or
  // `delete-source` on the view's source.
  {
    route: 'uda.viewsById.clearData',
    call: async function(callPath, args) {
      try {
        const [env, view_id, pattern] = args;
        await assertCan(this, { env, view: view_id, verb: ['edit-source-data', 'delete-source'] });
        await clearViewData(env, +view_id);
        return [
          { path: ['uda', env, 'viewsById', +view_id], invalidated: true },
        ];
      } catch (err) {
        console.error('[uda] viewsById.clearData error:', err.message);
        throw err;
      }
    },
  },

  // --------------------------------- sources.rowOwnership.set (call) ---------------------------------
  // Args: [env, sourceId, value | null]
  // Declares (or, with null, removes) `metadata.rowOwnership = { column, columns? }`: a signed-in user
  // without `edit-source-data` may edit the rows whose `column` holds their user id
  // (rowWriteAuth.js, external-source-row-ownership.md). A permission setting, so it needs
  // `edit-source-permissions`. Answers the stored value at sources.byId[id].rowOwnership.
  {
    route: 'uda.sources.rowOwnership.set',
    call: async function(callPath, args) {
      const [env, sourceId, value = null] = args;
      try {
        await assertCan(this, { env, source: sourceId, verb: 'edit-source-permissions' });
        const stored = await setRowOwnership(env, +sourceId, value);
        return [
          { path: ['uda', env, 'sources', 'byId', +sourceId, 'rowOwnership'], value: $atom(stored) },
          { path: ['uda', env, 'sources', 'byId', +sourceId, 'metadata'], invalidated: true },
        ];
      } catch (err) {
        console.error('[uda] sources.rowOwnership.set error:', err.message);
        throw err;
      }
    },
  },

  // --------------------------------- data.create (call) ---------------------------------
  // Args: [env, view_id, row]
  // External (DAMA) sources only. Re-validates metadata.isEditable + a resolvable real PK
  // server-side (uda.controller.js#resolveEditableTable) — the client's isEditable flag is a
  // UX convenience, not a trust boundary. Writes the row's attributes at the same dataById
  // path the GET route uses, so the response carries a real `id` (the DB-assigned/real PK
  // value) the client can read the same way dms.data.create's response does.
  {
    route: `uda.data.create`,
    call: async function(callPath, args) {
      try {
        const [env, view_id, row] = args;
        const { only, stamp } = await authorizeExternalRowWrite(this, { env, viewId: view_id, op: 'create', row });
        const created = await createExternalRow(env, view_id, row, { only, stamp });
        return Object.keys(created).map(attribute => ({
          path: ["uda", env, "viewsById", +view_id, "dataById", created.id, attribute],
          value: typeof created[attribute] === 'object' ? $atom(created[attribute]) : created[attribute],
        }));
      } catch (err) {
        console.error('[uda] data.create error:', err.message);
        throw err;
      }
    },
  },

  // --------------------------------- data.edit (call) ---------------------------------
  // Args: [env, view_id, id, row]
  {
    route: `uda.data.edit`,
    call: async function(callPath, args) {
      try {
        const [env, view_id, id, row] = args;
        const { only, unchanged } = await authorizeExternalRowWrite(this, { env, viewId: view_id, op: 'edit', id, row });
        const updated = unchanged || await updateExternalRow(env, view_id, id, row, { only });
        return Object.keys(updated).map(attribute => ({
          path: ["uda", env, "viewsById", +view_id, "dataById", updated.id, attribute],
          value: typeof updated[attribute] === 'object' ? $atom(updated[attribute]) : updated[attribute],
        }));
      } catch (err) {
        console.error('[uda] data.edit error:', err.message);
        throw err;
      }
    },
  },

  // --------------------------------- data.delete (call) ---------------------------------
  // Args: [env, view_id, id]
  {
    route: `uda.data.delete`,
    call: async function(callPath, args) {
      try {
        const [env, view_id, id] = args;
        await authorizeExternalRowWrite(this, { env, viewId: view_id, op: 'delete', id });
        await deleteExternalRow(env, view_id, id);
        return [
          { path: ["uda", env, "viewsById", +view_id, "dataById", id], invalidated: true },
        ];
      } catch (err) {
        console.error('[uda] data.delete error:', err.message);
        throw err;
      }
    },
  },

  // --------------------------------- dataById ---------------------------------
  {
    route: `uda[{keys:envs}].viewsById[{keys:viewIds}].dataById[{integers:ids}][{keys:attributes}]`,
    get: async function(pathSet) {
      try {
        const { envs, viewIds, ids, attributes } = pathSet;
        const result = [];

        for (const env of envs) {
          for (const viewId of viewIds) {
            const rows = await canReadView(this, env, viewId, 'data') ? await dataById(env, viewId, ids, attributes, reader(this)) : [];

            ids.forEach((id) => {
              const row = rows.find(r => +r.id === +id);

              attributes.forEach(attribute => {
                const modifiedName = getResponseColumnName(attribute);
                const value = row?.[modifiedName] ?? null;

                result.push({
                  path: ["uda", env, "viewsById", viewId, "dataById", id, attribute],
                  value: typeof value === 'object' ? $atom(value) : value,
                });
              });
            });
          }
        }
        return result;
      } catch (err) {
        console.error(err);
        throw err;
      }
    },
  },
];
