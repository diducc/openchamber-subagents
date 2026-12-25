import type { Session } from '@/lib/opencode/model';
import { normalizePath } from '@/lib/pathNormalization';
import { operatorChildParentId } from '@/lib/sessionOperatorChild';
import { workflowAgentParentId } from '@/lib/sessionWorkflowMetadata';

export type AgentScopeMode = 'session' | 'workspace';

export type AgentScope = {
  mode: AgentScopeMode;
  sessionId: string | null;
  directory: string | null;
};

export function agentParentId(session: Session): string | null {
  const parent = session.parentID || operatorChildParentId(session.metadata) || workflowAgentParentId(session.metadata);
  return parent && parent !== session.id ? parent : null;
}

export function agentDirectoryKey(directory: string | null | undefined): string | null {
  const path = normalizePath(directory);
  return path && /^(?:[a-z]:|\/\/)/i.test(path) ? path.toLowerCase() : path;
}

export function selectAgentScope(sessions: Iterable<Session>, scope: AgentScope) {
  const sessionsById = new Map(Array.from(sessions, (session) => [session.id, session]));
  const anchor = scope.sessionId ? sessionsById.get(scope.sessionId) : undefined;
  const directory = agentDirectoryKey(anchor?.directory || scope.directory);
  const inDirectory = (session: Session) => directory !== null && agentDirectoryKey(session.directory) === directory;
  const candidates = [...sessionsById.values()].filter(inDirectory);
  if (scope.mode === 'workspace') return { sessions: candidates, rootId: null, startedAt: null };
  if (!anchor) return { sessions: [], rootId: null, startedAt: null };
  if (!directory) return { sessions: [anchor], rootId: anchor.id, startedAt: anchor.time.busy ?? null };

  const localById = new Map(candidates.map((session) => [session.id, session]));
  const ancestors = new Set([anchor.id]);
  let root = anchor;
  for (;;) {
    const parentId = agentParentId(root);
    const parent = parentId ? localById.get(parentId) : undefined;
    if (!parent || ancestors.has(parent.id)) break;
    ancestors.add(parent.id);
    root = parent;
  }

  const childrenById = new Map<string, Session[]>();
  for (const session of candidates) {
    const parentId = agentParentId(session);
    if (!parentId) continue;
    const children = childrenById.get(parentId);
    if (children) children.push(session);
    else childrenById.set(parentId, [session]);
  }
  const family = [root];
  const seen = new Set([root.id]);
  for (const session of family) {
    for (const child of childrenById.get(session.id) ?? []) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      family.push(child);
    }
  }
  return { sessions: family, rootId: root.id, startedAt: root.time.busy ?? null };
}
