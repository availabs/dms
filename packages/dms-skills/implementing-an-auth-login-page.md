# Implementing an auth login (sign-in) page from a design system

**Outcome:** make a brand's `/auth/login` (and `/auth/signup`) render like the design
system's `login.html` ([TransportNY's](./examples/themes/transportny/TransportNY%20Design%20System/dms_design_system_v2/pages/login.html)), **through the theme** — no section-building, no component fork.

Login is **not a content page.** There are no sections to assemble. It's the **auth
pattern**: a *fixed React component* (the auth pattern's `authLogin` page) styled
entirely via theme keys. Your whole job is theme translation onto the keys that
component actually reads. This is a much smaller surface than a content page — and the
one trap is that the mockup may contain structure the fixed component doesn't render
(see step 5).

Read [`translating-design-system-to-dms-theme.md`](./translating-design-system-to-dms-theme.md)
first for the tokens→theme-keys method; this skill is the auth-specific specialization.

---

## TL;DR recipe

1. **Find the surface the component reads.** The auth pattern's `authLogin` page
   reads `theme.auth.authPages.sectionGroup.default.*` (+ inputs via `UI.FieldSet`/
   `UI.Input`, submit via `UI.Button`). **That** is the surface to style — not any
   `auth.login.*` block someone drafted (those are often wired to nothing; verify).
2. **Confirm the pattern actually uses your brand theme.** Set the auth pattern's
   `selectedTheme` to your brand theme key. If it's unset, the page renders the auth
   pattern's **base defaults** no matter what you put in the theme file (step 6 — the
   gotcha that eats the most time).
3. **Override the keys in your site theme** under `auth.authPages.sectionGroup.default`
   (deep-merges over the auth pattern's default theme). Style the pane, title, button,
   forgot link, prompt. Inputs/labels come from the global `field`/`input` themes.
4. **Verify live** with a mockup-vs-live screenshot (the `card-shot.mjs` helper described in
   [`transcribing-a-design-card-to-dms.md`](./transcribing-a-design-card-to-dms.md)) against `/auth/login` (signed-out is
   fine — you're shooting the login screen itself).
5. **Boundary:** if the mockup needs structure the component doesn't render (brand
   line, kicker/subtitle, "or" divider, SSO button, utility row), the theme **can't**
   add it. Stop and file a component task — don't fork the shared component unasked.

## CLI / connector

| Step | CLI (repo or app folder) | Connector tool |
|---|---|---|
| Style `auth.authPages.sectionGroup.default` and the global `field` / `input` / `button` keys | the site theme file | `theme_draft_write`, then `theme_publish` |
| Point the auth pattern at the theme (`selectedTheme`) | `dms raw update <authPatternId> --set theme.selectedTheme=<theme>` | `site_use_theme { name, pattern: "<the auth pattern>" }`, for a theme published through the connector; a theme in the repo: not through the connector |
| The compact sidenav rail ([§5](#5-the-64-px--compact-sidenav-rail-is-pattern-config-not-theme)) | `dms raw update` on the pattern row | not through the connector: it changes no pattern settings |
| Verify ([§6](#6-verify--and-the-1-gotcha)) | `card-shot.mjs` against `/auth/login` | `page_screenshot { path: "/auth/login" }` (signed out) |
| Structure the component doesn't render ([§7](#7-extra-structure--the-key-gated-slots-and-the-boundary)) | a component change in the library | not through the connector: code in the library |

---

## 1. The two theme surfaces — and which one wins

Two places define auth styling; only one drives the page:

- **The auth pattern's default theme** → merged into the global theme as
  `theme.auth.*`. Defines `authPages.sectionGroup.default.*`
  (`pageWrapper`, `pageTitle`, `forgotPasswordText`, `actionButton`, `actionText`,
  `prompt`, plus the `sideNavContainer*` / `wrapper3` / `wrapper4` layout slots) and a
  global-looking `field.*` block.
- **Your site theme** (e.g. the brand's `themev2.js`) → an `auth` key that
  **deep-merges over** the pattern default.

**`authLogin` reads `theme?.auth?.authPages?.sectionGroup?.default`** — so your
brand `auth` key must put its overrides at exactly that path:

```js
// your brand theme file (e.g. themev2.js)
const auth = {
  authPages: {
    sectionGroup: {
      default: {
        // AuthLayout wrappers (the auth pattern's AuthLayout): wrapper3 wraps the form
        // column; wrapper4 is a hero-image panel. Hide wrapper4 if the mockup has none.
        wrapper3: "w-full",
        wrapper4: "hidden",
        // The form content the component emits:
        pageWrapper:        "...",   // the form's flex container
        pageTitle:          "...",   // the (single) title string the component hardcodes
        forgotPasswordText: "...",   // forgot link AND the signup-prompt link
        actionButton:       "...",   // submit <Button> — see step 4
        actionText:         "...",   // <span> inside the submit button
        prompt:             "...",   // "Don't have an account? Sign up" row
      },
    },
  },
};
// ...later: const brandTheme = { /* ... */ auth, /* ... */ };
```

> **Retire dead draft keys.** If the theme has an `auth.login` / `auth.signup` block
> with keys like `wrapper`/`title`/`fieldStack`/`divider`/`ssoButton`, check whether
> *anything* reads them (`grep "auth?.login"`). If not, they're a decoy — the component
> reads `authPages.*`. Fold their design into `authPages.sectionGroup.default.*` and
> delete the dead block, so one surface drives the page.

`authSignup` reads the **same** surface, so these overrides style signup too —
verify both pages, and keep them consistent.

## 2. Inputs and labels come from the GLOBAL theme, not `auth`

- `UI.FieldSet` (the email/password stack) reads `getComponentTheme(theme, 'field')` →
  **`theme.field`** (top-level), styling the `<fieldset>` (`fieldWrapper`), each row
  (`field`) and `label`. *Note:* a bare `<fieldset>` with no `fieldWrapper` falls back
  to the browser-default groove border — set `field.fieldWrapper`.
- `UI.Input` reads **`theme.input`** (flat — no `styles`/`activeStyle`).

These are **site-wide**: overriding them restyles every form on the site, not just
login. That's usually fine (it's your brand input/label), but it's not login-scoped —
if the brand already defines `field`/`input`, the login inputs are probably already
right and you only touch `auth.authPages.*`.

## 3. The submit button: `className` REPLACES the style

`authLogin` renders `<Button type='plain' className={actionButton}>`. `UI.Button`
does `buttonClass = className || theme.button` — so a passed `className` **replaces**
the selected style entirely. Put the *full* button styling in `actionButton` (don't
expect the `plain` style to contribute). Easiest: copy your brand's primary button
class and add `w-full`:

```js
actionButton: "<your primary button classes> w-full justify-center",
actionText:   "<text classes matching the button>",
```

## 4. The page frame: AuthLayout's two paths

The auth pattern's `AuthLayout` (in its site config) picks a frame by one signal: whether
`auth.authPages.sectionGroup.default.wrapper4ImgList` is a non-empty array (2026-09-22).

**Bare path (no `wrapper4ImgList`, which is every theme but mny):** no `Layout`, no
`LayoutGroup`, no sidenav/topnav:
`div.bareWrapper > div.bareBand > [div.t6-sheet-fade] + div.bareContent > page`.

1. **`auth.authPages.bareWrapper`**: the full-height page (bg, and any ink/font the
   old `Layout` outerWrapper supplied).
2. **`auth.authPages.bareBand`**: the centering band. It contains the library's
   `.t6-sheet-fade` graph-paper overlay, which is not a theme key. To hide it, put
   `[&>.t6-sheet-fade]:hidden` on the band.
3. **`auth.authPages.bareContent`**: the column. The default is `relative w-full`,
   **uncapped**. Keep `relative` (it sits above the overlay), and add a `max-w-*` here
   unless your `pageWrapper` carries its own. The library default `pageWrapper` has
   `max-w-sm`, but a brand that overrode it to `w-full` expecting a `LayoutGroup` cap
   renders edge to edge.
4. **`pageWrapper`** is the form's own flex stack/card.

The library defaults for these three keys are tessera's (paper ground plus the grid).
**A theme that did its auth pass before 2026-09-22 and centered the form on the
`layoutGroup` `auth` style silently loses that style**: it's no longer rendered. That
happened to TransportNY (full-width form on graph paper until `bare*` was set) and to wcdb.
Restate the pane/centering/width on the `bare*` keys; see TransportNY's
[`themev2.js`](./examples/themes/transportny/themev2.js) and WCDB's
[`auth.theme.js`](./examples/plugins/wcdb/theme/auth.theme.js).

**Split path (`wrapper4ImgList` set, mny):** the old frame,
`<Layout activeStyle='auth'><LayoutGroup activeStyle='auth'> [wrapper3 form] [wrapper4 hero] </LayoutGroup></Layout>`:

1. **LayoutGroup `auth` style** (`theme.layoutGroup` styles → `name: "auth"`):
   `wrapper1` = the full pane, `wrapper2` = the inner column. **If this is a white card
   AND `pageWrapper` is also a card, you get a double-card**, so pick one.
2. **`authPages.sectionGroup.default.wrapper3`** wraps the form, and **`wrapper4`** is
   the hero-image side panel.
3. **`pageWrapper`** is the form's own flex stack.

## 5. The 64-px / compact sidenav rail is PATTERN config, not theme

> **Split path only.** The bare path (step 4) renders no `Layout`, so the sign-in page
> has no rail at all. That's deliberate in the library ("NO SideNav/TopNav chrome").
> The rail still shows on the manage pages (`AdminLayout`).

The auth mockup's icon rail is the `Layout` sidenav, configured on the **pattern**
(`pattern.theme.layout.options.sideNav` — e.g. `size: "compact"`, `topMenu: [{type:'Logo'}]`),
**not** in your page/theme overrides. That's why the rail/logo can look on-brand while
the *form* still renders base defaults. Don't try to style the rail through the auth
keys; adjust it on the pattern (admin → pattern layout options).

## 6. Verify — and the #1 gotcha

```bash
node card-shot.mjs \
  --name login \
  --mockup "<design system>/pages/login.html" --mockup-sel '[data-dms-section="login-form"]' \
  --live   "http://<sub>.localhost:5173/auth/login"  --live-sel '.flex.flex-col.gap-5' \
  --out <a gitignored scratch folder>
```

**If the live form renders the auth *base defaults* (generic title/inputs/button) even
though your theme file is correct:** the auth **pattern isn't using your theme**. Two
causes, in order of likelihood:

1. **`selectedTheme` not set** on the auth pattern → it resolves to the base/default
   theme. Set the pattern's theme to your brand theme (admin theme picker, or
   `pattern.theme.selectedTheme`). Confirm with the CLI:
   `dms raw get <patternId> --app <app>` → `data.theme.selectedTheme`.
2. The brand theme key in the site's themes index differs from what you edited (e.g. a
   site can register both `transportny` *and* `transportnyv2` — make sure
   `selectedTheme` names the file you changed). Confirm Vite serves your edit:
   `curl <dev server>/<path of your theme file> | grep '<a unique class you added>'`.

Tell base-defaults from "theme applied but Tailwind didn't compile a class" by reading
the live element's actual `class` attribute in the browser: if it's the
auth pattern's default-theme string, it's cause (1)/(2); if it's *your* class string
but renders wrong, it's a Tailwind/JIT issue.

## 7. Extra structure — the key-gated slots (and the boundary)

`authLogin`'s base form emits: `pageWrapper > (title) + FieldSet(email,password) +
forgot link + error + submit button + signup prompt`. The mockup often adds a brand
line, a kicker/eyebrow, a headline + subtitle, an "or" divider, an SSO button, or a
trailing utility row. **A theme can't create DOM nodes** — so these are rendered by the
component, **gated on theme keys**, and are backward-compatible: a theme that omits the
key renders nothing extra (every existing site is byte-identical). Set these on
`auth.authPages.sectionGroup.default` to opt in:

| Slot | Keys (className unless noted) | Renders when |
|---|---|---|
| Brand line | `brandWrapper`, `brandMark` + `brandMarkText` (text), `brandName` + `brandNameText` (text) | `brandWrapper` set |
| Title block | `headingBlock`, `kicker` + `kickerText`, `heading` + `headingText`, `headingAccent` + `headingAccentText`, `subtitle` + `subtitleText` | `headingText` set (else falls back to plain `pageTitle`) |
| "or" divider | `divider` (use `before:`/`after:` for the flanking rules) + `dividerText` (default "or") | `divider` set |
| SSO button | `ssoButton`, `ssoMark` + `ssoMarkText`, `ssoButtonText` | `ssoButton` set |
| Utility row | `utilityWrapper`, `utilityLink`, `utilityLinks: [{text, to}]` (array) | `utilityLinks` non-empty |

The **forgot link sits inline on the password label row** (right-aligned), via
`UI.FieldSet`'s optional per-field `labelAccessory` node (rendered in a `field.labelRow`
flex row — `flex items-center justify-between`). This is better tab order than a link
between the password field and Sign In. `labelAccessory` is a BC FieldSet addition
(renders only when a field supplies it); `authLogin` always supplies it for the
password field, so the forgot link moved for every theme (an intentional non-BC nicety).

> **SSO has no provider by default** — the button click surfaces a "not available yet"
> notice. Don't enable it for a brand until there's a real SSO backend (or decide,
> with the user, that a visual-only placeholder is acceptable).

**Still over the line:** anything these slots don't cover — a split-screen hero, new
auth flows, more form fields. Adding a *new* slot is itself a shared-component change: per
the author-empowerment principle (enrich shared primitives, don't fork them) + *"primitive
changes need a task, BC by default, ask before non-BC"*, file a task, keep it key-gated/BC, and **ask first**. Don't fork the
auth component to chase pixel parity unprompted.

## 8. The rest of the pattern's chrome is themeable too (2026-09-12)

Beyond the login form, the pattern's other fixed surfaces read keys with defaults equal to
the literals they used to hardcode — set them on your brand's `auth` to restyle; leave
them and nothing changes (library task "auth pages: themeable chrome", 2026-09-12):

| Surface | Keys |
|---|---|
| Manage pages (`/auth/manage/users`, `/groups`, `/profile`, via `AdminLayout`) | `auth.authPages.manage.{pageWrapper, profileWrapper, headerOuter, headerRow, headerTitle, headerAction, tableHeaderCell, modalBody, notice, profileLink}` — `headerAction` is the "Add new" Button's `className`, which REPLACES the Button style |
| Login error strip · signup disabled notice · signup status | `auth.authPages.sectionGroup.default.{error, disabledNotice, status}` |
| `/auth/*` placeholder | `auth.authPages.landing` |
| Account menu (the auth pattern's `menu` component, the manage pages' right menu) | `auth.userMenu.{avatar, avatarIcon, loginLink, header, headerEmail, headerGroup, trigger}` |
| `AdminLayout` outer wrapper | `auth.authPages.container` (pre-existing) |

The manage pages take the pattern's DEFAULT layout options. Before 2026-09-22 the login
notch read the same ones, so a sidenav on the pattern showed on the sign-in page too, and
manage links went in the topNav (`nav: "main"`). Today only the split path (mny) renders
`Layout` on sign-in; the bare path shows no nav chrome at all (step 4).

## Worked example — TransportNY (2026-06-03)

Styled `npmrds_auth` (pattern 1498261, `selectedTheme:
transportnyv2`) to the design system's [`pages/login.html`](./examples/themes/transportny/TransportNY%20Design%20System/dms_design_system_v2/pages/login.html), **theme-only**:

- Retired the dead `auth.login`/`auth.signup` draft block in TransportNY's [`themev2.js`](./examples/themes/transportny/themev2.js);
  added `auth.authPages.sectionGroup.default.*` (the surface the component reads).
- Made the `layoutGroup` `auth` style borderless + centered (it was a white card that
  double-carded with `pageWrapper`); `wrapper4: hidden` (no hero panel in the mockup).
- Reused the brand primary-button classes for `actionButton` (full-width navy
  `border-b-4` press); brand `field`/`input` already matched the mockup inputs/labels;
  added `field.fieldWrapper` to kill the default `<fieldset>` border.
- **Gotcha that ate the most time:** the form rendered base defaults until the auth
  pattern's `selectedTheme` was pointed at `transportnyv2` (step 6, cause 1).
- **Then extended the component (key-gated, BC)** to render the rest of the mockup:
  added the brand line / kicker+headline+subtitle / divider / SSO / utility-row slots
  in `authLogin` (step 7), each gated on its theme key, and set those keys on
  transportny — full mockup fidelity with no change to any other site's login page.
  Also relocated the forgot link inline onto the password label row via a new BC
  `FieldSet` `labelAccessory` prop (better tab order). SSO is disabled for now (no
  NY.gov provider) — the `divider`/`ssoButton` keys are left commented in the theme,
  one uncomment from re-enabling.
