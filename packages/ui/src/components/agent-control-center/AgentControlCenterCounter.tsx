import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useWaitingBlink } from '@/hooks/useDurationTicker';
import { useActiveAgentsSummary } from '@/lib/agentControlCenter/useAgentControlCenterData';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useAgentControlCenterStore } from '@/stores/useAgentControlCenterStore';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';

export const AgentControlCenterCounter: React.FC<{
  onClick?: () => void;
  compact?: boolean;
  side?: 'top' | 'bottom';
  tooltip?: 'ui' | 'native';
  className?: string;
}> = ({ onClick, compact = false, side = 'bottom', tooltip = 'ui', className }) => {
  const { t } = useI18n();
  const { active, waiting, error } = useActiveAgentsSummary();
  const isOpen = useAgentControlCenterStore((state) => state.isOpen);
  const toggleControlCenter = useAgentControlCenterStore((state) => state.toggleControlCenter);
  const animated = useSessionDisplayStore((state) => state.animatedActivityIndicators);
  const waitingBlink = useWaitingBlink(waiting > 0 && animated);

  const isIdle = active === 0 && waiting === 0;
  const ariaLabel = t('agentControlCenter.counter.aria', { active: active + waiting });

  const handlePress = () => {
    if (onClick) {
      onClick();
      return;
    }
    toggleControlCenter();
  };

  const button = (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-pressed={isOpen}
          aria-label={ariaLabel}
          title={tooltip === 'native' ? ariaLabel : undefined}
          onClick={handlePress}
          className={cn(
            'app-region-no-drag gap-1.5 px-2 tabular-nums',
            isIdle ? 'text-muted-foreground hover:text-foreground' : 'text-foreground',
            isOpen && 'bg-interactive-selection text-interactive-selection-foreground hover:bg-interactive-selection hover:text-interactive-selection-foreground',
            className,
          )}
          data-agent-control-counter=""
        >
          {active > 0 ? (
            <>
              {animated ? (
                <Spinner className="size-3 text-status-info" aria-hidden />
              ) : (
                <span className="size-1.5 shrink-0 rounded-full bg-[var(--status-info)]" aria-hidden />
              )}
              <span dir="auto" className="typography-meta whitespace-nowrap">
                {compact ? active : t('agentControlCenter.counter.active', { count: active })}
              </span>
            </>
          ) : (
            <>
              <Icon
                name="robot-2"
                className={cn(
                  'size-3.5 shrink-0',
                  waiting > 0 ? 'text-status-warning' : error > 0 ? 'text-status-error' : undefined,
                )}
                aria-hidden
              />
              {waiting === 0 && !compact ? (
                <span className="typography-meta whitespace-nowrap">
                  {t('agentControlCenter.counter.idle')}
                </span>
              ) : null}
            </>
          )}
          {waiting > 0 ? (
            <span
              dir="auto"
              className={cn(
                'inline-flex items-center gap-1 rounded-full bg-[var(--status-warning-background)] px-1.5 py-px typography-micro font-medium text-[var(--status-warning-text)]',
                waitingBlink,
              )}
            >
              <Icon name="timer" className="size-3 shrink-0 text-status-warning" aria-hidden />
              <span>{compact ? waiting : t('agentControlCenter.counter.waiting', { count: waiting })}</span>
            </span>
          ) : null}
        </Button>
  );

  if (tooltip === 'native') {
    return button;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side={side} sideOffset={6}>{ariaLabel}</TooltipContent>
    </Tooltip>
  );
};
