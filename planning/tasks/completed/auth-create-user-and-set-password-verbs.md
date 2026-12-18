# Auth: verbs for creating a user with a password and setting a user's password

**Initiatives:** [plat_agent_built_apps](../../../../../planning/initiatives/plat_agent_built_apps.md) (primary), [shared_server_security](../../../../../planning/initiatives/shared_server_security.md) · **Status:** done · **Created by:** amuro@albany.edu · **Edited by:** amuro@albany.edu

**Project:** DMS library (`src/dms` submodule) · **Topic:** dms-server + patterns/auth · **Filed:** 2026-12-10

## Objective

A site admin can create a user with a known password, and set another user's password, each under its own
permission verb. A person at the server's own machine can do the same from a command, with no mail set up.

Owner, 2026-12-10: "we need to add those abilities to auth, they need their own verb creating a user and
setting passwords", and "I am also open to adding a cli or dms-server command but it needs to be safe".

## Why now

The fresh-agent run on the starter template (2026-12-10, `create-dms-app-starter.md`) was blocked here: an
agent that had written "creator or someone with the edit permission" rules could not test them, because it
could not make a second user it could sign in as. On a machine with no mail:

- "Add person" takes only an email and mails a generated password (`/signup/assign/group`). Nothing arrives.
- "Reset password" (`/password/reset`) says an email was sent, and the log prints `generated pwd` with no value.
- The two routes that take a password, `/create/user` and `/password/force`, are for platform admins only
  (`platformAuthority`: members of the `AVAIL` group). A new app has no such group.

The sf2e port needs players, GMs and an owner as separate sign-ins, so it is blocked by the same thing.

## Current state (read from code 2026-12-10)

| Route | Who may call it | What it does |
|---|---|---|
| `POST /signup/assign/group` with a token | `auth-users` on the site row, and may manage the group (`mayAddToGroup`) | creates the user with a generated password and mails it; with no token it is self-signup into the public group |
| `POST /create/user` | platform admin | creates a user with the caller's password in a named group |
| `POST /password/force` | platform admin | sets any user's password |
| `POST /password/reset` | **anyone, no sign-in** | sets a new random password for the email given and mails it |
| `POST /password/update` | the user, with the current password | changes their own password |
| `POST /user/create/fake` | platform admin | creates `fake.user.N@fake.email.com` with a fixed password |
| `POST /invite`, `/invite/accept` | level-based; no client calls them | unfinished (`auth-invite-link-and-reset-hardening.md`) |

What the new verbs build on, all in `dms-server/src/auth/utils/permissions.js`:

- **Site verbs.** Users are not DMS rows, so verbs over them are granted on the site row and judged by
  `can(user, perm, scope)`; `${app} Admin` always passes. `auth-users`, `auth-groups` and `view-as` are
  declared in the site's permission list (`packages/dms/src/patterns/admin/admin.format.js`).
- **Protected groups.** `canManageGroup` / `canManageGroupIn`: a group holding `*`, `auth-groups` or
  `edit-pattern-permissions`, and `${app} Admin`, can be changed only by admins and explicit `*` holders.
- **Users span sites.** One auth database serves every site on a server. `coversProjects` already refuses
  an action on a user who also belongs to a project the caller does not hold the verb in.
- **Sessions.** A token carries a stamp of the password and `users.session_version`
  (`login-token-password-stamp.md`, `auth-sessions-renew-on-use.md`), so a password change ends that user's
  sessions.

## Proposed changes

### 1. Two site verbs

Added to the site's permission list in `admin.format.js`, both `implies: []`, bucket `manage`:

| Verb | Label | Lets the holder |
|---|---|---|
| `create-user` | Create Users | create an account with a password, in a group of this site |
| `set-user-password` | Set Passwords | set the password of a user of this site |

`auth-users` does **not** imply either. Its comment in `auth.format.js` says why: widening what an existing
verb means would quietly widen every grant already made. A site that wants its user managers to have these
grants them.

### 2. Two routes, new ones

`POST /user/create` and `POST /user/password/set`, each its own route with its own check. No flag on an
existing route decides who gets a password (the same reasoning as "destructive routes never take a preview
flag" in `dms-server/CLAUDE.md`: an older server would ignore the flag and do the open thing).

**`/user/create`** `{ token, app, email, password, group }`
- Caller holds `create-user` on the site row.
- `group` is required, belongs to this site, and the caller may manage it (`canManageGroupIn`). So nobody
  creates an admin without being one.
- Refuses an email that already has an account. An existing person is added to a group the existing way;
  this route never becomes a second way to set a password.
- The caller supplies the password. The server does not generate one and nothing returns or logs it.

**`/user/password/set`** `{ token, app, userEmail, password }`
- Caller holds `set-user-password` on the site row.
- The target is a member of this site, and the caller holds the verb in **every** project the target
  belongs to (`coversProjects`). Without this, an admin of one site could take over an account that
  administers another site on the same server.
- If the target is in a protected group, the caller must be able to manage that group. A user manager
  cannot set an admin's password and sign in as them.
- A caller may not use this route on their own account; that stays `/password/update`, which asks for the
  current password.
- Bumps the target's `session_version`, records the change in the access log (who, whom, which site; never
  the password), and mails the target a "your password was changed by <caller>" notice when mail is set up.

`/create/user` and `/password/force` keep their platform-admin check and call the same two functions, so
there is one implementation of each.

### 3. A command on the server's own machine

`dms-server user add <email>` and `dms-server user password <email>`, beside `dms-server formats`. They open
the auth database from this folder's configuration, as the launcher does, and make no HTTP request.

What makes it safe:

- **No new remote surface.** It works only for someone who can already run a program against the database
  file or connection, and that person can already write the `users` table. The `dms` CLI, which talks to a
  server over HTTP, gets no unauthenticated path: a `dms user create` there would call the routes above
  with the caller's token and be judged by the same verbs.
- **The password never appears in a command line.** It is typed at a prompt, or read from stdin with
  `--password-stdin`. No `--password <value>` option exists (shell history, process lists).
- **Dry run by default**, as `formats` is: it prints the database it would change, the user, and the groups
  and sites that user belongs to; `--apply` writes.
- **It names its target.** It prints the database before anything else. Against a database that the
  launcher did not create (anything named by `DMS_AUTH_DB_ENV`), it stops unless `--db <config>` repeats
  that name, so a stray production variable in a shell cannot send it to the wrong place.
- **Same effects as the route:** sessions ended, an access-log line with `local command` as the actor, an
  existing email refused by `user add`.
- `user add` takes `--group <name>` (default: the site's public group) and refuses a group that is not in
  the site. It does not create groups.

### 4. Say so when no mail is configured

`sendEmail` returns `false` with no transport, and the callers ignore it. `/signup/assign/group` and
`/password/reset` return `emailSent`, and the People page's dialogs say "No mail is set up on this server"
in place of "You should receive an email shortly". The server stops logging `generated pwd`.

### 5. Client

- People page, "Add person": with `create-user`, the dialog offers "Set a password now" beside the invite.
- Person page: with `set-user-password`, a "Set password" action, hidden for people the server would refuse.
- These pages are being rebuilt now (`access-pages-build-from-v6-designs.md`, uncommitted changes in
  `patterns/auth/access/` on 2026-12-10), so this phase waits for that work to land.

### 6. Starter template

`AGENTS.md` gains a short "Other users" section: `npx dms-server user add`, and granting a group in the admin.

## Phases

1. Server: the two verbs' checks, the two routes, tests — DONE 2026-12-10
2. `dms-server user add` / `user password`, tests — DONE 2026-12-10
3. `emailSent`, and the log line — DONE 2026-12-10
4. The verbs in `admin.format.js` — DONE 2026-12-10. **Each site still needs `register-formats.js` run on
   its server** (or `dms-server formats --apply`) before its Access tab offers them.
5. Client dialogs — DONE; the no-mail messages seen in a browser 2026-12-16
6. Template docs — DONE 2026-12-10. A second user signing in and meeting a `creator` clause — DONE 2026-12-16 (scripted client, below)

## Implementation status (2026-12-10)

**Assessed first: is there a way to do each thing in the UI?** There was for neither. Now:

| Thing | Where in the UI |
|---|---|
| Grant the two verbs | the site's Access tab and a group's page (site row), once the formats are registered |
| Create a user with a password | People → Add person → "Set a password now": email, password, group |
| Set someone's password | a person's page → "Set password", shown only when the server says this caller may |
| …as the platform group | all people → a person → "Set password" (`/password/force`) |
| Learn that no mail is set up | Add person, Send a reset code and Forgot password each say so |

No mockup was drawn: these are three dialogs in the Access pages' existing dialog frame.

**Built as proposed, with these differences.**

- **No blank-row pass.** `auth-users` is let through on a site row with no grants under
  `DMS_AUTH_MODE=log`. The two new verbs are not (`permissions.js holdsOnSite`): `${app} Admin`, or a
  grant that names the verb or `*`. A verb with no history has nothing to stay compatible with.
- **The access log is not written.** It holds refusals only (two outcomes, and its page counts them), so
  a successful change does not belong in it. The record is a server log line, `[auth] <who> set the
  password of <whom> on <site>`, and the notice mailed to the person. A proper audit trail of account
  changes is still missing (also "membership and grant change history" in the Access task).
- **A third, read-only route**, `POST /user/password/set/check`, answers whether `/user/password/set`
  would pass for one person. The person page asks it, because the rule looks at every site the person
  is on and the page sees one.
- **`/users/byProject` returns `may: { createUser, setPassword }`** for the caller, so the People page
  offers only what the routes allow. Both dialogs sit on pages that need `auth-users`; a holder of only
  `create-user` can call the route and has no page for it.
- **The shared implementation** is `auth/utils/accounts.js` (`createAccount`, `setAccountPassword`,
  `checkPassword`). `/create/user` and `/password/force` call it and keep their own check; they do not
  apply the 10-character rule ("behave as before").
- **`/password/reset` was rebuilt in the same pass**: `auth-password-reset-by-code.md`. So "Reset
  password" in the UI is now "Send a reset code".

**Open questions, as built** (still the owner's, listed below; none blocks what was built). 1: 10 characters on the two routes, the command and the reset. 2: no
must-change flag. 3: `${app} Admin` passes without a grant. 4: a database not created in `.dms/` needs
`--db` repeating its name. 5: `/user/create/fake` is **left in place**; deleting it is still yours to
decide.

**Tests.** `tests/test-user-passwords.js` (38, added to `npm test`), `tests/test-launcher.js` (11).
The command was also run end to end in a scratch folder: dry run, create, refuse an existing email,
refuse a short password, refuse with no terminal, set a password, refuse a foreign database without `--db`.

## Open questions (owner)

1. **Password rules.** None exist today (also question 7 of `auth-invite-link-and-reset-hardening.md`).
   Proposed here: at least 10 characters for these two routes and the command, nothing else.
2. **Must the user change a password someone else set?** There is no must-change flag on `users`. Proposed:
   not in this task; the notice email and the access-log line are the record.
3. **Should `${app} Admin` need the verbs granted?** Today an admin passes every site verb. Proposed: unchanged.
4. **The command against a non-local database.** Proposed above: allowed only with `--db` repeating the
   config name. The stricter choice is SQLite-in-`.dms` only.
5. **`/user/create/fake`.** It makes accounts with a fixed, public password. Proposed: delete it once the
   command exists.

## Related, not fixed here

- `/password/reset` needs no sign-in and resets the password of any email it is given. That is Phase 1 and
  Phase 4 of `auth-invite-link-and-reset-hardening.md` (blocked on a decision since 2026-09-24).
- The invite link flow in that task is the right way to add a person who should choose their own password.
  This task is for the cases where someone else must know it: local development, test accounts, an admin
  helping a person who cannot get mail.
- A banner on `/auth/manage/users` in a new app says anyone signed in can manage users and groups
  (reported by the fresh-agent run, unverified).

## Files requiring changes

- `packages/dms-server/src/auth/handlers/user.js`, `handlers/auth.js`, `routes/user.routes.js`,
  `utils/permissions.js` (two verb names), `utils/queries.js`
- `packages/dms-server/bin/dms-server.js`, new `src/scripts/local-user.js`
- `packages/dms-server/tests/test-auth-users.js` (or a new `test-user-passwords.js`), `tests/test-launcher.js`
- `packages/dms/src/patterns/admin/admin.format.js`
- `packages/dms/src/patterns/auth/access/dialogs.jsx`, `person.jsx`
- `packages/create-dms-app/template/AGENTS.md`
- `documentation/dms-server-env.md` if a variable is added; `packages/dms-server/README.md`

## Testing checklist

- [x] `/user/create`: refused without `create-user`; refused with only `auth-users`; refused for a group in
      another site; refused for a protected group by a non-admin; refused for an existing email; works for
      an admin and for a holder of the verb
- [x] `/user/password/set`: refused without the verb; refused for a user also in another site the caller
      does not hold it in; refused for a member of a protected group by a non-admin; refused on oneself;
      the target's old token stops working; the new password signs in
- [x] No response or log line contains a password (the access log is not written)
- [x] `/create/user` and `/password/force` behave as before for a platform admin
- [x] `dms-server user add`: dry run writes nothing; `--apply` with a typed password creates a user who can
      sign in; an existing email is refused; no `--password` option; a non-local database needs `--db`
- [x] `dms-server user password`: the same, and the user's sessions end
- [x] With no mail set up, "Add person" and "Reset password" say so. **Checked 2026-12-16** in headless Chrome, in
      an app made from the packed packages (no SMTP): Add person → "third@example.com was added, but no mail is
      set up on this server, so the temporary password reached nobody. Open their page and set a password for
      them."; a person's "Send a reset code" → "No mail is set up on this server, so no code was sent. Set a
      password for them instead."; signed out, Forgot password → "No mail is set up on this server, so no code
      can be sent. Ask a site admin to set a password for you." No console errors; the server log has no
      password line.
- [x] In an app from `npm create dms-app`: a second user, signed in, meets the Notes rule's `creator` clause.
      **Checked 2026-12-16 with a scripted client, not a model agent** (owner's lead allowed it): app from the
      packed packages, site and admin made through the setup form, Notes added under Add pattern;
      `npx dms-server user add second@example.com --apply --password-stdin`; both sign in with `POST /login`;
      the admin grants `create-note` to the site's public group with `npx dms raw update`. Then, as the second
      user: create before the grant 403 ("missing create-note"); create after it 200; edit own note 200; edit
      and delete the admin's note 403 ("missing edit-note or create-note as the row's creator"); delete own note
      200; signed out edit 401. The run found a CLI bug, fixed in `dms-cli` the same day: `raw update --set`
      deep-merged a list, so `--set authPermissions.groups.X=[]` could not take a grant away.
