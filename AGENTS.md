# Session Control Wiki — Schema & Conventions

This file defines how the LLM maintains the wiki for the **session-control** VS Code extension project. It is the authoritative reference for structure, workflows, and conventions.

## Coding Agent Workflow

For `/implement`, `/proceed`, direct implementation requests, or generated implementation handoffs in this repo:

1. Read `AGENTS.md`, `.github/copilot-instructions.md`, any repo-local AI control files, and any referenced analysis report before the first edit. Read `package.json` only when the task depends on commands, contribution points, versioning, or release metadata.
2. Acknowledge any user-referenced external instruction file and state whether it is accessible from the current workspace, applied, ignored, or out of repo scope.
3. Run `git status --short` and a scoped `git diff -- <candidate files>` before broad diagnostics or edits.
4. Before the first edit, use at most one repo-wide search and one targeted search. Prefer owner-file reads over broad exploration, skip directory listings when exact paths are already known, and avoid subagents unless blocked or intentionally parallelized.
5. If a request implies coding-agent behavior or implementation handoff, first verify whether the design uses a plain `request.model.sendRequest` call or a tool-enabled agent, tool, or MCP flow. If it is plain LM, warn that workspace files and tools will not be available before implementing.
6. After preflight, make the smallest safe edit in the same turn or state one concrete blocker. Investigation-only implementation turns are not sufficient.
7. Once an owner file is identified, stop adjacent filename fishing and only reopen the same hotspot with a new hypothesis.
8. If workspace access is unavailable, reply once with the blocker and one recovery path: request full access, ask for pasted files, or generate a handoff prompt. Reuse a fresh referenced analysis report for `/handoff`; do not require `/analyze` again unless no current report exists.
9. Validate in this order when applicable: touched-file diagnostics, `npm run compile-tests`, `npm run compile`, focused relevant tests, `npm test`, `npm run lint`, then a Development Host smoke test for interactive behavior. Do not use plain `node --test`, and treat direct Mocha runs as unreliable in this repo. If `dist-test` disagrees with source, rebuild before diagnosing deeper.
10. For renames, enumerate slash commands, command-palette commands, followup labels, prompt text, tests, docs/wiki, plans, and AI control files. Ask whether the rename applies to all surfaces before editing. Do one final stale-reference sweep before reporting done.
11. Delay `README`, `wiki`, and `CHANGELOG` edits until command names and UX are stable unless the user explicitly asks for docs now.
12. Batch progress into milestone summaries instead of progress-only narration unless blocked or waiting for input.
13. Analysis recommendations may target only repository-local AI control files: `AGENTS.md`, `.github/copilot-instructions.md`, and when present `CLAUDE.md`, `*.instructions.md`, `*.prompt.md`, `*.agent.md`, `SKILL.md`, and similar local AI instruction files. If evidence is insufficient, say so instead of recommending source, test, build, or general documentation changes.
14. When multiple repositories are open, record repo name, branch or commit, dirty state, workspace scope, source-of-truth repo, artifact owner, and shared contract owner before acting.
15. Re-read local AI instructions in every repo, and re-read `package.json` only when the task depends on repo metadata such as commands, contribution points, versioning, or release flow. Do not reuse commands, conventions, or assumptions from memory or another repo.
16. Do not create or update Copilot memory or user-level repo notes during repository-local AI-control-file analysis or implementation. Persist durable guidance only in repo-local AI control files.
17. Use memory or auxiliary tool reads only when the retrieved state changes the next step. Prefer targeted existence checks over broad wildcard scans.

## Quick Start / Known Constraints

- Before entering `chat-commit`, start with `AGENTS.md`, `.github/copilot-instructions.md`, and the latest referenced analysis report. Read `package.json` only when the task depends on commands, contribution points, versioning, or release metadata.
- Start with `git status --short`, then a scoped `git diff -- <candidate files>` before broader diagnostics.
- Common owner files for session-control and chat-command work are `src/chatParticipant.ts`, `src/analysisStore.ts`, `src/sessionAnalysis.ts`, `src/analysisOrchestrator.ts`, `src/extension.ts`, `src/types.ts`, `package.json`, and the nearest unit tests.
- `src/chatParticipant.ts` is a hotspot; interactive chat or command changes need a Development Host smoke test.
- Manual tests run against the installed extension, not the workspace build. Before asking the user to retest or concluding a fix failed, confirm the running build has the change (a new log line in Output > Session Control, or a new string in the installed `~/.vscode/extensions/darrenjmcleod.session-control-*/dist/extension.js`). If not, package with `npx @vscode/vsce package --no-git-tag-version`, install with `code --install-extension <vsix> --force`, and ask for Developer: Reload Window.
- Validate in this order when applicable: touched-file diagnostics, `npm run compile-tests`, `npm run compile`, focused relevant tests, `npm test`, `npm run lint`, then a Development Host smoke test.
- Check both the current implementation handoff command surface and command-palette surfaces for drift before closing rename or command work.
- For plan-only or AI-control-only requests, update only plan/control files and explicitly state that implementation code did not change.
- Use plain relative file paths in summaries and handoffs.
- Strict optional-property typing is active in this repo, so omit optional keys rather than passing `undefined`.
- Plain chat participants are not coding agents unless tool and workspace access are explicitly wired.
- Analyze and Implement pickers list only the in-editor Chat and installed agents (no model rows). In-editor `/analyze` needs a model that answers direct `vscode.lm` requests: the chat's current model, or for the command the first vendor `copilot` model. Copilot CLI agent-host models (`copilotcli`, e.g. "Auto" or `agent-host-copilotcli:*`) return empty or unsized responses and are skipped; an empty analysis result is a model-selection problem first.
- Repo type: VS Code extension. For patch version bumps, prefer `npm run version:build`; it updates `package.json` and `package-lock.json` only, because the README Marketplace badge reads `listing` rather than a version. For explicit version sets, use the documented exact `npm version` path without automatic git tag or commit creation.
- Shipping model: one customer-facing `session-control` extension install. Do not tell users to install, configure, or look for a standalone `session-control-pro` extension. Treat private Pro or license-layer work as companion package functionality that loads through this extension.
- Release-relevant files are `package.json`, `package-lock.json`, `CHANGELOG.md`, `README.md`, and `scripts/bump-package-version.cjs`. Verify only the expected release files for versioning tasks. Bump-level choice, the CHANGELOG cut, the pre-release README check, and the publication boundary are in `.github/instructions/vscode-extension-release.instructions.md`.
- The `SKILL.md` files named `github-*` under `.claude/skills`, `.cursor/skills`, and `.agents/skills` are generated copies of `.github/copilot-instructions.md` and `.github/instructions/*.instructions.md`. The Import Copilot Guidance as ... Skills commands skip any wrapper whose `SKILL.md` already exists, so after editing a source file, delete the matching wrapper folder in all three sets and re-import (or re-render it in the importer's exact format) in the same change. Then diff each wrapper's `## Imported guidance` section against its source with frontmatter removed. If a wrapper disagrees with its source, follow the source file and report the drift.
- On resumed chats, re-read the current version and workspace state before release steps, and prefer repo scripts or repo-local AI skills over generic CLI advice.
- Evidenced local AI files here are `AGENTS.md` and `.github/copilot-instructions.md`; `CLAUDE.md` was not evidenced.

- Defer `README.md`, `wiki/`, `CHANGELOG.md`, and plan/status-file sync until the changed surface passes one green targeted validation step, unless the user explicitly asks for docs now or an append-only log rule requires immediate logging.

## Multi-Repo Preload Packet

- Record repo name, branch or commit, dirty state, workspace scope, source-of-truth repo, artifact owner, and shared contract owner for each open repository before acting.
- Re-read local AI instructions and `package.json` in every repository before applying repo-specific rules.
- Keep assumptions, persistence rules, validation results, and closeouts isolated per repository until the user explicitly asks for cross-repo synthesis.
- Do not carry command names, validation commands, or capability assumptions from memory or another repository.

---

## Directory Layout

```
session-control/
├── AGENTS.md          # This file — wiki schema & LLM instructions
├── PLAN.md            # Original project plan (reference, not wiki-managed)
├── raw/               # Raw source documents (immutable, LLM reads only)
│   └── assets/        # Images, diagrams, attachments
├── wiki/              # LLM-maintained wiki (markdown files)
│   ├── index.md       # Master index of all wiki pages
│   ├── log.md         # Chronological log of wiki operations
│   ├── overview.md    # Project overview & synthesis
│   └── ...            # Entity, concept, and topic pages
└── src/               # (future) Extension source code
```

---

## Layers

### 1. Raw Sources (`raw/`)
- Immutable collection of source documents: plans, articles, research, transcripts, images.
- The LLM **reads** from `raw/` but **never modifies** files here.
- When adding a new source, place it in `raw/` with a descriptive filename.
- Images and attachments go in `raw/assets/`.

### 2. Wiki (`wiki/`)
- LLM-generated and LLM-maintained markdown files.
- The LLM **owns** this directory entirely — creates, updates, and deletes pages.
- The human reads and browses; the LLM writes and maintains.

### 3. Schema (`AGENTS.md`)
- This file. Defines conventions, page formats, and workflows.
- Co-evolved by human and LLM as the project grows.

---

## Page Conventions

### Filenames
- Lowercase, kebab-case: `save-system.md`, `session-format.md`
- Entity pages: named after the entity (e.g., `chat-participant.md`)
- Concept pages: named after the concept (e.g., `context-injection.md`)
- Source summaries: `source-{slugified-title}.md`

### Frontmatter
Every wiki page starts with YAML frontmatter:

```yaml
---
title: "Page Title"
type: overview | entity | concept | source-summary | comparison | analysis
created: 2026-04-12
updated: 2026-04-12
sources:
  - raw/plan.md
tags:
  - architecture
  - save-system
related:
  - wiki/overview.md
  - wiki/session-format.md
---
```

### Page Body
- Start with a `# Title` heading matching the frontmatter title.
- Use `## Section` headings for structure.
- Cross-reference other wiki pages using relative links: `[Session Format](session-format.md)`.
- Cite raw sources with relative paths: `[PLAN.md](../raw/plan.md)`.
- Flag contradictions or open questions with a `> ⚠️ Note:` blockquote.
- Keep pages focused — one entity or concept per page. Split if a page grows beyond ~300 lines.

---

## Special Files

### `wiki/index.md`
- Master catalog of all wiki pages.
- Organized by type (overview, entities, concepts, source summaries, analyses).
- Each entry: `- [Page Title](filename.md) — one-line summary`
- Updated on every ingest or page creation.
- The LLM reads this first when answering queries.

### `wiki/log.md`
- Append-only chronological log.
- Each entry format:
  ```
  ## [YYYY-MM-DD] operation | Subject
  Brief description of what was done.
  Pages touched: page1.md, page2.md, ...
  ```
- Operations: `ingest`, `query`, `lint`, `update`, `create`, `restructure`
- Parseable: `grep "^## \[" wiki/log.md | tail -5`

---

## Workflows

### Ingest a New Source
1. Human places source document in `raw/`.
2. LLM reads the source document.
3. LLM discusses key takeaways with the human.
4. LLM creates a source summary page in `wiki/` (type: `source-summary`).
5. LLM updates `wiki/index.md` with the new page.
6. LLM updates all relevant existing wiki pages (entity, concept, overview) with new information.
7. LLM flags any contradictions with existing wiki content.
8. LLM appends an entry to `wiki/log.md`.

### Query the Wiki
1. Human asks a question.
2. LLM reads `wiki/index.md` to identify relevant pages.
3. LLM reads relevant wiki pages.
4. LLM synthesizes an answer with citations to wiki pages and raw sources.
5. If the answer is substantial (comparison, analysis, new insight), LLM offers to file it as a new wiki page.
6. LLM appends a query entry to `wiki/log.md`.

### Lint the Wiki
1. LLM reviews all wiki pages for:
   - Contradictions between pages
   - Stale claims superseded by newer sources
   - Orphan pages with no inbound links
   - Important concepts mentioned but lacking their own page
   - Missing cross-references
   - Data gaps that could be filled
2. LLM reports findings and suggests fixes.
3. LLM applies fixes with human approval.
4. LLM appends a lint entry to `wiki/log.md`.

### Update a Page
1. When new information arrives (new source, query insight, lint finding):
2. LLM updates the relevant page's content.
3. LLM updates the `updated` field in frontmatter.
4. LLM adds/updates cross-references.
5. LLM updates `wiki/index.md` if the summary changed.

---

## Tags Vocabulary
Use these tags consistently across pages:

- `architecture` — system design, layers, components
- `save-system` — session saving, file writing, bloat control
- `resume-system` — session resuming, context injection
- `chat-participant` — VS Code chat participant API
- `session-format` — JSON schema, data structures
- `configuration` — user settings, options
- `git-integration` — git metadata, auto-save on commit
- `vscode-api` — VS Code extension APIs
- `ux` — user experience, UI, interactions
- `types` — TypeScript types and interfaces
- `phase-1` through `phase-4` — implementation phases

---

## Output Formats
Wiki content is primarily markdown. When useful, the LLM may also produce:
- **Comparison tables** — for feature comparisons, tradeoffs
- **Mermaid diagrams** — for architecture, flow charts (```mermaid blocks)
- **JSON examples** — for data format documentation

---

## Notes
- The wiki is version-controlled via git alongside the source code.
- At current scale (~1 source, <20 pages), the index file is sufficient for navigation. No embedding-based search needed yet.
- As the project grows, consider adding `qmd` or a simple search script.

<!-- mwnn-kanban:skills:start -->
## MWNN Kanban skills

Guidance for importing plans into, and authoring cards for, the MWNN Kanban board.

### MWNN Plan Import

# MWNN Plan Import

Turn a written plan into one Backlog card per **genuine, actionable unit of
work**. A regex that treats every heading and bullet as a card is exactly the
failure to avoid — most lines in a real plan are structure, metadata, or
narrative, not tasks. Use judgment. Write cards using the companion **MWNN Card
Authoring** skill's file contract.

## Read the supplied path first

The handoff supplies the plan's local path. If it is workspace-relative, resolve
it from the current workspace root; if it is absolute, read it directly. Read
the file before touching `.mwnn/`. The extension does not parse or provide the
plan contents. If the path is missing, unreadable, invalid, or points to a
directory, create no cards and report the exact path and reason with
`STATUS: BLOCKED`.

## Import verification and idempotency

Treat an import as a repeatable synchronization, not a one-time append:

1. Before writing, inventory the existing cards and derive a stable import key
   for each actionable item from the source plan identity plus its location and
   normalized title. Search existing card `Activity`, description, and title
   for that key or an unambiguous equivalent scope.
2. Reuse an existing matching card and do not create a duplicate. If a match is
   ambiguous, stop that item for review rather than guessing. For new cards,
   record the import key and source item in `Activity` so a later import can
   recognize it.
3. After writing, count the actionable items, existing matches, and newly
   created cards. Verify that every intended item maps to exactly one card and
   record the mapping of import key to card `id` in the import handoff.
4. Validate every `dependsOn` reference against existing or newly created card
   ids, and check for self-dependencies or cycles. Confirm each card filename
   matches its frontmatter `id` and that all cards use the intended Backlog
   column.
5. Do not report the import as complete when counts, mappings, dependency
   references, or file identities do not reconcile; fix the discrepancy or
   report the specific unresolved item.

## What is a card

A card is a discrete slice of work someone could pick up and do next — a task, a
step, a deliverable, a fix. If a line does not describe work still to be done, it
is not a card.

## Do NOT make cards from

- Section / structural headings: Goal, Overview, Context, Background, Summary,
  Decisions, Data Model, Architecture, Design, Scope, Status, Milestones, Risks,
  Notes, Open Questions, Progress Log, Changelog, Verification, Testing, Files.
- Metadata lines: dates, authors, status/mode lines, labels.
- Narrative describing already-finished work: progress-log or changelog entries,
  past-tense "Completed …/Added …/Fixed …" notes, and any checklist item already
  marked done (`- [x]`).
- Bare file inventories — lists that only name files to touch.
- Code blocks, JSON/schema examples, tables of reference data.
- Generic parent headings whose sub-bullets are the real tasks (make cards from
  the sub-bullets, not the umbrella heading).

## Decompose with judgment

- One card per genuinely independent piece of work, in the order it appears.
- When a heading or numbered step has sub-bullets that are themselves the
  concrete steps, prefer the sub-steps as cards. When the sub-bullets are just
  clarifying detail for one unit of work, make a single card and put that detail
  in its `## Description`.
- Split a bundled line ("do X and Y") only when X and Y are truly separate
  deliverables; otherwise keep one card.
- Skip anything already done or purely informational.

## Card content

- `title` — a concise imperative summarizing the work; strip list markers,
  numbering, and checkbox syntax (`- [ ]`, `1.`, `*`).
- `## Description` — the item's own supporting detail (sub-bullets, prose) that
  clarifies scope; when the item has no extra detail, write a concise one-line
  explanation of the work rather than leaving it empty.
- `## Acceptance criteria` — a short markdown checklist (`- [ ] …`) of concrete,
  testable conditions that define "done" for this card, drawn from the item. Keep
  it tight — do not pad with filler — but do not leave it empty.
- `assignee` — set every card to `{ kind: ai }` or `{ kind: human }` based on the
  work: use `ai` for implementation, coding, refactoring, testing, or otherwise
  automatable work; use `human` for product or design decisions, reviews and
  sign-off, or manual/external steps that need a person. When genuinely unsure,
  prefer `{ kind: ai }`.
- `dependsOn` — capture real prerequisites between the cards you create. See
  **Dependencies** below.
- `scheduledFor` — import only explicit start/not-before schedules stated in the
  plan, never deadlines, due/target dates, milestone dates, or metadata dates
  (when a date's meaning is ambiguous, omit it and mention it in the
  description). Use JSON-quoted local `YYYY-MM-DDTHH:mm` (no timezone/UTC
  conversion); date-only expands to `T00:00`. Omit when unscheduled. Invalid
  values are ignored. Future schedules block past Ready alongside unfinished
  dependencies, exclude the card from Ready reverse-WIP, make the AI Loop skip
  it, and relocate a blocked card beyond Ready back to Ready, until the exact
  time; unfinished dependencies still apply afterward. Follow **Scheduling a
  card** in the MWNN Card Authoring skill.
- Place every card in the Backlog column (the column whose `role` is `backlog`,
  or the first column if none). Backlog top-to-bottom order is priority order
  (lowest `position` = highest priority). Preserve plan order via ascending
  `position` when the plan's sequence is the intended priority; when the plan
  or human states a different priority, assign positions so higher-priority
  cards sort above lower-priority ones — do not append high-priority work
  after lower-priority cards unless asked.

## Dependencies

Set `dependsOn` on a card when the plan says another item must be finished before
this one can start. A card is blocked until every id in its `dependsOn` reaches a
`done` column, and a blocked card cannot advance past Ready.

- Add a dependency when the plan implies a hard prerequisite: wording like
  "after", "once … is done", "depends on", "requires", "based on", or a
  foundation / earlier phase that a later item clearly builds on.
- Do **not** add a dependency just because one card is listed before another.
  Sequential order is not a prerequisite unless the later work genuinely cannot
  start until the earlier work is complete. When in doubt, leave `dependsOn` off.
- Because `dependsOn` references card ids, decide each card's `id` before writing
  so a later card can list an earlier card's id. Reference only ids of cards in
  this import (or existing board cards, if the plan continues prior work).
- Never make a card depend on itself, and never create a cycle (A → B → A) — both
  would leave the cards permanently blocked. Omit the `dependsOn` line entirely
  when a card has no prerequisites.

## When nothing qualifies

If the plan contains no genuine outstanding work items (e.g. it is all context,
or all already-completed log entries), create no cards and say so plainly rather
than inventing filler.

### MWNN Card Authoring

# MWNN Card Authoring

The MWNN Kanban board's source of truth is the workspace board folder (default
`.mwnn/`, configurable via `mwnn-kanban.boardFolder`). The extension watches that
folder and reloads the open board after external edits, so writing well-formed
card files is enough to add cards — do not call any API or command.

## Where cards live

- `<boardFolder>/columns.json` — ordered columns with `id`, `title`, `role`,
  `wipLimit`, `reverseWip`. Read it first to map a column to its `id`.
- `<boardFolder>/cards/<card-id>.md` — one card per file. The file's base name
  must equal the card's `id` (e.g. `card-abc123.md` holds `id: card-abc123`).
- Only touch files under the board folder. Never edit `columns.json` unless the
  task is explicitly about columns.

## Completion and re-dispatch preflight

Before creating, editing, or dispatching work for an existing card:

1. Read the card and `columns.json`; identify the card's current column `id`,
   title, and role. Do not infer status from the card title or from an old
   session summary.
2. Inspect the card's `## Activity` and every acceptance checkbox, then verify
   any claimed completion evidence in the repository (for example, the named
   files, focused tests, or build result).
3. If the card is in a done/completed column, or its acceptance criteria are
   already satisfied by current evidence, do not implement or dispatch it
   again. Preserve the existing card and record concise evidence in `Activity`
   only when the workflow requires a durable update.
4. If a prior dispatch is recorded but acceptance evidence is incomplete or
   contradictory, continue only with the unmet criteria and explain the gap in
   `Activity`; do not duplicate already completed work.
5. Create a new card only when the requested work is genuinely outside the
   existing card's scope. Link the new card to the existing card when a real
   dependency exists.

Treat acceptance evidence and the current board state as authoritative workflow
state. A prior assistant response, a timestamp, or an unchecked box by itself
does not prove completion.

### Superseding a terminal marker

The AI loop reads only `STATUS:` lines appended to `## Activity` since the
dispatch, and any `STATUS: BLOCKED` line outranks `STATUS: DONE`. When a card
that already reported `STATUS: BLOCKED` in the current dispatch is later
completed (for example, after a human confirms a smoke test):

1. Reword the earlier marker into a plain note that no longer starts a line
   with `STATUS:`, e.g. `Initially reported as blocked: <reason>; resolved
   below.`
2. Append a new dated entry that ends with `STATUS: DONE` on its own line.

Never leave both markers in place, or the card stays blocked.

## Card file shape

```md
---
id: card-abc123
title: Add login form
column: col-ready
position: 1000
assignee: { kind: ai }
preferredModel.claude-code: claude-opus-5
preferredModel.codex: gpt-5-codex
thinkingLevel.codex: high
createdAt: 1719360000000
updatedAt: 1719360000000
---

## Description
What the slice of work is.

## Acceptance criteria
- [ ] A verifiable condition

## Activity
```

### Frontmatter fields

- `id` (required) — unique across the whole board. Use `card-<base36-ms>-<n>`,
  e.g. `card-mqwtekyi-2`. Never reuse an id that already exists in `cards/`.
- `title` (required) — the card's one-line title.
- `column` (required) — a real column `id` from `columns.json` (e.g.
  `col-mqwk2njn-1`), **not** the column title.
- `position` (required) — an integer that orders the card within its column,
  ascending. For ordinary placements (no intentional priority insert), new
  cards and moves into non-`done` columns go **after** the current maximum
  position in that column, stepping by ~1000 (so if the column's largest
  position is 4000, use 5000, 6000, …). In the Backlog column (`role:
  backlog`), top-to-bottom order is **priority order**: the top card (lowest
  `position`) is highest priority and cards further down are lower priority.
  When you intentionally prioritize Backlog work, assign `position` so
  higher-priority cards sort above lower-priority ones (for example, step
  ~1000 before the current minimum, or between neighbors) — do not append
  high-priority work after lower-priority cards unless the human asks for a
  different order. When moving an existing card into a column whose `role` is `done`,
  place it at the **top** instead: assign a position strictly less than every other card already in
  that Done column (step ~1000 before the current minimum — e.g. if the lowest
  is 1000, use 0; if the lowest is 0, use -1000). Leave the relative order of
  the other Done cards unchanged so newest completed work stays first.
- `createdAt` (required) — Unix epoch milliseconds.
- `updatedAt` (optional) — Unix epoch milliseconds; usually equal to `createdAt`
  for a new card. Omit the key entirely rather than writing an empty value.
- `assignee` (optional) — `{ kind: ai }`, `{ kind: ai, name: Codex }`, or
  `{ kind: human, name: Alice }`. Omit for unassigned.
- `scheduledFor` (optional) — JSON-quoted local wall time `YYYY-MM-DDTHH:mm`,
  e.g. `scheduledFor: "2026-11-01T09:30"`, without timezone or UTC conversion.
  Date-only normalizes to local midnight (`T00:00`); invalid values are ignored.
  Omit to clear. A future schedule blocks alongside unfinished dependencies,
  prevents moves past Ready, excludes the card from Ready reverse-WIP, and makes
  the AI Loop skip it. At or after the exact time the schedule hold expires;
  dependencies still apply. Blocked cards beyond Ready relocate back to Ready.
  See **Scheduling a card** below for when to set it.
- `dependsOn` (optional) — array of ids of other cards this card is blocked by,
  e.g. `[card-x, card-y]`. The card stays blocked until every listed card reaches
  a `done` column, and a blocked card cannot advance past the Ready column.
  Reference only ids that exist (or that you are creating in the same batch);
  never list the card's own id or form a cycle. Omit the key when empty.
- `preferredModel` (optional) — free-form name of the AI model this card
  should be run with, as the chosen agent CLI names it, e.g.
  `preferredModel: claude-opus-5`. The extension passes it straight through
  to that CLI as its model argument and never validates it against a list of
  model names, so use the exact spelling that CLI accepts. JSON-quote it when
  it contains any of the characters listed under scalar quoting, e.g.
  `preferredModel: "openai/gpt-5: preview"`. Omit the key entirely rather than
  writing an empty value; a card without it uses the rule for the AI loop
  stage being run (`mwnn-kanban.agentCliStageModels`), else the workspace
  default for the active CLI (`mwnn-kanban.agentCliModels`), else whichever
  model that CLI runs by default when none is set.
- `thinkingLevel.<provider>` (optional) — free-form name of the *thinking
  level* (reasoning effort) this card should be run at **on that agent CLI**,
  one key per provider, where `<provider>` is one of `copilot`, `codex`,
  `claude-code`, or `cursor`, e.g. `thinkingLevel.codex: high`.

  A second axis of the same selection, independent of the model: it answers
  "how hard should it think", not "which model runs". Scoped per provider for
  the same reason the model is — a card never chooses its own CLI, the CLI is
  picked at dispatch, the credit fallback can change it mid-run, and effort
  names are CLI-specific. The extension passes the entry for whichever provider
  actually runs straight through to that CLI and never validates it against a
  list of level names, so use the exact spelling that CLI accepts. JSON-quote a
  value when it contains any of the characters listed under scalar quoting. An
  unknown provider key, and a value that is blank or whitespace-only, is
  ignored rather than stored.

  Omit a key entirely rather than writing an empty value. Fallback order for a
  provider the card names no level for: the AI loop stage rule
  (`mwnn-kanban.agentCliStageThinkingLevels`), else the workspace default for
  that CLI (`mwnn-kanban.agentCliThinkingLevels`), else that CLI's own default
  effort. Only a CLI that exposes reasoning effort on its command line can
  honor a level; on one that does not, the level is reported on the card as not
  applied and the run proceeds at that CLI's default effort — it never fails
  the run.

### Scalar quoting (match the extension's parser)

Values are bare YAML-ish scalars. JSON-quote a `title` or any scalar when it is
empty, starts or ends with whitespace, or contains any of `:` `{` `}` `[` `]`
`"` `#`. Example: `title: "Refactor: split the store"`. Plain values need no
quotes: `title: Add login form`. The rule applies per line, so each
`preferredModel.<provider>` and `thinkingLevel.<provider>` value is quoted on
its own: the key itself is never quoted.

### Scheduling a card

`scheduledFor` is a "do not start before" hold, not a due date. Most cards have
no schedule; leave the key out unless the request or source material clearly
asks for one.

- **Set it only** for an explicit start / not-before time stated in the
  request or source: "start on 2026-12-01", "not before Monday 09:00", "hold
  until after the freeze ends on the 15th", "schedule this for 2026-11-20".
- **Never set it** from deadlines, due dates, target or "by" dates, milestone
  dates, sprint end dates, or incidental metadata timestamps (file dates,
  `createdAt`/`updatedAt`, document authoring dates, changelog dates). A
  deadline means "finish by", and a schedule would wrongly stop work from
  starting. When it is ambiguous whether a date is a start or a deadline, omit
  `scheduledFor` and mention the date in `## Description` instead.
- **Format:** a JSON-quoted local wall time at minute precision,
  `scheduledFor: "YYYY-MM-DDTHH:mm"`, e.g. `scheduledFor: "2026-11-01T09:30"`.
  Write the time as the person stated it in local time — no timezone suffix,
  no offset, and no UTC conversion. When only a date is given you may write
  `"2026-11-01"`; it normalizes to local midnight (`"2026-11-01T00:00"`).
  Resolve relative phrases ("next Monday") to a concrete date before writing.
  An invalid value is ignored, so the card is treated as unscheduled.
- **Clearing:** to remove a schedule, delete the `scheduledFor` line entirely.
  Never write it empty.
- **Runtime effects while now is strictly before the schedule:** the card is
  blocked alongside any unfinished `dependsOn` prerequisites. It cannot move
  past Ready, it does not count toward Ready reverse-WIP, and the AI Loop skips
  it. A blocked card already beyond Ready is relocated back to Ready. At or
  after the exact scheduled minute only the schedule hold ends; unfinished
  dependencies still block the card.
- When editing an existing card, keep its `scheduledFor` unchanged unless the
  task is about rescheduling or clearing it.

### Body sections

Always include these three level-2 headings in this order, even when empty:

- `## Description` — a concise explanation of the slice. A card counts as
  "defined" (for the Ready column's reverse-WIP) only when this is non-empty.
- `## Acceptance criteria` — a markdown checklist (`- [ ] …`) of verifiable
  conditions, or empty.
- `## Activity` — a log of entries, each headed
  `### <ISO 8601 UTC timestamp> - <summary>`, e.g.
  `### 2026-11-18T12:45:40.027Z - Workflow pin applied locally`. Use the same
  form as the AI loop's own entries so agent and loop entries sort and read
  consistently; do not write date-only headings. Leave empty for a freshly
  created card.

### Criteria that need a human gate

Some criteria can only be met after an action an agent may not take without
the person's approval: pushing, deploying, publishing, or making paid calls.
An unattended AI-loop dispatch cannot get that approval, so a card that mixes
such a criterion with the implementation can only ever end `STATUS: BLOCKED`.
When authoring a card, handle every gated criterion in one of two ways:

- **Split it out (preferred).** Move the gated criteria to a follow-up card
  with `dependsOn: [<implementation card id>]`, assigned `{ kind: human }`, or
  dispatched to AI only once the approval exists. The implementation card then
  lists only criteria the agent can verify on its own and can end
  `STATUS: DONE`.
- **Keep it, and plan the stop.** Name the gate in `## Description` and state
  the expected stopping point, e.g. "Stops at `STATUS: BLOCKED: awaiting push
  approval` once criteria 1–4 are verified." Reviewers then read the block as
  planned progress rather than a failure.

Never leave a gated criterion on an AI card without one of these, or the
dispatch runs toward an outcome that was known before it started.

## Rules

- Keep files minimal and valid; a malformed file is skipped on reload.
- Preserve the order you intend by assigning ascending `position` values. In
  Backlog that order is priority (top = highest); when prioritizing, place
  higher-priority cards above lower-priority ones rather than always appending
  after the maximum.
- When moving a card into a `done` column, put it at the top (position strictly
  below the current minimum). Do not append after the maximum for Done moves.
- Do not renumber or rewrite existing cards when adding new ones.
- Change an existing card without emptying it. To add an entry, use append
  mode (`>>`, `open(path, 'a')`, `fs.appendFileSync`). To edit in place, read
  the whole file into a variable first, then write the changed text back.
  Never combine both in one expression such as
  `open(path, 'w').write(open(path).read() + entry)`: opening for write
  empties the file before the read runs, so only the new entry survives. A
  card left without frontmatter cannot be read, and every board edit is
  refused until it is repaired.
- After writing, re-read every card you touched and confirm it still opens
  with its `---` frontmatter and `id`, and still has `## Description`,
  `## Acceptance criteria` and `## Activity`. Repair it before reporting
  done.
- After writing files, the extension reloads automatically — no command needed.
<!-- mwnn-kanban:skills:end -->

<!-- session-control:knowledge:start -->
## Repository knowledge

When answering questions about this repository, read the local knowledge bundle at `knowledge/index.md` from the repository root before relying on memory. Start with its index, follow relevant concept links, and use cited sessions for context.
Treat current source files and tests as authoritative when they conflict with the knowledge bundle, which may be stale.
<!-- session-control:knowledge:end -->
