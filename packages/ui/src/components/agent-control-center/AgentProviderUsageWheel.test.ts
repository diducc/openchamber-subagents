import { describe, expect, test } from 'bun:test';

import type { ProviderResult, UsageWindow } from '@/types';
import { pickPrimaryAndWeeklyWindows, selectProviderQuotaResult } from './AgentProviderUsageWheel';

const makeWindow = (overrides: Partial<UsageWindow> = {}): UsageWindow => ({
  usedPercent: 25,
  remainingPercent: 75,
  windowSeconds: 18000,
  resetAfterSeconds: 3600,
  resetAt: null,
  resetAtFormatted: null,
  resetAfterFormatted: '1h 0m',
  ...overrides,
});

const makeProviderResult = (overrides: Partial<ProviderResult> = {}): ProviderResult => ({
  providerId: 'claude',
  providerName: 'Claude',
  ok: true,
  configured: true,
  usage: {
    windows: {
      '5h': makeWindow({ windowSeconds: 18000, remainingPercent: 80, usedPercent: 20 }),
      '7d': makeWindow({ windowSeconds: 604800, remainingPercent: 60, usedPercent: 40, resetAfterFormatted: '3d' }),
    },
  },
  fetchedAt: 1000,
  ...overrides,
});

describe('AgentProviderUsageWheel helpers', () => {
  test('selects matching quota provider for active OpenCode providerId', () => {
    const claude = makeProviderResult({ providerId: 'claude', providerName: 'Claude' });
    const codex = makeProviderResult({ providerId: 'codex', providerName: 'Codex' });

    expect(selectProviderQuotaResult([codex, claude], 'anthropic')?.providerId).toBe('claude');
    expect(selectProviderQuotaResult([claude, codex], 'openai')?.providerId).toBe('codex');
    expect(selectProviderQuotaResult([codex, claude], 'unknown')?.providerId).toBe('codex');
  });

  test('picks 5h / shortest session window as primary and 7d as weekly', () => {
    const result = makeProviderResult({
      providerId: 'claude',
      usage: {
        windows: {
          weekly: makeWindow({ windowSeconds: 604800, usedPercent: 35, remainingPercent: null }),
          '5h': makeWindow({ windowSeconds: 18000, usedPercent: 15, remainingPercent: null }),
        },
      },
    });

    const { primary, weekly, all } = pickPrimaryAndWeeklyWindows(result);
    expect(primary?.key).toBe('5h');
    expect(primary?.remainingPercent).toBe(85);
    expect(weekly?.key).toBe('weekly');
    expect(weekly?.remainingPercent).toBe(65);
    expect(all.map((entry) => entry.key)).toEqual(['5h', 'weekly']);
  });
});
