/* global process */
/**
 * The class list dms-server compiles a site's CSS from, written at build time. Part of the `dms()` Vite preset
 * (./vite.js); also usable on its own:
 *
 *   import { dmsCssCandidates } from '@availabs/dms/vite'
 *
 * Task: planning/tasks/current/server-compiled-site-css.md (the server side: dms-server src/css/siteCss.js) and
 * agent-themes-from-chat.md (P1: moved here from dms-template so every app has it).
 *
 * Themes compose most of their classes in JS (`text-[${C.fog}]`), so Tailwind's source scanner can't see them.
 * This plugin evaluates every theme the app registers, the library's default theme (with the app's pattern types
 * registered) and scans the strings of the resulting objects:
 *
 *   1. `<buildDir>/theme-classes.txt` (default `.dms-build/`): every theme's candidates, one per line. An app's
 *      input CSS can name it with `@source` so its build sheet covers them.
 *   2. `<outDir>/.dms/css-candidates.json` (client build only): what dms-server's per-site compiler reads:
 *        input    the app's input CSS (`src/index.css`)
 *        core     candidates of all code outside the theme folders (library, app patterns, entries), plus the
 *                 default theme's strings
 *        themes   per registered theme name: candidates from its evaluated object and the files it imports, and
 *                 its `@theme` blocks (theme `fonts` of type `tailwind`)
 *      A site's sheet = core + the themes it uses + its content's classes (theme rows, pages, sections).
 *
 * It also writes the page head's link to the site's sheet: `<link rel="stylesheet" data-dms-site-css
 * href="<api>/_dms/css/site/<app>/<type>.css">` (app and type from VITE_DMS_APP / VITE_DMS_TYPE). A page that
 * dms-server renders gets that link pointed at the hashed sheet; a statically served page keeps it as written.
 * In dev the page gets Tailwind's in-browser compiler instead, so an author's new class shows at once.
 *
 * Where the app keeps things (all optional; paths relative to the Vite root):
 *   input        the input CSS                                         default 'src/index.css'
 *   themes       a module of themes by name: its default export (theme objects, or functions that load one),
 *                or a `themeLoaders` export of `name: () => import('./x')`          default 'src/themes.js'
 *   themesDir    the folder of the app's theme sources: left out of `core` (each theme lists its own), and a
 *                change under it re-evaluates the themes in dev                       default none
 *   wrapTheme    { module, export }: a function every theme of `themes` passes through first, as the app does
 *                at run time                                                          default none
 *   plugins      the module that registers the app's plugins (pattern types, theme plugins)
 *                                                                                    default 'src/plugins/index.js'
 *   apiHost      the API host the build links the site's sheet on when VITE_API_HOST is unset
 *                                                                                    default '' (the page's own host)
 *   buildDir     where theme-classes.txt goes                                         default '.dms-build'
 *
 * A theme registered by a plugin (the library's theme registry) is evaluated too; its files are what its loader
 * newly brought into the module graph, and the plugin's folder is left out of `core`.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const TXT = 'theme-classes.txt'

// Tailwind's own packages, from the app (the copy @tailwindcss/vite builds with)
function tailwindFrom(root) {
  const req = createRequire(path.join(root, 'package.json'))
  const dirOf = (name) => {
    const direct = path.join(root, 'node_modules', name)
    if (fs.existsSync(path.join(direct, 'package.json'))) return direct
    return path.dirname(req.resolve(`${name}/package.json`))
  }
  const nodeDir = dirOf('@tailwindcss/node')
  return {
    nodeDir,
    oxide: async () => (await import(pathToFileURL(path.join(dirOf('@tailwindcss/oxide'), 'index.js')).href)).default,
    node: () => import(pathToFileURL(path.join(nodeDir, 'dist/index.mjs')).href),
  }
}

// Every string reachable from a value (theme objects nest arrays/objects; functions can carry props).
function collectStrings(value) {
  const seen = new WeakSet()
  const out = []
  const walk = (v) => {
    if (typeof v === 'string') { out.push(v); return }
    if (!v || (typeof v !== 'object' && typeof v !== 'function') || seen.has(v)) return
    seen.add(v)
    if (typeof v === 'function') { for (const k of Object.keys(v)) walk(v[k]); return }
    for (const k in v) { let x; try { x = v[k] } catch { continue } walk(x) }
  }
  walk(value)
  return out
}

const tailwindBlocks = (theme) => (Array.isArray(theme?.fonts) ? theme.fonts : [])
  .filter(f => f && f.type === 'tailwind' && typeof f.content === 'string')
  .map(f => f.content)

// Files a module imports, transitively, as Vite's module graph saw them (static imports only).
function moduleFiles(server, id) {
  const files = new Set()
  const visit = (mod) => {
    if (!mod || !mod.file || files.has(mod.file)) return
    files.add(mod.file)
    for (const dep of mod.ssrImportedModules || mod.importedModules || []) visit(dep)
  }
  visit(server.moduleGraph.getModuleById(id) || [...(server.moduleGraph.getModulesByFile(id) || [])][0])
  return [...files]
}

const listFiles = (dir) => {
  const out = []
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      // runtime code only: not design mockups (html), build scripts or generated design-system folders
      if (e.name === 'node_modules' || e.name === 'scripts' || e.name.startsWith('.')) continue
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      // and not data files (a 4.6 MB mockup dataset took 25 s to scan)
      else if (/\.(jsx?|tsx?)$/.test(e.name) && fs.statSync(p).size < 1024 * 1024) out.push(p)
    }
  }
  if (fs.existsSync(dir)) walk(dir)
  return out
}

const resolveOpts = (root, o = {}) => {
  const abs = (p) => (p ? path.resolve(root, p) : null)
  return {
    input: abs(o.input || 'src/index.css'),
    themes: abs(o.themes === undefined ? 'src/themes.js' : o.themes),
    themesDir: abs(o.themesDir),
    wrapTheme: o.wrapTheme && o.wrapTheme.module ? { module: abs(o.wrapTheme.module), export: o.wrapTheme.export || 'default' } : null,
    plugins: abs(o.plugins === undefined ? 'src/plugins/index.js' : o.plugins),
    apiHost: o.apiHost || '',
    buildDir: o.buildDir || '.dms-build',
  }
}

const existing = (file) => {
  if (!file) return null
  if (fs.existsSync(file)) return file
  for (const ext of ['.js', '.jsx', '.ts', '.tsx', '.mjs']) if (fs.existsSync(file + ext)) return file + ext
  return null
}

/** Evaluates the app's themes and the default theme; returns their candidates. */
export async function evaluateThemes({ root, alias, noExternal = [], log, options = {} }) {
  const { createServer } = await import('vite')
  const opts = resolveOpts(root, options)
  const oxide = await tailwindFrom(root).oxide()
  const scanStrings = (strings) => new oxide.Scanner({ sources: [] })
    .scanFiles([{ content: strings.join('\n'), extension: 'html' }])
  // each file scanned once (themes share folders and factories); `{ content }`, not `{ file }`: a Scanner with
  // no sources returns nothing for file entries
  const fileCandidates = new Map()
  const scanFiles = (files) => {
    const out = new Set()
    for (const f of files) {
      if (!fileCandidates.has(f)) {
        fileCandidates.set(f, new oxide.Scanner({ sources: [] })
          .scanFiles([{ content: fs.readFileSync(f, 'utf8'), extension: path.extname(f).slice(1) || 'js' }]))
      }
      for (const c of fileCandidates.get(f)) out.add(c)
    }
    return out
  }

  const server = await createServer({
    configFile: false,
    root,
    logLevel: 'silent',
    resolve: { alias },
    ssr: { noExternal },
    esbuild: { jsx: 'automatic' },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    plugins: [],
  })
  const themes = {}
  const failed = []
  const pluginThemeDirs = new Set()   // app plugin folders that ship a theme: theme files, not core
  const pluginsDir = opts.plugins ? path.dirname(opts.plugins) : null
  const underThemes = (f) => !!opts.themesDir && f.startsWith(opts.themesDir + path.sep)
  const underPlugins = (f) => !!pluginsDir && f.startsWith(pluginsDir + path.sep)
  try {
    // 1. the app's own theme module
    const themesFile = existing(opts.themes)
    if (themesFile) {
      const registry = await server.ssrLoadModule(themesFile)
      const wrap = opts.wrapTheme
        ? (await server.ssrLoadModule(opts.wrapTheme.module))[opts.wrapTheme.export]
        : (t) => t
      let entries = []
      if (registry.themeLoaders && typeof registry.themeLoaders === 'object') {
        entries = Object.entries(registry.themeLoaders)
      } else if (registry.default && typeof registry.default === 'object') {
        entries = Object.entries(registry.default).map(([n, v]) => [n, typeof v === 'function' ? v : () => v])
      }
      // which module each name loads, from the registry's source (`name: () => import('./x/theme')`)
      const src = fs.readFileSync(themesFile, 'utf8')
      const modOf = Object.fromEntries([...src.matchAll(/^\s*([\w$]+)\s*:\s*\(\)\s*=>\s*import\(['"]([^'"]+)['"]\)/gm)]
        .map(([, n, p]) => [n, path.join(path.dirname(themesFile), p)]))
      for (const [name, loader] of entries) {
        try {
          const before = new Set(server.moduleGraph.idToModuleMap.keys())
          const mod = await loader()
          // a loader returns a module (`import('./x')`) or the theme itself
          const theme = wrap(mod && typeof mod === 'object' && 'default' in mod ? mod.default : mod)
          const candidates = new Set(scanStrings(collectStrings(theme)))
          let files = []
          const modPath = modOf[name]
          if (modPath) {
            // the files the theme imports (widgets, column types, shared factories) and its own folder
            const resolved = await server.pluginContainer.resolveId(modPath, undefined, { ssr: true })
            if (resolved?.id) files = moduleFiles(server, resolved.id)
            files.push(...listFiles(path.dirname(modPath)))
            files = files.filter(underThemes)
          } else {
            // a theme the module holds or imports statically: the files its loader brought in, under themesDir
            files = [...server.moduleGraph.idToModuleMap.values()]
              .filter(m => m.file && !before.has(m.id) && underThemes(m.file)).map(m => m.file)
          }
          files = [...new Set(files)].filter(f => fs.statSync(f).size < 1024 * 1024)
          for (const c of scanFiles(files)) candidates.add(c)
          themes[name] = { candidates: [...candidates].sort(), tailwind: tailwindBlocks(theme), files: files.length }
        } catch (e) {
          failed.push(name)
          log(`[dms-css] theme "${name}" could not be evaluated: ${String(e?.message || e).split('\n')[0]}`)
        }
      }
    }
    // 2. themes plugins register (the library's theme registry): evaluated the same way; their files are what the
    // theme's loader newly brought into the module graph, and those files' folders
    const pluginRegistries = await server.ssrLoadModule(path.join(here, 'src/plugins/registries.js'))
    const evaluatePluginThemes = async () => {
      for (const [name, loader] of pluginRegistries.themeLoaders || []) {
        if (themes[name] || failed.includes(name)) continue
        try {
          const before = new Set(server.moduleGraph.idToModuleMap.keys())
          const theme = await loader()
          const loaded = [...server.moduleGraph.idToModuleMap.values()]
            .filter(m => m.file && !before.has(m.id) && (underThemes(m.file) || underPlugins(m.file)))
            .map(m => m.file)
          for (const f of loaded) {
            if (underPlugins(f)) pluginThemeDirs.add(path.join(pluginsDir, path.relative(pluginsDir, f).split(path.sep)[0]))
          }
          const dirs = [...new Set(loaded.map(f => path.dirname(f)))]
          const files = [...new Set([...loaded, ...dirs.flatMap(listFiles)])].filter(f => fs.statSync(f).size < 1024 * 1024)
          const candidates = new Set(scanStrings(collectStrings(theme)))
          for (const c of scanFiles(files)) candidates.add(c)
          themes[name] = { candidates: [...candidates].sort(), tailwind: tailwindBlocks(theme), files: files.length, plugin: true }
        } catch (e) {
          failed.push(name)
          log(`[dms-css] plugin theme "${name}" could not be evaluated: ${String(e?.message || e).split('\n')[0]}`)
        }
      }
    }
    await evaluatePluginThemes()
    // 3. the app's plugins: each pattern type adds its defaultTheme to the library's; a theme plugin registered
    // only here is evaluated now
    const pluginsFile = existing(opts.plugins)
    if (pluginsFile) {
      await server.ssrLoadModule(pluginsFile)
      await evaluatePluginThemes()
    }
    const { default: defaultTheme } = await server.ssrLoadModule(path.join(here, 'src/ui/defaultTheme.js'))
    const defaultCandidates = scanStrings(collectStrings(defaultTheme))
    return { themes, defaultCandidates, defaultTailwind: tailwindBlocks(defaultTheme), failed, pluginThemeDirs: [...pluginThemeDirs] }
  } finally {
    await server.close()
  }
}

/**
 * @param {object} [options] see the header
 * @returns {import('vite').Plugin}
 */
export default function dmsCssCandidates(options = {}) {
  let cfg
  let opts
  let evaluated = null
  const writeTxt = (root, ev) => {
    const all = new Set(ev.defaultCandidates)
    for (const t of Object.values(ev.themes)) for (const c of t.candidates) all.add(c)
    fs.mkdirSync(path.join(root, opts.buildDir), { recursive: true })
    const file = path.join(root, opts.buildDir, TXT)
    const text = [...all].sort().join('\n') + '\n'
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) fs.writeFileSync(file, text)
    return all.size
  }
  const run = async () => {
    const root = cfg.root
    const t0 = Date.now()
    evaluated = await evaluateThemes({
      root,
      alias: cfg.resolve.alias,
      noExternal: Array.isArray(cfg.ssr?.noExternal) ? cfg.ssr.noExternal : [],
      log: (m) => cfg.logger.warn(m),
      options,
    })
    const n = writeTxt(root, evaluated)
    cfg.logger.info(`[dms-css] ${Object.keys(evaluated.themes).length} themes evaluated, ${n} theme candidates (${Date.now() - t0} ms)`)
  }

  return {
    name: 'dms-css-candidates',
    configResolved(c) { cfg = c; opts = resolveOpts(c.root, options) },
    // The page head's last stylesheet. A build links the site's server-compiled sheet by name on the API host
    // (`/_dms/css/site/<app>/<type>.css`: always current, revalidated by ETag), after the build's own sheet so
    // it wins where they overlap; a server that serves the page points it at the hashed sheet instead
    // (dms-server css/siteCss.js applyToHtml). Dev keeps the in-browser compiler (an author's new class shows
    // at once).
    transformIndexHtml: {
      order: 'post',
      handler() {
        if (cfg.command === 'serve') {
          return [
            { tag: 'script', attrs: { defer: true, src: 'https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4' }, injectTo: 'head' },
            { tag: 'style', attrs: { type: 'text/tailwindcss' }, children: '@custom-variant dark (&:where(.dark, .dark *, [data-theme="dark"], [data-theme="dark"] *));', injectTo: 'head' },
          ]
        }
        const env = cfg.env || {}
        // a production build never keeps a localhost API host (an .env from a laptop)
        const isLocalhost = (url) => /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|\/|$)/i.test(url || '')
        let api = env.VITE_API_HOST || opts.apiHost
        if (cfg.isProduction && isLocalhost(api)) api = opts.apiHost
        api = (api || '').replace(/\/+$/, '')
        const app = env.VITE_DMS_APP, type = env.VITE_DMS_TYPE
        if (!app || !type) return []
        return [
          ...(api ? [{ tag: 'link', attrs: { rel: 'preconnect', href: api }, injectTo: 'head-prepend' }] : []),
          { tag: 'link', attrs: { rel: 'stylesheet', 'data-dms-site-css': true, href: `${api}/_dms/css/site/${encodeURIComponent(app)}/${encodeURIComponent(type)}.css` }, injectTo: 'head' },
        ]
      },
    },
    async buildStart() {
      // not for SSR builds, and not inside vitest (which loads this config: tests need no theme classes, and
      // evaluating the themes there breaks the test run's module loading)
      if (cfg.build.ssr || process.env.VITEST) return
      await run()
    },
    configureServer(server) {
      if (process.env.VITEST) return
      let timer
      server.watcher.on('change', (file) => {
        const themeFile = (opts.themesDir && file.startsWith(opts.themesDir + path.sep))
          || (evaluated?.pluginThemeDirs || []).some(d => file.startsWith(d + path.sep))
        if (!themeFile) return
        clearTimeout(timer)
        timer = setTimeout(() => run().catch(e => cfg.logger.error(`[dms-css] ${e.message}`)), 500)
      })
    },
    async generateBundle() {
      if (cfg.build.ssr || cfg.command !== 'build' || !evaluated) return
      const root = cfg.root
      const tw = tailwindFrom(root)
      const oxide = await tw.oxide()
      const { __unstable__loadDesignSystem, compile } = await tw.node()
      const input = fs.readFileSync(opts.input, 'utf8')
      const base = path.dirname(opts.input)
      // code candidates, the way @tailwindcss/vite finds them (auto-detection from the root, plus the CSS's
      // @source entries), with the theme folders left to the per-theme lists
      const compiler = await compile(input, { base, onDependency: () => {} })
      const rel = (d) => path.relative(root, d).split(path.sep).join('/')
      const scanner = new oxide.Scanner({
        sources: [
          { base: root, pattern: '**/*', negated: false },
          ...compiler.sources,
          ...(opts.themesDir ? [{ base: root, pattern: `${rel(opts.themesDir)}/**`, negated: true }] : []),
          ...evaluated.pluginThemeDirs.map(d => ({ base: root, pattern: `${rel(d)}/**`, negated: true })),
          { base: root, pattern: `${opts.buildDir}/**`, negated: true },
        ],
      })
      const raw = new Set([...scanner.scan(), ...evaluated.defaultCandidates])
      // keep the valid ones: valid under the base CSS, or under it plus every theme's @theme blocks
      // (a core class may use a token only themes define, e.g. font-display)
      const allBlocks = Object.values(evaluated.themes).flatMap(t => t.tailwind).concat(evaluated.defaultTailwind)
      const ds = await __unstable__loadDesignSystem(input + '\n' + allBlocks.join('\n'), { base })
      const list = [...raw]
      const css = ds.candidatesToCss(list)
      const core = list.filter((c, i) => css[i]).sort()
      const themes = {}
      for (const [name, t] of Object.entries(evaluated.themes)) {
        const tcss = ds.candidatesToCss(t.candidates)
        themes[name] = { candidates: t.candidates.filter((c, i) => tcss[i]), tailwind: t.tailwind }
      }
      const pkg = JSON.parse(fs.readFileSync(path.join(tw.nodeDir, 'package.json'), 'utf8'))
      const manifest = {
        version: 1,
        tailwind: pkg.version,
        built: new Date().toISOString(),
        input,
        defaultTailwind: evaluated.defaultTailwind,
        core,
        themes,
        failedThemes: evaluated.failed,
      }
      this.emitFile({ type: 'asset', fileName: '.dms/css-candidates.json', source: JSON.stringify(manifest) })
      cfg.logger.info(`[dms-css] manifest: ${core.length} core candidates, ${Object.keys(themes).length} themes`)
    },
  }
}
