# Access redesign: overview, people and group pages, access summaries, and a directory across all sites

**Initiatives:** [dms_tessera_default_theme](../../../../../planning/initiatives/dms_tessera_default_theme.md) · **Status:** done · **Created by:** amuro@albany.edu · **Edited by:** —

**Project:** DMS library (`src/dms` submodule) · **Topic:** patterns/auth

## Objective

Redesign the auth pattern's Access pages so an administrator can answer three questions without opening
every Access tab on the site:

1. **What can this group (or person) reach?** An at-a-glance summary of a group's access, aggregated.
2. **Who has fallen through the gaps?** People with an account and no group, and the related hygiene cases.
3. **Who is where, across every site?** One directory over all tenants, for the platform group.

This task is the **design phase**: research, the design decisions below and a set of tessera v6 mockups.
The build is a later phase of this task (or split out once the designs are agreed).

Follows [auth-admin-ui-separation.md](./auth-admin-ui-separation.md), which gave Access its own
shell. The owner's review of that result (2026-12-09): the shell is separate, but the pages still explain
nothing and show no access.

## Scope

In: the Access shell's information architecture, an Overview page, People list + person page, Groups list +
group page, the Access map, and the all-sites directory (people, groups, sites). Mockups only.

Out (listed under "Later" below): check-access tool, invite link, access requests, change history,
default group for signups, API tokens, SSO.

## Current state (verified 2026-12-09)

- Access has three tabs: Users, Groups, Access log (`patterns/auth/siteConfig.jsx`, `components/AccessLayout.jsx`).
- **Groups shows name and member count only.** Nothing shows what a group is granted. Grants are edited row by
  row: each pattern's Access tab (`admin/pages/patternEditor/default/permissionsEditor.jsx`), the page and
  section panes, `datasets/components/SourceAccessEditor*.jsx`.
- **A user in no group is invisible.** `/users/byProject` finds users only through a group linked to the
  project (`dms-server/src/auth/utils/queries.js:94-103`). Removing someone's last group removes them from the list.
- **No view spans sites.** The server has whole-database `/users`, `/groups`, `/projects` routes; no client
  calls `/projects`. `tenantOverview.jsx` shows tenant settings only.
- `groups.meta` exists with no editor. `logins` and `change_log` tables exist with no UI beyond last login.
- `documentation/admin-permissions.md` is stale (says the auth verbs live on the auth pattern; they live on
  the site row).

## Research (2026-12-09)

Official docs for about 20 products were read (Keycloak, Auth0, Okta, Entra, Google Cloud IAM, AWS IAM and
Identity Center, GitHub, Grafana, Tableau, Looker, ArcGIS, Notion, Confluence, Atlassian Administration,
SharePoint, Snowflake, Databricks). Docs, not live consoles. What the design takes from them:

| Pattern | Exemplar | Used here as |
|---|---|---|
| One framing sentence: who can do what on which resource | Google Cloud IAM, Entra | the Overview subtitle and every page's one-line description |
| The same assignment readable from the user, the group and the resource | AWS Identity Center, Atlassian | person page, group page, Access map; the Access tabs stay the place grants are edited |
| Bucket actions into a few levels, with Full / Limited | AWS IAM policy summary | four levels per area |
| State a default once, list only the exceptions | GitHub base permissions, SharePoint "unique permissions" | "all 3,104 pages · 6 exceptions" with drill-down |
| Provenance on every entry | Tableau tooltip, GitHub "Mixed roles", Keycloak "Inherited" | the "from" column: via which group, Everyone, or direct |
| Named views with counts for hygiene | GitHub Enterprise People (Dormant, Pending, Outside collaborators) | filter chips with counts |
| Global identity list plus per-tenant membership; global admin is its own place | Atlassian (Managed accounts vs Users), GitHub Enterprise, Grafana server admin | the all-sites directory, a separate band |
| Collapsible principal × resource matrix | Reeder et al., "Expandable Grids" (CHI 2008) | the Access map |

No product read ships a built-in "users with no group" view; they leave it to filters and exports.

Pitfalls to avoid: two overlapping permission systems, unstated merge rules, and a silent "everyone" grant.
The last one is ours: a row granted only to `public` is open to every signed-in user on the client
(`utils/auth.js isUserAuthed`; task `client-open-row-rule-shows-every-editor.md`). The Overview names it.

## Design

### Vocabulary (what the UI says)

| UI word | Is |
|---|---|
| Person | a `users` row |
| Group | a `groups` row linked to this site |
| Shared group | a group linked to more than one site |
| Pattern | a container whose grants its rows inherit: a pages pattern, a data pattern (its environment row), or *Site settings* (the site row). Was *area*; site admin and the pattern Access tab already say *pattern* (third pass) |
| Baseline access | what Everyone and Anyone signed in get before any group |
| Level | a bucket of verbs (below) |
| Everyone | `public` |
| Anyone signed in | `authenticated` |
| Site admins | `${app} Admin` |
| Direct access | a grant to a user id, not through a group |

### Verbs and buckets (owner, 2026-12-09; replaces the four levels below)

Pattern types have different verbs, so no set of levels fits them all (the four levels were the pages
pattern's shape). Two rules instead:

- **A row that is one pattern shows that pattern type's own verbs**, by the labels its format declares in
  `permissionDomain` (*View Page · Create Page · Edit Page Content*, *Download source*, *Create Ticket*). The
  group page, the person page, the baseline tables and the group page's edit boxes all read the format, so
  they use the same words as the pattern Access tab. This closes the level-names open question.
- **Cross-pattern summaries use three buckets only: see · change · manage access.** Each verb declares its
  bucket in the format (`bucket: 'see' | 'change' | 'manage'` beside `implies`); the core never knows a verb
  name. List phrases (*Views 4 patterns · changes 2 · manages access on 1*) and the three marks read buckets.
  A mark is filled when any verb in the bucket is held on everything in the pattern, half on part of it, grey
  when it comes from baseline access only.
- The map's cell is the three marks plus *N of M actions* (or *Everything*), verb names in the tooltip.
- A type may have no verb in a bucket (Tickets declares no manage-access verb): its third mark stays empty
  even at *Everything*. Open: hide the mark for such a type?

The mockups carry a Tickets pattern (the `qa` format's verbs) to test a third verb set.

### Levels: the aggregation of verbs (superseded)

Four levels per area kind. A level is **full** when the grantee holds every verb in it, **limited** when some.

| Kind | View | Edit | Publish / Download | Manage access |
|---|---|---|---|---|
| Pages pattern | view-pattern, view-page | edit-pattern, edit-page, create-page, edit-page-params, section edit | publish-page | edit-pattern-permissions, edit-page-permissions |
| Data environment | view-source, view-source-api | update-source, edit-source-data, create-view | download-source, manage-downloads | delete-source, edit-source-permissions |
| Site | view-pattern-list | create/delete-pattern, manage-themes/tenants/domains/storage, plugins | view-as | auth-users, auth-groups |

`*` is all four. **The mapping is data, not code:** each verb in a format's `permissionDomain` gains a
`level` key, and the summary interprets it (the "DMS interprets data" rule). A pattern type with new verbs
places them itself. Site verbs don't bucket cleanly; the site area lists its verbs by name on drill-down.

### The summary: default plus exceptions

Grants are sparse. Most pages carry no `authPermissions` and inherit from their pattern, so a group's access
to a 3,000-page pattern is usually one grant plus a handful of page-level overrides. The summary reads:

`County plans · 3,104 pages · View, Edit · all pages · 6 exceptions · via LHMP Template Editor`

- one row per area; the levels come from the grant on the area row (merged over the site row);
- **exceptions** are descendant rows whose own `authPermissions` change the result for this grantee (an added
  verb, an `[]` that removes an inherited one, a `reach` key). Count, then drill down to the list, each row
  linking to where it is set;
- a person's summary is the union over their groups, Everyone, Anyone signed in and direct grants, with the
  source named per row.

One read endpoint per site produces it by scanning rows that carry `authPermissions` (not every page), and
resolving each to its area by the same parent walk the judge uses (`owners.js`). It must reuse the judge's
merge, never restate it.

### Pages (second pass, 2026-12-09)

Mockups: `src/themes/tessera/design_system_v6/pages/`, generated by `scripts/access_v2.py`.

**Layout and nav (owner, 2026-12-09: "explore left nav, as admin has; not a coherent set yet").** The set
moved from the built top band + tabs to **Layout `app`, the Layout site admin uses**: SideNav (w-56), breadcrumb
TopNav, content. The SideNav has two groups, as admin's has `site` and `pattern`:

- **this site**: overview · people · groups · access map · sign-ins
- **all sites**: all people · sites · all groups · all sign-ins (the platform group only; absent for everyone else)

The access log is **not part of this set** (owner, 2026-12-09: unrelated to this work as it is implemented). The existing page is untouched and where it lives is undecided.

The SideNav header is the site's logo square, exactly as site admin draws it, with the title **Access** under it (owner, 2026-12-09: drop the black key-mark cell, keep the logo square, title it below).
*site admin* sits at the foot of the SideNav, above the user block. Below `lg` the SideNav becomes a scrolling
row of both groups' links plus *site admin*.

**One list grammar** (`listing()` + `row()` + `who()`), used by every list: a tile, a name over one quiet
line of facts, then columns in a fixed order, a *more* button at the right. Above it, the same search box +
filter line as site admin's pattern list. Every header sorts; the footer is a pager (range, rows per page,
previous / next); the whole row opens the person or group. People lists have a checkbox column and a
selection bar that states the count, has **no default group**, and confirms a grant or a delete. Lists are
**banded, problems first**, only under the default sort (*needs attention first*).

**Access in a list is words, never a meter** (third pass): *Views 3 patterns · edits 2 · publishes 1*,
*Baseline only · views 4 patterns · edits 1*, *Full access*. Level marks appear only where a row is ONE
pattern (group page, person page, baseline, access map).

| Mockup | Page |
|---|---|
| `access-overview-v2.html` | Overview: how access works (three sentences), a **find a person or group** box (results open the page, or the list filtered to the query), a "to check" list, groups in words, baseline access. Check access was drawn here and removed (owner, 2026-12-09: not wanted on the landing page) |
| `access-people-v2.html` | People, banded; groups, access, last sign-in; selection bar |
| `access-person-v2.html` | One person on this site: per pattern, what they can do, what it covers and **what each source gives**; the merge rule stated; groups, direct grants, account |
| `access-groups-v2.html` | Groups, banded; people (a count), access |
| `access-group-v2.html` | One group: access per pattern with baseline shown, **edited here** (Edit / Give access per row), exception list; people; delete |
| `access-map-v2.html` | Access map: who × patterns, columns grouped by kind and collapsible, first column and header fixed |
| `access-signins-v2.html` | Sign-ins on this site: per day (with a value axis), by person, who did not; *open sessions* (proposed) |
| `access-account-v2.html`, `-signin-`, `-access-`, `-themed-` | Your account, in the site's Layout: see *Your account* below |
| `access-all-people-v2.html` | All sites: people, banded; select → add to a group, disable, delete |
| `access-all-person-v2.html` | All sites: one person: each site, groups and access there; disable / delete account |
| `access-all-sites-v2.html` | All sites: sites (people, groups, site admins, rules) |
| `access-all-groups-v2.html` | All sites: groups and the sites each is on; *on no site* first |
| `access-all-signins-v2.html` | All sites: sign-ins per day, failed sign-ins, by site |

**A closed set (owner, 2026-12-09).** The twelve pages link only to each other. Anything that would leave the
set (site admin, a pattern's Access tab, a page's access pane, view site, account) is drawn but goes nowhere
(`href="#"`). In the design system's nav widget they are their own group, **Access pages**, and are no longer
listed under Admin pages; the older `access-*.html` pages stay there.

### Your account (owner, 2026-12-09)

The profile is for every signed-in person, most of whom never see Access, and it belongs in the app they
are using. So it is **not in the Access shell**: it renders in the site's own Layout and theme.

**Today** (`patterns/auth/siteConfig.jsx` `manageAuthConfig`): profile is `/manage/profile`, wrapped in
`AccountLayout`, and themed with `getAdminTheme`: the library default plus only the `admin` key (the logo) of
the theme the auth pattern selects. On the WCDB hub that means the default look with the hub's logo; the
hub theme's own `auth.manage.profile*` classes (`src/plugins/wcdb/theme/auth.theme.js`) are never reached,
because `theme.auth` comes from the default theme. The sign-in pages, in the same pattern, do use
`getPatternTheme` and wear the site's theme.

**Proposed:** route the profile like the sign-in pages: `getPatternTheme(themes, authPattern)`, inside that
theme's `Layout` (the site's nav), built only from UI components and `theme.auth.account` keys. A theme that
sets nothing still gets a sound page from the default keys. Access (people, groups, map) stays on the admin
theme. Open: which nav items the Layout shows (the hub theme already declares `auth.manage.menuItems`).

**Tabs:** Profile (picture, name, title; preferences; notifications) · Sign-in (email, password, where you
are signed in: proposed) · Your access (the per-pattern table, read-only, with the group each line comes
from). Someone who can manage access also gets a *Manage access* button.

**Storage:**
- `user_preferences(user_email, project_name, preferences)` and `/preferences`, `/preferences/update` already
  exist server-side (`auth/routes/preferences.routes.js`); **no client uses them**. Per-site settings
  (appearance, start page, time zone, notifications) fit there as they are.
- Name, title and picture are account-wide and have no home: `users` is email, password, created_at,
  session_version. Needs columns (or a `user_preferences` row with no project) and somewhere to keep the
  image that is not one site's storage (app isolation). Open.
- **Notification blocks are contributed by patterns** (Tickets, Chat): a pattern type declares its account
  settings as data and the page interprets them. A new extension point; add the row to
  `documentation/extension-points.md` when built.

`access-account-themed-v2.html` is the profile tab with another site's tokens pinned on the wrapper (same
markup), to show the page takes a theme and brings none.

### Sign-ins: what is recorded (verified 2026-12-09)

- `logins(user_email, project_name, created_at)`, one row per sign-in (`auth/utils/queries.js:251`): enough for
  every sign-in chart and list here, per site and across sites. It also answers part of open question 1: a
  person's sites can be read from where they have signed in.
- `failed_logins(ip, attempted_at)`: by address only, no site or account. Drawn that way, on the all-sites page.
- **Open sessions are not recorded** (a session is a signed token plus `users.session_version`). *Signed in now*
  (person, browser, signed in, last used, sign out) is tagged **proposed** and needs one row per session.

### All sites

**Where you get it:** in the SideNav of any site's Access pages, as a second group under *this site*, shown
only to the platform group (`AVAIL`). It is the same pages on every site, so there is no switching to a root
site first. It reads the auth database alone (users, groups, `groups_in_projects`, `users_in_groups`,
`logins`), so no app references another app's rows. A site's access summary is fetched from that site.
Open: also link it from the platform root's Tenants page.

## Open questions (owner)

- [ ] **"No groups" on one site.** Site membership exists only through a group, so "on this site, in no
      group" needs a record of where an account was created or last signed in (`logins` may carry the
      project: not yet checked). The mockup assumes "signed up or was added here, and is in none of this
      site's groups".
- [ ] **Shared groups, as a site admin sees them.** The mockup shows a "shared" tag and a count of other
      sites, and names the sites only in the all-sites view.
- [ ] **Levels.** Are the four buckets and the verb placement above right? Section view/edit is folded into
      the page levels.
- [ ] **Rename Users → People** in the tab and copy?
- [x] (closed by per-type verbs, above) **Level names vs the pattern Access tab's verbs.** These pages say View / Edit / Publish / Manage access;
      the tab where grants are edited says View / Create / Update. Change which side?

## Phases

### Phase 1: research and design decisions — DONE (2026-12-09)

- [x] Map of the current auth pattern
- [x] Platform survey (two passes: admin UI and vocabulary; cross-tenant, hygiene, aggregated summaries)
- [x] Decisions above

### Phase 2: v6 mockups — DONE, second pass (2026-12-09), awaiting review

- [x] first pass: eight pages in the built top-band shell (replaced the same day)
- [x] second pass: eleven pages (then twelve, with an access log page since removed) in Layout `app` with a SideNav; one list grammar; sign-in pages (this site, all sites)
- [x] registered in `build_all.py`, `ds-nav.js` ("Access v2 — …" under Admin pages), `scripts/README.md`
- [x] `check.mjs` clean at 1440 and 390 on all eleven; every link resolves; no icon-audit findings
- [x] looked at, 1440 light: overview, people, groups, group, sign-ins, all-sites people, all-sites sign-ins

**Design notes**
- Only `access_v2.py` was run, not `build_all.py` (the tree holds uncommitted chat-call mockup work).
- Level marks (third pass): filled = on everything in the pattern, half = on part, grey = from baseline, outline = none.
- A person's direct grant is its own row tagged *direct*, not merged into the area's group row.
- Charts are `analytics_common`'s (one series, cobalt, hover tooltip); sparklines are 12 weekly counts.
- Not looked at in this pass: dark mode, 390px, and the person, access map, all-sites sites and groups pages.

### Phase 2b: adversarial review and third pass — DONE (2026-12-09)

A Fable reviewer rendered the set and ranked ten problems; the third pass answers them:

- [x] 1 list meter stated a union as a level → access in words; no cross-pattern meter
- [x] 2 pip fill meant "every verb" under a legend saying "all of it" → a mark is filled by **coverage**
      (everything in the pattern / part / none); the levels held are in the text
- [x] 3 "only what everyone gets" hid real access → *Baseline only · views 4 patterns · edits 1*; group and
      person pages default to effective access, baseline marks drawn grey
- [x] 4 rules not enforced, said only on Overview → a strip on every this-site page; access log removed
- [x] 5 map clipped at five patterns → columns grouped by kind, collapsible, sticky first column and header,
      *differs from baseline* filter
- [x] 6 provenance and merge rule → one row per pattern, each source and what it gives; the rule stated;
      exception counts name their source; "from N access settings, read just now"
- [x] 7 list mechanics → pager, sortable headers, whole-row link, selection bar with no default
- [x] 8 no-group people could not be resolved → all-sites person page; disable / delete account; add to a
      group on a site
- [x] 9 two vocabularies → *pattern* for *area*; nav says *all people*, *all groups*, *all sign-ins*.
      **Not done: the level names** (View / Edit / Publish) still differ from the pattern Access tab's verb
      chips (View / Create / Update). Aligning them changes one side or the other: owner's call (open question)
- [x] 10 contrast and dark mode → 10px labels and quiet text in graphite, not pencil; warnings are a dot
      plus ink text, never amber text; bands carry an ink edge; the "part" mark is half-filled; marks have an
      aria-label; cells keep their label when stacked; icon buttons 32px
- [x] smaller: Overview counts match their targets; groups show a people count; *Open sessions*; one
      spelling of *Recorded only*; sparklines share a scale per column; group page says what Delete does
- [x] `check.mjs` clean at 1440 and 390 on all twelve; no link leaves the set; no icon-audit findings
- [x] looked at: 1440 light overview, people, person, group, map, sign-ins, all people, all person; dark
      people; 390 people, map. Not looked at after the pass: groups, all sites, all groups, all sign-ins

**Still true after the pass:** the lists are a `role="table"` div grid, not a `<table>`; hover, focus and
keyboard order are not drawn; "no group on this site" and coverage counts are assumed computable.

### Phase 3: owner review — DONE (2026-12-10)

The owner accepted the designs as complete for the moment and split the build into its own task.

### Phase 4: build — MOVED to [access-pages-build-from-v6-designs.md](../current/access-pages-build-from-v6-designs.md)

Likely order: (a) the "no groups" query fix and hygiene chips; (b) the `level` key on `permissionDomain` and
the summary endpoint; (c) group and person pages; (d) Access map and Overview; (e) all-sites directory.

## Later (from the research, not in this task)

Check-access tool on the server judge (not on the landing page; maybe on a person's page) · the invite link (`auth-invite-link-and-reset-hardening.md`, blocked) with
pre-assigned groups · access requests (UI is commented out in `authUsers.jsx`) · membership and grant change
history · default group for new signups · CSV export of the summary · API tokens · SSO · time-bound grants.

## Files

- `src/themes/tessera/design_system_v6/scripts/access_v2.py` (new)
- `src/themes/tessera/design_system_v6/pages/access-*-v2.html` (new, generated; sixteen)
- `src/themes/tessera/design_system_v6/scripts/build_all.py`, `scripts/README.md`, `ds-nav.js`

## Testing checklist

- [x] every page: no JS errors, no empty icons, no horizontal scroll at 1440 and 390
- [ ] light and dark: light on all eight; dark on the group page only
- [x] every tab and cross-link between the eight pages resolves
