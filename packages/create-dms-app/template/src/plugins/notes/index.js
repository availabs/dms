// The `notes` pattern type. Registering it is what offers "Notes" under Add Pattern in the admin.
import siteConfig from './siteConfig'
import defaultTheme from './defaultTheme'
import notesFormat from './notes.format'

export default {
  siteConfig,
  label: 'Notes',
  description: 'Short notes anyone with access can post',
  admin: { addable: true, order: 70, defaultName: 'Notes' },
  defaultTheme,            // mounted at theme.notes; a site theme overrides under the same key
  formats: [notesFormat],  // where the pattern's permissions and rules are read from
}
