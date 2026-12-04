# Record the free Session Control demo yourself

Target: one real 60-90 second screen recording; aim for 75 seconds. Show a single conversation being saved, its actual branch and commit, and that same conversation resuming in a fresh chat. Do not use the founders-launch script.

## Prepare off camera

1. Open VS Code in a Git repository with at least one commit. Choose a short, harmless real chat that contains no Pro feature discussion, pricing, founders offer, secrets, or customer information.
2. Close unrelated editor tabs and the Codex/Claude side panels. Hide the terminal. Make text comfortably readable and arrange space for the session viewer and Copilot Chat side by side. Keep the recording area wide, ideally 1920x1080.
3. Rehearse Save Session, open the saved file in the viewer, and Resume This Session in Chat. Verify that the viewer shows a real branch and SHA and that the new chat reports the correct session title and loaded turn count. Use the same conversation for all three steps.
4. The last successful test used Metatron Orchestrator. The model id `agent-host-copilotcli:auto` failed as unavailable. Select a working in-editor model before recording; keep model selection and setup off camera.
5. Clear notifications and keep all upgrade/configuration banners out of the selected capture region. Do not show any Pro commands or features, including in unrelated Command Palette results.
6. Test the recorder for five seconds and play the result. Confirm that it captures the editor, readable text, and your voice if desired. The automated FFmpeg recording in this session produced black frames, so check actual playback before the full take.

## Start the Windows recorder

Use Windows 11 Snipping Tool. Open it and select video recording, or press Windows+Shift+R. Select the VS Code region, including where its pickers appear. Choose microphone audio if you want narration; silence system audio if you do not need it. Click Start when ready, then Stop when finished. Save the recording as an MP4.

Microsoft reference: https://www.microsoft.com/en-us/windows/learning-center/how-to-record-screen-windows-11

Before starting the real take, run **Session Control: Save Session...** and leave the provider picker open. Starting here keeps unrelated recent Pro commands out of the recording. The video will still show choosing the provider, choosing the conversation, confirming its title, and the save result.

## Record this 75-second sequence

| Time | On screen | Suggested narration |
|---|---|---|
| 0:00-0:06 | Hold on the Save Session provider picker. | "Here's how to save an AI chat, keep its commit context, and resume it with Session Control." |
| 0:06-0:22 | Choose your provider, select the intended conversation, and confirm a useful title such as `Save and resume demo`. | "Run Save Session, choose the assistant and conversation, and give it a title. The conversation is saved into this repository." |
| 0:22-0:35 | Show the save confirmation. Open that saved session from Saved Sessions, or open its JSON and run **Session Control: View Session**. | "The saved chat is a plain JSON file in .chat. Open it to review the conversation." |
| 0:35-0:47 | Hold on the viewer's branch and commit SHA. Point at them without covering the text. | "The viewer shows the branch and commit recorded when I saved it, so I can connect this conversation to the code." |
| 0:47-1:04 | Open a fresh Copilot chat. Return focus to the session viewer and use its **Resume This Session in Chat** title action. Wait for the loaded-session confirmation. | "Now I open a fresh chat and resume this saved session. The confirmation shows that its turns have loaded as context." |
| 1:04-1:15 | Hold on the successful confirmation, keeping its title and loaded count readable. | "Save, see the commit, and resume: these are free Session Control features. Installation links are in the description." |

Treat these times as pacing targets. If a picker or resume takes longer, pause your speech; keep the finished video between 60 and 90 seconds. Do not stop while resume is still loading or show an error as success. Do not claim that the displayed SHA is clickable: the verified viewer displays a commit association.

## Check and save

Play the entire MP4. Confirm the duration, a visible save, a real branch/SHA, and a successful fresh-chat resume of the same saved title. Inspect every screen for Pro features, prices, founders offers, upgrade prompts, and private information.

Save as `.mwnn/artifacts/free-demo/free-how-to-recording.mp4`. Keep the original recording. Publication and the README link remain separate steps after review.

Suggested YouTube title: **How to save AI chats, see their commit, and resume with Session Control (free)**.

Suggested description:

> Save an AI conversation into your repository, see the branch and commit stored with it, and resume the saved context in a fresh chat. This how-to demonstrates Session Control's free workflow.
>
> VS Code Marketplace: https://marketplace.visualstudio.com/items?itemName=darrenjmcleod.session-control
>
> Open VSX: https://open-vsx.org/extension/darrenjmcleod/session-control
