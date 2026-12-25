import type { Session, SessionStatus } from '@/lib/opencode/model';
import type { ToolFileChange } from './agentImpact';

export type AgentControlStatus = 'active' | 'waiting' | 'completed' | 'error' | 'idle';

export type AgentSessionKind = 'main' | 'subagent' | 'workflow';

export type AgentControlTab = 'chat' | 'activity' | 'details';

export type AgentStatusFilter = 'all' | 'active' | 'waiting' | 'completed' | 'error';

export type AgentSummaryCounts = {
  total: number;
  active: number;
  waiting: number;
  completed: number;
  error: number;
  idle: number;
};

export type AgentTokenUsage = {
  input: number;
  output: number;
  reasoning: number;
  cacheRead: number;
  cacheWrite: number;
  ownTotal: number;
  allTotal: number;
  cost: number | null;
  source: 'session' | 'messages';
};

export type AgentOperationKind =
  | 'tool'
  | 'subagent'
  | 'retry'
  | 'permission'
  | 'form'
  | 'page'
  | 'shell'
  | 'image'
  | 'thinking';

export type AgentOperationInfo = {
  kind: AgentOperationKind;
  label: string;
  detail: string | null;
  toolName?: string;
  count?: number;
};

export type AgentWaitingReason = {
  kind: 'permission' | 'form' | 'page' | 'retry';
  label: string;
  detail: string | null;
  attempt?: number;
  nextAt?: number;
  count?: number;
};

export type AgentNode = {
  id: string;
  session: Session;
  directory: string | null;
  projectId: string | null;
  projectLabel: string | null;
  rootId: string;
  parentId: string | null;
  parentTitle: string | null;
  childIds: readonly string[];
  depth: number;
  kind: AgentSessionKind;
  isSubagent: boolean;
  isOperatorChild: boolean;
  isOrphanSubagent: boolean;
  isArchived: boolean;
  status: AgentControlStatus;
  rawStatus: SessionStatus;
  agentId: string | null;
  agentName: string;
  sessionTitle: string;
  modelId: string | null;
  modelName: string | null;
  providerId: string | null;
  providerName: string | null;
  assignedTask: string | null;
  currentOperation: AgentOperationInfo | null;
  errorMessage: string | null;
  waitingReason: AgentWaitingReason | null;
  startedAt: number | null;
  finishedAt: number | null;
  elapsedMs: number | null;
  tokens: AgentTokenUsage | null;
  blockingCount: number;
  activeDescendantCount: number;
  waitingDescendantCount: number;
};

export type AgentTreeItem = {
  node: AgentNode;
  depth: number;
  hasChildren: boolean;
  isExpanded: boolean;
  matchesFilter: boolean;
  matchedViaDescendant: boolean;
  ancestorIds: readonly string[];
};

export type AgentFilterOptions = {
  status: AgentStatusFilter;
  projectDirectory: string | 'all';
  rootSessionId: string | 'all';
  searchQuery: string;
  showArchived: boolean;
  subagentsOnly: boolean;
};

export type AgentProjectFacet = {
  directory: string;
  label: string;
  totalCount: number;
  activeCount: number;
};

export type AgentRootFacet = {
  id: string;
  label: string;
  directory: string | null;
  childCount: number;
  activeCount: number;
};

export type AgentHierarchySnapshot = {
  nodesById: ReadonlyMap<string, AgentNode>;
  roots: readonly AgentNode[];
  childrenByParentId: ReadonlyMap<string, readonly AgentNode[]>;
  summary: AgentSummaryCounts;
  projects: readonly AgentProjectFacet[];
  rootSessions: readonly AgentRootFacet[];
};

export type AgentActivityKind =
  | 'started'
  | 'prompt'
  | 'tool_read'
  | 'tool_edit'
  | 'tool_shell'
  | 'tool_subagent'
  | 'tool_other'
  | 'shell'
  | 'compaction'
  | 'switch'
  | 'permission'
  | 'form'
  | 'retry'
  | 'error'
  | 'completed';

export type AgentActivityStatus = 'in_progress' | 'completed' | 'error' | 'waiting';

export type AgentActivityEntry = {
  id: string;
  timestamp: number | null;
  endTimestamp: number | null;
  durationMs: number | null;
  kind: AgentActivityKind;
  status: AgentActivityStatus;
  title: string;
  detail: string | null;
  filePaths?: readonly string[];
  fileChanges?: readonly ToolFileChange[];
  agent?: string;
  prompt?: { id: string; text: string | null };
  command?: string;
  toolName?: string;
  subagentSessionId?: string;
  order: number;
};
