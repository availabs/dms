# Writing permission rules for a pattern

How a pattern type says who may read, create, edit and delete its rows, and how a component asks. The
same text ships to apps made with `create-dms-app` (its `AGENTS.md`); keep the two in step.

**Worked example:** [`examples/plugins/notes/`](./examples/plugins/notes/) (`notes.format.js`,
`NotesList.jsx`; copied from the `create-dms-app` starter template). **Code:** the client's auth module in
`dms-manager` (`can` is the one client check; `judge` is the rule interpreter, kept identical to
dms-server's `judge`).
**Registering the pattern type itself:** [registering-a-pattern-type.md](./registering-a-pattern-type.md).

In this repo the formats are registered with dms-server's `register-formats.js` script, a dry run unless
given `--apply` (a starter app wraps it as `npm run formats`).

Three things decide whether a user may do something to a row, and each lives in one place:

| What | Where | Changed by |
|---|---|---|
| The permissions that exist for a row kind | `permissionDomain` in its `*.format.js` | code, then `npm run formats -- --apply` |
| What each operation needs | `rules` in the same file | code, then `npm run formats -- --apply` |
| Who holds which permission | grants, stored on the pattern row | the admin: `/list`, open the pattern, Access |

A rule cannot say "any signed-in user". It names permissions, and an admin grants a permission to a group.
Two groups always exist: `public` (everyone, signed out included) and `authenticated` (anyone signed in).
So "signed-in users may post" is the rule `create: ['create-note']` plus a grant of `create-note` to
`authenticated`, made on the pattern's Access tab.

## CLI / connector

Rules are code and grants are admin settings: neither goes through the connector or the CLI.

| Step | CLI (repo or app folder) | Connector tool |
|---|---|---|
| Write `permissionDomain` and `rules` | the pattern's `*.format.js` | not through the connector: code |
| Register them | `npm run formats -- --apply` (dms-server's `register-formats.js`); compare with `dms formats diff <file>` | not through the connector: a server step |
| Grant permissions to groups | the admin: `/list` → the pattern → Access | not through the connector: grants are set in the admin |
| Ask in a component ([`can`](#asking-in-a-component)) | code | not through the connector: code |

## What a rule can say

`rules.<row kind>` in `notes.format.js` is a full example.

- `owner`: whose grants are read. `'ancestor:pattern'` is the pattern's; `'self'` is the row's own;
  a list spreads them in order.
- `escape: { owner: 'site', perms: ['*'] }`: a site admin may always act.
- `ops.read`, `ops.create`, `ops.delete`: what the operation needs, in one of these forms:
  - `['create-note']`: holds this permission (several names: any one of them).
  - `{ perms: ['create-note'], creator: true }`: holds it and created this row.
  - `{ perms: ['create-note'], user: 'player_user_id' }`: holds it and the row's `player_user_id` field holds
    their user id (or a list containing it). Use it when a row's owner can change hands: whoever writes the
    field moves the right, so make that field editable only by someone like a GM (a `byKey` entry).
  - `{ blank: true }`: nobody has been granted anything on the owner yet.
  - `{ anyOf: [ ... ] }`: any one of the forms above.
- `ops.edit` is `{ default: <one of the forms above> }`. To judge some fields differently, add
  `fieldsFrom: 'rule'` and:
  - `byKey: { player_user_id: ['run-game'] }`: changing that field needs this instead of the default.
  - `when: [{ key: 'deleted_at', value: null, perms: ['run-game'] }]`: changing the field TO that value needs
    this. `value: null` means cleared (set to `null` or `''`, or removed); any other value matches exactly.
    `valueNot: x` is the reverse: any value but `x`. A change the entry doesn't match falls to `byKey` and
    `default`. Example: a player may soft-delete their own character (set `deleted_at`) but only the GM may
    restore it (clear `deleted_at`).
- `noChange`: what a save that changes no field needs.
- Leave `read` out and every row of the kind is readable by everyone.

One consequence of `{ blank: true }` on `read`: rows are public until the first grant is made. After that,
reading needs the view permission, so granting only `create-note` hides every note from that group, their
own included. Grant `view-note` with it.

A saved grant, like a registered rule, can take up to a minute to reach a running server. Wait before
deciding it did not work.

To make reading need a sign-in: set `read: ['view-note']` in the rule, register the formats, and grant
`view-note` to `authenticated` on the pattern's Access tab. Without the grant nobody but an admin reads.

## Asking in a component

Every route component gets `can(op, row)`, which answers with the same rules and grants the server uses:

```jsx
function NotesList({ dataItems, apiUpdate, can }) {
  // ...
  {can('create') && <NoteForm />}
  {can('edit', note) && <button onClick={() => startEdit(note)}>Edit</button>}
  {can('delete', note) && <button onClick={() => remove(note)}>Delete</button>}
}
```

- `op` is `'read'`, `'create'`, `'edit'` or `'delete'`, or a permission name such as `'edit-note'`
  (a list of names: any one of them).
- Pass the row for anything about one row, so "your own" rules can be judged.
- `can` only decides what to show. The server still checks every write: signed out it answers 401
  "Sign in to do this", signed in without the permission 403 "Not authorized: missing <permission>".
- It is judged on the pattern's grants and the site's, which need no setup. Only a rule that names another
  owner (not `'ancestor:pattern'`, `'self'` or `'site'`) needs `authOwners` returned from `siteConfig.jsx`.

## Rows the user may not read

A list still includes them, as placeholders with `id: 'no-access'` and no content, so a count stays true.
Filter them out before rendering: `dataItems.filter(n => n.id !== 'no-access')`.

## Changing a row

`apiUpdate` creates when the data has no `id`, and changes that row when it has one. Send only the fields
that change:

```jsx
await apiUpdate({ data: { title, body } })                // create
await apiUpdate({ data: { id: note.id, title, body } })   // edit
await apiUpdate({ data: { id: note.id }, requestType: 'delete' })
```

## In the library's own patterns

- The pages and datasets patterns put the same check on their context: `const { can } = useContext(CMSContext)`
  (or `DatasetsContext`). A page or source with its own grants is asked as a row:
  `can(['edit-page'], { authPermissions: pageAuthPermissions })`.
- Admin pages use `siteCan` and `patternCan` (dms-manager's auth `admin` helpers), which call `can`.
- There is no other client check. `isUserAuthed` was removed on 2026-12-11.
- Not mirrored in the browser: sealed rows, kinds only the server writes, and rule variants. The server
  refuses those whatever a button shows.
