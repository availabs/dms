// The static_app pattern's instance format (publish-to-the-hub.md, D4); the row kinds are in ./static_app.format.js.
//
// The pattern row itself (the type's pattern-instance format, registry `instanceFormat`): its domain joins the
// pattern row's own verbs. `edit-app` here claims `live_release`, so that field is changed by whoever may
// edit the app's files, and `edit-pattern` (which claims `*`) alone doesn't. Same verb, same meaning as on the
// file rows (one verb, one meaning: authVocabulary.js).
const appInstanceFormat = {
  app: 'dms-site',
  type: 'static_app_settings',
  attributes: [
    { key: 'live_release', type: 'number' },
    {
      key: 'authPermissions',
      type: 'json',
      default: [],
      permissionDomain: [
        { label: 'Edit the app', value: 'edit-app', implies: ['read', 'create', 'edit', 'delete'], fields: ['live_release'] },
      ],
    },
  ],
}

export default appInstanceFormat
