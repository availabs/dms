// Dates and small words the Access pages share.

const DAY = 24 * 60 * 60 * 1000

/** A stored timestamp as ms. SQLite hands back UTC text with no zone; Postgres an ISO string. */
export function toMs(v) {
    if (v == null) return null
    if (v instanceof Date) return v.getTime()
    const s = String(v)
    const ms = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s.replace(' ', 'T')}Z`)
    return Number.isNaN(ms) ? null : ms
}

/** "today", "3 days ago", "Aug 3", "Aug 3, 2025": a past moment, as a person would say it. */
export function ago(v, now = Date.now()) {
    const ms = toMs(v)
    if (ms == null) return null
    const days = Math.floor((now - ms) / DAY)
    if (days < 1) return 'today'
    if (days === 1) return 'yesterday'
    if (days < 30) return `${days} days ago`
    const d = new Date(ms)
    const sameYear = d.getFullYear() === new Date(now).getFullYear()
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })
}

export const isStale = (v, now = Date.now(), days = 90) => {
    const ms = toMs(v)
    return ms != null && now - ms > days * DAY
}

export const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : many}`

/** "Dec 10" for a 'YYYY-MM-DD' day. */
export const dayLabel = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** A round number at or above `n`, for a value axis. */
export function niceMax(n) {
    if (n <= 4) return 4
    const pow = 10 ** Math.floor(Math.log10(n))
    for (const step of [1, 2, 4, 5, 10]) if (step * pow >= n) return step * pow
    return 10 * pow
}

/** The group names a site made itself, apart from the two built-in grantees. */
export const BUILT_IN = ['public', 'authenticated']
