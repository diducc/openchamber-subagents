import React from 'react';
import { useShallow } from 'zustand/react/shallow';

import { Icon } from '@/components/icon/Icon';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { Button } from '@/components/ui/button';
import { ResizableSidebarColumn } from '@/components/ui/ResizableSidebarColumn';
import { SortableTabsStrip, type SortableTabsStripItem } from '@/components/ui/sortable-tabs-strip';
import { toast } from '@/components/ui';
import { useWidthAtLeast } from '@/hooks/useWidthAtLeast';
import type { AgentControlTab, AgentNode } from '@/lib/agentControlCenter/types';
import { useAgentControlCenterData } from '@/lib/agentControlCenter/useAgentControlCenterData';
import { useI18n } from '@/lib/i18n';
import { opencodeClient } from '@/lib/opencode/client';
import { cn } from '@/lib/utils';
import { useAgentControlCenterStore } from '@/stores/useAgentControlCenterStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { AgentActivityFeed } from './AgentActivityFeed';
import { AgentChatPane } from './AgentChatPane';
import { AgentDetailsPane } from './AgentDetailsPane';
import { AgentImpactPanel } from './AgentImpactPanel';
import { AgentStatusBadge } from './AgentStatusBadge';
import { AgentTreeSidebar } from './AgentTreeSidebar';

const SPLIT_BREAKPOINT_PX = 580;
const DEFAULT_SIDEBAR_WIDTH = 280;
const MIN_SIDEBAR_WIDTH = 200;
const MAX_SIDEBAR_WIDTH = 440;
const MIN_DETAIL_WIDTH = 340;

const clampSidebarWidth = (width: number): number => {
  if (!Number.isFinite(width)) return DEFAULT_SIDEBAR_WIDTH;
  return Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, Math.round(width)));
};

type AgentControlCenterProps = {
  standalone?: boolean;
  onClose?: () => void;
  fullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onOpenMainChat?: (node: AgentNode) => void;
  className?: string;
};

export const AgentControlCenter: React.FC<AgentControlCenterProps> = ({
  standalone = false,
  onClose,
  fullscreen = false,
  onToggleFullscreen,
  onOpenMainChat,
  className,
}) => {
  const { t } = useI18n();
  const isMobile = useUIStore((state) => state.isMobile);
  const [containerRef, wideEnough] = useWidthAtLeast<HTMLDivElement>(SPLIT_BREAKPOINT_PX, SPLIT_BREAKPOINT_PX);
  const wide = !isMobile && wideEnough;

  const { snapshot, treeItems, selectedNode, selectedUnavailable, isLoading } = useAgentControlCenterData();
  const {
    selectedSessionId,
    activeTab,
    sidebarWidth,
    selectAgent,
    setActiveTab,
    setSidebarWidth,
  } = useAgentControlCenterStore(
    useShallow((state) => ({
      selectedSessionId: state.selectedSessionId,
      activeTab: state.activeTab,
      sidebarWidth: state.sidebarWidth,
      selectAgent: state.selectAgent,
      setActiveTab: state.setActiveTab,
      setSidebarWidth: state.setSidebarWidth,
    })),
  );

  const [stoppingId, setStoppingId] = React.useState<string | null>(null);
  const [impactOpen, setImpactOpen] = React.useState(false);

  const fallbackNode = React.useMemo(() => {
    if (!wide || selectedSessionId !== null || selectedUnavailable) return null;
    const firstLive = treeItems.find(
      (item) => item.node.status === 'active' || item.node.status === 'waiting',
    )?.node;
    if (firstLive) return firstLive;
    return treeItems[0]?.node ?? snapshot.roots[0] ?? null;
  }, [selectedSessionId, selectedUnavailable, snapshot.roots, treeItems, wide]);

  const activeNode = selectedNode ?? fallbackNode;
  const showDetailOnCompact = selectedSessionId !== null;

  const tabItems = React.useMemo<SortableTabsStripItem[]>(() => [
    {
      id: 'chat',
      label: t('agentControlCenter.tabs.chat'),
      icon: <Icon name="chat-1" className="size-3.5" aria-hidden />,
    },
    {
      id: 'activity',
      label: t('agentControlCenter.tabs.activity'),
      icon: <Icon name="history" className="size-3.5" aria-hidden />,
    },
    {
      id: 'details',
      label: t('agentControlCenter.tabs.details'),
      icon: <Icon name="information" className="size-3.5" aria-hidden />,
    },
  ], [t]);

  const handleSelectNode = (node: AgentNode) => {
    selectAgent(node.id, node.directory);
  };

  const handleTabSelect = (id: string) => {
    if (id === 'chat' || id === 'activity' || id === 'details') {
      const nextTab: AgentControlTab = id;
      setActiveTab(nextTab);
    }
  };

  const handleStopAgent = async (node: AgentNode) => {
    setStoppingId(node.id);
    try {
      const interrupted = await opencodeClient.abortSession(node.id, node.directory);
      if (interrupted) {
        toast.success(t('agentControlCenter.actions.stopSuccess'));
      } else {
        toast.error(t('agentControlCenter.actions.stopError'));
      }
    } catch (error) {
      toast.error(t('agentControlCenter.actions.stopError'), {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setStoppingId((current) => (current === node.id ? null : current));
    }
  };

  const handleOpenMainChat = (node: AgentNode) => {
    if (onOpenMainChat) {
      onOpenMainChat(node);
      return;
    }
    useSessionUIStore.getState().setCurrentSession(node.id, node.directory);
    onClose?.();
  };

  const fullscreenLabel = t(fullscreen ? 'filesView.editor.exitFullscreen' : 'filesView.editor.fullscreen');
  const closeButton = onClose ? (
    <>
    {onToggleFullscreen ? (
      <ButtonTooltip label={fullscreenLabel} side="bottom">
        <Button type="button" variant="ghost" size="sm" onClick={onToggleFullscreen} aria-label={fullscreenLabel} className="oc-quiet-icon shrink-0 px-1.5">
          <Icon name={fullscreen ? 'fullscreen-exit' : 'fullscreen'} className="size-4" aria-hidden />
        </Button>
      </ButtonTooltip>
    ) : null}
    <ButtonTooltip label={t('agentControlCenter.actions.close')} side="bottom">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onClose}
        aria-label={t('agentControlCenter.actions.close')}
        className="oc-quiet-icon shrink-0 px-1.5"
      >
        <Icon name="close" className="size-4" aria-hidden />
      </Button>
    </ButtonTooltip>
    </>
  ) : null;

  const impactButton = (
    <ButtonTooltip label="Agent Impact" side="bottom">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => setImpactOpen(true)}
        aria-label="Open Agent Impact"
        className="oc-quiet-icon shrink-0"
      >
        <Icon name="git-branch" className="size-4" aria-hidden />
      </Button>
    </ButtonTooltip>
  );

  const renderDetailArea = () => {
    if (selectedUnavailable) {
      return (
        <div className="flex h-full min-h-0 flex-col">
          <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-edge-muted px-3">
            <div className="flex min-w-0 items-center gap-1.5">
              {!wide ? (
                <ButtonTooltip label={t('agentControlCenter.selection.backToList')} side="bottom">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => selectAgent(null)}
                    aria-label={t('agentControlCenter.selection.backToList')}
                    className="oc-quiet-icon shrink-0 px-1.5"
                  >
                    <Icon name="arrow-left" className="size-4" aria-hidden />
                  </Button>
                </ButtonTooltip>
              ) : null}
              <span className="truncate typography-ui-header font-medium text-foreground">
                {t('agentControlCenter.title')}
              </span>
            </div>
            {closeButton}
          </div>

          <div className="flex min-h-0 flex-1 items-center justify-center p-6">
            <div className="oc-tile flex max-w-md flex-col items-center gap-3 rounded-xl px-6 py-5 text-center">
              <Icon name="error-warning" className="size-7 text-status-warning" aria-hidden />
              <div className="space-y-1">
                <p className="typography-ui-label font-medium text-foreground">
                  {t('agentControlCenter.selection.unavailableTitle')}
                </p>
                <p className="typography-meta text-muted-foreground">
                  {t('agentControlCenter.selection.unavailableDescription')}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => selectAgent(null)}
              >
                <Icon name="arrow-left" className="size-3.5" aria-hidden />
                <span>{t('agentControlCenter.selection.backToList')}</span>
              </Button>
            </div>
          </div>
        </div>
      );
    }

    if (!activeNode) {
      return (
        <div className="flex h-full min-h-0 flex-col">
          {onClose ? (
            <div className="flex h-11 shrink-0 items-center justify-end border-b border-edge-muted px-3">
              {closeButton}
            </div>
          ) : null}
          <div className="flex min-h-0 flex-1 items-center justify-center p-6">
            <div className="flex max-w-md flex-col items-center gap-2 text-center">
              <Icon name="node-tree" className="size-8 text-muted-foreground" aria-hidden />
              <p className="typography-ui-label font-medium text-foreground">
                {t('agentControlCenter.selection.emptyTitle')}
              </p>
              <p className="typography-meta text-muted-foreground">
                {t('agentControlCenter.selection.emptyDescription')}
              </p>
            </div>
          </div>
        </div>
      );
    }

    const displayName = activeNode.kind === 'main' ? activeNode.sessionTitle : activeNode.agentName;
    const modelMeta = [activeNode.providerName, activeNode.modelName].filter(Boolean).join(' / ');
    const canStop = activeNode.status === 'active' || activeNode.status === 'waiting';
    const isStopping = stoppingId === activeNode.id;

    return (
      <div className="@container/acc-detail flex h-full min-h-0 flex-col">
        <header className={cn("flex shrink-0 items-center gap-2 border-b border-edge-muted px-3", wide ? "h-11 flex-nowrap" : "min-h-11 flex-wrap py-1")}>
          {!wide ? (
            <ButtonTooltip label={t('agentControlCenter.selection.backToList')} side="bottom">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => selectAgent(null)}
                aria-label={t('agentControlCenter.selection.backToList')}
                className="oc-quiet-icon shrink-0 px-1.5"
              >
                <Icon name="arrow-left" className="size-4" aria-hidden />
              </Button>
            </ButtonTooltip>
          ) : null}

          <div className="flex min-w-0 flex-1 items-center gap-2">
            <AgentStatusBadge status={activeNode.status} showLabel={wide} compact />
            <span
              dir="auto"
              title={displayName}
              className="oc-ui-start-align min-w-0 truncate typography-ui-header font-medium text-foreground"
            >
              {displayName}
            </span>
            {modelMeta ? (
              <span
                dir="ltr"
                title={modelMeta}
                className="hidden min-w-0 shrink-[2] truncate typography-micro text-muted-foreground @[520px]/acc-detail:inline"
              >
                {modelMeta}
              </span>
            ) : null}
          </div>

          {!wide ? closeButton : null}
          <div className={cn(wide ? 'contents' : 'flex w-full flex-wrap items-center gap-1')}>
          <SortableTabsStrip
            items={tabItems}
            activeId={activeTab}
            onSelect={handleTabSelect}
            variant="active-pill"
            intrinsicWidth
            inactiveTabsIconOnly={!wide}
            className="h-7 flex-none shrink-0"
          />

          <div className="flex shrink-0 items-center gap-1.5">
            {impactButton}
            {canStop ? (
              <ButtonTooltip label={t('agentControlCenter.actions.stop')} side="bottom">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isStopping}
                  onClick={() => void handleStopAgent(activeNode)}
                  aria-label={t('agentControlCenter.actions.stop')}
                  className="shrink-0"
                >
                  <Icon name="stop-large" className="size-3.5 text-status-error" aria-hidden />
                  <span className="hidden @[640px]/acc-detail:inline">
                    {t('agentControlCenter.actions.stop')}
                  </span>
                </Button>
              </ButtonTooltip>
            ) : null}

            <ButtonTooltip label={t('agentControlCenter.actions.openMain')} side="bottom">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleOpenMainChat(activeNode)}
                aria-label={t('agentControlCenter.actions.openMain')}
                className="shrink-0"
              >
                <Icon name="external-link" className="size-3.5" aria-hidden />
                <span className="hidden @[560px]/acc-detail:inline">
                  {t('agentControlCenter.actions.openMain')}
                </span>
              </Button>
            </ButtonTooltip>

            {wide ? closeButton : null}
          </div>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-hidden">
          {activeTab === 'chat' ? (
            <AgentChatPane
              node={activeNode}
              active
              onSelectAgent={(id, directory) => selectAgent(id, directory)}
            />
          ) : activeTab === 'activity' ? (
            <AgentActivityFeed
              node={activeNode}
              snapshot={snapshot}
              active
              onSelectAgent={(id, directory) => selectAgent(id, directory)}
            />
          ) : (
            <AgentDetailsPane
              node={activeNode}
              snapshot={snapshot}
              onSelectAgent={(id, directory) => selectAgent(id, directory)}
            />
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <div
        ref={containerRef}
        data-agent-control-center=""
        className={cn(
          'flex h-full min-h-0 w-full overflow-hidden bg-background text-foreground',
          standalone && 'flex-1',
          className,
        )}
      >
        {wide ? (
          <>
            <ResizableSidebarColumn
              width={sidebarWidth}
              onWidthChange={setSidebarWidth}
              clamp={clampSidebarWidth}
              defaultWidth={DEFAULT_SIDEBAR_WIDTH}
              minWidth={MIN_SIDEBAR_WIDTH}
              minContentWidth={MIN_DETAIL_WIDTH}
              label={t('agentControlCenter.title')}
              className="shadow-[inset_-0.5px_0_0_0_var(--oc-edge-strong)] rtl:shadow-[inset_0.5px_0_0_0_var(--oc-edge-strong)]"
            >
              <AgentTreeSidebar
                snapshot={snapshot}
                treeItems={treeItems}
                selectedSessionId={activeNode?.id ?? selectedSessionId}
                isLoading={isLoading}
                onSelectAgent={handleSelectNode}
                headerAction={impactButton}
              />
            </ResizableSidebarColumn>
            <div className="min-h-0 min-w-0 flex-1">{renderDetailArea()}</div>
          </>
        ) : (
          <div className="min-h-0 min-w-0 flex-1">
            {showDetailOnCompact ? (
              renderDetailArea()
            ) : (
              <AgentTreeSidebar
                snapshot={snapshot}
                treeItems={treeItems}
                selectedSessionId={selectedSessionId}
                isLoading={isLoading}
                onSelectAgent={handleSelectNode}
                headerAction={<>{impactButton}{closeButton}</>}
              />
            )}
          </div>
        )}
      </div>
      {impactOpen ? <AgentImpactPanel snapshot={snapshot} onClose={() => setImpactOpen(false)} /> : null}
    </>
  );
};
