// Tooltip — a small hover card anchored to an element (a Card cell's "Tooltip column").
// `wrapper` is the LOOK only; Tooltip.jsx adds the structure (fixed position, no pointer
// events). A site theme overrides theme.tooltip to match its graph tooltips (the graph's
// own token is theme.graph…tooltip, drawn by avl-graph's HoverCompContainer).
export const tooltipTheme = {
    options: { activeStyle: 0 },
    styles: [
        {
            name: 'default',
            wrapper: 'z-50 max-w-xs rounded-md border border-[var(--t-rule)] bg-[var(--t-panel)] text-[var(--t-ink)] shadow-md px-2.5 py-1.5 t-metaXS whitespace-pre-line',
        },
    ],
};
