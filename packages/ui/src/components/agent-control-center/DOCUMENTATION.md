# Agent Control Center UI

## Ownership

This module owns the UI components for monitoring and interacting with active, waiting, completed, and failed agent hierarchies. Domain state, session hierarchy aggregation, and activity timeline construction live in `packages/ui/src/lib/agentControlCenter/`, and persisted UI selection/filter state lives in `packages/ui/src/stores/useAgentControlCenterStore.ts`.

## Invariants

- Inspecting a session or navigating parent/child links inside the Control Center updates `useAgentControlCenterStore` (`pinnedSession` in `ChatView`) and leaves `useSessionUIStore.currentSessionId` untouched until the user explicitly triggers "Open in main chat".
- Current session follows the main chat or the VS Code host's session target. The workspace selector opts into other chats in the same folder and resets on a runtime switch. Inspection selection never determines scope.
- Subagent chat sessions default to read-only when `node.isOperatorChild` is true or `useUIStore.allowPromptingSubagentSessions` is false; operator-owned child sessions stay read-only regardless of user settings.
- Live duration ticks (`useElapsedTicker`) and waiting blinks (`useWaitingBlink`) run inside leaf indicator components only when an agent or entry is actively running or waiting, avoiding whole-tree re-renders and idle timers.
- Tree indentation, hairline hierarchy guides, timeline rails, and directional icons use logical CSS properties (`paddingInlineStart`, `insetInlineStart`, `border-s`, `ms-`, `me-`) so layouts mirror in RTL locales while technical identifiers, paths, commands, token figures, and timestamps keep explicit `dir="ltr"`.
- Compact containers narrower than 580px (or mobile viewports) switch from a resizable split master-detail layout to a single-pane drilldown between the hierarchy tree and the detail header.

- The task board shows echoed queued prompts, live session tasks, and recorded outcomes for the selected scope. Failed outcomes stay visible outside the four workflow columns. Retry waits remain in progress. Human requests and unapproved recorded file changes from a completed task's latest prompt appear under Awaiting review. Approving those changes through file review moves the task to Completed.
- The board uses the existing live status, tool, transcript, and review subscriptions. It prioritizes transcript loads for active and waiting agents and loads remaining history in batches. A lost connection labels the displayed state as last known.

## Decisions

### Why selection fallback runs during render rather than in an effect

When the wide layout has no selected node in scope, `AgentControlCenter` derives the first live or visible root during render. On a narrow viewport an absent selection returns to the list. A selection from the previous chat cannot keep that chat's detail or diff on screen.

### Why status ticks stay inside leaf components

Calling `useElapsedTicker` and `useWaitingBlink` inside `AgentNodeElapsed`, `DetailsElapsedValue`, `AgentStatusBadge`, and `ActivityStatusMark` keeps periodic re-renders scoped to the few live nodes on screen instead of re-rendering the entire tree or detail pane on every clock tick.

### Why review opens recorded changes

The file view lists tool calls by file or by agent and prompt. An individual review opens the recorded patch inline or in VS Code's native diff editor. The native editor uses two read-only views of the recorded hunks; later working-file edits are never read into those views. The review does not change approvals, apply patches or restore files. A tool patch may omit context or have indentation removed by OpenCode; it cannot safely serve as a restore point.
