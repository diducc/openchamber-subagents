import { create } from 'zustand';
import { devtools, persist } from 'zustand/middleware';
import { getRuntimeKey } from '@/lib/runtime-switch';
import type { AgentScopeMode } from '@/lib/agentControlCenter/agentScope';
import type {
  AgentControlTab,
  AgentFilterOptions,
  AgentStatusFilter,
} from '@/lib/agentControlCenter/types';
import { createDeferredSafeJSONStorage } from './utils/safeStorage';

const DEFAULT_SIDEBAR_WIDTH = 280;
const MIN_SIDEBAR_WIDTH = 200;
const MAX_SIDEBAR_WIDTH = 440;
const MAX_EXPANDED_IDS = 500;
const MAX_RUNTIME_SNAPSHOTS = 8;

const DEFAULT_FILTERS: AgentFilterOptions = {
  status: 'all',
  projectDirectory: 'all',
  rootSessionId: 'all',
  searchQuery: '',
  showArchived: false,
  subagentsOnly: false,
};

type RuntimeControlCenterSnapshot = {
  selectedSessionId: string | null;
  selectedSessionDirectory: string | null;
  activeTab: AgentControlTab;
  expandedIds: string[];
  filters: AgentFilterOptions;
  updatedAt: number;
};

export type AgentReviewStatus = 'approved' | 'needs-changes';

type AgentControlCenterState = {
  isOpen: boolean;
  isFullscreen: boolean;
  scopeMode: AgentScopeMode;
  hostTarget: { sessionId: string | null; directory: string | null } | null | undefined;
  selectedSessionId: string | null;
  selectedSessionDirectory: string | null;
  activeTab: AgentControlTab;
  expandedIds: string[];
  filters: AgentFilterOptions;
  sidebarWidth: number;
  activeRuntimeKey: string;
  runtimeSnapshots: Record<string, RuntimeControlCenterSnapshot>;
  reviewStatuses: Record<string, AgentReviewStatus>;
};

type OpenControlCenterOptions = {
  sessionId?: string | null;
  directory?: string | null;
  tab?: AgentControlTab;
};

type AgentControlCenterActions = {
  openControlCenter: (options?: OpenControlCenterOptions) => void;
  closeControlCenter: () => void;
  toggleControlCenter: () => void;
  toggleFullscreen: () => void;
  selectAgent: (sessionId: string | null, directory?: string | null) => void;
  setActiveTab: (tab: AgentControlTab) => void;
  setScopeMode: (mode: AgentScopeMode) => void;
  setHostTarget: (target: AgentControlCenterState['hostTarget']) => void;
  toggleExpanded: (sessionId: string) => void;
  expandIds: (sessionIds: readonly string[]) => void;
  collapseAll: () => void;
  setStatusFilter: (status: AgentStatusFilter) => void;
  setProjectFilter: (directory: string | 'all') => void;
  setRootSessionFilter: (rootSessionId: string | 'all') => void;
  setSearchQuery: (query: string) => void;
  setShowArchived: (show: boolean) => void;
  setSubagentsOnly: (only: boolean) => void;
  resetFilters: () => void;
  setSidebarWidth: (width: number) => void;
  setReviewStatus: (changeId: string, status: AgentReviewStatus | null) => void;
  resetForRuntimeSwitch: (runtimeKey: string) => void;
};

type AgentControlCenterStore = AgentControlCenterState & AgentControlCenterActions;

const clampSidebarWidth = (width: number): number => {
  if (!Number.isFinite(width)) return DEFAULT_SIDEBAR_WIDTH;
  return Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, Math.round(width)));
};

const uniqueBoundedIds = (ids: readonly string[]): string[] => {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
    if (result.length >= MAX_EXPANDED_IDS) break;
  }
  return result;
};

const pruneSnapshots = (
  snapshots: Record<string, RuntimeControlCenterSnapshot>,
): Record<string, RuntimeControlCenterSnapshot> => {
  const entries = Object.entries(snapshots)
    .sort(([, left], [, right]) => right.updatedAt - left.updatedAt)
    .slice(0, MAX_RUNTIME_SNAPSHOTS);
  return Object.fromEntries(entries);
};

export const useAgentControlCenterStore = create<AgentControlCenterStore>()(
  devtools(
    persist(
      (set) => ({
        isOpen: false,
        isFullscreen: false,
        scopeMode: 'session',
        hostTarget: undefined,
        selectedSessionId: null,
        selectedSessionDirectory: null,
        activeTab: 'chat',
        expandedIds: [],
        filters: { ...DEFAULT_FILTERS },
        sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
        activeRuntimeKey: getRuntimeKey(),
        runtimeSnapshots: {},
        reviewStatuses: {},

        openControlCenter: (options) =>
          set((state) => ({
            isOpen: true,
            isFullscreen: state.isOpen && state.isFullscreen,
            selectedSessionId: options?.sessionId !== undefined ? options.sessionId : state.selectedSessionId,
            selectedSessionDirectory: options?.directory !== undefined
              ? (options.directory ?? null)
              : options?.sessionId !== undefined && options.sessionId === null
                ? null
                : state.selectedSessionDirectory,
            activeTab: options?.tab ?? state.activeTab,
          })),

        closeControlCenter: () => set({ isOpen: false, isFullscreen: false }),

        toggleControlCenter: () => set((state) => ({ isOpen: !state.isOpen, isFullscreen: false })),

        toggleFullscreen: () => set((state) => ({ isFullscreen: state.isOpen && !state.isFullscreen })),

        selectAgent: (sessionId, directory) =>
          set((state) => ({
            selectedSessionId: sessionId,
            selectedSessionDirectory: directory !== undefined
              ? directory
              : sessionId === state.selectedSessionId
                ? state.selectedSessionDirectory
                : null,
          })),

        setActiveTab: (activeTab) => set({ activeTab }),
        setScopeMode: (scopeMode) => set((state) => ({
          scopeMode,
          selectedSessionId: null,
          selectedSessionDirectory: null,
          filters: { ...state.filters, projectDirectory: 'all', rootSessionId: 'all' },
        })),
        setHostTarget: (hostTarget) => set({ hostTarget }),

        toggleExpanded: (sessionId) =>
          set((state) => {
            const exists = state.expandedIds.includes(sessionId);
            const nextIds = exists
              ? state.expandedIds.filter((id) => id !== sessionId)
              : uniqueBoundedIds([...state.expandedIds, sessionId]);
            return { expandedIds: nextIds };
          }),

        expandIds: (sessionIds) =>
          set((state) => {
            if (sessionIds.length === 0) return state;
            const current = new Set(state.expandedIds);
            if (sessionIds.every((id) => current.has(id))) return state;
            return { expandedIds: uniqueBoundedIds([...state.expandedIds, ...sessionIds]) };
          }),

        collapseAll: () => set({ expandedIds: [] }),

        setStatusFilter: (status) =>
          set((state) => ({ filters: { ...state.filters, status } })),

        setProjectFilter: (projectDirectory) =>
          set((state) => ({
            filters: {
              ...state.filters,
              projectDirectory,
              rootSessionId: 'all',
            },
          })),

        setRootSessionFilter: (rootSessionId) =>
          set((state) => ({ filters: { ...state.filters, rootSessionId } })),

        setSearchQuery: (searchQuery) =>
          set((state) => ({ filters: { ...state.filters, searchQuery } })),

        setShowArchived: (showArchived) =>
          set((state) => ({ filters: { ...state.filters, showArchived } })),

        setSubagentsOnly: (subagentsOnly) =>
          set((state) => ({ filters: { ...state.filters, subagentsOnly } })),

        resetFilters: () => set({ filters: { ...DEFAULT_FILTERS } }),

        setSidebarWidth: (width) => set({ sidebarWidth: clampSidebarWidth(width) }),

        setReviewStatus: (changeId, status) =>
          set((state) => {
            if (!changeId) return state;
            const next = { ...state.reviewStatuses };
            if (status === null) {
              delete next[changeId];
            } else {
              next[changeId] = status;
            }
            return { reviewStatuses: next };
          }),

        resetForRuntimeSwitch: (runtimeKey) =>
          set((state) => {
            if (!runtimeKey || runtimeKey === state.activeRuntimeKey) return state;
            const nextSnapshots = pruneSnapshots({
              ...state.runtimeSnapshots,
              [state.activeRuntimeKey]: {
                selectedSessionId: state.selectedSessionId,
                selectedSessionDirectory: state.selectedSessionDirectory,
                activeTab: state.activeTab,
                expandedIds: state.expandedIds,
                filters: state.filters,
                updatedAt: Date.now(),
              },
            });
            const restored = nextSnapshots[runtimeKey];
            return {
              activeRuntimeKey: runtimeKey,
              scopeMode: 'session',
              hostTarget: null,
              runtimeSnapshots: nextSnapshots,
              selectedSessionId: restored?.selectedSessionId ?? null,
              selectedSessionDirectory: restored?.selectedSessionDirectory ?? null,
              activeTab: restored?.activeTab ?? 'chat',
              expandedIds: restored?.expandedIds ?? [],
              filters: restored?.filters ? { ...DEFAULT_FILTERS, ...restored.filters } : { ...DEFAULT_FILTERS },
            };
          }),
      }),
      {
        name: 'oc.agent-control-center.v1',
        storage: createDeferredSafeJSONStorage(),
        partialize: (state) => ({
          selectedSessionId: state.selectedSessionId,
          selectedSessionDirectory: state.selectedSessionDirectory,
          activeTab: state.activeTab,
          expandedIds: state.expandedIds,
          filters: state.filters,
          sidebarWidth: state.sidebarWidth,
          activeRuntimeKey: state.activeRuntimeKey,
          runtimeSnapshots: state.runtimeSnapshots,
        }),
      },
    ),
    { name: 'agent-control-center-store' },
  ),
);
