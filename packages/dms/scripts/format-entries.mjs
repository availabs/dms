/* global process, Buffer */
/**
 * The built-in pattern types' format declarations, loaded in Node with no browser: the registry entries
 * `registerPatternTypes` would build (patterns/registry.js), from the format modules themselves.
 *
 *   builtInEntries()            → [{ name, formats, instanceFormat, authVocabulary, authRules, rulesOn, childRefs,
 *                                    defaultGrants }]   what scripts/emit-formats.mjs prints rows from
 *   extraEntries(files)         → the same for a host app's `--extra` format files
 *   stampPatternRow(row)        → a new pattern row as the admin's Add pattern stamps it (registry.js
 *                                 stampPatternRow): the type's vocabulary, childRefs, rules and starting grants.
 *                                 For writers outside the browser: @availabs/dms-mcp's pattern_create.
 *
 *   node scripts/format-entries.mjs --stamp '{"pattern_type":"page","name":"Docs"}'   prints the stamped row
 *
 * HOW IT LOADS THEM. Formats are not pure data: admin.format.js imports display components, the
 * registry and lazyComponent. So each one is bundled with esbuild under a resolver that keeps only
 * the modules declarations can possibly live in — other `*.format.js` files, `*.domain.js`
 * constants, the derivations — and STUBS everything else. A display component cannot contribute a
 * verb or an attribute the server reads, so dropping it loses nothing and keeps React and the
 * theme tree out of a data dump.
 *
 * `@availabs/dms` is not `type: module`, so the bundle is handed to Node as a `data:` URL rather
 * than written to disk.
 */

import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as esbuild from 'esbuild'

const here = dirname(fileURLToPath(import.meta.url))

// The built-ins, by the pattern_type they register under (patterns/index.js). `instance` names the
// format for the row kind that IS the pattern — its own domain is `self`, its children descendants.
const BUILT_INS = {
    // defaultGrants: what patterns/index.js gives the type (a test checks the two agree)
    page:     { formats: ['src/patterns/page/page.format.js'], defaultGrants: { public: ['view-page'] } },
    datasets: { instance: 'src/patterns/datasets/datasets.format.js' },
    auth:     { formats: ['src/patterns/auth/auth.format.js'] },
    admin:    { formats: ['src/patterns/admin/admin.format.js'], rulesOn: 'site' },
    static_app: { formats: ['src/patterns/static_app/static_app.format.js'], instance: 'src/patterns/static_app/appInstance.format.js', defaultGrants: { public: ['view-app'], authenticated: ['use-app'] } },
}

// Which of a type's rows own other rows. Only declared where a type actually owns something.
const CHILD_REFS = {
    page: 'src/patterns/page/page.childRefs.js',
}

/**
 * Modules a permission declaration can live in. Everything else — display components, the theme
 * tree, the registry — is replaced by an empty module: it cannot contribute a verb, and bundling it
 * would drag React and half the UI into a data dump.
 *
 * The stub is generated per IMPORTER, not per module, because an ES module's exports are static:
 * esbuild resolves `import { lazyComponent } from '…'` by name, so a Proxy cannot stand in. Instead
 * each stubbed (importer, path) pair is given a module that exports `default` plus every name that importer
 * asks of it (read from its import statement).
 */
const KEEP = /\.(format|domain|childRefs)(\.js)?$|deriveAuth(Vocabulary|Rules)(\.js)?$|declarations(\.js)?$/
// The stubs with a value of their own: `lazyComponent` yields a component (a function, dropped by plainData),
// the list stubs yield []. Any other name an importer asks for (a component, a helper) is the noop.
const STUB_VALUES = { lazyComponent: '() => noop', listPatternTypes: '() => []', registerFormats: '() => []' }

// The names `importer` imports from `spec`: `import D, { a, b as c } from 'spec'` → ['a', 'b'].
function importedNames(importer, spec) {
    let src = ''
    try { src = readFileSync(importer, 'utf8') } catch { return [] }
    const esc = spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const names = new Set()
    for (const m of src.matchAll(new RegExp(`import\\s+(?:[\\w$]+\\s*,\\s*)?\\{([^}]*)\\}\\s*from\\s*['"]${esc}['"]`, 'g'))) {
        for (const part of m[1].split(',')) {
            const name = part.trim().split(/\s+as\s+/)[0].trim()
            if (/^[\w$]+$/.test(name)) names.add(name)
        }
    }
    return [...names]
}

const stubPlugin = {
    name: 'permissions-only',
    setup(build) {
        // one stub per (importer, specifier): its exports are exactly the names that importer asks for
        build.onResolve({ filter: /.*/ }, (args) =>
            (args.kind === 'entry-point' || KEEP.test(args.path)) ? null
                : { path: `${args.importer}::${args.path}`, namespace: 'stub', pluginData: { importer: args.importer, spec: args.path } })
        build.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => {
            const { importer, spec } = args.pluginData || {}
            const names = new Set([...Object.keys(STUB_VALUES), ...importedNames(importer, spec)])
            names.delete('default')
            return {
                contents: 'const noop = () => undefined;\nexport default noop;\n'
                    + [...names].map(n => `export const ${n} = ${STUB_VALUES[n] || 'noop'};`).join('\n'),
                loader: 'js',
            }
        })
    },
}

export async function loadModule(file) {
    const result = await esbuild.build({
        entryPoints: [file],
        bundle: true, write: false, format: 'esm', platform: 'node',
        loader: { '.js': 'jsx', '.jsx': 'jsx' },
        plugins: [stubPlugin],
        logOverride: { 'import-is-undefined': 'silent' },
        logLevel: 'silent',
    })
    const src = result.outputFiles[0].text
    return import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'))
}

export const pick = (mod) => mod.default ?? Object.values(mod)[0]


let derivations
async function derive() {
    if (!derivations) {
        const { deriveAuthVocabulary } = await loadModule(resolve(here, '..', 'src/patterns/deriveAuthVocabulary.js'))
        const { deriveAuthRules } = await loadModule(resolve(here, '..', 'src/patterns/deriveAuthRules.js'))
        const { PATTERN_ROW_DOMAIN } = await loadModule(resolve(here, '..', 'src/patterns/patternRow.domain.js'))
        const { declarationsOf } = await loadModule(resolve(here, '..', 'src/patterns/declarations.js'))
        derivations = { deriveAuthVocabulary, deriveAuthRules, PATTERN_ROW_DOMAIN, declarationsOf }
    }
    return derivations
}

/** The rows of the `formats` table for these entries (patterns/declarations.js). */
export async function declarationsOf(entries) {
    return (await derive()).declarationsOf(entries)
}

// A registry entry as registerPatternTypes builds it (patterns/registry.js), from loaded modules.
const entryFor = async (name, { formats = [], instance, publicRead, rulesOn, childRefs, defaultGrants }) => {
    const { deriveAuthVocabulary, deriveAuthRules, PATTERN_ROW_DOMAIN } = await derive()
    const loaded = []
    for (const rel of formats) loaded.push(pick(await loadModule(resolve(here, '..', rel))))
    const instanceFormat = instance ? pick(await loadModule(resolve(here, '..', instance))) : undefined
    const authVocabulary = deriveAuthVocabulary({ self: PATTERN_ROW_DOMAIN, instance: instanceFormat, formats: loaded })
    if (publicRead) authVocabulary.publicRead = true
    const authRules = deriveAuthRules({ instance: instanceFormat, formats: loaded })
    return { name, formats: loaded, instanceFormat, authVocabulary, authRules, rulesOn, childRefs, defaultGrants }
}

let builtIns
/** The built-in types' entries (loaded once per process). */
export function builtInEntries() {
    if (!builtIns) {
        builtIns = (async () => {
            const entries = []
            for (const [name, def] of Object.entries(BUILT_INS)) {
                const childRefs = CHILD_REFS[name] ? pick(await loadModule(resolve(here, '..', CHILD_REFS[name]))) : undefined
                entries.push(await entryFor(name, { ...def, childRefs }))
            }
            return entries
        })()
        builtIns.catch(() => { builtIns = null })
    }
    return builtIns
}

/** A host app's own types: `<file>` or `<type>=<file>`, paths from the current folder. */
export async function extraEntries(extras) {
    const { deriveAuthVocabulary, deriveAuthRules, PATTERN_ROW_DOMAIN } = await derive()
    const extraByType = new Map()
    for (const rel of extras) {
        // `<type>=<file>` names the pattern type; a bare file is named by its basename before the first dot
        const named = /^([A-Za-z0-9_-]+)=(.+)$/.exec(rel)
        const file = resolve(process.cwd(), named ? named[2] : rel)
        const type = named ? named[1] : file.split('/').pop().split('.')[0]
        const e = extraByType.get(type) || { formats: [], childRefs: undefined }
        if (/\.childRefs\.js$/.test(file)) e.childRefs = pick(await loadModule(file))
        else e.formats.push(pick(await loadModule(file)))
        extraByType.set(type, e)
    }
    const entries = []
    for (const [name, e] of extraByType) {
        const authVocabulary = deriveAuthVocabulary({ self: PATTERN_ROW_DOMAIN, formats: e.formats })
        entries.push({ name, formats: e.formats, authVocabulary, authRules: deriveAuthRules({ formats: e.formats }), childRefs: e.childRefs })
    }
    return entries
}

const hasKeys = (o) => !!o && Object.keys(o).length > 0

// registry.js withDefaultGrants: the type's grants for every group the row does not already name
function withDefaultGrants(authPermissions, defaults) {
    if (!hasKeys(defaults)) return authPermissions
    if (authPermissions != null && (typeof authPermissions !== 'object' || authPermissions['*'] !== undefined)) return authPermissions
    const own = authPermissions || {}
    return { ...own, groups: { ...defaults, ...(own.groups || {}) }, users: own.users || {} }
}

/** A new pattern row of a built-in type, stamped as registry.js stampPatternRow stamps it in the admin. */
export async function stampPatternRow(row) {
    const entry = (await builtInEntries()).find((e) => e.name === row?.pattern_type)
    if (!entry) return row
    const out = { ...row }
    if (entry.authVocabulary) out.authVocabulary = entry.authVocabulary
    if (entry.childRefs) out.childRefs = entry.childRefs
    if (entry.rulesOn !== 'site' && hasKeys(entry.authRules)) out.authRules = entry.authRules
    if (entry.defaultGrants) out.authPermissions = withDefaultGrants(row.authPermissions, entry.defaultGrants)
    return out
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    const at = process.argv.indexOf('--stamp')
    if (at < 0) { console.error('Usage: node scripts/format-entries.mjs --stamp \'{"pattern_type":"page"}\''); process.exit(1) }
    process.stdout.write(JSON.stringify(await stampPatternRow(JSON.parse(process.argv[at + 1] || '{}'))) + '\n')
}
