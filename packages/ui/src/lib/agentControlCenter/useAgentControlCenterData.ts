import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDurationTickerNow } from '@/hooks/useDurationTicker';
import { onNextFrame } from '@/lib/timing/onNextFrame';
import { useChildStoreManager, useSessionMessageLoadState, useSessionMessages, useSessionPartsForMessages } from '@/sync/sync-context';
import { useSync } from '@/sync/use-sync';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useGlobalSessionStatusStore } from '@/sync/global-session-status';
import { useGlobalBlockingRequestsStore } from '@/sync/global-blocking-requests';
import { useSessionLiveWorkStore } from '@/sync/session-live-work';
import { useSessionActivityTimingStore } from '@/sync/session-activity-timing';
import { useBackgroundShellsStore } from '@/sync/background-shells';
import { useBackgroundImagesStore } from '@/sync/background-images';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { selectConfigAgentsForDirectory, selectProvidersForDirectory, useConfigStore } from '@/stores/useConfigStore';
import type { Session } from '@/lib/opencode/model';
import { useAgentControlCenterStore } from '@/stores/useAgentControlCenterStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { buildAgentActivityTimeline, userPromptText } from './agentActivityTimeline';
import { isUnechoedOptimistic } from '@/sync/optimistic';
import { agentDirectoryKey, selectAgentScope } from './agentScope';
import {
  buildAgentHierarchySnapshot,
  flattenVisibleAgentTree,
  type MountedSessionRecords,
} from './agentHierarchy';
import type {
  AgentActivityEntry,
  AgentControlStatus,
  AgentHierarchySnapshot,
  AgentNode,
  AgentSummaryCounts,
  AgentTreeItem,
} from './types';

function useMountedDirectoryRevision(directory: string | null): number {
  const childStores = useChildStoreManager();
  const [revision, setRevision] = React.useState(0);

  React.useEffect(() => {
    let cancelScheduledFrame: (() => void) | null = null;
    const scheduleTick = () => {
      if (cancelScheduledFrame !== null) return;
      cancelScheduledFrame = onNextFrame(() => {
        cancelScheduledFrame = null;
        setRevision((prev) => prev + 1);
      });
    };

    const unsubs = new Map<string, () => void>();
    const syncSubscriptions = () => {
      const activeKeys = new Set<string>();
      for (const [key, store] of childStores.children) {
        if (!directory || agentDirectoryKey(key) !== directory) continue;
        activeKeys.add(key);
        if (unsubs.has(key)) continue;
        let prevSession = store.getState().session;
        let prevMessage = store.getState().message;
        const unsub = store.subscribe((state) => {
          if (state.session === prevSession && state.message === prevMessage) return;
          prevSession = state.session;
          prevMessage = state.message;
          scheduleTick();
        });
        unsubs.set(key, unsub);
      }
      for (const [directory, unsub] of unsubs) {
        if (!activeKeys.has(directory)) {
          unsub();
          unsubs.delete(directory);
        }
      }
    };

    syncSubscriptions();
    const stopRegistry = childStores.subscribeRegistry(() => {
      syncSubscriptions();
      scheduleTick();
    });

    return () => {
      stopRegistry();
      for (const unsub of unsubs.values()) unsub();
      unsubs.clear();
      cancelScheduledFrame?.();
      cancelScheduledFrame = null;
    };
  }, [childStores, directory]);

  return revision;
}

export const useElapsedTicker = useDurationTickerNow;

export type AgentControlCenterData = {
  snapshot: AgentHierarchySnapshot;
  treeItems: AgentTreeItem[];
  selectedNode: AgentNode | null;
  isLoading: boolean;
  scopeKey: string;
  executionStartedAt: number | null;
};

function useAgentScope(standalone = false) {
  const sessionId = useSessionUIStore((state) => state.currentSessionId);
  const sessionDirectory = useSessionUIStore((state) => state.currentSessionDirectory);
  const draftDirectory = useSessionUIStore((state) => state.newSessionDraft.open ? state.newSessionDraft.directoryOverride : null);
  const directory = useDirectoryStore((state) => state.currentDirectory);
  const mode = useAgentControlCenterStore((state) => state.scopeMode);
  const hostTarget = useAgentControlCenterStore((state) => state.hostTarget);
  return {
    mode,
    sessionId: standalone ? hostTarget?.sessionId ?? null : sessionId,
    directory: standalone
      ? hostTarget === undefined ? directory : hostTarget?.directory ?? null
      : sessionDirectory ?? draftDirectory ?? directory,
  };
}

export function useAgentControlCenterData(standalone: boolean): AgentControlCenterData {
  const childStores = useChildStoreManager();
  const { mode, sessionId, directory } = useAgentScope(standalone);

  const { activeSessions, archivedSessions, status: globalSessionsStatus, hasLoaded } = useGlobalSessionsStore(
    useShallow((state) => ({
      activeSessions: state.activeSessions,
      archivedSessions: state.archivedSessions,
      status: state.status,
      hasLoaded: state.hasLoaded,
    })),
  );
  const anchor = useGlobalSessionsStore((state) => sessionId ? state.entityById.get(sessionId) : undefined);
  const directoryKey = agentDirectoryKey(anchor?.directory || directory);
  const mountedRevision = useMountedDirectoryRevision(directoryKey);
  const isLoading = globalSessionsStatus === 'loading' && !hasLoaded;
  const statusById = useGlobalSessionStatusStore((state) => state.statusById);
  const blockingBySession = useGlobalBlockingRequestsStore((state) => state.bySession);
  const liveToolsBySession = useSessionLiveWorkStore((state) => state.tools);
  const timingStartedAt = useSessionActivityTimingStore((state) => state.startedAt);
  const timingSettledMs = useSessionActivityTimingStore((state) => state.settledMs);
  const shellsById = useBackgroundShellsStore((state) => state.byId);
  const imagesById = useBackgroundImagesStore((state) => state.byId);
  const projects = useProjectsStore((state) => state.projects);
  const configSnapshot = useConfigStore(
    useShallow((state) => ({
      providers: state.providers,
      agents: state.agents,
      directoryScoped: state.directoryScoped,
      activeDirectoryKey: state.activeDirectoryKey,
    })),
  );

  const selectedSessionId = useAgentControlCenterStore((state) => state.selectedSessionId);
  const runtimeKey = useAgentControlCenterStore((state) => state.activeRuntimeKey);
  const expandedIdsList = useAgentControlCenterStore((state) => state.expandedIds);
  const filters = useAgentControlCenterStore((state) => state.filters);

  const expandedIds = React.useMemo(() => new Set(expandedIdsList), [expandedIdsList]);

  const shellCountBySession = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const shell of shellsById.values()) {
      counts.set(shell.sessionID, (counts.get(shell.sessionID) ?? 0) + 1);
    }
    return counts;
  }, [shellsById]);

  const imageCountBySession = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const job of imagesById.values()) {
      counts.set(job.sessionID, (counts.get(job.sessionID) ?? 0) + 1);
    }
    return counts;
  }, [imagesById]);

  const { snapshot, executionStartedAt } = React.useMemo(() => {
    void mountedRevision;
    const mountedRecordsBySession = new Map<string, MountedSessionRecords>();
    const sessionsById = new Map<string, Session>();

    for (const source of [activeSessions, archivedSessions]) {
      for (const session of source) {
        if (agentDirectoryKey(session.directory) === directoryKey || session.id === sessionId) {
          sessionsById.set(session.id, session);
        }
      }
    }

    const mountedState = [...childStores.children].find(([key]) => directoryKey && agentDirectoryKey(key) === directoryKey)?.[1]?.getState();
    if (mountedState) {
      for (const session of mountedState.session) {
        if (agentDirectoryKey(session.directory) !== directoryKey && session.id !== sessionId) continue;
        const existing = sessionsById.get(session.id);
        if (!existing || session.time.updated >= existing.time.updated) {
          sessionsById.set(session.id, session);
        }
      }
    }

    const scope = selectAgentScope(sessionsById.values(), { mode, sessionId, directory });
    const sessions = scope.sessions.filter((session) => filters.showArchived || !session.time.archived || session.id === scope.rootId || session.id === sessionId);
    if (mountedState) {
      for (const session of sessions) {
        const messages = mountedState.message[session.id];
        if (!messages?.length) continue;
        const partsByMessage: MountedSessionRecords['partsByMessage'] = {};
        for (const msg of messages) {
          partsByMessage[msg.id] = mountedState.part[msg.id];
        }
        mountedRecordsBySession.set(session.id, { messages, partsByMessage });
      }
    }

    const rootMessages = scope.rootId ? mountedState?.message[scope.rootId] : undefined;
    let executionStartedAt = scope.startedAt;
    for (let index = (rootMessages?.length ?? 0) - 1; index >= 0; index -= 1) {
      const message = rootMessages?.[index];
      if (message?.role !== 'user' || message.pending) continue;
      executionStartedAt = message.time.created;
      break;
    }
    const snapshot = buildAgentHierarchySnapshot({
      sessions,
      resolveSessionDirectory: resolveGlobalSessionDirectory,
      statusById,
      blockingBySession,
      liveCallsBySession: liveToolsBySession,
      backgroundShellCountBySession: shellCountBySession,
      backgroundImageCountBySession: imageCountBySession,
      timingStartedAt,
      timingSettledMs,
      mountedRecordsBySession,
      projects,
      providersForDirectory: (directory) => selectProvidersForDirectory(configSnapshot, directory ?? undefined),
      agentsForDirectory: (directory) => selectConfigAgentsForDirectory(configSnapshot, directory ?? undefined),
      showArchived: true,
      executionStartedAt,
    });
    return { snapshot, executionStartedAt };
  }, [
    activeSessions,
    archivedSessions,
    blockingBySession,
    childStores.children,
    configSnapshot,
    directory,
    directoryKey,
    filters.showArchived,
    imageCountBySession,
    liveToolsBySession,
    mode,
    mountedRevision,
    projects,
    sessionId,
    shellCountBySession,
    statusById,
    timingSettledMs,
    timingStartedAt,
  ]);

  const treeItems = React.useMemo(
    () => flattenVisibleAgentTree(snapshot, expandedIds, {
      ...filters,
      projectDirectory: 'all',
      rootSessionId: mode === 'workspace' && snapshot.nodesById.has(filters.rootSessionId) ? filters.rootSessionId : 'all',
    }),
    [expandedIds, filters, mode, snapshot],
  );

  const selectedNode = selectedSessionId ? snapshot.nodesById.get(selectedSessionId) ?? null : null;

  return {
    snapshot,
    treeItems,
    selectedNode,
    isLoading,
    scopeKey: JSON.stringify([runtimeKey, mode, sessionId, directoryKey]),
    executionStartedAt,
  };
}

export type ActiveAgentsIndicatorSummary = Pick<AgentSummaryCounts, 'active' | 'waiting' | 'error'> & {
  subagentActive: number;
};

export function useActiveAgentsSummary(): ActiveAgentsIndicatorSummary {
  const { mode, sessionId, directory } = useAgentScope();
  const activeSessions = useGlobalSessionsStore((state) => state.activeSessions);
  const statusById = useGlobalSessionStatusStore((state) => state.statusById);
  const blockingBySession = useGlobalBlockingRequestsStore((state) => state.bySession);

  return React.useMemo(() => {
    let active = 0;
    let waiting = 0;
    let error = 0;
    let subagentActive = 0;
    const scope = selectAgentScope(activeSessions, { mode, sessionId, directory });
    for (const session of scope.sessions) {
      if (session.time.archived) continue;
      const blocking = blockingBySession.get(session.id);
      const hasBlocking = Boolean(
        blocking && agentDirectoryKey(blocking.directory) === agentDirectoryKey(session.directory)
          && (blocking.permissions.length > 0 || blocking.forms.length > 0 || blocking.pages.length > 0),
      );
      const entry = statusById.get(session.id);
      const status = entry && agentDirectoryKey(entry.directory) === agentDirectoryKey(session.directory) ? entry.status : undefined;
      if (hasBlocking || status?.type === 'retry') {
        waiting += 1;
        if (session.parentID) subagentActive += 1;
      } else if (status?.type === 'busy') {
        active += 1;
        if (session.parentID) subagentActive += 1;
      } else if (session.outcome === 'failed' && (scope.startedAt === null || (session.time.idle ?? 0) >= scope.startedAt)) {
        error += 1;
      }
    }

    return { active, waiting, error, subagentActive };
  }, [activeSessions, blockingBySession, directory, mode, sessionId, statusById]);
}

export function resolveAgentNodeLiveElapsedMs(node: Pick<AgentNode, 'status' | 'startedAt' | 'elapsedMs'>, now: number): number | null {
  const isLive = node.status === 'active' || node.status === 'waiting';
  if (!isLive) return node.elapsedMs;
  if (node.startedAt === null) return node.elapsedMs;
  return Math.max(0, now - node.startedAt);
}

export type SelectedAgentActivityData = {
  entries: AgentActivityEntry[];
  loadStatus: 'idle' | 'loading' | 'ready' | 'error';
  coversHistory: boolean;
  latestPrompt: { id: string; text: string | null } | null;
  pending: readonly { id: string; text: string | null }[];
  reload: () => void;
};

export function useSelectedAgentActivity(node: AgentNode | null, active: boolean): SelectedAgentActivityData {
  const sync = useSync();
  const sessionId = node?.id ?? '';
  const directory = node?.directory ?? undefined;
  const session = node?.session;
  const rawStatus = node?.rawStatus;
  const startedAt = node?.startedAt;
  const messages = useSessionMessages(sessionId, directory);
  const messageIds = React.useMemo(() => messages.map((msg) => msg.id), [messages]);
  const partsByMessage = useSessionPartsForMessages(messageIds, directory);
  const loadState = useSessionMessageLoadState(sessionId, directory);
  const blocking = useGlobalBlockingRequestsStore((state) => (node ? state.bySession.get(node.id) : undefined));

  React.useEffect(() => {
    if (!active || !sessionId || !directory) return;
    if (loadState.status !== 'idle' || loadState.resolved) return;
    void sync.ensureSessionRenderable(sessionId, false, directory);
  }, [active, directory, loadState.resolved, loadState.status, sessionId, sync]);

  const reload = React.useCallback(() => {
    if (!sessionId || !directory) return;
    void sync.ensureSessionRenderable(sessionId, true, directory);
  }, [directory, sessionId, sync]);

  const entries = React.useMemo(() => {
    if (!session || !rawStatus) return [];
    return buildAgentActivityTimeline({
      session,
      messages,
      partsByMessage,
      rawStatus,
      blocking,
      startedAtFallback: startedAt,
    });
  }, [blocking, messages, partsByMessage, rawStatus, session, startedAt]);
  const pending = React.useMemo(() => messages.flatMap((message) =>
    message.role === 'user' && message.pending && !isUnechoedOptimistic(message)
      ? [{ id: message.id, text: userPromptText(partsByMessage[message.id] ?? []) }]
      : [],
  ), [messages, partsByMessage]);

  const latestPrompt = React.useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (message.role === 'user' && !message.pending) {
        return { id: message.id, text: userPromptText(partsByMessage[message.id] ?? []) };
      }
    }
    return null;
  }, [messages, partsByMessage]);

  return {
    entries,
    loadStatus: loadState.status,
    coversHistory: loadState.resolved && loadState.complete,
    latestPrompt,
    pending,
    reload,
  };
}

export function agentStatusBadgeVariant(status: AgentControlStatus): 'info' | 'warning' | 'success' | 'error' | 'neutral' {
  switch (status) {
    case 'active':
      return 'info';
    case 'waiting':
      return 'warning';
    case 'completed':
      return 'success';
    case 'error':
      return 'error';
    case 'idle':
      return 'neutral';
  }
}
