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
import { buildAgentActivityTimeline } from './agentActivityTimeline';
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

function useMountedDirectoryRevision(): number {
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
      for (const [directory, store] of childStores.children) {
        activeKeys.add(directory);
        if (unsubs.has(directory)) continue;
        let prevSession = store.getState().session;
        let prevMessage = store.getState().message;
        const unsub = store.subscribe((state) => {
          if (state.session === prevSession && state.message === prevMessage) return;
          prevSession = state.session;
          prevMessage = state.message;
          scheduleTick();
        });
        unsubs.set(directory, unsub);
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
  }, [childStores]);

  return revision;
}

export const useElapsedTicker = useDurationTickerNow;

export type AgentControlCenterData = {
  snapshot: AgentHierarchySnapshot;
  treeItems: AgentTreeItem[];
  selectedNode: AgentNode | null;
  selectedUnavailable: boolean;
  isLoading: boolean;
};

export function useAgentControlCenterData(): AgentControlCenterData {
  const childStores = useChildStoreManager();
  const mountedRevision = useMountedDirectoryRevision();

  const { activeSessions, archivedSessions, status: globalSessionsStatus, hasLoaded } = useGlobalSessionsStore(
    useShallow((state) => ({
      activeSessions: state.activeSessions,
      archivedSessions: state.archivedSessions,
      status: state.status,
      hasLoaded: state.hasLoaded,
    })),
  );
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

  const snapshot = React.useMemo(() => {
    void mountedRevision;
    const mountedRecordsBySession = new Map<string, MountedSessionRecords>();
    const sessionsById = new Map<string, Session>();

    const sourceList = filters.showArchived ? [...activeSessions, ...archivedSessions] : activeSessions;
    for (const session of sourceList) {
      sessionsById.set(session.id, session);
    }

    for (const [, store] of childStores.children) {
      const state = store.getState();
      for (const session of state.session) {
        if (!filters.showArchived && session.time.archived) continue;
        const existing = sessionsById.get(session.id);
        if (!existing || session.time.updated >= existing.time.updated) {
          sessionsById.set(session.id, session);
        }
      }
      for (const [sessionId, messages] of Object.entries(state.message)) {
        if (!messages || messages.length === 0) continue;
        const partsByMessage: MountedSessionRecords['partsByMessage'] = {};
        for (const msg of messages) {
          partsByMessage[msg.id] = state.part[msg.id];
        }
        mountedRecordsBySession.set(sessionId, { messages, partsByMessage });
      }
    }

    return buildAgentHierarchySnapshot({
      sessions: [...sessionsById.values()],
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
      showArchived: filters.showArchived,
    });
  }, [
    activeSessions,
    archivedSessions,
    blockingBySession,
    childStores.children,
    configSnapshot,
    filters.showArchived,
    imageCountBySession,
    liveToolsBySession,
    mountedRevision,
    projects,
    shellCountBySession,
    statusById,
    timingSettledMs,
    timingStartedAt,
  ]);

  const treeItems = React.useMemo(
    () => flattenVisibleAgentTree(snapshot, expandedIds, filters),
    [expandedIds, filters, snapshot],
  );

  const selectedNode = selectedSessionId ? snapshot.nodesById.get(selectedSessionId) ?? null : null;
  const selectedUnavailable = Boolean(selectedSessionId && !selectedNode && hasLoaded && globalSessionsStatus !== 'loading');

  return {
    snapshot,
    treeItems,
    selectedNode,
    selectedUnavailable,
    isLoading,
  };
}

export type ActiveAgentsIndicatorSummary = Pick<AgentSummaryCounts, 'active' | 'waiting' | 'error'> & {
  subagentActive: number;
};

export function useActiveAgentsSummary(): ActiveAgentsIndicatorSummary {
  const activeSessions = useGlobalSessionsStore((state) => state.activeSessions);
  const statusById = useGlobalSessionStatusStore((state) => state.statusById);
  const blockingBySession = useGlobalBlockingRequestsStore((state) => state.bySession);

  return React.useMemo(() => {
    let active = 0;
    let waiting = 0;
    let error = 0;
    let subagentActive = 0;
    const seen = new Set<string>();

    for (const session of activeSessions) {
      if (session.time.archived) continue;
      seen.add(session.id);
      const blocking = blockingBySession.get(session.id);
      const hasBlocking = Boolean(
        blocking && (blocking.permissions.length > 0 || blocking.forms.length > 0 || blocking.pages.length > 0),
      );
      const status = statusById.get(session.id)?.status;
      if (hasBlocking || status?.type === 'retry') {
        waiting += 1;
        if (session.parentID) subagentActive += 1;
      } else if (status?.type === 'busy') {
        active += 1;
        if (session.parentID) subagentActive += 1;
      } else if (session.outcome === 'failed') {
        error += 1;
      }
    }

    for (const [sessionId, entry] of statusById) {
      if (seen.has(sessionId)) continue;
      const blocking = blockingBySession.get(sessionId);
      const hasBlocking = Boolean(
        blocking && (blocking.permissions.length > 0 || blocking.forms.length > 0 || blocking.pages.length > 0),
      );
      if (hasBlocking || entry.status.type === 'retry') {
        waiting += 1;
      } else if (entry.status.type === 'busy') {
        active += 1;
      }
    }

    return { active, waiting, error, subagentActive };
  }, [activeSessions, blockingBySession, statusById]);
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
  reload: () => void;
};

export function useSelectedAgentActivity(node: AgentNode | null, active: boolean): SelectedAgentActivityData {
  const sync = useSync();
  const sessionId = node?.id ?? '';
  const directory = node?.directory ?? undefined;
  const messages = useSessionMessages(sessionId, directory);
  const messageIds = React.useMemo(() => messages.map((msg) => msg.id), [messages]);
  const partsByMessage = useSessionPartsForMessages(messageIds, directory);
  const loadState = useSessionMessageLoadState(sessionId, directory);
  const blocking = useGlobalBlockingRequestsStore((state) => (node ? state.bySession.get(node.id) : undefined));

  React.useEffect(() => {
    if (!active || !node || !directory) return;
    if (loadState.status === 'loading' || loadState.resolved) return;
    void sync.ensureSessionRenderable(node.id, false, directory);
  }, [active, directory, loadState.resolved, loadState.status, node, sync]);

  const reload = React.useCallback(() => {
    if (!node || !directory) return;
    void sync.ensureSessionRenderable(node.id, true, directory);
  }, [directory, node, sync]);

  const entries = React.useMemo(() => {
    if (!node) return [];
    return buildAgentActivityTimeline({
      session: node.session,
      messages,
      partsByMessage,
      rawStatus: node.rawStatus,
      blocking,
      startedAtFallback: node.startedAt,
    });
  }, [blocking, messages, node, partsByMessage]);

  return {
    entries,
    loadStatus: loadState.status,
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
