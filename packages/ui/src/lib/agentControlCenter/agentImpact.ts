import type { ToolPart } from '@/lib/opencode/model';
import { isEditTool, isPatchTool, isWriteTool } from '@/lib/opencode/tools';
import { getApplyPatchFilePath, getPatchText, getToolFallbackDiff } from '@/lib/opencode/toolFileMetadata';
import { isAbsoluteFilePath, isFilePathWithinDirectory, toAbsoluteFilePath } from '@/lib/path-utils';
import { isRecord } from '@/lib/utils';
import { agentDirectoryKey } from './agentScope';
import type { AgentActivityEntry, AgentNode } from './types';

type FileOperation = 'added' | 'modified' | 'deleted' | 'renamed' | 'write' | 'patch';

export type ToolFileChange = {
  path: string;
  operation: FileOperation;
  patch?: string;
  live?: boolean;
};

const hasHunk = (patch: string | undefined) => patch && /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/m.test(patch);

export function readToolFileChanges(part: ToolPart, inputPaths: readonly string[]): ToolFileChange[] {
  const { state, tool } = part;
  const isLive = state.status === 'running' || state.status === 'pending';
  if (state.status !== 'completed' && !isLive) return [];
  const metadata = 'metadata' in state ? state.metadata : undefined;
  const files = Array.isArray(metadata?.files) ? metadata.files : [];
  const changes = files.flatMap((file): ToolFileChange[] => {
    if (!isRecord(file)) return [];
    const movePath = typeof file.movePath === 'string' && file.movePath ? file.movePath : null;
    const path = movePath ?? getApplyPatchFilePath(file);
    if (!path) return [];
    const operation = movePath ? 'renamed'
      : file.status === 'added' || file.type === 'add' ? 'added'
      : file.status === 'deleted' || file.type === 'delete' ? 'deleted' : 'modified';
    const patch = getPatchText(file.patch) ?? getPatchText(file.diff);
    return [{ path, operation, patch: hasHunk(patch) ? patch : undefined, ...(isLive ? { live: true } : {}) }];
  });
  if (changes.length > 0) return changes;

  const fileDiff = isRecord(metadata?.filediff) ? metadata.filediff : undefined;
  const fileDiffPath = getApplyPatchFilePath(fileDiff);
  if (fileDiffPath) {
    const patch = getToolFallbackDiff(metadata);
    return [{ path: fileDiffPath, operation: 'modified', patch: hasHunk(patch) ? patch : undefined, ...(isLive ? { live: true } : {}) }];
  }

  const normalizedTool = tool.trim().toLowerCase();
  const isPatchLike = isPatchTool(tool) || normalizedTool === 'apply_patch';
  const patch = inputPaths.length === 1 && !isPatchLike ? getToolFallbackDiff(metadata) : undefined;
  const output = state.status === 'completed' ? state.output : '';
  const operation = isEditTool(tool) || normalizedTool === 'edit_file' || normalizedTool === 'str_replace'
    ? 'modified'
    : isWriteTool(tool) || normalizedTool === 'write_file' || normalizedTool === 'create_file'
      ? output.startsWith('Created file successfully: ') ? 'added'
        : output.startsWith('Wrote file successfully: ') ? 'modified' : 'write'
      : 'patch';
  return inputPaths.map((path) => ({ path, operation, patch: hasHunk(patch) ? patch : undefined, ...(isLive ? { live: true } : {}) }));
}

export type AgentFileChange = ToolFileChange & {
  id: string;
  fileKey: string;
  sessionId: string;
  agent: string;
  directory: string;
  entry: AgentActivityEntry;
};

export function collectAgentFileChanges(node: AgentNode, entries: readonly AgentActivityEntry[]): AgentFileChange[] {
  const directory = node.session.directory;
  if (!isAbsoluteFilePath(directory)) return [];
  const changes = new Map<string, AgentFileChange>();
  for (const entry of entries) {
    for (const file of entry.fileChanges ?? []) {
      if (file.path.split(/[\\/]/).includes('..') && isAbsoluteFilePath(file.path)) continue;
      const path = toAbsoluteFilePath(directory, file.path);
      if (!isFilePathWithinDirectory(path, directory) || path === directory) continue;
      const fileKey = agentDirectoryKey(path) ?? path;
      const id = JSON.stringify([node.id, entry.id, fileKey]);
      changes.set(id, { ...file, id, path, fileKey, sessionId: node.id, directory, entry, agent: entry.agent ?? node.agentName });
    }
  }
  return [...changes.values()];
}

export function groupAgentFileChanges(changes: Iterable<AgentFileChange>) {
  const byFile = new Map<string, AgentFileChange[]>();
  const byAgent = new Map<string, AgentFileChange[]>();
  for (const change of changes) {
    const agentKey = JSON.stringify([change.sessionId, change.agent]);
    const fileGroup = byFile.get(change.fileKey);
    const agentGroup = byAgent.get(agentKey);
    if (fileGroup) fileGroup.push(change);
    else byFile.set(change.fileKey, [change]);
    if (agentGroup) agentGroup.push(change);
    else byAgent.set(agentKey, [change]);
  }
  const shared = [...byFile].filter(([, file]) => file.some((change) =>
    change.sessionId !== file[0].sessionId || change.agent !== file[0].agent,
  ));
  return { byFile, byAgent, shared };
}

function editedLines(patch: string, side: 'before' | 'after'): Map<number, string> {
  const lines = new Map<number, string>();
  const sign = side === 'before' ? '-' : '+';
  let lineNumber: number | null = null;
  for (const line of patch.split(/\r?\n/)) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (header) {
      lineNumber = Number(header[side === 'before' ? 1 : 2]);
    } else if (lineNumber !== null && (line.startsWith(' ') || line.startsWith(sign))) {
      if (line.startsWith(sign)) lines.set(lineNumber, line.slice(1));
      lineNumber += 1;
    }
  }
  return lines;
}

export function findRecordedOverlap(changes: readonly AgentFileChange[]): readonly number[] {
  const overlap = new Set<number>();
  for (let index = 1; index < changes.length; index += 1) {
    const previous = changes[index - 1];
    const next = changes[index];
    if (!previous.patch || !next.patch || previous.entry.endTimestamp === null || next.entry.timestamp === null
      || previous.entry.endTimestamp > next.entry.timestamp
      || (previous.sessionId === next.sessionId && previous.agent === next.agent)) continue;
    const added = editedLines(previous.patch, 'after');
    for (const [number, text] of editedLines(next.patch, 'before')) {
      if (text.trim() && added.get(number) === text) overlap.add(number);
    }
  }
  return [...overlap].sort((a, b) => a - b);
}
