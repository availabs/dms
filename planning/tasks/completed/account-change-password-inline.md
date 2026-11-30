# Account page: change your password in place, with your current password, no reset email

**Initiatives:** [dms_tessera_default_theme](../../../../../planning/initiatives/dms_tessera_default_theme.md) (primary), [dms_data_safety](../../../../../planning/initiatives/dms_data_safety.md) · **Status:** done · **Created by:** ssangdod@albany.edu · **Edited by:** —

**Project:** DMS library (`src/dms` submodule), `packages/dms` (auth pattern) + the dms-template mockup · **Topic:** patterns/auth

## Objective

A signed-in person changes their own password from the Account page (`/auth/manage/profile`): current
password, new password, confirm, Save. No email link is involved, and they stay signed in afterwards.
Owner 2026-11-30: "reset the password without sending email if the user is logged in and enters their current
password"; form inline on the Account page; keep the "Your password has been changed" notice email.

## Current state (found 2026-11-30)

- **Server: done already.** `POST /password/update` (`dms-server/src/auth/handlers/auth.js` `passwordUpdate`)
  takes `{ token, current, password }`, refuses a wrong current password ("Incorrect password."), saves the new
  hash, returns `{ token, message }`, and sends a short notice email (no link, no password). It is in
  `IDENTITY_ROUTES` (`auth/index.js`), so the token cache is cleared.
- **Account page is wrong.** `pages/profile.jsx` says "We'll email you a link to set a new one." and links to
  `${baseUrl}/password/reset`, which is not a reset at all:
- **`pages/authResetPassword.jsx`** (route `password/reset`) is already a current-password form calling
  `/password/update`, but: it asks for an email it doesn't need, lowercase labels, and on success it navigates to
  the login page and throws away the new token. The old token stops working once the password changes
  (`login-token-password-stamp.md`), so the person is signed out.
- Signed-out "forgot password" (`authForgotPassword.jsx` → `/password/reset` on the server, emails a temporary
  password) is a different flow and is untouched here; its hardening is `auth-invite-link-and-reset-hardening.md`.

## Design (owner-approved 2026-11-30)

- The Password row on Account gets a **Change password** button that opens the form in place: Current password,
  New password, Confirm new password, Cancel / Save. Save is disabled until all three are filled and the two
  new ones match ("Passwords don't match."). A wrong current password shows the server's "Incorrect password."
- On success: store the returned token everywhere the old one lived (`localStorage.userToken`, the auth context's
  `user.token`, and the page host's session cookie via `syncSessionCookie`), close the form, show "Your password
  has been changed." Still signed in.
- The notice email stays (security notice; owner 2026-11-30).
- UI through `ThemeContext` UI components and `auth.authPages.account.*` theme keys (no raw HTML controls).

## Plan

- [x] Mockup: `design_system_v6/scripts/access_split.py` account page (Password row + the open form), regenerate.
- [x] `pages/profile.jsx`: the inline form and the save path above.
- [x] `auth/defaultTheme.js` `authPages.account`: keys for the form.
- [x] Note in `auth-invite-link-and-reset-hardening.md` Phase 5: Account no longer links to `password/reset`.
- [x] Live check on the rig: wrong current password refused; mismatch blocks Save; success keeps the session
      (reload still signed in, a REST call with the new token works, the old token is refused).

## Out of scope

- Removing or renaming the `password/reset` client route (Phase 5 of `auth-invite-link-and-reset-hardening.md`).
- Password strength rules (none exist today).

## Implementation log (2026-11-30)

- `pages/profile.jsx`: `ChangePassword` (UI `Button` action/primary, `Input`, `FieldLabel`; no raw controls). Save
  calls `/password/update`; on success the returned token goes to `localStorage.userToken`, `setUser`, and
  `syncSessionCookie`. The Account page no longer links to `password/reset`.
- `auth/defaultTheme.js` `authPages.account`: `passwordRow`, `passwordHead`, `passwordForm`, `passwordFields`,
  `passwordActions`, `success`, `error`.
- Mockup: `scripts/access_split.py` → `pages/account-profile.html` (Change password opens the form in place).
- Live check on the rig (:3458 sqlite server, :5197 Vite), as `viewer@test.local`, script
  `pwcheck.mjs` (session scratchpad): mismatch shows "Passwords don't match." and disables Save; a wrong current
  password shows "Incorrect password." and leaves the old token working; success shows "Your password has been
  changed.", replaces the token, the old token is refused by `/auth`, the new one accepted, a reload stays signed
  in, the new password logs in; then changed back to test123 through the same form.

## Closed (2026-11-30)

Owner closed it after the live check. Code and mockup were not yet committed at close.
