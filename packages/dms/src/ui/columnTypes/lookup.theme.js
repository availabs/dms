// Theme for the lookup column type (ui/columnTypes/lookup.jsx): search as you type over an outside catalogue.
// Named styles, picked per column by its "Column Type Style" (`activeStyle`).
//   wrapper        the field and its status line
//   input          the text box
//   menu           the results list: a popover on <body>, placed `fixed` under (or over) the box by the
//                  component, so position / top / left / width classes here are overridden. It sets `--lookup-room`, the
//                  space on that side, for a max-height to respect
//   option         one result; optionActive the one under the keyboard / pointer
//   optionImage    a result's picture
//   optionText     the title + subtitle column
//   optionTitle    a result's title; optionSubtitle its second line
//   status         "Searching…", "No results", an error, under the box
//   view           the value in view mode
export const lookupTheme = {
    options: { activeStyle: 0 },
    styles: [
        {
            name: 'default',
            wrapper: 'relative w-full',
            input: 'w-full rounded-md border border-current/20 bg-transparent px-2.5 py-2 text-sm outline-none focus:border-current/60 transition-colors duration-150',
            menu: 'max-h-[min(20rem,var(--lookup-room,20rem))] overflow-y-auto overscroll-contain rounded-md border border-current/20 bg-[var(--t-panel,#fff)] text-[var(--t-ink,inherit)] shadow-lg py-1',
            option: 'flex items-center gap-3 px-2.5 py-1.5 cursor-pointer',
            optionActive: 'bg-current/10',
            optionImage: 'size-10 shrink-0 rounded object-cover bg-current/10',
            optionText: 'flex flex-col min-w-0',
            optionTitle: 'text-sm truncate',
            optionSubtitle: 'text-xs opacity-70 truncate',
            status: 'mt-1 text-xs opacity-70',
            view: 'text-sm',
        },
    ],
};
