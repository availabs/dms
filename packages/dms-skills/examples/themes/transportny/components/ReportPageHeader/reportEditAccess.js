import { makeUserTag } from '../RouteTagBrowserModal/tagCategories';

// Who may author a report page (report-edit-button-owner-gate.md). Client groups hold only `create-page`
// at the pattern level; the person who creates or copies a report gets full access on THAT page through
// a page-level grant (`ownerPagePermissions`). CMSContext's `can(permissions, { authPermissions })` spreads
// the page grant over the pattern's, so the checks below see it.

// The permissions the page pattern's `/edit/*` route requires (patterns/page/siteConfig.jsx) — the same
// list the page pattern's own user-menu edit toggle checks (userMenu.jsx `EditControl`). The route guard
// (dms-manager/_auth.js) reads only the PATTERN grants and sends anyone holding none of them to `/`.
export const EDIT_PAGE_PERMISSIONS = ['create-page', 'edit-page', 'edit-page-permissions', 'publish-page'];

// What editing a page's content takes — the check section.jsx makes (`canEditPageContent`), pattern
// grants merged with the page's own.
export const CONTENT_EDIT_PERMISSIONS = ['edit-page', 'edit-page-layout'];

// Gets past the `/edit/*` route at all: the pattern grant must pass (the route guard never sees the
// page), and so must the page-merged check PageEdit runs (`isEditDenied`, edit/index.jsx).
export function canPassEditRoute({ user, can, pageAuthPermissions }) {
  if (!user?.authed || typeof can !== 'function') return false;
  if (!can(EDIT_PAGE_PERMISSIONS)) return false;
  return !pageAuthPermissions || can(EDIT_PAGE_PERMISSIONS, { authPermissions: pageAuthPermissions });
}

// Can change this page's content. Gates the report components' own edit-mode affordances (header fields,
// tags, publish-on-Done, ReportRouteList's mutations, QuickControls), which would otherwise unlock for
// anyone who reaches `/edit/*` — a client user holds `create-page`, so they can reach it on any page.
export function canEditPageContent({ user, can, pageAuthPermissions }) {
  if (!user?.authed || typeof can !== 'function') return false;
  return Boolean(can(CONTENT_EDIT_PERMISSIONS, pageAuthPermissions ? { authPermissions: pageAuthPermissions } : undefined));
}

// Opening this report in the editor would actually let the viewer edit it.
export function canEditReport(args) {
  return canPassEditRoute(args) && canEditPageContent(args);
}

// The page-level grant a new report (Create Report) or a copy (Make a copy) is created with: full access
// for its creator on that one page, the default the page format itself describes ("assign full access (*)
// to the user who created it", page.format.js). Same flat `{users, groups}` shape the pattern uses.
export function ownerPagePermissions(user) {
  return user?.id != null ? { users: { [String(user.id)]: ['*'] } } : undefined;
}

// A report is the viewer's own when its catalog row carries their `user:<id>` tag — the ownership tag
// the report gets on creation (useReportRow.js), on a copy (useSaveAsReport.js `tagsForCopy`) and from
// the old system's `created_by` on conversion.
export function isReportOwner(tags, user) {
  return Boolean(user?.id) && (tags || []).includes(makeUserTag(user.id));
}

// Which of the header's copy/edit buttons render. View mode: the owner who can edit keeps the big Edit
// with "Make a copy" beside it; anyone else signed in gets "Make a copy" as the big button instead.
// Nothing primary renders until the catalog row's tags have loaded, so an owner never sees "Make a
// copy" flash into the slot Edit is about to take. Edit mode: Done (which publishes only when the
// viewer can edit) plus Save as.
export function reportHeaderActions({ editPageMode, tagsLoaded, isOwner, canEdit, hasUser }) {
  if (editPageMode) return { primary: 'done', secondaryCopy: hasUser };
  if (!tagsLoaded) return { primary: null, secondaryCopy: false };
  if (isOwner && canEdit) return { primary: 'edit', secondaryCopy: hasUser };
  return { primary: hasUser ? 'copy' : null, secondaryCopy: false };
}
