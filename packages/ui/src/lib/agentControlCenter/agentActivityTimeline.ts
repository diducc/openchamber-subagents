import { z } from 'zod';
import type { Message, Part, Session, SessionStatus, ToolPart } from '@/lib/opencode/model';
import {
  OPENCODE_TOOLS,
  normalizeToolName,
  patchInputFiles,
  subagentAgent,
  subagentDescription,
  subagentSessionId,
  toolDescription,
} from '@/lib/opencode/tools';
import type { PendingBlockingRequests } from '@/sync/global-blocking-requests';
import { summarizeOpenCodeError } from '@/sync/session-error-log';
import type { AgentActivityEntry, AgentActivityKind, AgentActivityStatus } from './types';
import { readToolFileChanges } from './agentImpact';

export type BuildAgentActivityInput = {
  session: Session | null | undefined;
  messages: readonly Message[];
  partsByMessage: Record<string, readonly Part[] | undefined>;
  rawStatus: SessionStatus;
  blocking: PendingBlockingRequests | undefined;
  startedAtFallback?: number | null;
};

const FILE_READ_TOOLS = new Set<string>([
  OPENCODE_TOOLS.read,
  OPENCODE_TOOLS.glob,
  OPENCODE_TOOLS.grep,
  OPENCODE_TOOLS.skill,
]);

const FILE_EDIT_TOOLS = new Set<string>([
  OPENCODE_TOOLS.edit,
  OPENCODE_TOOLS.write,
  OPENCODE_TOOLS.patch,
  'apply_patch',
  'write_file',
  'edit_file',
  'create_file',
  'multi_edit',
  'str_replace',
]);

const SHELL_TOOLS = new Set<string>([
  OPENCODE_TOOLS.shell,
  OPENCODE_TOOLS.execute,
  'bash',
  'run_command',
]);

const toolInputRecordSchema = z.record(z.string(), z.unknown());
const nonEmptyTextSchema = z.string().trim().min(1);

const textInputField = (part: ToolPart, keys: readonly string[]): string | null => {
  const parsedInput = toolInputRecordSchema.safeParse(part.state.input);
  if (!parsedInput.success) return null;
  for (const key of keys) {
    const parsedField = nonEmptyTextSchema.safeParse(parsedInput.data[key]);
    if (parsedField.success) return parsedField.data;
  }
  return null;
};

const extractToolFilePaths = (part: ToolPart): string[] => {
  const normalized = normalizeToolName(part.tool);
  if (normalized === OPENCODE_TOOLS.patch || normalized === 'apply_patch') {
    return patchInputFiles(part.state.input);
  }
  const single = textInputField(part, ['filePath', 'file_path', 'path', 'target_file', 'filename', 'file']);
  return single ? [single] : [];
};

const extractShellFileChanges = (command: string | undefined, isLive: boolean): ReturnType<typeof readToolFileChanges> | undefined => {
  if (!command) return undefined;
  const results: ReturnType<typeof readToolFileChanges> = [];
  const seen = new Set<string>();
  const add = (rawPath: string, operation: 'write' | 'deleted') => {
    const cleaned = rawPath.replace(/^["']|["']$/g, '').trim();
    if (!cleaned || cleaned.startsWith('-') || cleaned.startsWith('$') || cleaned.includes('*') || cleaned === '/dev/null') return;
    const key = `${operation}:${cleaned}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ path: cleaned, operation, ...(isLive ? { live: true } : {}) });
  };

  for (const match of command.matchAll(/(?:^|[\s;&|])>>?\s*([^\s;&|]+)/g)) {
    if (match[1]) add(match[1], 'write');
  }
  for (const match of command.matchAll(/(?:^|[\s;&|])(?:tee|touch)\s+(?:-[a-zA-Z]+\s+)*([^\s;&|]+)/g)) {
    if (match[1]) add(match[1], 'write');
  }
  for (const match of command.matchAll(/(?:^|[\s;&|])rm\s+((?:-[a-zA-Z]+\s+)*[^;&|\n]+)/g)) {
    const args = match[1]?.split(/\s+/) ?? [];
    for (const arg of args) {
      if (arg && !arg.startsWith('-')) add(arg, 'deleted');
    }
  }
  return results.length > 0 ? results : undefined;
};

const classifyToolActivity = (part: ToolPart): AgentActivityKind => {
  const normalized = normalizeToolName(part.tool);
  if (FILE_READ_TOOLS.has(normalized)) return 'tool_read';
  if (FILE_EDIT_TOOLS.has(normalized)) return 'tool_edit';
  if (SHELL_TOOLS.has(normalized)) return 'tool_shell';
  if (normalized === OPENCODE_TOOLS.subagent) return 'tool_subagent';
  return 'tool_other';
};

const formatToolDescriptionText = (part: ToolPart): string | null => {
  const metadata = 'metadata' in part.state ? part.state.metadata : undefined;
  const description = toolDescription(part.tool, part.state.input, metadata);
  if (!description) return null;
  switch (description.kind) {
    case 'path':
    case 'text':
      return description.value;
    case 'files':
      return description.files.slice(0, 3).join(', ');
    case 'questions':
      return `${description.count} questions`;
    case 'tools':
      return description.calls.map((c) => c.name).join(', ');
  }
};

export const userPromptText = (parts: readonly Part[]): string | null => {
  const chunks: string[] = [];
  for (const part of parts) {
    if (part.type === 'text' && part.text.trim()) {
      chunks.push(part.text.trim());
    }
  }
  if (chunks.length === 0) return null;
  return chunks.join('\n\n');
};

const validTimestamp = (value: number | undefined | null): number | null => (
  value !== undefined && value !== null && value > 0 && value <= 8.64e15 ? value : null
);

function toolEnd(part: ToolPart): number | null {
  const { state } = part;
  return state.status === 'completed' || state.status === 'error' ? validTimestamp(state.time?.end) : null;
}

export function buildAgentActivityTimeline(input: BuildAgentActivityInput): AgentActivityEntry[] {
  const { session, messages, partsByMessage, rawStatus, blocking, startedAtFallback } = input;
  const entries: AgentActivityEntry[] = [];
  const seenIds = new Set<string>();
  let seq = 0;
  let prompt: AgentActivityEntry['prompt'];

  const pushEntry = (entry: Omit<AgentActivityEntry, 'order'>): void => {
    if (seenIds.has(entry.id)) return;
    seenIds.add(entry.id);
    entries.push({ ...entry, order: seq++ });
  };

  const createdTimestamp = validTimestamp(session?.time.busy)
    ?? validTimestamp(session?.time.created)
    ?? validTimestamp(startedAtFallback)
    ?? validTimestamp(messages[0]?.time.created);

  if (session || messages.length > 0) {
    pushEntry({
      id: `session:started:${session?.id ?? 'unknown'}`,
      timestamp: createdTimestamp,
      endTimestamp: createdTimestamp,
      durationMs: null,
      kind: 'started',
      status: 'completed',
      title: 'started',
      detail: session?.agent ? session.agent : null,
    });
  }

  for (const message of messages) {
    if (session && message.sessionID !== session.id) continue;
    const msgTime = validTimestamp(message.time.created);
    const parts = partsByMessage[message.id] ?? [];

    if (message.role === 'user') {
      if (message.pending) continue;
      prompt = { id: message.id, text: userPromptText(parts) };
      if (prompt.text) {
        const preview = prompt.text.replace(/\s+/g, ' ');
        pushEntry({
          id: `msg:prompt:${message.id}`,
          timestamp: msgTime,
          endTimestamp: msgTime,
          durationMs: null,
          kind: 'prompt',
          status: 'completed',
          title: preview.length > 180 ? `${preview.slice(0, 177)}...` : preview,
          detail: null,
          prompt,
        });
      }
      continue;
    }

    if (message.role === 'agent-switched') {
      pushEntry({
        id: `msg:agent:${message.id}`,
        timestamp: msgTime,
        endTimestamp: msgTime,
        durationMs: null,
        kind: 'switch',
        status: 'completed',
        title: message.agent,
        detail: message.previous ? `${message.previous} -> ${message.agent}` : null,
      });
      continue;
    }

    if (message.role === 'model-switched') {
      pushEntry({
        id: `msg:model:${message.id}`,
        timestamp: msgTime,
        endTimestamp: msgTime,
        durationMs: null,
        kind: 'switch',
        status: 'completed',
        title: `${message.model.providerID}/${message.model.id}`,
        detail: message.previous ? `${message.previous.providerID}/${message.previous.id}` : null,
      });
      continue;
    }

    if (message.role === 'shell') {
      const completedAt = validTimestamp(message.time.completed);
      const isRunning = message.status === 'running';
      const hasNumericExit = message.exit !== undefined && message.exit !== null && Number.isFinite(message.exit);
      const isFailed = message.status === 'timeout' || message.status === 'killed' || (hasNumericExit && message.exit !== 0);
      pushEntry({
        id: `msg:shell:${message.id}`,
        timestamp: msgTime,
        endTimestamp: completedAt,
        durationMs: msgTime && completedAt && completedAt >= msgTime ? completedAt - msgTime : null,
        kind: 'shell',
        status: isRunning ? 'in_progress' : isFailed ? 'error' : 'completed',
        title: message.command,
        detail: hasNumericExit ? `exit ${message.exit}` : null,
        command: message.command,
      });
      continue;
    }

    if (message.role === 'compaction') {
      const summary = summarizeOpenCodeError(message.error);
      pushEntry({
        id: `msg:compaction:${message.id}`,
        timestamp: msgTime,
        endTimestamp: null,
        durationMs: null,
        kind: 'compaction',
        status: message.status === 'running' ? 'in_progress' : message.status === 'failed' ? 'error' : 'completed',
        title: message.reason,
        detail: message.status === 'failed' ? (summary.message || summary.name) : null,
      });
      continue;
    }

    if (message.role === 'idle') {
      prompt = undefined;
      const errSummary = summarizeOpenCodeError(message.error);
      const failed = message.outcome === 'failed';
      if (message.outcome === 'interrupted') continue;
      pushEntry({
        id: `msg:idle:${message.id}`,
        timestamp: msgTime,
        endTimestamp: msgTime,
        durationMs: null,
        kind: failed ? 'error' : 'completed',
        status: failed ? 'error' : 'completed',
        title: message.outcome,
        detail: failed ? (errSummary.message || errSummary.name) : null,
      });
      continue;
    }

    if (message.role !== 'assistant') {
      continue;
    }

    const calls = new Map<string, ToolPart>();
    for (const part of parts) {
      if (part.type !== 'tool' || part.sessionID !== message.sessionID || part.messageID !== message.id) continue;
      const callId = part.callID || part.id;
      const previous = calls.get(callId);
      if (!previous || (toolEnd(part) ?? 0) > (toolEnd(previous) ?? 0)) calls.set(callId, part);
    }
    for (const [callId, part] of calls) {
      const state = part.state;
      const startTs = ('time' in state && state.time ? validTimestamp(state.time.start) : null) ?? msgTime;
      const endTs = toolEnd(part);
      const durationMs = startTs && endTs && endTs >= startTs ? endTs - startTs : null;
      const kind = classifyToolActivity(part);
      const filePaths = extractToolFilePaths(part);
      const command = kind === 'tool_shell' ? textInputField(part, ['command', 'cmd', 'code']) ?? undefined : undefined;
      const metadata = 'metadata' in state ? state.metadata : undefined;
      const hasFileMetadata = Array.isArray(metadata?.files) && metadata.files.length > 0;
      const childId = kind === 'tool_subagent' ? subagentSessionId(metadata) : undefined;
      const subagentLabel = kind === 'tool_subagent' ? subagentAgent(state.input) : undefined;
      const detailText = kind === 'tool_subagent'
        ? (subagentDescription(state.input) ?? subagentLabel ?? formatToolDescriptionText(part))
        : formatToolDescriptionText(part);

      let entryStatus: AgentActivityStatus;
      let errorDetail: string | null = null;
      if (state.status === 'pending' || state.status === 'running') {
        entryStatus = 'in_progress';
      } else if (state.status === 'error') {
        entryStatus = 'error';
        errorDetail = state.error?.trim() || null;
      } else {
        entryStatus = 'completed';
      }

      const shellChanges = kind === 'tool_shell' && (state.status === 'completed' || state.status === 'running' || state.status === 'pending')
        ? extractShellFileChanges(command, state.status === 'running' || state.status === 'pending')
        : undefined;

      const directChanges = kind === 'tool_edit' || hasFileMetadata ? readToolFileChanges(part, filePaths) : undefined;
      const fileChanges = directChanges && directChanges.length > 0 ? directChanges : shellChanges;

      pushEntry({
        id: `part:tool:${message.id}:${callId}`,
        timestamp: startTs,
        endTimestamp: endTs,
        durationMs,
        kind,
        status: entryStatus,
        title: subagentLabel ? `${part.tool} (${subagentLabel})` : part.tool,
        detail: errorDetail ?? detailText,
        filePaths: filePaths.length > 0 ? filePaths : undefined,
        fileChanges,
        agent: message.agent || undefined,
        prompt,
        command,
        toolName: part.tool,
        subagentSessionId: childId,
      });
    }

    if (message.error) {
      const errSummary = summarizeOpenCodeError(message.error);
      pushEntry({
        id: `msg:error:${message.id}`,
        timestamp: validTimestamp(message.time.completed) ?? validTimestamp(message.time.streamed) ?? msgTime,
        endTimestamp: null,
        durationMs: null,
        kind: 'error',
        status: 'error',
        title: errSummary.name || 'Error',
        detail: errSummary.message,
      });
    }
  }

  const nowHint = validTimestamp(session?.time.updated) ?? createdTimestamp;
  for (const permission of blocking?.permissions ?? []) {
    pushEntry({
      id: `blocking:permission:${permission.id}`,
      timestamp: null,
      endTimestamp: null,
      durationMs: null,
      kind: 'permission',
      status: 'waiting',
      title: permission.action,
      detail: permission.resources[0] ?? null,
    });
  }

  for (const form of blocking?.forms ?? []) {
    pushEntry({
      id: `blocking:form:${form.id}`,
      timestamp: null,
      endTimestamp: null,
      durationMs: null,
      kind: 'form',
      status: 'waiting',
      title: form.title,
      detail: null,
    });
  }

  if (rawStatus.type === 'retry') {
    pushEntry({
      id: `status:retry:${session?.id ?? 'unknown'}:${rawStatus.attempt}`,
      timestamp: nowHint,
      endTimestamp: null,
      durationMs: null,
      kind: 'retry',
      status: 'waiting',
      title: `Retry #${rawStatus.attempt}`,
      detail: rawStatus.message || null,
    });
  }

  if (rawStatus.type === 'idle' && session && session.time.idle && !entries.some((e) => e.id.startsWith('msg:idle:'))) {
    const failed = session.outcome === 'failed';
    const hasCompletedAssistant = messages.some((m) => m.role === 'assistant' && !m.error);
    if (failed || session.outcome === 'succeeded' || hasCompletedAssistant) {
      pushEntry({
        id: `session:completed:${session.id}`,
        timestamp: session.time.idle,
        endTimestamp: session.time.idle,
        durationMs: null,
        kind: failed ? 'error' : 'completed',
        status: failed ? 'error' : 'completed',
        title: session.outcome ?? 'succeeded',
        detail: null,
      });
    }
  }

  entries.sort((left, right) => {
    if (left.kind === 'started' && right.kind !== 'started') return -1;
    if (right.kind === 'started' && left.kind !== 'started') return 1;
    if (left.timestamp !== null && right.timestamp !== null && left.timestamp !== right.timestamp) {
      return left.timestamp - right.timestamp;
    }
    return left.order - right.order;
  });

  return entries;
}
