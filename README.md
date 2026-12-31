# Agent Center

Agent Center is a Visual Studio Code extension for monitoring AI coding agents and subagents. Open the Agent Control Center to see which agents are active, follow their sessions, and review the files they changed.

## Project checklist

### Done

- [x] Open Agent Control Center in a VS Code editor tab.
- [x] Inspect agents and subagents in a hierarchy and follow their live activity and session transcripts.
- [x] Track files changed by agents and subagents and inspect their diffs.
- [x] View provider usage in VS Code.
- [x] Build the VS Code extension and its webview from source.

- [x] Open a live Kanban board for agents and subagents in the current session or workspace.
  - [x] Show the task and assigned agent on each card, with a shortcut to the session activity or conversation.
  - [x] Show queued prompts, live operations, tasks awaiting human review, and completed tasks.

### To do

- [ ] Show the agent's individual plan items in the VS Code board when the runtime exposes them.

## Build from source

Use Node.js 24.14.0 or newer and Bun 1.4.5. To run the extension, use VS Code 1.85 or newer and an [OpenCode CLI installation](https://opencode.ai) or a configured OpenCode API endpoint.

```sh
git clone https://github.com/diducc/openchamber-subagents.git
cd openchamber-subagents
bun install --frozen-lockfile
NODE_OPTIONS=--max-old-space-size=6144 VITE_DIDUCC_AGENT_CENTER=true bun run vscode:build
```

The build writes the extension and webview to `packages/vscode/dist/`. The heap setting gives Node.js enough memory to build the webview in the Cloud environment.

See the [VSIX packaging instructions](marketplace/RELEASING.md) to build an installable package. After installing it, open a workspace in VS Code and select **Open Agent Control Center** from the Agent Center sidebar.

## License and attribution

Agent Center is independently maintained and incorporates code from [OpenChamber](https://github.com/openchamber/openchamber). The project is distributed under the [MIT license](LICENSE).
