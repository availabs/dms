// The server's auth rule for a symbology (map) row (dms-server routes/auth/judge.js is the rule language; the
// client collects formats' rules and `register-formats.js` writes them to each site's `formats` table — a deploy
// step). A map is judged by its pattern's grants with its own spread over them, as a page is by its pattern's
// (owner decision, 2026-12-02: per-map View / Edit on the existing verb strings, no separate permissions verb):
// readable when nothing is granted at all, else with view-page; made by create-page; changed — including its
// own grants — or deleted by edit-page. Task: planning/shared/tasks/current/mapeditor-editor-themeable-and-v6-default-theme.md
const readOr = (blank, perms) => ({ anyOf: [{ blank }, { perms }] })

const mapeditorFormat = {
  app: "dms-site",
  type: "symbology",
  rules: {
    symbology: {
      owner: ['ancestor:pattern', 'self'],
      escape: { owner: 'site', perms: ['*'] },
      ops: {
        read: readOr(true, ['view-page']),
        create: ['create-page'],
        delete: ['edit-page'],
        edit: { default: ['edit-page'] },
      },
      noChange: ['edit-page'],
    },
  },
  attributes: [
    { key: "name", type: "text", required: true, default: "New Map" },
    { key: "description", type: "text" },
    { key: "symbology", type: "json", default: "{}" },
    { key: "categories", type: "text", isArray: true },
    // the map's thumbnail: the URL of a file in the pattern's dmsEnv, captured on save (MapEditor/thumbnail.js);
    // empty → the default blank image
    { key: "thumbnail", type: "text" },
    // A small summary for the Maps List's cards, written by save beside the thumbnail, so the list never loads
    // `symbology` (~20 kB a map): how many layers, and their names (searched by the list). Maps not saved since
    // these were added have neither; the card shows no count (no backfill, like thumbnails).
    { key: "layer_count", type: "number" },
    { key: "layer_names", type: "text", isArray: true },
    // The symbology row's domain — the map editor's `descendants` scope. The verb STRINGS are the
    // page pattern's (`view-page`/`edit-page`/`create-page`) because that is what the routes and
    // stored grants already use; only the labels are map-editor words.
    // See src/dms/planning/tasks/current/permission-domain-single-source.md.
    {
      key: "authPermissions",
      type: "json",
      required: false,
      default: [],
      permissionDomain: [
        { label: 'View map',   value: 'view-page',   implies: ['read'] },
        { label: 'Edit map',   value: 'edit-page',   implies: ['read', 'edit'] },
        { label: 'Create map', value: 'create-page', implies: ['read', 'create'] },
      ],
    }
  ]
}

export default mapeditorFormat;