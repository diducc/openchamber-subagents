import React from 'react';

import { ContextRing } from '@/components/layout/ContextRailUsage';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { clampPercent, resolveUsageTone } from '@/lib/quota';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { quotaScopeKey, useQuotaStore } from '@/stores/useQuotaStore';
import type { ProviderResult, QuotaProviderId, UsageWindow } from '@/types';

export type QuotaWindowEntry = {
  key: string;
  label: string;
  window: UsageWindow;
  remainingPercent: number | null;
};

const TONE_COLOR = {
  safe: 'var(--status-success)',
  warn: 'var(--status-warning)',
  critical: 'var(--status-error)',
} as const;

const PROVIDER_ID_ALIASES: Record<string, readonly QuotaProviderId[]> = {
  anthropic: ['claude'],
  claude: ['claude'],
  openai: ['codex', 'openai'],
  codex: ['codex', 'openai'],
  'github-copilot': ['github-copilot', 'github-copilot-addon'],
  copilot: ['github-copilot', 'github-copilot-addon'],
  opencode: ['opencode', 'opencode-go'],
  openrouter: ['openrouter'],
  deepseek: ['deepseek'],
  mistral: ['mistral'],
  xai: ['xai'],
  cursor: ['cursor'],
  deepinfra: ['deepinfra'],
  kilo: ['kilo'],
};

export function resolveRemainingPercent(window: UsageWindow): number | null {
  if (typeof window.remainingPercent === 'number' && Number.isFinite(window.remainingPercent)) {
    return clampPercent(window.remainingPercent);
  }
  if (typeof window.usedPercent === 'number' && Number.isFinite(window.usedPercent)) {
    return clampPercent(100 - window.usedPercent);
  }
  return null;
}

export function selectProviderQuotaResult(
  results: readonly ProviderResult[],
  activeProviderId: string | null | undefined,
): ProviderResult | null {
  const withWindows = results.filter(
    (item) => item.configured && item.usage && Object.keys(item.usage.windows).length > 0,
  );
  if (withWindows.length === 0) return null;
  if (activeProviderId) {
    const normalized = activeProviderId.toLowerCase();
    const candidates = PROVIDER_ID_ALIASES[normalized] ?? [normalized as QuotaProviderId];
    for (const candidate of candidates) {
      const match = withWindows.find((item) => item.providerId === candidate);
      if (match) return match;
    }
    const substringMatch = withWindows.find(
      (item) =>
        item.providerId.toLowerCase().includes(normalized) ||
        normalized.includes(item.providerId.toLowerCase()),
    );
    if (substringMatch) return substringMatch;
  }
  return withWindows[0];
}

export function formatUsageWindowLabel(key: string, windowSeconds: number | null): string {
  if (windowSeconds !== null && Number.isFinite(windowSeconds) && windowSeconds > 0) {
    if (windowSeconds >= 86400) {
      const days = Math.round(windowSeconds / 86400);
      return `${days}d`;
    }
    if (windowSeconds >= 3600) {
      const hours = Math.round(windowSeconds / 3600);
      return `${hours}h`;
    }
    const mins = Math.max(1, Math.round(windowSeconds / 60));
    return `${mins}m`;
  }
  return key;
}

export function pickPrimaryAndWeeklyWindows(
  result: ProviderResult,
): { primary: QuotaWindowEntry | null; weekly: QuotaWindowEntry | null; all: QuotaWindowEntry[] } {
  const entries: QuotaWindowEntry[] = Object.entries(result.usage?.windows ?? {}).map(([key, win]) => ({
    key,
    label: formatUsageWindowLabel(key, win.windowSeconds),
    window: win,
    remainingPercent: resolveRemainingPercent(win),
  }));
  if (entries.length === 0) return { primary: null, weekly: null, all: [] };

  const sortedByDuration = [...entries].sort((a, b) => {
    const secA = a.window.windowSeconds ?? (a.key.toLowerCase().includes('5h') ? 18000 : Number.MAX_SAFE_INTEGER);
    const secB = b.window.windowSeconds ?? (b.key.toLowerCase().includes('5h') ? 18000 : Number.MAX_SAFE_INTEGER);
    return secA - secB;
  });

  const primary =
    sortedByDuration.find((entry) => entry.key.toLowerCase().includes('5h') || entry.window.windowSeconds === 18000) ??
    sortedByDuration[0];

  const weekly =
    entries.find(
      (entry) =>
        entry.key !== primary.key &&
        ((entry.window.windowSeconds !== null && entry.window.windowSeconds >= 86400 * 5) ||
          /week|7d/i.test(entry.key)),
    ) ?? null;

  return { primary, weekly, all: sortedByDuration };
}

export const AgentProviderUsageWheel: React.FC<{
  providerId?: string | null;
}> = ({ providerId }) => {
  const { t } = useI18n();
  const [detailsOpen, setDetailsOpen] = React.useState(false);

  const scopeKey = quotaScopeKey(null, getRuntimeKey());
  const scope = useQuotaStore((state) => state.scopes[scopeKey]);
  const ensureLoadedForRuntime = useQuotaStore((state) => state.ensureLoadedForRuntime);
  const fetchProviderQuota = useQuotaStore((state) => state.fetchProviderQuota);
  const fetchAllQuotas = useQuotaStore((state) => state.fetchAllQuotas);

  React.useEffect(() => {
    void ensureLoadedForRuntime({ allProviders: true });
  }, [ensureLoadedForRuntime]);

  const result = React.useMemo(
    () => selectProviderQuotaResult(scope?.results ?? [], providerId),
    [providerId, scope?.results],
  );

  const { primary, weekly, all } = React.useMemo(
    () => (result ? pickPrimaryAndWeeklyWindows(result) : { primary: null, weekly: null, all: [] }),
    [result],
  );

  const remaining = primary?.remainingPercent ?? null;
  const usedForTone = remaining === null ? 0 : Math.max(0, 100 - remaining);
  const arcColor = remaining === null ? 'var(--muted-foreground)' : TONE_COLOR[resolveUsageTone(Math.round(usedForTone))];
  const isFetching = Boolean(
    scope?.isLoading || (result && scope?.isFetchingProvider?.[result.providerId]),
  );
  const titleLabel = result
    ? `${result.providerName}${result.planLabel ? ` · ${result.planLabel}` : ''}`
    : providerId || t('agentControlCenter.details.usage');

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => setDetailsOpen(true)}
            aria-label={primary ? `${titleLabel} ${primary.label}` : titleLabel}
            className="app-region-no-drag inline-flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-foreground transition-colors hover:bg-interactive-hover"
          >
            <ContextRing percent={remaining ?? 0} arcColor={arcColor} className="size-4" />
            <span dir="ltr" className="typography-meta whitespace-nowrap tabular-nums">
              {remaining === null ? '—' : `${Math.round(remaining)}%`}
            </span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <div className="flex flex-col gap-0.5 tabular-nums">
            <span className="font-medium text-foreground">{titleLabel}</span>
            {primary ? (
              <span className="typography-micro text-muted-foreground">
                {primary.label}: {remaining === null ? t('common.unavailable') : `${Math.round(remaining)}%`}
                {primary.window.resetAfterFormatted ? ` · ${primary.window.resetAfterFormatted}` : ''}
              </span>
            ) : (
              <span className="typography-micro text-muted-foreground">
                {isFetching ? t('agentControlCenter.activity.loading') : t('common.unavailable')}
              </span>
            )}
            {weekly ? (
              <span className="typography-micro text-muted-foreground">
                {weekly.label}: {weekly.remainingPercent === null ? t('common.unavailable') : `${Math.round(weekly.remainingPercent)}%`}
                {weekly.window.resetAfterFormatted ? ` · ${weekly.window.resetAfterFormatted}` : ''}
              </span>
            ) : null}
          </div>
        </TooltipContent>
      </Tooltip>

      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogContent className="max-w-md gap-3 p-4">
          <div className="flex items-center justify-between gap-2 pe-8">
            <DialogTitle className="min-w-0 flex-1 truncate typography-ui-header">{titleLabel}</DialogTitle>
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="shrink-0"
              disabled={isFetching}
              onClick={() => {
                if (result) void fetchProviderQuota(result.providerId, true);
                else void fetchAllQuotas();
              }}
            >
              <Icon name="refresh" className={isFetching ? 'size-3.5 animate-spin' : 'size-3.5'} aria-hidden />
            </Button>
          </div>
          {result?.accountLabel ? (
            <p className="typography-meta text-muted-foreground">{result.accountLabel}</p>
          ) : null}
          {all.length === 0 ? (
            <p className="typography-meta text-muted-foreground">{t('common.unavailable')}</p>
          ) : (
            <div className="space-y-2">
              {all.map((entry) => {
                const rem = entry.remainingPercent;
                const tone = rem === null ? 'var(--muted-foreground)' : TONE_COLOR[resolveUsageTone(Math.round(100 - rem))];
                return (
                  <div key={entry.key} className="oc-tile flex items-center justify-between gap-3 rounded-lg p-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate typography-ui-label font-medium">{entry.label}</p>
                      <p className="truncate typography-micro text-muted-foreground">
                        {[
                          entry.window.valueLabel,
                          entry.window.resetAfterFormatted ?? entry.window.resetAtFormatted,
                        ]
                          .filter(Boolean)
                          .join(' · ') || t('common.unavailable')}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 tabular-nums">
                      <ContextRing percent={rem ?? 0} arcColor={tone} className="size-4" />
                      <span dir="ltr" className="typography-meta font-medium">
                        {rem === null ? '—' : `${Math.round(rem)}%`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};
