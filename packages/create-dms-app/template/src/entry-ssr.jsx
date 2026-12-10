// The server's entry: dms-server renders each page with this before the browser takes over.
// It must register the same plugins and themes as src/App.jsx.
import { createSSRHandler } from '@availabs/dms/src/render/ssr2/handler'
import { adminConfig } from '@availabs/dms'
import './plugins'
import themes from './themes'

export default function createHandler(config = {}) {
  return createSSRHandler({ adminConfigFn: adminConfig[0], themes, ...config })
}
