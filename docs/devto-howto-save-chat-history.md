---
title: How to save and export your Cursor and Claude Code chat history in git
published: false
description: A step-by-step guide to exporting Cursor, Claude Code, Codex, and GitHub Copilot chats as JSON in your repository, linked to git commits and ready to resume later.
tags: cursor, claudecode, git, vscode
---

When you switch between Cursor, Claude Code, Codex, and GitHub Copilot on the same codebase, your chat history ends up scattered across separate local folders and proprietary formats. Weeks later, when you look at a commit and wonder why a change was made, the conversation that explains it is hard to find—or already gone.

This guide shows how to export and save your AI coding chats as plain JSON files inside your repository, link them to the git branch and commit they belong to, and reload them as context in a fresh session later using [Session Control](https://github.com/tempuskg/session-control) (a free, MIT-licensed extension for VS Code and VS-Code-compatible editors).

## 1. Install Session Control

Open the Extensions view in your editor and search for **Session Control**, or install it directly from:

- [Open VSX Registry](https://open-vsx.org/extension/darrenjmcleod/session-control) (Cursor, Windsurf, VSCodium, Positron, Trae)
- [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=darrenjmcleod.session-control) (VS Code)

No account or sign-in is required.

## 2. Export a Cursor or Claude Code chat into your repo

1. Open your project workspace in Cursor or VS Code.
2. Open the Command Palette (`Ctrl+Shift+P` on Windows/Linux, `Cmd+Shift+P` on macOS).
3. Run **Session Control: Save Session...**.
4. Choose the assistant you want to export from (**Cursor**, **Claude Code**, **Codex**, or **Copilot**).
5. Pick the conversation from the list.

Session Control reads the local transcript for that workspace and writes a structured JSON file into `.chat/` at the root of your repository.

### Optional: enable automatic saving

If you prefer not to export chats manually, run **Session Control: Toggle Auto-Save on Chat Response** from the Command Palette. Auto-save is enabled per workspace folder and watches your configured providers for completed responses, saving them to `.chat/` automatically.

You can also configure it in `.vscode/settings.json`:

```json
{
  "session-control.autoSaveOnChatResponse": true,
  "session-control.autoSave.providers": ["cursor", "claude-code"]
}
```

## 3. Link saved chats to git commits

Every saved JSON file in `.chat/` automatically records the active git branch and commit SHA at the time it was saved. Because the files live in your repository alongside your source code, committing them with your changes keeps the decision trail right next to the diff.

You can inspect saved sessions in the **Session Control** sidebar view (Session Explorer) or click any file to open it in the built-in viewer.

### Keep transcripts private in public repos

Saved transcripts include prompts, responses, and tool call outputs, which can contain local file paths or internal workspace details. **Review `.chat/` files before pushing them to a public repository.**

If you want local history without committing it to git, add `.chat/` to `.gitignore` automatically by enabling this setting:

```json
{
  "session-control.includeInGitignore": true
}
```

## 4. Resume a saved chat as context

Saving a transcript is only half the workflow—the real payoff is picking up where a previous session left off, even in a different assistant.

- **From the Session Explorer:** Hover over any saved session and click **Resume in Chat** to reload it in its original assistant, or **Continue This Session In...** to hand the transcript to another installed assistant (for example, continuing a Claude Code session in Cursor or Copilot).
- **In Copilot agent mode:** Ask the agent to list or resume a saved session, or reference `#savedSessions` and `#resumeSession` directly in your prompt.
- **From Claude Code, Cursor, or Codex via MCP:** Session Control bundles a local stdio MCP server so MCP clients can list and load saved sessions directly. See the [MCP server guide](https://github.com/tempuskg/session-control/blob/main/docs/mcp-server.md) for setup snippets.

If a resumed conversation is long, Session Control trims it to fit `session-control.resume.maxTurns` (default `50`) and `session-control.resume.maxContextChars` (default `80000`).

## Summary

With `.chat/` in your workspace:

- Cursor, Claude Code, Codex, and Copilot chats share one plain-JSON format.
- Each saved conversation is tied to its git branch and commit SHA.
- Any saved session can be reloaded as context in a new chat or handed off to another assistant.

The extension is open source under the MIT license: [github.com/tempuskg/session-control](https://github.com/tempuskg/session-control).
