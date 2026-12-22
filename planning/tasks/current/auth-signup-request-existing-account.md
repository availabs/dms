# Auth: a signup request never signs anyone in to an existing account

**Initiatives:** [dms_permissions_move](../../../../../planning/initiatives/dms_permissions_move.md) · **Status:** doing · **Created by:** amuro@albany.edu · **Edited by:** —

**Topic:** auth · **Started:** 2026-12-22

Filed under a closed initiative by the owner's choice (2026-12-22); the initiative stays closed.

## Objective

`POST /signup/request` changes nothing for an email that already has an account, and never returns a login for it.
Joining a project with an existing account goes through `/signup/assign/group`, which checks the password.

## Scope

**In scope:** the `addToGroup` branch of `signupRequest`, and its tests.

**Out of scope:** the invite and password-reset redesign, and the email step (see Found beside this).

## Before

With `addToGroup` set to `<project> Public` and an email whose account isn't in the project, the handler added the
account to the group and returned `buildUserObject(...)`, which includes a login token, to an anonymous caller.

## Change

An email that has an account is refused ("This email already has an account. Sign up with its password to join this
project."). Nothing is written and nothing about the account is returned. An email with no account works as before.

**Why refuse rather than ask for a password:** `/signup/assign/group` already does that, with the same group limit.

**Callers:** none in this repo sends `addToGroup` for an existing account; the sign-up page uses
`/signup/assign/group`. Callers outside the repo are unknown.

## Files Changed

| File | Change |
|---|---|
| `packages/dms-server/src/auth/handlers/auth.js` | `signupRequest` refuses an existing account |
| `packages/dms-server/tests/test-auth-users.js` | two tests: the refusal, and joining with the password |

## Related, not covering this

- [permissions-auth-users-and-signup.md](./permissions-auth-users-and-signup.md)
- [auth-invite-link-and-reset-hardening.md](./auth-invite-link-and-reset-hardening.md)

## Found beside this, unchanged

- The caller chooses `sendEmail`, so `sendEmail: false` skips the email step for a new address.
- `tests/test-auth.js` has 24 failing checks and then crashes in its Messages section. The code from before this change
  gives the same failures. It isn't part of `npm test`.
- `tests/test-auth.js` starts the full server, which connects to every `dama` config on the machine, remote ones
  included: `tests/no-remote-dms.js` guards only the `dms` and `auth` roles.

## Testing Checklist

Run 2026-12-22 on local SQLite.

- [x] An existing account is refused, in either letter case and with `sendEmail` on or off: no user or token comes back,
  its groups don't change, and no request is written.
- [x] An existing account joins through `/signup/assign/group` with its password, isn't signed in by it, and a wrong
  password changes nothing.
- [x] `test-auth-users.js`: 33 passed, 0 failed.
- [ ] `test-auth.js` passes: it doesn't (see Found beside this), so its checks after the crash didn't run.
- [ ] Signing up in a browser: not tried.
