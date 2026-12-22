'use strict';
/**
 * Sign-in security for the Ops page and the alerts (plat_observability E9,
 * planning/tasks/current/observability-e9-ops-dashboard-round-2.md; NYS ITS #2 / #10 / #11 for the MitigateNY
 * remediation). Read from the auth database, where the sign-in lockout already writes every failure
 * (auth/handlers/auth.js login: `failed_logins` with the address, the account tried and a reason); nothing new is
 * recorded. Refused requests (401 / 403) are http_metrics' `refused`, already on the page's requests chart.
 *
 * report(authDb, { from, to, step }):
 *   failed, by reason (bad_password, unknown_user, locked_ip, locked_account), and per bucket of `step`;
 *   accounts tried (distinct), addresses, the busiest addresses with their reasons;
 *   locked: addresses and accounts refused while locked; signed_in: successful sign-ins in the window.
 * A failure has no site (it happens before the site is checked), so none of this is by app.
 *   top_accounts: the accounts tried most that EXIST in `users` now, with addresses, reasons and whether the lockout
 *   holds them now. Whatever else was typed in the email box is only counted, never shown: people type a password
 *   there by mistake. top_addresses gain `locked_now` too.
 * attempts(authDb, { from, to, ip | account }): one address's or one real account's failures, newest first; an
 *   account that doesn't exist shows as null.
 * recent(authDb, minutes): failures in the last `minutes`, with the busiest addresses (the alert's check).
 */

const MAX_ROWS = 50000;
const TOP = 10;
const REASONS = ['bad_password', 'unknown_user', 'locked_ip', 'locked_account'];
// the sign-in lockout's rule, mirrored from auth/handlers/auth.js (MAXIMUM_LOGIN_ATTEMPTS, LOCKOUT_INTERVAL) and
// auth/utils/queries.js: an address is locked by 5 failures of any reason in 30 minutes, an account by 5 real ones
const LOCK_AFTER = 5;
const LOCK_MS = 30 * 60 * 1000;
const ATTEMPTS_MAX = 200;

// the auth tables' timestamps: Postgres `timestamptz`; SQLite text 'YYYY-MM-DD HH:MM:SS' in UTC
const since = (db, ms) => (db.type === 'sqlite' ? new Date(ms).toISOString().slice(0, 19).replace('T', ' ') : new Date(ms).toISOString());
const toMs = (v) => {
    if (v instanceof Date) return v.getTime();
    const s = String(v || '');
    return /[zZ]|[+-]\d\d:?\d\d$/.test(s) ? Date.parse(s) : Date.parse(`${s.replace(' ', 'T')}Z`);
};

async function failures(db, from, to) {
    const { rows } = await db.query(
        `SELECT ip, user_email, reason, attempted_at FROM failed_logins WHERE attempted_at >= $1 AND attempted_at < $2
         ORDER BY attempted_at DESC LIMIT ${MAX_ROWS}`, [since(db, from), since(db, to)]);
    return rows.map(r => ({ ip: r.ip, email: r.user_email ? String(r.user_email).toLowerCase() : null, reason: REASONS.includes(r.reason) ? r.reason : 'other', t: toMs(r.attempted_at) }));
}

function summarize(list) {
    const byReason = Object.fromEntries([...REASONS, 'other'].map(r => [r, 0]));
    const ips = new Map();
    const accounts = new Set();
    const lockedIps = new Set(), lockedAccounts = new Set();
    for (const f of list) {
        byReason[f.reason]++;
        if (f.email) accounts.add(f.email);
        if (f.reason === 'locked_ip') lockedIps.add(f.ip);
        if (f.reason === 'locked_account' && f.email) lockedAccounts.add(f.email);
        const o = ips.get(f.ip) || { ip: f.ip, failed: 0, accounts: new Set(), reasons: {}, last: 0 };
        o.failed++;
        if (f.email) o.accounts.add(f.email);
        o.reasons[f.reason] = (o.reasons[f.reason] || 0) + 1;
        o.last = Math.max(o.last, f.t);
        ips.set(f.ip, o);
    }
    const top = [...ips.values()].sort((a, b) => b.failed - a.failed).slice(0, TOP)
        .map(o => ({ ip: o.ip, failed: o.failed, accounts: o.accounts.size, reasons: o.reasons, last: new Date(o.last).toISOString() }));
    return { failed: list.length, by_reason: byReason, accounts: accounts.size, addresses: ips.size, top_addresses: top,
        locked: { addresses: lockedIps.size, accounts: lockedAccounts.size } };
}

/** The emails of `list` that are accounts in `users` now (lower case). */
async function existing(db, emails) {
    const out = new Set();
    const all = [...new Set(emails.filter(Boolean))];
    for (let i = 0; i < all.length; i += 200) {
        const part = all.slice(i, i + 200);
        const { rows } = await db.query(`SELECT lower(email) AS email FROM users WHERE lower(email) IN (${part.map((_, k) => `$${k + 1}`).join(', ')})`, part);
        for (const r of rows) out.add(String(r.email));
    }
    return out;
}

/** Which of these addresses / accounts the lockout holds now (its own rule, over the last 30 minutes). */
async function lockedNow(db, { ips = [], emails = [], now = Date.now() }) {
    const recentList = await failures(db, now - LOCK_MS, now + 1000);
    const ipN = new Map(), emN = new Map();
    for (const f of recentList) {
        ipN.set(f.ip, (ipN.get(f.ip) || 0) + 1);
        if (f.email && (f.reason === 'bad_password' || f.reason === 'unknown_user')) emN.set(f.email, (emN.get(f.email) || 0) + 1);
    }
    return { ips: new Set(ips.filter(ip => (ipN.get(ip) || 0) >= LOCK_AFTER)), emails: new Set(emails.filter(e => (emN.get(e) || 0) >= LOCK_AFTER)) };
}

async function report(db, { from, to, step, now = Date.now() }) {
    const list = await failures(db, from, to);
    const series = new Map();
    const start = from - (from % step);
    for (const f of list) {
        const b = f.t - ((f.t - start) % step);
        const o = series.get(b) || { t: new Date(b).toISOString(), failed: 0, ...Object.fromEntries(REASONS.map(r => [r, 0])) };
        o.failed++;
        if (o[f.reason] !== undefined) o[f.reason]++;
        series.set(b, o);
    }
    let signedIn = null;
    try {
        const { rows } = await db.query('SELECT COUNT(1) AS n FROM logins WHERE created_at >= $1 AND created_at < $2', [since(db, from), since(db, to)]);
        signedIn = +rows[0].n;
    } catch { signedIn = null; }
    const sum = summarize(list);
    // the accounts tried most that exist
    const byEmail = new Map();
    for (const f of list) {
        if (!f.email) continue;
        const o = byEmail.get(f.email) || { account: f.email, failed: 0, ips: new Set(), reasons: {}, last: 0 };
        o.failed++; o.ips.add(f.ip); o.reasons[f.reason] = (o.reasons[f.reason] || 0) + 1; o.last = Math.max(o.last, f.t);
        byEmail.set(f.email, o);
    }
    const candidates = [...byEmail.values()].sort((a, b) => b.failed - a.failed).slice(0, 500);
    const real = await existing(db, candidates.map(o => o.account));
    const topAccounts = candidates.filter(o => real.has(o.account)).slice(0, TOP);
    const locks = await lockedNow(db, { ips: sum.top_addresses.map(a => a.ip), emails: topAccounts.map(o => o.account), now });
    return { ...sum,
        top_addresses: sum.top_addresses.map(a => ({ ...a, locked_now: locks.ips.has(a.ip) })),
        top_accounts: topAccounts.map(o => ({ account: o.account, failed: o.failed, addresses: o.ips.size, reasons: o.reasons,
            last: new Date(o.last).toISOString(), locked_now: locks.emails.has(o.account) })),
        truncated: list.length >= MAX_ROWS, signed_in: signedIn, step_ms: step,
        series: [...series.values()].sort((a, b) => (a.t < b.t ? -1 : 1)) };
}

/** One address's, or one real account's, failures in the window, newest first. */
async function attempts(db, { from, to, ip = null, account = null, limit = 100 }) {
    const n = Math.min(ATTEMPTS_MAX, Math.max(1, +limit || 100));
    if (!ip === !account) return { error: 'give an ip or an account' };
    if (account) {
        account = String(account).toLowerCase();
        if (!(await existing(db, [account])).has(account)) return { error: 'no such account' };
    }
    const { rows } = await db.query(
        `SELECT ip, user_email, reason, attempted_at FROM failed_logins
         WHERE attempted_at >= $1 AND attempted_at < $2 AND ${ip ? 'ip = $3' : 'lower(user_email) = $3'}
         ORDER BY attempted_at DESC LIMIT ${n + 1}`, [since(db, from), since(db, to), ip ? String(ip) : account]);
    const list = rows.map(r => ({ ip: r.ip, email: r.user_email ? String(r.user_email).toLowerCase() : null, reason: REASONS.includes(r.reason) ? r.reason : 'other', t: toMs(r.attempted_at) }));
    const real = await existing(db, list.map(f => f.email));
    return { rows: list.slice(0, n).map(f => ({ at: new Date(f.t).toISOString(), ip: f.ip, reason: f.reason,
        account: f.email && real.has(f.email) ? f.email : null, typed: !!f.email })), more: list.length > n };
}

async function recent(db, { minutes = 5, now = Date.now() } = {}) {
    const to = now - (now % 60000);
    return summarize(await failures(db, to - minutes * 60000, to));
}

module.exports = { report, recent, attempts, REASONS, LOCK_AFTER, LOCK_MS };
