import { DmsSite, adminConfig } from '@availabs/dms'
import './plugins'
import themes from './themes'

// The server that serves this page is also the API.
const API_HOST = import.meta.env.VITE_API_HOST || (typeof window !== 'undefined' ? window.location.origin : '')

// Without a server render the site's themes load as its patterns need them, plugin themes included
const loadThemes = async (names) => Object.fromEntries(names.filter(n => themes[n]).map(n => [n, themes[n]]))
loadThemes.ALL_NAMES = Object.keys(themes)

export default function App({ defaultData, hydrationData, themes: resolvedThemes } = {}) {
  return (
    <DmsSite
      dmsConfig={adminConfig[0]({
        app: import.meta.env.VITE_DMS_APP,
        type: import.meta.env.VITE_DMS_TYPE,
        baseUrl: '/list',
        authPath: '/auth',
      })}
      defaultData={defaultData}
      hydrationData={hydrationData}
      adminPath="/list"
      API_HOST={API_HOST}
      AUTH_HOST={API_HOST}
      DAMA_HOST={API_HOST}
      themes={resolvedThemes || loadThemes}
      // A hub (many sites on subdomains): the same answer the server's render gets from DMS_MULTI_TENANT /
      // DMS_ROOT_DOMAIN, so each tenant's page hydrates as that tenant's site
      isMultiTenant={import.meta.env.VITE_DMS_MULTI_TENANT === '1'}
      rootDomain={import.meta.env.VITE_DMS_ROOT_DOMAIN || ''}
    />
  )
}
