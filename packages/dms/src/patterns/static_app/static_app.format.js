// The static_app pattern's formats: its row kinds and who may do what to them.
//
// The row shapes are in ./appFiles.js ("THE ROW CONTRACT"). The rules are fixed here, in the library, and
// reach the server the way every built-in's do (scripts/emit-formats.mjs → dms-server's
// register-formats.js, and the stamp on a new pattern row). A manifest cannot change them (owner,
// 2026-12-14: per-kind rules from a manifest is an open decision).
//
//   file    the app's code and assets
//           read      view-app or edit-app (the content origin reads as a signed-out visitor, so an app is
//                     only served when `public` holds view-app — the starting grant)
//           write     edit-app
//   record  the app's data, read and written through the bridge as the signed-in user
//           read      use-app or manage-records
//           create    use-app or manage-records
//           edit/del  use-app as the row's creator, or as the user named in its `owner_user_id`; or
//                     manage-records
//   blob    one file's bytes, stored once per SHA-256 in an instance, for releases (publish-to-the-hub.md, D4)
//           read      view-app or edit-app
//           create    edit-app (the server's publish endpoint makes them too); a second blob with the same
//                     sha256 is refused (the write check, dms-server src/app_content/releases.js)
//           edit/del  nobody, through the row API (`serverOnly: ['edit', 'delete']`): a release names it
//   release a numbered, immutable snapshot: { version, files: { path: blob_id }, mimes?, created_at,
//           created_by, note }
//           read      view-app or edit-app
//           write     nobody, through the row API (`serverOnly`): only the server's publish endpoint makes one
//
// The pattern row's `live_release` (the id of the release visitors get; unset = the working files are live)
// is governed by `edit-app`, not `edit-pattern`: the pattern-instance format below claims the field for it.
// Publishing and rolling back go through the server (POST /_dms/apps/:app/static/:instance/publish |
// rollback), which judges `edit-app` the same way.
//
// All are judged on the pattern's grants (`ancestor:pattern`), never on the row's own: an app's code
// can't hand itself a grant by writing `authPermissions` on a record (the bridge strips the key anyway).
// The site's admins act on everything: the site `*` escape here, and the `<app> Admin` shortcut.

const ANYONE_USING = ['use-app', 'manage-records']
const MINE_OR_MANAGER = {
  anyOf: [
    { perms: ['use-app'], creator: true },
    { perms: ['use-app'], user: 'owner_user_id' },
    { perms: ['manage-records'] },
  ],
}

export const recordFormat = {
  app: 'dms-site',
  type: 'record',
  rules: {
    record: {
      owner: 'ancestor:pattern',
      escape: { owner: 'site', perms: ['*'] },
      ops: {
        read: ANYONE_USING,
        create: ANYONE_USING,
        edit: { default: MINE_OR_MANAGER },
        delete: MINE_OR_MANAGER,
      },
      noChange: ANYONE_USING,
    },
  },
  attributes: [
    { key: 'kind', type: 'text', required: true },
    { key: 'owner_user_id', type: 'text' },
    {
      key: 'authPermissions',
      type: 'json',
      default: [],
      permissionDomain: [
        { label: 'Use the app', value: 'use-app', implies: ['read', 'create'] },
        { label: 'Manage all app data', value: 'manage-records', implies: ['read', 'create', 'edit', 'delete'] },
      ],
    },
  ],
}

const APP_READERS = ['view-app', 'edit-app']
const APP_ESCAPE = { owner: 'site', perms: ['*'] }

export const blobFormat = {
  app: 'dms-site',
  type: 'blob',
  rules: {
    blob: {
      owner: 'ancestor:pattern',
      escape: APP_ESCAPE,
      serverOnly: ['edit', 'delete'],
      ops: { read: APP_READERS, create: ['edit-app'], '*': ['edit-app'] },
    },
  },
  attributes: [
    { key: 'sha256', type: 'text', required: true },
    { key: 'content', type: 'text' },
    { key: 'encoding', type: 'text' },
    { key: 'mime', type: 'text' },
    { key: 'size', type: 'number' },
  ],
}

export const releaseFormat = {
  app: 'dms-site',
  type: 'release',
  rules: {
    release: {
      owner: 'ancestor:pattern',
      escape: APP_ESCAPE,
      serverOnly: true,
      ops: { read: APP_READERS, '*': ['edit-app'] },
    },
  },
  attributes: [
    { key: 'version', type: 'number', required: true },
    { key: 'files', type: 'json' },
    { key: 'mimes', type: 'json' },
    { key: 'created_at', type: 'text' },
    { key: 'created_by', type: 'text' },
    { key: 'note', type: 'text' },
  ],
}

export const fileFormat = {
  app: 'dms-site',
  type: 'file',
  rules: {
    file: {
      owner: 'ancestor:pattern',
      escape: { owner: 'site', perms: ['*'] },
      ops: {
        read: ['view-app', 'edit-app'],
        create: ['edit-app'],
        edit: { default: ['edit-app'] },
        delete: ['edit-app'],
      },
      noChange: ['edit-app'],
    },
  },
  registerFormats: [recordFormat, blobFormat, releaseFormat],
  attributes: [
    { key: 'path', type: 'text', required: true },
    { key: 'content', type: 'text' },
    { key: 'encoding', type: 'text' },
    { key: 'mime', type: 'text' },
    { key: 'size', type: 'number' },
    { key: 'sha256', type: 'text' },
    {
      key: 'authPermissions',
      type: 'json',
      default: [],
      permissionDomain: [
        { label: 'Open the app', value: 'view-app', implies: ['read'] },
        { label: 'Edit the app', value: 'edit-app', implies: ['read', 'create', 'edit', 'delete'] },
      ],
    },
  ],
}

export default fileFormat
