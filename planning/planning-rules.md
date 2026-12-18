# Planning Directory Structure

This document describes the structure and conventions for the DMS planning directory.

## Initiatives, the header line and Created by

This folder holds the **task docs for the `@availabs/dms` library**. The lab's portfolio,
strategies and initiatives live in the consuming app's canonical hub, **`dms-template/planning/`**
(`portfolio.md`, `initiatives/`). **Library tasks link to those initiatives and never copy their
content.** No initiative or portfolio docs live here. The full rules are Rules 2 and 3 of
`dms-template/planning/planning-rules.md`. In short:

- **Check it isn't already tracked.** Search this folder's and `dms-template/planning/*/tasks/current/`
  for the work before creating a task. If one exists, offer to update it instead.
- **Every task links to an initiative.** Before writing a new task doc, pick its initiatives from
  `dms-template/planning/initiatives/README.md`. A library task built for a client effort takes that
  client's initiative as primary, and the platform initiative for its area as secondary; purely
  platform work takes a `dms_*` or `plat_*` initiative.
  - With one clear match, tell the user which initiative you linked and why.
  - With no clear match, ask them before writing the file, offering the best candidates and
    "Create a new initiative". The new initiative doc goes in `dms-template/planning/initiatives/`.
  - Never link silently on a guess.
- **Every task carries one header line directly under its `# Title`.** It's the status of record:

  ```markdown
  **Initiatives:** [dms_data_safety](../../../../../planning/initiatives/dms_data_safety.md) · **Status:** doing · **Created by:** you@albany.edu · **Edited by:** —
  ```

  - **Links:** from `planning/tasks/{current,completed}/` they climb five levels to dms-template's
    `planning/initiatives/`. In copies of this submodule outside dms-template, such as transportNY's
    vendored copy, the links dangle; that's expected.
  - **Status:** one of `next`, `doing`, `blocked:decision|data|dependency`, `done` or `dropped`.
    `built` and its `**Release:**` field were retired on 2026-12-11: don't add them; a doc that still
    has them is done by today's rule.
  - **Done means it works locally.** A task is done when the work runs the way we want on the machine it was built on. Nothing after that
    is part of the task: committing, pushing, deploying, publishing a package and syncing a site are the
    user's, and a task doc does not track them (owner, 2026-12-11).
    - Don't add "commit", "deploy" or "publish" steps, checklists, statuses or a "to release" section to a task.
    - Don't hold a task open, or mark it anything short of `done`, because its work isn't committed or live.
    - One exception: if a task you are about to start can't start until something is deployed or published,
      say so on **that** task (`blocked:dependency`, naming what must go out). That is a note about a blocker,
      not release tracking.

    This also keeps tasks readable for people who direct an agent and don't work with git or servers: a task
    says what was built and that it works, and stops there.
  - **Created by:** the Claude account email of the person whose session created the task. If the
    session has none, ask once.
  - **Edited by:** add your email when you edit someone else's task.
  - Replace the line in place; don't stack another under it.
- **After creating a task, changing its header line, or moving it,** run
  `node planning/shared/scripts/refresh_initiatives.mjs` from the **dms-template root**. It reads
  these headers too, and rebuilds the initiative docs and the portfolio.

## Directory Structure

```
src/dms/
├── planning/
│   ├── roadmap.md           # (never created — the lab-wide portfolio will live in dms-template/planning/)
│   ├── todo.md              # Active tasks organized by topic
│   ├── completed.md         # Completed tasks organized by topic
│   ├── planning-rules.md    # This file - structure documentation
│   └── tasks/
│       ├── current/         # Detailed task documents for work in progress
│       └── completed/       # Archived task documents for completed work
├── research/                # Research documents — tech analysis, design exploration, options evaluation
│   └── *.md                 # One file per topic (e.g., dama-refactor.md, sync-architecture.md)
└── documentation/           # System documentation — how things work, schemas, reference material
    └── *.md                 # One file per topic (e.g., dama-current-system.md, sync.md)
```

### Where to put research vs. documentation

- **`research/`** (`src/dms/research/`) — Exploratory analysis, tech stack evaluations, refactor proposals, design options, recommendations. These inform decisions and task creation. They may become outdated as decisions are made.
- **`documentation/`** (`src/dms/documentation/`) — Factual reference material describing how systems work (or worked). Schema docs, architecture overviews, API references, operational guides. These should be kept accurate as the system evolves.

## File Conventions

### todo.md

Active tasks organized by topic hierarchy:

```markdown
# DMS Todo

## Topic Name

### Subtopic Name (if applicable)

- [ ] Task description
- [ ] Another task
```

### completed.md

Completed tasks organized by the same topic hierarchy, with dates:

```markdown
# DMS Completed Tasks

## Topic Name

### Subtopic Name (if applicable)

- [task-name.md](./tasks/completed/task-name.md) - Brief description (YYYY-MM-DD)
```

### Task Files (tasks/current/ and tasks/completed/)

Every task doc opens with its title and the header line (see
[above](#initiatives-the-header-line-and-created-by)). Detailed task documents should include:
- **Objective** - What the task accomplishes
- **Scope** - What's included/excluded
- **Current State** - How things work now
- **Proposed Changes** - What will change
- **Files Requiring Changes** - Specific files and modifications
- **Testing Checklist** - How to verify the changes work

## Topic Hierarchy

Tasks are organized under these high-level topics:

### api
Backend API changes, data loading, Falcor routes

### dms-manager
DMS admin interface, site management

### patterns
Changes to pattern implementations, organized by pattern:

- **patterns/page** - Page pattern (content pages, sections, components)
- **patterns/datasets** - Datasets pattern (data source management)
- **patterns/admin** - Admin pattern (site administration)
- **patterns/auth** - Auth pattern (authentication, authorization)

## Workflow

1. New tasks are added to `todo.md` under the appropriate topic
2. When starting work on a task, create a detailed task file in `tasks/current/`, with the header line
   and its initiatives linked (tell the user which, or ask them). Then run the refresh from the
   dms-template root.
3. **CRITICAL — Update the task document as you work (not just at the end):**
   - Convert plain list items (`-`) to checklists (`- [x]` / `- [ ]`) as items are completed
   - Add brief evidence or notes next to completed items (file paths, key decisions)
   - Record design decisions that deviated from the original spec with a **Design note**
   - Mark phase/section headers with status (e.g., `### Phase 1: Foundation — DONE`)
   - Update testing checklists to distinguish verified items from those still needing live testing
   - The task document is the **source of truth** for implementation status, not just the original plan
   - **After completing each phase or finishing a work session, update the task file BEFORE moving on.** This is non-negotiable — skipping this step causes duplicate work in future sessions.
4. When work is completed:
   - Set the header line's status to `done`, move the task file to `tasks/completed/` and fix its
     inbound links, then run the refresh from the dms-template root
   - Move the task entry from `todo.md` to `completed.md` with the completion date
   - Link to the task file in `completed.md`
   - **If the task created or configured data inside the DMS** (a new section type, a new dataset shape, a configured pattern with non-obvious wiring, a recurring authoring workflow), **consider extracting a skill** to `src/dms/packages/dms-skills/`. See "When to extract a skill" below.

## When to extract a skill

The `src/dms/packages/dms-skills/` folder holds outcome-oriented how-tos for repeatable authoring tasks (creating a section type, configuring a "currently active" card, provisioning a new dataset plugin, etc.). Tasks frequently produce skill candidates as a byproduct, but only some warrant capture.

A task is a **skill candidate** when it:

- **Creates or configures DMS data**: a new section / column type, a new dataType plugin, a configured page section with non-obvious wiring (calc columns, joins, filter trees), a new dataset shape, or any recurring authoring pattern someone else will replicate.
- **Hit non-obvious gotchas** that took real debugging — the kind of thing the next person would re-hit if the lessons stay buried in commit messages or task docs.
- **Has a clear "do this to get that" framing.** If you can write a one-line outcome ("render a card showing the row whose interval contains now()"), it's a skill. If the outcome is "we shipped feature X," it's a task summary, not a skill.

**Don't write a skill** when:

- The pattern is one-off (a migration, a hotfix, a site-specific tweak that no one else will repeat).
- The information already lives in `CLAUDE.md` (project conventions) or `documentation/` (system reference) — link to those instead of duplicating.
- The pattern hasn't been used yet. Skills capture *proven* patterns; speculative ones stay as task notes until a real consumer ships against them.

**How to extract:** at task-completion time, write a `src/dms/packages/dms-skills/<kebab-case-outcome>.md` modeled on the existing entries (see `now-airing-card.md` for a recipe-style skill, `creating-page-section-components.md` for a broader how-to). Add an entry to `skills/README.md`'s index. Cross-link from the now-completed task file so the trail is traceable.

## Plans Must Be Written Into the Task File

When plan mode is used to design an implementation approach, the resulting plan **must be written in detail into the task file** in `tasks/current/`. The task file is the single source of truth — plans that only exist in conversation context are lost between sessions. Specifically:

- **Before implementing**: Write the full plan into the task file, including step-by-step implementation details, file paths, code patterns, and architectural decisions.
- **Plan granularity**: Plans should be detailed enough that a future session can pick up and implement without re-researching. Include specific function signatures, data flow descriptions, and integration points.
- **Plan updates**: If the plan changes during implementation (new discoveries, design pivots), update the plan in the task file to reflect the actual approach taken.

## Task Document as Source of Truth

The task file in `tasks/current/` must always reflect the actual state of work. When implementing a task (especially multi-phase tasks), **update the task document at the end of each phase or work session** before finishing. This is critical because:

- Future sessions (including AI agents) rely on the task document to know what has been done and what remains
- Memory files (`MEMORY.md`) supplement but do not replace the task document
- If the task doc says "Phase 2: NOT STARTED" but the code is done, the next session may redo the work

**Checklist for each work session:**
- [ ] Phase/section headers updated with status (DONE, IN PROGRESS, NOT STARTED)
- [ ] Individual items converted from `- ` to `- [x]` or `- [ ]`
- [ ] Design notes added for any deviations from the original spec
- [ ] Testing checklist updated with verified vs. unverified items
- [ ] New files listed with brief descriptions
