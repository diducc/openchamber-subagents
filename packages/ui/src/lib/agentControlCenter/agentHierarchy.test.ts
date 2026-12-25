import { describe, expect, test } from 'bun:test';

import type { Agent, AssistantMessage, Session, ToolPart, UserMessage } from '@/lib/opencode/model';
import type { ProjectEntry } from '@/lib/api/types';
import type { ProviderWithModelList } from '@/stores/config/types';
import type { PendingBlockingRequests } from '@/sync/global-blocking-requests';
import type { GlobalSessionStatusEntry } from '@/sync/global-session-status';
import {
  buildAgentHierarchySnapshot,
  flattenVisibleAgentTree,
  type BuildAgentHierarchyInput,
  type MountedSessionRecords,
} from './agentHierarchy';
import type { AgentFilterOptions, AgentHierarchySnapshot } from './types';
import { selectAgentScope } from './agentScope';

const DEFAULT_TOKENS = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };

const makeSession = (
  overrides: Partial<Session> & { id: string },
): Session => ({
  projectID: 'proj-1',
  directory: '/workspace/alpha',
  title: overrides.id,
  cost: 0,
  tokens: { ...DEFAULT_TOKENS },
  time: { created: 1000, updated: 1000 },
  ...overrides,
});

const makeUserMessage = (
  id: string,
  sessionID: string,
  created: number,
  extra?: Partial<UserMessage>,
): UserMessage => ({
  id,
  sessionID,
  role: 'user',
  time: { created },
  ...extra,
});

const makeAssistantMessage = (
  id: string,
  sessionID: string,
  created: number,
  extra?: Partial<AssistantMessage>,
): AssistantMessage => ({
  id,
  sessionID,
  role: 'assistant',
  time: { created, completed: created + 100 },
  agent: 'build',
  providerID: 'anthropic',
  modelID: 'claude-sonnet-4',
  ...extra,
});

const makeAgent = (name: string, displayName: string): Agent => ({
  id: name,
  name,
  displayName,
  mode: 'subagent',
  hidden: false,
  permissions: [],
  request: { settings: {}, headers: {}, body: {} },
});

const makeProvider = (
  id: string,
  name: string,
  models: ReadonlyArray<{ id: string; modelID?: string; name: string }>,
): ProviderWithModelList => ({
  id,
  name,
  activation: 'enabled',
  package: '@ai-sdk/test',
  models: models.map((model) => ({
    id: model.id,
    modelID: model.modelID ?? model.id,
    providerID: id,
    name: model.name,
    capabilities: { tools: true, input: ['text'], output: ['text'] },
    variants: [],
    time: { released: 1000 },
    cost: [],
    status: 'active',
    enabled: true,
    limit: { context: 200_000, output: 8_192 },
  })),
});

const makeBaseInput = (
  overrides: Partial<BuildAgentHierarchyInput> = {},
): BuildAgentHierarchyInput => ({
  sessions: [],
  resolveSessionDirectory: (session) => session.directory || null,
  statusById: new Map<string, GlobalSessionStatusEntry>(),
  blockingBySession: new Map<string, PendingBlockingRequests>(),
  liveCallsBySession: new Map(),
  timingStartedAt: new Map<string, number>(),
  timingSettledMs: new Map<string, number>(),
  mountedRecordsBySession: new Map<string, MountedSessionRecords>(),
  projects: [],
  providersForDirectory: () => [],
  agentsForDirectory: () => [],
  showArchived: false,
  ...overrides,
});

const makeFilters = (overrides: Partial<AgentFilterOptions> = {}): AgentFilterOptions => ({
  status: 'all',
  projectDirectory: 'all',
  rootSessionId: 'all',
  searchQuery: '',
  showArchived: false,
  subagentsOnly: false,
  ...overrides,
});

const requireNode = (snapshot: AgentHierarchySnapshot, id: string) => {
  const node = snapshot.nodesById.get(id);
  if (!node) throw new Error(`Expected node ${id} in snapshot`);
  return node;
};

describe('buildAgentHierarchySnapshot', () => {
  test('isolates sibling chats and folders, and excludes old results from new execution counters', () => {
    const root = makeSession({ id: 'root', directory: 'C:\\repo\\app', time: { created: 1000, busy: 8000, updated: 8000 } });
    const old = makeSession({ id: 'old', directory: 'c:/Repo/App/', parentID: root.id, outcome: 'succeeded',
      time: { created: 2000, updated: 4000, idle: 4000 } });
    const latest = makeSession({ id: 'latest', directory: 'C:/repo/app', parentID: root.id, outcome: 'succeeded',
      time: { created: 8200, updated: 9000, idle: 9000 } });
    const other = makeSession({ id: 'sibling-chat', directory: 'C:/repo/app' });
    const foreign = makeSession({ id: 'foreign', directory: 'C:/repo/app-worktree', parentID: root.id });
    const all = [old, latest, foreign, other, root, latest];
    const scope = selectAgentScope(all, { mode: 'session', sessionId: latest.id, directory: latest.directory });
    expect(scope.sessions.map((session) => session.id)).toEqual(['root', 'old', 'latest']);
    const snapshot = buildAgentHierarchySnapshot(makeBaseInput({ sessions: scope.sessions, executionStartedAt: scope.startedAt }));
    expect(snapshot.summary).toMatchObject({ total: 3, completed: 1 });
    const newChat = selectAgentScope(all, { mode: 'session', sessionId: other.id, directory: other.directory });
    expect(newChat.sessions.map((session) => session.id)).toEqual([other.id]);
    expect(selectAgentScope(all, { mode: 'workspace', sessionId: other.id, directory: other.directory }).sessions)
      .toEqual([old, latest, other, root]);
    expect(selectAgentScope(all, { mode: 'session', sessionId: null, directory: other.directory }).sessions).toEqual([]);
  });

  test('builds multi-level parent/child/grandchild nesting with depth and descendant rollups', () => {
    const root = makeSession({
      id: 'root-1',
      title: 'Main Task',
      outcome: 'succeeded',
      time: { created: 1000, updated: 4000, idle: 4000 },
    });
    const child = makeSession({
      id: 'child-1',
      parentID: 'root-1',
      title: 'Child Explorer',
      time: { created: 2000, updated: 3000, busy: 2000 },
    });
    const grandchild = makeSession({
      id: 'grandchild-1',
      parentID: 'child-1',
      title: 'Grandchild Verifier',
      time: { created: 2500, updated: 3500, busy: 2500 },
    });

    const statusById = new Map<string, GlobalSessionStatusEntry>([
      ['child-1', { directory: '/workspace/alpha', status: { type: 'busy' } }],
      ['grandchild-1', { directory: '/workspace/alpha', status: { type: 'busy' } }],
    ]);
    const blockingBySession = new Map<string, PendingBlockingRequests>([
      [
        'grandchild-1',
        {
          directory: '/workspace/alpha',
          permissions: [{ id: 'perm-1', sessionID: 'grandchild-1', action: 'bash', resources: ['npm test'] }],
          forms: [],
          pages: [],
        },
      ],
    ]);

    const snapshot = buildAgentHierarchySnapshot(
      makeBaseInput({
        sessions: [grandchild, child, root],
        statusById,
        blockingBySession,
      }),
    );

    expect(snapshot.roots.map((node) => node.id)).toEqual(['root-1']);

    const rootNode = snapshot.nodesById.get('root-1');
    const childNode = snapshot.nodesById.get('child-1');
    const grandchildNode = snapshot.nodesById.get('grandchild-1');

    expect(rootNode?.depth).toBe(0);
    expect(rootNode?.rootId).toBe('root-1');
    expect(rootNode?.parentId).toBeNull();
    expect(rootNode?.childIds).toEqual(['child-1']);
    expect(rootNode?.activeDescendantCount).toBe(1);
    expect(rootNode?.waitingDescendantCount).toBe(1);

    expect(childNode?.depth).toBe(1);
    expect(childNode?.rootId).toBe('root-1');
    expect(childNode?.parentId).toBe('root-1');
    expect(childNode?.parentTitle).toBe('Main Task');
    expect(childNode?.childIds).toEqual(['grandchild-1']);
    expect(childNode?.activeDescendantCount).toBe(0);
    expect(childNode?.waitingDescendantCount).toBe(1);

    expect(grandchildNode?.depth).toBe(2);
    expect(grandchildNode?.rootId).toBe('root-1');
    expect(grandchildNode?.parentId).toBe('child-1');
    expect(grandchildNode?.parentTitle).toBe('Child Explorer');
    expect(grandchildNode?.childIds).toEqual([]);
  });

  test('protects against parent cycles and self-parent references without infinite loops', () => {
    const cycleA = makeSession({ id: 'cycle-a', parentID: 'cycle-b', title: 'Cycle A' });
    const cycleB = makeSession({ id: 'cycle-b', parentID: 'cycle-a', title: 'Cycle B' });
    const selfParent = makeSession({ id: 'self-1', parentID: 'self-1', title: 'Self Parent' });

    const statusById = new Map<string, GlobalSessionStatusEntry>([
      ['cycle-a', { directory: '/workspace/alpha', status: { type: 'busy' } }],
    ]);

    const snapshot = buildAgentHierarchySnapshot(
      makeBaseInput({
        sessions: [cycleA, cycleB, selfParent],
        statusById,
      }),
    );

    expect(snapshot.nodesById.size).toBe(3);
    expect(snapshot.nodesById.get('self-1')?.parentId).toBeNull();
    expect(snapshot.nodesById.get('self-1')?.depth).toBe(0);
    expect(snapshot.nodesById.get('self-1')?.isOrphanSubagent).toBe(false);
    expect(snapshot.nodesById.get('cycle-a')?.depth).toBe(1);
    expect(snapshot.nodesById.get('cycle-b')?.depth).toBe(1);

    const cyclicSnapshot: AgentHierarchySnapshot = {
      ...snapshot,
      roots: [requireNode(snapshot, 'cycle-a')],
    };
    const flattened = flattenVisibleAgentTree(cyclicSnapshot, new Set(['cycle-a', 'cycle-b']), makeFilters());
    expect(flattened.map((item) => item.node.id)).toEqual(['cycle-a', 'cycle-b']);
  });

  test('treats subagents with missing parent sessions as orphan roots at depth 0', () => {
    const orphan = makeSession({
      id: 'orphan-1',
      parentID: 'missing-parent',
      title: 'Orphan Subagent',
      time: { created: 1000, updated: 2000 },
    });

    const snapshot = buildAgentHierarchySnapshot(
      makeBaseInput({
        sessions: [orphan],
      }),
    );

    const node = snapshot.nodesById.get('orphan-1');
    expect(node).toBeDefined();
    expect(node?.isOrphanSubagent).toBe(true);
    expect(node?.depth).toBe(0);
    expect(node?.rootId).toBe('orphan-1');
    expect(node?.isSubagent).toBe(true);
    expect(node?.kind).toBe('subagent');
    expect(snapshot.roots.map((item) => item.id)).toEqual(['orphan-1']);
  });

  test('classifies operator-child and workflow-agent sessions from metadata', () => {
    const main = makeSession({ id: 'main-1', title: 'Main' });
    const operatorChild = makeSession({
      id: 'op-child-1',
      title: 'Operator Worker',
      metadata: { openchamber: { kind: 'operator-child', parentID: 'main-1' } },
    });
    const remoteOperatorChild = makeSession({
      id: 'op-remote-1',
      title: 'Remote Operator Worker',
      metadata: {
        openchamber: {
          kind: 'operator-child',
          remoteOwner: { hub: 'hub-1', hubLabel: 'Server', sessionId: 'remote-parent' },
        },
      },
    });
    const workflowChild = makeSession({
      id: 'wf-child-1',
      title: 'Workflow Step',
      metadata: { openchamber: { kind: 'workflow-agent', parentID: 'main-1' } },
    });
    const workflowRunAgent = makeSession({
      id: 'wf-run-1',
      title: 'Standalone Workflow',
      metadata: { openchamber: { kind: 'workflow-agent', parentKind: 'run' } },
    });

    const snapshot = buildAgentHierarchySnapshot(
      makeBaseInput({
        sessions: [main, operatorChild, remoteOperatorChild, workflowChild, workflowRunAgent],
      }),
    );

    expect(snapshot.nodesById.get('main-1')?.kind).toBe('main');
    expect(snapshot.nodesById.get('main-1')?.isSubagent).toBe(false);
    expect(snapshot.nodesById.get('main-1')?.isOperatorChild).toBe(false);

    const opNode = snapshot.nodesById.get('op-child-1');
    expect(opNode?.kind).toBe('subagent');
    expect(opNode?.isSubagent).toBe(true);
    expect(opNode?.isOperatorChild).toBe(true);
    expect(opNode?.parentId).toBe('main-1');
    expect(opNode?.depth).toBe(1);

    const remoteOpNode = snapshot.nodesById.get('op-remote-1');
    expect(remoteOpNode?.kind).toBe('subagent');
    expect(remoteOpNode?.isSubagent).toBe(true);
    expect(remoteOpNode?.isOperatorChild).toBe(true);
    expect(remoteOpNode?.parentId).toBeNull();
    expect(remoteOpNode?.depth).toBe(0);

    const wfNode = snapshot.nodesById.get('wf-child-1');
    expect(wfNode?.kind).toBe('workflow');
    expect(wfNode?.isSubagent).toBe(true);
    expect(wfNode?.isOperatorChild).toBe(false);
    expect(wfNode?.parentId).toBe('main-1');
    expect(wfNode?.depth).toBe(1);

    const wfRunNode = snapshot.nodesById.get('wf-run-1');
    expect(wfRunNode?.kind).toBe('workflow');
    expect(wfRunNode?.isSubagent).toBe(true);
    expect(wfRunNode?.parentId).toBeNull();
    expect(wfRunNode?.depth).toBe(0);
  });

  test('computes mutually exclusive summary counts across active, waiting, completed, error, and idle', () => {
    const activeSession = makeSession({ id: 's-active' });
    const waitingPermOverBusy = makeSession({ id: 's-wait-perm' });
    const waitingForm = makeSession({ id: 's-wait-form' });
    const waitingRetry = makeSession({ id: 's-wait-retry' });
    const errorOutcome = makeSession({ id: 's-err-outcome', outcome: 'failed' });
    const errorAssistant = makeSession({ id: 's-err-msg' });
    const completedMain = makeSession({ id: 's-done-main', outcome: 'succeeded', time: { created: 1000, updated: 2000, idle: 2000 } });
    const completedSub = makeSession({ id: 's-done-sub', parentID: 's-done-main' });
    const idleMain = makeSession({ id: 's-idle' });

    const statusById = new Map<string, GlobalSessionStatusEntry>([
      ['s-active', { directory: '/workspace/alpha', status: { type: 'busy' } }],
      ['s-wait-perm', { directory: '/workspace/alpha', status: { type: 'busy' } }],
      ['s-wait-retry', { directory: '/workspace/alpha', status: { type: 'retry', attempt: 2, message: 'Rate limited', next: 9000 } }],
    ]);

    const blockingBySession = new Map<string, PendingBlockingRequests>([
      [
        's-wait-perm',
        {
          directory: '/workspace/alpha',
          permissions: [{ id: 'p1', sessionID: 's-wait-perm', action: 'edit', resources: ['src/app.ts'] }],
          forms: [],
          pages: [],
        },
      ],
      [
        's-wait-form',
        {
          directory: '/workspace/alpha',
          permissions: [],
          forms: [{ id: 'f1', sessionID: 's-wait-form', title: 'Confirm migration' }],
          pages: [],
        },
      ],
    ]);

    const mountedRecordsBySession = new Map<string, MountedSessionRecords>([
      [
        's-err-msg',
        {
          messages: [
            makeAssistantMessage('m-err', 's-err-msg', 1500, {
              error: { type: 'APIError', message: 'Upstream 502' },
            }),
          ],
          partsByMessage: {},
        },
      ],
    ]);

    const snapshot = buildAgentHierarchySnapshot(
      makeBaseInput({
        sessions: [
          activeSession,
          waitingPermOverBusy,
          waitingForm,
          waitingRetry,
          errorOutcome,
          errorAssistant,
          completedMain,
          completedSub,
          idleMain,
        ],
        statusById,
        blockingBySession,
        mountedRecordsBySession,
      }),
    );

    expect(snapshot.nodesById.get('s-active')?.status).toBe('active');
    expect(snapshot.nodesById.get('s-wait-perm')?.status).toBe('waiting');
    expect(snapshot.nodesById.get('s-wait-perm')?.waitingReason).toEqual({
      kind: 'permission',
      label: 'edit',
      detail: 'src/app.ts',
      count: 1,
    });
    expect(snapshot.nodesById.get('s-wait-form')?.status).toBe('waiting');
    expect(snapshot.nodesById.get('s-wait-form')?.waitingReason).toEqual({
      kind: 'form',
      label: 'Confirm migration',
      detail: null,
      count: 1,
    });
    expect(snapshot.nodesById.get('s-wait-retry')?.status).toBe('waiting');
    expect(snapshot.nodesById.get('s-wait-retry')?.waitingReason).toEqual({
      kind: 'retry',
      label: 'Rate limited',
      detail: null,
      attempt: 2,
      nextAt: 9000,
    });
    expect(snapshot.nodesById.get('s-err-outcome')?.status).toBe('error');
    expect(snapshot.nodesById.get('s-err-outcome')?.errorMessage).toBe('failed');
    expect(snapshot.nodesById.get('s-err-msg')?.status).toBe('error');
    expect(snapshot.nodesById.get('s-err-msg')?.errorMessage).toBe('Upstream 502');
    expect(snapshot.nodesById.get('s-done-main')?.status).toBe('completed');
    expect(snapshot.nodesById.get('s-done-sub')?.status).toBe('idle');
    expect(snapshot.nodesById.get('s-idle')?.status).toBe('idle');

    expect(snapshot.summary).toEqual({
      total: 9,
      active: 1,
      waiting: 3,
      completed: 1,
      error: 2,
      idle: 2,
    });
  });

  test('resolves agent, model, provider, task, currentOperation, timing, and tokens without inventing missing values', () => {
    const projects: ProjectEntry[] = [
      { id: 'proj-a', path: '/workspace/alpha', label: 'Alpha Repo' },
    ];
    const providers = [
      makeProvider('anthropic', 'Anthropic', [{ id: 'claude-sonnet-4', name: 'Claude Sonnet 4' }]),
    ];
    const agents = [
      makeAgent('researcher', 'Code Researcher'),
    ];

    const parent = makeSession({
      id: 'parent-1',
      directory: '/workspace/alpha',
      title: 'Parent Session',
      agent: 'researcher',
      model: { providerID: 'anthropic', id: 'claude-sonnet-4' },
      tokens: { input: 100, output: 50, reasoning: 25, cache: { read: 10, write: 5 } },
      cost: 0.42,
      time: { created: 1000, updated: 5000, busy: 2000, idle: 4500 },
      outcome: 'succeeded',
    });

    const childWithFallbackTokens = makeSession({
      id: 'child-msg',
      parentID: 'parent-1',
      directory: '/workspace/alpha',
      title: 'Child Title Fallback',
      time: { created: 2000, updated: 4000 },
    });

    const activeChild = makeSession({
      id: 'child-active',
      parentID: 'parent-1',
      directory: '/workspace/alpha',
      title: '',
      time: { created: 3000, updated: 3200, busy: 3100 },
    });

    const bareIdle = makeSession({
      id: 'bare-idle',
      directory: '/workspace/unmatched',
      title: '',
      time: { created: 5000, updated: 5000 },
    });

    const spawnToolPart: ToolPart = {
      id: 'part-spawn',
      sessionID: 'parent-1',
      messageID: 'p-msg-1',
      type: 'tool',
      callID: 'call-spawn',
      tool: 'subagent',
      state: {
        status: 'completed',
        input: { prompt: 'Inspect token accounting in hierarchy' },
        output: 'done',
        metadata: { sessionID: 'child-msg' },
        time: { start: 2100, end: 3900 },
      },
    };

    const runningEditPart: ToolPart = {
      id: 'part-edit',
      sessionID: 'child-active',
      messageID: 'c-active-msg',
      type: 'tool',
      callID: 'call-edit',
      tool: 'edit',
      state: {
        status: 'running',
        input: { filePath: 'src/lib/agentControlCenter/agentHierarchy.ts' },
        time: { start: 3150 },
      },
    };

    const mountedRecordsBySession = new Map<string, MountedSessionRecords>([
      [
        'parent-1',
        {
          messages: [makeAssistantMessage('p-msg-1', 'parent-1', 2050)],
          partsByMessage: { 'p-msg-1': [spawnToolPart] },
        },
      ],
      [
        'child-msg',
        {
          messages: [
            makeAssistantMessage('c-msg-1', 'child-msg', 2200, {
              agent: 'researcher',
              providerID: 'anthropic',
              modelID: 'claude-sonnet-4',
              tokens: { input: 20, output: 15, reasoning: 5, cache: { read: 2, write: 1 } },
              cost: 0.05,
            }),
            makeAssistantMessage('c-msg-2', 'child-msg', 2600, {
              agent: 'researcher',
              providerID: 'anthropic',
              modelID: 'claude-sonnet-4',
              tokens: { input: 10, output: 5, reasoning: 0, cache: { read: 3, write: 2 } },
              cost: 0.03,
            }),
          ],
          partsByMessage: {},
        },
      ],
      [
        'child-active',
        {
          messages: [
            makeAssistantMessage('c-active-msg', 'child-active', 3120, {
              time: { created: 3120 },
            }),
          ],
          partsByMessage: { 'c-active-msg': [runningEditPart] },
        },
      ],
    ]);

    const statusById = new Map<string, GlobalSessionStatusEntry>([
      ['child-active', { directory: '/workspace/alpha', status: { type: 'busy' } }],
    ]);

    const snapshot = buildAgentHierarchySnapshot(
      makeBaseInput({
        sessions: [parent, childWithFallbackTokens, activeChild, bareIdle],
        projects,
        providersForDirectory: (dir) => (dir === '/workspace/alpha' ? providers : []),
        agentsForDirectory: (dir) => (dir === '/workspace/alpha' ? agents : []),
        mountedRecordsBySession,
        statusById,
        timingStartedAt: new Map([['child-active', 3050]]),
        timingSettledMs: new Map([['child-msg', 1800]]),
      }),
    );

    const parentNode = requireNode(snapshot, 'parent-1');
    expect(parentNode.agentId).toBe('researcher');
    expect(parentNode.agentName).toBe('Code Researcher');
    expect(parentNode.providerId).toBe('anthropic');
    expect(parentNode.providerName).toBe('Anthropic');
    expect(parentNode.modelId).toBe('claude-sonnet-4');
    expect(parentNode.modelName).toBe('Claude Sonnet 4');
    expect(parentNode.projectLabel).toBe('Alpha Repo');
    expect(parentNode.assignedTask).toBe('Parent Session');
    expect(parentNode.currentOperation).toBeNull();
    expect(parentNode.startedAt).toBe(2000);
    expect(parentNode.finishedAt).toBe(4500);
    expect(parentNode.elapsedMs).toBe(2500);
    expect(parentNode.tokens).toEqual({
      input: 100,
      output: 50,
      reasoning: 25,
      cacheRead: 10,
      cacheWrite: 5,
      ownTotal: 175,
      allTotal: 190,
      cost: 0.42,
      source: 'session',
    });

    const childMsgNode = requireNode(snapshot, 'child-msg');
    expect(childMsgNode.assignedTask).toBe('Inspect token accounting in hierarchy');
    expect(childMsgNode.elapsedMs).toBe(1800);
    expect(childMsgNode.tokens).toEqual({
      input: 30,
      output: 20,
      reasoning: 5,
      cacheRead: 5,
      cacheWrite: 3,
      ownTotal: 55,
      allTotal: 63,
      cost: 0.08,
      source: 'messages',
    });

    const activeChildNode = requireNode(snapshot, 'child-active');
    expect(activeChildNode.startedAt).toBe(3050);
    expect(activeChildNode.finishedAt).toBeNull();
    expect(activeChildNode.elapsedMs).toBeNull();
    expect(activeChildNode.currentOperation).toEqual({
      kind: 'tool',
      label: 'Edit File',
      detail: 'agentHierarchy.ts',
      toolName: 'Edit File',
    });

    const bareIdleNode = requireNode(snapshot, 'bare-idle');
    expect(bareIdleNode.agentId).toBeNull();
    expect(bareIdleNode.agentName).toBe('bare-idle');
    expect(bareIdleNode.modelId).toBeNull();
    expect(bareIdleNode.modelName).toBeNull();
    expect(bareIdleNode.providerId).toBeNull();
    expect(bareIdleNode.providerName).toBeNull();
    expect(bareIdleNode.assignedTask).toBeNull();
    expect(bareIdleNode.currentOperation).toBeNull();
    expect(bareIdleNode.errorMessage).toBeNull();
    expect(bareIdleNode.elapsedMs).toBeNull();
    expect(bareIdleNode.tokens).toBeNull();
  });

  test('uses user message for assignedTask fallback and clears prior assistant error on new user turn', () => {
    const recoveredSession = makeSession({
      id: 's-recovered',
      title: '',
      time: { created: 1000, updated: 3000 },
    });

    const snapshot = buildAgentHierarchySnapshot(
      makeBaseInput({
        sessions: [recoveredSession],
        mountedRecordsBySession: new Map<string, MountedSessionRecords>([
          [
            's-recovered',
            {
              messages: [
                makeAssistantMessage('m-old-err', 's-recovered', 1200, {
                  time: { created: 1200 },
                  error: { type: 'NetworkError', message: 'Timed out' },
                }),
                makeUserMessage('m-retry-user', 's-recovered', 2000),
              ],
              partsByMessage: {
                'm-retry-user': [
                  {
                    id: 'p-retry-text',
                    sessionID: 's-recovered',
                    messageID: 'm-retry-user',
                    type: 'text',
                    text: 'Retry the build step',
                  },
                ],
              },
            },
          ],
        ]),
      }),
    );

    const node = requireNode(snapshot, 's-recovered');
    expect(node.errorMessage).toBeNull();
    expect(node.status).toBe('idle');
    expect(node.assignedTask).toBe('Retry the build step');
  });

  test('resolves background shell, image, and thinking fallbacks for active sessions', () => {
    const shellActive = makeSession({ id: 's-shell', time: { created: 1000, updated: 1000, busy: 1000 } });
    const imageActive = makeSession({ id: 's-image', time: { created: 1000, updated: 1000, busy: 1000 } });
    const thinkingActive = makeSession({ id: 's-think', time: { created: 1000, updated: 1000, busy: 1000 } });

    const statusById = new Map<string, GlobalSessionStatusEntry>([
      ['s-shell', { directory: '/workspace/alpha', status: { type: 'busy' } }],
      ['s-image', { directory: '/workspace/alpha', status: { type: 'busy' } }],
      ['s-think', { directory: '/workspace/alpha', status: { type: 'busy' } }],
    ]);

    const snapshot = buildAgentHierarchySnapshot(
      makeBaseInput({
        sessions: [shellActive, imageActive, thinkingActive],
        statusById,
        backgroundShellCountBySession: new Map([['s-shell', 2]]),
        backgroundImageCountBySession: new Map([['s-image', 1]]),
      }),
    );

    expect(snapshot.nodesById.get('s-shell')?.currentOperation).toEqual({
      kind: 'shell',
      label: 'shell',
      detail: null,
      count: 2,
    });
    expect(snapshot.nodesById.get('s-image')?.currentOperation).toEqual({
      kind: 'image',
      label: 'image',
      detail: null,
      count: 1,
    });
    expect(snapshot.nodesById.get('s-think')?.currentOperation).toEqual({
      kind: 'thinking',
      label: 'thinking',
      detail: null,
    });
  });

  test('respects showArchived and turns children of archived parents into orphans when hidden', () => {
    const archivedParent = makeSession({
      id: 'archived-parent',
      title: 'Archived Parent',
      time: { created: 1000, updated: 2000, archived: 2500 },
    });
    const liveChild = makeSession({
      id: 'live-child',
      parentID: 'archived-parent',
      title: 'Live Child',
      time: { created: 1500, updated: 3000 },
    });

    const hiddenSnapshot = buildAgentHierarchySnapshot(
      makeBaseInput({
        sessions: [archivedParent, liveChild],
        showArchived: false,
      }),
    );
    expect(hiddenSnapshot.nodesById.has('archived-parent')).toBe(false);
    expect(hiddenSnapshot.nodesById.get('live-child')?.isOrphanSubagent).toBe(true);
    expect(hiddenSnapshot.nodesById.get('live-child')?.depth).toBe(0);

    const shownSnapshot = buildAgentHierarchySnapshot(
      makeBaseInput({
        sessions: [archivedParent, liveChild],
        showArchived: true,
      }),
    );
    expect(shownSnapshot.nodesById.get('archived-parent')?.isArchived).toBe(true);
    expect(shownSnapshot.nodesById.get('live-child')?.isOrphanSubagent).toBe(false);
    expect(shownSnapshot.nodesById.get('live-child')?.depth).toBe(1);
  });
});

describe('flattenVisibleAgentTree', () => {
  const buildTreeFixture = (): AgentHierarchySnapshot => {
    const rootA = makeSession({
      id: 'root-a',
      directory: '/workspace/alpha',
      title: 'Alpha Coordinator',
      outcome: 'succeeded',
      time: { created: 1000, updated: 5000, idle: 5000 },
    });
    const childA1 = makeSession({
      id: 'child-a1',
      parentID: 'root-a',
      directory: '/workspace/alpha',
      title: 'Research Worker',
      agent: 'research',
      time: { created: 1500, updated: 4500 },
    });
    const grandchildA1 = makeSession({
      id: 'grand-a1',
      parentID: 'child-a1',
      directory: '/workspace/alpha',
      title: 'Deep Inspector',
      agent: 'inspector',
      model: { providerID: 'openai', id: 'gpt-5' },
      time: { created: 2000, updated: 4800, busy: 2000 },
    });
    const rootB = makeSession({
      id: 'root-b',
      directory: '/workspace/beta',
      title: 'Beta Session',
      outcome: 'failed',
      time: { created: 1000, updated: 3000 },
    });

    const statusById = new Map<string, GlobalSessionStatusEntry>([
      ['grand-a1', { directory: '/workspace/alpha', status: { type: 'busy' } }],
    ]);

    return buildAgentHierarchySnapshot(
      makeBaseInput({
        sessions: [rootA, childA1, grandchildA1, rootB],
        statusById,
      }),
    );
  };

  test('respects expand and collapse state with ancestorIds', () => {
    const snapshot = buildTreeFixture();

    const collapsed = flattenVisibleAgentTree(snapshot, new Set(), makeFilters());
    expect(collapsed.map((item) => item.node.id)).toEqual(['root-a', 'root-b']);
    expect(collapsed[0]?.hasChildren).toBe(true);
    expect(collapsed[0]?.isExpanded).toBe(false);
    expect(collapsed[1]?.hasChildren).toBe(false);

    const expandedOne = flattenVisibleAgentTree(snapshot, new Set(['root-a']), makeFilters());
    expect(expandedOne.map((item) => [item.node.id, item.depth])).toEqual([
      ['root-a', 0],
      ['child-a1', 1],
      ['root-b', 0],
    ]);
    expect(expandedOne[1]?.ancestorIds).toEqual(['root-a']);
    expect(expandedOne[1]?.hasChildren).toBe(true);
    expect(expandedOne[1]?.isExpanded).toBe(false);

    const expandedAll = flattenVisibleAgentTree(snapshot, new Set(['root-a', 'child-a1']), makeFilters());
    expect(expandedAll.map((item) => [item.node.id, item.depth])).toEqual([
      ['root-a', 0],
      ['child-a1', 1],
      ['grand-a1', 2],
      ['root-b', 0],
    ]);
    expect(expandedAll[2]?.ancestorIds).toEqual(['root-a', 'child-a1']);
  });

  test('auto-expands ancestors when searchQuery matches a descendant', () => {
    const snapshot = buildTreeFixture();

    const matched = flattenVisibleAgentTree(
      snapshot,
      new Set(),
      makeFilters({ searchQuery: 'gpt-5' }),
    );

    expect(matched.map((item) => item.node.id)).toEqual(['root-a', 'child-a1', 'grand-a1']);
    expect(matched[0]?.matchesFilter).toBe(false);
    expect(matched[0]?.matchedViaDescendant).toBe(true);
    expect(matched[0]?.isExpanded).toBe(true);

    expect(matched[1]?.matchesFilter).toBe(false);
    expect(matched[1]?.matchedViaDescendant).toBe(true);
    expect(matched[1]?.isExpanded).toBe(true);

    expect(matched[2]?.matchesFilter).toBe(true);
    expect(matched[2]?.matchedViaDescendant).toBe(false);
  });

  test('filters by status, projectDirectory, rootSessionId, and subagentsOnly', () => {
    const snapshot = buildTreeFixture();

    const errorOnly = flattenVisibleAgentTree(
      snapshot,
      new Set(),
      makeFilters({ status: 'error' }),
    );
    expect(errorOnly.map((item) => item.node.id)).toEqual(['root-b']);

    const betaProject = flattenVisibleAgentTree(
      snapshot,
      new Set(),
      makeFilters({ projectDirectory: '/workspace/beta/' }),
    );
    expect(betaProject.map((item) => item.node.id)).toEqual(['root-b']);

    const rootAOnly = flattenVisibleAgentTree(
      snapshot,
      new Set(['root-a']),
      makeFilters({ rootSessionId: 'root-a' }),
    );
    expect(rootAOnly.map((item) => item.node.id)).toEqual(['root-a', 'child-a1']);

    const subagentsOnly = flattenVisibleAgentTree(
      snapshot,
      new Set(),
      makeFilters({ subagentsOnly: true }),
    );
    expect(subagentsOnly.map((item) => item.node.id)).toEqual(['root-a', 'child-a1']);
    expect(subagentsOnly[0]?.matchesFilter).toBe(false);
    expect(subagentsOnly[0]?.matchedViaDescendant).toBe(true);
    expect(subagentsOnly[0]?.isExpanded).toBe(true);
    expect(subagentsOnly[1]?.matchesFilter).toBe(true);
    expect(subagentsOnly[1]?.isExpanded).toBe(false);

    const subagentsExpanded = flattenVisibleAgentTree(
      snapshot,
      new Set(['child-a1']),
      makeFilters({ subagentsOnly: true }),
    );
    expect(subagentsExpanded.map((item) => item.node.id)).toEqual(['root-a', 'child-a1', 'grand-a1']);
    expect(subagentsExpanded[2]?.matchesFilter).toBe(true);
  });
});
