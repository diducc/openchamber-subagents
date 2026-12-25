import React from 'react';

import { DiffPreview } from '@/components/chat/message/parts/toolRow/DiffPreview';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import type { AgentFileChange } from '@/lib/agentControlCenter/agentImpact';
import type { AgentHierarchySnapshot, AgentNode } from '@/lib/agentControlCenter/types';
import { getCurrentIntlLocale, useI18n, type I18nKey } from '@/lib/i18n';
import { getRelativeFilePath } from '@/lib/path-utils';
import { useAgentControlCenterStore } from '@/stores/useAgentControlCenterStore';
import { useUIStore } from '@/stores/useUIStore';

const OPERATIONS = {
  added: 'diffView.change.new',
  modified: 'diffView.change.modified',
  deleted: 'diffView.change.deleted',
  renamed: 'diffView.change.renamed',
  write: 'agentControlCenter.activity.editing',
  patch: 'agentControlCenter.activity.editing',
} as const satisfies Record<AgentFileChange['operation'], I18nKey>;

export function AgentFileReview({ changes, initialChangeId, snapshot, onBack, onClose, onConversation, onActivity }: {
  changes: readonly AgentFileChange[];
  initialChangeId?: string;
  snapshot: AgentHierarchySnapshot;
  onBack: () => void;
  onClose: () => void;
  onConversation: (node: AgentNode) => void;
  onActivity: (sessionId: string) => void;
}) {
  const { t } = useI18n();
  const { editor } = useRuntimeAPIs();
  const [changeId, setChangeId] = React.useState(initialChangeId);
  const [failureId, setFailureId] = React.useState<string>();
  const reviewStatuses = useAgentControlCenterStore((state) => state.reviewStatuses);
  const setReviewStatus = useAgentControlCenterStore((state) => state.setReviewStatus);
  const change = changes.find((item) => item.id === changeId) ?? changes[changes.length - 1];
  if (!change) return null;
  const isApproved = reviewStatuses[change.id] === 'approved';

  const node = snapshot.nodesById.get(change.sessionId);
  const path = getRelativeFilePath(change.path, change.directory);
  const timeFormatter = new Intl.DateTimeFormat(getCurrentIntlLocale(), { dateStyle: 'short', timeStyle: 'medium' });
  const formatTime = (time: number | null) => time === null ? t('common.unavailable') : timeFormatter.format(time);
  const describeChange = (item: AgentFileChange) => [
    item.agent,
    snapshot.nodesById.get(item.sessionId)?.sessionTitle,
    item.entry.prompt?.text?.replace(/\s+/g, ' ').slice(0, 120),
    formatTime(item.entry.endTimestamp ?? item.entry.timestamp),
  ].filter(Boolean).join(' · ');

  const openFile = () => {
    if (editor) {
      void editor.openFile(change.path).catch(() => setFailureId(change.id));
    } else {
      useUIStore.getState().openContextFile(change.directory, change.path);
      onClose();
    }
  };
  const openNativeDiff = () => {
    if (!editor || !change.patch) return;
    setFailureId(undefined);
    void editor.openDiff('', change.path, `${path} · ${change.agent}`, {
      patch: change.patch,
      snapshot: 'recorded-patch',
    }).catch(() => setFailureId(change.id));
  };

  return (
    <article className="mx-auto flex max-w-5xl min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-edge-muted bg-muted/30 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onBack} className="shrink-0">
            <Icon name="arrow-left" className="me-1 size-3.5" aria-hidden />
            {t('chat.formDock.back')}
          </Button>
          <span className="oc-tile-inset shrink-0 rounded-full px-2 py-0.5 typography-micro font-medium">
            {t(OPERATIONS[change.operation])}
          </span>
          <h3 dir="ltr" title={path} className="min-w-0 truncate typography-ui-label font-semibold">
            {path}
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant={isApproved ? 'secondary' : 'outline'}
            size="sm"
            aria-pressed={isApproved}
            onClick={() => setReviewStatus(change.id, isApproved ? null : 'approved')}
            className="gap-1.5"
          >
            <Icon name="check" className={isApproved ? 'size-3.5 text-status-success' : 'size-3.5'} aria-hidden />
            {t('settings.account.storage.requests.approve')}
          </Button>
          {change.operation !== 'deleted' ? <Button variant="outline" size="sm" onClick={openFile}>{t('chat.toolPart.openFile')}</Button> : null}
          {editor && change.patch ? <Button variant="outline" size="sm" onClick={openNativeDiff}>{t('chat.toolPart.openFileDiff')}</Button> : null}
          {node ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => onConversation(node)}>{t('agentControlCenter.tabs.chat')}</Button>
              <Button variant="ghost" size="sm" onClick={() => onActivity(node.id)}>{t('agentControlCenter.tabs.activity')}</Button>
            </>
          ) : null}
        </div>
      </div>

      <Select value={change.id} onValueChange={(id) => setChangeId(id ?? undefined)}>
        <SelectTrigger aria-label={t('agentImpact.change')} className="max-w-full">
          <SelectValue><span className="truncate" dir="auto">{describeChange(change)}</span></SelectValue>
        </SelectTrigger>
        <SelectContent>
          {changes.map((item) => (
            <SelectItem key={item.id} value={item.id}>
              <span dir="auto" title={describeChange(item)} className="truncate">{describeChange(item)}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <dl className="grid gap-x-4 gap-y-1.5 rounded-xl border border-edge-muted bg-background/60 p-3 typography-meta sm:grid-cols-[auto_minmax(0,1fr)]">
        <dt className="text-muted-foreground">{t('agentControlCenter.details.sessionId')}</dt>
        <dd dir="ltr" className="break-all font-mono text-xs">{change.sessionId}</dd>
        <dt className="text-muted-foreground">{t('agentControlCenter.activity.promptReceived')}</dt>
        <dd dir="auto" className="whitespace-pre-wrap break-words">{change.entry.prompt?.text ?? t('common.unavailable')}</dd>
        {node?.isSubagent && !change.entry.prompt?.text && node.assignedTask ? (
          <>
            <dt className="text-muted-foreground">{t('agentControlCenter.details.task')}</dt>
            <dd dir="auto" className="break-words">{node.assignedTask}</dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">{t('agentImpact.change')}</dt>
        <dd>{t(OPERATIONS[change.operation])} · <span className="font-mono text-xs">{change.entry.toolName}</span></dd>
        <dt className="text-muted-foreground">{t('agentImpact.interval')}</dt>
        <dd dir="ltr" className="tabular-nums">{formatTime(change.entry.timestamp)} · {formatTime(change.entry.endTimestamp)}</dd>
      </dl>

      {changes.length > 1 ? (
        <p className="rounded-lg border border-edge-muted bg-muted/20 px-3 py-2 typography-meta text-muted-foreground">
          {t('agentImpact.sharedExplanation')}
        </p>
      ) : null}
      {failureId === change.id ? <p role="alert" className="typography-meta text-status-error">{t('agentImpact.editorError')}</p> : null}

      {change.patch ? (
        <div dir="ltr" className="min-w-0 overflow-hidden rounded-xl border border-edge-muted bg-background shadow-xs">
          <div className="flex items-center justify-between gap-2 border-b border-edge-muted bg-muted/30 px-3 py-1.5 typography-micro text-muted-foreground">
            <span className="font-medium text-foreground">{change.agent}</span>
            <span>{t('agentImpact.recordedDiff')}</span>
          </div>
          <div className="overflow-x-auto p-1">
            <DiffPreview diff={change.patch} diffViewMode="unified" />
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-edge-muted bg-muted/20 p-4 text-center typography-meta text-muted-foreground">
          {t('agentImpact.noDiff')}
        </div>
      )}
    </article>
  );
}
