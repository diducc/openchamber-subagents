import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { Button } from '@/components/ui/button';
import { useSelectedAgentActivity } from '@/lib/agentControlCenter/useAgentControlCenterData';
import type { AgentNode, AgentHierarchySnapshot } from '@/lib/agentControlCenter/types';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { AgentStatusBadge } from './AgentStatusBadge';

type AgentFiles = { id: string; name: string; status: AgentNode['status']; paths: string[] };

const ActivityCollector: React.FC<{
  node: AgentNode;
  onFiles: (files: AgentFiles) => void;
}> = ({ node, onFiles }) => {
  const { entries, loadStatus } = useSelectedAgentActivity(node, true);
  const paths = React.useMemo(
    () => [...new Set(entries.filter((entry) => entry.kind === 'tool_edit').flatMap((entry) => entry.filePaths ?? []))].sort(),
    [entries],
  );

  React.useEffect(() => {
    onFiles({ id: node.id, name: node.agentName, status: node.status, paths });
  }, [node.agentName, node.id, node.status, onFiles, paths]);

  if (loadStatus === 'error') {
    return <span className="sr-only">Could not load {node.agentName} activity</span>;
  }
  return null;
};

export const AgentImpactPanel: React.FC<{
  snapshot: AgentHierarchySnapshot;
  onClose: () => void;
}> = ({ snapshot, onClose }) => {
  const { t } = useI18n();
  const [expanded, setExpanded] = React.useState(false);
  const [filesByAgent, setFilesByAgent] = React.useState<Record<string, AgentFiles>>({});

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const activeNodes = React.useMemo(
    () => [...snapshot.nodesById.values()]
      .filter((node) => node.status === 'active' || node.status === 'waiting')
      .slice(0, 32),
    [snapshot.nodesById],
  );

  const reportFiles = React.useCallback((files: AgentFiles) => {
    setFilesByAgent((current) => {
      const previous = current[files.id];
      if (previous && previous.name === files.name && previous.status === files.status
        && previous.paths.length === files.paths.length && previous.paths.every((path, index) => path === files.paths[index])) {
        return current;
      }
      return { ...current, [files.id]: files };
    });
  }, []);

  const report = React.useMemo(() => {
    const owners = new Map<string, AgentFiles[]>();
    for (const agent of Object.values(filesByAgent)) {
      for (const file of agent.paths) {
        const list = owners.get(file) ?? [];
        list.push(agent);
        owners.set(file, list);
      }
    }
    const conflicts = [...owners.entries()]
      .filter(([, agents]) => agents.length > 1)
      .sort(([left], [right]) => left.localeCompare(right));
    return { owners, conflicts, touched: owners.size };
  }, [filesByAgent]);

  const knownActiveIds = new Set(activeNodes.map((node) => node.id));
  const visibleAgents = Object.values(filesByAgent)
    .filter((agent) => knownActiveIds.has(agent.id) && agent.paths.length > 0)
    .sort((left, right) => left.name.localeCompare(right.name));

  return (
    <div className={cn('fixed inset-0 z-[90] flex items-center justify-center bg-black/45', expanded ? 'p-0' : 'p-3')} role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      {activeNodes.map((node) => <ActivityCollector key={node.id} node={node} onFiles={reportFiles} />)}
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Agent impact"
        className={cn(
          'flex min-h-0 flex-col overflow-hidden border border-edge-muted bg-background shadow-2xl transition-[width,height,border-radius] duration-200',
          expanded ? 'h-full w-full rounded-none' : 'h-[min(78vh,680px)] w-[min(92vw,760px)] rounded-2xl',
        )}
      >
        <header className="flex shrink-0 items-center gap-3 border-b border-edge-muted px-4 py-3">
          <div className="flex size-9 items-center justify-center rounded-xl bg-[var(--status-info-background)] text-status-info">
            <Icon name="git-branch" className="size-4" aria-hidden />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate typography-ui-header font-semibold text-foreground">Agent Impact</h2>
        <p className="truncate typography-meta text-muted-foreground">
              {snapshot.summary.active + snapshot.summary.waiting} active or waiting · {report.touched} edited files · {report.conflicts.length} overlaps
            </p>
          </div>
          <ButtonTooltip label={expanded ? 'Restore panel' : 'Expand panel'} side="bottom">
            <Button type="button" variant="ghost" size="icon" aria-label={expanded ? 'Restore panel' : 'Expand panel'} onClick={() => setExpanded((value) => !value)}>
              <Icon name={expanded ? 'fullscreen-exit' : 'fullscreen'} className="size-4" aria-hidden />
            </Button>
          </ButtonTooltip>
          <ButtonTooltip label={t('agentControlCenter.actions.close')} side="bottom">
            <Button type="button" variant="ghost" size="icon" aria-label={t('agentControlCenter.actions.close')} onClick={onClose}>
              <Icon name="close" className="size-4" aria-hidden />
            </Button>
          </ButtonTooltip>
        </header>

        {report.conflicts.length > 0 ? (
          <section className="shrink-0 border-b border-edge-muted bg-[var(--status-warning-background)] px-4 py-3" aria-label="Shared files">
            <div className="mb-2 flex items-center gap-2 typography-ui-label font-medium text-status-warning">
              <Icon name="error-warning" className="size-4" aria-hidden />
              {report.conflicts.length} shared file{report.conflicts.length === 1 ? '' : 's'} reported by multiple agents
            </div>
            <div className="flex flex-col gap-1">
              {report.conflicts.map(([path, agents]) => (
                <div key={path} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-background/70 px-3 py-2">
                  <code className="min-w-0 flex-1 break-all typography-meta text-foreground">{path}</code>
                  <div className="flex flex-wrap gap-1">
                    {agents.map((agent) => (
                      <span key={agent.id} className="rounded-full bg-surface px-2 py-0.5 typography-micro text-muted-foreground">{agent.name}</span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {activeNodes.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
              <Icon name="file-search" className="size-8 text-muted-foreground" aria-hidden />
              <p className="typography-ui-label font-medium text-foreground">No active agents to inspect</p>
              <p className="max-w-sm typography-meta text-muted-foreground">Start or resume agents to see the files they report editing.</p>
            </div>
          ) : visibleAgents.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
              <Icon name="file-search" className="size-8 text-muted-foreground" aria-hidden />
              <p className="typography-ui-label font-medium text-foreground">No edited file paths reported yet</p>
              <p className="max-w-md typography-meta text-muted-foreground">The view uses file paths reported by edit tools. Changes made inside shell commands may not be attributed to an agent.</p>
            </div>
          ) : (
            <div className="mx-auto flex w-full max-w-5xl flex-col gap-3">
              {visibleAgents.map((agent) => (
                <article key={agent.id} className="oc-tile rounded-xl p-3">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate typography-ui-label font-medium text-foreground">{agent.name}</span>
                    <AgentStatusBadge status={agent.status} compact />
                    <span className="typography-micro text-muted-foreground">{agent.paths.length} file{agent.paths.length === 1 ? '' : 's'}</span>
                  </div>
                  <ul className="flex flex-col gap-1">
                    {agent.paths.map((path) => {
                      const shared = (report.owners.get(path)?.length ?? 0) > 1;
                      return (
                        <li key={path} className={cn('flex min-w-0 items-center gap-2 rounded-lg px-2.5 py-2', shared ? 'bg-[var(--status-warning-background)]' : 'bg-surface')}>
                          <Icon name={shared ? 'error-warning' : 'file-edit'} className={cn('size-3.5 shrink-0', shared ? 'text-status-warning' : 'text-muted-foreground')} aria-hidden />
                          <code className="min-w-0 flex-1 break-all typography-meta text-foreground">{path}</code>
                          {shared ? <span className="shrink-0 typography-micro text-status-warning">Shared</span> : null}
                        </li>
                      );
                    })}
                  </ul>
                </article>
              ))}
            </div>
          )}
        </div>

        <footer className="shrink-0 border-t border-edge-muted px-4 py-2 typography-micro text-muted-foreground">
          File paths come from edit tool events. Shell-based changes may not be attributed to an agent.
        </footer>
      </section>
    </div>
  );
};
