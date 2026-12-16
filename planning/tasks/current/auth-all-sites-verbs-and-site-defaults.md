# Auth: the all-sites pages behind a verb, and what a new site is given

**Initiatives:** [plat_tenant_hub](../../../../../planning/initiatives/plat_tenant_hub.md) · **Status:** in_progress · **Created by:** amuro@albany.edu · **Edited by:** amuro@albany.edu

**Project:** DMS library (`src/dms` submodule) · **Topic:** dms-server + patterns/auth · **Filed:** 2026-12-11

## Objective

The all-sites Access pages (all people, sites, all groups, all sign-ins, one account across sites) are
opened by a verb granted to named groups or people, and no code names a group. A newly set up site or
tenant gets a stated set of groups and grants, written in one place.

Owner, 2026-12-11: "Obviously these can't be gated by a hardcode to AVAIL. I think first of all, it only
ever wants to be available in a multitenent setting. Lets create a task that handles that and the verb and
the defaults for newly set up sites."

Owner, later the same day, on the first draft: "OK for now lets allow the all sites stuff to show up
anywhere and not track whether its a hub or not and just keep the custom verb so that it can be only given
to the proper users". So: **no hub check**, on any server and any site; the verb is the whole gate.

## How it is today (read 2026-12-11)

**The gate is a group name.** `PLATFORM_GROUP = 'AVAIL'` in `dms-server/src/auth/utils/permissions.js`;
`isPlatformAdmin` / `platformAuthority` ask only "is this email in `AVAIL`".

| Where | What it gates |
|---|---|
| `auth/handlers/access.js` | the four all-sites reads (`/access/all/people`, `groups`, `sites`, `signins`) |
| `auth/handlers/user.js` | disable account and its plan, delete account, and one more platform user route |
| `auth/handlers/auth.js` | `/create/user`, `/password/force`, one more |
| `auth/handlers/group.js` | create / delete a group outside a site |
| `auth/handlers/project.js` | list every project, create, delete; **`createProject` links `AVAIL` to the new project at level 10** |
| `auth/handlers/message.js` | message every user |
| `access-log/index.js` | the log with no app |
| client `patterns/auth/access/AccessShell.jsx` | `PLATFORM_GROUP = 'AVAIL'` shows the "all sites" nav |
| client `utils/auth.js canOpenManagePage` | `groups.includes('AVAIL')` for admin-only pages |

**It is not tied to a hub.** Any server, single-site or not, serves these routes to an `AVAIL` member.
Their reach is every project in the auth database, tenants of the hub or not.

**The hub's own rows** (`hub`, availabs.com): the site row grants `AVAIL: *`, `hub Admin: *`, `public: []`.
The Admin and page patterns have no grants of their own; the Auth pattern carries a leftover copy.
Tenants are `tenant` rows listed on the hub's site row (`mny`, `tny`, `fusion`, …), each its own app.

**A new site's defaults are written in three places.**
- `/init/setup` (`auth/handlers/auth.js initSetup`): makes the project, `<app> Admin` (level 10) and
  `<app> Public` (level 0), and puts the first user in `<app> Admin`.
- The client (`dms/src/utils/tenantProvisioning.js`): writes `{ groups: { '<app> Admin': ['*'], public: [] } }`
  on the site row and again on the auth pattern.
- `/project/create`: links `AVAIL` to the project.

## Design

### 1. One verb, on any site's row

| Verb | Label | Opens |
|---|---|---|
| `all-sites` | All Sites | every all-sites page and action: the four lists, one account across sites, disable and delete account, set a password, groups outside a site |

- Declared in `patterns/admin/admin.format.js` on the site row's permission list, `bucket: 'manage'`,
  `implies: []`.
- It works on whichever site the holder is signed in to: no hub, tenant or multi-tenant check. Reach
  stays every project in the auth database, as today.
- The answer reaches the client as `may.allSites` on `/users/byProject`; `AccessShell` shows the
  "all sites" nav from that and holds no rule.

### 2. The verb is given only on purpose

Without a hub check, the verb on **any** site's row opens **every** site's accounts. A site verb is
normally held by `<app> Admin` and by anyone granted `*`, and a site's admins edit their own site row.
Left like that, every tenant's admin could see and disable accounts on every other tenant. So this one
verb is judged differently from the rest:

- **Named, never implied.** Only a grant that lists `all-sites` counts. `*` does not cover it and
  `<app> Admin` does not pass. (`holdsOnSite` already drops the blank-row pass; this drops two more.)
- **Only a holder can give it.** A write to a site row's grants that adds `all-sites` for anyone is
  refused unless the writer holds it. Removing it is open to whoever can edit the grants.
- **The first holder comes from the server**, not a browser: a dry-run script (and `dms-server`
  subcommand) that adds the grant to a named group or person on a named site.
- The verb appears in every site's Access tab. To someone who does not hold it, it is shown as not
  theirs to give.

This is a second kind of verb (explicit-only, holder-grants). It is declared as data on the verb in the
format (`explicit: true` or similar) and read by the judge and the grants editor, so no code names
`all-sites`. Add the row to `documentation/extension-points.md`.

### 3. No group name in code

- Delete `PLATFORM_GROUP`, `isPlatformAdmin`, `platformAuthority` and the two client checks.

| Today (`AVAIL`) | Becomes |
|---|---|
| all-sites reads; disable / delete account; `/password/force`; `/create/user` | `all-sites` |
| groups outside a site; message every user; access log with no app | `all-sites` |
| list / create / delete projects | `all-sites` |
| `canOpenManagePage(…, null)` "admins only" | `<app> Admin` only |

- These routes name no site today. They will take the site the caller is on (`app`), and the verb is
  judged on that site's row.
- **Existing holders are carried over by the script, not by code**: for each site row that grants
  `AVAIL: *`, it adds `AVAIL: ['all-sites']` beside it (dry run first). Until it has run on a server,
  `AVAIL` members there lose the all-sites pages, so run it with the upgrade.

### 4. What a new site is given

One function on the server states it; `/init/setup`, tenant provisioning and `dms-server` (the starter)
all call it. The client stops writing grants of its own.

| | New site or tenant | New root site of a hub |
|---|---|---|
| Groups | `<app> Admin`, `<app> Public` | the same |
| First user | in `<app> Admin` | the same |
| Site row grants | `<app> Admin: *`, `public: []` | the same |
| Auth pattern grants | none (its verbs are judged on the site row) | none |
| Other groups linked | none: **`/project/create` stops linking `AVAIL`** | none |
| Rule mode | `enforce` | `enforce` |
| `all-sites` | nobody | nobody, until the script names a holder |

- Whoever runs the platform reaches a site through the all-sites pages and the `all-sites` verb, not
  through membership of a group quietly linked to every project.
- `create-user` and `set-user-password` go to nobody but `<app> Admin` by default.

## Phases

1. **The verb** — DONE 2026-12-11
2. **The all-sites routes** check it; the client shows the nav from it — DONE 2026-12-11 (not seen in a browser)
3. **The script** that names a holder — DONE 2026-12-11
4. **The rest of the `AVAIL` call sites**, the names deleted, a guard test — DONE 2026-12-11
5. **New-site defaults** — DONE 2026-12-11, with the client left as it was (below)
6. Docs — `documentation/admin-permissions.md` DONE; the Access build task's "all sites" section not touched

## Implementation status (2026-12-11)

**Built as designed, with these differences.**

- **People only, never a group.** The design let a group hold the verb (`AVAIL: ['all-sites']`). A
  group's members are managed per site, by that site's admins, so any site a holding group is linked to
  could add people to it. The verb is held by a person the site row names by id, and a grant to a group
  is refused. The script's `--from-group AVAIL` names the group's members as of the run; later members
  get nothing.
- **The holder must belong to the site** (be in a group of its project), as every other site verb asks.
  The script warns about a named person who is not.
- **The verb is named in server code** (`routes/auth/grants.js EXPLICIT_VERBS`), not read from the
  formats: a site whose formats are not registered has to be held to it too. The format entry carries
  `explicit: true` for the client; nothing reads that key yet, so it is not listed as an extension point.
- **The client works the gate out from the site row's grants** (`AccessShell`: the row names this user),
  not from a `may` on `/users/byProject`, which someone without `auth-users` cannot call.
- **A holder's password.** `/user/password/set` refuses a target the site row names for `all-sites`
  unless the caller holds it too. Otherwise a holder of `set-user-password` could take over the account.
- **The guard on giving it** (`routes/auth/index.js explicitWrite`) runs before the `<app> Admin`
  shortcut and is enforced under `log` mode. It also refuses a create that carries the verb and a mass
  edit of a grants column that mentions it.
- **New-site defaults.** `routes/auth/siteDefaults.js` states them. `/init/setup` takes its group names
  from it, and a site row created with no grants gets `<app> Admin: *`, `public: []` (a write check on
  the `site` kind). The client's provisioning still sends the same grants, and still writes them on the
  auth pattern: an older server would otherwise get a site with a blank row. Removing the client's copy
  is left for after the servers are current.
- **The access log** for another app or for rows with no app: `all-sites` on the site the request comes
  from. `<app> Admin` still reads its own app's.
- **No `dms-server` subcommand** for the script; it is run as
  `node src/scripts/grant-all-sites.js --db <dms> --auth-db <auth> --app <site> --user <email> [--apply]`.

**Not done.**
- The grants editor does not mark the verb as one the reader cannot give; a refused save shows the
  server's reason. Whether the editor can grant to one person at all was not checked.
- The old `pages/authUsers.jsx` / `authGroups.jsx` call the same routes and were not looked at.
- Write paths other than `dms.data.create` / `edit` / `massedit` / `type.edit` (sync push, server-side
  writers) were not audited for a way to carry the verb onto a site row.

**To run on a server that has `AVAIL` members using the all-sites pages** (they lose them until then):

```
node src/scripts/grant-all-sites.js --db <dms config> --auth-db <auth config> --app <site> --from-group AVAIL
```
then again with `--apply`.

**Tests.** `tests/test-all-sites-verb.js` (13: the guard, the defaults, the script, no group name in
auth code), `test-auth-platform.js` (15, rewritten for the verb), `test-auth-access.js` (13),
`test-user-passwords.js` (40), `test-access-log.js` (14), `test-auth-groups.js` (20 of 22; the same two
fail without this change). Client: `accessPages.render.test.jsx` (the nav shows for a named person, not
for a site admin, a `*` holder or a group). The first two server files are now in `npm test`.

## Decided (owner, 2026-12-11)

- No hub or multi-tenant check: the pages show on any site to a holder of the verb.
- One custom verb is the gate, for looking and acting alike ("one verb is correct for now").
- `AVAIL` links and grants that exist on a site stay as they are. This task removes none.
- `/project/create` stops linking `AVAIL` to each new project (phase 5).

## Note for the build

Formats must be registered on each site before its Access tab offers the verb. The script in phase 3
writes the grant directly, so the first holder does not depend on that.

## Files (expected)

- `dms-server/src/auth/utils/permissions.js`, `auth/handlers/{access,user,auth,group,project,message}.js`,
  `auth/routes/access.routes.js`, `auth/index.js`, `access-log/index.js`
- `dms/src/patterns/admin/admin.format.js`, `patterns/auth/access/AccessShell.jsx`, `utils/auth.js`,
  `utils/tenantProvisioning.js`, `patterns/admin/pages/createSite.jsx`
- Tests: `tests/test-auth-access.js`, `test-auth-platform.js`, a new defaults test

## Testing checklist

- [x] a named `all-sites` grant passes on any site; `<app> Admin` and a `*` grant are refused
- [x] a site admin without the verb cannot add it to their site row; a holder can; anyone who can edit the grants can remove it
- [x] the script: dry run writes nothing; apply names a holder; `--from-group` names the group's members
- [x] a member of a group named `AVAIL` with no grant is refused everywhere
- [ ] after the script, today's `AVAIL` members see what they saw before
- [x] a new site and a new tenant each get exactly the table's groups and grants; no group is linked by
      `/project/create`
- [ ] in a browser: the "all sites" nav for a holder, absent for a site admin without the verb
