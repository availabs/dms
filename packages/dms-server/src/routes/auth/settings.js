'use strict';
/**
 * THE ONE FLAG, and the one sentinel.
 *
 *     DMS_AUTH_MODE   what happens to a NO      log (default) | enforce
 *
 * `log` refuses nothing: every decision that would have been a NO is written to the console and the
 * access log (`report.js`). `enforce` makes the same decisions bite. Read per call, not at load, so a
 * test may set it after requiring this module.
 */

const { AsyncLocalStorage } = require('async_hooks');

// A request scope that makes every decision bite whatever the server's mode: a data type registered with
// `{ authMode: 'enforce' }` (plugins installed at run time, dms-plugin-system.md P0 finding 1) runs its routes in
// it, so new plugin code never ships under `log`. It can only tighten: there is no scope that loosens.
const enforceScope = new AsyncLocalStorage();

/** `log` (default) | `enforce`. An unrecognised value is `log` — the safe reading of a typo. */
function authMode() {
    if (enforceScope.getStore() === 'enforce') return 'enforce';
    return String(process.env.DMS_AUTH_MODE || 'log').toLowerCase() === 'enforce' ? 'enforce' : 'log';
}

/**
 * DMS_AUTH_ANON=enforce: a refusal of a SIGNED-OUT caller bites even under `log`. Default: the mode decides. It needs
 * no grants for the site's own people; anything a site means to accept signed out (a public form) needs its
 * `public` grant first. The access log lists what it would refuse: signed-out `would-deny` rows.
 */
const anonEnforced = () => String(process.env.DMS_AUTH_ANON || '').toLowerCase() === 'enforce';

/**
 * DMS_AUTH_SECTIONS=log: a section, or a page row asked for through the dataset routes, whose page the caller may
 * not read is served anyway and logged as a `would-deny`. Default: refused, whatever `DMS_AUTH_MODE` says, as the
 * page itself is. The way back if a site turns out to depend on such a read. Only the exact word `log` loosens it.
 */
const sectionsMode = () => (String(process.env.DMS_AUTH_SECTIONS || '').toLowerCase() === 'log' ? 'log' : 'enforce');

/** Runs `fn` (and everything it awaits or calls back) with every auth decision enforced. */
function withEnforcedAuth(fn) {
    return enforceScope.run('enforce', fn);
}

/**
 * The sentinel an edit returns when it changes nothing. A VALUE, not configuration: the routes
 * identity-compare it (`toWrite === NO_CHANGE`). A save with no changes is not an update, so it is
 * never judged (owner 2026-10-29).
 */
const NO_CHANGE = Symbol('no change');

module.exports = { authMode, anonEnforced, sectionsMode, withEnforcedAuth, NO_CHANGE };
