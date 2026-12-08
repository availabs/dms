# Auth: sessions renew on use and last 30 days, with a way to revoke them

**Initiatives:** [tes_chat_pattern](../../../../../planning/initiatives/tes_chat_pattern.md), [shared_server_security](../../../../../planning/initiatives/shared_server_security.md) · **Status:** next · **Created by:** amuro@albany.edu · **Edited by:** —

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

### 1. The client keeps the renewed token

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

### 2. `JWT_EXPIRY` defaults to 30 days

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

### 3. Revocation: a session version in the stamp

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

## Testing checklist

- [ ] Sign in, wait past a short `JWT_EXPIRY` (set `JWT_EXPIRY=2m` locally) while reloading every
      minute: still signed in. Stop reloading for longer than the expiry: signed out.
- [ ] A tab left open and hidden, then shown after more than an hour: renews (network tab shows
      `/auth`), and the stored token changed.
- [ ] Server render after renewal: the cookie carries the new token; a page that needs sign-in renders
      signed in.
- [ ] Network failure during renewal (server stopped): still signed in after it comes back.
- [ ] A token issued before the deploy (`session_version` 0) still verifies.
- [ ] "Sign out of all devices" on browser A: browser B is signed out on its next request (within the
      5-minute cache, then immediately once the cache is emptied); browser A stays signed in.
- [ ] Admin signs a user out everywhere; password change still revokes, as before.
- [ ] Sync WebSocket and chat's live tail keep working across a renewal without a reload.
- [ ] dms-server auth tests (`tests/test-auth*.js`) pass; add cases for the stamp with a version.

## Related

- [expired-session-shows-no-permission.md](expired-session-shows-no-permission.md): an expired session
  lands on "no permission" instead of the login page. Rarer once sessions renew, still worth fixing.
- [ssr-session-cookie.md](ssr-session-cookie.md): the `dms_session` cookie this task re-syncs.
- [login-token-password-stamp.md](login-token-password-stamp.md): the stamp this task extends. Deploy
  it first, or together.

## Log

- **2026-12-08**: filed from the owner's chat sign-out report. Root cause read from code (above);
  nothing built.
