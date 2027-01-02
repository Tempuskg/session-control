# Copilot Harness Storage Map

Where Copilot harness (VS Code Agent Host) sessions keep their message text, and how each one maps
to a workspace folder. This is for developers working on Session Control's readers. All of this
storage is internal to VS Code and Copilot and can change without notice.

## Short answer

- **Message text is in `~/.copilot/session-state/<sdkSessionId>/events.jsonl`**, the same format the
  Copilot CLI uses.
- **A folder without `events.jsonl` has no transcript to find.** Every one examined looks like a
  session that was opened but never got a message.
- **`~/.copilot/chats/<uuid>/` holds no transcripts.** It is the scratch working directory for chats
  that have no workspace folder.
- **The catalog id is not the folder name.** Go from the Agent Host catalog to the transcript
  through `chats_v2.provider_data.sdkSessionId`.
- **Use `cwd` for the workspace.** It is in both `workspace.yaml` and the `session.start` event.
  `session_folder_state` holds git state and cannot be used alone.

## How this was checked

Checked on 2026-12-30 on one Windows 11 machine with VS Code 1.151.1, by reading copies of the
databases and the bundled Agent Host code (`out/vs/platform/agentHost/node/agentHostMain.js`).

> ⚠️ Note: No new session was started and watched live, because this machine has no Copilot access.
> The map comes from sessions already on disk. The newest harness session here with message text is
> from 2026-10-30 (runtime `1.0.103-unstable`). For 1.151.1, the write locations come from reading
> the code, not from a new transcript.
>
> Update, later on 2026-12-30: a folder chat was used on this machine during the reader coverage check
> (runtime `1.0.125-1.unstable`). It wrote `events.jsonl` to the mapped path. Counts outside
> "Reader coverage" were taken before that session.

Storage locations are marked **observed** (seen in stored data) or **code** (read in the 1.151.1
bundle only). Counts and comparisons come from stored data.

## Message text and workspace by session type

`<home>` is `COPILOT_HOME` if set, otherwise `~/.copilot`.

| Session type | How to recognize it | Message text | Workspace folder |
| --- | --- | --- | --- |
| Harness chat in a folder | `client_name: vscode-agent-host`, and `cwd` is a project folder | `<home>/session-state/<sdkSessionId>/events.jsonl` (observed, 17 sessions) | `cwd` in `workspace.yaml` or `session.start`; also `workingDirectories` in the catalog |
| Harness chat with no folder | `client_name: vscode-agent-host`, and `cwd` is under `~/.copilot/chats/` | Same `events.jsonl` path (code; all 21 examples here were never used) | None. `cwd` is a scratch folder, so do not match it to a project |
| Harness session never used | `workspace.yaml` exists, with no `events.jsonl` and no `name` | None (observed, 34 folders) | `cwd` in `workspace.yaml`, but there is nothing to import |
| Provisional or deleted harness session | Catalog row, or `sessionTombstone:` key, with no `session-state` folder | None found (observed) | Catalog `workingDirectories`, if the `sessions_v2` row still exists |
| Copilot CLI session | `client_name: github/cli` | Same `events.jsonl` path (observed, 2 sessions). `<home>/session-store.db` can hold a second copy in `turns` | `cwd` in `workspace.yaml` or `session.start`; also `sessions.cwd` in `session-store.db` |
| Copilot CLI session never used | `client_name: github/cli`, no `events.jsonl` | None (observed, 11 folders) | `cwd` in `workspace.yaml`, but there is nothing to import |
| Old flat-file session | `<home>/session-state/<id>.jsonl`, not a folder | That file, with the same event types (observed, 1 file) | Not recorded: no `workspace.yaml`, and no `context` in `session.start` |
| Claude session listed in the Agent Host | `claude:/<uuid>`, `external = 1` | Not in Agent Host storage. Claude Code keeps it in `~/.claude/projects/<project>/<uuid>.jsonl` | Not in the catalog (`payload` is null); use `cwd` in the Claude transcript |

Notes:

- The three no-text rows overlap by design: the 34 unused harness folders include the 21 scratch
  chats.
- None of the 73 Claude catalog rows could be matched to a transcript. They date from July and
  August 2026, and the oldest Claude file left here is from September 2026. The Claude path is the
  one `src/claudeCodeSessionReader.ts` already reads.
- The bundle also names a `codex` provider. No Codex catalog rows existed here, so its storage under
  the Agent Host is unverified.
- The Local harness (`workspaceStorage/<id>/chatSessions`) is a separate store, read by
  `src/sessionReader.ts`, and is not covered here.

### Exception: failed and host-only turns

`local_turns` in the per-session `session.db` was empty in every database. The code uses it for two
kinds of turn (code):

- `kind = 'local'`: turns the host adds itself, anchored to a real turn.
- `kind = 'failed'`: turns that failed.

`payload` is the whole turn as JSON, so it can contain message text that `events.jsonl` lacks. A
reader that skips it may miss failed prompts, not normal conversation. Likewise,
`assistant_response_parts.parts` (also empty here) stores response parts alongside the event log.

## Why folders without `events.jsonl` are unused sessions

All 45 such folders were checked:

- They contain only `workspace.yaml`, `checkpoints/index.md`, lock files, empty `files/` and
  `research/` folders, and in one case `vscode.metadata.json`.
- `updated_at` is within two seconds of `created_at` in all 45.
- None has a `name`. All 19 folders with `events.jsonl` do.
- None matches an Agent Host session with rows in `turns`. The three that match a catalog chat are
  deleted sessions with no turns.
- All 50 folders under `~/.copilot/chats` contain zero files. All 21 scratch `cwd` values point to one
  of them.

In the other direction, all 15 harness sessions with rows in `turns` have `events.jsonl`. Their turn
counts equal their `user.message` counts, and every `turns.event_id` is the `id` of a `user.message`
event.

## How the stores link together

```text
agent-host.db  sessions_v2.session_uri            copilotcli:/<ownerId>
                 |
agent-host.db  chats_v2.owner_session_uri         one row per chat
                 |  provider_data.sdkSessionId
                 v
<home>/session-state/<sdkSessionId>/              workspace.yaml, events.jsonl
                 ^
                 |  turns.event_id = events.jsonl "id"
agentSessionData/<ownerId>/session.db             turn metadata, file edits, usage
```

`ownerId` and `sdkSessionId` were different for all 157 chats that had both. Comparing
`sessions_v2` ids directly with `session-state` folder names therefore finds nothing. A session with
several chats has one `sdkSessionId` per chat, so it can have several transcripts.

`agentSessionData` also has folders named `default-<base64url of the session URI>` and
`<uuid>--...`. None of them had rows in `turns`.

## Workspace mapping: `workspace.yaml` or `session_folder_state`

| Source | Contents | Use it for matching? |
| --- | --- | --- |
| `workspace.yaml` `cwd` | Absolute path. Equal to `session.start` `context.cwd` in all 19 sessions with events | **Yes, first choice** |
| `workspace.yaml` `git_root` | Repository root; missing outside a git repository | Only to group by repository |
| `sessions_v2.payload` `workingDirectories` | Array of `file:///` URIs. Equal to `cwd` in all 15 sessions compared | Yes, when starting from the catalog. Decode the URI (`e%3A` is `e:`) |
| `sessions_v2.payload` `project.uri` | Project folder; missing in 2 of 29 rows | No, it is optional |
| `session_folder_state` | Git, GitHub and base-branch values per folder | **No** |

`session_folder_state` falls short because its `folder_key` is an empty string for `git` and
`baseBranch` rows. Only `github` rows carried a folder URI, and only 12 of 29 Copilot sessions had
one. Three of the 15 sessions with transcripts had no rows at all.

To detect a chat with no workspace, check whether `cwd` is inside `~/.copilot/chats`. The catalog
also has an `agentHost.workspaceless` value, but only 12 of 22 sessions with stored state had it.

## Which files change

The first two rows come from the timestamps of one known harness session (2026-10-30, UTC); the
others from stored contents and code. Later activity also touches these files, so a modified time
does not prove that a message was sent.

| Step | Files |
| --- | --- |
| Session opened (00:48:58) | `sessions_v2` row start time; `session-state/<id>/` with `workspace.yaml`, `checkpoints/`, `files/`, `research/` |
| First message (by 00:49:04) | `workspace.yaml` last updated, now with a `name`; `events.jsonl` receives the messages |
| Each turn | `events.jsonl` grows; `session.db` gains `turns` and `turn_usage` rows, plus `file_edits` and `terminal_outputs` if tools ran |
| Catalog refresh | `agent-host.db`, normally through `agent-host.db-wal` |
| Chat with no folder | An empty `~/.copilot/chats/<uuid>/` folder |

## Sample schemas

Values are placeholders. Fields not needed for reading are left out.

### `workspace.yaml`

```yaml
id: <sdkSessionId>
cwd: <absolute path>
git_root: <absolute path>          # git repositories only
repository: <owner>/<repo>         # optional
host_type: github                  # optional
branch: <branch>                   # optional
client_name: vscode-agent-host     # or github/cli
name: <generated title>            # only after a message
user_named: false
summary_count: 0
created_at: <ISO 8601>
updated_at: <ISO 8601>
```

### `events.jsonl`

One JSON object per line. The producer is `copilot-agent` for both the harness and the CLI, so use
`client_name` in `workspace.yaml` to tell them apart.

```json
{"type":"session.start","id":"<id>","parentId":null,"timestamp":"<ISO 8601>","data":{"sessionId":"<sdkSessionId>","producer":"copilot-agent","copilotVersion":"<version>","startTime":"<ISO 8601>","context":{"cwd":"<path>","gitRoot":"<path>","repository":"<owner>/<repo>","branch":"<branch>"}}}
{"type":"user.message","id":"<id>","parentId":"<id>","timestamp":"<ISO 8601>","data":{"content":"<user text>","transformedContent":"<text sent to the model>","attachments":[],"turnId":"<id>"}}
{"type":"assistant.message","id":"<id>","parentId":"<id>","timestamp":"<ISO 8601>","data":{"messageId":"<id>","model":"<model>","content":"<assistant text>","toolRequests":[],"turnId":"<id>"}}
{"type":"tool.execution_start","id":"<id>","parentId":"<id>","timestamp":"<ISO 8601>","data":{"toolCallId":"<id>","toolName":"<name>","arguments":{}}}
{"type":"tool.execution_complete","id":"<id>","parentId":"<id>","timestamp":"<ISO 8601>","data":{"toolCallId":"<id>","success":true,"result":{"content":"<output>"}}}
```

### `agent-host.db` (`%APPDATA%/Code/User/globalStorage/`, `user_version` 22)

```sql
CREATE TABLE sessions_v2 (
  session_uri TEXT PRIMARY KEY NOT NULL,  -- copilotcli:/<ownerId> or claude:/<uuid>
  provider    TEXT NOT NULL,
  start_time  INTEGER NOT NULL,           -- epoch milliseconds
  external    INTEGER,                    -- 1 for discovered Claude sessions
  payload     TEXT                        -- JSON, may be null
  -- more columns omitted
);
CREATE TABLE chats_v2 (
  chat_uri          TEXT PRIMARY KEY NOT NULL,
  owner_session_uri TEXT NOT NULL,
  provider_data     TEXT,                 -- JSON: {"sdkSessionId": "<uuid>", "model": {...}}
  metadata          TEXT NOT NULL
  -- more columns omitted
);
CREATE TABLE session_folder_state (
  session_uri TEXT NOT NULL,
  folder_key  TEXT NOT NULL,              -- often ''
  kind        TEXT NOT NULL CHECK (kind IN ('git', 'github', 'baseBranch')),
  value       TEXT,
  storage_resource TEXT,
  revision    INTEGER NOT NULL,
  PRIMARY KEY (session_uri, folder_key, kind)
);
```

`sessions_v2.payload`, shortened:

```json
{"payloadVersion":<n>,"data":{"workingDirectories":["file:///e%3A/<folder>"],"project":{"uri":"file:///e%3A/<folder>","displayName":"<folder>"},"chats":[{"uri":"ahp-chat://default/<base64url>","kind":"<kind>","order":<n>}]}}
```

### `agentSessionData/<ownerId>/session.db` (`%APPDATA%/Code/`)

```sql
CREATE TABLE turns (id TEXT PRIMARY KEY NOT NULL, event_id TEXT, checkpoint_ref TEXT);
CREATE TABLE local_turns (
  turn_id        TEXT PRIMARY KEY NOT NULL,
  chat_uri       TEXT NOT NULL,
  anchor_turn_id TEXT,
  seq            INTEGER NOT NULL,
  payload        TEXT NOT NULL,           -- whole turn as JSON
  kind           TEXT NOT NULL DEFAULT 'local'
);
CREATE TABLE assistant_response_parts (
  response_id TEXT PRIMARY KEY NOT NULL,
  turn_id     TEXT NOT NULL,
  parts       TEXT NOT NULL
);
```

### `session-store.db` (`<home>/`, Copilot CLI only)

```sql
CREATE TABLE sessions (id TEXT PRIMARY KEY, cwd TEXT, repository TEXT, branch TEXT, summary TEXT);
CREATE TABLE turns (session_id TEXT, turn_index INTEGER, user_message TEXT, assistant_response TEXT);
```

Columns shortened. Treat this as a secondary copy: of the two CLI sessions with `events.jsonl`, one
had all 12 turns here and the other had none.

## What this means for Session Control

- `src/copilotCliSessionReader.ts` already reads the right file, so message text needs no SQLite
  reader, apart from failed or host-only turns.
- It matches on the event log `cwd` and uses the `workspace.yaml` `cwd` only when the log has none.
  The two agreed everywhere here.
- It reads folders only, so it skips old flat `.jsonl` files.
- `client_name` can separate harness sessions from CLI sessions.
- Treat the databases as sensitive. `sessions_v2.payload` and `chats_v2.metadata` contain summaries
  that can repeat the start of a prompt, `file_edits` stores file contents, and `chat_drafts` stores
  unsent text.
- Open the databases read-only and include the `-wal` file. In this check, `agent-host.db-wal` was
  larger than the database itself.

## Reader coverage

Measured on 2026-12-30 at 14:09 UTC by running `src/copilotCliSessionReader.ts` on the real
`~/.copilot` folder, once per workspace in the catalog. A `sessions_v2` row counts as found when the
reader returns a session whose id is the `sdkSessionId` of one of that row's chats.

**The reader finds 16 of 30 Copilot catalog rows, a gap of 14. None of the 14 has a transcript to
read: it finds all 16 rows that have one.**

| Workspace | Catalog rows | Rows with `events.jsonl` | Found | Gap |
| --- | --- | --- | --- | --- |
| This repository | 6 | 4 | 4 | 2 |
| Eight other workspaces | 24 | 12 | 12 | 12 |
| **Total** | **30** | **16** | **16** | **14** |

The 73 `claude:/` rows are left out, because this reader does not handle Claude sessions.

The reader also returns two harness sessions for this repository that have no catalog row. The
catalog is therefore not a complete list of harness transcripts.

### Missed session types

| Type | Rows | Recoverable? |
| --- | --- | --- |
| Row has a chat, but no `session-state/<sdkSessionId>` folder | 13 | No. `session.db` has no `turns` rows |
| Row has no chat, so no `sdkSessionId` | 1 | No. `session.db` has no `turns` rows |

Stored data does not show whether these sessions were deleted or never used. A session that was
opened but not yet used is also missed until its first message creates `events.jsonl`; one row
changed from missed to found that way during this check.

One more type would be missed, but had no examples in the catalog here: old flat `.jsonl` files.
Worktree sessions are matched since card-myajxgbh-2 (see below).

### Workspace filtering

**Results are correct for every harness session here.** The reader matches on `session.start`
`context.cwd` and, since card-myajxgbh-1, falls back to `workspace.yaml`. The first value equals the `workspace.yaml`
`cwd` in all 20 sessions with events (18 harness, 2 CLI). For each of 10 workspaces, the reader
returned exactly the sessions whose `workspace.yaml` `cwd` is that folder, with none extra and none
missing.

Made-up sessions run through the same reader showed these problems, none of which occurs in the
stored data:

| Case | Result | Assessment |
| --- | --- | --- |
| `session.start` has no `cwd`, but `workspace.yaml` does | Session was skipped, with no log message | Fixed in card-myajxgbh-1: the reader uses the `workspace.yaml` `cwd` |
| Session runs in `<repo>.worktrees/<name>` | Was not listed for `<repo>` | Fixed in card-myajxgbh-2: a path in `<repo>.worktrees/<name>` is matched as the same place in `<repo>` |
| Chat with no folder, and the user's home folder is the open workspace | Was listed as a session of that workspace | Fixed in card-myajxgbh-3: a `cwd` inside `<Copilot home>/chats` is never matched |
| Session runs in a parent of the workspace, such as a drive root | Listed for every workspace below it | Follows from `pathsOverlap` matching both ways; can over-match |

Letter case, a trailing slash, subfolders and similar names (`ws` and `ws2`) are handled correctly.

## Still to confirm

A folder chat is confirmed (see the update under "How this was checked"). Someone should still send
one message in a chat with no folder, which should also create
`~/.copilot/session-state/<sdkSessionId>/events.jsonl`, and one in a worktree session, to confirm its
`cwd`.
