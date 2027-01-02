# Copilot Harness Readiness Plan

Created: 2026-11-23
Status (2026-12-30): In progress. Items 1, 2 and 6 are done, and item 4 is closed as not needed. Items 3, 5 and 7 are open, along with three reader bugs found in item 2. No source code has changed for this plan yet.

## Goal

Keep Session Control's Copilot coverage working as users move from the editor Local harness (`workspaceStorage/<id>/chatSessions`) to the Copilot harness that runs in the Agent Host.

> ⚠️ Note: The February 2027 Local harness removal date comes from an earlier Copilot conversation. It has not been checked against Microsoft's docs. Confirm it before using it in README or release notes.

## What is already covered

- `src/sessionReader.ts` reads the Local harness `chatSessions` folder. This path is the one on a deprecation clock.
- `src/copilotCliSessionReader.ts` reads `~/.copilot/session-state/<id>/events.jsonl`. Auto-save already watches that folder (`src/extension.ts`, around line 2156).
- `src/sessionTools.ts` exposes `/list`, `/resume`, `/analyze` and `/implement` as language-model tools for harnesses that block chat participants. `src/mcpServer.ts` offers the same commands over MCP.
- `src/chatParticipant.ts` already skips `copilotcli` agent-host models for direct `vscode.lm` analysis requests.

## Evidence from this machine (2026-11-23)

- `%APPDATA%/Code/agentSessionData/<id>/session.db` holds one SQLite file per Agent Host session: 354 sessions, 15 with rows in `turns`. Its tables (`turns`, `file_edits`, `local_turns`, `turn_usage`, ...) store turn metadata and an `event_id`. No message text was seen there.
- `%APPDATA%/Code/User/globalStorage/agent-host.db` is a session catalog. Tables include `sessions_v2` (101 rows), `chats_v2`, `session_folder_state` and `session_state_values`. Session URIs look like `ahp-session:/<uuid>`, and there are migration cursors such as `claude:/<uuid>`.
- 16 Agent Host session ids also exist in `~/.copilot/session-state`. Only 19 of the 33 `session-state` folders contain `events.jsonl`; the others contain only `workspace.yaml`, `checkpoints/`, `files/` and `research/`.
- `~/.copilot/chats/<uuid>/` also exists and has not been inspected.

Working theory: Copilot harness transcripts are partly written in the Copilot CLI format, so the existing CLI reader may already pick some of them up. Coverage is incomplete, and nothing links those sessions back to the Agent Host catalog.

## Work items

### 1. Spike: map where Copilot harness transcripts are stored
- Start one known Copilot harness session in a test workspace, then record which files change: `session-state`, `agentSessionData`, `agent-host.db`, `~/.copilot/chats`.
- Find where message text lives when a `session-state` folder has no `events.jsonl`. Check `~/.copilot/chats` and `local_turns.payload`.
- Find how a session maps to a workspace folder: `workspace.yaml` against `session_folder_state`.
- Write the findings to `docs/copilot-harness-storage.md`, including sample schemas with no user content.
- Done when: a written storage map says, for each session type, where its text is and how its workspace is found.

### 2. Measure what the current Copilot CLI reader already catches
- Run the existing reader against sessions created in the Copilot harness and count found sessions against the `sessions_v2` rows for that workspace.
- Confirm that workspace filtering in `copilotCliSessionReader.ts` uses `workspace.yaml` correctly for harness sessions.
- Done when: the coverage gap is a number and a list of missed session types. Depends on 1.

### 3. Label where Copilot sessions came from
- Add a source label that tells "Copilot CLI" apart from "Copilot (Agent Host)" sessions where storage allows it, so the list and the explorer don't show harness sessions as CLI sessions.
- Update `src/types.ts`, the reader, the explorer labels and the unit tests.
- Done when: the tests cover both labels and a Development Host smoke test shows the right label. Depends on 1.

### 4. Read sessions the CLI reader misses (closed: not needed)

> Closed 2026-12-30, nothing built. Item 2 found no readable gap: the existing reader finds all 16 catalog sessions that have a transcript, and the other 14 of 30 have no recorded turns. See "Reader coverage" in `docs/copilot-harness-storage.md`.

- Add a read-only reader for whatever store holds the missing text (`~/.copilot/chats` or `agentSessionData`), and normalize it to `SourceChatSession`.
- If it needs SQLite, open databases read-only and handle locked or WAL-mode files safely.
- Add it as an auto-save source next to the CLI source in `src/extension.ts`.
- Done when: sessions created in the harness appear in `/list`, can be saved and resumed, and have fixture-based unit tests. Depends on 2.

### 5. Flag a Local harness that has gone quiet
- In auto-save diagnostics (`src/autoSaveDiagnostics.ts`), when `chatSessions` is empty or stale but Agent Host sessions exist, report it in plain words ("Copilot is using the new harness; reading from ...") instead of looking like a failure.
- Done when: a unit test covers it, and the Output > Session Control log shows the message.

### 6. Check the command surfaces inside the Copilot harness
- Smoke-test the language-model tools in `src/sessionTools.ts` and the MCP server inside a Copilot harness chat: list, resume, analyze, implement.
- Confirm that in-editor `/analyze` can still find a `vscode.lm` model that answers direct requests once only the harness is in use.
- Done when: each surface is recorded as working or blocked, and anything blocked becomes its own follow-up item.

### 7. Docs and release (after 3, 5, 6 and the three reader bug fixes pass)
- Add a README note on supported Copilot storage, a CHANGELOG entry and a wiki/knowledge update. Follow `.github/instructions/vscode-extension-release.instructions.md`.

## Decisions for the user

- **Labeling** (affects 3): show Agent Host sessions as their own provider, or as Copilot with a sub-label.
- **Reading undocumented storage**: Agent Host storage is internal and may change without notice. Agree that reader failures must degrade quietly (skip and log) and not block auto-save.

## Validation

For each code item, in this order: diagnostics on touched files, `npm run compile-tests`, `npm run compile`, focused tests, `npm test`, `npm run lint`, then a smoke test on the installed VSIX (package, install, Reload Window, then check for a new log line).
