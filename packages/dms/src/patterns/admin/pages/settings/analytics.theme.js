// Settings → Analytics (pages/settings/analytics.jsx; platform-web-analytics.md §5). Same card frame and Tessera
// tokens as components/appSettingsCard.theme.js. Site themes override it under `admin.analyticsSettings`.
export const analyticsSettingsTheme = {
    stack: 'flex flex-col gap-4',
    card: 'bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg overflow-hidden',
    cardHeader: 'px-4 py-2.5 border-b border-[var(--t-rule)] flex flex-wrap items-center gap-2',
    cardTitle: 't-metaSM text-[var(--t-graphite)]',
    cardSubtitle: 't-metaXS text-[var(--t-pencil)]',
    headerSpacer: 'flex-1',
    body: 'flex flex-col gap-4 px-4 py-4',
    loading: 'px-4 py-6 t-metaSM text-[var(--t-pencil)]',
    errorText: 't-metaSM text-[var(--t-brick)]',
    help: 't-metaXS text-[var(--t-pencil)]',
    saved: 't-metaXS text-[var(--t-pencil)]',

    // the window and site-type pickers in the traffic card's header
    choices: 'flex flex-wrap items-center gap-1',

    // totals
    stats: 'grid grid-cols-2 sm:grid-cols-4 gap-3',
    stat: 'rounded-md border border-[var(--t-rule)] px-3 py-2',
    statValue: 'text-xl leading-7 tabular-nums text-[var(--t-ink)]',
    statValueWarn: 'text-xl leading-7 tabular-nums text-[var(--t-brick)]',
    statLabel: 't-metaXS text-[var(--t-pencil)]',

    // pageviews by day: one bar per day, height relative to the busiest day
    chart: 'flex items-end gap-px h-32 rounded-md border border-[var(--t-rule)] bg-[var(--t-well)] px-2 pt-2',
    bar: 'flex-1 min-w-0 rounded-t-sm bg-[var(--t-ink)] opacity-70 hover:opacity-100',
    barEmpty: 'flex-1 min-w-0',
    // one day's pageviews stacked by host (bottom = busiest host); 2px gaps between segments
    barStack: 'flex-1 min-w-0 flex flex-col-reverse gap-[2px] rounded-t-sm overflow-hidden opacity-90 hover:opacity-100',
    segment: 'min-h-[2px] basis-0',
    // host colours, in order (tokens --t-series-N: ui/defaultTheme.js, light and dark); "other" is grey
    series1: 'bg-[var(--t-series-1)]',
    series2: 'bg-[var(--t-series-2)]',
    series3: 'bg-[var(--t-series-3)]',
    series4: 'bg-[var(--t-series-4)]',
    series5: 'bg-[var(--t-series-5)]',
    series6: 'bg-[var(--t-series-6)]',
    seriesOther: 'bg-[var(--t-pencil)]',
    legend: 'flex flex-wrap gap-x-4 gap-y-1',
    legendItem: 'flex items-center gap-1.5 min-w-0 t-metaXS',
    legendSwatch: 'inline-block w-2.5 h-2.5 rounded-sm shrink-0',
    legendName: 'text-[var(--t-ink)] truncate',
    legendCount: 'tabular-nums text-[var(--t-pencil)]',

    // the window's back / forward buttons and its dates
    rangeNav: 'flex items-center gap-1',
    rangeLabel: 't-metaXS text-[var(--t-graphite)] tabular-nums px-1',

    // the automated-traffic card's chart: the same bars in the warning colour
    botBar: 'flex-1 min-w-0 rounded-t-sm bg-[var(--t-brick)] opacity-60 hover:opacity-100',
    chartAxis: 'flex justify-between t-metaXS text-[var(--t-pencil)]',

    // the top lists
    tops: 'grid grid-cols-1 md:grid-cols-2 gap-4',
    top: 'flex flex-col gap-1 min-w-0',
    topTitle: 't-metaXS text-[var(--t-graphite)]',
    topRow: 'flex items-center gap-2 min-w-0 t-metaSM',
    topValue: 'truncate flex-1 min-w-0 text-[var(--t-ink)]',
    topCount: 'tabular-nums text-[var(--t-pencil)]',
    topEmpty: 't-metaXS text-[var(--t-pencil)]',

    // tracking settings
    field: 'flex flex-col gap-1.5',
    label: 't-metaXS text-[var(--t-graphite)]',
    switchRow: 'flex items-center gap-3',
    switchText: 't-metaSM text-[var(--t-ink)]',
    hostList: 'flex flex-wrap gap-1',
    host: 'rounded border border-[var(--t-rule)] px-1.5 py-0.5 t-metaXS text-[var(--t-graphite)]',
    footer: 'flex flex-wrap items-center gap-3',

    // DataManager copies
    exposures: 'flex flex-col divide-y divide-[var(--t-rule)] rounded-md border border-[var(--t-rule)]',
    exposure: 'flex flex-wrap items-center gap-3 px-3 py-2',
    exposureName: 't-metaSM text-[var(--t-ink)]',
    exposureMeta: 't-metaXS text-[var(--t-pencil)] flex-1 min-w-0',
    exposureError: 't-metaXS text-[var(--t-brick)] w-full',
    addRow: 'flex flex-wrap items-center gap-2',
    select: 'min-w-48',
}
