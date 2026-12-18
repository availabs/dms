# Auth: one client check (`can`) in dms-manager, replacing `isUserAuthed`

**Initiatives:** [dms_data_safety](../../../../../planning/initiatives/dms_data_safety.md) (primary), [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) · **Status:** done · **Created by:** amuro@albany.edu · **Edited by:** —

## Objective

The browser has one way to ask "may this user do this?", it gives the server's answer, and it lives in one
folder. Today there are two systems: `isUserAuthed` (a name-match with "nothing granted, so allow" shortcuts)
and the rule interpreter the admin uses. The owner does not want two systems maintained for the same thing
(2026-12-11).

## Decisions (owner, 2026-12-11)

- **One check replaces `isUserAuthed` everywhere.** No second helper for new code.
- **It does not live in `utils/`.** It goes in the `dms-manager` folder.
- **Its name:** in an `auth` folder it can be `allow()` or `can()` (owner, later the same day). Built as `can`.
- **All the client auth code moves into that folder with it**, including `authJudge` and the permissions
  helpers.
- **A pattern changes the check only by passing config, never code.** The two hand-written versions in the
  pages and datasets `siteConfig.jsx` go.

## Where the code is today (`packages/dms/src/`)

| Place | Lines | What it is | Imported by |
|---|---|---|---|
| `utils/auth.js` | 130 | `isUserAuthed` (the name-match and its two "nothing granted → allow" lines), `mergeAuthPermissions`, `resolveSubdomainAuthPermissions`, `hasAuthGrants`, `canOpenManagePage`, `rankUserGroups` | 22 files |
| `utils/authJudge.js` | 254 | the rule interpreter, a copy of dms-server's kept identical by `authJudge.sync.test.js` | 4 files |
| `utils/adminPermissions.js` | 121 | `siteCan`, `patternCan`, `patternActions`: the admin's checks, already on the interpreter | 19 files |
| `dms-manager/_auth.js` | 77 | the route guard (`defaultCheck`, `defaultCheckAuth`): sends a visitor to login or home | 1 file |
| `patterns/page/siteConfig.jsx` | ~20 | a bound `isUserAuthed(perms, pageGrants)` in `CMSContext`; merges a page's grants over the pattern's by hand | — |
| `patterns/datasets/siteConfig.jsx` | ~10 | a bound `isUserAuthed` in the datasets context; hand-writes the app-admin shortcut, the env row's grants and the reach limits | — |

Callers of `isUserAuthed`: about 70 in the pages and datasets components, plus
`src/plugins/mapeditor/MapEditor/access.js` and three files under `src/themes/transportny/` in dms-template.

## Proposed shape (to confirm in Phase 0)

```
dms-manager/auth/
  authAllow.js      the one check
  judge.js          the interpreter (was utils/authJudge.js)
  grants.js         reading grants off rows: merge, subdomain, reach (from utils/auth.js)
  admin.js          siteCan / patternCan / patternActions, as calls to authAllow (was utils/adminPermissions.js)
  routeGuard.js     was dms-manager/_auth.js
```

File names are a proposal (assistant's); the owner named the folder and the function.

- **`authAllow({ user, rule, grants, op | verb, row })`** returns the interpreter's `{ allow, reason }`. Like
  the server's `authorize`, it answers both forms: an operation on a row ("edit this note") and a permission
  name on a subject ("update-source on this source"). Every `isUserAuthed(perms)` call is the second form.
- **Route components get it bound**: the wrapper (`dms-manager/wrapper.jsx`) hands each one
  `authAllow(op, row)` beside `item`, `dataItems`, `apiUpdate` and `apiLoad`.
- **What a pattern passes is data**:
  - the rule per row kind: already declared in its format files and held by the registry (`authRules`);
  - where each owner position's grants come from among the rows the route loads (`self`, `parent`,
    `ancestor:<kind>`, `site`), as a mapping in the route config, not a function.
- No "nothing granted → allow" shortcut anywhere. Whether blank grants mean open is what the rule says for
  that operation (`{ blank: true }`), as on the server.

## Phases

### Phase 0 — confirm the design against the code — DONE (2026-12-11)

- [x] **Grants in hand.** The route builder (`render/spa/utils/index.js`) already gives every pattern's
      `siteConfig` its own resolved grants (`authPermissions`) and the site's (`adminAuthPermissions`). A
      row's own grants are on the row. So nothing new has to be loaded for `self`, `ancestor:pattern` and
      `site`. The datasets env row's grants are in its `siteConfig` too (`envAuthPermissions`).
- [x] **The interpreter covers the hand-written versions**: a `[]` override strips an inherited grant
      (`mergeAuthPermissions`), `reach` (`inherit` / `override`), the app-admin shortcut and a permission name
      asked of the owner are all in the server's `authorize` and are mirrored in `can.js`. Not mirrored
      (server only): sealed rows, `serverOnly` kinds, rule variants, the checks on writing `authPermissions`.
- [x] **Rows did not carry their creator.** List and row requests asked for `id, updated_at, created_at`
      but not `created_by`, so a `creator` rule could not be judged in the browser. Added to the four
      requests in `api/createRequest.js`.
- [x] The ~70 callers: moved in Phase 2.

### Phase 1 — the folder and the check — DONE (2026-12-11)

- [x] `dms-manager/auth/`: `judge.js` (was `utils/authJudge.js`), `permissions.js` (was `utils/auth.js`),
      `admin.js` (was `utils/adminPermissions.js`), `routeGuard.js` (was `dms-manager/_auth.js`), with their
      tests (`judge.sync.test.js`, `permissions.test.js`). 50 import specifiers in 41 files rewritten, in
      the library and in dms-template's themes and plugins; docs and comments updated.
- [x] `dms-manager/auth/can.js`: `can({ user, app, rule, owners, op, row })` → `{ allow, reason }`. `op` is a
      structural op on a row or a permission name. An edit asked without fields is judged on the rule's
      `default` (not as a no-change save). `ownersIn` is now in the client `judge.js` and in the sync test.
- [x] Tests: `dms-manager/auth/can.test.js`, 13 (read / create / edit / delete, creator, site escape, app
      admin and `reach.override`, `reach.inherit`, `[]` strip, a missing owner is closed, per-subdomain and
      string grants, permission names, a kind with no rule). The folder's 43 tests pass.
- [x] The wrapper hands every route component `can(op, row)`. The rule is the route's own format's
      (`format.rules[<row kind>]`); the owners come from the pattern's config as data:
      `authOwners: { 'ancestor:pattern': authPermissions, site: adminAuthPermissions }`.
- [x] `siteCan` / `patternCan` as calls to `can`: done in Phase 2.

### Phase 2 — move the callers — DONE (2026-12-11)

- [x] Pages pattern: `CMSContext` carries `can(op, row)`; the bound `isUserAuthed` and its merge code are deleted.
- [x] Datasets pattern: same; the hand-written admin / reach / env logic is deleted. Its owners are config:
      `authOwners: { 'ancestor:dmsenv': <pattern grants joined with the env's>, site }`.
- [x] Every call site in the two patterns' components (57 calls, 31 files). A call that passed a row's own
      grants is now `can(perms, { authPermissions })`.
- [x] `pattern2routes` gives every pattern `authOwners` (its own grants and the site's) unless it returns its own.
- [x] `dms-manager/auth/routeGuard.js` judges with `can`: pattern grants, site `*`, `<app> Admin`. Signed out,
      every route on the chain that names permissions must pass; signed in, one permission from the chain.
      Its "the pattern grants nothing, so allow" clause is gone.
- [x] Raw callers: admin pages editor (the page rule's `delete`), auth users / person pages (`siteCan`),
      the islands chrome, `canOpenManagePage` (a plain name-match now).
- [x] dms-template: the map editor's `access.js` (the format's own rule) and the TransportNY report access
      helpers, hook and test.
- [x] `isUserAuthed` and its export are deleted; `can` is exported from `index.js`.
- [x] `siteCan` / `patternCan` (`auth/admin.js`) call `can`.
- [x] The islands chrome gets `siteAdmins` in the island (only the grantees holding site `*`, via
      `holdersOf`, not the site's whole grant list), and the map editor's context carries the site's grants.

### Phase 3 — the starter — DONE (2026-12-11)

- [x] Notes example gates Post, Edit and Delete with `can` and has an edit action. It returns no
      `authOwners`: the route builder's default (the pattern's grants and the site's) is what it needs.
- [x] The starter's `AGENTS.md` has a Permissions section: the three places, the forms a rule can take, the
      built-in groups, `can`, `no-access` rows, changing a row.
- [x] The same text is in `skills/writing-permission-rules.md`, indexed in `skills/README.md` and linked from
      `registering-a-pattern-type.md`.

## Behaviour change to expect

On a site that has granted nothing, signed-in users see edit buttons today and will not afterwards. That
matches what the server allows under `enforce`. On a site still on `log`, the buttons would go while the
server still accepts the write.

## Open question for the owner

None for this task's work. Phase 2 was done on 2026-12-11 as a step of removing `log` (owner). The browser check
turned up one about the datasets Access tab, at the end ("Questions for the owner"); it is not this task's work.

## Files

`packages/dms/src/dms-manager/`, `utils/auth.js`, `utils/authJudge.js`, `utils/adminPermissions.js`,
`patterns/page/siteConfig.jsx`, `patterns/datasets/siteConfig.jsx`, the ~70 callers, `index.js`,
`packages/create-dms-app/template/`, and in dms-template `src/plugins/mapeditor/MapEditor/access.js` and
`src/themes/transportny/components/`.

## Testing

- [x] `authJudge.sync.test.js` (client copy equals the server's) still passes from the new location.
- [x] `can` tests: both forms, blank grants per rule, creator, site escape, reach.
- [x] A signed-in user with no grants, a granted user and a site admin, on a pages site and a datasets site,
      in a browser: the buttons shown match what the server accepts. Done 2026-12-16 (headless Chrome, below);
      one mismatch found and fixed, one gap in the safe direction left as a follow-up.

## Progress log

- 2026-12-11: task created from the section D discussion.
- 2026-12-11: Phases 0 and 1 and the starter example built and checked. Library suite: the same 20 failures
  as before the change, none in a touched file. Release smoke test passes. Phase 2 not started.
- 2026-12-11: Phase 2 built. Tests: library suite back to the same 20 known failures (`accessPages.render`
  now provides the pattern's app, which the gate used to get past by the "nothing granted" pass);
  TransportNY report access and map editor tests pass; release smoke test passes. Browser, starter pages
  site: with nothing granted, signed out goes to sign-in and a signed-in user with no grants gets "You do
  not have permission" and is sent home from `/edit`; with `public: view-page` and
  `authenticated: view-page, edit-page`, signed out reads the page and is sent to sign-in from `/edit`, the
  signed-in user opens the editor; the site admin has everything in both. Not opened in a browser: a
  datasets pattern, the map editor, any dms-template site.
- 2026-12-11: `siteCan` / `patternCan` through `can`; site grants to the islands chrome and the map editor.
  Tests unchanged (the same 20 known failures; `adminPermissions` keeps its 2). Browser, starter pages site:
  a user holding site `*` who is not `<app> Admin`, with nothing on the pages pattern, opens the page, the
  editor (with publish controls) and the admin. Not opened in a browser: the map editor, an islands-rendered page.
- 2026-12-11: duplicates removed after the move: `permissions.js`'s own `mergeAuthPermissions` and
  `admin.js`'s own `isAppAdmin` now re-export the interpreter's; the map editor's unused `isAdmin`. Guide and
  skill written. Notes rechecked in a browser on the default owners: signed out reads with no form, the
  second user gets Edit/Delete on their own note only, the admin on every note.
- 2026-12-16: the browser check. A starter app made from the working tree's packed packages, "Dashboard" start (a
  pages pattern `Dashboard` at `/` and a datasets pattern `Data` at `/datasets` over env `default`, one internal
  source), port 5320. Users: `plain` (signed in, no grants), `granted` (on Dashboard: View Page, Edit Page Content,
  Create Page, Publish Page; on Data: View Sources, Create Source, View source, Update source, Edit source data), the
  site admin. Shown = what headless Chrome offered (`/` edit link, `/edit`, `/datasets` "new source", the internal
  source's tabs and controls); accepted = the same user's token through `dms raw update` / `raw create` (page edit,
  page create, source update, source create).
  - Pages: signed out → sign-in; `plain` sees no edit link and `/edit` sends them home, and the server refuses
    (`missing edit-page`, `missing create-page`); `granted` and the admin get the editor (edit bar, Publish) and the
    server accepts the edit and the create. They match.
  - **Datasets, mismatch found and fixed.** The datasets pattern joined its own grants into the env's
    (`siteConfig.jsx` `unionGrants`), so `granted`, granted on the pattern's Access tab, saw "new source", Upload,
    Validate, Edit columns, Mark authoritative; the server refused all of them (`missing update-source; blank row`,
    `missing create-source`): it judges a source on the env row only (`owners.js`, rule 2). Now the owner is the
    env's grants alone, as on the server; after it `granted` saw only the table tab, as the server allows.
  - With the grants given on the env ("Access on default" in the pattern's Overview) and View Pattern on the Data
    pattern, `granted` sees "new source" and the source controls, and the server accepts the source update and a
    source create. `plain` stays refused (`missing create-source`, `missing update-source`). They match.
  - **Follow-up (not fixed, dms-server):** without View Pattern on the datasets pattern, a user gets the pattern
    as the `no-access` stub (`routes/dms/dms.route.js`), which leaves out `dmsEnvId`, so the browser can't find the
    env and shows nothing while the server would accept their env grants. The safe direction, but the env grants
    look broken. Adding `dmsEnvId` to the stub (routing information, like `base_url`) fixes it; that file was
    outside this pass. Also: the datasets pattern's own Access tab offers the source verbs (Create Source, Update
    source, …), which the server never reads there; see the question below.
  - Screenshots: `/tmp/claude-1000/s/437008218592/scratchpad/small_lib/shots/auth_{anon,plain,granted,admin}_{edit,source}.png`.
  - Library suite after: the same 20 known failures.

## Questions for the owner

- A datasets pattern's Access tab lists the source verbs (View Sources, Create Source, Update source, Edit source
  data, …) and saves them on the pattern row, but the server judges sources on the env row only, so those grants do
  nothing. Should that tab write the env row (as the Overview's "Access on <env>" does), offer only the pattern's own
  verbs, or should the server read the pattern's grants again? (2026-12-16)
