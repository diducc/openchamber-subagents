import React from 'react';

import { getRelativeFilePath } from '@/lib/path-utils';
import { Icon } from '@/components/icon/Icon';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { isExecutionActivity, useAgentImpactActivity, type AgentImpactActivity } from '@/hooks/useAgentImpactPanel';
import { findRecordedOverlap, groupAgentFileChanges, type AgentFileChange } from '@/lib/agentControlCenter/agentImpact';
import { isAgentOutcomeInExecution } from '@/lib/agentControlCenter/agentHierarchy';
import type { AgentHierarchySnapshot, AgentNode } from '@/lib/agentControlCenter/types';
import { getCurrentIntlLocale, useI18n, type I18nKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useConfigStore } from '@/stores/useConfigStore';
import { useAgentControlCenterStore } from '@/stores/useAgentControlCenterStore';
import { AgentFileReview } from './AgentFileReview';
import { AgentExecutionView } from './AgentExecutionView';
import { AgentImpactGraph } from './AgentImpactGraph';
import { AgentTaskBoard } from './AgentTaskBoard';

const VIEW_LABELS = {
  graph: 'agentImpact.map',
  file: 'agentImpact.byFile',
  agent: 'agentImpact.byAgent',
  radar: 'agentImpact.radar',
  timeline: 'agentImpact.timeline',
  map: 'agentControlCenter.details.hierarchy',
  analytics: 'agentImpact.analytics',
  tasks: 'agentImpact.tasks',
} as const satisfies Record<string, I18nKey>;
type View = keyof typeof VIEW_LABELS;
const VIEW_IDS = Object.keys(VIEW_LABELS) as View[];
const HISTORY_BATCH_SIZE = 24;

const ActivityCollector = React.memo(function ActivityCollector({ node, report }: {
  node: AgentNode;
  report: (id: string, activity: AgentImpactActivity) => void;
}) {
  const activity = useAgentImpactActivity(node);
  React.useEffect(() => report(node.id, activity), [activity, node.id, report]);
  return null;
});

export const AgentImpactPanel: React.FC<{
  snapshot: AgentHierarchySnapshot;
  executionStartedAt: number | null;
  initialView: 'graph' | 'tasks';
  onViewChange: (view: 'graph' | 'tasks') => void;
  onClose: () => void;
  onConversation: (node: AgentNode) => void;
  onDetails: (node: AgentNode) => void;
  onActivity: (node: AgentNode) => void;
}> = ({ snapshot, executionStartedAt, initialView, onViewChange, onClose, onConversation, onDetails, onActivity }) => {
  const { t } = useI18n();
  const [expanded, setExpanded] = React.useState(initialView === 'tasks');
  const [view, setView] = React.useState<View>(initialView);
  const [selected, setSelected] = React.useState<{ fileKey: string; changeId?: string } | null>(null);
  const [agentFilter, setAgentFilter] = React.useState<string | null>(null);
  const [activities, setActivities] = React.useState<ReadonlyMap<string, AgentImpactActivity>>(new Map());
  const [historyLimit, setHistoryLimit] = React.useState(HISTORY_BATCH_SIZE);
  const reviewStatuses = useAgentControlCenterStore((state) => state.reviewStatuses);
  const connected = useConfigStore((state) => state.isConnected);
  const scopeMode = useAgentControlCenterStore((state) => state.scopeMode);
  const timeFormatter = React.useMemo(() => new Intl.DateTimeFormat(getCurrentIntlLocale(), {
    dateStyle: 'short',
    timeStyle: 'medium',
  }), [t]);

  const reportActivity = React.useCallback((id: string, activity: AgentImpactActivity) => {
    setActivities((current) => current.get(id) === activity ? current : new Map(current).set(id, activity));
  }, []);

  const { byFile, byAgent, shared, changesBySession } = React.useMemo(() => {
    const changesBySession = new Map<string, AgentFileChange[]>();
    const changes: AgentFileChange[] = [];
    for (const [id, node] of snapshot.nodesById) {
      const includeAllSubagentChanges = node.isSubagent && (
        node.status === 'active' ||
        node.status === 'waiting' ||
        isAgentOutcomeInExecution(node, executionStartedAt)
      );
      const sessionChanges = (activities.get(id)?.changes ?? []).filter((change) =>
        includeAllSubagentChanges || isExecutionActivity(change.entry, executionStartedAt),
      );
      changesBySession.set(id, sessionChanges);
      for (const change of sessionChanges) changes.push(change);
    }
    changes.sort((a, b) => (a.entry.endTimestamp ?? a.entry.timestamp ?? 0) - (b.entry.endTimestamp ?? b.entry.timestamp ?? 0));
    return { ...groupAgentFileChanges(changes), changesBySession };
  }, [activities, executionStartedAt, snapshot.nodesById]);

  const selectedFile = selected ? byFile.get(selected.fileKey) : undefined;
  const nodes = [...snapshot.nodesById.values()];
  const historyNodes = nodes.filter((node, index) => index < historyLimit || node.id === agentFilter || activities.has(node.id)
    || (view === 'tasks' && (node.status === 'active' || node.status === 'waiting')));
  const failed = historyNodes.flatMap(({ id }) => {
    const activity = activities.get(id);
    return activity?.loadStatus === 'error' ? [activity] : [];
  });
  const loading = historyNodes.some(({ id }) => !activities.has(id) || activities.get(id)?.loadStatus === 'loading');
  const openReview = (change: AgentFileChange) => setSelected({ fileKey: change.fileKey, changeId: change.id });
  const expandLabel = t(expanded ? 'filesView.editor.exitFullscreen' : 'filesView.editor.fullscreen');

  const renderFileButton = (changes: AgentFileChange[], focusChange?: boolean) => {
    const change = changes[changes.length - 1];
    const label = getRelativeFilePath(change.path, change.directory);
    const allApproved = focusChange
      ? reviewStatuses[change.id] === 'approved'
      : changes.every((item) => reviewStatuses[item.id] === 'approved');
    const authors = !focusChange ? [...new Set(changes.map((item) =>
      snapshot.nodesById.get(item.sessionId)?.sessionTitle || item.agent,
    ))].join(' · ') : '';
    return (
      <Button key={change.fileKey} type="button" variant="ghost" size="sm"
        className="w-full min-w-0 justify-start"
        onClick={() => setSelected({ fileKey: change.fileKey, changeId: focusChange ? change.id : undefined })}
        title={label}
      >
        <Icon name="file-edit" className="size-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-start" dir="ltr">{label}</span>
        {allApproved ? <Icon name="check" className="size-3.5 shrink-0 text-status-success" aria-hidden /> : null}
        {authors ? <span dir="auto" title={authors} className="max-w-[35%] truncate text-muted-foreground">{authors}</span> : null}
        <span className="tabular-nums text-muted-foreground">{changes.length}</span>
      </Button>
    );
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent showCloseButton={false} fullWindow={expanded}
        layerClassName={expanded ? 'z-[90] p-0' : 'z-[90]'}
        backdropProps={{ className: 'z-[90]' }}
        className={cn('min-w-0 gap-0 overflow-hidden p-0', expanded ? 'h-full max-w-none' : 'h-[min(78vh,680px)] max-w-3xl')}
      >
        {historyNodes.map((node) => <ActivityCollector key={node.id} node={node} report={reportActivity} />)}
        <header className="flex shrink-0 items-center gap-1 border-b border-edge-muted px-2 py-1.5">
          <DialogTitle className="min-w-0 flex-1 truncate typography-ui-header">{t(view === 'tasks' ? 'agentImpact.tasks' : 'agentImpact.title')}</DialogTitle>
          {view === 'tasks' ? (
            <Select value={scopeMode} onValueChange={(value) => {
              if (value !== 'session' && value !== 'workspace') return;
              onViewChange('tasks');
              useAgentControlCenterStore.getState().setScopeMode(value);
            }}>
              <SelectTrigger aria-label={t('agentImpact.scope')} className="max-w-[35%]">
                <SelectValue>{t(scopeMode === 'session' ? 'agentImpact.currentSession' : 'agentImpact.workspace')}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="session">{t('agentImpact.currentSession')}</SelectItem>
                <SelectItem value="workspace">{t('agentImpact.workspace')}</SelectItem>
              </SelectContent>
            </Select>
          ) : null}
          <Select value={view} onValueChange={(value) => {
            if (!value) return;
            setView(value);
            setSelected(null);
          }}>
            <SelectTrigger aria-label={t('agentImpact.title')} className="max-w-[50%]">
              <SelectValue>{t(VIEW_LABELS[view])}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {VIEW_IDS.map((id) => <SelectItem key={id} value={id}>{t(VIEW_LABELS[id])}</SelectItem>)}
            </SelectContent>
          </Select>
          <ButtonTooltip label={expandLabel} side="bottom">
            <Button type="button" variant="ghost" size="icon" aria-label={expandLabel}
              aria-pressed={expanded} onClick={() => setExpanded(!expanded)}>
              <Icon name={expanded ? 'fullscreen-exit' : 'fullscreen'} className="size-4" aria-hidden />
            </Button>
          </ButtonTooltip>
          <ButtonTooltip label={t('dialog.common.actions.close')} side="bottom">
            <Button type="button" variant="ghost" size="icon" aria-label={t('dialog.common.actions.close')} onClick={onClose}>
              <Icon name="close" className="size-4" aria-hidden />
            </Button>
          </ButtonTooltip>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overlay-scrollbar-target p-3">
          {failed.length > 0 ? (
            <div className="mb-2 flex items-center gap-2 typography-meta text-muted-foreground">
              {t('agentControlCenter.activity.error')}
              <Button variant="outline" size="xs" onClick={() => failed.forEach((item) => item.reload())}>
                {t('agentControlCenter.activity.retry')}
              </Button>
            </div>
          ) : null}
          {selectedFile && selected ? (
            <AgentFileReview key={selected.fileKey} changes={selectedFile} initialChangeId={selected.changeId}
              snapshot={snapshot} onBack={() => setSelected(null)} onClose={onClose} onConversation={onConversation}
              onActivity={(sessionId) => {
                setSelected(null);
                setAgentFilter(sessionId);
                setView('timeline');
              }}
            />
          ) : view === 'graph' ? (
            <AgentImpactGraph
              snapshot={snapshot}
              activities={activities}
              executionStartedAt={executionStartedAt}
              reviewStatuses={reviewStatuses}
              onSelectFile={openReview}
              onSelectAgent={onDetails}
              onSelectConversation={onConversation}
            />
          ) : view === 'file' || view === 'agent' || view === 'radar' ? (
            <div className="mx-auto flex max-w-4xl flex-col gap-2">
              {loading ? <p role="status" className="typography-meta text-muted-foreground">{t('agentControlCenter.activity.loading')}</p> : null}
              {view === 'radar' ? (
                <>
                  <p className="typography-meta text-muted-foreground">{t('agentImpact.sharedExplanation')}</p>
                  {shared.length === 0 && !loading ? (
                    <p className="typography-meta text-muted-foreground">{t('agentControlCenter.activity.empty')}</p>
                  ) : null}
                  {shared.map(([key, changes]) => {
                    const overlap = findRecordedOverlap(changes);
                    return (
                      <section key={key} className="oc-tile rounded-lg p-2">
                        {renderFileButton(changes)}
                        {overlap.length > 0 ? (
                          <p className="px-2 typography-meta text-muted-foreground">{t('agentImpact.overlap', { lines: overlap.join(', ') })}</p>
                        ) : null}
                        {changes.map((change) => (
                          <button key={change.id} type="button" onClick={() => openReview(change)}
                            className="oc-tile-hover block w-full min-w-0 rounded px-2 py-1 text-start typography-meta"
                            title={change.entry.prompt?.text ?? undefined}>
                            <span dir="auto">{change.agent}</span>
                            <span className="block truncate text-muted-foreground" dir="auto">
                              {change.entry.prompt?.text ?? snapshot.nodesById.get(change.sessionId)?.assignedTask ?? t('common.unavailable')}
                            </span>
                            <span dir="ltr" className="block truncate tabular-nums text-muted-foreground">
                              {[change.entry.timestamp, change.entry.endTimestamp]
                                .map((time) => time === null ? t('common.unavailable') : timeFormatter.format(time)).join(' · ')}
                            </span>
                          </button>
                        ))}
                      </section>
                    );
                  })}
                </>
              ) : view === 'agent' ? (
                [...byAgent].map(([key, changes]) => {
                  const node = snapshot.nodesById.get(changes[0].sessionId);
                  const byPrompt = new Map<string, AgentFileChange[]>();
                  for (const change of changes) {
                    const promptId = change.entry.prompt?.id ?? '';
                    const group = byPrompt.get(promptId);
                    if (group) group.push(change);
                    else byPrompt.set(promptId, [change]);
                  }
                  return (
                    <section key={key} className="oc-tile min-w-0 rounded-lg p-2">
                      <h3 dir="auto" className="truncate px-2 typography-ui-label font-medium">{changes[0].agent} · {node?.sessionTitle}</h3>
                      {[...byPrompt].map(([promptId, prompted]) => (
                        <div key={promptId} className="mt-1">
                          <p dir="auto" className="truncate px-2 typography-meta text-muted-foreground">
                            {prompted[0].entry.prompt?.text ?? node?.assignedTask ?? t('common.unavailable')}
                          </p>
                          {[...groupAgentFileChanges(prompted).byFile.values()].map((file) => renderFileButton(file, true))}
                        </div>
                      ))}
                    </section>
                  );
                })
              ) : [...byFile.values()].map((file) => renderFileButton(file))}
              {!loading && byFile.size === 0 && view !== 'radar' ? (
                <p className="typography-meta text-muted-foreground">{t('agentImpact.noFiles')}</p>
              ) : null}
            </div>
          ) : view === 'tasks' ? (
            <>
              {!connected || loading ? (
                <p role="status" className="mb-3 typography-meta text-muted-foreground">
                  {t(!connected ? 'agentImpact.board.disconnected' : 'agentControlCenter.activity.loading')}
                </p>
              ) : null}
              <AgentTaskBoard snapshot={snapshot} activities={activities} executionStartedAt={executionStartedAt}
                changesBySession={changesBySession} reviewStatuses={reviewStatuses}
                onConversation={onConversation} onActivity={onActivity} onReview={openReview} />
            </>
          ) : (
            <AgentExecutionView key={view} view={view} snapshot={snapshot} activities={activities}
              executionStartedAt={executionStartedAt} agentFilter={agentFilter} onFilter={setAgentFilter}
              onDetails={onDetails} onConversation={onConversation} onReview={openReview} />
          )}
          {!selectedFile && historyNodes.length < nodes.length ? (
            <Button variant="outline" size="sm" className="mt-2" onClick={() => setHistoryLimit(historyLimit + HISTORY_BATCH_SIZE)}>
              {t('inlineComment.actions.showMore')}
            </Button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
};
