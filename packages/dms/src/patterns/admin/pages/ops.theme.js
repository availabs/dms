// The admin's Ops page (pages/ops.jsx; mockup design_system_v6/pages/admin-ops.html): the server's telemetry, for
// holders of all-sites. Tessera tokens, as the other admin pages (plugins.theme.js, settingsPages.theme.js).
export const opsPageTheme = {
    page: 'flex flex-col w-full pb-12',
    // the filter row, under the page header
    filters: 'sticky top-0 z-20 bg-[var(--t-paper)] border-b border-[var(--t-rule)] -mx-1 px-1 py-2.5 flex flex-wrap items-center gap-2',
    rangeGroup: 'inline-flex items-center gap-0.5 p-0.5 border border-[var(--t-rule)] rounded-md bg-[var(--t-panel)]',
    rangeButton: 'h-7 px-2.5 rounded t-metaSM normal-case text-[var(--t-graphite)] hover:text-[var(--t-ink)] cursor-pointer',
    rangeButtonOn: 'h-7 px-2.5 rounded t-metaSM normal-case bg-[var(--t-well)] text-[var(--t-ink)] cursor-pointer',
    rangeText: 't-metaSM normal-case text-[var(--t-pencil)]',
    filterSelect: 'min-w-[12rem]',
    spacer: 'flex-1',
    updated: 't-metaXS normal-case text-[var(--t-pencil)]',

    title: 't-displayLG text-[var(--t-ink)] pt-5',
    lede: 't-proseSM text-[var(--t-graphite)] mt-1',
    sectionHead: 'pt-8 pb-1 scroll-mt-28',
    sectionTitle: 't-displaySM text-[var(--t-ink)]',
    sectionNote: 't-proseXS text-[var(--t-graphite)]',
    grid: 'grid grid-cols-12 gap-4 mt-3',
    full: 'col-span-12',
    wide: 'col-span-12 lg:col-span-8',
    narrow: 'col-span-12 lg:col-span-4',
    half: 'col-span-12 lg:col-span-6',
    left: 'col-span-12 lg:col-span-7',
    right: 'col-span-12 lg:col-span-5',

    card: 'bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg overflow-hidden h-full',
    cardPad: 'bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg p-5 h-full',
    cardHeader: 'px-5 pt-4 pb-2 flex flex-wrap items-baseline justify-between gap-2',
    padHeader: 'pb-2 flex flex-wrap items-baseline justify-between gap-2',
    cardBar: 'px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--t-rule)]',
    cardTitle: 't-metaMD normal-case text-[var(--t-ink)]',
    cardNote: 't-proseXS text-[var(--t-graphite)]',
    cardFoot: 'px-5 py-2.5 border-t border-[var(--t-rule)] t-proseXS text-[var(--t-graphite)] flex flex-wrap gap-x-6 gap-y-1',
    empty: 'px-5 py-6 t-proseSM text-[var(--t-pencil)]',
    error: 'px-5 py-3 t-proseSM text-[var(--t-brick)]',

    // six numbers
    kpis: 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border border-[var(--t-rule)] rounded-lg overflow-hidden bg-[var(--t-well)]',
    kpis4: 'grid grid-cols-2 sm:grid-cols-4 border border-[var(--t-rule)] rounded-lg overflow-hidden bg-[var(--t-well)]',
    kpi: 'px-4 py-3 border-[var(--t-rule)] border-r border-b lg:border-b-0 last:border-r-0',
    kpiHead: 'flex items-center justify-between gap-2',
    kpiLabel: 't-metaXS text-[var(--t-pencil)]',
    kpiValueRow: 'flex items-baseline gap-1.5 mt-1',
    kpiValue: 't-displayMD text-[var(--t-ink)] tabular-nums',
    kpiUnit: 't-metaSM normal-case text-[var(--t-graphite)]',
    kpiNote: 't-metaXS normal-case text-[var(--t-graphite)] tabular-nums',

    // tables
    tableScroll: 'overflow-x-auto',
    table: 'w-full border-collapse t-proseSM',
    th: 'text-left font-medium t-metaXS text-[var(--t-pencil)] px-2.5 py-2 border-b border-[var(--t-rule)] whitespace-nowrap',
    thRight: 'text-right font-medium t-metaXS text-[var(--t-pencil)] px-2.5 py-2 border-b border-[var(--t-rule)] whitespace-nowrap',
    tr: 'border-b border-[var(--t-rule)] last:border-b-0',
    trClick: 'border-b border-[var(--t-rule)] last:border-b-0 cursor-pointer hover:bg-[var(--t-well)]',
    trOpen: 'border-b border-[var(--t-rule)] bg-[var(--t-well)] cursor-pointer',
    td: 'px-2.5 py-2 align-middle text-[var(--t-ink)]',
    tdRight: 'px-2.5 py-2 align-middle text-right whitespace-nowrap tabular-nums text-[var(--t-ink)]',
    tdMuted: 'px-2.5 py-2 align-middle t-proseXS text-[var(--t-graphite)]',
    tdTag: 'px-2.5 py-2 align-middle t-metaXS normal-case text-[var(--t-graphite)] whitespace-nowrap',
    tdCode: 'px-2.5 py-2 align-middle font-mono text-[12px] leading-5 text-[var(--t-ink)] break-all max-w-[30rem]',
    tdName: 'px-2.5 py-2 align-middle t-proseXS text-[var(--t-ink)] whitespace-nowrap',
    tdDetail: 'px-4 py-3 bg-[var(--t-well)]',
    hot: 'text-[var(--t-brick)]',
    warm: 'text-[var(--t-amber)]',

    // horizontal bars (share of a total)
    bars: 'flex flex-col gap-1',
    barRow: 'relative h-7 flex items-center justify-between gap-2 px-2 rounded overflow-hidden',
    barFill: 'absolute inset-y-0 left-0 bg-[var(--t-cobalt-soft)] rounded',
    barLabel: 'relative t-proseSM text-[var(--t-ink)] truncate',
    barLabelMono: 'relative font-mono text-[13px] text-[var(--t-ink)] truncate',
    barLabelMuted: 'relative t-proseSM text-[var(--t-graphite)] truncate',
    barValue: 'relative t-metaXS normal-case text-[var(--t-graphite)] tabular-nums whitespace-nowrap',
    cellBar: 'relative h-6 min-w-[7rem] flex items-center px-2 rounded overflow-hidden',

    // the latency chart
    chart: 'flex mt-2',
    chartTicks: 'relative w-12 flex-none h-48 mr-2',
    chartTick: 'absolute right-0 -translate-y-1/2 t-metaXS normal-case text-[var(--t-pencil)] tabular-nums',
    chartPlot: 'relative flex-1 h-48',
    chartSvg: 'absolute inset-0 w-full h-full overflow-visible',
    chartX: 'flex justify-between ml-14 mt-1 t-metaXS normal-case text-[var(--t-pencil)]',
    legend: 'flex items-center gap-3 t-metaXS normal-case text-[var(--t-graphite)]',
    legendItem: 'inline-flex items-center gap-1.5',
    legendSwatch: 'w-3 h-[2px]',
    chartDot: 'absolute w-1.5 h-1.5 -ml-[3px] -mt-[3px] rounded-full',
    gridLine: 'stroke-[var(--t-rule)]',
    seriesColors: ['var(--t-go)', 'var(--t-cobalt)', 'var(--t-brick)'],
    sparkColor: 'var(--t-cobalt)',
    spark: 'block w-full h-[22px] min-w-[6rem]',

    // alerts
    alertRow: 'px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--t-rule)] last:border-b-0',
    alertTitle: 't-proseSM text-[var(--t-ink)]',
    alertWhen: 't-metaXS normal-case text-[var(--t-pencil)] ml-auto',
    alertNote: 't-proseXS text-[var(--t-graphite)]',

    // details opened from a row
    pre: 'mt-2 p-3 bg-[var(--t-panel)] border border-[var(--t-rule)] rounded font-mono text-[11px] leading-4 text-[var(--t-graphite)] overflow-x-auto whitespace-pre',
    detailLine: 't-proseXS text-[var(--t-graphite)] mt-1',
    detailHead: 'font-mono text-[12px] text-[var(--t-ink)]',

    // cohorts
    cohortCell: 'px-2 py-1.5 text-right tabular-nums t-metaXS normal-case text-[var(--t-ink)]',
    cohortShade: 'var(--t-cobalt)',

    // the telemetry footer
    footer: 'mt-8 border border-[var(--t-rule)] rounded-lg px-4 py-3 bg-[var(--t-well)] flex flex-wrap items-center gap-x-6 gap-y-1 scroll-mt-28',
    footerLabel: 't-metaXS text-[var(--t-pencil)]',
    footerItem: 't-metaSM normal-case text-[var(--t-graphite)] tabular-nums',
    footerValue: 'text-[var(--t-ink)]',
    notice: 'mt-6 px-4 py-4 border border-dashed border-[var(--t-rule-strong)] rounded-lg t-proseSM text-[var(--t-graphite)]',
};
