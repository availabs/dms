# Writing site copy: find the brand's voice before you write

**Read this before writing any user-facing text on a DMS site.** That covers page copy, section and dialog
titles, buttons, placeholders, empty states and errors, whether in a seed script, a component or a lexical
section.

Voice lives in plain markdown **brand folders** that no code imports, so it costs nothing on the wire. The
convention is in the library's voice README ([copy](./examples/voice/README.md)). The worked example is
the lab brand folder ([copy](./examples/themes/lab_brand/README.md)). In a site repo a brand folder sits
in its theme or plugin folder, as `voice/`; the copies below are snapshots of the real ones.

## CLI / connector

| Step | CLI (repo or app folder) | Connector tool |
|---|---|---|
| Find the brand folder and register ([§1](#1-find-the-brand-folder), [§2](#2-pick-the-register)) | the theme's `voice/` folder in the repo | `docs_read skills/examples/…` reads the copies linked below; an app's own voice folder is not served |
| Write the copy | in a seed script, a component or a section | `section_add` / `section_update` (Markdown `content`) |
| Record reactions ([§4](#4-record-what-people-say)) | edit `preferences.md` / `writing_style.md` | not through the connector: the voice files are repo files; tell the user what to record |

## 1. Find the brand folder

| Site / themes | Brand folder (in dms-template) | Copy here |
|---|---|---|
| WCDB (`wcdb`) | the wcdb plugin's `theme/voice/` | [examples/plugins/wcdb/theme/voice/](./examples/plugins/wcdb/theme/voice/README.md) |
| Weather & Climate Analytics, UAlbany COE (`weather_analytics`) | the weather_analytics plugin's `voice/` | [examples/plugins/weather_analytics/voice/](./examples/plugins/weather_analytics/voice/README.md) |
| AVAIL lab sites: FUSION, Community Indicators, the AVAIL site, Tributary, Tessera, MitigateNY guides | the `lab_brand` theme folder | [examples/themes/lab_brand/](./examples/themes/lab_brand/README.md) |
| anything else | the theme's own `voice/` folder if it exists, otherwise the library default only | |

When you start a voice folder for another brand, add a row here.

## 2. Pick the register

The brand README maps **patterns → registers**. Admin and editor patterns are usually **tool**, and public
patterns **editorial**.
- **tool**: use the brand's `## Register: tool` section if it has one. Otherwise use the library default,
  the library's `writing_style.md` ([copy](./examples/voice/writing_style.md)).
- **editorial** and others: use the brand's `writing_style.md`. If there is none, ask; don't invent a
  brand voice.

## 3. Write, then run the checks

Each register lists checks to run on a draft (the squint test, the seam test, the skeptic test…). Run them.
Where `preferences.md` lists an open disagreement, show both options. Don't settle it yourself.

## 4. Record what people say

When someone reacts to text ("too editorial", "too salesy"):
1. Add it to the brand's `preferences.md` **the same day**: date, what it was about, their own words.
2. If it changes a rule, edit `writing_style.md` in the same pass. Add a before→after row, and a line to
   its change log.
3. New rules start **Proposed**. Only the owner marks them **Agreed**.

## Gotchas

- **Never `import` a voice file**, not even with `?raw`. It would ship to every visitor for nothing.
- **Don't put voice in the theme object.** The theme ships to the client and does no work there.
- **Visual rules can constrain copy.** WCDB's red is reserved for live broadcast, so error text is ink, not
  red. Read the design-system README's brand intent alongside the voice folder.
