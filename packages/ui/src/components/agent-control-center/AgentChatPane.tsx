import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { Button } from '@/components/ui/button';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { ChatView } from '@/components/views/ChatView';
import type { AgentNode } from '@/lib/agentControlCenter/types';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';

export const AgentChatPane: React.FC<{
  node: AgentNode;
  active: boolean;
  onSelectAgent: (sessionId: string, directory: string | null) => void;
  className?: string;
}> = ({ node, active, onSelectAgent, className }) => {
  const { t } = useI18n();
  const allowPromptingSubagentSessions = useUIStore((state) => state.allowPromptingSubagentSessions);
  const setAllowPromptingSubagentSessions = useUIStore((state) => state.setAllowPromptingSubagentSessions);

  const canToggleDirectPrompt = node.isSubagent && !node.isOperatorChild;
  const effectiveReadOnly = node.isSubagent ? (node.isOperatorChild || !allowPromptingSubagentSessions) : false;

  const bannerText = node.isOperatorChild
    ? t('agentControlCenter.chat.readOnlyOperatorNotice')
    : effectiveReadOnly
      ? t('agentControlCenter.chat.readOnlySubagentNotice', { name: node.agentName })
      : t('agentControlCenter.chat.directPromptEnabledNotice', { name: node.agentName });

  return (
    <div className={cn('flex h-full min-h-0 flex-col', className)} data-agent-chat-pane={node.id}>
      {node.isSubagent ? (
        <div
          className={cn(
            'flex shrink-0 items-center gap-2 border-b border-edge-muted px-3 py-1.5',
            effectiveReadOnly
              ? 'oc-tile text-muted-foreground'
              : 'bg-[var(--status-info-background)] text-[var(--status-info-text)]',
          )}
          role="status"
        >
          <Icon
            name={effectiveReadOnly ? 'lock' : 'lock-unlock'}
            className={cn('size-3.5 shrink-0', effectiveReadOnly ? 'text-muted-foreground' : 'text-status-info')}
            aria-hidden
          />
          <span dir="auto" className="oc-ui-start-align min-w-0 flex-1 truncate typography-meta">
            {bannerText}
          </span>
          {effectiveReadOnly ? (
            <span className="oc-tile-inset shrink-0 rounded-full px-2 py-px typography-micro text-muted-foreground">
              {t('agentControlCenter.chat.readOnlyBadge')}
            </span>
          ) : null}
          {canToggleDirectPrompt ? (
            <ButtonTooltip
              label={t('settings.openchamber.visual.field.allowPromptingSubagentSessions')}
              side="bottom"
            >
              <Button
                type="button"
                variant="ghost"
                size="xs"
                aria-pressed={allowPromptingSubagentSessions}
                aria-label={t('settings.openchamber.visual.field.allowPromptingSubagentSessions')}
                onClick={() => setAllowPromptingSubagentSessions(!allowPromptingSubagentSessions)}
                className="oc-quiet-icon shrink-0 px-1.5"
              >
                <Icon name={allowPromptingSubagentSessions ? 'lock' : 'lock-unlock'} className="size-3.5" aria-hidden />
              </Button>
            </ButtonTooltip>
          ) : null}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-hidden">
        <ErrorBoundary key={node.id}>
          <ChatView
            active={active}
            readOnly={effectiveReadOnly}
            isolateMainSession
            pinnedSession={{ sessionId: node.id, directory: node.directory }}
            onOpenPinnedSession={(id, dir) => onSelectAgent(id, dir)}
          />
        </ErrorBoundary>
      </div>
    </div>
  );
};
