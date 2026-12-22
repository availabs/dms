// The Ops page's time charts (opsTimeChart.jsx; observability-e6b-ops-dashboard-improvements.md): placing telemetry
// buckets by time, scales and labels. No React here, so the chart file stays a component-only module.

export const MINUTE = 60 * 1000
export const HOUR = 60 * MINUTE

/**
 * Every bucket of a window, in order, each `{ t, row }` with `row` null where the server returned nothing: the chart
 * places points by time and draws an empty bucket as a gap. `rows` carry `t` (ISO). Trailing empty buckets within two
 * steps of now are left out: their rows are written when the minute closes, so they are pending, not quiet.
 */
export function fillBuckets(rows, { from, to, step, now = Date.now() }) {
    if (!step || !Number.isFinite(from) || !Number.isFinite(to) || to <= from) return []
    const byT = new Map(rows.map(r => [Date.parse(r.t), r]))
    const start = from - (from % step)
    const out = []
    for (let t = start; t < to; t += step) out.push({ t, row: byT.get(t) || null })
    while (out.length > 1 && !out[out.length - 1].row && out[out.length - 1].t > now - 2 * step) out.pop()
    return out
}

/** A round top for a linear axis: 1, 2 or 5 × a power of ten, at least `max`. */
export function niceTop(max) {
    if (!(max > 0)) return 1
    const p = Math.pow(10, Math.floor(Math.log10(max)))
    for (const m of [1, 2, 5, 10]) if (m * p >= max) return m * p
    return 10 * p
}

/**
 * The y scale: `of(v)` → % from the top (null for a missing value), and the ticks. Linear runs 0 → a round top; log
 * runs from the floor (1 by default, or 0.1 below it) to the power of ten above the largest value, one tick a decade.
 */
export function yScale(kind, values, { include = [] } = {}) {
    const vals = values.filter(v => v !== null && v !== undefined && Number.isFinite(+v)).map(Number)
    const max = Math.max(0, ...vals, ...include.filter(v => Number.isFinite(v)))
    if (kind === 'log') {
        const positive = vals.filter(v => v > 0)
        const lo = Math.pow(10, Math.min(0, Math.floor(Math.log10(Math.min(1, ...(positive.length ? positive : [1]))))))
        const hi = Math.max(lo * 10, Math.pow(10, Math.ceil(Math.log10(Math.max(max, lo * 10)))))
        const span = Math.log10(hi) - Math.log10(lo)
        const of = (v) => (v === null || v === undefined || !Number.isFinite(+v) ? null : 100 - ((Math.log10(Math.max(lo, +v)) - Math.log10(lo)) / span) * 100)
        const ticks = []
        for (let e = Math.log10(lo); e <= Math.log10(hi) + 1e-9; e++) ticks.push(Math.pow(10, e))
        return { of, ticks, top: hi }
    }
    const top = niceTop(max)
    const of = (v) => (v === null || v === undefined || !Number.isFinite(+v) ? null : 100 - (+v / top) * 100)
    return { of, ticks: [0, top / 2, top], top }
}

/** The x position of bucket `i` of `n`, its centre, in %: lines and bars line up, so one crosshair serves both charts. */
export const xOf = (i, n) => (n ? ((i + 0.5) / n) * 100 : 50)

/** Up to five bucket indexes for x labels, evenly spread. */
export function labelIndexes(n) {
    if (n <= 1) return n ? [0] : []
    const k = Math.min(5, n)
    return [...new Set(Array.from({ length: k }, (_, i) => Math.round((i / (k - 1)) * (n - 1))))]
}

const pad = (n) => String(n).padStart(2, '0')
/** A bucket's time: the hour and minute inside one day, the date too beyond it. */
export function tickLabel(t, spanMs) {
    const d = new Date(t)
    const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`
    return spanMs <= 24 * HOUR ? hm : `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${hm}`
}

/** A bucket as a span: "Dec 20, 12:00–13:00". */
export function bucketLabel(t, step) {
    const a = new Date(t), b = new Date(t + step)
    const day = a.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    return `${day}, ${pad(a.getHours())}:${pad(a.getMinutes())}–${pad(b.getHours())}:${pad(b.getMinutes())}`
}

/** A window as a span: same day "Dec 20, 12:00–15:00", else both dates. */
export function windowLabel(from, to) {
    const a = new Date(from), b = new Date(to)
    const day = (d) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`
    return day(a) === day(b) ? `${day(a)}, ${hm(a)}–${hm(b)}` : `${day(a)} ${hm(a)} – ${day(b)} ${hm(b)}`
}

/** The bucket a narrowed window reads in: minutes up to 6 hours, hours beyond. */
export const stepFor = (spanMs) => (spanMs <= 6 * HOUR ? 'minute' : 'hour')

/** A change against the previous period: `{ text, dir }`, or null when there is nothing to compare. */
export function change(now, before) {
    if (now === null || now === undefined || before === null || before === undefined) return null
    const a = +now, b = +before
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null
    if (b === 0) return a === 0 ? { text: 'no change', dir: 0 } : { text: 'up from 0', dir: 1 }
    const pct = ((a - b) / Math.abs(b)) * 100
    if (Math.abs(pct) < 0.5) return { text: 'no change', dir: 0 }
    const ratio = a / b
    const text = pct >= 100 ? `↑ ${ratio.toFixed(ratio >= 10 ? 0 : 1)}×` : `${pct > 0 ? '↑' : '↓'} ${Math.round(Math.abs(pct))}%`
    return { text, dir: Math.sign(pct) }
}
