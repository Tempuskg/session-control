# MWNN Kanban board files

This folder is the source of truth for the MWNN Kanban board in this workspace.

## Files

- `columns.json` stores the ordered column layout, roles, and WIP or reverse-WIP limits.
- `cards/<card-id>.md` stores one card per markdown file with frontmatter for column, position, assignee, dependencies (`dependsOn`), an optional preferred AI model and thinking level per agent CLI (`preferredModel.<provider>` and `thinkingLevel.<provider>`), and timestamps.
- `README.md` documents the contract for humans and AI agents editing the board directly.

## Card workflow

1. Find work in `cards/*.md`, usually filtering for `assignee: { kind: ai, ... }` when an AI agent is involved.
2. Add or update the `## Activity` section to claim work and report progress.
3. Update the `## Description` and `## Acceptance criteria` sections as the slice becomes better defined or completes.
4. Move a card by editing its `column` and `position` frontmatter values. When the destination column's `role` is `done`, place the card at the top: assign a `position` strictly less than every other card already in that column (step ~1000 before the current minimum) and leave the relative order of the other Done cards unchanged. For non-`done` columns, append after the current maximum unless a specific order is required.
5. Respect column `wipLimit` values and the Ready column `reverseWip` minimum from `columns.json`.

## Card frontmatter

- `assignee` (optional) — `{ kind: ai }`, `{ kind: ai, name: Codex }`, or `{ kind: human, name: Alice }`. Omit the key for unassigned.
- `dependsOn` (optional) — array of ids of other cards this card is blocked by, e.g. `[card-x, card-y]`. Omit the key when there are none.
- `scheduledFor` (optional) — local wall time at minute precision, e.g. `scheduledFor: "2026-11-01T09:30"` (`YYYY-MM-DDTHH:mm`, no timezone or UTC conversion). Date-only `YYYY-MM-DD` normalizes to local midnight (`T00:00`); invalid values are ignored. Omit the key to clear. While now is strictly before this time, the card is blocked alongside any unfinished dependencies: it cannot advance past Ready, does not count toward Ready reverse-WIP, and the AI Loop skips it. At or after the time, only the schedule hold expires; dependencies still apply. Blocked cards beyond Ready are relocated back to Ready.
- `preferredModel.<provider>` (optional) — free-form name of the AI model this card should be run with **on that agent CLI**, spelled the way that CLI spells it, e.g. `preferredModel.claude-code: claude-opus-5`. One key per provider, where `<provider>` is one of `copilot`, `codex`, `claude-code`, or `cursor`; an unknown provider key is ignored. A card never chooses its own CLI — the CLI is picked per dispatch, and the credit fallback can change it mid-run — so the model is scoped to the CLI it is valid for, and the entry for whichever provider actually runs is the one that is used. When a provider has no key (or its value is blank), the rule for the AI loop stage being run (`mwnn-kanban.agentCliStageModels`) is used, else your per-user default for that CLI (the first entry in the User setting `mwnn-kanban.agentCliModels`; Workspace values are ignored), else the model that CLI runs by default. Omit a key entirely rather than writing an empty value.
- `preferredModel` (legacy, optional) — a single bare `preferredModel` scalar predates per-provider scoping. It is still read, and applies to every provider that has no `preferredModel.<provider>` key of its own, so an existing card keeps working unchanged. The extension never writes the bare key again: the next time it saves that card, the value is migrated to the per-provider keys.
- `thinkingLevel.<provider>` (optional) — free-form name of the thinking level (reasoning effort) this card should be run at **on that agent CLI**, spelled the way that CLI spells it, e.g. `thinkingLevel.claude-code: high`. One key per provider, using the same four provider ids; an unknown provider key or a blank value is ignored. A second axis of the same selection and fully independent of the model — how hard the agent thinks, not which model runs — and scoped per provider for the same reason the model is. When a provider has no key, the rule for the AI loop stage being run (`mwnn-kanban.agentCliStageThinkingLevels`) is used, else your per-user default for that CLI (the User setting `mwnn-kanban.agentCliThinkingLevels`; Workspace values are ignored), else the default effort that CLI runs at. Codex CLI uses its `model_reasoning_effort` config override; Copilot CLI and Claude Code CLI accept `--effort <level>`. Cursor Agent CLI does not accept an effort argument, so its level is recorded on the card as not applied and the run proceeds at its default effort. Omit a key entirely rather than writing an empty value.

Frontmatter values are bare YAML-ish scalars: JSON-quote any value that is empty, starts or ends with whitespace, or contains `:` `{` `}` `[` `]` `"` or `#` — for example `preferredModel.copilot: "openai/gpt-5: preview"`.

If a card file becomes unreadable, the extension's warning offers **Repair** (to rewrite recoverable frontmatter issues into the canonical `column:` / `## Description` / `## Acceptance criteria` / `## Activity` shape while leaving files without `---` frontmatter untouched) and **Open File**.

The extension watches this folder and reloads the board after external edits.
