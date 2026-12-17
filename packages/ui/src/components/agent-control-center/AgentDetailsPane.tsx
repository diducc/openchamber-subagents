import React from 'react';

import { formatCost } from '@/components/chat/work-status/subagentCost';
import { formatTelemetryDuration, formatTelemetryTokens } from '@/components/chat/work-status/telemetry';
import { Icon } from '@/components/icon/Icon';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import type { AgentHierarchySnapshot, AgentNode } from '@/lib/agentControlCenter/types';
import { resolveAgentNodeLiveElapsedMs, useElapsedTicker } from '@/lib/agentControlCenter/useAgentControlCenterData';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { AgentStatusBadge } from './AgentStatusBadge';
import { formatAgentOperationSummary, formatAgentWaitingSummary } from './agentFormatters';

const DetailsSection: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section>
    <h3 className="mb-1.5 px-1 typography-meta font-medium text-muted-foreground">{title}</h3>
    <div className="oc-tile divide-y divide-[var(--oc-edge-muted)] rounded-xl">
      {children}
    </div>
  </section>
);

const DetailsRow: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-3.5 py-2.5">
    <span className="shrink-0 typography-meta text-muted-foreground">{label}</span>
    <div className="min-w-0 flex-1 text-end typography-ui-label text-foreground">{children}</div>
  </div>
);

const DetailsElapsedValue: React.FC<{ node: AgentNode }> = ({ node }) => {
  const isLive = node.status === 'active' || node.status === 'waiting';
  const now = useElapsedTicker(isLive);
  const elapsedMs = resolveAgentNodeLiveElapsedMs(node, now);
  if (elapsedMs === null) {
    return <span className="text-muted-foreground">—</span>;
  }
  return (
    <span dir="ltr" className="tabular-nums">
      {formatTelemetryDuration(elapsedMs)}
    </span>
  );
};

export const AgentDetailsPane: React.FC<{
  node: AgentNode;
  snapshot: AgentHierarchySnapshot;
  onSelectAgent: (sessionId: string, directory: string | null) => void;
  className?: string;
}> = ({ node, snapshot, onSelectAgent, className }) => {
  const { t } = useI18n();

  const parentNode = node.parentId ? snapshot.nodesById.get(node.parentId) ?? null : null;
  const childNodes = snapshot.childrenByParentId.get(node.id) ?? [];
  const waitingSummary = formatAgentWaitingSummary(node, t);
  const operationSummary = formatAgentOperationSummary(node, t);
  const unavailableText = t('agentControlCenter.details.unavailable');

  return (
    <ScrollableOverlay
      outerClassName={cn('min-h-0 flex-1', className)}
      className="px-4 py-4"
      disableHorizontal
      data-agent-details-pane={node.id}
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-5">
        <DetailsSection title={t('agentControlCenter.details.identity')}>
          <DetailsRow label={t('agentControlCenter.details.agentName')}>
            <span dir="auto" className="break-words">{node.agentName}</span>
          </DetailsRow>
          <DetailsRow label={t('agentControlCenter.details.sessionTitle')}>
            <span dir="auto" className="break-words">{node.sessionTitle}</span>
          </DetailsRow>
          <DetailsRow label={t('agentControlCenter.details.kind')}>
            <span>{t(`agentControlCenter.kind.${node.kind}`)}</span>
          </DetailsRow>
          <DetailsRow label={t('agentControlCenter.details.project')}>
            {node.projectLabel || node.directory ? (
              <div className="flex flex-col items-end gap-0.5">
                {node.projectLabel ? <span dir="auto">{node.projectLabel}</span> : null}
                {node.directory ? (
                  <span dir="ltr" className="max-w-full break-all font-mono typography-micro text-muted-foreground">
                    {node.directory}
                  </span>
                ) : null}
              </div>
            ) : (
              <span className="text-muted-foreground">{unavailableText}</span>
            )}
          </DetailsRow>
          <DetailsRow label={t('agentControlCenter.details.sessionId')}>
            <span dir="ltr" className="select-all break-all font-mono typography-micro">
              {node.id}
            </span>
          </DetailsRow>
          <DetailsRow label={t('agentControlCenter.details.model')}>
            <span dir="ltr" className={cn(!node.modelName && 'text-muted-foreground')}>
              {node.modelName ?? unavailableText}
            </span>
          </DetailsRow>
          <DetailsRow label={t('agentControlCenter.details.provider')}>
            <span dir="auto" className={cn(!node.providerName && 'text-muted-foreground')}>
              {node.providerName ?? unavailableText}
            </span>
          </DetailsRow>
        </DetailsSection>

        <DetailsSection title={t('agentControlCenter.details.execution')}>
          <DetailsRow label={t('agentControlCenter.details.status')}>
            <div className="flex flex-col items-end gap-1">
              <AgentStatusBadge status={node.status} />
              {waitingSummary ? (
                <span dir="auto" className="typography-micro text-[var(--status-warning-text)]">
                  {waitingSummary}
                </span>
              ) : null}
            </div>
          </DetailsRow>
          <DetailsRow label={t('agentControlCenter.details.task')}>
            {node.assignedTask ? (
              <span dir="auto" className="whitespace-pre-wrap break-words">{node.assignedTask}</span>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </DetailsRow>
          <DetailsRow label={t('agentControlCenter.details.currentOperation')}>
            {operationSummary ? (
              <span dir="auto" className="break-words">{operationSummary}</span>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </DetailsRow>
          <DetailsRow label={t('agentControlCenter.details.elapsed')}>
            <DetailsElapsedValue node={node} />
          </DetailsRow>
          {node.errorMessage ? (
            <DetailsRow label={t('agentControlCenter.details.error')}>
              <span
                dir="auto"
                className="inline-block max-w-full whitespace-pre-wrap break-words rounded-md bg-[var(--status-error-background)] px-2.5 py-1 text-start typography-meta text-[var(--status-error-text)]"
              >
                {node.errorMessage}
              </span>
            </DetailsRow>
          ) : null}
        </DetailsSection>

        <DetailsSection title={t('agentControlCenter.details.usage')}>
          {node.tokens ? (
            <>
              <DetailsRow label={t('agentControlCenter.details.tokens')}>
                <div className="flex flex-col items-end gap-0.5 tabular-nums">
                  <span dir="ltr" className="font-medium">
                    {formatTelemetryTokens(node.tokens.ownTotal)}
                  </span>
                  <span dir="ltr" className="typography-micro text-muted-foreground">
                    {t('agentControlCenter.details.tokensBreakdown', {
                      input: formatTelemetryTokens(node.tokens.input),
                      output: formatTelemetryTokens(node.tokens.output),
                      reasoning: formatTelemetryTokens(node.tokens.reasoning),
                    })}
                  </span>
                  {node.tokens.cacheRead > 0 || node.tokens.cacheWrite > 0 ? (
                    <span dir="ltr" className="typography-micro text-muted-foreground">
                      {t('agentControlCenter.details.cacheTokens', {
                        read: formatTelemetryTokens(node.tokens.cacheRead),
                        write: formatTelemetryTokens(node.tokens.cacheWrite),
                      })}
                    </span>
                  ) : null}
                </div>
              </DetailsRow>
              <DetailsRow label={t('agentControlCenter.details.cost')}>
                {node.tokens.cost !== null && node.tokens.cost > 0 ? (
                  <span dir="ltr" className="tabular-nums">{formatCost(node.tokens.cost)}</span>
                ) : (
                  <span className="text-muted-foreground">{unavailableText}</span>
                )}
              </DetailsRow>
            </>
          ) : (
            <DetailsRow label={t('agentControlCenter.details.tokens')}>
              <span className="text-muted-foreground">{unavailableText}</span>
            </DetailsRow>
          )}
        </DetailsSection>

        <DetailsSection title={t('agentControlCenter.details.hierarchy')}>
          <DetailsRow label={t('agentControlCenter.details.parent')}>
            {parentNode ? (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => onSelectAgent(parentNode.id, parentNode.directory)}
                  className="oc-tile-inset oc-tile-hover inline-flex max-w-full items-center gap-1.5 rounded-md px-2 py-1 text-start transition-colors"
                >
                  <AgentStatusBadge status={parentNode.status} showLabel={false} compact />
                  <span dir="auto" className="min-w-0 truncate typography-meta font-medium text-foreground">
                    {parentNode.kind === 'main' ? parentNode.sessionTitle : parentNode.agentName}
                  </span>
                  <Icon name="arrow-right-s" className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                </button>
              </div>
            ) : node.isOrphanSubagent ? (
              <span dir="auto" className="text-muted-foreground">
                {node.parentTitle ?? t('agentControlCenter.tree.orphanParent')}
              </span>
            ) : (
              <span className="text-muted-foreground">{t('agentControlCenter.details.noParent')}</span>
            )}
          </DetailsRow>

          <DetailsRow label={t('agentControlCenter.details.children')}>
            {childNodes.length === 0 ? (
              <span className="text-muted-foreground">{t('agentControlCenter.details.noChildren')}</span>
            ) : (
              <div className="flex flex-col items-end gap-1.5">
                {childNodes.map((child) => (
                  <button
                    key={child.id}
                    type="button"
                    onClick={() => onSelectAgent(child.id, child.directory)}
                    className="oc-tile-inset oc-tile-hover inline-flex w-full max-w-sm items-center gap-1.5 rounded-md px-2.5 py-1.5 text-start transition-colors"
                  >
                    <AgentStatusBadge status={child.status} showLabel={false} compact />
                    <Icon
                      name={child.kind === 'workflow' ? 'flow-chart' : 'robot-2'}
                      className="size-3.5 shrink-0 text-muted-foreground"
                      aria-hidden
                    />
                    <span dir="auto" className="min-w-0 flex-1 truncate typography-meta text-foreground">
                      <span className="font-medium">{child.agentName}</span>
                      {child.sessionTitle && child.sessionTitle !== child.agentName ? (
                        <span className="text-muted-foreground"> · {child.sessionTitle}</span>
                      ) : null}
                    </span>
                    {child.modelName ? (
                      <span dir="ltr" className="max-w-28 shrink-0 truncate typography-micro text-muted-foreground">
                        {child.modelName}
                      </span>
                    ) : null}
                    <Icon name="arrow-right-s" className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  </button>
                ))}
              </div>
            )}
          </DetailsRow>
        </DetailsSection>
      </div>
    </ScrollableOverlay>
  );
};
