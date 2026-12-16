import { StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { preloadLazyComponents, loadPlugins, installedActivations, clientPluginUrl, collectThemeNames, withPluginThemes } from '@availabs/dms'
import themes from './themes'

const root = document.getElementById('root')
// What the server rendered this page with. Present when the page came from dms-server.
const ssrData = window.__dmsSSRData

async function boot() {
  if (ssrData) {
    // Before hydrating, so the first render matches the server's: the plugins the site turns on (one may bring the
    // site's theme, e.g. a theme published from a draft), the themes its patterns select, and the code-split
    // components the server's HTML contains.
    const apiHost = import.meta.env.VITE_API_HOST || window.location.origin
    await loadPlugins(installedActivations(ssrData.defaultData?.[0]).map(p => ({ ...p, url: clientPluginUrl(apiHost, p.name, p.version) })))
    const names = collectThemeNames(ssrData.defaultData)
    const [found] = await Promise.all([
      withPluginThemes(async (wanted) => Object.fromEntries(wanted.filter(n => themes[n]).map(n => [n, themes[n]])))(names),
      preloadLazyComponents(ssrData.lazy),
    ])
    hydrateRoot(
      root,
      <StrictMode>
        <App defaultData={ssrData.defaultData} hydrationData={ssrData.hydrationData} themes={{ ...themes, ...found }} />
      </StrictMode>
    )
  } else {
    createRoot(root).render(<StrictMode><App /></StrictMode>)
  }
}

boot()
