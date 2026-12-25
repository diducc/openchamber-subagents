import React from 'react';

import { formatTelemetryDuration, formatTelemetryTokens } from '@/components/chat/work-status/telemetry';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { isExecutionActivity, type AgentImpactActivity } from '@/hooks/useAgentImpactPanel';
import type { AgentFileChange } from '@/lib/agentControlCenter/agentImpact';
import { isAgentOutcomeInExecution } from '@/lib/agentControlCenter/agentHierarchy';
import { resolveAgentNodeLiveElapsedMs, useElapsedTicker } from '@/lib/agentControlCenter/useAgentControlCenterData';
import type { AgentControlStatus, AgentHierarchySnapshot, AgentNode } from '@/lib/agentControlCenter/types';
import { getCurrentIntlLocale, useI18n, type I18nKey } from '@/lib/i18n';
import { getRelativeFilePath } from '@/lib/path-utils';
import { resolveActivityTitle } from './AgentActivityFeed';
import { AgentStatusBadge } from './AgentStatusBadge';
import { formatAgentOperationSummary } from './agentFormatters';

const TASK_STATES = {
  active: 'agentControlCenter.status.active',
  waiting: 'agentControlCenter.status.waiting',
  completed: 'agentControlCenter.status.completed',
  error: 'agentControlCenter.activity.failed',
} as const satisfies Record<Exclude<AgentControlStatus, 'idle'>, I18nKey>;
const TASK_COLUMNS = Object.keys(TASK_STATES) as Array<keyof typeof TASK_STATES>;

function Elapsed({ node }: { node: AgentNode }) {
  const { t } = useI18n();
  const now = useElapsedTicker(node.status === 'active' || node.status === 'waiting');
  const elapsed = resolveAgentNodeLiveElapsedMs(node, now);
  return <span dir="ltr">{elapsed === null ? t('common.unavailable') : formatTelemetryDuration(elapsed)}</span>;
}

export function AgentExecutionView({
  view, snapshot, activities, executionStartedAt, agentFilter, onFilter, onDetails, onConversation, onReview,
}: {
  view: 'timeline' | 'map' | 'analytics' | 'tasks';
  snapshot: AgentHierarchySnapshot;
  activities: ReadonlyMap<string, AgentImpactActivity>;
  executionStartedAt: number | null;
  agentFilter: string | null;
  onFilter: (id: string | null) => void;
  onDetails: (node: AgentNode) => void;
  onConversation: (node: AgentNode) => void;
  onReview: (change: AgentFileChange) => void;
}) {
  const { t } = useI18n();
  const [eventLimit, setEventLimit] = React.useState(100);
  const [mapZoom, setMapZoom] = React.useState(1);
  const nodes = [...snapshot.nodesById.values()];
  const selectedAgent = agentFilter ? snapshot.nodesById.get(agentFilter) : undefined;
  const missing = t('common.unavailable');
  const empty = <p className="typography-meta text-muted-foreground">{t('agentControlCenter.activity.empty')}</p>;
  const filesFor = (node: AgentNode) => {
    const activity = activities.get(node.id);
    const files = new Set(activity?.changes.map((change) => change.fileKey));
    return files.size || (activity?.coversHistory ? 0 : missing);
  };

  if (view === 'timeline') {
    const timeFormatter = new Intl.DateTimeFormat(getCurrentIntlLocale(), { dateStyle: 'short', timeStyle: 'medium' });
    const events = (selectedAgent ? [selectedAgent] : nodes).flatMap((node) => {
      const activity = activities.get(node.id);
      const changesByEvent = new Map<string, AgentFileChange[]>();
      for (const change of activity?.changes ?? []) {
        const changes = changesByEvent.get(change.entry.id);
        if (changes) changes.push(change);
        else changesByEvent.set(change.entry.id, [change]);
      }
      return (activity?.entries ?? []).filter((entry) => isExecutionActivity(entry, executionStartedAt))
        .map((entry) => ({ node, entry, changes: changesByEvent.get(entry.id) }));
    }).sort((a, b) => (a.entry.timestamp ?? Infinity) - (b.entry.timestamp ?? Infinity));
    return (
      <>
        <Select value={selectedAgent?.id ?? ''} onValueChange={(id) => { setEventLimit(100); onFilter(id || null); }}>
          <SelectTrigger aria-label={t('agentControlCenter.details.agentName')} className="mb-2 max-w-full">
            <SelectValue>{selectedAgent?.sessionTitle ?? t('agentControlCenter.filters.allSessions')}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="">{t('agentControlCenter.filters.allSessions')}</SelectItem>
            {nodes.map((node) => <SelectItem key={node.id} value={node.id}>{node.agentName} · {node.sessionTitle}</SelectItem>)}
          </SelectContent>
        </Select>
        {events.length === 0 ? empty : (
          <ol className="space-y-2 border-s border-edge-muted ps-3">
            {events.slice(0, eventLimit).map(({ node, entry, changes }) => {
              const child = entry.subagentSessionId ? snapshot.nodesById.get(entry.subagentSessionId) : undefined;
              return (
                <li key={`${node.id}:${entry.id}`} className="oc-tile rounded-lg p-2 typography-meta">
                  <time dir="ltr" className="tabular-nums text-muted-foreground">{entry.timestamp === null ? missing : timeFormatter.format(entry.timestamp)}</time>
                  <button type="button" className="block w-full truncate py-0.5 text-start font-medium hover:underline"
                    onClick={() => entry.kind === 'prompt' ? onConversation(node) : onDetails(child ?? node)}>
                    {resolveActivityTitle(entry, t)} · {entry.agent ?? node.agentName}
                  </button>
                  {entry.kind === 'prompt' ? (
                    <details>
                      <summary dir="auto" className="cursor-pointer truncate text-muted-foreground">{entry.title}</summary>
                      <p dir="auto" className="mt-1 whitespace-pre-wrap break-words">{entry.prompt?.text}</p>
                    </details>
                  ) : <p dir="auto" className="break-words text-muted-foreground">{entry.detail}</p>}
                  {changes?.map((change) => (
                    <Button key={change.id} variant="ghost" size="xs" className="max-w-full" onClick={() => onReview(change)}>
                      <span dir="ltr" className="truncate">{getRelativeFilePath(change.path, change.directory)}</span>
                    </Button>
                  ))}
                </li>
              );
            })}
          </ol>
        )}
        {eventLimit < events.length ? (
          <Button variant="outline" size="sm" className="mt-2" onClick={() => setEventLimit(eventLimit + 100)}>
            {t('inlineComment.actions.showMore')}
          </Button>
        ) : null}
      </>
    );
  }

  if (view === 'map') {
    const roots = snapshot.roots;
    if (roots.length === 0) return empty;
    const renderMapNode = (node: AgentNode, depth: number, visited: Set<string>): React.ReactNode => {
      if (visited.has(node.id)) return null;
      const nextVisited = new Set(visited);
      nextVisited.add(node.id);
      const children = (snapshot.childrenByParentId.get(node.id) ?? []).filter((child) => !nextVisited.has(child.id));
      const operation = formatAgentOperationSummary(node, t);
      return (
        <li key={node.id} className="relative min-w-0">
          {depth > 0 ? (
            <span aria-hidden className="pointer-events-none absolute -start-4 top-5 h-0.5 w-4 bg-edge-muted" />
          ) : null}
          <button
            type="button"
            className="oc-tile oc-tile-hover w-full min-w-[200px] max-w-sm rounded-lg border border-edge-muted p-2.5 text-start shadow-xs"
            onClick={() => onDetails(node)}
          >
            <span className="flex min-w-0 items-center gap-2">
              <AgentStatusBadge status={node.status} compact />
              <span dir="auto" className="min-w-0 flex-1 truncate typography-ui-label font-medium">{node.agentName}</span>
              <span className="shrink-0 typography-micro text-muted-foreground"><Elapsed node={node} /></span>
            </span>
            {node.modelName || node.providerName ? (
              <span dir="ltr" className="mt-0.5 block truncate typography-micro text-muted-foreground">
                {[node.providerName, node.modelName].filter(Boolean).join(' / ')}
              </span>
            ) : null}
            <span dir="auto" className="mt-1 block truncate typography-meta text-muted-foreground">
              {operation ?? node.assignedTask ?? node.sessionTitle}
            </span>
            <span className="mt-1 block typography-micro text-muted-foreground">
              {t('gitView.changes.changedFilesAria')}: {filesFor(node)}
            </span>
          </button>
          {children.length > 0 ? (
            <ul className="relative ms-4 mt-2 space-y-2 border-s-2 border-edge-muted ps-4">
              {children.map((child) => renderMapNode(child, depth + 1, nextVisited))}
            </ul>
          ) : null}
        </li>
      );
    };
    return (
      <div className="flex min-h-0 flex-col gap-2">
        <div className="flex items-center justify-end gap-1">
          <Button type="button" variant="outline" size="xs" aria-label="Zoom out"
            disabled={mapZoom <= 0.7} onClick={() => setMapZoom((z) => Math.max(0.7, Math.round((z - 0.15) * 100) / 100))}>
            -
          </Button>
          <Button type="button" variant="ghost" size="xs" aria-label="Reset zoom" onClick={() => setMapZoom(1)}>
            <span dir="ltr" className="tabular-nums">{Math.round(mapZoom * 100)}%</span>
          </Button>
          <Button type="button" variant="outline" size="xs" aria-label="Zoom in"
            disabled={mapZoom >= 1.3} onClick={() => setMapZoom((z) => Math.min(1.3, Math.round((z + 0.15) * 100) / 100))}>
            +
          </Button>
        </div>
        <div className="overflow-auto">
          <ul className="space-y-3 origin-top-left" style={{ transform: `scale(${mapZoom})`, width: `${100 / mapZoom}%` }}>
            {roots.map((root) => renderMapNode(root, 0, new Set()))}
          </ul>
        </div>
      </div>
    );
  }

  if (view === 'analytics') {
    if (nodes.length === 0) return empty;
    const currency = new Intl.NumberFormat(getCurrentIntlLocale(), { style: 'currency', currency: 'USD', maximumFractionDigits: 6 });
    return (
      <div className="overflow-x-auto">
        <p className="mb-2 typography-meta text-muted-foreground">{t('agentImpact.analyticsCoverage')}</p>
        <table className="w-full text-start typography-meta [&_td]:p-2 [&_th]:p-2">
          <thead className="border-b border-edge-muted">
            <tr>
              {(['agentControlCenter.details.agentName', 'agentControlCenter.details.elapsed', 'agentControlCenter.details.tokens',
                'agentControlCenter.details.cost', 'gitView.changes.changedFilesAria', 'contextSidebar.breakdown.toolCalls',
                'agentControlCenter.details.status'] as const).map((label) => <th key={label} scope="col" className="text-start">{t(label)}</th>)}
            </tr>
          </thead>
          <tbody>
            {nodes.map((node) => {
              const activity = activities.get(node.id);
              const usage = node.tokens?.source === 'session' ? node.tokens : null;
              const calls = activity?.entries.filter((entry) => entry.toolName).length;
              return (
                <tr key={node.id} className="border-b border-edge-muted">
                  <th scope="row" className="text-start">
                    <button type="button" dir="auto" onClick={() => onDetails(node)} className="text-start hover:underline">
                      {node.agentName} · {node.sessionTitle}
                    </button>
                  </th>
                  <td><Elapsed node={node} /></td>
                  <td>{usage ? <span dir="auto">{t('agentControlCenter.details.tokensBreakdown', {
                    input: formatTelemetryTokens(usage.input), output: formatTelemetryTokens(usage.output), reasoning: formatTelemetryTokens(usage.reasoning),
                  })}</span> : missing}</td>
                  <td dir="ltr">{usage?.cost != null ? currency.format(usage.cost) : missing}</td>
                  <td>{filesFor(node)}</td>
                  <td>{calls || (activity?.coversHistory ? 0 : missing)}</td>
                  <td><AgentStatusBadge status={node.status} compact /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  const pending = nodes.flatMap((node) => (activities.get(node.id)?.pending ?? []).map((prompt) => ({ node, prompt })));
  const taskNodes = nodes.filter((node) => node.status === 'active' || node.status === 'waiting'
    || ((node.status === 'completed' || node.status === 'error') && isAgentOutcomeInExecution(node, executionStartedAt)));
  if (!pending.length && taskNodes.length === 0) return empty;
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {pending.length > 0 ? (
        <section className="min-w-0 space-y-1">
          <h3 className="typography-ui-label font-medium">{t('chat.todo.pending')} · {pending.length}</h3>
          {pending.map(({ node, prompt }) => (
            <button key={`${node.id}:${prompt.id}`} type="button" className="oc-tile oc-tile-hover block w-full min-w-0 rounded-lg p-2 text-start"
              onClick={() => onConversation(node)}>
              <span dir="auto" className="block truncate typography-meta">{prompt.text ?? missing}</span>
              <span dir="auto" className="block truncate typography-meta text-muted-foreground">
                {[node.agentName, node.parentTitle].filter(Boolean).join(' · ')}
              </span>
            </button>
          ))}
        </section>
      ) : null}
      {TASK_COLUMNS.map((status) => {
        const tasks = taskNodes.filter((node) => node.status === status);
        return (
          <section key={status} className="min-w-0 space-y-1">
            <h3 className="typography-ui-label font-medium">{t(TASK_STATES[status])} · {tasks.length}</h3>
            {tasks.map((node) => (
              <button key={node.id} type="button" className="oc-tile oc-tile-hover block w-full min-w-0 rounded-lg p-2 text-start"
                onClick={() => onDetails(node)}>
                <span dir="auto" className="block truncate typography-meta" title={node.assignedTask ?? undefined}>{node.assignedTask ?? node.sessionTitle}</span>
                <span dir="auto" className="block truncate typography-meta text-muted-foreground">
                  {[node.agentName, node.parentTitle].filter(Boolean).join(' · ')}
                </span>
              </button>
            ))}
          </section>
        );
      })}
    </div>
  );
}
