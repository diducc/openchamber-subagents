import React from 'react';
import { collectAgentFileChanges } from '@/lib/agentControlCenter/agentImpact';
import { useSelectedAgentActivity } from '@/lib/agentControlCenter/useAgentControlCenterData';
import type { AgentActivityEntry, AgentNode } from '@/lib/agentControlCenter/types';

export function useAgentImpactActivity(node: AgentNode) {
  const { entries, loadStatus, coversHistory, latestPrompt, pending, reload } = useSelectedAgentActivity(node, true);
  const changes = React.useMemo(() => collectAgentFileChanges(node, entries), [entries, node]);
  return React.useMemo(() => ({ entries, changes, loadStatus, coversHistory, latestPrompt, pending, reload }), [changes, coversHistory, entries, latestPrompt, loadStatus, pending, reload]);
}

export type AgentImpactActivity = ReturnType<typeof useAgentImpactActivity>;

export function isExecutionActivity(entry: AgentActivityEntry, executionStartedAt: number | null): boolean {
  return executionStartedAt === null
    || (entry.timestamp === null ? entry.status === 'waiting' || entry.status === 'in_progress' : entry.timestamp >= executionStartedAt);
}
