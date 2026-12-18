// Section and column shapes for the Deploys pages, after the Tickets pages' (src/plugins/qa/pages/helpers.js).
// Every style is one the library's default theme defines, so the pages need no theme of their own:
// - text: textSettings keys, which a Card cell's valueFontStyle reads (Card merges textSettings into its theme);
// - pills: the Pill theme's status styles;
// - bands: the LayoutGroup theme's `content`, and on the Overview three made from it (./theme.js).

export const T = { pageTitle: 'h4', cardTitle: 'h5', section: 'h6', body: 'bodySmall', strong: 'label', small: 'caption' }

// A deploy's status (History) and a target's (Overview), as pills; then dev's automatic deploys (Overview).
export const STATUS_PILL = {
  Live: 'status_go', Replaced: 'status', 'Rolled back': 'status_amber', Failed: 'status_brick', Built: 'status',
  Preview: 'status', 'Last deploy failed': 'status_brick', 'Not recorded': 'status',
  'Up to date': 'status_go', Waiting: 'status', Deploying: 'status_cobalt', Paused: 'status_amber',
  'Behind master': 'status_amber', 'On a branch': 'status_amber', 'Can’t check master': 'status_brick',
  '*': 'status',
}

// ── page parts ──
export const group = (name, index, displayName, theme = 'content') => ({ name, index, theme, position: 'content', displayName })
export const section = ({ trackingId, group, size = '1', type, data, ...frame }) => ({
  title: '', level: '0', group, trackingId, size, element: { 'element-type': type, 'element-data': data }, ...frame,
})
// A URL-bound page variable (a filter chip writes it; a list's filter reads it).
export const pageVariable = (id, searchKey) => ({ id, values: '', searchKey, useSearchParams: true })

// On the theme's own panel surface and rule line, so a dark theme carries them along.
const RULE = { color: 'var(--t-rule)' }
export const PANEL = { bg: 'bg-[var(--t-panel)]', border: { top: true, left: true, right: true, bottom: true, ...RULE }, radius: { tl: true, tr: true, bl: true, br: true } }
export const PANEL_TOP = { bg: 'bg-[var(--t-panel)]', border: { top: true, left: true, right: true, ...RULE }, radius: { tl: true, tr: true }, padding: { bottom: '0' } }
export const PANEL_MID = { bg: 'bg-[var(--t-panel)]', border: { left: true, right: true, ...RULE }, padding: { top: '0', bottom: '0' } }
export const PANEL_BOTTOM = { bg: 'bg-[var(--t-panel)]', border: { left: true, right: true, bottom: true, ...RULE }, radius: { bl: true, br: true }, padding: { top: '0' } }

// ── data ──
// One of the install's datasets as a section's source. Filter, sort and plain columns must be listed in
// `columns`, or the query uses a bare name and errors.
export const datasetSource = ({ app, pattern }, key, label, columns) => {
  const ref = pattern.deploys.datasets[key]
  return {
    isDms: true, app, type: ref.slug, name: `${pattern.name} — ${label}`,
    source_id: ref.source_id, view_id: ref.view_id,
    env: `${app}+${ref.slug}`, srcEnv: `${app}+${ref.slug}`,
    columns: columns.map((name) => ({ name, display_name: name, type: 'text' })),
  }
}
// A data section's element-data over `source`.
export const dataWrapper = (source) => ({ columns, filters = [], display = {} }) => JSON.stringify({
  externalSource: source, columns, filters: { op: 'AND', groups: filters },
  display: { usePagination: false, pageSize: 50, readyToLoad: true, fetchMode: 'smart', showAttribution: false, striped: false, ...display },
  data: [], join: { sources: {} },
})

// ── columns ──
// A row-level calc. No `fn`: a section mixing aggregate and row calcs never fetches.
export const rowCalc = (sql, alias, over = {}) => ({
  name: `${sql} as ${alias}`, type: 'calculated', normalName: alias, display_name: '', customName: '',
  show: true, formatFn: ' ', hideHeader: true, justify: 'left', ...over,
})
// An aggregate calc (fn "exempt").
export const aggCalc = (sql, alias, over = {}) => rowCalc(sql, alias, { fn: 'exempt', ...over })
// A value the cell above shows as its second line (subValueCol): in the query, with no cell of its own.
export const subline = (sql, alias) => rowCalc(sql, alias, { selectOnly: true })
export const staticCell = (name, value, over = {}) => ({ name, origin: 'static', staticValue: value, show: true, hideHeader: true, ...over })
// A Card of static cells alone draws a card per row of its dataset, so none over an empty one; this hidden
// aggregate makes its query return exactly one row.
export const ONE_ROW = aggCalc('count(*)::text', 'one_row', { selectOnly: true })
// A heading: a cell that hides its value and shows it as its own subline, the one slot that takes a text style
// whole. As a value, a heading token loses its size: the card's value class carries `text-sm`, a utility, and
// the heading classes (`t-display*`) sit in the components layer, so h4 to h6 all rendered at 14px (measured
// 2026-12-11). `agg`: in a ONE_ROW section, where a row calc would stop the query (see rowCalc).
export const titleCell = (sql, alias, style, { agg = false, ...over } = {}) =>
  (agg ? aggCalc : rowCalc)(sql, alias, { hideValue: true, subValueCol: alias, subValueFontStyle: style, ...over })
// A column heading: the card theme's header style, no value.
export const heading = (name, label, over = {}) => staticCell(name, '', { customName: label, hideHeader: false, hideValue: true, ...over })
export const pill = (sql, alias, over = {}) => rowCalc(sql, alias, {
  type: 'status_pill', origin: 'calculated-column', pillColors: STATUS_PILL, cellVAlign: 'center', ...over,
})

// ── SQL fragments ──
// Comma-free, since the query layer splits the SELECT list on commas, and free of the words it refuses
// (select, create, drop, update, delete, insert, alter, exec, union, cast: dms-server uda/utils.js
// sanitizeName), so casts are `::`.
export const field = (name) => `(data->>'${name}')`
export const blank = (f) => `(${f} is null or ${f} = '')`
const isTime = (f) => `${f} ~ '^[0-9]+-[0-9]+-[0-9]+T'`
// Text for an SQL string literal: no quotes, and no commas.
export const sqlText = (s) => `${s ?? ''}`.replace(/[',]/g, '')

// A commit as its first 7 characters, as git shows it. The section's data layer reads every value as JSON when
// it can (dataWrapper/getData.js cleanValue), so a prefix in number notation, digits, `e`, digits, would show
// as a number: 62886e5 as 6288600000, 0e13355 as 0. Such a commit shows up to its next letter (62886e5c), a
// longer prefix that is still the same commit to git.
const NUMBER_LIKE = "'^[0-9]+e[0-9]+$'"
export const short = (f) => {
  const seven = `substring(${f} from 1 for 7)`
  const letter = "'^[0-9]+e[0-9]*[a-f]'"
  return `(case when ${seven} ~ ${NUMBER_LIKE} and ${f} ~ ${letter} then substring(${f} from ${letter}) else ${seven} end)`
}
// The two commits as the mockups show them: each repo's name in small grey text over its short hash, a dot
// between the hashes, and who made each commit under it. Three rows of three tracks in a Card's cells grid
// (COMMIT_TRACKS): the names, the hashes, the authors; a row's other cells span them. A name or author is a cell
// that hides its value and shows it as its own subline, the one slot that takes a text style whole (a value's style
// mixes with the card's own value style, which keeps its colour).
// - `empty`: the SQL text shown when there's no dms-template commit.
// - `authors`: { template, dms }, the SQL of each commit's author (blank on deploys recorded before 2026-12-14).
// - `link`: link settings for the two hashes, to the Deploy page.
// 8rem: a hash, and an author's name on one line ("shaunaksangdod", "Ryan Dubowsky")
export const COMMIT_TRACKS = '8rem 1rem'
export function commitCells(prefix, template, dms, { empty = "'—'", authors = {}, link = {} } = {}) {
  const small = (key, sql, over = {}) => rowCalc(sql, `${prefix}_${key}`, {
    hideValue: true, subValueCol: `${prefix}_${key}`, subValueFontStyle: T.small, ...over,
  })
  const name = (key, text, f) => small(key, `(case when ${blank(f)} then '' else '${text}' end)`, { cellPaddingTop: 12 })
  const author = (key, f) => small(key, f ? `(case when ${blank(f)} then '' else ${f} end)` : `('')`, { cellPaddingRight: 8 })
  const hash = (key, sql, over = {}) => rowCalc(sql, `${prefix}_${key}`, { valueFontStyle: T.body, cellPaddingRight: 8, ...over })
  const spacer = (key) => staticCell(`${prefix}_${key}`, '', { hideValue: true })
  return {
    names: [name('tl', 'dms-template', template), spacer('sl'), name('dl', 'dms', dms)],
    hashes: [
      hash('th', `(case when ${blank(template)} then ${empty} else ${short(template)} end)`, link),
      hash('sp', `(case when ${blank(template)} or ${blank(dms)} then '' else '·' end)`),
      hash('dh', `(case when ${blank(dms)} then '' else ${short(dms)} end)`, link),
    ],
    authors: [author('ta', authors.template), spacer('sa'), author('da', authors.dms)],
  }
}
// A line under the commits: a cell spanning their three tracks that shows only its subline (none when empty).
export const commitNote = (sql, alias, over = {}) => rowCalc(sql, alias, {
  hideValue: true, subValueCol: alias, subValueFontStyle: T.small, cellSpan: 3, cellPaddingTop: 2, ...over,
})

// A stored time (ISO, UTC) as Eastern wall-clock time, "Dec 9 10:35 am ET", with the year when it isn't this
// one; '' for a value that isn't a time (casting one would fail the whole query).
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const ZONE = "'America/New_York'"
export function when(f) {
  const e = `((${f})::timestamptz at time zone ${ZONE})`
  const part = (unit) => `extract(${unit} from ${e})::int`
  const month = `(case ${part('month')} ${MONTHS.map((m, i) => `when ${i + 1} then '${m}'`).join(' ')} end)`
  const year = `(case when ${part('year')} <> extract(year from (now() at time zone ${ZONE}))::int then ' ' || ${part('year')}::text else '' end)`
  const hour = `((${part('hour')} + 11) % 12 + 1)::text`
  const minute = `substring((${e})::text from 15 for 2)`
  const ampm = `(case when ${part('hour')} < 12 then ' am' else ' pm' end)`
  return `(case when ${isTime(f)} then ${month} || ' ' || ${part('day')}::text || ${year} || ' ' || ${hour} || ':' || ${minute} || ${ampm} || ' ET' else '' end)`
}

// A stored time as Eastern wall-clock time of day, "4:21 pm ET": for a time within the last hours (a push, a deploy
// running). '' for a value that isn't a time.
export function clock(f) {
  const e = `((${f})::timestamptz at time zone ${ZONE})`
  const hour = `((extract(hour from ${e})::int + 11) % 12 + 1)::text`
  const ampm = `(case when extract(hour from ${e})::int < 12 then ' am' else ' pm' end)`
  return `(case when ${isTime(f)} then ${hour} || ':' || substring((${e})::text from 15 for 2) || ${ampm} || ' ET' else '' end)`
}

// A length of time in seconds as "12 min", "5 h" or "3 days".
const span = (s) => `(case when ${s} < 120 then '1 min' when ${s} < 3600 then floor(${s} / 60)::int::text || ' min' when ${s} < 172800 then floor(${s} / 3600)::int::text || ' h' else floor(${s} / 86400)::int::text || ' days' end)`
// How long from time `from` to time `to` (or now), '' unless both are times.
export const between = (from, to = null) => to
  ? `(case when ${isTime(from)} and ${isTime(to)} then ${span(`extract(epoch from ((${to})::timestamptz - (${from})::timestamptz))`)} else '' end)`
  : `(case when ${isTime(from)} then ${span(`extract(epoch from (now() - (${from})::timestamptz))`)} else '' end)`

// Seconds as "3m 24s" ("42s" under a minute; '—' when not recorded).
export const took = (f) => {
  const s = `(${f})::int`
  return `(case when ${f} ~ '^[0-9]+$' then (case when ${s} < 60 then ${s}::text || 's' else floor(${s} / 60)::int::text || 'm ' || (case when ${s} % 60 < 10 then '0' else '' end) || (${s} % 60)::text || 's' end) else '—' end)`
}

// A CASE over a column's values, `map` { value: label } (labels made SQL-safe); the value itself otherwise.
export const caseOf = (f, map = {}, otherwise = f) => {
  const entries = Object.entries(map)
  return entries.length ? `(case ${f} ${entries.map(([k, v]) => `when '${sqlText(k)}' then '${sqlText(v)}'`).join(' ')} else ${otherwise} end)` : otherwise
}

// ── rows read in the browser ──
const unwrap = (v) => (v && typeof v === 'object' && '$type' in v ? v.value : v)
// Every row of one of the install's datasets, `columns` only, through apiLoad (which skips falcor's cache).
// After the Tickets view's datasetRows (src/plugins/qa/datasets.js).
export async function datasetRows(apiLoad, app, ref, columns = []) {
  const format = { app, type: `${ref.slug}|${ref.view_id}:data`, env: `${app}+${ref.slug}`, view_id: ref.view_id }
  const length = +unwrap(await apiLoad({
    format,
    children: [{ type: () => {}, action: 'udaLength', path: '/', filter: { options: '{}' } }],
  }, '/')) || 0
  if (!length) return []
  const attributes = columns.map((c) => `data->>'${c}' as ${c}`)
  const nodes = await apiLoad({
    format,
    children: [{ type: () => {}, action: 'uda', path: '/', filter: { fromIndex: 0, toIndex: length - 1, options: '{}', attributes } }],
  }, '/')
  return (nodes || [])
    .filter((node) => node && Object.keys(node).length)
    .map((node) => Object.fromEntries(columns.map((c, j) => [c, unwrap(node[attributes[j]])])))
}
