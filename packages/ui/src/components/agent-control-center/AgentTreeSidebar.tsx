import React from 'react';
import { useShallow } from 'zustand/react/shallow';

import { formatTelemetryDuration, formatTelemetryTokens } from '@/components/chat/work-status/telemetry';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import type {
  AgentHierarchySnapshot,
  AgentNode,
  AgentSessionKind,
  AgentStatusFilter,
  AgentTreeItem,
} from '@/lib/agentControlCenter/types';
import { resolveAgentNodeLiveElapsedMs, useElapsedTicker } from '@/lib/agentControlCenter/useAgentControlCenterData';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useAgentControlCenterStore } from '@/stores/useAgentControlCenterStore';
import { AgentStatusBadge } from './AgentStatusBadge';
import { formatAgentOperationSummary } from './agentFormatters';

type SummaryPillConfig = {
  status: Exclude<AgentStatusFilter, 'all'>;
  labelKey: I18nKey;
  countClass: string;
  countOf: (snapshot: AgentHierarchySnapshot) => number;
};

const SUMMARY_PILLS: readonly SummaryPillConfig[] = [
  {
    status: 'active',
    labelKey: 'agentControlCenter.summary.active',
    countClass: 'text-status-info',
    countOf: (snapshot) => snapshot.summary.active,
  },
  {
    status: 'waiting',
    labelKey: 'agentControlCenter.summary.waiting',
    countClass: 'text-status-warning',
    countOf: (snapshot) => snapshot.summary.waiting,
  },
  {
    status: 'completed',
    labelKey: 'agentControlCenter.summary.completed',
    countClass: 'text-status-success',
    countOf: (snapshot) => snapshot.summary.completed,
  },
  {
    status: 'error',
    labelKey: 'agentControlCenter.summary.error',
    countClass: 'text-status-error',
    countOf: (snapshot) => snapshot.summary.error,
  },
];

const KIND_ICON = {
  main: 'chat-1',
  subagent: 'robot-2',
  workflow: 'flow-chart',
} satisfies Record<AgentSessionKind, IconName>;

const MAX_INDENT_DEPTH = 5;
const INDENT_STEP_PX = 14;
const BASE_PADDING_PX = 8;

const AgentNodeElapsed: React.FC<{ node: AgentNode }> = ({ node }) => {
  const isLive = node.status === 'active' || node.status === 'waiting';
  const now = useElapsedTicker(isLive);
  const elapsedMs = resolveAgentNodeLiveElapsedMs(node, now);
  if (elapsedMs === null) return null;
  return (
    <span dir="ltr" className="shrink-0 tabular-nums typography-micro text-muted-foreground">
      {formatTelemetryDuration(elapsedMs)}
    </span>
  );
};

const AgentTreeRow: React.FC<{
  item: AgentTreeItem;
  selected: boolean;
  onSelect: (node: AgentNode) => void;
  onToggleExpand: (sessionId: string) => void;
}> = ({ item, selected, onSelect, onToggleExpand }) => {
  const { t } = useI18n();
  const { node, depth, hasChildren, isExpanded, matchedViaDescendant } = item;
  const indentLevel = Math.min(depth, MAX_INDENT_DEPTH);
  const primaryTitle = node.kind === 'main' ? node.sessionTitle : node.agentName;
  const operationSummary = formatAgentOperationSummary(node, t);
  const modelMeta = [node.providerName, node.modelName].filter(Boolean).join(' / ');
  const subTitle = node.kind !== 'main' && node.sessionTitle !== node.agentName ? node.sessionTitle : null;
  const secondarySegments = [
    operationSummary,
    node.status === 'error' ? node.errorMessage : null,
    subTitle,
    modelMeta || null,
    node.isOrphanSubagent ? t('agentControlCenter.tree.orphanParent') : null,
  ].filter((segment): segment is string => Boolean(segment));
  const secondaryText = secondarySegments.join(' · ');

  const tooltipLines = [
    primaryTitle,
    subTitle,
    node.projectLabel,
    modelMeta,
    operationSummary,
    node.errorMessage,
  ].filter((line): line is string => Boolean(line));

  return (
    <div
      className={cn(
        'group/tree-row relative flex w-full min-w-0 items-start gap-1 rounded-md py-1.5 pe-2 transition-colors',
        selected
          ? 'oc-selected'
          : 'oc-tile-hover text-foreground',
      )}
      style={{ paddingInlineStart: `${indentLevel * INDENT_STEP_PX + BASE_PADDING_PX}px` }}
      data-agent-tree-row={node.id}
      data-agent-kind={node.kind}
    >
      {Array.from({ length: indentLevel }, (_, level) => (
        <span
          key={level}
          aria-hidden
          className="pointer-events-none absolute inset-y-0 border-s border-edge-muted"
          style={{ insetInlineStart: `${level * INDENT_STEP_PX + BASE_PADDING_PX + 7}px` }}
        />
      ))}

      {hasChildren ? (
        <button
          type="button"
          onClick={() => onToggleExpand(node.id)}
          aria-expanded={isExpanded}
          aria-label={t(isExpanded ? 'agentControlCenter.tree.collapse' : 'agentControlCenter.tree.expand')}
          className={cn(
            'relative z-10 mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-sm transition-colors',
            selected ? 'text-interactive-selection-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <Icon
            name="arrow-right-s"
            className={cn('size-3.5 transition-transform', isExpanded && 'rotate-90 rtl:-rotate-90')}
            aria-hidden
          />
        </button>
      ) : (
        <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center" aria-hidden>
          {depth > 0 ? (
            <Icon
              name="corner-down-right"
              className={cn('size-2.5 rtl:-scale-x-100', selected ? 'text-interactive-selection-foreground' : 'text-muted-foreground')}
            />
          ) : null}
        </span>
      )}

      <button
        type="button"
        onClick={() => onSelect(node)}
        aria-current={selected ? 'true' : undefined}
        title={tooltipLines.join('\n')}
        className="flex min-w-0 flex-1 flex-col gap-0.5 text-start"
      >
        <span className="flex w-full min-w-0 items-center gap-1.5">
          <AgentStatusBadge status={node.status} showLabel={false} compact />
          <Icon
            name={KIND_ICON[node.kind]}
            className={cn(
              'size-3.5 shrink-0',
              selected ? 'text-interactive-selection-foreground' : 'text-muted-foreground',
            )}
            aria-hidden
          />
          <span
            dir="auto"
            className={cn(
              'oc-ui-start-align min-w-0 flex-1 truncate typography-meta',
              node.kind === 'main' ? 'font-medium' : 'font-normal',
              selected
                ? 'text-interactive-selection-foreground'
                : matchedViaDescendant || node.isArchived
                  ? 'text-muted-foreground'
                  : 'text-foreground',
            )}
          >
            {primaryTitle}
          </span>
          {node.tokens && node.tokens.ownTotal > 0 ? (
            <span
              dir="ltr"
              className={cn(
                'oc-tile-inset shrink-0 rounded-full px-1.5 py-px tabular-nums typography-micro',
                selected ? 'text-interactive-selection-foreground' : 'text-muted-foreground',
              )}
            >
              {formatTelemetryTokens(node.tokens.ownTotal)}
            </span>
          ) : null}
          <AgentNodeElapsed node={node} />
        </span>

        {secondaryText ? (
          <span
            dir="auto"
            className={cn(
              'oc-ui-start-align w-full truncate ps-5 typography-micro',
              selected
                ? 'text-interactive-selection-foreground'
                : node.status === 'error' && node.errorMessage
                  ? 'text-[var(--status-error-text)]'
                  : node.status === 'waiting'
                    ? 'text-[var(--status-warning-text)]'
                    : 'text-muted-foreground',
            )}
          >
            {secondaryText}
          </span>
        ) : null}
      </button>
    </div>
  );
};

export const AgentTreeSidebar: React.FC<{
  snapshot: AgentHierarchySnapshot;
  treeItems: readonly AgentTreeItem[];
  selectedSessionId: string | null;
  isLoading: boolean;
  onSelectAgent: (node: AgentNode) => void;
  headerAction?: React.ReactNode;
  className?: string;
}> = ({
  snapshot,
  treeItems,
  selectedSessionId,
  isLoading,
  onSelectAgent,
  headerAction,
  className,
}) => {
  const { t } = useI18n();
  const [filtersOpen, setFiltersOpen] = React.useState(false);

  const {
    expandedIds,
    filters,
    toggleExpanded,
    expandIds,
    collapseAll,
    setStatusFilter,
    setProjectFilter,
    setRootSessionFilter,
    setSearchQuery,
    setShowArchived,
    setSubagentsOnly,
    resetFilters,
  } = useAgentControlCenterStore(
    useShallow((state) => ({
      expandedIds: state.expandedIds,
      filters: state.filters,
      toggleExpanded: state.toggleExpanded,
      expandIds: state.expandIds,
      collapseAll: state.collapseAll,
      setStatusFilter: state.setStatusFilter,
      setProjectFilter: state.setProjectFilter,
      setRootSessionFilter: state.setRootSessionFilter,
      setSearchQuery: state.setSearchQuery,
      setShowArchived: state.setShowArchived,
      setSubagentsOnly: state.setSubagentsOnly,
      resetFilters: state.resetFilters,
    })),
  );

  const expandableParentIds = React.useMemo(
    () => [...snapshot.childrenByParentId.keys()],
    [snapshot.childrenByParentId],
  );

  const hasAdvancedFilters = Boolean(
    filters.projectDirectory !== 'all'
    || filters.rootSessionId !== 'all'
    || filters.showArchived
    || filters.subagentsOnly,
  );
  const hasAnyFilter = Boolean(
    filters.status !== 'all'
    || filters.searchQuery.trim().length > 0
    || hasAdvancedFilters,
  );

  const selectedProjectLabel = filters.projectDirectory === 'all'
    ? t('agentControlCenter.filters.allProjects')
    : snapshot.projects.find((project) => project.directory === filters.projectDirectory)?.label
      ?? filters.projectDirectory;

  const selectedRootLabel = filters.rootSessionId === 'all'
    ? t('agentControlCenter.filters.allSessions')
    : snapshot.rootSessions.find((root) => root.id === filters.rootSessionId)?.label
      ?? filters.rootSessionId;

  return (
    <aside
      className={cn('flex h-full min-h-0 flex-col bg-background text-foreground', className)}
      aria-label={t('agentControlCenter.title')}
    >
      <div className="flex h-11 shrink-0 items-center gap-1.5 border-b border-edge-muted px-3">
        <Icon name="node-tree" className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <h2 className="min-w-0 flex-1 truncate typography-ui-header font-medium text-foreground">
          {t('agentControlCenter.title')}
        </h2>
        {expandableParentIds.length > 0 ? (
          <>
            <ButtonTooltip label={t('agentControlCenter.actions.expandAll')} side="bottom">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => expandIds(expandableParentIds)}
                aria-label={t('agentControlCenter.actions.expandAll')}
                className="oc-quiet-icon px-1.5"
              >
                <Icon name="expand-up-down" className="size-3.5" aria-hidden />
              </Button>
            </ButtonTooltip>
            <ButtonTooltip label={t('agentControlCenter.actions.collapseAll')} side="bottom">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={expandedIds.length === 0}
                onClick={collapseAll}
                aria-label={t('agentControlCenter.actions.collapseAll')}
                className="oc-quiet-icon px-1.5"
              >
                <Icon name="collapse-vertical" className="size-3.5" aria-hidden />
              </Button>
            </ButtonTooltip>
          </>
        ) : null}
        {headerAction}
      </div>

      <div className="flex shrink-0 flex-col gap-2 border-b border-edge-muted px-2.5 py-2">
        <div className="grid grid-cols-4 gap-1" role="group" aria-label={t('agentControlCenter.filters.allStatuses')}>
          {SUMMARY_PILLS.map((pill) => {
            const count = pill.countOf(snapshot);
            const active = filters.status === pill.status;
            return (
              <Button
                key={pill.status}
                type="button"
                variant="chip"
                size="xs"
                aria-pressed={active}
                onClick={() => setStatusFilter(active ? 'all' : pill.status)}
                className="h-auto flex-col items-center gap-0 px-1.5 py-1 tabular-nums"
              >
                <span
                  className={cn(
                    'typography-ui-label font-medium leading-tight',
                    active
                      ? 'text-interactive-selection-foreground'
                      : count > 0
                        ? pill.countClass
                        : 'text-muted-foreground',
                  )}
                >
                  {count}
                </span>
                <span
                  className={cn(
                    'max-w-full truncate typography-micro leading-tight',
                    active ? 'text-interactive-selection-foreground' : 'text-muted-foreground',
                  )}
                >
                  {t(pill.labelKey)}
                </span>
              </Button>
            );
          })}
        </div>

        <div className="flex min-w-0 items-center gap-1.5">
          <div className="relative min-w-0 flex-1">
            <Icon
              name="search"
              className="pointer-events-none absolute inset-s-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              inputSize="compact"
              value={filters.searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={t('agentControlCenter.filters.searchPlaceholder')}
              aria-label={t('agentControlCenter.filters.searchPlaceholder')}
              className="ps-7 pe-7 typography-meta"
            />
            {filters.searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={t('agentControlCenter.actions.clearFilters')}
                className="absolute inset-e-1.5 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
              >
                <Icon name="close" className="size-3.5" aria-hidden />
              </button>
            ) : null}
          </div>

          <ButtonTooltip label={t('agentControlCenter.filters.toggle')} side="bottom">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-pressed={filtersOpen}
              aria-label={t('agentControlCenter.filters.toggle')}
              onClick={() => setFiltersOpen((open) => !open)}
              className={cn(
                'relative shrink-0 px-2',
                filtersOpen
                  ? 'bg-interactive-selection text-interactive-selection-foreground hover:bg-interactive-selection hover:text-interactive-selection-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon name="filter-3" className="size-3.5" aria-hidden />
              {hasAdvancedFilters && !filtersOpen ? (
                <span className="absolute inset-e-1 top-1 size-1.5 rounded-full bg-[var(--status-info)]" aria-hidden />
              ) : null}
            </Button>
          </ButtonTooltip>
        </div>

        {filtersOpen ? (
          <div className="oc-tile flex flex-col gap-2 rounded-lg p-2">
            {snapshot.projects.length > 0 ? (
              <Select value={filters.projectDirectory} onValueChange={setProjectFilter}>
                <SelectTrigger className="w-full">
                  <SelectValue>{selectedProjectLabel}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('agentControlCenter.filters.allProjects')}</SelectItem>
                  {snapshot.projects.map((project) => (
                    <SelectItem key={project.directory} value={project.directory}>
                      <span className="flex min-w-0 items-center justify-between gap-2">
                        <span className="truncate" dir="auto">{project.label}</span>
                        <span className="shrink-0 tabular-nums typography-micro text-muted-foreground">
                          {project.totalCount}
                        </span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}

            {snapshot.rootSessions.length > 1 ? (
              <Select value={filters.rootSessionId} onValueChange={setRootSessionFilter}>
                <SelectTrigger className="w-full">
                  <SelectValue>{selectedRootLabel}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('agentControlCenter.filters.allSessions')}</SelectItem>
                  {snapshot.rootSessions.map((root) => (
                    <SelectItem key={root.id} value={root.id}>
                      <span className="flex min-w-0 items-center justify-between gap-2">
                        <span className="truncate" dir="auto">{root.label}</span>
                        {root.childCount > 0 ? (
                          <span className="shrink-0 tabular-nums typography-micro text-muted-foreground">
                            {root.childCount}
                          </span>
                        ) : null}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-0.5">
              <label className="flex cursor-pointer items-center gap-1.5 typography-micro text-foreground">
                <Checkbox
                  checked={filters.subagentsOnly}
                  onChange={setSubagentsOnly}
                  ariaLabel={t('agentControlCenter.filters.subagentsOnly')}
                />
                <span>{t('agentControlCenter.filters.subagentsOnly')}</span>
              </label>

              <label className="flex cursor-pointer items-center gap-1.5 typography-micro text-foreground">
                <Checkbox
                  checked={filters.showArchived}
                  onChange={setShowArchived}
                  ariaLabel={t('agentControlCenter.filters.showArchived')}
                />
                <span>{t('agentControlCenter.filters.showArchived')}</span>
              </label>
            </div>

            {expandableParentIds.length > 0 || hasAnyFilter ? (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {expandableParentIds.length > 0 ? (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => expandIds(expandableParentIds)}
                    >
                      {t('agentControlCenter.actions.expandAll')}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      disabled={expandedIds.length === 0}
                      onClick={collapseAll}
                    >
                      {t('agentControlCenter.actions.collapseAll')}
                    </Button>
                  </>
                ) : null}
                {hasAnyFilter ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={resetFilters}
                    className="ms-auto"
                  >
                    {t('agentControlCenter.actions.clearFilters')}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <ScrollableOverlay outerClassName="min-h-0 flex-1" className="px-1.5 py-2" disableHorizontal>
        {isLoading && snapshot.summary.total === 0 ? (
          <div className="flex h-full min-h-40 flex-col items-center justify-center gap-2 px-4 text-center">
            <Spinner className="size-5 text-muted-foreground" aria-hidden />
            <span className="typography-meta text-muted-foreground">
              {t('agentControlCenter.activity.loading')}
            </span>
          </div>
        ) : snapshot.summary.total === 0 ? (
          <div className="flex h-full min-h-48 flex-col items-center justify-center gap-2 px-4 text-center">
            <Icon name="robot-2" className="size-7 text-muted-foreground" aria-hidden />
            <p className="typography-ui-label font-medium text-foreground">
              {t('agentControlCenter.tree.emptyTitle')}
            </p>
            <p className="max-w-60 typography-meta text-muted-foreground">
              {t('agentControlCenter.tree.emptyDescription')}
            </p>
          </div>
        ) : treeItems.length === 0 ? (
          <div className="flex h-full min-h-48 flex-col items-center justify-center gap-2.5 px-4 text-center">
            <Icon name="search" className="size-6 text-muted-foreground" aria-hidden />
            <div className="space-y-1">
              <p className="typography-ui-label font-medium text-foreground">
                {t('agentControlCenter.tree.noMatchesTitle')}
              </p>
              <p className="max-w-60 typography-meta text-muted-foreground">
                {t('agentControlCenter.tree.noMatchesDescription')}
              </p>
            </div>
            {hasAnyFilter ? (
              <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
                {t('agentControlCenter.actions.clearFilters')}
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-0.5" aria-label={t('agentControlCenter.title')}>
            {treeItems.map((item) => (
              <AgentTreeRow
                key={item.node.id}
                item={item}
                selected={item.node.id === selectedSessionId}
                onSelect={onSelectAgent}
                onToggleExpand={toggleExpanded}
              />
            ))}
          </div>
        )}
      </ScrollableOverlay>
    </aside>
  );
};
