import { DmsSite, adminConfig } from '@availabs/dms'
import './plugins'
import themes from './themes'

// The server that serves this page is also the API.
const API_HOST = import.meta.env.VITE_API_HOST || (typeof window !== 'undefined' ? window.location.origin : '')

export default function App({ defaultData, hydrationData } = {}) {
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
      themes={themes}
    />
  )
}
