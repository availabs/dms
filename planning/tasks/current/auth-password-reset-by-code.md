# Auth: forgot password mails a code and changes nothing until it is used

**Initiatives:** [mny_its_security_remediation](../../../../../planning/initiatives/mny_its_security_remediation.md) · **Status:** in_progress · **Created by:** amuro@albany.edu · **Edited by:** —

**Project:** DMS library (`src/dms` submodule) · **Topic:** dms-server + patterns/auth · **Filed:** 2026-12-10

## Objective

Nobody can change or destroy another person's password by typing their email. A forgotten password is
replaced only by the person who can read the account's inbox.

Owner, 2026-12-10: "is this still a hole … if so can we create a task to patch it and implement it".

## The hole (confirmed in code 2026-12-10)

`POST /password/reset` needs no sign-in. It took any email, set that account's password to a random one
**at once**, and mailed the new one.

- Anyone could lock anyone out, as often as they liked, by typing an email. Their sessions ended too.
- On a server with no mail the new password reached nobody: the account was locked until an admin acted.
- It answered `Unknown email.` for an email with no account, so it also said who has one.

It was Phase 1 and Phase 4 of `auth-invite-link-and-reset-hardening.md`, waiting on a decision since
2026-09-24. Phase 1 (the response no longer returns the password or a token) had shipped; the reset itself
had not changed. This task is Phase 4 of that one, done a different way (below); its invite work stays there.

## What was built (2026-12-10)

**`POST /password/reset` `{ email, emailTheme }`** — changes nothing.
- Mails the account a code, 8 characters shown as `ABCD-EFGH`.
- The answer is the same for an email with no account: a message and `emailSent` (whether this server
  has mail set up at all). The mail is not awaited, so timing does not say either.
- At most 3 code mails to one address and 20 from one IP per half hour, counted before the lookup.

**`POST /password/reset/confirm` `{ email, code, password }`** — changes the password.
- A wrong code, an unknown email and a used or expired code all get one answer.
- 5 wrong codes for an account refuse that account's reset until the half hour ends.
- The password needs at least 10 characters. The account's sessions end. It signs nobody in.

**The code is not stored** (`auth/utils/crypto.js resetCode`). It is a keyed hash (the server's
`JWT_SECRET`) of the account's current password hash, its session version and the half hour it was made
in. So it stops working once the password changes, which makes it single use, and it lasts 30 to 60
minutes. No schema change. Asking twice in the same half hour mails the same code.

**A code, not a link.** The earlier plan mailed a link with a token. The page address in that link would
come from the request, since the server keeps no list of its sites' addresses, so anyone could have a real
token mailed to a victim inside a link to their own site. A code typed back into the page the person is
already on has no address in it. The mail carries no link at all.

**Client.**
- "Forgot password" (`pages/authForgotPassword.jsx`) is two steps: email, then code and new password.
- "Reset password" on a person's page is now "Send a reset code" (`access/dialogs.jsx`), and says the
  password has not changed.
- Both say so when the server has no mail, and point to "Set password" where the caller may use it
  (`../completed/auth-create-user-and-set-password-verbs.md`).

## Limits, stated

- **The counts are in memory**, per server process: a restart forgets them, and two servers sharing one
  auth database would each count separately. One process serves auth today.
- **`emailSent` tells anyone whether a server has mail set up.** It says nothing about an account.
- **An attacker can still make a person receive up to 3 code mails per half hour.** They change nothing.
- **5 wrong codes block that account's reset for up to half an hour**, so a third party can delay a
  person's own reset. Signing in is not affected.
- A deployed client older than this change shows the server's message and has no place to enter the
  code: the reset does not complete until the client is deployed too. **Deploy the server and the sites
  together.**

## Files

- `packages/dms-server/src/auth/handlers/auth.js` (`passwordReset`, `passwordResetConfirm`),
  `routes/auth.routes.js`, `utils/crypto.js` (`resetCode`, `resetCodeMatches`), `utils/email.js`
  (`mailConfigured`), `auth/index.js` (identity routes)
- `packages/dms/src/patterns/auth/pages/authForgotPassword.jsx`, `access/dialogs.jsx`, `defaultTheme.js`
- Tests: `packages/dms-server/tests/test-user-passwords.js`, the reset sections of `tests/test-auth.js`

## Testing checklist

- [x] asking changes nothing: same password, same session version, still signed in
- [x] an unknown email gets the same answer and no mail; the mail carries no link
- [x] a wrong code, an unknown email and a short password are refused
- [x] the code works once; the account's other sessions end; the answer carries no token
- [x] a reset code is not accepted as a login token
- [x] 5 wrong codes block the account's reset; at most 3 mails per address per half hour
- [x] with no mail set up it says so for any email and sends nothing
- [ ] in a browser: forgot password end to end on a server with mail
- [ ] `tests/test-auth.js` (HTTP) end to end: its reset section passes, but the file fails from its
      signup section on for an older reason (it names no site in its requests) and is not in `npm test`
