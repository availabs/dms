// The one row kind this pattern stores: a note. Its rows have the type `<pattern name>|note`.
//
// A format says three things about a row kind:
//   attributes        the fields a row has
//   permissionDomain  the permissions an admin can grant for it (pattern → Access in the admin)
//   rules             what the SERVER checks on every read and write. The browser only hides buttons;
//                     the server is what refuses.
const mine = { perms: ['create-note'], creator: true }   // holds create-note AND made this row

const notesFormat = {
  app: 'dms-site',
  type: 'note',
  rules: {
    note: {
      // whose grants decide: the pattern's, then the note's own
      owner: ['ancestor:pattern', 'self'],
      // a site admin (granted `*` on the site) may always act
      escape: { owner: 'site', perms: ['*'] },
      ops: {
        // readable by everyone until someone is granted on the pattern; after that, view-note
        read: { anyOf: [{ blank: true }, { perms: ['view-note'] }] },
        create: ['create-note'],
        // your own notes, or any note with edit-note
        edit: { default: { anyOf: [{ perms: ['edit-note'] }, mine] } },
        delete: { anyOf: [{ perms: ['edit-note'] }, mine] },
      },
      noChange: ['create-note'],
    },
  },
  attributes: [
    { key: 'title', type: 'text', required: true },
    { key: 'body', type: 'text' },
    {
      key: 'authPermissions',
      type: 'json',
      default: [],
      permissionDomain: [
        { label: 'View notes',     value: 'view-note',   implies: ['read'] },
        { label: 'Post notes',     value: 'create-note', implies: ['read', 'create'] },
        { label: 'Edit any note',  value: 'edit-note',   implies: ['read', 'edit'] },
      ],
    },
  ],
}

export default notesFormat
