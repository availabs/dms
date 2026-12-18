// The qa (Tickets) pattern's format.
//
// A pattern must describe every DMS row kind it stores and declare at least one format, even if it
// only saves configuration (documentation/pattern-registry.md). `qa` builds its config from the
// page pattern's (`getPatternType("page").siteConfig[0]`), so its ticket rows are page rows and it
// had no format of its own — which left it with nowhere to hang a `permissionDomain` and therefore
// no grantable verbs beyond the generic three.
//
// A single `settings` attribute is enough to be a real format (owner, 2026-10-30), and it can be
// filled in later. What matters now is that the verb list lives here, in the format, and not in a
// second hand-written vocabulary file.
// See src/dms/planning/tasks/current/permission-domain-single-source.md.

const qaFormat = {
  app: "dms-site",
  type: "qa",
  attributes: [
    {
      key: "settings",
      type: "json",
      default: {},
      permissionDomain: [
        { label: 'View Tickets',     value: 'view-page',        implies: ['read'] },
        { label: 'Edit Tickets',     value: 'edit-page',        implies: ['read', 'edit'] },
        { label: 'Create Ticket',    value: 'create-page',      implies: ['read', 'create'] },
        // the install's datasets
        { label: 'View Ticket Data', value: 'view-source',      implies: ['read'] },
        { label: 'Edit Ticket Data', value: 'edit-source-data', implies: ['read', 'create', 'edit', 'delete'] },
      ],
    },
  ],
}

export default qaFormat
