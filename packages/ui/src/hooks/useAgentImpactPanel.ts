import React from 'react';

import { useSelectedAgentActivity } from '@/lib/agentControlCenter/useAgentControlCenterData';
import type { AgentNode } from '@/lib/agentControlCenter/types';

export type AgentImpactFiles = {
  id: string;
  name: string;
  status: AgentNode['status'];
  paths: string[];
};

export function useAgentImpactActivity(node: AgentNode, onFiles: (files: AgentImpactFiles) => void): void {
  const { entries } = useSelectedAgentActivity(node, true);
  const paths = React.useMemo(
    () => [...new Set(entries.filter((entry) => entry.kind === 'tool_edit').flatMap((entry) => entry.filePaths ?? []))].sort(),
    [entries],
  );

  React.useEffect(() => {
    onFiles({ id: node.id, name: node.agentName, status: node.status, paths });
  }, [node.agentName, node.id, node.status, onFiles, paths]);
}

export function useCloseAgentImpactOnEscape(onClose: () => void): void {
  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);
}
