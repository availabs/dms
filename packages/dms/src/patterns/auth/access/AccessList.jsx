import React from 'react'
import { useNavigate } from 'react-router'
import { ThemeContext, getComponentTheme } from '../../../ui/useTheme'
import { accessTheme } from './access.theme'

const PAGE_SIZES = [25, 50, 100]

// The one list every Access page uses: a real <table>, so a screen reader hears columns and rows.
//
//   columns   [{ key, label, sort?: (row) => value, right?, render: (row) => node }]
//   rows      the items
//   rowKey    (row) => string
//   rowHref   (row) => path | null     the whole row opens it; the link in the first cell is the
//                                      keyboard stop, the row's click follows it
//   bands     [{ key, label, note?, test: (row) => boolean }]   problems first; a row joins the first
//                                      band it passes. Shown only under the default sort.
//   select    { selected: Set, onChange: (Set) => void, canSelect?: (row) => boolean }
//   selectionBar  node, shown beneath the table while something is selected
//   empty     what to say when nothing matches
//   noun      'person' | 'group' | 'site'   for the footer count
//
// Keyboard: Tab reaches each header's sort button (Enter / Space), each row's checkbox (Space) and
// link, then the pager and the selection bar, in that order.
export default function AccessList({ columns, rows, rowKey, rowHref, bands = null, select = null, selectionBar = null, empty = 'Nothing to show.', noun = 'row', nounPlural }) {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {}
    const t = { ...accessTheme, ...getComponentTheme(themeFromContext, 'auth.accessPages') }
    const navigate = useNavigate()
    const [sort, setSort] = React.useState(null)           // { key, dir } | null: the default order
    const [pageSize, setPageSize] = React.useState(PAGE_SIZES[0])
    const [page, setPage] = React.useState(0)

    const ordered = React.useMemo(() => {
        if (!sort) return rows
        const column = columns.find(c => c.key === sort.key)
        const value = (row) => { const v = column.sort(row); return typeof v === 'string' ? v.toLowerCase() : v }
        return [...rows].sort((a, b) => {
            const x = value(a), y = value(b)
            if (x == null && y == null) return 0
            if (x == null) return 1
            if (y == null) return -1
            return (x < y ? -1 : x > y ? 1 : 0) * (sort.dir === 'asc' ? 1 : -1)
        })
    }, [rows, sort, columns])

    // bands only under the default order: a chosen sort is the user's order, and a band would break it
    const grouped = React.useMemo(() => {
        if (sort || !bands) return [{ band: null, rows: ordered }]
        const rest = [...ordered]
        const out = []
        for (const band of bands) {
            const mine = rest.filter(band.test)
            if (!mine.length) continue
            for (const r of mine) rest.splice(rest.indexOf(r), 1)
            out.push({ band, rows: mine })
        }
        if (rest.length) out.push({ band: out.length ? { key: '_rest', label: 'Everything else' } : null, rows: rest })
        return out
    }, [ordered, bands, sort])

    const flat = grouped.flatMap(g => g.rows.map(row => ({ row, band: g.band })))
    const pages = Math.max(1, Math.ceil(flat.length / pageSize))
    const at = Math.min(page, pages - 1)
    const visible = flat.slice(at * pageSize, (at + 1) * pageSize)
    React.useEffect(() => { setPage(0) }, [rows.length, sort, pageSize])

    const selectable = select ? rows.filter(r => !select.canSelect || select.canSelect(r)) : []
    const allSelected = selectable.length > 0 && selectable.every(r => select.selected.has(rowKey(r)))
    const toggle = (key) => {
        const next = new Set(select.selected)
        if (next.has(key)) next.delete(key); else next.add(key)
        select.onChange(next)
    }
    const toggleAll = () => select.onChange(allSelected ? new Set() : new Set(selectable.map(rowKey)))
    const cycleSort = (key) => setSort(s => (!s || s.key !== key ? { key, dir: 'asc' } : s.dir === 'asc' ? { key, dir: 'desc' } : null))

    const span = columns.length + (select ? 1 : 0)
    const many = nounPlural || `${noun}s`
    let lastBand
    return (
        <div className={t.card}>
            <div className={t.tableScroll}>
                <table className={t.table}>
                    <thead>
                        <tr>
                            {select && (
                                <th scope="col" className={t.thSelect}>
                                    <input type="checkbox" className={t.checkbox} checked={allSelected} disabled={!selectable.length}
                                        onChange={toggleAll} aria-label={`Select every ${noun}`} />
                                </th>
                            )}
                            {columns.map(c => {
                                const on = sort && sort.key === c.key
                                return (
                                    <th key={c.key} scope="col" className={`${t.th} ${c.right ? t.thRight : ''}`}
                                        aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                                        {c.sort
                                            ? <button type="button" className={on ? t.sortButtonOn : t.sortButton} onClick={() => cycleSort(c.key)}>
                                                {c.label}{on ? <span aria-hidden="true">{sort.dir === 'asc' ? ' ↑' : ' ↓'}</span> : null}
                                            </button>
                                            : c.label}
                                    </th>
                                )
                            })}
                        </tr>
                    </thead>
                    <tbody>
                        {!visible.length && <tr><td colSpan={span} className={t.empty}>{empty}</td></tr>}
                        {visible.map(({ row, band }) => {
                            const key = rowKey(row)
                            const href = rowHref ? rowHref(row) : null
                            const selected = !!select && select.selected.has(key)
                            const head = band && band !== lastBand
                            lastBand = band
                            return (
                                <React.Fragment key={key}>
                                    {head && (
                                        <tr className={t.bandRow}>
                                            <th colSpan={span} scope="colgroup" className={t.bandCell}>
                                                {band.label}{band.note ? <span className={t.bandNote}>{band.note}</span> : null}
                                            </th>
                                        </tr>
                                    )}
                                    <tr className={selected ? t.rowSelected : t.row}
                                        style={href ? { cursor: 'pointer' } : undefined}
                                        onClick={href ? (e) => { if (!e.target.closest('a, button, input, select, label')) navigate(href) } : undefined}>
                                        {select && (
                                            <td className={t.tdSelect}>
                                                {(!select.canSelect || select.canSelect(row)) &&
                                                    <input type="checkbox" className={t.checkbox} checked={selected} onChange={() => toggle(key)} aria-label="Select this row" />}
                                            </td>
                                        )}
                                        {columns.map(c => <td key={c.key} className={`${t.td} ${c.right ? t.tdRight : ''}`}>{c.render(row)}</td>)}
                                    </tr>
                                </React.Fragment>
                            )
                        })}
                    </tbody>
                </table>
            </div>
            <div className={t.foot}>
                <span>
                    {flat.length ? `${at * pageSize + 1}–${Math.min(flat.length, (at + 1) * pageSize)} of ` : ''}
                    {flat.length.toLocaleString('en-US')} {flat.length === 1 ? noun : many}
                </span>
                <span className={t.footSpacer} />
                {flat.length > PAGE_SIZES[0] && (
                    <label>
                        Rows per page{' '}
                        <select value={pageSize} onChange={e => setPageSize(+e.target.value)}>
                            {PAGE_SIZES.map(n => <option key={n} value={n}>{n}</option>)}
                        </select>
                    </label>
                )}
                {pages > 1 && (
                    <span className={t.footButtons}>
                        <button type="button" className={t.sortButton} disabled={at === 0} onClick={() => setPage(at - 1)}>Previous</button>
                        <span>{at + 1} / {pages}</span>
                        <button type="button" className={t.sortButton} disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>Next</button>
                    </span>
                )}
            </div>
            {select && select.selected.size > 0 && selectionBar}
        </div>
    )
}
