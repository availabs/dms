# Ticket #110: image resize markers don't move as expected (MitigateNY, Guide Home)

**Initiatives:** [dms_qa_support](../../../../../planning/initiatives/dms_qa_support.md) (primary), [plat_qa_automation](../../../../../planning/initiatives/plat_qa_automation.md) · **Status:** built · **Release:** deploy — the owner merges `agent/110` (net: `ae5a3101` + this doc) into dms `master`, then the dms-server + client production deploys carry it · **Created by:** rdubowsky@albany.edu · **Edited by:** —

**Project:** MitigateNY (library fix) · **Topic:** ui — rich text editor · **Started:** 2026-12-04

Agent run: ticket #110, worked per [`src/plugins/qa/skills/agent-ticket-run.md`](../../skills/../../../plugins/qa/skills/agent-ticket-run.md) (the runbook's code-fix path). The stack for the run: **preview1** (`https://www.preview1.weatherenterprise.com/`, build `20261204-150432-te02c7609-ddc2042a5`, seeded from the 2026-12-04 nightly backup, lease to 2026-12-07).

## The ticket

- **#110**, Minor, Triage: row 2944989 in MitigateNY's QA install 2860547 `QA`.
- Filed 2026-11-09 19:55 by atobey@albany.edu, on `https://baseplan.devmny.org/guide/edit` (Firefox 157, 1920×893), page `planning_guide:guide_home` ("Guide Home").
- Its text: "Import from CMS Running Fixes — when resizing an image in rich text, the square markers that indicated the shape of the image do not move as expected (image resize works though)".

## Finished when

1. On the Guide Home page in edit mode (baseplan host, preview1), clicking an image shows the 8 resize squares **on the image's own corners/edges**, and during a drag they **track the image's changing box** (measured, not eyeballed: a square's `offsetParent` is the image node's decorator span; the squares' rects hug the img rect and move with it mid-drag).
2. Resizing itself still works (the ticket says it does; it must not regress): a drag changes width/height, and the new size persists in the draft.
3. A currently-working theme style stays working: a lexical style whose `inlineImage` key already carries `relative` (mny "Annotation Image Card", `theme.js:2192`) measures the same before and after.
4. Existing pages are unchanged: the regression subset (three pages that use rich text images, listed at step 2) measures the same before and after, in view mode as well as edit.
5. The fix needs no per-brand theme change: it works with the mny-db DB theme and the mny code theme as they stand.

## What the code says (confirmed by measurement, step 2)

- The resize squares are `ImageResizer.tsx`'s eight `absolute` divs (`editor_image_resizer_*` flat keys, 7×7px, z-[10]). @lexical/react renders a decorator node's `decorate()` output **as a React portal into the node's own DOM element** — for `InlineImageNode` that's the `<span data-lexical-decorator>` built by `createDOM` (`InlineImageNode.tsx:265`): `span.className = `${config.theme.inlineImage} position-${position}``, plus hardcoded inline `line-height: 0; display: inline-block; vertical-align: bottom`.
- So the squares' containing block is that span, and they only hug the image if **the span is positioned**. Upstream lexical pins this in CSS: `.editor-shell span.editor-image { display:inline-block; position:relative; overflow:hidden }` (lexical-playground `src/index.css:1300`). This port dropped the CSS file: the `relative` lives on the **inner wrapper div** key instead (`editor_inlineImage_base`, `InlineImageComponent.tsx:537`) — the wrong element, since the squares are not its descendants.
- The span's own class comes from the flat `inlineImage` key, which nothing reliably sets:
  - library default: `"inline-editor-image"` — a bare marker, no positioning (`ui/components/lexical/theme.js:96`);
  - mny code theme style 0: key absent → class is literally `"undefined position-full"`;
  - mny-db DB theme (row 1675128, what mnyprod serves): key absent (same);
  - the exception: mny style 3 "Annotation Image Card" sets `inlineImage: "inline-block relative z-10 …"` — presumably why this works wherever that style is used.
- So on default-styled rich text the span is unpositioned, the squares anchor to some distant positioned ancestor (the editor scroller), and while the image resizes they stay put: **"markers do not move as expected (image resize works though)"**.
- Step 2 must confirm this by measurement (computed `position` of the span, squares' `offsetParent`, rects vs the img rect, before/during/after a drag), in the reporter's exact case: Guide Home, edit mode, Firefox.

## The change, if step 2 confirms the cause

- One line in `InlineImageNode.createDOM` (`src/dms/packages/dms/src/ui/components/lexical/editor/nodes/InlineImageNode.tsx`): `span.style.position = 'relative';` beside the display/lineHeight/verticalAlign it already hardcodes — the same place upstream's CSS applied it. Theme-independent: fixes every brand style, keeps `inlineImage` as a brand escape hatch (Annotation Image Card's negative margins unaffected).
- Library only (`src/dms`), branch `agent/110`. No dms-template, theme or data change.
- **If step 2 shows the squares do anchor to the span already** (i.e. the resolved live theme positions it), stop and rewrite this spec before any code — that would be a third theory.

## The run, step by step

| Step | Who | What |
|---|---|---|
| 1. Spec | Agent | This doc. **The owner approves.** Preview stack deployed already (preview1, master) |
| 2. Reproduce | Agent, local client → preview1 API | `node deploy/agent_stack.mjs use mnyprod preview1`; sign in headless (`qa_auth.mjs storage-state`); Guide Home in edit mode, click an image, drag a corner: measure span/squares/img before, during, after. List the regression subset (three pages using rich text images) and measure them before |
| 3. Fix | Agent | The one-liner above, locally; re-measure the repro and the subset |
| 4. Branch and push | Agent | `agent/110` in `src/dms` (never master); root repo untouched unless something must land there |
| 5. Preview-stack deploy of the branch | Agent | `node deploy/agent_stack.mjs deploy mnyprod --template master --dms agent/110 --stack preview1 --ticket 110`; re-run the checks on preview1's build |
| 6. Review: **stop 2** | Agent, then owner | The stack link, evidence, branch/commit, proposed Resolution and status. **The owner's go covers the close-out** |
| 7. Close out | Agent, under the go | `dms qa set 110 … --via agent` (dry run, then `--apply`); restore `.env`; delete token/storage-state files; update this doc; refresh |
| 8. After the run | Owner | Merge `agent/110`, production deploy of dms-server + client; release preview1 if nothing else needs it |

## Rules for this run

- From the runbook: push only `agent/110` (never master, in either repo); write nothing to production data or tickets before the owner's go at stop 2; make no writes outside this checkout and `scratchpad/mitigateny/ticket110/`; don't touch a stack's read-only DAMA settings (a "read-only transaction" error is reported, never worked around); don't file test tickets from the stack; don't start or stop the owner's dev servers; the agent never does a production deploy.
- Stay on the ticket: stop when "Finished when" passes; neighbouring bugs get one line under "Found on the way", no repro campaigns.

## Testing checklist

- [x] Step 2: the bug reproduced on Guide Home (baseplan), edit mode, in Firefox via the stack — with measurements (2026-12-04, `scratchpad/mitigateny/ticket110/measurements_before_fix_sec2413357.json`): the image's decorator span computes `position: static` (`inline-editor-image position-full` has no CSS anywhere), so all 8 squares anchor to the paragraph (`P.m-0.relative`); mid-drag the image shrank to 221.7px and re-centered while **every square stayed frozen at the paragraph's edges** (E at 717.7 = the old right edge). The reporter's image is section 2413357 ("HOW MITIGATENY IS ORGANIZED"), a lone image in its own paragraph, position full.
- [x] Step 2: regression subset listed and measured before the fix — `guide_home`, `platform_guide/start_here`, `platform_guide/working_with_components` (the pages that carry rich text images; `planning_guide/*` pages hold none). View-mode image boxes + edit-mode square parents captured (`subset_before-fix.json`).
- [x] Step 3: after the fix, locally (same script, `measurements_after_fix_sec2413357.json`): `spanPos: relative`, every square's `offsetParent` is the decorator span; the E square hugs the image's right edge (6px, its offset); **mid-drag the squares track** (E 717.7→643.2, W 342→416.5, N/S follow the new edges); resize still persists (`imgStyle` 221.667/119.275px, same as before the fix).
- [x] Step 3: subset unchanged after the fix (`subset_diff.json`): view-mode image boxes **identical** on all three pages, edit-mode image box identical, only the squares' `offsetParent` changed (`P.m-0.relative` → `SPAN.inline-editor-image.position-full`).
- [x] Finished-when 5: no theme change needed — the fix is in `createDOM`, so it works with the `mny-db` DB theme (measured, its style 0 sets no `inlineImage` key) and the mny code theme as they stand.
- [x] Step 5: the same on preview1's build of `agent/110` (Firefox, the reporter's browser) — build `20261204-155351-te02c7609-d50d18818`, `measurements_stack-check_sec2413357.json`: identical numbers to the local after-fix run (`spanPos: relative`, squares' `offsetParent` the span, E square hugging at 6px, mid-drag tracking, resize persists).
- [x] Step 5: view-mode pages render unchanged on the stack's build — `subset_stack_diff.json`: view-mode image boxes identical to the before-fix capture on all three subset pages, edit-mode image box identical.
- [x] Finished-when 3, "Annotation Image Card": the owner accepted the code-read verification at stop 2 (2026-12-04, "good enough") — the theme key and the inline style agree on `relative`, so anchoring is identical; no dedicated live pass.

## What steps 2–3 found (2026-12-04)

- **The reporter's case, precisely:** Guide Home's image (section 2413357) sits alone in its paragraph, which is `relative`, so at rest the squares *coincidentally* hug the image — but mid-drag they freeze at the paragraph's edges while the image shrinks underneath. A wider paragraph makes them wrong even at rest: `working_with_components`' first image (274px wide) drew its squares against an 834px paragraph.
- **The fix (one line):** `span.style.position = 'relative'` in `InlineImageNode.createDOM`, beside the display/lineHeight that call already hardcodes — the port of upstream's playground CSS rule (`.editor-shell span.editor-image`) into the only place that renders this span. Theme-independent; the `inlineImage` theme key stays as the brand hook for margins etc.
- **One behaviour change, noted:** a theme key that set `inlineImage` to a **non-relative** position (none does today: mny style 3, nydos, avail all use `relative` or a bare marker) would now be overridden by the inline style. All standing styles are `relative` or bare, so nothing changes for them.
- **The stack's data:** my repro inserted one test image into section 2413341 through the local client (it lands in preview1's database only; nothing reaches production; the stack is disposable). The repro otherwise used the reporter's own image.
- **Automation facts** (written into `traversing-dms-pages.md` §2 by this run): the Settings popup's action pills are icon-only buttons (`[title="Edit"]`, no text — `getByText` fails); the trigger needs the documented native-click workaround; a raw Playwright `mouse.click` at an image below the fold needs a `scrollIntoView` first (its coordinates were 200px past the 893px viewport). **That note is NOT on this branch** (owner, 2026-12-04: non-#110 docs stay out of the agent branch and its merge): it lives in `50d18818` and as a patch in the run's scratchpad (`scratchpad/mitigateny/ticket110/traversing-skill-note.patch`) until the owner takes it. **Taken 2026-12-04:** the patch is applied to `skills/traversing-dms-pages.md` on dms `master`, after the merge.

## Notes

- The stack: preview1, holding mnyprod, seeded 2026-12-04. The deploy of master finished before stop 1 (job `20261204-150430-f96d49`).
- The reporter's URL (`baseplan.devmny.org`) is the dev site; the stack reproduces from prod's nightly copy — same code path, same theme family, noted here so the difference is explicit.

## Found on the way (not #110's scope)

- (none)

## Close-out (2026-12-04, under the owner's go)

- **#110 is Resolved**: `dms qa set 110 --status resolved --outcome fixed --via agent --apply` through the local server (production data, covered by the go; history row marked `agent`). The owner verified the fix himself after the stack check, then gave the go.
- The root `.env` is restored (`agent_stack.mjs restore`; the stack's API settings removed, sync back on) and the stack storage-state files are deleted.
- The pre-push guard (`deploy/agent_pre_push.mjs --install`) stays installed in both repos; it acts only under `DMS_AGENT_RUN=1`.
- **Left for the owner:** the merge of `agent/110` (a squash is fine — net `ae5a3101` + this doc; the traversing §2 note is reverted off the branch, see above); the production deploys (dms-server + client); a planning refresh from the dms-template root after the merge (this run's refresh ran against the branch's task doc, so the root hub's generated tables show the final `built` state); releasing preview1 (lease to 2026-12-07T15:57Z) if nothing else needs it; and the root repo's own uncommitted planning/docs changes, untouched by this run.