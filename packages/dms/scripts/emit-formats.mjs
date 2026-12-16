#!/usr/bin/env node
/* global process, Buffer */
/**
 * Emit the format declarations of this client package — the rows of dms-server's `formats` table
 * (dms-server/src/routes/auth/formats.js; patterns/declarations.js for the shape) — for the server's
 * registration script, the table's only writer (no browser or CLI may write it; owner, 2026-11-06):
 *
 *     node scripts/emit-formats.mjs > formats.json
 *     node scripts/emit-formats.mjs --extra ../../../src/plugins/qa/qa.format.js > formats.json
 *     node ../dms-server/src/scripts/register-formats.js --db <config> --app <app> --file formats.json [--apply]
 *     dms formats diff formats.json          # what a site's stored rows differ in, read-only
 *
 * `register-formats.js` runs this itself when given no `--file`. A host app's own types come in with
 * `--extra <file>`: a format module registers under its basename before the first dot
 * (`qa.format.js` → `qa`), a `*.childRefs.js` module adds that type's childRefs. `--extra <type>=<file>`
 * names the pattern type outright, for a file whose name isn't its type (`sf2e=character.format.js`).
 *
 * The loading is scripts/format-entries.mjs (also used to stamp a pattern row outside the browser).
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

import { builtInEntries, extraEntries, declarationsOf } from './format-entries.mjs'

const args = process.argv.slice(2)
const extras = []
for (let i = 0; i < args.length; i++) {
    if (args[i] === '--extra') extras.push(args[++i])
    else { console.error(`Unknown argument: ${args[i]}`); process.exit(1) }
}

const entries = [...await builtInEntries(), ...await extraEntries(extras)]
process.stdout.write(JSON.stringify(await declarationsOf(entries), null, 2) + '\n')
