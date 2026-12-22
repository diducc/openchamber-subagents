# Diducc Agent Center

**Monitor AI coding agents and subagents directly in Visual Studio Code.**

Diducc Agent Center is an **unofficial, independently maintained fork** of [OpenChamber](https://github.com/openchamber/openchamber). It extends the OpenChamber VS Code experience with an **Agent Control Center** to inspect agents, subagent hierarchies, live activities and session transcripts.

## Features

- **Agent Control Center:** inspect active agents and subagents, their hierarchy, current activity, and transcripts.
- **Chat next to your code:** manage OpenCode sessions without leaving VS Code.
- **Session navigation:** open sessions in editor tabs, review results and switch contexts.
- **Multi-run:** compare sessions across models.
- **Code context:** attach selections and use editor actions.

## Getting started

1. Install **Diducc Agent Center** from the VS Code Marketplace.
2. Open a workspace in VS Code.
3. Open the **Diducc Agent Center** sidebar and click **Open Agent Control Center** in the view title.
4. Use the existing OpenCode backend configuration as needed.

Requires **VS Code 1.85+** and [OpenCode CLI](https://opencode.ai) available in PATH, unless you configure an existing OpenCode API endpoint.

## Compatibility

This fork currently retains `openchamber.*` settings, command identifiers and storage locations to preserve compatibility with the inherited code. It uses a different Marketplace extension identifier from the upstream extension. Running this fork alongside the official OpenChamber extension may cause overlapping commands, views, settings or local service interactions. **Disable/uninstall the official extension before enabling this one**, unless you intentionally test their coexistence.

## Source and feedback

- [Source code](https://github.com/diducc/openchamber-subagents)
- [Report an issue](https://github.com/diducc/openchamber-subagents/issues)
- [Original OpenChamber project](https://github.com/openchamber/openchamber)

## Attribution and licensing

This is **not an official OpenChamber release** and is not affiliated with or endorsed by its maintainers. It incorporates code from OpenChamber under the **MIT license**, retaining the original copyright notices and license. See the LICENSE and THIRD-PARTY-NOTICES.txt files included in the VSIX. Third-party dependencies remain subject to their own licenses.

Some inherited dialogs and configuration guidance refer to OpenChamber, in particular when describing upstream services and integrations.
