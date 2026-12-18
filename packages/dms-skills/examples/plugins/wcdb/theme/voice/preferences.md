# Stated preferences: WCDB text

Add entries the day they are said, newest first under each person. Give the date, what it was about (a path
or URL), and the person's own wording where possible. Record preferences as stated, without interpreting
them. When an entry changes a rule, edit the matching `writing_style.md` in the same pass and log it there.

## Alex

### 2026-11-08 · Admin schedule, add/edit airing dialog

About `src/plugins/wcdb/theme/ScheduleGrid.jsx` (`AiringDialog`), page `/admin/schedule`.

- **Tone.** "'Put a show in this hour.' is too editorial, we want this to feel like a tool. It should be
  more simple like 'Add a show' and take up less space in the UI."
  Led to the library tool register, `src/dms/voice/writing_style.md`, rules 1–7.
- **Scope.** Wants the site's editorial style written down where agents generating text will read it, and
  made available to every DMS theme. It shouldn't be in the theme object, because that ships to the
  client: "I would prefer to have a voice file or a voice folder that is there for the consumption of agents
  but doesn't add unnecessary bytes sent over the wire." Pointed to `src/themes/lab_brand/` as the
  precedent.
