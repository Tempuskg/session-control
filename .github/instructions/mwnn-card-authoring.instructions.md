---
name: "MWNN Card Authoring"
description: "Use when creating or editing MWNN Kanban board cards directly on disk as .mwnn/cards/<id>.md files (e.g. importing a plan or any AI card generation), moving cards between columns, or setting or clearing card fields such as scheduledFor start times (a card's not-before hold, not a scheduled agent run), dependsOn, assignee, and per-CLI run settings (preferredModel.<provider>, thinkingLevel.<provider>). Covers the exact card-file frontmatter and section contract, id/position rules, and column mapping."
applyTo:
  - ".mwnn/cards/**/*.md"
  - ".mwnn/columns.json"
---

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
  stage being run (`mwnn-kanban.agentCliStageModels`), else the per-user
  default for the active CLI (the User setting `mwnn-kanban.agentCliModels`;
  Workspace values are ignored), else whichever model that CLI runs by default
  when none is set.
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
  (`mwnn-kanban.agentCliStageThinkingLevels`), else the per-user default
  for that CLI (the User setting `mwnn-kanban.agentCliThinkingLevels`; Workspace
  values are ignored), else that CLI's own default effort. Only a CLI that exposes reasoning effort on its command line can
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
