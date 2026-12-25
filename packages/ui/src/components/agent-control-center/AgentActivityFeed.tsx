import React from 'react';

import { formatTelemetryDuration } from '@/components/chat/work-status/telemetry';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Button } from '@/components/ui/button';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Spinner } from '@/components/ui/spinner';
import { useWaitingBlink } from '@/hooks/useDurationTicker';
import type {
  AgentActivityEntry,
  AgentActivityKind,
  AgentActivityStatus,
  AgentHierarchySnapshot,
  AgentNode,
} from '@/lib/agentControlCenter/types';
import { useSelectedAgentActivity } from '@/lib/agentControlCenter/useAgentControlCenterData';
import { getCurrentIntlLocale, useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { AgentStatusBadge } from './AgentStatusBadge';
import type { TranslateFn } from './agentFormatters';

const KIND_ICON = {
  started: 'pulse',
  prompt: 'chat-1',
  tool_read: 'file-text',
  tool_edit: 'file-edit',
  tool_shell: 'terminal',
  tool_subagent: 'robot-2',
  tool_other: 'tools',
  shell: 'terminal-box',
  compaction: 'history',
  switch: 'cpu',
  permission: 'lock',
  form: 'information',
  retry: 'refresh',
  error: 'close-circle',
  completed: 'checkbox-circle',
} satisfies Record<AgentActivityKind, IconName>;

export const resolveActivityTitle = (entry: AgentActivityEntry, t: TranslateFn): string => {
  switch (entry.kind) {
    case 'started':
      return t('agentControlCenter.activity.started');
    case 'prompt':
      return t('agentControlCenter.activity.promptReceived');
    case 'tool_read':
      return entry.toolName
        ? `${t('agentControlCenter.activity.reading')} · ${entry.toolName}`
        : t('agentControlCenter.activity.reading');
    case 'tool_edit':
      return entry.toolName
        ? `${t('agentControlCenter.activity.editing')} · ${entry.toolName}`
        : t('agentControlCenter.activity.editing');
    case 'tool_shell':
      return entry.toolName
        ? `${t('agentControlCenter.activity.runningCommand')} · ${entry.toolName}`
        : t('agentControlCenter.activity.runningCommand');
    case 'tool_subagent':
      return t('agentControlCenter.activity.spawningSubagent');
    case 'tool_other':
      return entry.toolName
        ? `${t('agentControlCenter.activity.toolCall')} · ${entry.toolName}`
        : t('agentControlCenter.activity.toolCall');
    case 'shell':
      return t('agentControlCenter.activity.shellCommand');
    case 'compaction':
      return t('agentControlCenter.activity.compacting');
    case 'switch':
      return entry.id.startsWith('msg:agent:')
        ? t('agentControlCenter.activity.switchedAgent', { agent: entry.title })
        : t('agentControlCenter.activity.switchedModel', { model: entry.title });
    case 'permission':
      return t('agentControlCenter.activity.waitingPermission', { action: entry.title });
    case 'form':
      return t('agentControlCenter.activity.waitingForm', { title: entry.title });
    case 'retry': {
      const attempt = entry.id.split(':').at(-1) ?? '1';
      return t('agentControlCenter.activity.retrying', { attempt });
    }
    case 'completed':
      return t('agentControlCenter.activity.completed');
    case 'error':
      return t('agentControlCenter.activity.failed');
  }
};

const ActivityStatusMark: React.FC<{ status: AgentActivityStatus; kind: AgentActivityKind }> = ({
  status,
  kind,
}) => {
  const animated = useSessionDisplayStore((state) => state.animatedActivityIndicators);
  const waitingBlink = useWaitingBlink(status === 'waiting' && animated);

  if (status === 'in_progress') {
    return <Spinner className="size-3.5 shrink-0 text-status-info" aria-hidden />;
  }
  if (status === 'waiting') {
    return (
      <Icon
        name="timer"
        className={cn('size-3.5 shrink-0 text-status-warning', waitingBlink)}
        aria-hidden
      />
    );
  }
  if (status === 'error') {
    return <Icon name="close-circle" className="size-3.5 shrink-0 text-status-error" aria-hidden />;
  }
  if (kind === 'completed') {
    return <Icon name="checkbox-circle" className="size-3.5 shrink-0 text-status-success" aria-hidden />;
  }
  return <Icon name={KIND_ICON[kind]} className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />;
};

const ActivityRow: React.FC<{
  entry: AgentActivityEntry;
  isLast: boolean;
  timeFormatter: Intl.DateTimeFormat;
  snapshot: AgentHierarchySnapshot;
  onSelectAgent: (sessionId: string, directory: string | null) => void;
}> = ({ entry, isLast, timeFormatter, snapshot, onSelectAgent }) => {
  const { t } = useI18n();
  const title = resolveActivityTitle(entry, t);
  const timestampText = entry.timestamp !== null ? timeFormatter.format(entry.timestamp) : '—';
  const childNode = entry.subagentSessionId ? snapshot.nodesById.get(entry.subagentSessionId) ?? null : null;

  const detailText = entry.kind === 'prompt'
    ? entry.title
    : entry.kind === 'error' && entry.title && entry.title !== 'failed' && entry.title !== 'Error'
      ? (entry.detail ? `${entry.title}: ${entry.detail}` : entry.title)
      : entry.detail;

  return (
    <li className="relative flex items-start gap-3 pb-4 last:pb-0">
      {!isLast ? (
        <span
          aria-hidden
          className="pointer-events-none absolute bottom-0 top-5 border-s border-edge-muted"
          style={{ insetInlineStart: '0.4375rem' }}
        />
      ) : null}

      <span className="relative z-10 mt-0.5 flex size-4 shrink-0 items-center justify-center bg-background">
        <ActivityStatusMark status={entry.status} kind={entry.kind} />
      </span>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 items-center gap-2">
          <span
            dir="auto"
            className={cn(
              'oc-ui-start-align min-w-0 flex-1 truncate typography-ui-label font-medium',
              entry.status === 'error'
                ? 'text-[var(--status-error-text)]'
                : entry.status === 'waiting'
                  ? 'text-[var(--status-warning-text)]'
                  : 'text-foreground',
            )}
          >
            {title}
          </span>

          {entry.status === 'in_progress' ? (
            <span className="shrink-0 rounded-full bg-[var(--status-info-background)] px-1.5 py-px typography-micro font-medium text-[var(--status-info-text)]">
              {t('agentControlCenter.activity.inProgress')}
            </span>
          ) : null}

          {entry.durationMs !== null ? (
            <span dir="ltr" className="shrink-0 tabular-nums typography-micro text-muted-foreground">
              {formatTelemetryDuration(entry.durationMs)}
            </span>
          ) : null}

          <time
            dir="ltr"
            dateTime={entry.timestamp !== null ? new Date(entry.timestamp).toISOString() : undefined}
            className="shrink-0 tabular-nums typography-micro text-muted-foreground"
          >
            {timestampText}
          </time>
        </div>

        {detailText && detailText !== entry.command ? (
          <p
            dir="auto"
            className={cn(
              'oc-ui-start-align whitespace-pre-wrap break-words typography-meta',
              entry.status === 'error'
                ? 'rounded-md bg-[var(--status-error-background)] px-2.5 py-1.5 text-[var(--status-error-text)]'
                : 'text-muted-foreground',
            )}
          >
            {detailText}
          </p>
        ) : null}

        {entry.command ? (
          <pre
            dir="ltr"
            className="oc-tile-inset whitespace-pre-wrap break-all rounded-md px-2.5 py-1.5 font-mono typography-code text-foreground"
          >
            {entry.command}
          </pre>
        ) : null}

        {entry.filePaths && entry.filePaths.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {entry.filePaths.map((filePath) => (
              <span
                key={filePath}
                className="oc-tile-inset inline-flex max-w-full items-center gap-1 rounded-md px-2 py-0.5"
              >
                <Icon name="file-text" className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                <span dir="ltr" className="truncate font-mono typography-micro text-foreground">
                  {filePath}
                </span>
              </span>
            ))}
          </div>
        ) : null}

        {childNode ? (
          <div>
            <button
              type="button"
              onClick={() => onSelectAgent(childNode.id, childNode.directory)}
              className="oc-tile-inset oc-tile-hover inline-flex max-w-full items-center gap-1.5 rounded-md px-2 py-1 text-start transition-colors"
            >
              <AgentStatusBadge status={childNode.status} showLabel={false} compact />
              <Icon name="robot-2" className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span dir="auto" className="min-w-0 truncate typography-meta font-medium text-foreground">
                {childNode.agentName}
              </span>
              <Icon name="arrow-right-s" className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          </div>
        ) : null}
      </div>
    </li>
  );
};

export const AgentActivityFeed: React.FC<{
  node: AgentNode;
  snapshot: AgentHierarchySnapshot;
  active: boolean;
  onSelectAgent: (sessionId: string, directory: string | null) => void;
  className?: string;
}> = ({ node, snapshot, active, onSelectAgent, className }) => {
  const { t, locale } = useI18n();
  const { entries, loadStatus, reload } = useSelectedAgentActivity(node, active);

  const timeFormatter = React.useMemo(
    () => new Intl.DateTimeFormat(locale ? getCurrentIntlLocale() : getCurrentIntlLocale(), {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }),
    [locale],
  );

  if (loadStatus === 'loading' && entries.length === 0) {
    return (
      <div className={cn('flex h-full min-h-48 flex-col items-center justify-center gap-2 px-4 text-center', className)}>
        <Spinner className="size-5 text-muted-foreground" aria-hidden />
        <span className="typography-meta text-muted-foreground">
          {t('agentControlCenter.activity.loading')}
        </span>
      </div>
    );
  }

  if (loadStatus === 'error' && entries.length === 0) {
    return (
      <div className={cn('flex h-full min-h-48 flex-col items-center justify-center gap-3 px-4 text-center', className)}>
        <div className="flex max-w-md flex-col items-center gap-2 rounded-xl bg-[var(--status-error-background)] px-5 py-4 text-[var(--status-error-text)]">
          <Icon name="error-warning" className="size-6 text-status-error" aria-hidden />
          <p className="typography-ui-label font-medium">{t('agentControlCenter.activity.error')}</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={reload}>
          <Icon name="refresh" className="size-3.5" aria-hidden />
          <span>{t('agentControlCenter.activity.retry')}</span>
        </Button>
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <div className={cn('flex h-full min-h-48 flex-col items-center justify-center gap-2 px-4 text-center', className)}>
        <Icon name="history" className="size-7 text-muted-foreground" aria-hidden />
        <p className="typography-meta text-muted-foreground">
          {t('agentControlCenter.activity.empty')}
        </p>
        <Button type="button" variant="ghost" size="sm" onClick={reload}>
          <Icon name="refresh" className="size-3.5" aria-hidden />
          <span>{t('agentControlCenter.actions.refresh')}</span>
        </Button>
      </div>
    );
  }

  return (
    <div className={cn('flex h-full min-h-0 flex-col', className)} data-agent-activity-feed={node.id}>
      {loadStatus === 'error' ? (
        <div className="flex shrink-0 items-center justify-between gap-2 bg-[var(--status-error-background)] px-4 py-2 text-[var(--status-error-text)]">
          <span className="typography-meta">{t('agentControlCenter.activity.error')}</span>
          <Button type="button" variant="outline" size="xs" onClick={reload}>
            {t('agentControlCenter.activity.retry')}
          </Button>
        </div>
      ) : null}

      <ScrollableOverlay outerClassName="min-h-0 flex-1" className="px-4 py-3" disableHorizontal>
        <div className="mb-2 flex items-center justify-end">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={loadStatus === 'loading'}
            onClick={reload}
            className="text-muted-foreground hover:text-foreground"
          >
            <Icon name="refresh" className="size-3.5" aria-hidden />
            <span>{t('agentControlCenter.actions.refresh')}</span>
          </Button>
        </div>

        <ol className="flex flex-col">
          {entries.map((entry, index) => (
            <ActivityRow
              key={entry.id}
              entry={entry}
              isLast={index === entries.length - 1}
              timeFormatter={timeFormatter}
              snapshot={snapshot}
              onSelectAgent={onSelectAgent}
            />
          ))}
        </ol>
      </ScrollableOverlay>
    </div>
  );
};
