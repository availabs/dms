import React from "react"
// setup
import datasetsFormat from "./datasets.format";
import { DatasetsContext } from "./context";
import { ThemeContext, getPatternTheme } from "../../ui/useTheme";
import { initializePatternFormat } from "../../dms-manager/_utils";
import { resolveSubdomainAuthPermissions } from "../../dms-manager/auth/permissions";
import { can } from "../../dms-manager/auth/can";
import { source as sourceFormat } from "../dmsEnv.format.js";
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
    adminAuthPermissions,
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
    // Whose grants the source rules are judged on: the env's (a source's parent), joined with the pattern's
    // own (grants made before they were swept onto the env), and the site's.
    const authOwners = { 'ancestor:dmsenv': unionGrants(authPermissions, envAuthPermissions), site: adminAuthPermissions };
    baseUrl = baseUrl === '/' ? '' : baseUrl;

// console.log("siteConfig::props", props)

    return {
        siteType,
        format: patternFormat,
        authOwners,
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
                          // may this user do this? (dms-manager/auth/can.js) `op` is a permission name, a list
                          // of them (any one), or an op on a row; `row` is the source asked about, whose own
                          // grants and `reach` spread over the env's.
                          can: (op, row) => can({ user, app, rule: sourceFormat.rules.source, owners: authOwners, op, row }).allow,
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
