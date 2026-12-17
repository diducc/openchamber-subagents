import React from 'react';

import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Spinner } from '@/components/ui/spinner';
import { useWaitingBlink } from '@/hooks/useDurationTicker';
import type { AgentControlStatus } from '@/lib/agentControlCenter/types';
import { agentStatusBadgeVariant } from '@/lib/agentControlCenter/useAgentControlCenterData';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';

type StatusPresentation = {
  icon: IconName;
  textClass: string;
  pillClass: string;
  labelKey: I18nKey;
};

const STATUS_PRESENTATION = {
  info: {
    icon: 'circle',
    textClass: 'text-status-info',
    pillClass: 'bg-[var(--status-info-background)] text-[var(--status-info-text)]',
    labelKey: 'agentControlCenter.status.active',
  },
  warning: {
    icon: 'timer',
    textClass: 'text-status-warning',
    pillClass: 'bg-[var(--status-warning-background)] text-[var(--status-warning-text)]',
    labelKey: 'agentControlCenter.status.waiting',
  },
  success: {
    icon: 'checkbox-circle',
    textClass: 'text-status-success',
    pillClass: 'bg-[var(--status-success-background)] text-[var(--status-success-text)]',
    labelKey: 'agentControlCenter.status.completed',
  },
  error: {
    icon: 'close-circle',
    textClass: 'text-status-error',
    pillClass: 'bg-[var(--status-error-background)] text-[var(--status-error-text)]',
    labelKey: 'agentControlCenter.status.error',
  },
  neutral: {
    icon: 'pause',
    textClass: 'text-muted-foreground',
    pillClass: 'oc-tile-inset text-muted-foreground',
    labelKey: 'agentControlCenter.status.idle',
  },
} satisfies Record<ReturnType<typeof agentStatusBadgeVariant>, StatusPresentation>;

export const AgentStatusBadge: React.FC<{
  status: AgentControlStatus;
  showLabel?: boolean;
  compact?: boolean;
  className?: string;
}> = ({ status, showLabel = true, compact = false, className }) => {
  const { t } = useI18n();
  const animated = useSessionDisplayStore((state) => state.animatedActivityIndicators);
  const waitingBlink = useWaitingBlink(status === 'waiting' && animated);
  const presentation = STATUS_PRESENTATION[agentStatusBadgeVariant(status)];
  const label = t(presentation.labelKey);
  const iconSize = compact ? 'size-3' : 'size-3.5';

  const mark = status === 'active' && animated ? (
    <Spinner className={cn(iconSize, 'text-status-info')} aria-hidden />
  ) : (
    <Icon
      name={presentation.icon}
      className={cn(iconSize, presentation.textClass, status === 'waiting' && waitingBlink)}
      aria-hidden
    />
  );

  if (!showLabel) {
    return (
      <span
        className={cn('inline-flex shrink-0 items-center justify-center', className)}
        aria-label={label}
        title={label}
        data-agent-status={status}
      >
        {mark}
      </span>
    );
  }

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full font-medium typography-micro',
        compact ? 'px-1.5 py-px' : 'px-2 py-0.5',
        presentation.pillClass,
        className,
      )}
      data-agent-status={status}
    >
      {mark}
      <span className="whitespace-nowrap">{label}</span>
    </span>
  );
};
