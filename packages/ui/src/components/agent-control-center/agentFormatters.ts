import type { AgentNode } from '@/lib/agentControlCenter/types';
import type { I18nKey, I18nParams } from '@/lib/i18n';

export type TranslateFn = (key: I18nKey, params?: I18nParams) => string;

export function formatAgentWaitingSummary(node: AgentNode, t: TranslateFn): string | null {
  const reason = node.waitingReason;
  if (!reason) return null;
  switch (reason.kind) {
    case 'permission': {
      const base = t('agentControlCenter.activity.waitingPermission', { action: reason.label });
      return reason.detail ? `${base} · ${reason.detail}` : base;
    }
    case 'form':
    case 'page':
      return t('agentControlCenter.activity.waitingForm', { title: reason.label });
    case 'retry': {
      const base = t('agentControlCenter.activity.retrying', { attempt: reason.attempt ?? 1 });
      return reason.label && !reason.label.startsWith('Retry #') ? `${base} · ${reason.label}` : base;
    }
  }
}

export function formatAgentOperationSummary(node: AgentNode, t: TranslateFn): string | null {
  const waitingSummary = node.status === 'waiting' ? formatAgentWaitingSummary(node, t) : null;
  if (waitingSummary) return waitingSummary;

  const operation = node.currentOperation;
  if (!operation) return null;

  switch (operation.kind) {
    case 'thinking':
      return t('agentControlCenter.status.active');
    case 'subagent': {
      const label = t('agentControlCenter.activity.spawningSubagent');
      return operation.count && operation.count > 1 ? `${label} (${operation.count})` : label;
    }
    case 'shell':
      return t('agentControlCenter.activity.shellCommand');
    case 'tool':
    case 'image':
    case 'retry':
    case 'permission':
    case 'form':
    case 'page':
      return operation.detail ? `${operation.label}: ${operation.detail}` : operation.label;
  }
}
