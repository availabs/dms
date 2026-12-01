// Colors ported to tessera's var(--t-*) tokens (2026-09-16) — this admin page always
// renders under the "default" theme (patterns/admin/siteConfig.jsx hardcodes
// `selectedTheme: "default"`), so it's tessera's own base palette regardless of which
// project's admin a user is looking at. Using the tokens (rather than plain Tailwind
// grays) is what makes this page dark-mode aware, matching the Table right below it.
export const editSiteTheme = {
    // PatternList. Content-height, NOT `flex-1 overflow-auto`: the page scrolls,
    // and the table scrolls inside its own max-height (table.theme's
    // `tableContainer`). (A flex-1 box once clipped the last rows out of reach
    // when Tenants shared this page, 2026-09-29.)
    wrapper: 'flex flex-col w-full',
    // TenantList (components/tenantList.jsx), on its own page (/list/tenants) since 2026-11-09.
    tenantPageWrapper: 'flex flex-col w-full',
    tenantSettingsStack: 'flex flex-col gap-4',
    header: 'w-full flex items-center justify-between border-b-2 border-[var(--t-cobalt)] pb-2',
    headerTitle: 'text-2xl font-semibold text-[var(--t-ink)]',
    searchBar: 'w-full flex',
    modalForm: 'flex flex-col',

    // Site identity + stats strip (PatternList header)
    identityWrapper: 'flex flex-wrap items-center gap-x-5 gap-y-3 pb-3 mb-3 border-b border-[var(--t-rule)]',
    identityTitle: 't-displayMD text-[var(--t-ink)]',
    identitySubtitle: 't-metaSM text-[var(--t-pencil)] mt-1',
    identityTitleRow: 'flex items-center gap-2',
    statsStrip: 'flex items-stretch divide-x divide-[var(--t-rule)] border border-[var(--t-rule)] rounded-lg bg-[var(--t-panel)] overflow-hidden',
    statItem: 'px-4 py-2',
    statValue: 'text-xl font-semibold tracking-[-0.015em] tabular-nums leading-none text-[var(--t-ink)]',
    statValueWarn: 'text-xl font-semibold tracking-[-0.015em] tabular-nums leading-none text-[var(--t-amber)]',
    statLabel: 't-metaXS text-[var(--t-pencil)] mt-1',

    // Toolbar (search + add pattern) and the filter/sort row beneath it
    toolbarRow: 'flex items-center gap-3',
    searchWrapper: 'flex flex-1 items-center gap-2.5 border border-[var(--t-rule-strong)] rounded-md px-3.5 h-8 bg-[var(--t-panel)] text-[var(--t-graphite)] focus-within:border-[var(--t-ink)]',
    searchIcon: 'w-4 h-4 flex-none',
    // UI.Input's className replaces its themed default entirely, so this
    // carries the whole look of the text itself — the bordered box is
    // `searchWrapper` around it.
    // the search field itself is UI.Input activeStyle 'bare' (Input is locked, 2026-10-14)
    searchKbdHint: 't-metaXS text-[var(--t-pencil)] border border-[var(--t-rule)] rounded px-1.5 hidden md:block',

    toolbarFilterRow: 'flex flex-wrap items-center gap-3 mt-2.5',
    filterCount: 't-metaSM text-[var(--t-pencil)]',
    chipsWrapper: 'flex items-center gap-1.5 flex-wrap',
    // The table's own card — this page previously had NO local card at all; the
    // white-box look came entirely from siteConfig.jsx's outer `SectionGroup`
    // wrapping the WHOLE page (title + table) in one card, so the title read as
    // merged into it (flagged live, 2026-09-21). `SectionGroup` now renders this
    // route with `card={false}`, so the table needs its own card, matching
    // admin-site.html's separate "patterns-table" section.
    // `shrink-0`: as a flex child with `overflow-hidden` it could otherwise be
    // squeezed below its table's height and clip the bottom rows (see `wrapper`).
    tableCard: 'bg-[var(--t-panel)] border border-[var(--t-rule)] rounded-lg overflow-hidden mt-3 shrink-0',

    // PatternList table cell
    baseUrlLink: 'flex items-center px-4 w-full h-full py-1 font-[400] text-[14px] leading-[18px] text-[var(--t-graphite)]',
    patternName: 't-proseSM font-medium text-[var(--t-ink)] hover:text-[var(--t-cobalt)]',
    patternNamePlain: 't-proseSM font-medium text-[var(--t-graphite)]',

    typePill: 't-metaXS rounded-full px-2 py-0.5',
    typePillPage: 'text-[var(--t-cobalt)] bg-[var(--t-cobalt-soft)]',
    typePillDatasets: 'text-[var(--t-go)] bg-[var(--t-go-soft)]',
    typePillAuth: 'text-[var(--t-amber)] bg-[var(--t-amber-soft)]',
    typePillAdmin: 'text-[var(--t-amber)] bg-[var(--t-amber-soft)]',
    typePillQa: 'text-[var(--t-ink)] bg-[var(--t-marker-soft)]',
    // any other registered type (e.g. an app pattern such as the map editor)
    typePillDefault: 'text-[var(--t-graphite)] bg-[var(--t-well)] border border-[var(--t-rule)]',
    typePillUnknown: 'text-[var(--t-brick)] bg-[var(--t-brick-soft)]',

    cellActions: 'flex items-center justify-end gap-1 w-full h-full py-1 text-[var(--t-pencil)]',
    editLink: 'inline-flex items-center justify-center gap-1.5 rounded-md border whitespace-nowrap cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--t-ink)] size-7 border-transparent text-[var(--t-pencil)] hover:text-[var(--t-ink)] hover:bg-[var(--t-well)]',
    iconSm: 'size-4',
    emptyValue: 'p-2 text-[14px] text-[var(--t-pencil)]',
    btnNoShrink: 'shrink-0',
    iconLabel: 'hidden',
    noAccessBadge: 'inline-flex items-center gap-1.5 t-metaXS text-[var(--t-pencil)] justify-end w-full',

    // Edit / Add modal actions
    modalEditActions: 'w-full flex items-center justify-start gap-0.5',
    modalAddActions: 'w-full flex items-center justify-start',

    // Delete confirmation modal
    deleteModal: 'flex flex-col gap-4 p-2',
    deleteModalTitle: 'text-lg font-semibold text-[var(--t-ink)]',
    deleteModalDesc: 'text-sm text-[var(--t-graphite)]',
    deleteModalHighlight: 'font-medium text-[var(--t-ink)]',
    deleteModalFooter: 'flex items-center justify-end gap-2',
    deletePlanList: 'list-disc pl-5 flex flex-col gap-1',
    deletePlanItem: 'text-sm text-[var(--t-graphite)]',

    // TenantList (design_system_v6/pages/admin-tenants.html)
    identityText: 'min-w-0',
    identitySpacer: 'flex-1',
    tenantNameCell: 'flex flex-col justify-center px-2 py-1',
    tenantName: 't-proseSM font-medium text-[var(--t-ink)]',
    tenantNameLink: 't-proseSM font-medium text-[var(--t-ink)] hover:text-[var(--t-cobalt)] hover:underline',
    rootPill: 't-metaXS text-[var(--t-graphite)] border border-[var(--t-rule)] rounded-full px-2 py-0.5 ml-1.5',
    // a root-domain signup whose admin hasn't confirmed their email yet (tenant row email_verified: false)
    unverifiedPill: 't-metaXS text-[var(--t-amber)] bg-[var(--t-amber-soft)] rounded-full px-2 py-0.5 ml-1.5',
    tenantSubline: 't-metaXS text-[var(--t-pencil)] mt-0.5',
    tenantSubdomain: 'flex items-center px-2 t-metaSM text-[var(--t-graphite)]',
    tenantSubdomainEmpty: 'flex items-center px-2 t-metaSM text-[var(--t-pencil)]',
    tenantHostLink: 'inline-flex items-center gap-1 px-2 t-metaSM text-[var(--t-graphite)] hover:text-[var(--t-cobalt)]',
    rootLink: 'inline-flex items-center px-2 t-metaSM text-[var(--t-graphite)] hover:text-[var(--t-cobalt)]',
    iconXs: 'size-3.5',
    tenantNote: 't-metaXS text-[var(--t-pencil)] mt-2.5 px-1',
    tenantModalForm: 'flex flex-col gap-3 p-1',
    tenantModalTitle: 'text-lg font-semibold text-[var(--t-ink)]',
    fieldGroup: 'flex flex-col gap-1',
    errorText: 'text-sm text-[var(--t-brick)]',
    tenantModalActions: 'flex items-center gap-2 pt-1',

    // RenderFilters
    filtersWrapper: 'flex flex-col gap-1 p-1 border border-[var(--t-rule)] rounded-md',
    filterRow: 'grid grid-cols-3 gap-1',
}
