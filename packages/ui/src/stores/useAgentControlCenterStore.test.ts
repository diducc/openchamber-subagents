import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { useSessionUIStore } from '@/sync/session-ui-store';
import { useAgentControlCenterStore } from './useAgentControlCenterStore';

const store = () => useAgentControlCenterStore.getState();

const resetStoreState = (runtimeKey = 'runtime-alpha') => {
  useAgentControlCenterStore.setState({
    isOpen: false,
    selectedSessionId: null,
    selectedSessionDirectory: null,
    activeTab: 'chat',
    expandedIds: [],
    filters: {
      status: 'all',
      projectDirectory: 'all',
      rootSessionId: 'all',
      searchQuery: '',
      showArchived: false,
      subagentsOnly: false,
    },
    sidebarWidth: 280,
    activeRuntimeKey: runtimeKey,
    runtimeSnapshots: {},
  });
};

describe('useAgentControlCenterStore', () => {
  beforeEach(() => {
    resetStoreState();
  });

  afterEach(() => {
    resetStoreState();
    useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null });
  });

  test('opens, closes, and toggles control center while preserving or clearing options', () => {
    expect(store().isOpen).toBe(false);

    store().openControlCenter({ sessionId: 'sub-1', directory: '/repo/a', tab: 'activity' });
    expect(store().isOpen).toBe(true);
    expect(store().selectedSessionId).toBe('sub-1');
    expect(store().selectedSessionDirectory).toBe('/repo/a');
    expect(store().activeTab).toBe('activity');

    store().closeControlCenter();
    expect(store().isOpen).toBe(false);
    expect(store().selectedSessionId).toBe('sub-1');
    expect(store().activeTab).toBe('activity');

    store().toggleControlCenter();
    expect(store().isOpen).toBe(true);

    store().toggleControlCenter();
    expect(store().isOpen).toBe(false);

    store().openControlCenter({ sessionId: null });
    expect(store().isOpen).toBe(true);
    expect(store().selectedSessionId).toBeNull();
    expect(store().selectedSessionDirectory).toBeNull();
  });

  test('selectAgent and setActiveTab manage selection directory cleanly', () => {
    store().selectAgent('agent-1', '/repo/one');
    expect(store().selectedSessionId).toBe('agent-1');
    expect(store().selectedSessionDirectory).toBe('/repo/one');

    store().selectAgent('agent-1');
    expect(store().selectedSessionDirectory).toBe('/repo/one');

    store().selectAgent('agent-2');
    expect(store().selectedSessionId).toBe('agent-2');
    expect(store().selectedSessionDirectory).toBeNull();

    store().selectAgent(null);
    expect(store().selectedSessionId).toBeNull();

    store().setActiveTab('details');
    expect(store().activeTab).toBe('details');
    store().setActiveTab('chat');
    expect(store().activeTab).toBe('chat');
  });

  test('toggles, expands, deduplicates, bounds, and collapses expandedIds', () => {
    store().toggleExpanded('root-1');
    expect(store().expandedIds).toEqual(['root-1']);

    store().toggleExpanded('root-1');
    expect(store().expandedIds).toEqual([]);

    const beforeEmpty = store().expandedIds;
    store().expandIds([]);
    expect(store().expandedIds).toBe(beforeEmpty);

    store().expandIds(['a', '', 'b', 'a']);
    expect(store().expandedIds).toEqual(['a', 'b']);

    const beforeSame = store().expandedIds;
    store().expandIds(['a', 'b']);
    expect(store().expandedIds).toBe(beforeSame);

    const manyIds = Array.from({ length: 550 }, (_, index) => `id-${index}`);
    store().expandIds(manyIds);
    expect(store().expandedIds).toHaveLength(500);

    store().collapseAll();
    expect(store().expandedIds).toEqual([]);
  });

  test('updates filters and resets rootSessionFilter when projectFilter changes', () => {
    store().setStatusFilter('waiting');
    store().setRootSessionFilter('root-42');
    store().setSearchQuery('planner');
    store().setShowArchived(true);
    store().setSubagentsOnly(true);

    expect(store().filters).toEqual({
      status: 'waiting',
      projectDirectory: 'all',
      rootSessionId: 'root-42',
      searchQuery: 'planner',
      showArchived: true,
      subagentsOnly: true,
    });

    store().setProjectFilter('/repo/project-x');
    expect(store().filters.projectDirectory).toBe('/repo/project-x');
    expect(store().filters.rootSessionId).toBe('all');

    store().resetFilters();
    expect(store().filters).toEqual({
      status: 'all',
      projectDirectory: 'all',
      rootSessionId: 'all',
      searchQuery: '',
      showArchived: false,
      subagentsOnly: false,
    });
  });

  test('clamps and normalizes sidebarWidth within 200..440', () => {
    store().setSidebarWidth(120);
    expect(store().sidebarWidth).toBe(200);

    store().setSidebarWidth(600);
    expect(store().sidebarWidth).toBe(440);

    store().setSidebarWidth(312.6);
    expect(store().sidebarWidth).toBe(313);

    store().setSidebarWidth(Number.NaN);
    expect(store().sidebarWidth).toBe(280);

    store().setSidebarWidth(Number.POSITIVE_INFINITY);
    expect(store().sidebarWidth).toBe(280);
  });

  test('snapshots and restores per-runtime state across runtime switches without cross-runtime leakage', () => {
    store().selectAgent('alpha-session', '/alpha/dir');
    store().setActiveTab('activity');
    store().expandIds(['alpha-root']);
    store().setStatusFilter('error');
    store().setSearchQuery('alpha-query');

    const beforeNoOp = store().runtimeSnapshots;
    store().resetForRuntimeSwitch('runtime-alpha');
    expect(store().runtimeSnapshots).toBe(beforeNoOp);
    store().resetForRuntimeSwitch('');
    expect(store().activeRuntimeKey).toBe('runtime-alpha');

    store().resetForRuntimeSwitch('runtime-beta');
    expect(store().activeRuntimeKey).toBe('runtime-beta');
    expect(store().selectedSessionId).toBeNull();
    expect(store().selectedSessionDirectory).toBeNull();
    expect(store().activeTab).toBe('chat');
    expect(store().expandedIds).toEqual([]);
    expect(store().filters.status).toBe('all');
    expect(store().filters.searchQuery).toBe('');

    store().selectAgent('beta-session', '/beta/dir');
    store().setActiveTab('details');
    store().expandIds(['beta-root']);
    store().setProjectFilter('/beta/dir');

    store().resetForRuntimeSwitch('runtime-alpha');
    expect(store().activeRuntimeKey).toBe('runtime-alpha');
    expect(store().selectedSessionId).toBe('alpha-session');
    expect(store().selectedSessionDirectory).toBe('/alpha/dir');
    expect(store().activeTab).toBe('activity');
    expect(store().expandedIds).toEqual(['alpha-root']);
    expect(store().filters.status).toBe('error');
    expect(store().filters.searchQuery).toBe('alpha-query');

    store().resetForRuntimeSwitch('runtime-beta');
    expect(store().selectedSessionId).toBe('beta-session');
    expect(store().selectedSessionDirectory).toBe('/beta/dir');
    expect(store().activeTab).toBe('details');
    expect(store().expandedIds).toEqual(['beta-root']);
    expect(store().filters.projectDirectory).toBe('/beta/dir');

    for (let index = 0; index < 12; index += 1) {
      store().resetForRuntimeSwitch(`runtime-extra-${index}`);
    }
    expect(Object.keys(store().runtimeSnapshots).length).toBeLessThanOrEqual(8);
  });

  test('never mutates useSessionUIStore.currentSessionId across control center actions', () => {
    useSessionUIStore.setState({
      currentSessionId: 'main-chat-1',
      currentSessionDirectory: '/workspace/main',
    });

    store().openControlCenter({ sessionId: 'subagent-9', directory: '/workspace/sub', tab: 'activity' });
    store().selectAgent('subagent-10', '/workspace/other');
    store().setActiveTab('details');
    store().toggleExpanded('subagent-9');
    store().setProjectFilter('/workspace/other');
    store().resetForRuntimeSwitch('runtime-isolated');
    store().closeControlCenter();

    expect(useSessionUIStore.getState().currentSessionId).toBe('main-chat-1');
    expect(useSessionUIStore.getState().currentSessionDirectory).toBe('/workspace/main');
  });
});
