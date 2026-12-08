# Platform patches from the WCDB music / year-end deploy

**Initiatives:** [dms_author_primitives](../../../../../planning/initiatives/dms_author_primitives.md) · **Status:** next · **Created by:** amuro@albany.edu · **Edited by:** —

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
  - [ ] Decide the rule (owner): installing for a site moves its activation, or the Plugins page / installer
        output says "installed, site still on X" with a one-click switch.
- **Deadlock.** `setActivation` → `ctl.setDataById` (transaction: `data_items` update + `dms.change_log` insert),
  run from `docker exec node -e` while the server was up, failed with `40P01 deadlock detected` (2026-12-06). One
  waiter wanted RowExclusiveLock on `change_log`, the other a ShareLock on another relation. A retry succeeded.
  The running server writes the same tables constantly (now_playing webhook, music sync).
  - [ ] Find the lock order: which statement takes a relation-level ShareLock (a trigger, `LOCK TABLE`, an FK
        check, the sync notifier?) and make both paths take locks in one order, or retry `40P01` once in
        `withTransaction`.
  - [ ] The site row also carries a copy of each activation in `plugin_activations` (`{id, ref, plugin, enabled,
        version}`); it still read `1.1.0` after the switch. Find out whether anything reads that copy's
        `version`. If so, update it with the row; if not, stop writing it.

### 3. Add pattern leaves `subdomain` empty for registered pattern types

Adding the `music` pattern from Admin → Add pattern saved `subdomain: ''`. `mountsForSubdomain` routes an empty
subdomain only on the site's root domain, so on `hub.wcdb.fm` `/music` fell through to the page pattern's `/*`.
That rendered the home page and then crashed (`A.find is not a function` in SectionGroup). Fixed by hand to `*`.
- [ ] `patterns/admin/pages/editSite.jsx` (`attrToAddNew` / the new-row defaults around line 100) and
      `components/AddPatternPicker.jsx`: default a new pattern's subdomain to `*` (single-tenant), or to the
      tenant's label on a tenant host, as the admin row already does.
- [ ] Separately: an unmatched route rendering another pattern's page shouldn't throw. Find where SectionGroup
      gets a non-array.

### 4. `lookup` column type: results menu is clipped

The `lookup` column type (search an outside API through `/_dms/lookup`, pick a result; theme key `lookup`)
renders its results as `absolute … z-40` under the input. Inside a Card or section with `overflow-hidden`, the
list is cut off and can't be clicked (year-end list album search, 2026-12-06). WCDB works around it in its theme
(`lookup.menu` in flow, wcdb plugin 1.1.3). Its default colours also use `--t-*` tokens, which don't follow a
theme's own light/dark switch.
- [ ] Render the menu as a popover: portal to `document.body` (or the layout root), `position: fixed` from the
      input's `getBoundingClientRect()`, flipped up when there's no room below, and repositioned on scroll and
      resize. Keep keyboard handling and `onMouseDown` selection.
- [ ] Note: this column type is newer than some checkouts (the 2026-12-04 local checkout didn't have it). Work
      from current master.

### 5. Card links from a mounted pattern to a root-mounted page pattern

`utils/mountPath.js` `resolveMountPath`: a site-absolute link (`/year_end_list?…`) in a Card on `/admin` is
prefixed with `/admin`, because the public page pattern mounts at `/`, so `collectSiteRootPaths` has no first
segment to exempt for it. The year-end editor's "public page ↗" link goes to `/admin/year_end_list…` (a 404).
The only workaround is a full URL with the host.
- [ ] Give authors a way to say "site root": e.g. treat `isLinkExternal` links as already resolved, or a
      `~/`-style prefix for site-root paths, or let `resolveMountPath` exempt any path that matches a page slug
      of the root pattern. Prefer the smallest rule an author can see in the column settings.

### 6. `/admin/edit/<slug>` redirects to `/` on a fresh load

On hub.wcdb.fm, loading `/admin/edit/my_profile` directly, signed in as a `wcdb Admin` (token in localStorage),
lands on `/`. Clicking the page's own Edit link (client navigation) opens the editor fine. Likely the edit
route's auth check runs before the user's groups load (the `isAuthenticating` placeholder) and sends home.
- [ ] Reproduce, then make the page pattern's edit route wait on `user.isAuthenticating` the way the `music` and
      `qa` siteConfigs' `checkAuth` do.

### 7. No "signed-in users only" grant

The `music` pattern needs any signed-in user, and no one signed out. Grants can't express that. A pattern with
no `authPermissions` inherits the site's (which grant `public` view on a public site), and a group grant sends
signed-in users without the group home. The WCDB plugin does it in code (`checkAuth`: `!user.authed` → login).
- [ ] Add a built-in grantee for "any signed-in user" (e.g. an `authenticated` group every authed user carries,
      as `public` is for everyone), so an author can set it in the permissions editor. Then the music pattern can
      drop its custom `checkAuth`.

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
