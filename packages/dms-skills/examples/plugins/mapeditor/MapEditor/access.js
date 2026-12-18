// Who may do what to one map (symbology row): the pattern's grants with the map's own spread over them — the same
// rule the server judges by (mapeditor.format.js `rules.symbology`), so the editor offers what the server allows and
// never less. Verbs are the format's (owner decision 2026-12-02): view-page = View map, edit-page = Edit map.
// The server stays the guard; this only decides what the editor shows.
//
// It IS the server's check: `can` (dms-manager/auth/can.js) over the format's own rule. `<app> Admin` may do
// anything; signed in means holding a session (a token / user id), not the client-side `authed` flag alone.
// `siteAuthPermissions` is the site row's grants (MapEditorContext): a holder of site `*` may do anything.
import { can } from "~/dms/packages/dms/src"
import mapeditorFormat from "../mapeditor.format"

const RULE = mapeditorFormat.rules.symbology

const parse = v => {
  if (!v) return {};
  if (typeof v === 'string') { try { return JSON.parse(v) || {}; } catch { return {}; } }
  return v;
};

// The signed-in / Admin half of the rule, shared by both questions below. `who` is the user as the check
// should see them: signed in by session even when the client's `authed` flag isn't set yet.
function caller(user, app) {
  const signedIn = Boolean(user?.authed || user?.token || user?.id);
  const who = signedIn && !user?.authed ? { ...user, authed: true } : (user || {});
  return { signedIn, who };
}

export function mapAccess({ user, app, patternAuthPermissions, siteAuthPermissions, mapAuthPermissions }) {
  const { signedIn, who } = caller(user, app);
  const ask = (op) => can({ user: who, app, rule: RULE, owners: { 'ancestor:pattern': parse(patternAuthPermissions), site: parse(siteAuthPermissions) }, op, row: { authPermissions: parse(mapAuthPermissions) } }).allow;
  return { canView: ask('read'), canEdit: signedIn && ask('edit') };
}

// What the pattern itself lets the user do (the Maps List's toolbar): Create map (new map, duplicate) and Edit
// pattern (its settings, e.g. hidden categories). Both need a session; `<app> Admin` may do both.
export function patternAccess({ user, app, patternAuthPermissions, siteAuthPermissions }) {
  const { signedIn, who } = caller(user, app);
  const ask = (op) => can({ user: who, app, rule: RULE, owners: { 'ancestor:pattern': parse(patternAuthPermissions), site: parse(siteAuthPermissions) }, op }).allow;
  return { canCreate: signedIn && ask('create'), canEditPattern: signedIn && ask('edit-pattern') };
}
