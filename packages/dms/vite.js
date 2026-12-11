/**
 * The Vite settings an app needs to build on @availabs/dms, as one plugin:
 *
 *   import dms from '@availabs/dms/vite'
 *   export default defineConfig({ plugins: [react(), tailwindcss(), dms()] })
 *
 * The library ships its source, so the app's Vite compiles it. What that needs, and dms-template sets by hand:
 *   - @availabs/avl-falcor → its ESM source (its "main" is a CJS build the SSR module runner can't load)
 *   - falcor → an ESM shim (Node can't see `Model` as a named export of the CJS package)
 *   - yjs → one copy, or it warns that it was imported twice
 *   - lodash → lodash-es
 *   - server render: this package and avl-falcor are compiled by Vite, not loaded by Node as they are
 *   - the rich-text editor's icons, which its styles ask for at `/images/icons/` (dms-template keeps them in `public/`)
 *
 * The app's own config still wins: Vite merges what a plugin's `config` hook returns under the user's.
 */
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

/** @returns {import('vite').Plugin} */
export default function dms() {
  return {
    name: 'availabs-dms',
    config(userConfig) {
      const root = path.resolve(userConfig.root || process.cwd())
      const fromApp = createRequire(path.join(root, 'package.json'))
      const pkgDir = (name) => path.dirname(fromApp.resolve(`${name}/package.json`))
      return {
        resolve: {
          alias: [
            { find: /^lodash$/, replacement: 'lodash-es' },
            { find: /^@availabs\/avl-falcor$/, replacement: path.join(pkgDir('@availabs/avl-falcor'), 'src/index.jsx') },
            { find: /^falcor$/, replacement: path.join(here, 'src/render/ssr2/falcor-shim.js') },
            { find: /^yjs$/, replacement: path.join(pkgDir('yjs'), 'dist/yjs.mjs') },
            // the rich-text editor's toolbar icons, asked for as `/images/icons/<name>.svg` in its styles. A file
            // of that name in the app's own `public/` folder still wins (Vite checks there first).
            { find: /^\/images\/icons\//, replacement: path.join(here, 'src/ui/components/lexical/icons') + '/' },
          ],
        },
        optimizeDeps: {
          include: ['xhr2', 'falcor/lib/ModelRoot'],
          exclude: ['linkedom'],
        },
        ssr: {
          noExternal: ['@availabs/dms', '@availabs/avl-falcor', 'colorbrewer'],
        },
      }
    },
  }
}
