// Every class the pattern's own markup uses. A site theme overrides any of them under
// `notes.notesList`, so the pattern can be restyled without editing its components.
// Buttons and inputs are UI components and take their look from the site theme.
export default {
  notesList: {
    wrapper: 'max-w-2xl mx-auto p-6 flex flex-col gap-6',
    heading: 'text-2xl font-semibold',
    form: 'flex flex-col gap-2',
    formRow: 'flex justify-end',
    list: 'flex flex-col gap-3',
    note: 'border border-gray-200 rounded-lg p-4 flex flex-col gap-1',
    noteHeader: 'flex items-start justify-between gap-4',
    noteTitle: 'font-medium',
    actions: 'flex items-center justify-end gap-2',
    noteBody: 'text-sm text-gray-700 whitespace-pre-wrap',
    empty: 'text-sm text-gray-500',
    problem: 'text-sm text-red-700',
  },
}
