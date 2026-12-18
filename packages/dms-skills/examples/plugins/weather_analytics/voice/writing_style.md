# Weather & Climate Analytics writing style

**Status:** Proposed, 2026-11-13. Every rule is **Proposed** until the Center's owner agrees to it; then mark
it **Agreed (date, who)**. The tool register (admin) is the library default,
`src/dms/voice/writing_style.md`. This file doesn't override it.

Drawn from the public writing on weatheranalytics.org and albany.edu/asrc, read on 2026-11-13 (see
[`references.md`](./references.md)). Quotes marked *COE* come from weatheranalytics.org, and quotes marked
*ASRC* from albany.edu/asrc.

## The idea in one line

**Say what the Center measures, builds or offers, and for whom, with the number, place or name that proves
it.** Both sites are at their best when they are concrete: *"126 weather stations across the state, with at
least one site in every county and borough"* (ASRC), *"continuous data every 15 to 30 minutes"* (ASRC), *"over
30 GW of planned offshore wind energy capacity along the New England and Mid-Atlantic coasts"* (COE). They
are at their worst when they are abstract: *"state-of-the-art"*, *"our shared commitment to quality,
innovation, and excellence"*, *"Join us and be part of the solution!"* (COE). The rules below keep the first
kind and cut the second.

---

## House style (all registers)

The Center is a unit of ASRC and DAES, so it follows the University at Albany's newsroom style, which is AP.
Where the COE site and albany.edu disagree, these rules follow albany.edu.

### H1. Names: full on first mention, then the short form

| First mention | After that | Never |
|---|---|---|
| Center of Excellence in Weather & Climate Analytics | the Center · COE | CoE · Center of Excellence in Weather Analytics (an old name still on profiles) |
| University at Albany | UAlbany | SUNY Albany · UA · "State University of new york at albany" |
| Atmospheric Sciences Research Center (ASRC) | ASRC | |
| Department of Atmospheric & Environmental Sciences (DAES) | DAES | "…Environmental Science" (the COE site uses both) |
| New York State Mesonet | NYS Mesonet · the Mesonet | NYSM, except in data labels and file names |
| ExTreme Collaboration, Innovation, and Technology (xCITE) Laboratory | xCITE Lab | *the E x treme c ollaboration* (see H6) |
| Center for Weather Innovation and Smart Energy and Resilience (WISER) | WISER | "the proposed Center": WISER was established in 2023 |
| Emerging Technology and Entrepreneurship Complex (ETEC) | ETEC | |
| Virtual Offshore Wind Energy Laboratory & Simulator (VOWELS) | VOWELS | |
| Clean Energy Pathways Workshop | the workshop | "Renewable Energy Conference" for 2026. That was the 2023–2025 name and stays on those years' pages. |
| State Weather Risk Communication Center (SWRCC) | SWRCC | |

Spell out every agency once (*National Science Foundation (NSF)*, *New York State Energy Research and
Development Authority (NYSERDA)*), then use the acronym. Write a name the way its owner writes it: the lab
writes *ExTreme*, and the ISO writes *New York ISO*.

### H2. People

- **Name and role on first mention.** A title goes in lowercase after the name, and is capitalised only
  directly before it: *Nick Bassill, director of research and development* and *Director Nick Bassill*. This
  is the ASRC convention (*"ASRC Research Associate Sara Lance and graduate student Christopher Lawrence"*).
- **Spell names exactly as the person's ASRC profile does.** The COE site has *"Dr. Scott Miler"* (Scott D.
  Miller), *"Jan WoodCock"* (Jan Woodcock) and *"Cheng - Hsuan Lu"* (Cheng-Hsuan Lu).
- **No "Dr." and no degree after a name in headings or running text.** Degrees go in a profile's Education
  field. The ASRC directory uses plain names. The COE site mixes *"Dr. Chris Thorncroft"*, *"Christopher
  Thorncroft, Ph.d."* and *"Nick Bassill, Phd."* (Open question 2.)
- When a degree is written, it is **PhD**, as UAlbany writes it, not *Ph.D.*, *Ph.d.* or *Phd.*

### H3. Numbers, dates and times (AP)

- Spell out one to nine and use numerals from 10. Measurements, money, percentages and station counts are
  always numerals: *126 stations*, *3 research groups*, *30 GW*.
- *$2 million* and *$500,000*. Write *percent* in prose (*"the top 2 percent of scientists"*, ASRC) and use
  `%` only in stat tiles and tables.
- Dates: *Nov. 14*, *Sept. 10–11, 2025*, *Feb. 16, 1961*. A month without a day is spelled out (*February 1961*), and March to July are never abbreviated. Use an en
  dash for ranges.
- Times: *7 p.m.*, *9 a.m. to 5 p.m.* Never *7PM* or *7:00 pm*.
- Write a ratio in words in prose (*"each member dollar is matched by $11"*). Keep *1:11* for the stat tile.

### H4. Punctuation

- **No serial comma**, as albany.edu writes it: *"chemical, physical, geological and biological processes"*.
  The COE site uses one about half the time.
- An em dash with no spaces for an aside (*—*), sparingly. An en dash for ranges.
- No exclamation marks, and no question marks in headings unless the heading is a real FAQ question.

### H5. Case

- **Sentence case** for page, section, card and button text. **Title case** only for proper names and for
  news headlines (Register: news, N1).
- **Never type text in capitals.** *OUR TEAM*, *MEMBERSHIP BENEFITS* and *WISER projects* on the COE site
  are typed uppercase. In the design system, uppercase is something the theme applies to meta labels.
  Authors type *Our team*.

### H6. Acronyms are expanded in words, not by styling letters

The COE site spells xCITE, ASRC, DAES and VOWELS by styling single letters inside the words (*"the E x treme c
ollaboration, i nnovation & te chnology laboratory"*). A screen reader reads that as fragments, and search
indexes it the same way. Write the full name, then the acronym in parentheses.

### H7. Link text names the destination

No bare *Learn more*, *Click here* or *Read more*. The COE site's home and Research overview pages alone use *Learn more* six times. Use *Read the WISER project list*, *NYS Mesonet data access policy*, *Apply to the
Applied Master's program*. When a whole card is the link, its title is the link text and the arrow carries no
label.

### H8. Fix on sight

*Affects of climate change* → *Effects of climate change* (VOWELS) · *predict-able* → *predictable* · *the the*
→ *the* (Bassill profile) · *facility house within* → *facility housed within* (ASRC) · *Sciences* /
*Science* (H1).

---

## Register: editorial

**Applies to:** the public pages: home, About, WISER, research and facility pages, partner and program pages,
the FAQ.

1. **The first sentence says what it is, what it does and for whom.** Make the thing the subject and what it
   does the verb. Model (ASRC): *"The State Weather Risk Communication Center (SWRCC) improves New York
   State's collective preparation for and response to extreme weather events."* Not (COE): *"The Center's
   mission to connect industry partners with expert researchers…"* That sentence has no verb.
2. **Every claim carries a specific**: a number, a place, an instrument, a partner or a dataset. If a sentence
   has none and doesn't define or connect anything, cut it. Model (ASRC): *"The 'flux-lidar' buoy will
   provide continuous data every 15 to 30 minutes on a number of atmospheric surface fluxes such as heat,
   momentum and moisture."*
3. **No superlative the page can't back.** Out unless a source or a count stands behind them: *state-of-the-art,
   cutting-edge, leading-edge, unparalleled, world-class, premier, innovative, exceptional, excellence,
   on the vanguard, empower, safeguard*. Both sites use them often. Prefer the countable version: *"more than
   120 weather and climate faculty, researchers and staff"* (ASRC) over *"one of the largest concentrations of
   atmospheric science experts in the country"*. If the comparative claim stays, its source has to be on the
   page.
4. **Say who does the work, by role.** Model (ASRC, SWRCC): *"Our meteorologists provide real-time, tailored
   weather information…; our social scientists develop more effective communication strategies, while our
   software developers and product scientists build and maintain…weather products."* For photographs: name,
   role, verb, object, place. Model (ASRC): *"ASRC Research Associate Sara Lance and graduate student
   Christopher Lawrence study what clouds are doing to the chemical composition of aerosols at the Whiteface
   Mountain Field Station."*
5. **Define a term inside the sentence that uses it.** Model (ASRC): *"The boundary layer, the lowest part of
   the atmosphere where we experience daily weather, has long been the hardest part to predict."* Put terms
   such as *mesonet, profiler, flux, IUCRC, ramp event, cut-out speed* in an appositive the first time they
   appear on a page.
6. **Name the reader the page is for.** The Center writes for energy companies and utilities (members), grid
   operators, state agencies and emergency managers, students, and researchers. Model (COE, VOWELS):
   *"stakeholders—grid operators, government planners, project developers, researchers"*.
7. **"We" is the Center. Use "you" only when the page addresses one audience that can act on it**:
   prospective members, applying students, workshop attendees. Model (ASRC): *"As a faculty member,
   researcher or student with ASRC, you will…"*. A general page doesn't say *you*.
8. **No welcome, signpost or filler openers.** Cut *"We're glad to have you here"*, *"This section
   highlights…"*, *"Stay up to date with…"* and *"Explore how our work is making an impact"* (all COE). The
   heading already says what the section holds.
9. **List items take a short run-in lead and one sentence that says how it works.** The lead is two to four
   words, in sentence case. Don't open on an imperative (*Get*, *Leverage*), and don't expand common terms in
   parentheses (*"ROI (Return on Investment)"*).
10. **A headline is plain and literally true, at 10 words or fewer.** A hero may carry one accent word (the
    design system sets it in serif italic). The line must still be true when read literally. Test: could a
    member of the COE staff defend it to a program officer?
11. **One call to action per band: a verb and the thing.** *Apply to the Applied Master's program*, *Contact
    the Center*, *Register onsite*. No rhetorical questions (*"Will your organization be ready?"*), and no
    *"Join us and be part of the solution!"*.
12. **Official titles stay as written, then one plain sentence says what the thing does.** WISER project
    titles are formal and long (*"Incorporating Dynamic Vegetation Structure and Tree Biomechanics into Outage
    Prediction and Resilience Investment Modeling"*). Keep each title, then say what it predicts or measures,
    in plain words.
13. **Keep sentences to about 25 words and paragraphs to four sentences or fewer.** The longest COE
    sentences are near 40 words: the WISER NSF sentence is 43, and the ETEC sentence on the Research
    overview is 34.

## Register: news

**Applies to:** news posts, event and workshop pages, announcements. The editorial rules apply too, plus:

1. **Headline:** the subject first, then a present-tense verb, in title case, like the UAlbany newsroom.
   Model (ASRC): *"UAlbany Launches Center for Low Atmosphere and Urban Weather"*, *"Landmark State Funding
   Boosts New York State Mesonet"*.
2. **The lede gives the news, its scale and why it is new, in one sentence.** Model (ASRC): *"The $2 million
   funding marks the first time the state has earmarked operating support for the network."*
3. **Event pages open with the facts.** Give the date, time, place, cost and how to register, before any
   description. Registration status is a one-line status (*Online registration is closed. Register onsite
   the morning of the event.*), not a starred note.
4. **List speakers by name, title and organization,** in the form they give for themselves, with no *Dr.*
   The workshop page does this well.
5. **A quote says what only that person could say,** in first person, with full name and role. Model (ASRC):
   *"My research focuses on how snow gets started in the clouds… Through the xCITE Lab, I created
   visualizations of 3D rotating ice crystals." — Vanessa Przybylo, PhD research assistant*.
6. **Events don't get a sales register.** The workshop page (*"Get the intelligence you need…"*, *"Will your
   organization be ready?"*) is the most promotional text on the site. Say what the program covers and who
   is speaking. (Open question 4.)

## Register: profile

**Applies to:** team cards and individual profile pages. The COE profiles have the best structured content on
the site. Keep the structure and fix the inconsistencies.

1. **Fields, in this order:** Name · Role · Research expertise · Impacted sectors · Current projects ·
   Background · Education · Contact. Each is a Card field, not part of a paragraph.
2. **The role is the exact title in the ASRC directory.** Where the COE site has only *"Research Expertise"*
   or *"Expertise"* as the role, fill in the real title or leave the field empty. A field label is not a role.
3. **Expertise items are noun phrases in sentence case,** with no closing punctuation and no *; and* before
   the last item. Freedman's list on the COE site ends each item with a semicolon.
4. **Write the background in the third person.** The COE site mixes Thorncroft's third person with
   Freedman's first (*"my main research focus is…"*). Keep first person for quotes.
5. **Start each project with a gerund and name the partner.** Model (COE, Bassill): *"Developing an automated
   outage prediction system for Central Hudson Gas & Electric"*.

---

## Before → after (live COE text)

| Live text | Rewrite | Rules |
|---|---|---|
| The Center's mission to connect industry partners with expert researchers at the University who develop solutions using cutting edge atmospheric sciences research, methods, techniques and technologies. | The Center connects companies with UAlbany atmospheric scientists, who turn their research into forecasting and risk tools. | E1, E3, E13 |
| WISER aims to provide state-of-the-art weather and climate information combined with leading edge industry-inspired research and development to empower and safeguard the energy industry of the future. | WISER runs research its energy-industry members help choose, from outage prediction to offshore wind forecasting. | E1, E2, E3 |
| Leverage Research Dollars: Get high ROI (Return on Investment) via joint project funding model. Each member dollar leverages 11 additional dollars (1:11 Leverage Ratio) | **Shared funding.** Each member dollar is matched by $11 through joint projects. | E9, H3 |
| We're glad to have you here. This section highlights the valued partners we collaborate with to deliver exceptional results. Each partnership reflects our shared commitment to quality, innovation, and excellence. | *(cut; the heading "Our partners" and the logos say it)* or one line naming what each partnership is, once that is known | E8, E3 |
| Stay up to date with the latest headlines, expert commentary, and featured stories. … Explore how our work is making an impact—and where it's being talked about. | News coverage, podcasts, publications and newsletters from the Center and its researchers. | E8, H4 |
| New York's energy system is at a critical turning point. Will your organization be ready? … Join us and be part of the solution! | The workshop covers grid investment, decarbonization, and the policy and market rule changes the transition needs. Speakers include the heads of the New York ISO and NYSERDA. | E11, N6 |
| \*\* Please note - online registration for the event is now closed. If you wish to attend, please register onsite the morning of the event\*\* | Online registration is closed. Register onsite the morning of the event. | N3 |
| the E x treme c ollaboration, i nnovation & te chnology laboratory | The ExTreme Collaboration, Innovation, and Technology (xCITE) Laboratory | H6, H1 |
| Dr. Scott Miler · Jan WoodCock · Nick Bassill, Phd. | Scott D. Miller · Jan Woodcock · Nick Bassill | H2 |
| MEMBERSHIP BENEFITS · OUR TEAM · WISER projects | Membership benefits · Our team · WISER projects | H5 |
| Learn more *(under the xCITE image)* | Visit the xCITE Lab | H7 |
| AI + Weather … helps industries like energy, aviation, and emergency management prepare for extreme weather with greater precision and efficiency. | AI + Weather combines satellite and ground observations with machine learning to run thousands of forecast scenarios. Energy, aviation and emergency management teams use them to plan for extreme weather. | E2, E3, H4 |

## Kept as written (models to copy)

- *"The NYS Mesonet is the centerpiece of New York's Early Warning Weather Detection system, a network of 126
  weather stations across the state, with at least one site in every county and borough."* (ASRC)
- *"The State Weather Risk Communication Center (SWRCC) improves New York State's collective preparation for
  and response to extreme weather events."* (ASRC)
- *"The boundary layer, the lowest part of the atmosphere where we experience daily weather, has long been the
  hardest part to predict."* (ASRC news)
- *"Over time, weather sensors can degrade and fail to measure accurately or precisely."* (COE,
  Calibration Laboratory). It states the problem the lab solves in one plain sentence.
- VOWELS's event list: *"sudden loss of full-capacity generation when wind conditions exceed project cut-out
  speeds, large concurrent ramps…"* (COE)
- The FAQ answers: *"In the ETEC Building: Floor 4, Suite 468"*. (COE)

## Checks to run on a draft

- **The specifics test.** Underline the number, name, place or instrument in each sentence. If a sentence has
  none, and doesn't define a term or link two facts, cut it.
- **The puffery scan.** Search the draft for the words listed in E3. Each hit needs a source on the page or a
  rewrite.
- **The names pass.** Check every name against the H1 table and every person against their ASRC profile.
- **The link-text test.** Read only the links. Each should say where it goes.
- **The AP pass.** Check dates, times, numbers, the serial comma and typed capitals.
- **The program-officer test.** Read the headline literally. Would a COE staff member defend it as accurate?

## Open questions (for COE leadership)

1. **The Center's name.** *Center of Excellence in Weather & Climate Analytics* (COE site) or *New York State
   Center of Excellence in Weather & Climate Analytics* (ASRC home)? And *&* or *and*? ASRC writes both.
2. **"Dr." and degrees on team pages.** The COE site uses them, and the UAlbany directory doesn't. H2 follows
   UAlbany for now.
3. **Headline case in news.** Title case matches the UAlbany newsroom, so syndicated stories read the same.
   Sentence case matches the rest of the site.
4. **The workshop's tone.** Is the promotional register on the workshop page intended, to recruit attendees?
   N6 removes it.
5. **The serial comma.** H4 drops it to match albany.edu.
6. **Full stops on display headlines.** The design system ends its headlines with a full stop (*"The people
   behind the forecast."*) as a typographic choice. UAlbany headlines have none. This is a design decision
   as much as a writing one.

## Applying this to `design_system_v1` (done 2026-11-13 for home, research, WISER, team)

The four original mockups were revised against these rules on 2026-11-13. Pages added later follow the rules
from the start.

| Where | Was | Now | Rule |
|---|---|---|---|
| `pages/team.html` | *Christopher Thorncroft, Ph.D.* and 8 more | Plain names. *Research expertise* replaced by each person's ASRC directory title (*Senior Research Faculty*, *Research Faculty*, *Senior Research Faculty, Emeritus*). Bruce Bailey's role is left empty, because the COE site gives no title and he has no ASRC profile. | H2, P2 · done |
| `pages/research.html` | *state-of-the-art*, *world-class* | Removed. The xCITE and Standard stations lines now describe what they are. | E3 · done |
| `pages/research.html` | 4 × *Learn more* | Removed; each whole card is the link to `mesonet.html` | H7 · done |
| `pages/wiser.html` | *state-of-the-art* in the mission | The rewrite from the before→after table. The pull quote stays, attributed (*WISER, on its goal*). | E3 · done |
| `pages/home.html` | *Built with the people who forecast for a living.* | *Companies and universities that work with the Center.* | E10 · done |
| all four pages | *Bring us your hardest weather problem.* | *Work with the Center on your weather problem.*, with *Contact the Center* / *Read the FAQ*. The CTA band is identical on every page. | E11 · done |
| `pages/home.html` | *Weather intelligence for a resilient grid.* | *Weather and climate research for a more resilient grid.* | E10 · done |
| `pages/home.html`, `research.html` | *One of the largest concentrations of atmospheric scientists in the United States* | *More than 120 weather and climate experts, under one roof.* (home) and *Weather research and emergency response experts in one building.* (research) | E3 · done |
| `pages/home.html` | *1961 · Whiteface observatory founded*, *established by SUNY on February 16, 1961* | *1961 · ASRC founded*. ASRC's history page gives that date for ASRC, not for Whiteface. | E2 · done |
| `pages/research.html` | xCITE spelled by styled letters | *The ExTreme Collaboration, Innovation, and Technology (xCITE) Laboratory.* | H6 · done |
| `pages/wiser.html` | The ten project titles with no gloss | Titles kept verbatim. **Not done:** the sources give no plain-language description per project, so E12's one-line gloss can't be written without inventing it. | E12 · open |

## Change log

- 2026-11-13: created from a read of weatheranalytics.org and albany.edu/asrc, at Alex's request (see
  `preferences.md`). Every rule is Proposed.
- 2026-11-13: applied to the four original mockups (home, research, WISER, team). The "Applying" table
  records each fix. E12 project glosses stay open until the WISER project pages are read.
