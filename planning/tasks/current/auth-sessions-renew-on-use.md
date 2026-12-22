# Auth: sessions renew on use and last 30 days, with a way to revoke them

**Initiatives:** [tes_chat_pattern](../../../../../planning/initiatives/tes_chat_pattern.md), [shared_server_security](../../../../../planning/initiatives/shared_server_security.md) · **Status:** built · **Release:** commit, then deploy dms-server (adds `users.session_version` on start) and the sites' builds; check no server sets `JWT_EXPIRY` explicitly · **Created by:** amuro@albany.edu · **Edited by:** —

**Topic:** patterns/auth + dms-server · **Filed:** 2026-12-08

## Objective

Owner, 2026-12-08: chat is a poor way to reach people because the site signs them out quickly. A
signed-out reader gets no notifications. Slack on a device keeps you signed in more or less
indefinitely. Make a DMS session behave the same way:

1. **A session renews while it's used.** Opening the site, or coming back to a tab, extends it.
2. **`JWT_EXPIRY` becomes 30 days.** Anyone who opens the site at least once a month stays signed in.
3. **Sessions can be revoked**, so a 30-day token isn't a liability: "sign out everywhere" for a
   user, and the same for an admin acting on a user.

The phone and closed-browser part of the problem (Web Push) is its own task:
[chat-web-push.md](../../../../../planning/tessera/tasks/current/chat-web-push.md).

## Root cause (read from code 2026-12-08)

**The server already renews the token; the client throws the new one away.**

- `POST /auth` (`dms-server/src/auth/handlers/auth.js` `auth()`) verifies the token and returns
  `buildUserObject(...)`, which signs a **fresh** token (line 44, `createUserToken`) with a new
  `JWT_EXPIRY`.
- The client calls it on every load (`dms/src/patterns/auth/providers.jsx` `load()` →
  `api.js` `getAPI().getUser()`). `getUser` returns `{ ...res.user }`, so the new token reaches React
  state, but **`localStorage.userToken` is never written** and the session cookie is never re-synced.
  Only login (`pages/authLogin.jsx:40`), the profile page's password change (`pages/profile.jsx:47`)
  and `admin/pages/createSite.jsx:76` store a token.
- So the next load reads the **login** token. The session ends `JWT_EXPIRY` after the password was
  typed, however much the site was used since.

**The lifetime is short.** `JWT_EXPIRY` defaults to `'6h'` (`dms-server/src/auth/utils/crypto.js:6`,
documented in `documentation/dms-server-env.md`).

**Revocation today** is only the password stamp: a token carries `pw`, an HMAC of the password hash
(`crypto.js` `passwordStamp`, task [login-token-password-stamp.md](login-token-password-stamp.md)),
so a password change kills every token. There's no way to sign a user out without changing their
password. With 6h tokens that hardly mattered; with 30-day tokens it does.

## Proposed fix

### 1. The client keeps the renewed token — BUILT

- `api.js` `getUser()`: on success, if `res.user.token` differs from the stored one, write it to
  `localStorage.userToken` and call `syncSessionCookie(res.user.token)`.
- On a definite rejection (an auth error, not a network failure), clear the stored token and sign the
  cookie out, so the client stops presenting itself as signed in. Leave the token alone on a network
  error (offline phone, server restart).
- `providers.jsx`: renew again when the tab becomes visible (`visibilitychange`) and on a long-open
  tab, at most once an hour (keep the time of the last renewal in memory). A chat tab left open for
  days then never expires.
- Anything else holding the token (the sync WebSocket, `useLiveTail`, falcor's Authorization header)
  reads it from `localStorage` / the context when it next connects or calls. Check each one picks up the
  new token without a reload, and note any that cache it.

### 2. `JWT_EXPIRY` defaults to 30 days — BUILT (server env check open)

- `crypto.js`: `JWT_EXPIRY = process.env.JWT_EXPIRY || '30d'`.
- Update `documentation/dms-server-env.md` and `.env.example`. Check the production servers'
  environments (hub on mercury, dmsserver.availabs.org) for an explicit `JWT_EXPIRY` that would override
  the new default.
- `auth/session.js` `secondsLeft` caps the SSR cookie at 7 days. Raise the cap to 30 days to match, so
  a server render doesn't treat a valid session as signed out. (The client re-syncs the cookie on every
  renewal anyway.)
- Signup, verification and invite tokens pass their own `'24h'`; they stay as they are.
- Open question carried from
  [auth-login-token-carries-password-hash.md](auth-login-token-carries-password-hash.md): does anything
  else (avail-falcor) accept dms-server's tokens? If so, it should get the same lifetime, or at least
  shouldn't be surprised by it.

### 3. Revocation: a session version in the stamp — BUILT (admin UI open)

Fold a per-user counter into the existing password stamp instead of adding a new claim:

```
pw = HMAC(JWT_SECRET, passwordHash + ':' + session_version)
```

- New column `users.session_version integer not null default 0` (Postgres and SQLite auth schemas,
  `dms-server/src/db/sql/auth/`, plus a migration for existing auth databases).
- `passwordStamp(passwordHash, sessionVersion)`; `createUserToken` and `tokenMatchesPassword` pass the
  user row's `session_version`. A version of 0 must give the **same** stamp as today (hash alone), so
  tokens issued before the deploy keep working.
- **Sign out everywhere:** a route that increments the caller's `session_version` and returns a fresh
  token for the current device. An admin variant for another user, behind the permission that already
  lets an admin set a user's password (`passwordForce`).
- Empty the `jwt.js` token cache for that user when the version changes (it holds verified tokens for
  up to 5 minutes; `auth/index.js` already empties it on other changes).
- UI: a "Sign out of all devices" button on the profile page; the admin user page gets the same for a
  user.
- Revocation is coarse (all sessions or none). Per-device sessions (a sessions table, a list of
  devices) are out of scope unless the owner asks.

### 4. `POST /password/reset` stops returning the password and a token — BUILT

Added to this task by the owner (2026-12-08). The endpoint needs no sign-in (forgot password), set a new
password and returned it, plus a login token, to whoever asked for any email. With 30-day tokens that token
was good for a month. It now returns only `{ message }`; the new password goes only to the user's inbox. This is
Phase 1's first item of [auth-invite-link-and-reset-hardening.md](auth-invite-link-and-reset-hardening.md); that
task keeps the rest (anyone can still *trigger* a reset for any email, which changes the password and locks the
user out until they read the email; the link-based reset in its Phase 4 fixes that).

No client read either field (`authForgotPassword.jsx` and the admin Reset modal in `authUsers.jsx` show only
`res.message`; nothing else in the workspace calls the route).

## Files requiring changes

| File | Change |
|---|---|
| `packages/dms/src/patterns/auth/api.js` | `getUser` stores the renewed token and re-syncs the cookie; clears on rejection |
| `packages/dms/src/patterns/auth/providers.jsx` | renew on `visibilitychange` and hourly |
| `packages/dms/src/patterns/auth/pages/profile.jsx` | "Sign out of all devices" |
| admin user page (`patterns/admin` or `patterns/auth` users page) | sign a user out everywhere |
| `packages/dms-server/src/auth/utils/crypto.js` | `'30d'` default; stamp takes `session_version` |
| `packages/dms-server/src/auth/handlers/auth.js` | pass `session_version`; sign-out-everywhere handler |
| `packages/dms-server/src/auth/routes/auth.routes.js` | the new routes |
| `packages/dms-server/src/auth/session.js` | cookie cap 30 days |
| `packages/dms-server/src/auth/jwt.js` | empty the cache on a version bump |
| `packages/dms-server/src/db/sql/auth/*` | `session_version` column + migration |
| `documentation/dms-server-env.md`, `packages/dms-server/.env.example` | `JWT_EXPIRY` 30d |
| `packages/dms-server/src/auth/handlers/auth.js` `passwordReset` | return only `{ message }` |

## As built (2026-12-08)

Deviations and details beyond the plan above:

- **Renew only after an hour.** `dmsPageFactory.jsx` treats a changed `userToken` as a sign-in and refetches
  blocked rows once, so storing a renewed token on every load would cost a refetch per load. The client keeps
  the renewed token only when the stored one's `iat` is over an hour old (`api.js RENEW_AFTER_S`).
- **Refused vs unreachable.** The auth route layer now returns `code` alongside `error`
  (`auth/index.js`); `verifyAndGetUserData` throws `code: 'invalid_token'` for a bad, expired or revoked token
  (message now always "Token could not be verified."). The client forgets the stored token and signs the cookie
  out only on that code. Other errors (no project access, an older server without `code`) and network failures
  keep the token.
- **Another tab wins.** A renewal is kept only if `localStorage.userToken` is still the token that was checked.
- **`renewSession`** (`api.js`) returns `{ state: 'user' | 'refused' | 'error' | 'none' }`; `getUser` is built on
  it; the provider re-checks on `visibilitychange` and hourly (visible tabs only), at most once an hour.
- **Stamp:** `passwordStamp(hash, version)` hashes `hash:version`, or the hash alone for version 0. A pre-stamp
  token (carrying the hash) is refused once the version is above 0.
- **Routes:** `POST /sessions/revoke { token }` → `{ token, message }` (this device stays signed in);
  `POST /sessions/revoke/user { token, userEmail }` needs `platformAuthority(…, 10)`, like `/password/force`.
  Both empty the token cache (`IDENTITY_ROUTES`).
- **UI:** profile page row "Other devices" → *Sign out other devices* → *Confirm sign out*
  (`profile.jsx SignOutOtherDevices`; existing `account` theme keys). `AuthAPI.signOutEverywhere()` /
  `signUserOutEverywhere()` added.
- **Admin UI not built.** The users page can't tell whether the viewer has platform authority, and only
  platform admins may use `/sessions/revoke/user`. Open decision: should a site's `auth-users` holders be
  allowed to sign a user out (it affects the user on every site)? If yes, change the server check and add the
  button beside "remove from site".

## Testing checklist

- [x] `tests/test-jwt-failures.js`: version 0 matches old tokens; a bump refuses earlier tokens and accepts later
      ones; a pre-stamp token refused after a bump; the revoke route empties the cache; default lifetime is 30
      days (17/17).
- [x] `tests/test-auth.js` "Sessions" section (HTTP, SQLite): `/auth` renews; a bad token gets
      `code: invalid_token`; sign out everywhere refuses the old token, another device's token and a token
      renewed before it; the returned token works; signing in again works; revoking another user needs platform
      authority. All pass. The suite's other 32 failures and its crash in section 8 (User CRUD) are identical on
      an untouched copy of HEAD, so they predate this change.
- [x] `test-auth-users`, `test-auth-groups`, `test-auth-platform` pass; `test-schema-drift` passes (migration in
      both dialects).
- [x] `packages/dms/tests/sessionRenewal.test.js` (vitest, 7): renew after an hour + cookie re-sync; no churn
      under an hour; refused → forgotten + cookie signed out; other errors and network failure keep the token;
      another tab's token not overwritten.
- [x] Password reset (`test-auth.js` "Password reset" section): an anonymous reset answers with only a message;
      the new password arrives by email (the test stubs `sendEmail` and reads it); the old password stops
      working; the emailed one signs in. The suite now reads reset passwords from the captured email instead of
      the response.
- [x] dms-server `npm test` passes, except `test-config-dirs.js`, which fails under `npm test`'s `no-remote-dms`
      preload on an untouched copy of HEAD as well (pre-existing; the rest of the chain run without it: exit 0).
- [ ] Live: sign in on the hub, set `JWT_EXPIRY=2m` on a local server, reload past it (stays signed in); leave
      it idle past it (signed out); hidden tab shown after an hour renews.
- [ ] Live: "Sign out other devices" in browser A signs out browser B on its next load.
- [ ] Sync WebSocket and chat's live tail across a renewal without a reload (they read `localStorage` per
      request/connect, so expected to work).
- [x] Production servers (2026-12-08): neither `~/hub/server.env` nor `~/prod/dms-template/.env` on mercury sets
      `JWT_EXPIRY`, so both take the new 30-day default; the hub sets its own `JWT_SECRET`. No env edit needed.
      Deploy the hub with `npm run deploy -- hub` (dms-template `deploy/README.md`).

## Related

- [expired-session-shows-no-permission.md](../completed/expired-session-shows-no-permission.md): an expired session
  lands on "no permission" instead of the login page. Rarer once sessions renew, still worth fixing.
- [ssr-session-cookie.md](ssr-session-cookie.md): the `dms_session` cookie this task re-syncs.
- [login-token-password-stamp.md](login-token-password-stamp.md): the stamp this task extends. Deploy
  it first, or together.

## Log

- **2026-12-08**: filed from the owner's chat sign-out report. Root cause read from code (above).
- **2026-12-08 (built)**: all three parts built and tested (see "As built"). Open: live checks, the admin
  button's permission, the production `JWT_EXPIRY` check. Found on the way: `POST /password/reset` needs no
  token and returned the new password and a valid token for any email.
- **2026-12-08 (reset)**: owner added the reset fix to this task; built (section 4). It ships with this deploy.
