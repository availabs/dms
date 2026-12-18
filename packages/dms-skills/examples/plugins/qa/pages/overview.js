import { PAGE_STAGES } from '../ticketRecord'
import { hasOverviewCard, overviewCards } from '../tracking'
import {
  T, STAGE_SHORT, STAGE_RANK, OPEN, CLOSED, OPEN_STATUSES, st, sqlText, STATUS_PILL, SEV_PILL, PRIO_PILL, CATEGORY_PILL, OUTCOME_PILL, ticketFieldLabel,
  pagesSource, ticketsSource, historySource, coveredSitesSource, dataWrapper, joinDataset, calc, staticCell, PANEL, PANEL_TOP, PANEL_BOTTOM,
  group, section, pageVariable, fieldPills,
} from './helpers'

// The Overview, the install's home page (mockup: tessera design_system_v6 pages/qa-overview.html):
// a header with live figures, "How delivery works" (pages per stage, who does what), one group per
// covered sub-site its Configure row gives a card (its stage and tickets bars, then its pages) or per
// Overview group of them (the same bars over its sites, then a row per site), and Recent activity (the
// tickets' change history, activitySections below). The figures and Recent activity count every
// covered site, with a card or not.
// The look is the qa pattern's own styles (qa.theme.js). Data shapes are ported from
// build_cr_overview.mjs. `ctx` is the Tickets page's plus `datasets` and `sites`: the enabled rows of
// the install's covered-sites dataset, or null until they've loaded.
// The install's switches (`ctx.features`) decide the page parts: without a page inventory, no page
// figures and no per-site page tables (a site is its tickets bar); without page stages, no "How
// delivery works", client-accepted figure, stage bars or Stage column.

// Who does what at each stage: the library's default wording (TransportNY's), install-editable later.
const STAGE_ROLE = {
  Proposed: ['product', 'scope the stories'], Design: ['design', 'design the page'], Implemented: ['our team', 'build the page'],
  QA: ['our team', 'test and fix'], 'Dev Acceptance': ['our team', 'internal sign-off'], 'Client Acceptance': ['you', 'review and approve'],
}
// A stage's flow-step dot and bar segment (qa.theme.js qa_stage_* keys: the accent ramp)
const STAGE_KEY = {
  Proposed: 'qa_stage_proposed', Design: 'qa_stage_design', Implemented: 'qa_stage_implemented',
  QA: 'qa_stage_qa', 'Dev Acceptance': 'qa_stage_dev', 'Client Acceptance': 'qa_stage_client',
}
// A stage as the site legend reads it ("1 built · 1 in QA · 1 client accepted")
const STAGE_PHRASE = {
  Proposed: 'proposed', Design: 'design', Implemented: 'built', QA: 'in QA', 'Dev Acceptance': 'dev sign-off', 'Client Acceptance': 'client accepted',
}

// The covered sites' short keys, as a filter value: every figure and list on the Overview counts only
// the install's covered sites, never rows left from a site that was switched off. Until the sites load,
// and when none is covered, it's a value no short key can be (configure.js KEY_RE), so nothing counts.
const coveredKeys = (ctx) => ctx.sites?.length ? ctx.sites.map((site) => `${site.surface}`) : ['(none)']

export function overviewPage(ctx) {
  const dwPages = dataWrapper(pagesSource(ctx))
  const dwTickets = dataWrapper(ticketsSource(ctx))
  const ticketsByPage = joinDataset(ctx, ctx.tickets, 't', ['page_key', 'status', 'severity'], [['page_key', 'page_key']])
  const AGG = {
    usePagination: false, pageSize: 1, fetchMode: 'smart', cardBorder: false, headerValueLayout: 'col',
    cellsRowGap: 0, cellsColumnGap: 0, cardsPadding: 0,
  }
  const agg = (sql, alias, over = {}) => calc(sql, alias, { hideHeader: true, normalName: alias, ...over })
  const stageCount = (stage) => `(count(*) filter (where (data->>'stage') = '${stage}'))::text`
  // A Card of static cells alone draws one card per row of its dataset, so none over an empty one;
  // this hidden aggregate makes the query return exactly one row.
  const ONE_ROW = agg('count(*)::text as one_row', 'one_row', { selectOnly: true })
  const pagesOn = ctx.features.has('page_inventory')
  const stagesOn = ctx.features.has('page_stages')
  const G = { hdr: 'overview_header', how: 'overview_stages', end: 'overview_activity' }
  const sites = ctx.sites || []
  const cardSites = sites.filter(hasOverviewCard)
  const noSites = Boolean(ctx.sites) && !sites.length
  const byCovered = [{ col: 'surface', op: 'filter', value: coveredKeys(ctx) }]
  const groups = [
    group(G.hdr, 0, 'Header', 'qa_header'),
    // the stages, or the no-sites note when stages are off
    ...(stagesOn || noSites ? [group(G.how, 1, stagesOn ? 'How delivery works' : 'Sites', 'qa_content')] : []),
  ]
  const S = []

  // ── header band: crumb; title + sites line | the figures (pages, then tickets: two datasets, two Cards) ──
  S.push(section({
    trackingId: 'qa_overview_crumb', group: G.hdr, type: 'Card', padding: { top: '0', bottom: '2' },
    data: dwTickets({
      columns: [staticCell('crumb', `${ctx.pattern.name}  /  Overview`, { valueFontStyle: T.crumb }), ONE_ROW],
      display: { ...AGG, cardStyle: 'qa_header', cellsGridSize: 1 },
    }),
  }))
  // with how many have a card below, when not all do
  const cardsNote = cardSites.length === sites.length ? ''
    : cardSites.length ? ` · ${cardSites.length} shown below` : ' · site cards are picked on Configure'
  const sitesLine = ctx.sites
    ? (sites.length ? `${sites.length} site${sites.length === 1 ? '' : 's'} covered${pagesOn ? " · pages join as they're published" : ''}${cardsNote}` : 'No sites covered yet')
    : ''
  S.push(section({
    // wider when there are no page figures beside it
    trackingId: 'qa_overview_title', group: G.hdr, size: pagesOn ? '1/3' : '2/3', type: 'Card', padding: { top: '0', bottom: '0' },
    data: dwTickets({
      columns: [
        staticCell('title', 'Overview', { valueFontStyle: T.pageTitle }),
        staticCell('sites', sitesLine, { valueFontStyle: T.body, cellPaddingTop: 2 }),
        ONE_ROW,
      ],
      display: { ...AGG, cardStyle: 'qa_header', cellsGridSize: 1 },
    }),
  }))
  // a figure over its label; the second of a pair opens with a rule
  const figure = (sql, alias, label, over = {}) => calc(sql, label, {
    normalName: alias, valueFontStyle: T.cardTitle, headerFontStyle: T.eyebrow, hideHeader: false,
    cellPaddingTop: 10, cellPaddingBottom: 10, cellPaddingLeft: 16, cellPaddingRight: 16, ...over,
  })
  const FIGS = { ...AGG, cardStyle: 'qa_header', cellsGridSize: 2, reverse: true }
  if (pagesOn) {
    S.push(section({
      trackingId: 'qa_overview_page_counts', group: G.hdr, size: '1/3', type: 'Card', ...PANEL, padding: { top: '0', bottom: '0' },
      data: dwPages({
        columns: [
          figure('count(*)::text as n_pages', 'n_pages', 'pages tracked'),
          ...(stagesOn ? [figure(`${stageCount('Client Acceptance')} as n_accepted`, 'n_accepted', 'client accepted', { cellBorderLeft: true })] : []),
        ],
        filters: byCovered,
        display: { ...FIGS, cellsGridSize: stagesOn ? 2 : 1 },
      }),
    }))
  }
  S.push(section({
    trackingId: 'qa_overview_ticket_counts', group: G.hdr, size: '1/3', type: 'Card', ...PANEL, padding: { top: '0', bottom: '0' },
    data: dwTickets({
      columns: [
        figure(`(count(*) filter (where ${st()} in ${OPEN}))::text as n_open`, 'n_open', 'open tickets'),
        figure(`(count(*) filter (where ${st()} in ${OPEN} and data->>'severity' = 'Blocker'))::text as n_blocker`, 'n_blocker', 'blockers', { cellBorderLeft: true }),
      ],
      filters: byCovered,
      display: FIGS,
    }),
  }))

  // ── how delivery works: one step per stage (its live page count), who does it and what ──
  if (stagesOn) S.push(section({
    trackingId: 'qa_overview_stages', group: G.how, type: 'Card', ...PANEL,
    data: dwPages({
      columns: [
        staticCell('how_title', 'How delivery works', { valueFontStyle: T.cardTitle, cellSpan: 4, cellPaddingBottom: 14 }),
        staticCell('how_cap', 'pages by stage', { valueFontStyle: T.eyebrow, cellSpan: 2, justify: 'right', cellPaddingTop: 6 }),
        ...PAGE_STAGES.map((stage) => calc(`${stageCount(stage)} as n_${STAGE_SHORT[stage]}`, stage, {
          type: 'flow_step', stepColor: STAGE_KEY[stage], stepNote: STAGE_ROLE[stage].join(' · '), hideHeader: true,
          normalName: `n_${STAGE_SHORT[stage]}`, ...(stage === 'Client Acceptance' ? { stepTint: true } : {}),
        })),
      ],
      filters: byCovered,
      display: { ...AGG, cardStyle: 'qa_summary', cellsGridSize: 6, cellsColumnGap: 8, cardsPadding: 20 },
    }),
  }))

  // ── no sites yet: say so, and where to turn one on ──
  if (noSites) {
    const after = pagesOn ? 'Its published pages join on their own; nothing on the site changes.' : 'Its pages then show Report an issue.'
    S.push(section({
      trackingId: 'qa_overview_no_sites', group: G.how, type: 'Card', ...PANEL,
      data: dwTickets({
        columns: [
          staticCell('ns_title', 'No sites covered yet', { valueFontStyle: T.cardTitle }),
          staticCell('ns_body', `Turn a site on in the install's Configure tab (admin pages). ${after}`,
            { valueFontStyle: T.body, cellPaddingTop: 6 }),
          ONE_ROW,
        ],
        display: { ...AGG, cardStyle: 'qa_summary', cellsGridSize: 1, cardsPadding: 24 },
      }),
    }))
  }

  // ── one group per card (tracking.js overviewCards): a covered site with a card, or an Overview group of
  // them. Header (identity + stage bar | tickets bar), then its rows: a site's pages, a group's sites
  // (groupSitesSection below). The band is the card (qa_site), collapsible and collapsed at first: the
  // header stays, the rows open from the corner toggle. Without a page inventory a site has no table,
  // so nothing to collapse, and its header is its name beside its tickets bar; a group keeps its rows. ──
  const cards = overviewCards(sites)
  const groupKeys = new Set()
  cards.forEach((card, i) => {
    const site = card.sites[0]
    const keys = card.sites.map((s) => `${s.surface}`)
    // a site's card is keyed by its short key, a group's by its name (`_2` on, when two names read the same)
    let key = `${site.surface}`.replace(/[^a-z0-9_]/gi, '_')
    if (card.group) {
      const base = card.group.toLowerCase().replace(/[^a-z0-9_]/g, '_')
      key = base
      for (let n = 2; groupKeys.has(key); n++) key = `${base}_${n}`
      groupKeys.add(key)
      key = `group_${key}`
    }
    const g = card.group ? `overview_${key}` : `overview_site_${key}`
    const title = card.group || site.surface_label || site.surface
    groups.push({ ...group(g, 2 + i, title, 'qa_site'), ...(pagesOn || card.group ? { collapsible: true, startCollapsed: true } : {}) })
    const bySite = [{ col: 'surface', op: 'filter', value: keys }]
    const LINE = { color: 'var(--t-rule)' }
    const name = staticCell('ttl', title, { valueFontStyle: T.cardTitle })
    // a site's short key, or a group's site count, before the page count
    const lead = card.group ? `${keys.length} site${keys.length === 1 ? '' : 's'}` : sqlText(site.surface)
    // its page count, then (with stages) the stage bar beside it; the bar reads sibling count
    // columns, and its legend is the breakdown
    const siteColumns = !pagesOn ? [name, ...(card.group ? [staticCell('meta', lead, { valueFontStyle: T.mono })] : []), ONE_ROW] : [
      name,
      ...(stagesOn ? [staticCell('s_lbl', 'stages', { valueFontStyle: T.eyebrow, cellPaddingTop: 4 })] : []),
      agg(`('${lead} · ' || count(*) || ' page' || (case when count(*) = 1 then '' else 's' end)) as meta`, 'meta', { valueFontStyle: T.mono }),
      ...(stagesOn ? [
        ...PAGE_STAGES.map((stage) => agg(`${stageCount(stage)} as seg_${STAGE_SHORT[stage]}`, `seg_${STAGE_SHORT[stage]}`, { selectOnly: true })),
        agg('count(*)::text as bar_total', 'bar_total', {
          type: 'stacked_bar', cellPaddingTop: 6,
          segments: PAGE_STAGES.map((stage) => ({ col: `seg_${STAGE_SHORT[stage]}`, label: STAGE_PHRASE[stage], color: STAGE_KEY[stage] })),
        }),
      ] : []),
    ]
    // the header's two halves sit side by side in the card, and no section in the card has a gutter
    // (the card's own width allows for it, qa.theme.js qa_site); equal heights
    S.push(section({
      trackingId: `qa_overview_${key}_title`, group: g, size: '2/3', type: 'Card', height: 'fill', showWhenCollapsed: true,
      padding: { top: '0', right: '0', bottom: '0', left: '0' },
      data: (pagesOn ? dwPages : dwTickets)({
        columns: siteColumns,
        filters: bySite,
        display: stagesOn
          ? { ...AGG, cardStyle: 'qa_summary', cellsGridSize: 2, cellsTracksTemplate: 'minmax(0,1fr) minmax(0,1.1fr)', cellsColumnGap: 24, cardsPadding: 20 }
          : { ...AGG, cardStyle: 'qa_summary', cellsGridSize: 1, cardsPadding: 20 },
      }),
    }))
    S.push(section({
      trackingId: `qa_overview_${key}_tickets`, group: g, size: '1/3', type: 'Card', height: 'fill', showWhenCollapsed: true,
      padding: { top: '0', right: '0', bottom: '0', left: '0' },
      data: dwTickets({
        columns: [
          staticCell('t_lbl', 'tickets', { valueFontStyle: T.eyebrow, cellPaddingTop: 4 }),
          agg(`(count(*) filter (where ${st()} in ${CLOSED}))::text as seg_done`, 'seg_done', { selectOnly: true }),
          agg(`(count(*) filter (where ${st()} in ${OPEN} or ${st()} is null))::text as seg_open`, 'seg_open', { selectOnly: true }),
          agg('count(*)::text as tix_total', 'tix_total', {
            type: 'stacked_bar', cellPaddingTop: 6,
            segments: [{ col: 'seg_done', label: 'done', color: 'qa_tix_done' }, { col: 'seg_open', label: 'open', color: 'qa_tix_open' }],
            emptyText: 'no tickets yet',
          }),
        ],
        filters: bySite,
        display: { ...AGG, cardStyle: 'qa_summary', cellsGridSize: 1, cardsPadding: 20 },
      }),
    }))
    // a group's rows: its sites (groupSitesSection below)
    if (card.group) S.push(groupSitesSection(ctx, { key, grp: g, keys, pagesOn, stagesOn }))
    // Each page with its open-ticket count, read live: the tickets join on page_key and the rows
    // group by page (TransportNY's sync stored this count as `open_bugs`). Joined, so every
    // column is alias-prefixed (joinDataset). In stage order with stages, else by name.
    else if (pagesOn) S.push(section({
      trackingId: `qa_overview_${key}_pages`, group: g, type: 'Spreadsheet',
      border: { top: true, ...LINE }, padding: { top: '0', right: '0', left: '0' },
      data: dwPages({
        columns: [
          // stage order, without a stored stage_order; an aggregate, as the rows are grouped
          ...(stagesOn ? [{ name: `min${STAGE_RANK} as stage_rank`, type: 'calculated', normalName: 'stage_rank', display_name: '', customName: '', show: true, fn: 'exempt', formatFn: ' ', hideHeader: true, size: 0, sort: 'asc' }] : []),
          {
            name: 'ds.name', customName: 'Page', show: true, group: true, justify: 'left', isLink: true, location: `${ctx.baseUrl}/page?key=`, searchParamsCol: 'ds.page_key',
            size: 220, stretch: true, valueFontStyle: T.strong, ...(stagesOn ? {} : { sort: 'asc' }),
          },
          // a blank header: an empty customName falls back to the column name
          { name: 'ds.route', customName: ' ', show: true, group: true, justify: 'left', size: 180, valueFontStyle: T.mono },
          ...(stagesOn ? [{ name: 'ds.stage', customName: 'Stage', type: 'stage_progress', stages: PAGE_STAGES, activeStyle: 'qa_ramp', show: true, group: true, justify: 'left', size: 210 }] : []),
          // an open count, '—' for none
          calc(`(case when (count(*) filter (where t.data->>'status' in ${OPEN})) = 0 then '—' else (count(*) filter (where t.data->>'status' in ${OPEN}))::text end) as open_n`,
            'open_n', { customName: 'Open tickets', justify: 'right', size: 130, valueFontStyle: T.body }),
          { name: 'ds.url', customName: ' ', show: true, group: true, justify: 'right', isLink: true, isLinkExternal: true, searchParams: 'none', linkText: 'view ↗', size: 80, valueFontStyle: T.link },
          // fetched for the Page link's searchParamsCol; zero width, like stage_rank
          { name: 'ds.page_key', customName: '', show: true, group: true, hideHeader: true, size: 0 },
          // Not shown; listed so the site filter resolves. Under a join a filter column must be
          // one of the section's columns, alias-prefixed: a bare `surface` compiles to an ambiguous
          // data->>'surface', and an unlisted `ds.surface` reaches the server as is.
          { name: 'ds.surface', show: false },
        ],
        filters: [{ col: 'ds.surface', op: 'filter', value: [site.surface] }],
        join: ticketsByPage,
        // fixed widths, so the two helper columns stay at zero width
        display: { usePagination: true, pageSize: 10, fetchMode: 'smart', autoResize: false, tableStyle: 'qa_list' },
      }),
    }))
  })

  // ── recent activity: the tickets' change history (activitySections below); without a history
  // dataset, a note that set-up turns it on ──
  groups.push(group(G.end, 2 + cards.length, 'Recent activity', 'qa_content_end'))
  if (ctx.datasets.history) {
    S.push(...activitySections(ctx, G.end))
  } else {
    S.push(section({
      trackingId: 'qa_overview_activity', group: G.end, type: 'Card',
      data: dwTickets({
        columns: [
          staticCell('a_title', 'Recent activity', { valueFontStyle: T.cardTitle }),
          staticCell('a_tag', 'needs set-up', { type: 'status_pill', pillColors: { 'needs set-up': 'qa_planned' }, cellVAlign: 'center' }),
          staticCell('a_fill', ''),
          staticCell('a_note', "Tickets filed and their status changes list here once the install's change history is on: finish set-up on the install's datasets card (admin pages).",
            { valueFontStyle: T.small, cellSpan: 3, cellPaddingTop: 6 }),
          ONE_ROW,
        ],
        display: {
          ...AGG, cardStyle: 'qa_planned', cardBorder: true, cellsGridSize: 3, cellsTracksTemplate: 'max-content max-content minmax(0,1fr)',
          cellsColumnGap: 8, cardsPadding: 20,
        },
      }),
    }))
  }

  return {
    title: 'Overview', url_slug: 'overview', index: 0, section_groups: groups, sections: S,
    filters: ctx.datasets.history ? ACTIVITY_FILTERS.map(([key]) => pageVariable(`qa-overview-${key}`, key)) : [],
  }
}

// The activity filters: each chip writes a URL page variable (its key, the tickets column it lists),
// and the list filters the column beside it. Status filters the status a row changed TO.
const ACTIVITY_FILTERS = [['surface', 't.surface'], ['page_name', 't.page_name'], ['category', 't.category'], ['status', 'ds.new_value']]

// A row-level calc (no fn: a mix of aggregate and row calcs never fetches, helpers.js calc).
const rowCalc = (sql, alias, over = {}) => ({
  name: `${sql} as ${alias}`, type: 'calculated', normalName: alias, display_name: '', customName: '',
  show: true, formatFn: ' ', hideHeader: true, justify: 'left', ...over,
})

// A group card's rows: one per site in the group, in Configure's order, with its pages (and client
// accepted, with stages) and its open tickets. It reads the covered-sites rows (`ds`, one per site, so a
// site with no pages yet still has its row) with the pages (`p`) and tickets (`t`) left-joined on the
// short key. Each site's joined rows are its pages times its tickets, so every count is distinct. The
// site's name opens its tickets on the Tickets page (`?surface=`); its open count opens them at Open,
// and counts what that shows (the header's open statuses).
function groupSitesSection(ctx, { key, grp, keys, pagesOn, stagesOn }) {
  const dwSites = dataWrapper(coveredSitesSource(ctx))
  const tickets = `${ctx.baseUrl}/tickets?`
  // a count, '—' for none (a table cell shows a bare 0 as blank)
  const count = (sql, alias, label, over = {}) => calc(`(case when (${sql}) = 0 then '—' else (${sql})::text end) as ${alias}`, alias, {
    customName: label, justify: 'right', size: 120, valueFontStyle: T.body, ...over,
  })
  return section({
    trackingId: `qa_overview_${key}_sites`, group: grp, type: 'Spreadsheet',
    border: { top: true, color: 'var(--t-rule)' }, padding: { top: '0', right: '0', left: '0' },
    data: dwSites({
      columns: [
        // Configure's order (the sites' place in `keys`), without a numeric sort_order; an aggregate, as
        // the rows are grouped
        {
          name: `min(case ds.data->>'surface' ${keys.map((k, i) => `when '${sqlText(k)}' then ${i + 1}`).join(' ')} else 0 end) as site_rank`,
          type: 'calculated', normalName: 'site_rank', display_name: '', customName: '', show: true, fn: 'exempt', formatFn: ' ', hideHeader: true, size: 0, sort: 'asc',
        },
        // fetched for the links' searchParamsCol and the filter; zero width, like site_rank. First, not last:
        // a header cell keeps its padding, which past the last column widens the table into a scrollbar
        { name: 'ds.surface', customName: '', show: true, group: true, hideHeader: true, size: 0 },
        {
          name: 'ds.surface_label', customName: 'Site', show: true, group: true, justify: 'left', isLink: true, location: `${tickets}surface=`, searchParamsCol: 'ds.surface',
          size: 220, stretch: true, valueFontStyle: T.strong,
        },
        ...(pagesOn ? [count('count(distinct p.id)', 'n_pages', 'Pages')] : []),
        ...(stagesOn ? [count("count(distinct p.id) filter (where p.data->>'stage' = 'Client Acceptance')", 'n_accepted', 'Client accepted', { size: 150 })] : []),
        count(`count(distinct t.id) filter (where t.data->>'status' in ${OPEN})`, 'open_n', 'Open tickets', {
          size: 130, isLink: true, location: `${tickets}status=${OPEN_STATUSES.join('|||')}&surface=`, searchParamsCol: 'ds.surface',
        }),
        // Not shown; listed so the filter resolves (a joined section's filter columns are its own, alias-prefixed)
        { name: 'ds.enabled', show: false },
      ],
      filters: [{ col: 'ds.surface', op: 'filter', value: keys }, { col: 'ds.enabled', op: 'filter', value: ['yes'] }],
      join: {
        ...(pagesOn ? joinDataset(ctx, ctx.datasets.pages, 'p', ['surface', 'stage'], [['surface', 'surface']]) : {}),
        ...joinDataset(ctx, ctx.tickets, 't', ['surface', 'status'], [['surface', 'surface']]),
      },
      // fixed widths, so the two helper columns stay at zero width
      display: { usePagination: true, pageSize: 25, fetchMode: 'smart', autoResize: false, tableStyle: 'qa_list' },
    }),
  })
}

// Recent activity: every ticket filed and every change to its tracked fields after (status,
// severity, priority, category, assignee, outcome: datasets.js QA_TRACKED_COLUMNS), newest first, 10
// a page. It reads the install's change history (the server writes it on each create and edit),
// joined to the tickets (`t`) for the number, title, site, page and category, and keeps to the
// tickets of the covered sites, as the site cards above do. A create writes a row per field with a
// value (op 'create'); only its status row shows, as "Filed".
// Three sections fused into one panel:
//   1. title + a live count over the same rows and filters as the list ("No activity" when none);
//   2. the filter chips: a Card over the tickets themselves, so each chip lists the values tickets
//      hold (a chip names its column plainly; under a join its option query can't resolve
//      `t.surface`). Status lists the statuses tickets hold. A chip ignores filters on its own
//      column, so the Site chip drops the known but switched-off sites by value;
//   3. the list, one row per change: the ticket first (`#number`, title; both open it), then the
//      field and its old and new values as pills (`Filed → Triage` for a create; free text such as an
//      assignee as plain text, '—' for empty), then the day (MM/DD, as stored: UTC, like the Ticket
//      page's History).
function activitySections(ctx, grp) {
  const dwHistory = dataWrapper(historySource(ctx))
  const dwTickets = dataWrapper(ticketsSource(ctx))
  // `t.id` is a native column, so the join key is a calc on that side
  const join = joinDataset(ctx, ctx.tickets, 't', ['ticket_id', 'title', 'surface', 'page_name', 'category'], [['row_id', '(t.id)::text as t_key']])
  // inner: a change whose ticket is gone has nothing to show
  join.t.type = 'inner'
  const covered = coveredKeys(ctx)
  const offSites = Object.keys(ctx.siteLabels || {}).filter((key) => !covered.includes(key))
  // An edit is op 'edit' (rows from before `op` existed have none, and read as edits); anything else is
  // a create. Tested that way round because the UDA query layer drops any SELECT expression containing
  // the word "create" (dms-server uda/utils.js sanitizeName).
  const EDIT = "((ds.data->>'op') is null or (ds.data->>'op') = 'edit')"
  // a create's rows but its status row are the filing's details, not changes
  const SHOWN = `(case when (ds.data->>'field') = 'status' or ${EDIT} then 'yes' else 'no' end) as a_shown`
  // a filter column must be one of the section's own columns, alias-prefixed (the site tables above)
  const filterCols = [
    ...['ds.source_id', ...ACTIVITY_FILTERS.map(([, col]) => col)].map((name) => ({ name, show: false })),
    // not fetched (the count above the list is an aggregate, and a mix of row and aggregate calcs never fetches)
    rowCalc(SHOWN.split(' as ')[0], 'a_shown', { show: false }),
  ]
  const filters = [
    { col: SHOWN, op: 'filter', value: ['yes'] },
    { col: 'ds.source_id', op: 'filter', value: [String(ctx.tickets.source_id)] },
    { col: 't.surface', op: 'filter', value: covered },
    ...ACTIVITY_FILTERS.map(([key, col]) => ({ col, op: 'filter', value: [], usePageFilters: true, searchParamKey: key })),
  ]
  const hasLabels = Object.keys(ctx.siteLabels || {}).length > 0
  const chip = (name, label, over = {}) => ({
    // the name shows as the chip's placeholder; an empty customName keeps it from also showing as a label
    name, customName: '', type: 'filter_control', show: true, hideHeader: true,
    searchParamKey: name, isMulti: true, placeholder: label, activeStyle: 'qa_chip', ...over,
  })
  const one = { usePagination: false, pageSize: 1, fetchMode: 'smart', cardBorder: false, headerValueLayout: 'col', cardStyle: 'qa_summary' }
  const at = "(ds.data->>'at')"
  const tnum = "(case when (t.data->>'ticket_id') is null or (t.data->>'ticket_id') = '' then (t.id)::text else (t.data->>'ticket_id') end)"
  // every ticket field's values as its own pills; anything else (an assignee, '—') as plain text
  const ticketLink = { isLink: true, location: `${ctx.baseUrl}/ticket?id=`, searchParamsCol: 'a_tid' }
  const pill = {
    type: 'status_pill', origin: 'calculated-column', cellVAlign: 'center',
    pillColors: {
      // the install's own pick lists (fields.js), first, so a value the record also has keeps its colour
      ...Object.assign({}, ...(ctx.fields || []).filter((f) => f.type === 'pick_one').map(fieldPills)),
      Filed: 'qa_tag', ...STATUS_PILL, ...SEV_PILL, ...PRIO_PILL, ...CATEGORY_PILL, ...OUTCOME_PILL,
      '*': 'qa_plain',
    },
  }
  const shown = (name) => `(case when (ds.data->>'${name}') is null or (ds.data->>'${name}') = '' then '—' else (ds.data->>'${name}') end)`

  return [
    section({
      // the panel's top: no rule under it, the chips sit with the title
      trackingId: 'qa_overview_activity', group: grp, type: 'Card', ...PANEL_TOP,
      border: { top: true, left: true, right: true, color: 'var(--t-rule)' },
      data: dwHistory({
        columns: [
          staticCell('a_title', 'Recent activity', { valueFontStyle: T.cardTitle }),
          calc(`(case when count(*) = 0 then 'No activity' else (count(*)::text || ' change' || (case when count(*) = 1 then '' else 's' end) || ' · newest first') end) as a_count`,
            '', { hideHeader: true, normalName: 'a_count', valueFontStyle: T.small, justify: 'right', cellVAlign: 'center' }),
          ...filterCols,
        ],
        filters, join,
        display: { ...one, cellsGridSize: 2, cellsTracksTemplate: 'max-content minmax(0,1fr)', cellsColumnGap: 12, cardsPadding: 20 },
      }),
    }),
    section({
      trackingId: 'qa_overview_activity_filters', group: grp, type: 'Card', bg: PANEL.bg,
      border: { left: true, right: true, color: 'var(--t-rule)' }, padding: { top: '0', bottom: '0' },
      data: dwTickets({
        columns: [
          chip('surface', 'Site', {
            ...(hasLabels ? { optionLabels: ctx.siteLabels } : {}),
            ...(offSites.length ? { excludeOptionValues: offSites } : {}),
          }),
          chip('page_name', 'Page'),
          chip('category', 'Category'),
          chip('status', 'Status'),
          staticCell('af_space', ''),
          // one aggregate: the card's request is valid and it always has its one row
          calc('count(*)::text as af_n', 'af_n', { selectOnly: true, normalName: 'af_n' }),
        ],
        // the other chips list only the covered sites' values
        filters: [{ col: 'surface', op: 'filter', value: covered }],
        display: {
          ...one, cardStyle: 'qa_filters', cellsGridSize: 5, cellsTracksTemplate: 'auto auto auto auto minmax(0,1fr)',
          cellsColumnGap: 8, cellsVAlign: 'center', cardsPadding: 0, cardsGridPadding: '0 20px 12px',
        },
      }),
    }),
    section({
      trackingId: 'qa_overview_activity_list', group: grp, type: 'Card', ...PANEL_BOTTOM,
      data: dwHistory({
        columns: [
          // newest first: history row ids grow with each write
          rowCalc('(ds.id)::bigint', 'a_sort', { selectOnly: true, sort: 'desc' }),
          // the ticket first (number, then title; both open it), then the change, then the day
          rowCalc(`('#' || ${tnum})`, 'a_num', { valueFontStyle: T.bold, cellVAlign: 'center', ...ticketLink }),
          rowCalc("(case when (t.data->>'title') is null then '' else (t.data->>'title') end)", 'a_title', {
            valueFontStyle: T.bold, cellVAlign: 'center', ...ticketLink,
          }),
          rowCalc(ticketFieldLabel('ds.data', ctx.fields), 'a_field', { valueFontStyle: T.smallMuted, cellVAlign: 'center' }),
          rowCalc(`(case when ${EDIT} then ${shown('old_value')} else 'Filed' end)`, 'a_from', pill),
          staticCell('a_arrow', '→', { valueFontStyle: T.smallMuted, justify: 'center', cellVAlign: 'center' }),
          rowCalc(shown('new_value'), 'a_to', pill),
          rowCalc(`(substring(${at} from 6 for 2) || '/' || substring(${at} from 9 for 2))`, 'a_day', {
            valueFontStyle: T.smallMuted, justify: 'right', cellVAlign: 'center',
          }),
          // the ticket's row id, for the link
          rowCalc('(t.id)::text', 'a_tid', { selectOnly: true }),
          ...filterCols,
        ],
        filters, join,
        display: {
          // one change per row (qa_feed: a rule under it, the well on hover); fixed tracks but the
          // title's, so numbers, fields, arrows and pills line up down the list
          usePagination: true, pageSize: 10, fetchMode: 'smart', cardBorder: true, cardStyle: 'qa_feed',
          cardsGridSize: 1, cardsGridGap: 0, cardsGridPadding: '0 20px 16px', cardsPadding: '9px 8px',
          cellsGridSize: 8, cellsTracksTemplate: '3.25rem minmax(0,1fr) 4.75rem 9rem 1.25rem 9rem 2.75rem', cellsColumnGap: 8, cellsRowGap: 0,
        },
      }),
    }),
  ]
}
