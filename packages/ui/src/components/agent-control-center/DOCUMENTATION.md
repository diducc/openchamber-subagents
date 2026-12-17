# Agent Control Center UI

## Ownership

This module owns the UI components for monitoring and interacting with active, waiting, completed, and failed agent hierarchies. Domain state, session hierarchy aggregation, and activity timeline construction live in `packages/ui/src/lib/agentControlCenter/`, and persisted UI selection/filter state lives in `packages/ui/src/stores/useAgentControlCenterStore.ts`.

## Invariants

- Inspecting a session or navigating parent/child links inside the Control Center updates `useAgentControlCenterStore` (`pinnedSession` in `ChatView`) and leaves `useSessionUIStore.currentSessionId` untouched until the user explicitly triggers "Open in main chat".
- Subagent chat sessions default to read-only when `node.isOperatorChild` is true or `useUIStore.allowPromptingSubagentSessions` is false; operator-owned child sessions stay read-only regardless of user settings.
- Live duration ticks (`useElapsedTicker`) and waiting blinks (`useWaitingBlink`) run inside leaf indicator components only when an agent or entry is actively running or waiting, avoiding whole-tree re-renders and idle timers.
- Tree indentation, hairline hierarchy guides, timeline rails, and directional icons use logical CSS properties (`paddingInlineStart`, `insetInlineStart`, `border-s`, `ms-`, `me-`) so layouts mirror in RTL locales while technical identifiers, paths, commands, token figures, and timestamps keep explicit `dir="ltr"`.
- Compact containers narrower than 580px (or mobile viewports) switch from a resizable split master-detail layout to a single-pane drilldown between the hierarchy tree and the detail header.

## Decisions

### Why selection fallback runs during render rather than in an effect

When the wide desktop layout has no explicit `selectedSessionId` in the store, `AgentControlCenter` derives the first live or visible root node directly during render instead of synchronizing state inside an effect. This avoids extra render passes, keeps store mutations tied solely to user actions, and preserves single-pane list entry on narrow viewports where `selectedSessionId === null` shows the tree first.

### Why status ticks stay inside leaf components

Calling `useElapsedTicker` and `useWaitingBlink` inside `AgentNodeElapsed`, `DetailsElapsedValue`, `AgentStatusBadge`, and `ActivityStatusMark` keeps periodic re-renders scoped to the few live nodes on screen instead of re-rendering the entire tree or detail pane on every clock tick.
