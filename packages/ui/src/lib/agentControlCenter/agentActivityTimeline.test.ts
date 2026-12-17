import { describe, expect, test } from 'bun:test';

import type { AssistantMessage, Message, Session, TextPart, ToolPart, UserMessage } from '@/lib/opencode/model';
import type { PendingBlockingRequests } from '@/sync/global-blocking-requests';
import { buildAgentActivityTimeline, type BuildAgentActivityInput } from './agentActivityTimeline';

type ShellMsg = Extract<Message, { role: 'shell' }>;
type CompactionMsg = Extract<Message, { role: 'compaction' }>;
type AgentSwitchedMsg = Extract<Message, { role: 'agent-switched' }>;
type ModelSwitchedMsg = Extract<Message, { role: 'model-switched' }>;
type IdleMsg = Extract<Message, { role: 'idle' }>;

const makeSession = (overrides: Partial<Session> & { id: string }): Session => ({
  projectID: 'proj-1',
  directory: '/workspace/app',
  title: 'Timeline Session',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1000, updated: 9000 },
  ...overrides,
});

const makeUserMsg = (id: string, sessionID: string, created: number): UserMessage => ({
  id,
  sessionID,
  role: 'user',
  time: { created },
});

const makeAssistantMsg = (
  id: string,
  sessionID: string,
  created: number,
  extra?: Partial<AssistantMessage>,
): AssistantMessage => ({
  id,
  sessionID,
  role: 'assistant',
  time: { created, completed: created + 50 },
  agent: 'build',
  providerID: 'anthropic',
  modelID: 'claude-sonnet-4',
  ...extra,
});

const makeTextPart = (id: string, messageID: string, sessionID: string, text: string): TextPart => ({
  id,
  messageID,
  sessionID,
  type: 'text',
  text,
});

const makeToolPart = (
  id: string,
  messageID: string,
  sessionID: string,
  tool: string,
  state: ToolPart['state'],
  callID = id,
): ToolPart => ({
  id,
  callID,
  messageID,
  sessionID,
  type: 'tool',
  tool,
  state,
});

describe('buildAgentActivityTimeline', () => {
  test('orders session start, prompts, switches, tools, shell/compaction/idle, errors, and blocking states chronologically', () => {
    const session = makeSession({
      id: 'sess-1',
      agent: 'build',
      time: { created: 1000, busy: 1050, updated: 8500 },
    });

    const userMsg = makeUserMsg('m-user', 'sess-1', 1100);
    const agentSwitch: AgentSwitchedMsg = {
      id: 'm-agent-sw',
      sessionID: 'sess-1',
      role: 'agent-switched',
      time: { created: 1200 },
      agent: 'plan',
      previous: 'build',
    };
    const modelSwitch: ModelSwitchedMsg = {
      id: 'm-model-sw',
      sessionID: 'sess-1',
      role: 'model-switched',
      time: { created: 1300 },
      model: { providerID: 'openai', id: 'gpt-5' },
      previous: { providerID: 'anthropic', id: 'claude-sonnet-4' },
    };
    const assistantMsg = makeAssistantMsg('m-asst', 'sess-1', 2000, {
      error: { type: 'RateLimitError', message: 'Quota exceeded' },
      time: { created: 2000, completed: 4500 },
    });
    const shellMsg: ShellMsg = {
      id: 'm-shell',
      sessionID: 'sess-1',
      role: 'shell',
      time: { created: 5000, completed: 5600 },
      shellID: 'sh-1',
      command: 'bun test',
      status: 'exited',
      exit: 0,
    };
    const compactionMsg: CompactionMsg = {
      id: 'm-compact',
      sessionID: 'sess-1',
      role: 'compaction',
      time: { created: 6000 },
      status: 'completed',
      reason: 'auto',
      summary: 'Compacted earlier turns',
    };
    const idleMsg: IdleMsg = {
      id: 'm-idle',
      sessionID: 'sess-1',
      role: 'idle',
      time: { created: 7000 },
      outcome: 'succeeded',
    };

    const partsByMessage = {
      'm-user': [makeTextPart('p-u1', 'm-user', 'sess-1', 'Implement   tests\nfor   timeline')],
      'm-asst': [
        makeToolPart('p-read', 'm-asst', 'sess-1', 'read', {
          status: 'completed',
          input: { filePath: 'src/lib/agentControlCenter/agentHierarchy.ts' },
          output: 'file contents',
          time: { start: 2100, end: 2250 },
        }),
        makeToolPart('p-edit', 'm-asst', 'sess-1', 'edit', {
          status: 'completed',
          input: { path: 'src/a.ts' },
          output: 'edited',
          time: { start: 2300, end: 2450 },
        }),
        makeToolPart('p-write', 'm-asst', 'sess-1', 'write', {
          status: 'completed',
          input: { file_path: 'src/b.ts' },
          output: 'written',
          time: { start: 2500, end: 2600 },
        }),
        makeToolPart('p-patch', 'm-asst', 'sess-1', 'patch', {
          status: 'completed',
          input: { patchText: '*** Update File: src/c.ts\n*** Add File: src/d.ts' },
          output: 'patched',
          time: { start: 2700, end: 2900 },
        }),
        makeToolPart('p-bash', 'm-asst', 'sess-1', 'shell', {
          status: 'completed',
          input: { command: 'bun run lint:ui' },
          output: 'ok',
          time: { start: 3000, end: 3400 },
        }),
        makeToolPart('p-sub', 'm-asst', 'sess-1', 'subagent', {
          status: 'completed',
          input: { agent: 'research', description: 'Check existing tests' },
          output: 'done',
          metadata: { sessionID: 'child-99' },
          time: { start: 3500, end: 4100 },
        }),
      ],
    } satisfies BuildAgentActivityInput['partsByMessage'];

    const blocking: PendingBlockingRequests = {
      directory: '/workspace/app',
      permissions: [{ id: 'perm-1', sessionID: 'sess-1', action: 'bash', resources: ['rm -rf tmp'] }],
      forms: [{ id: 'form-1', sessionID: 'sess-1', title: 'Select environment' }],
      pages: [],
    };

    const entries = buildAgentActivityTimeline({
      session,
      messages: [userMsg, agentSwitch, modelSwitch, assistantMsg, shellMsg, compactionMsg, idleMsg],
      partsByMessage,
      rawStatus: { type: 'retry', attempt: 3, message: 'Retrying after 429', next: 9999 },
      blocking,
    });

    expect(entries.map((entry) => entry.kind)).toEqual([
      'started',
      'prompt',
      'switch',
      'switch',
      'tool_read',
      'tool_edit',
      'tool_edit',
      'tool_edit',
      'tool_shell',
      'tool_subagent',
      'error',
      'shell',
      'compaction',
      'completed',
      'permission',
      'form',
      'retry',
    ]);

    const promptEntry = entries[1];
    expect(promptEntry?.title).toBe('Implement tests for timeline');
    expect(promptEntry?.status).toBe('completed');

    const agentSwEntry = entries[2];
    expect(agentSwEntry?.title).toBe('plan');
    expect(agentSwEntry?.detail).toBe('build -> plan');

    const modelSwEntry = entries[3];
    expect(modelSwEntry?.title).toBe('openai/gpt-5');
    expect(modelSwEntry?.detail).toBe('anthropic/claude-sonnet-4');

    const readEntry = entries[4];
    expect(readEntry?.filePaths).toEqual(['src/lib/agentControlCenter/agentHierarchy.ts']);
    expect(readEntry?.durationMs).toBe(150);

    const patchEntry = entries[7];
    expect(patchEntry?.filePaths).toEqual(['src/c.ts', 'src/d.ts']);
    expect(patchEntry?.durationMs).toBe(200);

    const shellToolEntry = entries[8];
    expect(shellToolEntry?.command).toBe('bun run lint:ui');
    expect(shellToolEntry?.durationMs).toBe(400);

    const subagentEntry = entries[9];
    expect(subagentEntry?.subagentSessionId).toBe('child-99');
    expect(subagentEntry?.title).toBe('subagent (research)');
    expect(subagentEntry?.detail).toBe('Check existing tests');
    expect(subagentEntry?.durationMs).toBe(600);

    const assistantErrEntry = entries[10];
    expect(assistantErrEntry?.status).toBe('error');
    expect(assistantErrEntry?.title).toBe('RateLimitError');
    expect(assistantErrEntry?.detail).toBe('Quota exceeded');

    const shellMsgEntry = entries[11];
    expect(shellMsgEntry?.command).toBe('bun test');
    expect(shellMsgEntry?.durationMs).toBe(600);
    expect(shellMsgEntry?.detail).toBe('exit 0');
    expect(shellMsgEntry?.status).toBe('completed');

    const permEntry = entries[14];
    expect(permEntry?.status).toBe('waiting');
    expect(permEntry?.title).toBe('bash');
    expect(permEntry?.detail).toBe('rm -rf tmp');

    const formEntry = entries[15];
    expect(formEntry?.status).toBe('waiting');
    expect(formEntry?.title).toBe('Select environment');

    const retryEntry = entries[16];
    expect(retryEntry?.status).toBe('waiting');
    expect(retryEntry?.title).toBe('Retry #3');
    expect(retryEntry?.detail).toBe('Retrying after 429');
  });

  test('distinguishes in_progress, completed, error, and waiting statuses across tool and message variants', () => {
    const session = makeSession({ id: 'sess-2', time: { created: 1000, updated: 5000 } });
    const asst = makeAssistantMsg('m-1', 'sess-2', 2000);
    const shellRunning: ShellMsg = {
      id: 'sh-run',
      sessionID: 'sess-2',
      role: 'shell',
      time: { created: 2500 },
      shellID: 'sh-run',
      command: 'bun dev',
      status: 'running',
    };
    const shellFailed: ShellMsg = {
      id: 'sh-fail',
      sessionID: 'sess-2',
      role: 'shell',
      time: { created: 2600, completed: 2700 },
      shellID: 'sh-fail',
      command: 'exit 2',
      status: 'exited',
      exit: 2,
    };
    const compactionRunning: CompactionMsg = {
      id: 'cmp-run',
      sessionID: 'sess-2',
      role: 'compaction',
      time: { created: 2800 },
      status: 'running',
      reason: 'manual',
      summary: '',
    };
    const compactionFailed: CompactionMsg = {
      id: 'cmp-fail',
      sessionID: 'sess-2',
      role: 'compaction',
      time: { created: 2900 },
      status: 'failed',
      reason: 'auto',
      summary: '',
      error: { type: 'CompactionError', message: 'Context overflow' },
    };
    const idleFailed: IdleMsg = {
      id: 'idle-fail',
      sessionID: 'sess-2',
      role: 'idle',
      time: { created: 3000 },
      outcome: 'failed',
      error: { type: 'Aborted', message: 'Cancelled by user' },
    };

    const entries = buildAgentActivityTimeline({
      session,
      messages: [asst, shellRunning, shellFailed, compactionRunning, compactionFailed, idleFailed],
      partsByMessage: {
        'm-1': [
          makeToolPart('t-pending', 'm-1', 'sess-2', 'websearch', {
            status: 'pending',
            input: { query: 'bun test' },
            raw: '',
          }),
          makeToolPart('t-running', 'm-1', 'sess-2', 'execute', {
            status: 'running',
            input: { code: 'console.log(1)' },
            time: { start: 2100 },
          }),
          makeToolPart('t-error', 'm-1', 'sess-2', 'read', {
            status: 'error',
            input: { filePath: 'missing.ts' },
            error: 'ENOENT: no such file',
            time: { start: 2200, end: 2250 },
          }),
        ],
      },
      rawStatus: { type: 'busy' },
      blocking: undefined,
    });

    const byId = new Map(entries.map((entry) => [entry.id, entry]));

    expect(byId.get('part:tool:m-1:t-pending')?.kind).toBe('tool_other');
    expect(byId.get('part:tool:m-1:t-pending')?.status).toBe('in_progress');

    expect(byId.get('part:tool:m-1:t-running')?.kind).toBe('tool_shell');
    expect(byId.get('part:tool:m-1:t-running')?.status).toBe('in_progress');
    expect(byId.get('part:tool:m-1:t-running')?.command).toBe('console.log(1)');

    expect(byId.get('part:tool:m-1:t-error')?.kind).toBe('tool_read');
    expect(byId.get('part:tool:m-1:t-error')?.status).toBe('error');
    expect(byId.get('part:tool:m-1:t-error')?.detail).toBe('ENOENT: no such file');
    expect(byId.get('part:tool:m-1:t-error')?.durationMs).toBe(50);

    expect(byId.get('msg:shell:sh-run')?.status).toBe('in_progress');
    expect(byId.get('msg:shell:sh-fail')?.status).toBe('error');
    expect(byId.get('msg:shell:sh-fail')?.detail).toBe('exit 2');

    expect(byId.get('msg:compaction:cmp-run')?.status).toBe('in_progress');
    expect(byId.get('msg:compaction:cmp-fail')?.status).toBe('error');
    expect(byId.get('msg:compaction:cmp-fail')?.detail).toBe('Context overflow');

    expect(byId.get('msg:idle:idle-fail')?.kind).toBe('error');
    expect(byId.get('msg:idle:idle-fail')?.status).toBe('error');
    expect(byId.get('msg:idle:idle-fail')?.detail).toBe('Cancelled by user');
  });

  test('deduplicates duplicate tool part IDs and sorts out-of-order timestamps deterministically', () => {
    const session = makeSession({
      id: 'sess-3',
      time: { created: 3000, updated: 6000, idle: 6000 },
      outcome: 'succeeded',
    });

    const lateAssistant = makeAssistantMsg('m-late', 'sess-3', 5000);
    const earlyUser = makeUserMsg('m-early', 'sess-3', 2000);
    const sameTimeUserA = makeUserMsg('m-tie-a', 'sess-3', 4000);
    const sameTimeUserB = makeUserMsg('m-tie-b', 'sess-3', 4000);

    const dupPartFirst = makeToolPart('dup-1', 'm-late', 'sess-3', 'read', {
      status: 'completed',
      input: { path: 'first.ts' },
      output: 'first',
      time: { start: 4500, end: 4600 },
    });
    const dupPartSecond = makeToolPart('dup-1', 'm-late', 'sess-3', 'read', {
      status: 'completed',
      input: { path: 'second.ts' },
      output: 'second',
      time: { start: 4500, end: 4600 },
    });

    const entries = buildAgentActivityTimeline({
      session,
      messages: [lateAssistant, sameTimeUserA, sameTimeUserB, earlyUser],
      partsByMessage: {
        'm-early': [makeTextPart('u-e', 'm-early', 'sess-3', 'First prompt')],
        'm-tie-a': [makeTextPart('u-a', 'm-tie-a', 'sess-3', 'Tie A')],
        'm-tie-b': [makeTextPart('u-b', 'm-tie-b', 'sess-3', 'Tie B')],
        'm-late': [dupPartFirst, dupPartSecond],
      },
      rawStatus: { type: 'idle' },
      blocking: undefined,
    });

    expect(entries.map((entry) => entry.id)).toEqual([
      'session:started:sess-3',
      'msg:prompt:m-early',
      'msg:prompt:m-tie-a',
      'msg:prompt:m-tie-b',
      'part:tool:m-late:dup-1',
      'session:completed:sess-3',
    ]);

    expect(entries[4]?.filePaths).toEqual(['first.ts']);
  });

  test('truncates long prompts over 180 chars and omits empty user prompts', () => {
    const longText = 'a'.repeat(210);
    const session = makeSession({ id: 'sess-4', time: { created: 1000, updated: 2000 } });
    const emptyUser = makeUserMsg('u-empty', 'sess-4', 1100);
    const longUser = makeUserMsg('u-long', 'sess-4', 1200);

    const entries = buildAgentActivityTimeline({
      session,
      messages: [emptyUser, longUser],
      partsByMessage: {
        'u-empty': [makeTextPart('p-empty', 'u-empty', 'sess-4', '   \n  ')],
        'u-long': [makeTextPart('p-long', 'u-long', 'sess-4', longText)],
      },
      rawStatus: { type: 'idle' },
      blocking: undefined,
    });

    expect(entries.map((entry) => entry.id)).toEqual([
      'session:started:sess-4',
      'msg:prompt:u-long',
    ]);
    expect(entries[1]?.title).toBe(`${'a'.repeat(177)}...`);
    expect(entries[1]?.title.length).toBe(180);
  });
});
