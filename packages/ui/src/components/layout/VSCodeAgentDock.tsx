import React from 'react';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { ChatView } from '@/components/views/ChatView';
import { useAgentControlCenterStore } from '@/stores/useAgentControlCenterStore';
import { useOnDemandComponent } from '@/hooks/useOnDemandComponent';
import { useUIStore } from '@/stores/useUIStore';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { RunOverview } from '@/components/multirun/RunOverview';
import { WORK_STATUS_COLUMN_WIDTH } from '@/components/chat/work-status/useWorkStatusVisibility';
import { beginLayoutAnimation } from '@/lib/layoutAnimation';
import { useLayoutAnimationMs } from '@/hooks/useLayoutAnimationMs';
import { setChatCovered, setWorkStatusHost, useRightSlotStore } from './rightSlot';

const loadAgentControlCenter = () => import('@/components/agent-control-center/AgentControlCenter').then((m) => m.AgentControlCenter);

export const VSCodeChatArea: React.FC<{ active: boolean; dockAllowed: boolean }> = ({ active, dockAllowed }) => {
  const { t } = useI18n();
  const runOverviewOpen = useUIStore((state) => state.runOverviewKey !== null);
  const reserved = useRightSlotStore((state) => state.workStatusReserved);
  const dockOpen = useAgentControlCenterStore((state) => dockAllowed && state.isOpen && !state.isFullscreen);
  const closeDock = useAgentControlCenterStore((state) => state.closeControlCenter);
  const toggleFullscreen = useAgentControlCenterStore((state) => state.toggleFullscreen);
  const fits = useUIStore((state) => state.workStatusPanelFits);
  const AgentDock = useOnDemandComponent(dockOpen, loadAgentControlCenter, closeDock);
  const floatingDock = dockOpen && (!fits || runOverviewOpen);
  const layoutAnimationMs = useLayoutAnimationMs();
  React.useEffect(() => {
    setChatCovered(runOverviewOpen);
    return () => setChatCovered(false);
  }, [runOverviewOpen]);
  const column = (reserved || (dockOpen && fits)) && !runOverviewOpen;
  const columnRef = React.useRef(column);
  React.useLayoutEffect(() => {
    if (columnRef.current === column) return;
    columnRef.current = column;
    beginLayoutAnimation(layoutAnimationMs);
  }, [column, layoutAnimationMs]);

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden" data-chat-area="true">
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <ErrorBoundary><ChatView active={active} /></ErrorBoundary>
        <ErrorBoundary><RunOverview /></ErrorBoundary>
      </div>
      <div className={cn('h-full shrink-0 overflow-clip transition-[width] motion-reduce:transition-none', floatingDock ? 'pointer-events-none absolute inset-y-0 inset-e-0 z-30 max-w-full' : 'relative')} style={{ width: column || floatingDock ? WORK_STATUS_COLUMN_WIDTH : 0, transitionDuration: `${layoutAnimationMs}ms` }}>
        <div className={cn('absolute inset-y-0 inset-e-0 flex flex-col', dockOpen && 'w-full')}>
          <div ref={setWorkStatusHost} className={cn('flex min-h-0', dockOpen ? 'max-h-[45%] flex-col [&>*]:pointer-events-auto' : 'h-full', runOverviewOpen && 'invisible')} />
          {dockOpen && AgentDock ? <aside aria-label={t('agentControlCenter.title')} data-agent-center-dock="" className="oc-panel-edge pointer-events-auto relative ms-1 me-1.5 mb-2 flex min-h-0 h-[55%] flex-col overflow-hidden rounded-[calc(10px*var(--oc-corners,1))] bg-background"><ErrorBoundary><AgentDock onClose={closeDock} onToggleFullscreen={toggleFullscreen} /></ErrorBoundary></aside> : null}
        </div>
      </div>
    </div>
  );
};
