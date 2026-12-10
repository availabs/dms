import { StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { preloadLazyComponents } from '@availabs/dms'

const root = document.getElementById('root')
// What the server rendered this page with. Present when the page came from dms-server.
const ssrData = window.__dmsSSRData

async function boot() {
  if (ssrData) {
    // Load the code-split components the server's HTML contains before hydrating, so the first render matches.
    await preloadLazyComponents(ssrData.lazy)
    hydrateRoot(
      root,
      <StrictMode>
        <App defaultData={ssrData.defaultData} hydrationData={ssrData.hydrationData} />
      </StrictMode>
    )
  } else {
    createRoot(root).render(<StrictMode><App /></StrictMode>)
  }
}

boot()
