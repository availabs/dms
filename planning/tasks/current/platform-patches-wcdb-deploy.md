# Platform patches from the WCDB music / year-end deploy

**Initiatives:** [dms_author_primitives](../../../../../planning/initiatives/dms_author_primitives.md) · **Status:** in progress · **Created by:** amuro@albany.edu · **Edited by:** amuro@albany.edu

## Objective

Deploying the WCDB music library and the year-end lists to hub.wcdb.fm (2026-12-04 → 12-06) ran into seven
library-level problems. Each was worked around in the WCDB plugin, its data, or by hand on the server. This task
fixes them in the library so the next site doesn't hit them. Context: dms-template
`planning/wcdb/tasks/current/music-library-ingest-streaming-releases.md`, `src/plugins/wcdb/README.md`.

Each item stands alone, so they can ship separately.

## Items

### 1. Plugin installer script ships in the image — check

`packages/dms-server/src/scripts/install-plugin-folder.js` was untracked, so the hub image never had it and every
install had to `docker cp` it in. It is tracked now.
- [ ] Confirm the next hub image has it (`docker exec wcdb-hub-server ls src/scripts/install-plugin-folder.js`),
      then drop the `docker cp` from the WCDB install bundle and the RUNBOOK.

### 2. Installing a plugin version doesn't take effect; setActivation can deadlock

- **Pinned activation.** The site's activation row (`<site>|<plugin>:plugin_activation`) stores a `version`.
  Installing a new version (installer or Plugins page) "makes it current" in the plugins folder, but the site
  keeps loading the pinned version. On the hub, 1.1.1 and 1.1.2 were installed and never served: the row stayed
  at 1.1.0 until `setActivation` moved it. Nothing says so.
  - [x] Decide the rule (owner, 2026-12-09): **installing a plugin version switches to it.**
        `plugins/activations.js followCurrent({ plugin, version })`: every app's activation of the plugin that
        names another version is moved to it through `setActivation` (so the write check still applies). Two
        cases stay and are reported: `held`, the version asks for permissions the site hasn't accepted (its
        admin accepts them in Settings → Plugins); `failed`, any other refusal (e.g. the stored config doesn't
        fit the version's settings). Called wherever a version becomes current: `POST /_dms/plugins/install`,
        `POST /_dms/plugins/:name/current` (both answer `sites: { switched, held, failed }`, shown on the hub's
        Plugins page) and `scripts/install-plugin-folder.js --apply` (prints one line per site; registers the
        activation write check itself, since only the server's start does; `--no-current` switches nothing).
        Apps are listed with `orphanSweep.js listApps` (now exported). Tests: `test-plugin-rows.js` (switch,
        refused config, held), `test-plugin-routes.js` (the `sites` answer).
- **Deadlock.** `setActivation` → `ctl.setDataById` (transaction: `data_items` update + `dms.change_log` insert),
  run from `docker exec node -e` while the server was up, failed with `40P01 deadlock detected` (2026-12-06). One
  waiter wanted RowExclusiveLock on `change_log`, the other a ShareLock on another relation. A retry succeeded.
  The running server writes the same tables constantly (now_playing webhook, music sync).
  - [x] Find the lock order. **Cause:** the script's own database init. A fresh process runs
        `db/sql/dms/migrate_dms_core.sql` as ONE transaction on first `getDb()`, and `setActivation` didn't wait
        for it. The file began with `ALTER TABLE dms.change_log ADD COLUMN IF NOT EXISTS …` (ACCESS EXCLUSIVE on
        change_log, taken even when nothing is added, held to the end), then `CREATE INDEX IF NOT EXISTS
        ix_data_items_type_trgm` on every `data_items` (SHARE lock). A write holds `data_items` (row update) and
        then wants `change_log` (insert): opposite order → 40P01. The same race exists for any server start
        beside a running one.
        **Fix:** the change_log ALTER moved after the `data_items` DO block (a LOCK ORDER note heads the file),
        and `setActivation` awaits `awaitReady()` before writing. No `withTransaction` retry: the cause is gone.
  - [x] The site row also carries a copy of each activation in `plugin_activations` (`{id, ref, plugin, enabled,
        version}`); it still read `1.1.0` after the switch. Find out whether anything reads that copy's
        `version`. If so, update it with the row; if not, stop writing it.
        **Finding:** nothing reads it as the truth. The site load (`api/proecessNewData.js`, dms-format refs)
        fetches `plugin` / `enabled` / `version` from each activation row and spreads them OVER the stored ref
        (`{...ref, ...value, ...meta}`), so the row's live version wins; the stored copy shows only if that
        fetch fails. The client writer (`updateDMSAttrs`) and the server's `setActivation` store `{ref, id}`
        only. Not found: what wrote the extra keys (an older client save, or the 2026-12-06 read was the CLI's
        expanded view). No change made; check the stored list with `dms raw get <site id>` next time.

### 3. Add pattern leaves `subdomain` empty for registered pattern types

Adding the `music` pattern from Admin → Add pattern saved `subdomain: ''`. `mountsForSubdomain` routes an empty
subdomain only on the site's root domain, so on `hub.wcdb.fm` `/music` fell through to the page pattern's `/*`.
That rendered the home page and then crashed (`A.find is not a function` in SectionGroup). Fixed by hand to `*`.
- [x] `patterns/admin/pages/editSite.jsx` (`attrToAddNew` / the new-row defaults around line 100) and
      `components/AddPatternPicker.jsx`: default a new pattern's subdomain to `*` (single-tenant), or to the
      tenant's label on a tenant host, as the admin row already does.
      **Done** in `addNewValue`: the picker sends no subdomain, so an empty one becomes `*` on a single-tenant
      site and the tenant's label (as before) on a multi-tenant host.
- [x] Separately: an unmatched route rendering another pattern's page shouldn't throw. Find where SectionGroup
      gets a non-array. **Done:** `sectionGroup.jsx` reads `section_groups` / `sections` as arrays only (anything
      else → `[]`). Which non-array it got on the hub wasn't reproduced.

### 4. `lookup` column type: results menu is clipped

The `lookup` column type (search an outside API through `/_dms/lookup`, pick a result; theme key `lookup`)
renders its results as `absolute … z-40` under the input. Inside a Card or section with `overflow-hidden`, the
list is cut off and can't be clicked (year-end list album search, 2026-12-06). WCDB works around it in its theme
(`lookup.menu` in flow, wcdb plugin 1.1.3). Its default colours also use `--t-*` tokens, which don't follow a
theme's own light/dark switch.
- [x] Render the menu as a popover: portal to `document.body` (or the layout root), `position: fixed` from the
      input's `getBoundingClientRect()`, flipped up when there's no room below, and repositioned on scroll and
      resize. Keep keyboard handling and `onMouseDown` selection.
      **Done** (`ui/columnTypes/lookup.jsx`, MultiSelect's approach): portal to `<body>`, inline `position:
      fixed` + left/width/top-or-bottom (so a theme's `absolute`/`relative` on `menu` no longer matters, and
      WCDB's in-flow workaround still renders as a popover), `--lookup-room` (space on the chosen side) for the
      default theme's `max-h-[min(20rem,var(--lookup-room,20rem))]`, the keyboard-active option kept in view.
      The `--t-*` default colours are unchanged.
      - [ ] After the library deploys: drop WCDB's `lookup.menu` workaround (`src/plugins/wcdb/theme/wcdb_theme.js`)
            back to a plain popover style.
- [ ] Note: this column type is newer than some checkouts (the 2026-12-04 local checkout didn't have it). Work
      from current master.

### 5. Card links from a mounted pattern to a root-mounted page pattern

`utils/mountPath.js` `resolveMountPath`: a site-absolute link (`/year_end_list?…`) in a Card on `/admin` is
prefixed with `/admin`, because the public page pattern mounts at `/`, so `collectSiteRootPaths` has no first
segment to exempt for it. The year-end editor's "public page ↗" link goes to `/admin/year_end_list…` (a 404).
The only workaround is a full URL with the host.
- [x] Give authors a way to say "site root": e.g. treat `isLinkExternal` links as already resolved, or a
      `~/`-style prefix for site-root paths, or let `resolveMountPath` exempt any path that matches a page slug
      of the root pattern. Prefer the smallest rule an author can see in the column settings.
      **Done:** `~/path` = the site root as written, on every mount (`utils/mountPath.js`, tests in
      `utils/mountPath.test.js`). The Card column's Location field shows it as its placeholder ("/page, or
      ~/page for the site root"; `ColumnManager` now passes a control's `placeHolder`). `isLinkExternal` was not
      changed: existing new-tab links on mounted patterns rely on the prefix.
      - [ ] WCDB: change the year-end editor's "public page ↗" location to `~/year_end_list?…` after the deploy.

### 6. `/admin/edit/<slug>` redirects to `/` on a fresh load

On hub.wcdb.fm, loading `/admin/edit/my_profile` directly, signed in as a `wcdb Admin` (token in localStorage),
lands on `/`. Clicking the page's own Edit link (client navigation) opens the editor fine. Likely the edit
route's auth check runs before the user's groups load (the `isAuthenticating` placeholder) and sends home.
- [ ] Reproduce, then make the page pattern's edit route wait on `user.isAuthenticating` the way the `music` and
      `qa` siteConfigs' `checkAuth` do.
      **Fixed, not reproduced live:** the placeholder user (groups `['public']`) failed both gates and was sent
      away: `dms-manager/_auth.js defaultCheckAuth` → `navigate('/')` (the symptom), and the edit page's own
      `isUserAuthed` check → the view page. Both now wait while `user.isAuthenticating` (the check re-runs when
      the user changes). Fixes every pattern using `defaultCheckAuth`.

### 7. No "signed-in users only" grant

The `music` pattern needs any signed-in user, and no one signed out. Grants can't express that. A pattern with
no `authPermissions` inherits the site's (which grant `public` view on a public site), and a group grant sends
signed-in users without the group home. The WCDB plugin does it in code (`checkAuth`: `!user.authed` → login).
- [x] Add a built-in grantee for "any signed-in user" (e.g. an `authenticated` group every authed user carries,
      as `public` is for everyone), so an author can set it in the permissions editor.
      **Done:** group `authenticated`, held by any user with `authed` (never stored on the user, nobody is a
      member):
      - judges: `holds` in `dms-server/routes/auth/grants.js` and its client copy `utils/authJudge.js` (sync test
        passes); the older client checks `utils/auth.js isUserAuthed` and `dms-manager/_auth.js defaultCheckAuth`;
        `routes/uda/sourceRedaction.js trimGrants` keeps the entry for a signed-in reader;
      - offered: `/groups/byproject` lists it after `public` (`auth/handlers/group.js`), the client adds it for an
        older server (`patterns/auth/api.js getGroups`);
      - kept out: grantee listing (`routes/auth/grantees.js namedIn`: no members), the Groups page's "remove from
        site", the nav editors' group pickers (a nav link's groups are matched against `user.groups`).
      A grant to `authenticated` counts as "auth is set" (like any non-`public` group), so a signed-out visitor
      is sent to login. Test: `tests/test-grantees.js`.
      - [ ] Then the music pattern can drop its custom `checkAuth`: grant the pattern `authenticated: view-page`
            (and not `public`) once the hub runs this library.

## Testing checklist

- [ ] 1: the hub image lists the installer.
- [ ] 2: install a new version → the site serves it (or is told clearly it doesn't). `setActivation` under load
      (a webhook burst) doesn't deadlock.
- [ ] 3: Add pattern on a single-tenant site → `subdomain: '*'`; the pattern routes on every host.
- [ ] 4: a `lookup` in a Card inside an `overflow-hidden` section shows every result, clickable, near the bottom of
      the viewport too.
- [ ] 5: a Card on `/admin` linking to a root page pattern's page lands on it.
- [ ] 6: a fresh load of `/admin/edit/<slug>` as an admin opens the editor.
- [ ] 7: a pattern granted to the signed-in grantee: signed out → login; any signed-in user → in.

## Stage log

- 2026-12-06 · next · created from the WCDB music / year-end deploy · amuro@albany.edu
- 2026-12-09 · in progress · items 2 (deadlock, installer note, activation copy), 3, 4, 5, 6, 7 coded; unit tests
  pass (client `utils/`, server grantees / plugin-rows / schema-drift / auth-vocabulary). Not checked live.
- 2026-12-09 · in progress · item 2's rule decided (owner: installing switches); `followCurrent` built into the
  install / make-current routes, the installer script and the Plugins page · amuro@albany.edu
  Open: item 1 (needs the next hub image), item 2's rule (owner), the WCDB follow-ups. `npm run test:auth` fails
  from its first login step with a scratch `auth-sqlite` config: not looked into. 20 other client tests
  (`tests/`) fail in files this didn't touch · amuro@albany.edu
