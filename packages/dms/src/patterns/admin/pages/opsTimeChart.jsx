import React from 'react'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { opsPageTheme } from './ops.theme'
import { yScale, xOf, labelIndexes, tickLabel, bucketLabel } from './opsChart'

// The Ops page's time charts (observability-e6b-ops-dashboard-improvements.md): buckets placed by time with gaps
// where nothing was recorded, lines (with a linear / log choice) or stacked bars, an alert line, a crosshair the page
// shares between charts, a click or a drag to narrow the page's window, and a table of the same numbers.
// E9 (observability-e9-ops-dashboard-round-2.md): `markers` (server starts: a release or a restart) placed by time, and
// `ghost`: one faint dashed line for the same time a week before, read from its own buckets, aligned by index.

export function OpsTimeChart({
    title, note, buckets, step, kind = 'lines', series, threshold = null, scaleToggle = false,
    hover = null, onHover, onNarrow, tickFormat = String, tooltipFoot, markers = [], onMarker, ghost = null,
}) {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...opsPageTheme, ...getComponentTheme(themeFromContext, 'admin.opsPage') }
    const [scale, setScale] = React.useState('linear')
    const [view, setView] = React.useState('chart')
    const [drag, setDrag] = React.useState(null)   // { a, b }: bucket indexes while the pointer is down
    const [own, setOwn] = React.useState(false)     // the pointer or focus is here: this chart shows the tooltip

    const n = buckets.length
    const span = n ? buckets[n - 1].t + step - buckets[0].t : 0
    const isLog = kind === 'lines' && scale === 'log'
    const valueOf = (s, row) => (row ? s.value(row) : null)
    const all = kind === 'bars'
        ? buckets.map(b => (b.row ? series.reduce((sum, s) => sum + (+s.value(b.row) || 0), 0) : null))
        : buckets.flatMap(b => series.map(s => valueOf(s, b.row)))
    const ghostAt = (i) => (ghost && ghost.buckets[i]?.row ? ghost.value(ghost.buckets[i].row) : null)
    const ghostVals = ghost ? buckets.map((_, i) => ghostAt(i)) : []
    const y = yScale(isLog ? 'log' : 'linear', all.concat(ghostVals), { include: threshold && isLog ? [threshold.value] : [] })
    const thresholdY = threshold ? y.of(threshold.value) : null
    const thresholdOn = thresholdY !== null && thresholdY >= 0
    const hi = hover !== null && hover < n ? hover : null

    const indexAt = (e) => {
        const b = e.currentTarget.getBoundingClientRect()
        return Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - b.left) / (b.width || 1)) * n)))
    }
    const narrow = (a, b) => {
        const lo = Math.min(a, b), top = Math.max(a, b)
        if (!onNarrow || (lo === 0 && top === n - 1)) return   // the whole window: nothing to narrow
        onNarrow(buckets[lo].t, buckets[top].t + step)
    }
    const handlers = {
        onPointerDown: (e) => {
            if (e.button !== 0 || !n) return
            e.currentTarget.setPointerCapture?.(e.pointerId)
            const i = indexAt(e)
            setDrag({ a: i, b: i })
        },
        onPointerMove: (e) => {
            if (!n) return
            const i = indexAt(e)
            setOwn(true)
            onHover(i)
            if (drag) setDrag(d => d && { ...d, b: i })
        },
        onPointerUp: () => { if (drag) { setDrag(null); narrow(drag.a, drag.b) } },
        onPointerCancel: () => setDrag(null),
        onPointerLeave: () => { setOwn(false); if (!drag) onHover(null) },
        onFocus: () => { setOwn(true); onHover(hover ?? n - 1) },
        onBlur: () => { setOwn(false); onHover(null) },
        onKeyDown: (e) => {
            if (e.key === 'Enter' && hi !== null) { e.preventDefault(); narrow(hi, hi); return }
            const stepBy = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
            if (!stepBy) return
            e.preventDefault()
            onHover(Math.max(0, Math.min(n - 1, (hover ?? n - 1) + stepBy)))
        },
    }

    // a line breaks where a bucket has no value; a lone point is drawn as a dot, or it wouldn't show at all
    const segments = (s) => {
        const out = []
        let cur = []
        buckets.forEach((b, i) => {
            const yy = y.of(valueOf(s, b.row))
            if (yy === null) { if (cur.length) out.push(cur); cur = [] } else cur.push([xOf(i, n), yy, i])
        })
        if (cur.length) out.push(cur)
        return out
    }
    const ghostSegs = () => {
        const out = []
        let cur = []
        ghostVals.forEach((v, i) => {
            const yy = y.of(v)
            if (yy === null) { if (cur.length > 1) out.push(cur); cur = [] } else cur.push(`${xOf(i, n)},${yy}`)
        })
        if (cur.length > 1) out.push(cur)
        return out
    }
    // a marker's x: by its time within the buckets' span (they cover [first bucket, last bucket + step))
    const markerX = (at) => (n ? ((at - buckets[0].t) / (n * step)) * 100 : null)
    const shownMarkers = markers.map(m => ({ ...m, x: markerX(m.at) })).filter(m => m.x !== null && m.x >= 0 && m.x <= 100)
    const barW = n ? (100 / n) * (n <= 120 ? 0.72 : 1) : 0
    const tipRows = [...series].reverse()   // top of the chart first: p99 over p50, the top of a stack first
    const dragLo = drag ? Math.min(drag.a, drag.b) : null
    const dragHi = drag ? Math.max(drag.a, drag.b) : null
    const unit = step >= 60 * 60 * 1000 ? 'hour' : 'minute'

    const seg = (value, options, set) => (
        <div className={t.rangeGroup} role='tablist'>
            {options.map(([k, label]) => (
                <button key={k} type='button' role='tab' aria-selected={value === k}
                    className={value === k ? t.rangeButtonOn : t.rangeButton} onClick={() => set(k)}>{label}</button>
            ))}
        </div>
    )

    return (
        <div className={t.cardPad}>
            <div className={t.chartHead}>
                <span className={t.cardTitle}>{title}</span>
                <span className={t.legend}>
                    {series.map(s => (
                        <span key={s.key} className={t.legendItem}>
                            <span className={kind === 'bars' ? t.legendBox : t.legendSwatch} style={{ background: s.color }} />{s.label}
                        </span>
                    ))}
                    {ghost && <span className={t.legendItem}><span className={t.legendGhost} />{ghost.label}</span>}
                    {shownMarkers.length > 0 && <span className={t.legendItem} title='Server starts: ▲ a new release, · a restart'><span className={t.legendMarker} />starts</span>}
                </span>
                <span className={t.spacer} />
                {scaleToggle && view === 'chart' && seg(scale, [['linear', 'linear'], ['log', 'log']], setScale)}
                {seg(view, [['chart', 'chart'], ['table', 'table']], setView)}
            </div>
            {note && <p className={t.cardNote}>{note}</p>}
            {threshold && !thresholdOn && view === 'chart' && <div className={t.thresholdAbove}>{`${threshold.label} ↑ above the chart${scaleToggle ? '; log scale shows it' : ''}`}</div>}

            {!n ? <div className={t.empty}>Nothing in this range.</div> : view === 'table' ? (
                <div className={t.chartTableWrap}>
                    <table className={t.table}>
                        <thead><tr>
                            <th className={t.th}>{unit}</th>
                            {tipRows.map(s => <th key={s.key} className={t.thRight}>{s.label}</th>)}
                            {tooltipFoot && <th className={t.th}></th>}
                        </tr></thead>
                        <tbody>
                            {buckets.filter(b => b.row).map(b => (
                                <tr key={b.t} className={t.tr}>
                                    <td className={t.tdMuted}>{bucketLabel(b.t, step)}</td>
                                    {tipRows.map(s => <td key={s.key} className={t.tdRight}>{s.format(s.value(b.row))}</td>)}
                                    {tooltipFoot && <td className={t.tdMuted}>{tooltipFoot(b.row)}</td>}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : (
                <>
                    <div className={t.chart}>
                        <div className={t.chartTicks}>
                            {y.ticks.map(v => <span key={v} className={t.chartTick} style={{ top: `${y.of(v)}%` }}>{tickFormat(v)}</span>)}
                        </div>
                        <div className={t.chartPlot}>
                            <svg className={t.chartSvg} viewBox='0 0 100 100' preserveAspectRatio='none' aria-hidden='true'>
                                {y.ticks.map(v => <line key={v} x1='0' x2='100' y1={y.of(v)} y2={y.of(v)} className={t.gridLine} strokeWidth='1' vectorEffect='non-scaling-stroke' />)}
                                {kind === 'bars' && buckets.map((b, i) => {
                                    if (!b.row) return null
                                    let bottom = 100
                                    return series.map(s => {
                                        const v = +s.value(b.row) || 0
                                        if (!v) return null
                                        const h = (v / y.top) * 100
                                        bottom -= h
                                        return <rect key={`${s.key}${i}`} x={(i * 100) / n + (100 / n - barW) / 2} width={barW} y={bottom} height={h}
                                            fill={s.color} opacity={hi === null || hi === i ? 1 : 0.55} />
                                    })
                                })}
                                {kind === 'lines' && series.map(s => segments(s).filter(p => p.length > 1).map((p, j) => (
                                    <polyline key={`${s.key}${j}`} points={p.map(([x, yy]) => `${x},${yy}`).join(' ')} fill='none' stroke={s.color}
                                        strokeWidth='2' strokeLinejoin='round' vectorEffect='non-scaling-stroke' />
                                )))}
                                {ghost && ghostSegs().map((p, j) => (
                                    <polyline key={`g${j}`} points={p.join(' ')} fill='none' className={t.ghostLine} strokeWidth='1.5'
                                        strokeDasharray='3 3' strokeLinejoin='round' vectorEffect='non-scaling-stroke' />
                                ))}
                                {shownMarkers.map(m => (
                                    <line key={`m${m.at}`} x1={m.x} x2={m.x} y1='0' y2='100' className={m.changed ? t.markerLineDeploy : t.markerLine}
                                        strokeWidth='1' strokeDasharray={m.changed ? undefined : '2 3'} vectorEffect='non-scaling-stroke' />
                                ))}
                                {thresholdOn && (
                                    <line x1='0' x2='100' y1={thresholdY} y2={thresholdY} className={t.thresholdLine} strokeWidth='1.5'
                                        strokeDasharray='5 4' vectorEffect='non-scaling-stroke' />
                                )}
                            </svg>
                            {kind === 'lines' && series.map(s => segments(s).filter(p => p.length === 1 || n < 30).flat().map(([x, yy, i]) => (
                                <span key={`${s.key}d${i}`} className={t.chartDot} style={{ background: s.color, left: `${x}%`, top: `${yy}%` }} />
                            )))}
                            {thresholdOn && <span className={t.thresholdLabel} style={{ top: `${thresholdY}%` }}>{threshold.label}</span>}
                            {drag && dragLo !== dragHi && (
                                <div className={t.chartBrush} style={{ left: `${(dragLo / n) * 100}%`, width: `${((dragHi - dragLo + 1) / n) * 100}%` }} />
                            )}
                            {hi !== null && (
                                <>
                                    <div className={t.chartCrosshair} style={{ left: `${xOf(hi, n)}%` }} />
                                    {kind === 'lines' && series.map(s => {
                                        const yy = y.of(valueOf(s, buckets[hi].row))
                                        return yy === null ? null : <span key={s.key} className={t.chartHoverDot} style={{ background: s.color, left: `${xOf(hi, n)}%`, top: `${yy}%` }} />
                                    })}
                                    {own && <div className={t.chartTip} style={xOf(hi, n) > 60 ? { right: `calc(${100 - xOf(hi, n)}% + 12px)` } : { left: `calc(${xOf(hi, n)}% + 12px)` }}>
                                        <div className={t.chartTipTime}>{bucketLabel(buckets[hi].t, step)}</div>
                                        {buckets[hi].row ? tipRows.map(s => (
                                            <div key={s.key} className={t.chartTipRow}>
                                                <span className={kind === 'bars' ? t.chartTipBox : t.chartTipKey} style={{ background: s.color }} />
                                                <span className={t.chartTipValue}>{s.format(s.value(buckets[hi].row))}</span>
                                                <span className={t.chartTipLabel}>{s.label}</span>
                                            </div>
                                        )) : <div className={t.chartTipLabel}>Nothing recorded</div>}
                                        {ghost && ghostAt(hi) !== null && (
                                            <div className={t.chartTipRow}>
                                                <span className={t.chartTipGhost} />
                                                <span className={t.chartTipValue}>{ghost.format(ghostAt(hi))}</span>
                                                <span className={t.chartTipLabel}>{ghost.label}</span>
                                            </div>
                                        )}
                                        {buckets[hi].row && tooltipFoot && <div className={t.chartTipFoot}>{tooltipFoot(buckets[hi].row)}</div>}
                                        {onNarrow && n > 1 && <div className={t.chartTipHint}>{`Click to narrow to this ${unit}, drag for a span`}</div>}
                                    </div>}
                                </>
                            )}
                            <div className={t.chartHit} tabIndex={0} role='img'
                                aria-label={`${title}. Arrow keys step through the ${unit}s, Enter narrows the page to one.`} {...handlers} />
                            {shownMarkers.map(m => (
                                <button key={`f${m.at}`} type='button' className={m.changed ? t.markerFlagDeploy : t.markerFlag} style={{ left: `${m.x}%` }}
                                    title={m.title} aria-label={m.title} onClick={() => onMarker && onMarker(m)}>{m.changed ? '▲' : '·'}</button>
                            ))}
                        </div>
                    </div>
                    <div className={t.chartX}>
                        {labelIndexes(n).map((i, j, list) => (
                            // the end labels sit inside the plot: the first starts at its bucket, the last ends at its
                            <span key={i} className={j === 0 && list.length > 1 ? t.chartXLabelStart : j === list.length - 1 && list.length > 1 ? t.chartXLabelEnd : t.chartXLabel}
                                style={j === 0 && list.length > 1 ? { left: 0 } : j === list.length - 1 && list.length > 1 ? { right: 0 } : { left: `${xOf(i, n)}%` }}>
                                {tickLabel(buckets[i].t, span)}
                            </span>
                        ))}
                    </div>
                </>
            )}
        </div>
    )
}

/** A small trend line or bar strip for a tile or a table row; null values are gaps. */
export function OpsSpark({ values = [], kind = 'line', color, className }) {
    const n = values.length
    if (!n || values.every(v => v === null || v === undefined)) return <span className={className} />
    const max = Math.max(0, ...values.filter(v => v !== null && v !== undefined).map(Number))
    const yOf = (v) => (max ? 21 - (+v / max) * 19 : 21)
    if (kind === 'bars') {
        const w = 100 / n
        return (
            <svg className={className} viewBox='0 0 100 22' preserveAspectRatio='none' aria-hidden='true'>
                {values.map((v, i) => (v ? <rect key={i} x={i * w + w * 0.1} width={w * 0.8} y={yOf(v)} height={22 - yOf(v)} fill={color} /> : null))}
            </svg>
        )
    }
    const segs = []
    let cur = []
    values.forEach((v, i) => {
        if (v === null || v === undefined) { if (cur.length) segs.push(cur); cur = [] } else cur.push(`${n > 1 ? (i / (n - 1)) * 100 : 50},${yOf(v)}`)
    })
    if (cur.length) segs.push(cur)
    return (
        <svg className={className} viewBox='0 0 100 22' preserveAspectRatio='none' aria-hidden='true'>
            {segs.map((p, i) => (p.length > 1
                ? <polyline key={i} points={p.join(' ')} fill='none' stroke={color} strokeWidth='1.5' strokeLinejoin='round' vectorEffect='non-scaling-stroke' />
                : <circle key={i} cx={p[0].split(',')[0]} cy={p[0].split(',')[1]} r='1.5' fill={color} />))}
        </svg>
    )
}
