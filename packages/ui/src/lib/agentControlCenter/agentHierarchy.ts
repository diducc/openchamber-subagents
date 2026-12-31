import { z } from 'zod';
import type { Agent, Message, Part, Session, SessionStatus, TokenUsageInfo } from '@/lib/opencode/model';
import { getLastConversationMessage, isIncompleteAssistantTurn } from '@/lib/opencode/model';
import type { ProjectEntry } from '@/lib/api/types';
import { normalizePath } from '@/lib/pathNormalization';
import { isOperatorChildSession } from '@/lib/sessionOperatorChild';
import { isWorkflowAgentSession } from '@/lib/sessionWorkflowMetadata';
import type { ProviderWithModelList } from '@/stores/config/types';
import type { PendingBlockingRequests } from '@/sync/global-blocking-requests';
import { summarizeOpenCodeError } from '@/sync/session-error-log';
import type { GlobalSessionStatusEntry } from '@/sync/global-session-status';
import { currentLiveTool, type LiveTool, type SessionCalls } from '@/sync/session-live-work';
import { readSubagentActivity } from '@/components/chat/work-status/subagentActivity';
import { findSubagentTask } from '@/components/chat/subagents/subagentTask';
import { sumTokenBreakdown } from '@/stores/utils/tokenUtils';
import { normalizeDirectoryKey } from './agentTreeFilter';
import { agentDirectoryKey, agentParentId } from './agentScope';
import type {
  AgentControlStatus,
  AgentHierarchySnapshot,
  AgentNode,
  AgentOperationInfo,
  AgentProjectFacet,
  AgentRootFacet,
  AgentSessionKind,
  AgentSummaryCounts,
  AgentTokenUsage,
  AgentWaitingReason,
} from './types';

export { flattenVisibleAgentTree } from './agentTreeFilter';

type ResolvedAgentIdentity = {
  agentId: string | null;
  agentName: string;
};

type ResolvedModelProvider = {
  providerId: string | null;
  providerName: string | null;
  modelId: string | null;
  modelName: string | null;
};

type ResolvedAgentTiming = {
  startedAt: number | null;
  finishedAt: number | null;
  elapsedMs: number | null;
};

type TreePosition = {
  rootId: string;
  depth: number;
  isOrphanSubagent: boolean;
};

type RollupCounts = {
  active: number;
  waiting: number;
};

const nonEmptyStringSchema = z.string().trim().min(1);

export type MountedSessionRecords = {
  messages: readonly Message[];
  partsByMessage: Record<string, readonly Part[] | undefined>;
};

export type BuildAgentHierarchyInput = {
  sessions: readonly Session[];
  resolveSessionDirectory: (session: Session) => string | null;
  statusById: ReadonlyMap<string, GlobalSessionStatusEntry>;
  blockingBySession: ReadonlyMap<string, PendingBlockingRequests>;
  liveCallsBySession: ReadonlyMap<string, SessionCalls>;
  backgroundShellCountBySession?: ReadonlyMap<string, number>;
  backgroundImageCountBySession?: ReadonlyMap<string, number>;
  timingStartedAt: ReadonlyMap<string, number>;
  timingSettledMs: ReadonlyMap<string, number>;
  mountedRecordsBySession: ReadonlyMap<string, MountedSessionRecords>;
  projects: readonly ProjectEntry[];
  providersForDirectory: (directory: string | null) => readonly ProviderWithModelList[];
  agentsForDirectory: (directory: string | null) => readonly Agent[];
  showArchived?: boolean;
  executionStartedAt?: number | null;
};

const IDLE_STATUS: SessionStatus = { type: 'idle' };

export function isAgentOutcomeInExecution(node: AgentNode, executionStartedAt: number | null | undefined): boolean {
  return executionStartedAt == null || (node.session.time.idle ?? 0) >= executionStartedAt;
}

const projectDisplayLabel = (project: ProjectEntry | undefined, directory: string | null): string | null => {
  if (project?.label?.trim()) return project.label.trim();
  const base = project?.path || directory;
  if (!base) return null;
  const normalized = normalizePath(base) || base;
  const parts = normalized.split('/').filter(Boolean);
  return parts.at(-1) || normalized;
};

const matchProject = (
  directory: string | null,
  projectsByNormalizedPath: ReadonlyMap<string, ProjectEntry>,
  projectIdFallback: string | undefined,
  projectsById: ReadonlyMap<string, ProjectEntry>,
): ProjectEntry | undefined => {
  const key = normalizeDirectoryKey(directory);
  if (key) {
    const exact = projectsByNormalizedPath.get(key);
    if (exact) return exact;
    for (const [pathKey, candidate] of projectsByNormalizedPath) {
      if (key === pathKey || key.startsWith(`${pathKey}/`)) return candidate;
    }
  }
  return projectIdFallback ? projectsById.get(projectIdFallback) : undefined;
};

const resolveKind = (session: Session, parentId: string | null): AgentSessionKind => {
  if (isWorkflowAgentSession(session)) return 'workflow';
  if (parentId || isOperatorChildSession(session)) return 'subagent';
  return 'main';
};

const resolveAgentIdentity = (
  session: Session,
  messages: readonly Message[] | undefined,
  agents: readonly Agent[],
): ResolvedAgentIdentity => {
  const lastConv = getLastConversationMessage(messages);
  const parsedMetadataAgent = nonEmptyStringSchema.safeParse(session.metadata?.agent);
  const metadataAgent = parsedMetadataAgent.success ? parsedMetadataAgent.data : null;
  const rawAgent = session.agent?.trim()
    || (lastConv?.role === 'assistant' ? lastConv.agent?.trim() : undefined)
    || metadataAgent
    || null;

  if (rawAgent) {
    const matched = agents.find((agent) => agent.name === rawAgent);
    return {
      agentId: rawAgent,
      agentName: matched?.displayName?.trim() || rawAgent,
    };
  }

  return {
    agentId: null,
    agentName: session.title?.trim() || session.id,
  };
};

const resolveModelAndProvider = (
  session: Session,
  messages: readonly Message[] | undefined,
  providers: readonly ProviderWithModelList[],
): ResolvedModelProvider => {
  const lastConv = getLastConversationMessage(messages);
  const providerId = session.model?.providerID
    ?? (lastConv?.role === 'assistant' ? lastConv.providerID : undefined)
    ?? null;
  const modelId = session.model?.id
    ?? (lastConv?.role === 'assistant' ? lastConv.modelID : undefined)
    ?? null;

  const provider = providerId ? providers.find((item) => item.id === providerId) : undefined;
  const model = modelId && provider
    ? provider.models.find((item) => item.id === modelId || item.modelID === modelId)
    : undefined;

  return {
    providerId,
    providerName: provider?.name?.trim() || providerId,
    modelId,
    modelName: model?.name?.trim() || modelId,
  };
};

const toAgentTokens = (
  raw: TokenUsageInfo | undefined,
  cost: number | undefined,
  source: 'session' | 'messages',
): AgentTokenUsage | null => {
  if (!raw) return null;
  const input = Number.isFinite(raw.input) ? Math.max(0, raw.input) : 0;
  const output = Number.isFinite(raw.output) ? Math.max(0, raw.output) : 0;
  const reasoning = Number.isFinite(raw.reasoning) ? Math.max(0, raw.reasoning) : 0;
  const cacheRead = Number.isFinite(raw.cache?.read) ? Math.max(0, raw.cache.read) : 0;
  const cacheWrite = Number.isFinite(raw.cache?.write) ? Math.max(0, raw.cache.write) : 0;
  const ownTotal = input + output + reasoning;
  const allTotal = sumTokenBreakdown(raw);
  const normalizedCost = cost !== undefined && Number.isFinite(cost) && cost >= 0 ? cost : null;
  if (allTotal === 0 && (normalizedCost === null || normalizedCost === 0)) return null;
  return {
    input,
    output,
    reasoning,
    cacheRead,
    cacheWrite,
    ownTotal,
    allTotal,
    cost: normalizedCost,
    source,
  };
};

const resolveTokens = (session: Session, messages: readonly Message[] | undefined): AgentTokenUsage | null => {
  const fromSession = toAgentTokens(session.tokens, session.cost, 'session');
  if (fromSession) return fromSession;
  if (!messages || messages.length === 0) return null;

  let input = 0;
  let output = 0;
  let reasoning = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  let costTotal = 0;
  let hasCost = false;
  let hasUsage = false;

  for (const message of messages) {
    if (message.role !== 'assistant') continue;
    if (message.tokens) {
      hasUsage = true;
      input += message.tokens.input ?? 0;
      output += message.tokens.output ?? 0;
      reasoning += message.tokens.reasoning ?? 0;
      cacheRead += message.tokens.cache?.read ?? 0;
      cacheWrite += message.tokens.cache?.write ?? 0;
    }
    if (message.cost !== undefined && Number.isFinite(message.cost)) {
      hasCost = true;
      costTotal += message.cost;
    }
  }

  if (!hasUsage) return null;
  return toAgentTokens(
    { input, output, reasoning, cache: { read: cacheRead, write: cacheWrite } },
    hasCost ? costTotal : undefined,
    'messages',
  );
};

const resolveLiveToolOperation = (tool: LiveTool | undefined): AgentOperationInfo | null => {
  if (!tool) return null;
  return {
    kind: 'tool',
    label: tool.name,
    detail: tool.path ?? null,
    toolName: tool.name,
  };
};

const resolveAssignedTask = (
  session: Session,
  records: MountedSessionRecords | undefined,
  parentRecords: MountedSessionRecords | undefined,
): string | null => {
  if (records) {
    const combinedParts: Record<string, Part[]> = {};
    for (const [messageId, parts] of Object.entries(parentRecords?.partsByMessage ?? {})) {
      if (parts) combinedParts[messageId] = [...parts];
    }
    for (const [messageId, parts] of Object.entries(records.partsByMessage)) {
      if (parts) combinedParts[messageId] = [...parts];
    }
    const taskFromMessages = findSubagentTask(
      parentRecords?.messages ?? [],
      records.messages,
      combinedParts,
      session.id,
    );
    if (taskFromMessages?.trim()) return taskFromMessages.trim();
  }
  const title = session.title?.trim();
  return title || null;
};

const resolveLatestAssistantError = (messages: readonly Message[] | undefined): string | null => {
  if (!messages || messages.length === 0) return null;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (!message) continue;
    if (message.role === 'user') break;
    if ((message.role === 'assistant' || message.role === 'compaction' || message.role === 'idle') && message.error) {
      const summary = summarizeOpenCodeError(message.error);
      return summary.message || summary.name || 'Error';
    }
  }
  return null;
};

const resolveWaitingReason = (
  blocking: PendingBlockingRequests | undefined,
  rawStatus: SessionStatus,
): AgentWaitingReason | null => {
  if (blocking) {
    if (blocking.permissions.length > 0) {
      const first = blocking.permissions[0];
      return {
        kind: 'permission',
        label: first.action,
        detail: first.resources[0] ?? null,
        count: blocking.permissions.length,
      };
    }
    if (blocking.forms.length > 0) {
      const first = blocking.forms[0];
      return {
        kind: 'form',
        label: first.title,
        detail: null,
        count: blocking.forms.length,
      };
    }
    if (blocking.pages.length > 0) {
      const first = blocking.pages[0];
      return {
        kind: 'page',
        label: first.title,
        detail: null,
        count: blocking.pages.length,
      };
    }
  }
  if (rawStatus.type === 'retry') {
    return {
      kind: 'retry',
      label: rawStatus.message || `Retry #${rawStatus.attempt}`,
      detail: null,
      attempt: rawStatus.attempt,
      nextAt: rawStatus.next,
    };
  }
  return null;
};

const resolveStatus = (
  session: Session,
  rawStatus: SessionStatus,
  waitingReason: AgentWaitingReason | null,
  errorMessage: string | null,
  records: MountedSessionRecords | undefined,
): AgentControlStatus => {
  if (waitingReason) return 'waiting';
  if (rawStatus.type === 'busy') return 'active';
  if (session.outcome === 'interrupted') return 'idle';
  if (session.outcome === 'failed' || errorMessage !== null) return 'error';

  const last = getLastConversationMessage(records?.messages);
  const hasFinishedTurn = session.outcome === 'succeeded'
    || (last?.role === 'assistant' && !isIncompleteAssistantTurn(last) && !last.error);

  if (hasFinishedTurn) return 'completed';
  return 'idle';
};

const resolveCurrentOperation = (
  status: AgentControlStatus,
  waitingReason: AgentWaitingReason | null,
  records: MountedSessionRecords | undefined,
  rawStatus: SessionStatus,
  liveCalls: SessionCalls | undefined,
  shellCount: number,
  imageCount: number,
): AgentOperationInfo | null => {
  if (waitingReason) {
    return {
      kind: waitingReason.kind,
      label: waitingReason.label,
      detail: waitingReason.detail,
      count: waitingReason.count,
    };
  }
  if (status !== 'active') return null;

  const runningTool = liveCalls?.running.at(-1);
  if (runningTool) return resolveLiveToolOperation(runningTool);

  if (records) {
    const partsMap: Record<string, Part[]> = {};
    for (const [messageId, parts] of Object.entries(records.partsByMessage)) {
      if (parts) partsMap[messageId] = [...parts];
    }
    const activity = readSubagentActivity(records.messages, partsMap, rawStatus);
    if (activity) {
      if (activity.kind === 'tool') {
        return {
          kind: 'tool',
          label: activity.tool || 'tool',
          detail: activity.detail,
          toolName: activity.tool ?? undefined,
        };
      }
      if (activity.kind === 'waiting' && activity.last) {
        return {
          kind: 'tool',
          label: activity.last.tool || 'tool',
          detail: activity.last.detail,
          toolName: activity.last.tool ?? undefined,
        };
      }
      if (activity.kind === 'retry') {
        return {
          kind: 'retry',
          label: activity.error ?? 'retry',
          detail: null,
        };
      }
      if (activity.kind === 'thinking' || activity.kind === 'writing') {
        return {
          kind: 'thinking',
          label: activity.kind,
          detail: null,
        };
      }
    }
  }

  const liveTool = currentLiveTool(liveCalls);
  if (liveTool) return resolveLiveToolOperation(liveTool);
  if (shellCount > 0) return { kind: 'shell', label: 'shell', detail: null, count: shellCount };
  if (imageCount > 0) return { kind: 'image', label: 'image', detail: null, count: imageCount };
  return { kind: 'thinking', label: 'thinking', detail: null };
};

const resolveTiming = (
  session: Session,
  status: AgentControlStatus,
  timingStartedAt: number | undefined,
  timingSettledMs: number | undefined,
): ResolvedAgentTiming => {
  const isLive = status === 'active' || status === 'waiting';
  const startedAt = timingStartedAt ?? session.time.busy ?? null;

  if (isLive) {
    return {
      startedAt,
      finishedAt: null,
      elapsedMs: null,
    };
  }

  const finishedAt = session.time.idle ?? null;
  if (timingSettledMs !== undefined && Number.isFinite(timingSettledMs) && timingSettledMs >= 0) {
    return {
      startedAt,
      finishedAt,
      elapsedMs: timingSettledMs,
    };
  }

  if (session.time.busy && session.time.idle && session.time.idle >= session.time.busy) {
    return {
      startedAt: session.time.busy,
      finishedAt: session.time.idle,
      elapsedMs: session.time.idle - session.time.busy,
    };
  }

  return { startedAt, finishedAt, elapsedMs: null };
};

const statusPriority = (status: AgentControlStatus, activeDescendants: number, waitingDescendants: number): number => {
  if (status === 'active') return 0;
  if (status === 'waiting') return 1;
  if (activeDescendants > 0 || waitingDescendants > 0) return 2;
  if (status === 'error') return 3;
  if (status === 'completed') return 4;
  return 5;
};

const compareNodes = (left: AgentNode, right: AgentNode): number => {
  const leftPriority = statusPriority(left.status, left.activeDescendantCount, left.waitingDescendantCount);
  const rightPriority = statusPriority(right.status, right.activeDescendantCount, right.waitingDescendantCount);
  if (leftPriority !== rightPriority) return leftPriority - rightPriority;

  const leftUpdated = left.session.time.updated || left.session.time.created || 0;
  const rightUpdated = right.session.time.updated || right.session.time.created || 0;
  if (leftUpdated !== rightUpdated) return rightUpdated - leftUpdated;
  return left.agentName.localeCompare(right.agentName);
};

export function buildAgentHierarchySnapshot(input: BuildAgentHierarchyInput): AgentHierarchySnapshot {
  const {
    sessions,
    resolveSessionDirectory,
    statusById,
    blockingBySession,
    liveCallsBySession,
    backgroundShellCountBySession,
    backgroundImageCountBySession,
    timingStartedAt,
    timingSettledMs,
    mountedRecordsBySession,
    projects,
    providersForDirectory,
    agentsForDirectory,
    showArchived = false,
    executionStartedAt,
  } = input;

  const projectsByNormalizedPath = new Map<string, ProjectEntry>();
  const projectsById = new Map<string, ProjectEntry>();
  for (const project of projects) {
    projectsById.set(project.id, project);
    const key = normalizeDirectoryKey(project.path);
    if (key) projectsByNormalizedPath.set(key, project);
  }

  const visibleSessions = sessions.filter((session) => showArchived || !session.time.archived);
  const sessionMap = new Map<string, Session>();
  for (const session of visibleSessions) sessionMap.set(session.id, session);

  const parentIdBySession = new Map<string, string | null>();
  const childrenIdsMap = new Map<string, string[]>();

  for (const session of visibleSessions) {
    const parentId = agentParentId(session);
    parentIdBySession.set(session.id, parentId);
    if (parentId && sessionMap.has(parentId)) {
      const siblings = childrenIdsMap.get(parentId);
      if (siblings) siblings.push(session.id);
      else childrenIdsMap.set(parentId, [session.id]);
    }
  }

  const rootMetaById = new Map<string, TreePosition>();
  const resolveTreePosition = (sessionId: string): TreePosition => {
    const cached = rootMetaById.get(sessionId);
    if (cached) return cached;

    const lineage: string[] = [sessionId];
    const visited = new Set<string>([sessionId]);
    let cursor = parentIdBySession.get(sessionId) ?? null;
    let isOrphan = false;

    while (cursor) {
      if (visited.has(cursor)) {
        break;
      }
      if (!sessionMap.has(cursor)) {
        isOrphan = true;
        break;
      }
      visited.add(cursor);
      lineage.push(cursor);
      cursor = parentIdBySession.get(cursor) ?? null;
    }

    const rootId = lineage[lineage.length - 1] ?? sessionId;
    const depth = lineage.length - 1;
    const meta = { rootId, depth, isOrphanSubagent: isOrphan || (parentIdBySession.get(sessionId) !== null && depth === 0) };
    rootMetaById.set(sessionId, meta);
    return meta;
  };

  const rawNodesById = new Map<string, AgentNode>();
  const summary: AgentSummaryCounts = { total: 0, active: 0, waiting: 0, completed: 0, error: 0, idle: 0 };

  for (const session of visibleSessions) {
    const directory = resolveSessionDirectory(session) ?? (normalizePath(session.directory) || null);
    const parentId = parentIdBySession.get(session.id) ?? null;
    const kind = resolveKind(session, parentId);
    const isSubagent = kind !== 'main';
    const isOperatorChild = isOperatorChildSession(session);
    const records = mountedRecordsBySession.get(session.id);
    const parentRecords = parentId ? mountedRecordsBySession.get(parentId) : undefined;
    const project = matchProject(directory, projectsByNormalizedPath, session.projectID, projectsById);
    const providers = providersForDirectory(directory);
    const agents = agentsForDirectory(directory);

    const statusEntry = statusById.get(session.id);
    const directoryKey = agentDirectoryKey(session.directory);
    const rawStatus = statusEntry && agentDirectoryKey(statusEntry.directory) === directoryKey ? statusEntry.status : IDLE_STATUS;
    const blockingEntry = blockingBySession.get(session.id);
    const blocking = blockingEntry && agentDirectoryKey(blockingEntry.directory) === directoryKey ? blockingEntry : undefined;
    const blockingCount = (blocking?.permissions.length ?? 0) + (blocking?.forms.length ?? 0) + (blocking?.pages.length ?? 0);
    const waitingReason = resolveWaitingReason(blocking, rawStatus);
    const assistantError = resolveLatestAssistantError(records?.messages);
    const errorMessage = assistantError ?? (session.outcome === 'failed' ? 'failed' : null);
    const status = resolveStatus(session, rawStatus, waitingReason, errorMessage, records);

    const { agentId, agentName } = resolveAgentIdentity(session, records?.messages, agents);
    const { providerId, providerName, modelId, modelName } = resolveModelAndProvider(session, records?.messages, providers);
    const assignedTask = resolveAssignedTask(session, records, parentRecords);
    const liveCalls = liveCallsBySession.get(session.id);
    const shellCount = backgroundShellCountBySession?.get(session.id) ?? 0;
    const imageCount = backgroundImageCountBySession?.get(session.id) ?? 0;
    const currentOperation = resolveCurrentOperation(status, waitingReason, records, rawStatus, liveCalls, shellCount, imageCount);
    const tokens = resolveTokens(session, records?.messages);
    const timing = resolveTiming(session, status, timingStartedAt.get(session.id), timingSettledMs.get(session.id));
    const position = resolveTreePosition(session.id);
    const parentSession = parentId ? sessionMap.get(parentId) : undefined;

    const node: AgentNode = {
      id: session.id,
      session,
      directory,
      projectId: project?.id ?? (session.projectID || null),
      projectLabel: projectDisplayLabel(project, directory),
      rootId: position.rootId,
      parentId,
      parentTitle: parentSession?.title?.trim() || parentId,
      childIds: childrenIdsMap.get(session.id) ?? [],
      depth: position.depth,
      kind,
      isSubagent,
      isOperatorChild,
      isOrphanSubagent: position.isOrphanSubagent,
      isArchived: Boolean(session.time.archived),
      status,
      rawStatus,
      agentId,
      agentName,
      sessionTitle: session.title?.trim() || session.id,
      modelId,
      modelName,
      providerId,
      providerName,
      assignedTask,
      currentOperation,
      errorMessage,
      waitingReason,
      startedAt: timing.startedAt,
      finishedAt: timing.finishedAt,
      elapsedMs: timing.elapsedMs,
      tokens,
      blockingCount,
      activeDescendantCount: 0,
      waitingDescendantCount: 0,
    };

    rawNodesById.set(node.id, node);
    summary.total += 1;
    const historicalOutcome = (status === 'completed' || status === 'error') && !isAgentOutcomeInExecution(node, executionStartedAt);
    summary[historicalOutcome ? 'idle' : status] += 1;
  }

  const rollupMemo = new Map<string, RollupCounts>();
  const computeRollup = (nodeId: string, stack: Set<string>): RollupCounts => {
    const cached = rollupMemo.get(nodeId);
    if (cached) return cached;
    if (stack.has(nodeId)) return { active: 0, waiting: 0 };
    stack.add(nodeId);

    const node = rawNodesById.get(nodeId);
    let active = 0;
    let waiting = 0;
    for (const childId of node?.childIds ?? []) {
      const child = rawNodesById.get(childId);
      if (!child) continue;
      if (child.status === 'active') active += 1;
      if (child.status === 'waiting') waiting += 1;
      const childRollup = computeRollup(childId, stack);
      active += childRollup.active;
      waiting += childRollup.waiting;
    }

    stack.delete(nodeId);
    const result = { active, waiting };
    rollupMemo.set(nodeId, result);
    return result;
  };

  const nodesById = new Map<string, AgentNode>();
  for (const [id, node] of rawNodesById) {
    const rollup = computeRollup(id, new Set());
    nodesById.set(id, {
      ...node,
      activeDescendantCount: rollup.active,
      waitingDescendantCount: rollup.waiting,
    });
  }

  const childrenByParentId = new Map<string, AgentNode[]>();
  const roots: AgentNode[] = [];

  for (const node of nodesById.values()) {
    const parentInSnapshot = node.parentId && nodesById.has(node.parentId) ? node.parentId : null;
    if (!parentInSnapshot) {
      roots.push(node);
    } else {
      const siblings = childrenByParentId.get(parentInSnapshot);
      if (siblings) siblings.push(node);
      else childrenByParentId.set(parentInSnapshot, [node]);
    }
  }

  roots.sort(compareNodes);
  for (const [parentId, siblings] of childrenByParentId) {
    siblings.sort(compareNodes);
    const parentNode = nodesById.get(parentId);
    if (parentNode) {
      nodesById.set(parentId, {
        ...parentNode,
        childIds: siblings.map((item) => item.id),
      });
    }
  }

  const projectFacetsMap = new Map<string, { directory: string; label: string; totalCount: number; activeCount: number }>();
  for (const node of nodesById.values()) {
    if (!node.directory) continue;
    const key = normalizeDirectoryKey(node.directory) ?? node.directory;
    const existing = projectFacetsMap.get(key);
    const activeBump = node.status === 'active' || node.status === 'waiting' ? 1 : 0;
    if (existing) {
      existing.totalCount += 1;
      existing.activeCount += activeBump;
    } else {
      projectFacetsMap.set(key, {
        directory: node.directory,
        label: node.projectLabel || node.directory,
        totalCount: 1,
        activeCount: activeBump,
      });
    }
  }

  const projectFacets: AgentProjectFacet[] = [...projectFacetsMap.values()]
    .sort((a, b) => b.activeCount - a.activeCount || a.label.localeCompare(b.label));

  const descendantsByRoot = new Map<string, number>();
  for (const node of nodesById.values()) {
    if (node.id !== node.rootId) descendantsByRoot.set(node.rootId, (descendantsByRoot.get(node.rootId) ?? 0) + 1);
  }
  const rootFacets: AgentRootFacet[] = roots.map((root) => {
    const selfActive = root.status === 'active' || root.status === 'waiting' ? 1 : 0;
    return {
      id: root.id,
      label: root.sessionTitle,
      directory: root.directory,
      childCount: descendantsByRoot.get(root.id) ?? 0,
      activeCount: selfActive + root.activeDescendantCount + root.waitingDescendantCount,
    };
  });

  return {
    nodesById,
    roots,
    childrenByParentId,
    summary,
    projects: projectFacets,
    rootSessions: rootFacets,
  };
}
