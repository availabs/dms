# WCDB writing style

**Status:** Proposed, 2026-11-08. Every rule is **Proposed** until the station's owner agrees it; then mark
it **Agreed (date, who)**. The tool register (admin) is the library default,
`src/dms/voice/writing_style.md`; this file doesn't override it.

## Register: editorial

**Applies to:** the public site (`wcdb_main`): home, schedule, show and DJ pages, the playlist, station info,
and Airwaves (the blog).

Every rule below is drawn from a decision already recorded in
`../WCDB Design System/dms_design_system/README.md`. The section each comes from is named in brackets.

1. **Names, not headlines, where a name is enough.** The masthead is the station's name, *WCDB Albany
   90.9FM*, and nothing else. An editorial headline there competed with the show title and the schedule.
   *[What the home page does and does not show]*
2. **Never assert more than the source says.** A role the old site lists without a person reads *Not
   listed*, not *Vacant*. *Vacant* claims something the record doesn't. *[station-info.html]*
3. **No invented numbers.** The stream reports a title, not a length, so there is no duration or progress
   figure. A *5:18* that nothing measured is fiction. *[The left panel holds two components, not one]*
4. **Say a thing once.** There is no *Listen live · 90.9 FM* caption next to the play button. The button
   says it, and the rail is on every page. *[The left panel holds two components, not one]*
5. **Things that have names are called by them, everywhere.** The blog is *Airwaves* in the masthead, the
   nav, the admin sidenav and the admin page title. *Blog* is only a fallback label.
   *[Airwaves — the blog]*
6. **The footer states the station's facts, not a pitch.** It says who is broadcasting, from where, and the
   number to call (*ON AIR SINCE 1977 · Campus Center 316… · REQUEST LINE (518) 442-4242*). The
   newsletter signup copy was removed. *[The footer]*
7. **A DJ's name gets the display voice.** It is set as a name, not tucked into a mono caption: show title,
   then DJ, then the time slot, then the genre, which is the quietest line. *[The left panel holds two components, not one]*

## Change log

- 2026-11-08: created. The editorial register is collected from the design-system README's recorded
  decisions (Proposed). Admin text follows the library tool register, from Alex's schedule-dialog review
  (see `preferences.md`).
