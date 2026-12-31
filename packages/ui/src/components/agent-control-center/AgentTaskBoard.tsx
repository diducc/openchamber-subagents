import React from 'react';

import { Button } from '@/components/ui/button';
import type { AgentImpactActivity } from '@/hooks/useAgentImpactPanel';
import type { AgentFileChange } from '@/lib/agentControlCenter/agentImpact';
import { isAgentOutcomeInExecution } from '@/lib/agentControlCenter/agentHierarchy';
import type { AgentHierarchySnapshot, AgentNode } from '@/lib/agentControlCenter/types';
import { useI18n, type I18nKey } from '@/lib/i18n';
import type { AgentReviewStatus } from '@/stores/useAgentControlCenterStore';
import { resolveActivityTitle } from './AgentActivityFeed';
import { AgentStatusBadge } from './AgentStatusBadge';
import { formatAgentOperationSummary } from './agentFormatters';

const COLUMN_LABELS = {
  todo: 'agentImpact.board.todo',
  running: 'agentControlCenter.activity.inProgress',
  review: 'agentImpact.board.review',
  done: 'agentControlCenter.status.completed',
  failed: 'agentControlCenter.summary.error',
} as const satisfies Record<string, I18nKey>;

const COLUMNS = ['todo', 'running', 'review', 'done'] as const;
type Column = keyof typeof COLUMN_LABELS;
type Task = {
  id: string;
  node: AgentNode;
  title: string;
  queued?: boolean;
  review?: AgentFileChange;
  reviewUnknown?: boolean;
};

type TaskColumns = { [column in Column]: Task[] };

export function AgentTaskBoard({
  snapshot, activities, executionStartedAt, changesBySession, reviewStatuses, onConversation, onActivity, onReview,
}: {
  snapshot: AgentHierarchySnapshot;
  activities: ReadonlyMap<string, AgentImpactActivity>;
  executionStartedAt: number | null;
  changesBySession: ReadonlyMap<string, readonly AgentFileChange[]>;
  reviewStatuses: Readonly<Partial<Record<string, AgentReviewStatus>>>;
  onConversation: (node: AgentNode) => void;
  onActivity: (node: AgentNode) => void;
  onReview: (change: AgentFileChange) => void;
}) {
  const { t } = useI18n();
  const headingId = React.useId();
  const tasks: TaskColumns = { todo: [], running: [], review: [], done: [], failed: [] };

  for (const node of snapshot.nodesById.values()) {
    const activity = activities.get(node.id);
    for (const prompt of activity?.pending ?? []) {
      tasks.todo.push({ id: prompt.id, node, title: prompt.text ?? t('common.unavailable'), queued: true });
    }

    const task = { id: node.id, node, title: activity?.latestPrompt?.text ?? node.assignedTask ?? node.sessionTitle };
    if (node.status === 'active' || node.status === 'waiting') {
      const needsInput = node.waitingReason && node.waitingReason.kind !== 'retry';
      tasks[needsInput ? 'review' : 'running'].push(task);
    } else if (isAgentOutcomeInExecution(node, executionStartedAt)) {
      if (node.status === 'error') {
        tasks.failed.push(task);
      } else if (node.status === 'completed') {
        const promptId = activity?.latestPrompt?.id;
        const review = promptId ? changesBySession.get(node.id)?.find((change) =>
          !change.live && change.entry.status === 'completed'
          && change.entry.prompt?.id === promptId && reviewStatuses[change.id] !== 'approved',
        ) : undefined;
        tasks[review ? 'review' : 'done'].push({
          ...task,
          review,
          reviewUnknown: !activity || activity.loadStatus !== 'ready'
            || (!activity.latestPrompt && !activity.coversHistory),
        });
      }
    }
  }

  const renderColumn = (column: Column) => {
    const label = t(COLUMN_LABELS[column]);
    return (
      <section key={column} aria-labelledby={`${headingId}-${column}`} className="min-w-0">
        <h3 id={`${headingId}-${column}`} className="mb-2 flex items-baseline gap-2 typography-ui-label font-medium">
          {label}
          <span className="typography-micro tabular-nums text-muted-foreground">{tasks[column].length}</span>
        </h3>
        {tasks[column].length > 0 ? (
          <ul className="space-y-2">
            {tasks[column].map(({ id, node, title, queued, review, reviewUnknown }) => {
              const activity = activities.get(node.id);
              const activeEntry = node.status === 'active' && node.currentOperation?.kind === 'thinking'
                ? activity?.entries.filter((entry) => entry.status === 'in_progress'
                  && (!activity.latestPrompt || entry.prompt?.id === activity.latestPrompt.id)).at(-1)
                : undefined;
              const summary = queued ? null
                : activeEntry ? [resolveActivityTitle(activeEntry, t), activeEntry.detail].filter(Boolean).join(' · ')
                  : formatAgentOperationSummary(node, t) ?? node.errorMessage;
              return (
                <li key={JSON.stringify([node.id, id])} className="oc-tile min-w-0 rounded-lg p-2.5">
                  <button
                    type="button"
                    className="block w-full min-w-0 rounded-sm text-start focus-visible:outline focus-visible:outline-ring"
                    onClick={() => queued || node.blockingCount > 0 ? onConversation(node) : onActivity(node)}
                  >
                    <span dir="auto" title={title} className="line-clamp-2 break-words typography-ui-label font-medium">{title}</span>
                    <span dir="auto" className="mt-1 flex min-w-0 items-center gap-1.5 typography-meta text-muted-foreground">
                      {queued ? null : <AgentStatusBadge status={node.status} compact />}
                      <span className="truncate">{[node.agentName, node.parentTitle].filter(Boolean).join(' · ')}</span>
                    </span>
                    {summary ? <span dir="auto" title={summary} className="mt-1 line-clamp-2 break-words typography-meta">{summary}</span> : null}
                  </button>
                  {reviewUnknown ? (
                    <p className="mt-1 typography-micro text-muted-foreground">
                      {t('agentImpact.board.reviewUnknown')}
                    </p>
                  ) : null}
                  {review ? (
                    <Button type="button" variant="outline" size="xs" className="mt-2 max-w-full" onClick={() => onReview(review)}>
                      {t('diffView.actions.reviewAria')}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="typography-meta text-muted-foreground">{t('agentImpact.board.empty')}</p>
        )}
      </section>
    );
  };

  return (
    <div className="@container space-y-4">
      <div className="grid gap-4 @min-[520px]:grid-cols-2 @min-[880px]:grid-cols-4">
        {COLUMNS.map(renderColumn)}
      </div>
      {tasks.failed.length > 0 ? renderColumn('failed') : null}
    </div>
  );
}
