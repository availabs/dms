import { DmsSite, adminConfig } from "./dms/packages/dms/src";
// this app's pattern types (map editor, …) — registered before DmsSite routes
import "./plugins";
import "./widgets";
import loadThemes from "./themes";
import getDataTypes from "./data-types.js";

import { API_HOST, DAMA_HOST } from "./apiHost.js";

const DMS_APP = import.meta.env.VITE_DMS_APP || "avail";
const DMS_TYPE = import.meta.env.VITE_DMS_TYPE || "prod";
const BASE_URL = import.meta.env.VITE_DMS_BASE_URL || "/list";
const AUTH_PATH = import.meta.env.VITE_DMS_AUTH_PATH || "/auth";
const PG_ENVS = (import.meta.env.VITE_DMS_PG_ENVS || "")
  .split(",")
  .filter(Boolean);
const IS_MULTI_TENANT = import.meta.env.VITE_DMS_MULTI_TENANT === "1";
// The tenant hub only: hosts under it read as <pattern subdomain>.<tenant>.<root>.
const ROOT_DOMAIN = import.meta.env.VITE_DMS_ROOT_DOMAIN || "";

function App({ defaultData, hydrationData, themes } = {}) {
  //console.log('pgEnvs', PG_ENVS)
  return (
    <DmsSite
      dmsConfig={adminConfig[0]({
        app: DMS_APP,
        type: DMS_TYPE,
        baseUrl: BASE_URL,
        authPath: AUTH_PATH,
      })}
      defaultData={defaultData}
      hydrationData={hydrationData}
      pgEnvs={PG_ENVS}
      adminPath={BASE_URL}
      API_HOST={API_HOST}
      AUTH_HOST={API_HOST}
      DAMA_HOST={DAMA_HOST}
      // Cold SPA gets the lazy loader (no `themes` prop passed in); SSR
      // hydration (src/main.jsx) resolves the theme(s) the server used and
      // passes an already-resolved plain object here instead. See
      // planning/shared/bundle-size-log.md.
      themes={themes || loadThemes}
      damaDataTypes={getDataTypes(DMS_APP)}
      isMultiTenant={IS_MULTI_TENANT}
      rootDomain={ROOT_DOMAIN}
    />
  );
}

export default App;
