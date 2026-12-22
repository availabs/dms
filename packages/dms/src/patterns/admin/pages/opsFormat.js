// The Ops page's number and time formats, shared by ops.jsx and opsCards.jsx (no React here).

export const num = (v) => (v === null || v === undefined || Number.isNaN(+v) ? '–' : (+v).toLocaleString())
export const short = (v) => {
    if (v === null || v === undefined) return '–'
    const n = +v
    if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`
    if (n >= 1e4) return `${Math.round(n / 1e3)}k`
    if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k`
    return String(Math.round(n * 100) / 100)
}
export const ms = (v) => {
    if (v === null || v === undefined) return '–'
    const n = +v
    if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)} s`
    if (n >= 10) return `${Math.round(n)} ms`
    return `${n.toFixed(1)} ms`
}
export const pct = (v, digits = 1) => (v === null || v === undefined ? '–' : `${(+v).toFixed(digits)}%`)
export const when = (iso) => {
    if (!iso) return '–'
    const d = new Date(iso)
    const ago = (Date.now() - d.getTime()) / 1000
    if (ago < 60) return 'just now'
    if (ago < 3600) return `${Math.round(ago / 60)} min ago`
    if (ago < 86400) return `${Math.round(ago / 3600)} h ago`
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
export const clock = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–')
export const hhmm = (iso) => (iso ? new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '–')
/** Seconds as a duration: "45 s", "12 min", "3.5 h", "2 d". */
export const dur = (s) => {
    if (s === null || s === undefined) return '–'
    const n = +s
    if (n < 90) return `${Math.round(n)} s`
    if (n < 5400) return `${Math.round(n / 60)} min`
    if (n < 172800) return `${(n / 3600).toFixed(n < 36000 ? 1 : 0)} h`
    return `${Math.round(n / 86400)} d`
}
export const bytes = (v) => {
    if (v === null || v === undefined) return '–'
    let n = +v
    const units = ['B', 'KB', 'MB', 'GB', 'TB']
    let i = 0
    while (Math.abs(n) >= 1024 && i < units.length - 1) { n /= 1024; i++ }
    return `${n.toFixed(Math.abs(n) >= 100 || i === 0 ? 0 : 1)} ${units[i]}`
}

// A level against an alert threshold (E8's): over it 'bad', over half of it 'warn'.
export const level = (v, limit) => (v === null || v === undefined || !limit ? 'na' : v > limit ? 'bad' : v > limit / 2 ? 'warn' : 'good')
export const PILL = { good: ['status_good', 'fine'], warn: ['status_warn', 'watch'], bad: ['status_bad', 'act'], na: ['status_na', '–'] }
