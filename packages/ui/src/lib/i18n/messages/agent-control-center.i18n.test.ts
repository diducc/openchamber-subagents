import { describe, expect, test } from 'bun:test';

import { agentControlCenterI18n } from './agent-control-center.i18n';
import { dict as arDict } from './ar';
import { dict as deDict } from './de';
import { dict as enDict } from './en';
import { dict as esDict } from './es';
import { dict as frDict } from './fr';
import { dict as glDict } from './gl';
import { dict as heDict } from './he';
import { dict as itDict } from './it';
import { dict as jaDict } from './ja';
import { dict as koDict } from './ko';
import { dict as nlDict } from './nl';
import { dict as plDict } from './pl';
import { dict as ptBrDict } from './pt-BR';
import { dict as trDict } from './tr';
import { dict as ukDict } from './uk';
import { dict as zhCnDict } from './zh-CN';
import { dict as zhTwDict } from './zh-TW';

const ALL_LOCALES = [
  'en',
  'de',
  'fr',
  'nl',
  'es',
  'pt-BR',
  'ja',
  'ko',
  'pl',
  'uk',
  'zh-CN',
  'zh-TW',
  'tr',
  'ar',
  'he',
  'it',
  'gl',
] as const;

type SupportedLocale = (typeof ALL_LOCALES)[number];

const ASSEMBLED_DICTIONARIES = new Map<SupportedLocale, Readonly<Record<string, string>>>([
  ['en', enDict],
  ['de', deDict],
  ['fr', frDict],
  ['nl', nlDict],
  ['es', esDict],
  ['pt-BR', ptBrDict],
  ['ja', jaDict],
  ['ko', koDict],
  ['pl', plDict],
  ['uk', ukDict],
  ['zh-CN', zhCnDict],
  ['zh-TW', zhTwDict],
  ['tr', trDict],
  ['ar', arDict],
  ['he', heDict],
  ['it', itDict],
  ['gl', glDict],
]);

const SHARED_WITH_ENGLISH = new Map<SupportedLocale, ReadonlySet<string>>([
  ['de', new Set([
    'agentControlCenter.title',
    'agentControlCenter.kind.subagent',
    'agentControlCenter.kind.workflow',
    'agentControlCenter.tabs.chat',
    'agentControlCenter.tabs.details',
    'agentControlCenter.activity.spawningSubagent',
    'agentControlCenter.details.agentName',
    'agentControlCenter.details.status',
    'agentControlCenter.details.tokens',
  ])],
  ['fr', new Set([
    'agentControlCenter.counter.idle',
    'agentControlCenter.kind.main',
    'agentControlCenter.kind.workflow',
    'agentControlCenter.tabs.chat',
    'agentControlCenter.details.agentName',
    'agentControlCenter.details.sessionTitle',
  ])],
  ['nl', new Set([
    'agentControlCenter.title',
    'agentControlCenter.counter.idle',
    'agentControlCenter.kind.subagent',
    'agentControlCenter.kind.workflow',
    'agentControlCenter.filters.toggle',
    'agentControlCenter.tabs.chat',
    'agentControlCenter.tabs.details',
    'agentControlCenter.activity.spawningSubagent',
    'agentControlCenter.activity.toolCall',
    'agentControlCenter.details.agentName',
    'agentControlCenter.details.project',
    'agentControlCenter.details.model',
    'agentControlCenter.details.provider',
    'agentControlCenter.details.status',
    'agentControlCenter.details.tokens',
  ])],
  ['es', new Set([
    'agentControlCenter.status.error',
    'agentControlCenter.tabs.chat',
    'agentControlCenter.details.tokens',
  ])],
  ['pt-BR', new Set([
    'agentControlCenter.tabs.chat',
    'agentControlCenter.details.status',
    'agentControlCenter.details.tokens',
  ])],
  ['pl', new Set([
    'agentControlCenter.details.agentName',
    'agentControlCenter.details.model',
    'agentControlCenter.details.status',
  ])],
  ['zh-CN', new Set(['agentControlCenter.details.tokens'])],
  ['zh-TW', new Set(['agentControlCenter.details.tokens'])],
  ['tr', new Set(['agentControlCenter.details.model'])],
  ['it', new Set([
    'agentControlCenter.title',
    'agentControlCenter.kind.workflow',
    'agentControlCenter.tabs.chat',
    'agentControlCenter.tabs.activity',
    'agentControlCenter.tabs.details',
    'agentControlCenter.activity.toolCall',
    'agentControlCenter.details.provider',
  ])],
  ['gl', new Set([
    'agentControlCenter.tabs.chat',
    'agentControlCenter.details.tokens',
  ])],
]);

const extractPlaceholders = (text: string): string[] => (
  [...text.matchAll(/\{\w+\}/g)].map((match) => match[0]).sort()
);

describe('agent control center translations', () => {
  test('provides every English key in all 17 locales with matching placeholders', () => {
    const englishEntries = Object.entries(agentControlCenterI18n.en);
    const englishKeys = englishEntries.map(([key]) => key).sort();
    expect(englishKeys.length).toBeGreaterThan(0);

    for (const locale of ALL_LOCALES) {
      const localeEntries = new Map<string, string>(Object.entries(agentControlCenterI18n[locale]));
      expect([...localeEntries.keys()].sort()).toEqual(englishKeys);

      for (const [key, englishText] of englishEntries) {
        const translatedText = localeEntries.get(key) ?? '';
        expect(`${locale} ${key}: ${translatedText.trim().length > 0}`).toBe(`${locale} ${key}: true`);
        expect(`${locale} ${key}: ${extractPlaceholders(translatedText).join(',')}`).toBe(
          `${locale} ${key}: ${extractPlaceholders(englishText).join(',')}`,
        );

        if (locale !== 'en' && !SHARED_WITH_ENGLISH.get(locale)?.has(key)) {
          expect(`${locale} ${key}: ${translatedText}`).not.toBe(`${locale} ${key}: ${englishText}`);
        }
      }
    }
  });

  test('wires every agentControlCenter key into all 17 assembled locale dictionaries including en and it', () => {
    const englishKeys = Object.keys(agentControlCenterI18n.en);
    expect(ASSEMBLED_DICTIONARIES.size).toBe(17);

    for (const locale of ALL_LOCALES) {
      const assembled = ASSEMBLED_DICTIONARIES.get(locale);
      expect(assembled).toBeDefined();
      const assembledMap = new Map<string, string>(Object.entries(assembled ?? {}));
      const sliceMap = new Map<string, string>(Object.entries(agentControlCenterI18n[locale]));

      for (const key of englishKeys) {
        expect(assembledMap.has(key)).toBe(true);
        expect(`${locale} ${key}: ${assembledMap.get(key)}`).toBe(`${locale} ${key}: ${sliceMap.get(key)}`);
      }
    }

    expect(enDict['agentControlCenter.title']).toBe('Agent Control Center');
    expect(enDict['agentControlCenter.counter.aria']).toBe('Open Agent Control Center ({active} active)');
    expect(enDict['agentControlCenter.details.tokensBreakdown']).toBe('In {input} · Out {output} · Reasoning {reasoning}');

    expect(itDict['agentControlCenter.counter.aria']).toBe('Apri Agent Control Center ({active} attivi)');
    expect(itDict['agentControlCenter.status.active']).toBe('In esecuzione');
    expect(itDict['agentControlCenter.details.children']).toBe('Subagenti figli');
  });
});
