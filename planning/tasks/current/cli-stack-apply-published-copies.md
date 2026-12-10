# `dms stack apply` deletes a live page's published sections after a publish in the stack

**Initiatives:** [plat_qa_automation](../../../../../planning/initiatives/plat_qa_automation.md) (primary) · **Status:** built · **Release:** commit — the CLI runs from the checkout, so there's no deploy · **Created by:** rdubowsky@albany.edu · **Edited by:** —

**Project:** dms library (CLI) · **Started:** 2026-12-01 · Found while scoring the #107 replay
([open-model-agents.md](../../../../../planning/shared/tasks/current/open-model-agents.md), Run log and Open).
Follows [cli-stack-apply.md](../completed/cli-stack-apply.md) and [cli-stack-diff.md](../completed/cli-stack-diff.md).

## Summary (built 2026-12-01)

- **Both fixed in `stack.js`, both reproduced first by a new test.** CLI suite 42/42 on two local SQLite servers;
  Phase 7 failed in exactly the two predicted places before the fix.
- **Waiting on a commit.** No live promotion has run with it yet. The next content run (a real ticket, or the next
  replay) is the first.
- The #107 replay's own conflict (row 319) is not this bug: the replay's setup made 319 in the stack only. The fixed
  diff still calls it a conflict, correctly (production has no 319).

## Objective

A promotion never deletes a row that production's live (published) page still shows, and a delete that production's
own server already made doesn't stop the apply.

## The problem

Two library changes from 2026-11-16 meet here: `dms stack apply`, and dms-server's child sweep turned to `delete` by
default (`DMS_CHILD_SWEEP_MODE`, `dms.controller.js`). The sweep deletes a section a page save drops from the page's
lists, and logs the delete in `dms.change_log`.

1. **A publish in the stack makes the diff delete production's published copies (the bug that matters).**
   - The runbook says to publish in the stack. A publish replaces the page's `sections` with fresh copies, and the
     stack's sweep deletes the old copies.
   - Production has those old copies, unchanged since the copy, so `classify()` (`cli/src/commands/stack.js`) marks
     them `delete`.
   - `apply` deletes them in production, but never writes a page's published fields, so production's live page still
     lists the deleted rows. **The live page loses those sections until someone publishes there.**
   - Found by reading the code (2026-12-01). The #107 replay hit the stack half of it: its publish swept row 319, which
     the diff then flagged.
2. **A removed draft section stops the apply after every write is made.**
   - The stack removes a section from a page's draft. The diff marks it `delete`, and `apply` writes the page first,
     then the deletes.
   - Production's sweep deletes the section when `apply` saves the page's `draft_sections`.
   - `apply`'s delete step then finds the row gone, reports "changed in production while this ran (deleted)" and exits
     3, though production ends up exactly as planned.
   - Found by reading the code (2026-12-01); the test below reproduces it.

## The fix

- [x] **Diff:** a section the stack deleted that a production page still lists in `sections` (its published side) is
  `skip`, reason "production's published page still shows it; it goes when someone publishes there". The pages
  checked: those in the diff, plus the page the row's own `data.parent_id` names in production.
- [x] **Apply:** a delete whose row is already gone in production counts as done, noted "already gone in production",
  and doesn't stop the run.
- [x] **Test (CLI suite, new Phase 7):** with `childRefs` declared on the test site's page pattern (so both servers
  sweep), a page published in production before the copy; in the stack, one section retitled, one removed from the
  draft, and the page published again. Expect: the old published copies `skip`; apply runs every step with no stop;
  production's live `sections` unchanged and every row they list still there; the retitled section changed; the
  removed one gone.
- [x] Docs: the CLI's `docs/README.md` ("Stack": the `skip` row, and an already-gone delete), the CLI's `CLAUDE.md`
  (test count), and the agent runbook's content-run step 5 (`dms-template/src/plugins/qa/skills/agent-ticket-run.md`).

## Files

| File | Change |
|---|---|
| `packages/dms-cli/src/commands/stack.js` | the diff's published-copy rule; apply's already-gone delete |
| `packages/dms-cli/test/run.js` | Phase 7 |

## Progress

- 2026-12-01: filed; test first.
- 2026-12-01: **Phase 7 written.** Its first run proved nothing: the setup check failed because production's server
  had cached the docs pattern's "no `childRefs`" from the earlier phases (`childRefsForType` keeps a found pattern
  row's declaration, stamp or no stamp, for the life of the process), so production stamped no `parent_id` and the
  stack's sweep had nothing to delete. The phase now restarts production's server after declaring `childRefs`.
  **Design note:** a site whose pattern gains a `childRefs` stamp keeps the old answer until its server restarts.
  Live sites declare `childRefs` through registered `formats` rows (re-read every 30 s), so it matters only for the
  stamp fallback; not changed here.
- 2026-12-01: **reproduced.** Before the fix: the dry run planned `delete` steps for both of production's live
  published copies, and `--apply` stopped with exit 3 on the dropped section ("changed in production while this ran
  (deleted)"): production's sweep had deleted it when apply saved the page's draft. The live copies survived only
  because that stop came first; fixing the stop alone would have let the next steps delete them.
- 2026-12-01: **fixed.** `markLivePublishedCopies()` runs after `markPublishedCopies()` in `buildReport`: a `delete`
  section that a production page lists in `sections` becomes `skip`. Pages checked: the diff's own, plus each deleted
  row's production `parent_id` page (one extra read, only when there are deleted sections). In apply, a delete step
  whose row is gone (`!now?.type`, as `productionRows` reads a missing row) is done, noted "already gone in
  production". Suite 42/42 (Phases 1 to 6 unchanged, so ordinary deletes still run).
- 2026-12-01: read-only run of the fixed diff against preview1 (the #107 replay's stack) gives the same rows as the
  agent's run: the new rule touches only rows production lists on a published side.
