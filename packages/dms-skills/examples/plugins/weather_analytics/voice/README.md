# Weather & Climate Analytics voice

**Status:** draft, started 2026-11-13. Follows the brand-folder convention in
[`src/dms/voice/README.md`](../../../dms/voice/README.md), modelled on [`lab_brand`](../../lab_brand/README.md)
and [`wcdb/voice`](../../wcdb/voice/README.md). Nothing here is agreed yet: every rule is **Proposed** until
the Center's owner (COE leadership) signs it off.

The brand is the **New York State Center of Excellence in Weather & Climate Analytics** at the University at
Albany: its public site (today weatheranalytics.org), the **WISER** NSF center it co-leads, and the **Clean
Energy Pathways Workshop**. It writes inside the University at Albany's house style, because the Center is a
unit of the Atmospheric Sciences Research Center (ASRC) and DAES, and readers move between its pages and
albany.edu/asrc.

The rules were drawn on 2026-11-13 from two bodies of writing:
- **weatheranalytics.org**: every public page (home, About, WISER, Research overview, ASRC, DAES, xCITE, NYS
  Mesonet Data, Partner pages, VOWELS, Applied Master's, internships, the workshop, News, Our Partners, the
  FAQ, team profiles).
- **albany.edu/asrc**: home, ASRC Research, History, Graduate Research, xCITE Laboratory, the State Weather
  Risk Communication Center, Lectures and Events, faculty profiles.

What each source does well and badly is in [`references.md`](./references.md). The rules keep what works in
both and drop the rest.

## Pattern → register

The site has no DMS pattern yet. When it does, put its name in this table.

| Surface | Register | Rules |
|---|---|---|
| public site pages: home, program, facility, research, partner, about, FAQ | **editorial** | [`writing_style.md`](./writing_style.md) § Register: editorial |
| news posts, event and workshop pages | **news** | § Register: news (editorial rules, plus UAlbany newsroom conventions) |
| people and faculty profiles | **profile** | § Register: profile |
| admin pages, editors, dialogs, forms | **tool** | the library default, [`src/dms/voice/writing_style.md`](../../../dms/voice/writing_style.md) |
| auth pages | **tool** | library default |

## Files

| File | What it holds | Who updates it |
|---|---|---|
| [`writing_style.md`](./writing_style.md) | The rules for each register, house style (names, numbers, dates), before→after examples from the live site, checks, open questions, change log | anyone, after a review changes a rule |
| [`preferences.md`](./preferences.md) | What people have said about the Center's text, dated, in their own words | add an entry the day it is said |
| [`references.md`](./references.md) | The two source sites and named pages, with what to follow and what to avoid in each | anyone who brings one into a review |

## How to use it

1. Before writing any text for this brand, read `writing_style.md`: house style first, then the register
   for your surface.
2. Where **Open questions** lists a disagreement, show both options. Don't settle it yourself.
3. When someone reacts to text, record it in `preferences.md` the same day. If it changes a rule, edit
   `writing_style.md` in the same pass and log it.

Design decisions (type, colour, layout) live in `../design_system_v1/README.md`. This folder covers words
only. Never import these files into code.
