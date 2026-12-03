import React from "react"
// setup
import datasetsFormat from "./datasets.format";
import { DatasetsContext } from "./context";
import { ThemeContext, getPatternTheme } from "../../ui/useTheme";
import { initializePatternFormat } from "../../dms-manager/_utils";
import { isUserAuthed, mergeAuthPermissions, resolveSubdomainAuthPermissions, hasAuthGrants } from "../../utils/auth";
import { reachOf } from "../../utils/authJudge";
import { isAppAdmin } from "../../utils/adminPermissions";
import UI from "../../ui"

// pages
import ErrorPage from "./pages/dataTypes/default/error";
import { lazyComponent } from "../../utils/lazyComponent";

// Code-split: datasets pages load only when a datasets route renders. See
// planning/tasks/completed/bundle-split-initial-graph.md.
const DatasetsList = lazyComponent('datasets/DatasetsList', () => import("./pages/DatasetsList"));
const CreatePage = lazyComponent('datasets/CreatePage', () => import("./pages/CreatePage"));
const SettingsPage = lazyComponent('datasets/SettingsPage', () => import("./pages/SettingsPage"));
const SourcePage = lazyComponent('datasets/SourcePage', () => import("./pages/SourcePage"));
const UdaTasks = lazyComponent('datasets/UdaTasks', () => import("./pages/Tasks/UdaTasks"));
const UdaTaskPage = lazyComponent('datasets/UdaTaskPage', () => import("./pages/Tasks/UdaTaskPage"));

// datasets -- move to library/registry import
import csv_dataset from "./pages/dataTypes/csv_dataset";
import gis_dataset from "./pages/dataTypes/gis_dataset";
import internal_table from "./pages/dataTypes/internal_table";

import file_upload from "./pages/dataTypes/file_upload"
import { expandDamaDataTypes } from "./pages/dataTypes/defaultPages"

// Two grant lists side by side, neither revoking the other (a per-source override does that, below).
const unionGrants = (a = {}, b = {}) => {
    const out = { groups: { ...(a.groups || {}) }, users: { ...(a.users || {}) } };
    for (const k of ['groups', 'users']) for (const [who, perms] of Object.entries(b[k] || {})) {
        out[k][who] = [...new Set([...(out[k][who] || []), ...(perms || [])])];
    }
    return out;
};

const datasetsConfig = ({
    app,
    type,
    siteType,
    baseUrl,
    datasources,
    dmsEnvs = [],
    dmsEnvById = {},
    Menu,
    API_HOST='https://graph.availabs.org',
    DAMA_HOST='https://graph.availabs.org',
    authPermissions,
    pattern,
    damaDataTypes,
    themes={ default: {} },
    useFalcor,
    ssrCollect,
    ...props
}) => {
    const theme = getPatternTheme(themes, pattern, ssrCollect)
    const patternFormat = initializePatternFormat(datasetsFormat, app, type);
    // The env this pattern points at holds the grants over its sources (swept there from the pattern).
    const envAuthPermissions = resolveSubdomainAuthPermissions(
        (pattern?.dmsEnvId ? dmsEnvById[pattern.dmsEnvId] : null)?.authPermissions, '');
    baseUrl = baseUrl === '/' ? '' : baseUrl;

// console.log("siteConfig::props", props)

    return {
        siteType,
        format: patternFormat,
        baseUrl: `${baseUrl}`,
        API_HOST,
        // Sent with this pattern's Falcor requests (render/dmsPageFactory.jsx): the server's reads of
        // external sources inherit this pattern's grants.
        requestPattern: { app, id: pattern?.id },
        children: [
            {
              type: (props) => {
                  const { user, falcor, apiLoad, apiUpdate, ...otherProps } = props

// console.log("siteConfig::otherProps", otherProps)

                  return (
                      <DatasetsContext.Provider value={{
                          UI,
                          datasources,
                          dmsEnvs, dmsEnvById,
                          dmsEnv: pattern.dmsEnvId ? dmsEnvById[pattern.dmsEnvId] : null,
                          baseUrl: `${baseUrl}`,
                          falcor,
                          useFalcor,
                          user,
                          // DMS API helpers — exposed so descendants (e.g. the
                          // shared DataWrapper component pulled in by the
                          // table page) can read them without depending on the
                          // page pattern's PageContext.
                          apiLoad,
                          apiUpdate,
                          theme, app, type, siteType,
                          parent: pattern, API_HOST, DAMA_HOST,
                          authPermissions,
                          // This pattern, as the server's write routes take it (Falcor call
                          // argument / authedFetch `pattern`): external sources inherit its grants.
                          datasetsPattern: { app, id: pattern?.id },
                          // Expand any plugin's `defaultPages: ['table', ...]`
                          // shorthand against the built-in defaultPages
                          // registry. Plugin's own page entries always win.
                          damaDataTypes: expandDamaDataTypes({
                            csv_dataset,
                            gis_dataset,
                            internal_table,
                            file_upload,
                            ...damaDataTypes
                          }),
                          // The env's grants (what every source beneath it is judged against, rule 3)
                          // joined with the pattern's own, with an optional per-SOURCE override merged on
                          // top. Same rule as the server: no permission set → open, `${app} Admin` passes —
                          // unless a `reach` on the source or the env turns that off: `override: false` drops
                          // the admin shortcut, `inherit: false` on the source leaves its own grants alone,
                          // and a limited reach naming no one is closed, not open (dms-server routes/auth).
                          isUserAuthed: (reqPermissions, customAuthPermissions) => {
                            const own = resolveSubdomainAuthPermissions(customAuthPermissions || {}, '');
                            const ownReach = reachOf(own), envReach = reachOf(envAuthPermissions);
                            if (isAppAdmin(user, app) && ownReach.override && envReach.override) return true;
                            const grants = ownReach.inherit ? mergeAuthPermissions(unionGrants(authPermissions, envAuthPermissions), own) : own;
                            const limited = !ownReach.inherit || !ownReach.override || !envReach.inherit || !envReach.override;
                            if (limited && reqPermissions?.length && !hasAuthGrants(grants)) return false;
                            return isUserAuthed({ user, authPermissions: grants, reqPermissions });
                          },
                      }}>
                          <ThemeContext.Provider value={{ theme, UI }}>
                              {props.children}
                          </ThemeContext.Provider>
                      </DatasetsContext.Provider>
                  )
                },
                authPermissions,
                reqPermissions: ['view-sources'],
                action: "list",
                filter: {
                    stopFullDataLoad: true,
                    fromIndex: () => 0,
                    toIndex: () => 0,
                },
                path: "/*",
                children: [
                    {
                        type: props => <DatasetsList {...props} />,
                        path: "",
                        action: "view"
                    },
                    {
                        type: props => <CreatePage {...props} />,
                        path: "create",
                        action: "edit",
                        // on top of the pattern's view-sources: a signed-out visitor goes to login, not
                        // to a form they can't use (the page's own gate tells a signed-in one why not)
                        reqPermissions: ['create-source'],
                    },
                    {
                        type: props => <SettingsPage {...props} />,
                        path: "settings",
                        action: "view",
                        // as Create: the page itself shows a signed-in non-editor its settings read-only
                        reqPermissions: ['edit-pattern'],
                    },
                    {
                        type: props => <UdaTasks {...props} />,
                        path: "tasks",
                        action: "view"
                    },
                    {
                        // UdaTaskPage reads both `params.task_id` and the
                        // legacy `params.etl_context_id` (they're the same
                        // id after the task-port migration preserved ids).
                        type: props => <UdaTaskPage {...props} />,
                        path: "task/:task_id",
                        action: "view"
                    },
                    {
                        type: SourcePage,
                        filter: {
                            stopFullDataLoad: true,
                            fromIndex: () => 0,
                            toIndex: () => 0,
                        },
                        action: 'view',
                        path: `source/:id/:page?/:view_id?`
                    },
                    {
                        type: props => <SourcePage {...props} isDms={true} />,
                        filter: {
                            stopFullDataLoad: true,
                            fromIndex: () => 0,
                            toIndex: () => 0,
                        },
                        action: 'edit',
                        path: `internal_source/:id/:page?/:view_id?`
                    }
                ]
            }
        ],
        errorElement: () => (
          <ThemeContext.Provider value={{ theme, UI }}>
              <ErrorPage baseUrl={baseUrl} />
          </ThemeContext.Provider>
        ),
    }
}

export default [datasetsConfig];
