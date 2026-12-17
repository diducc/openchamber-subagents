import { normalizePath } from '@/lib/pathNormalization';
import type { AgentFilterOptions, AgentHierarchySnapshot, AgentNode, AgentTreeItem } from './types';

export const normalizeDirectoryKey = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const normalized = normalizePath(value);
  return normalized || null;
};

const matchesDirectFilter = (
  node: AgentNode,
  filters: AgentFilterOptions,
  normalizedProjectFilter: string | null,
): boolean => {
  if (filters.status !== 'all' && node.status !== filters.status) return false;
  if (filters.subagentsOnly && !node.isSubagent) return false;
  if (filters.rootSessionId !== 'all' && node.rootId !== filters.rootSessionId) return false;
  if (normalizedProjectFilter) {
    const nodeDirKey = normalizeDirectoryKey(node.directory);
    if (!nodeDirKey || nodeDirKey !== normalizedProjectFilter) return false;
  }
  const query = filters.searchQuery.trim().toLowerCase();
  if (query) {
    const haystack = [
      node.agentName,
      node.sessionTitle,
      node.modelName ?? '',
      node.providerName ?? '',
      node.assignedTask ?? '',
      node.currentOperation?.label ?? '',
      node.currentOperation?.detail ?? '',
      node.projectLabel ?? '',
      node.id,
    ].join('\n').toLowerCase();
    if (!haystack.includes(query)) return false;
  }
  return true;
};

const hasActiveFilterCriteria = (filters: AgentFilterOptions): boolean => Boolean(
  filters.status !== 'all'
  || filters.projectDirectory !== 'all'
  || filters.rootSessionId !== 'all'
  || filters.subagentsOnly
  || filters.searchQuery.trim().length > 0,
);

export function flattenVisibleAgentTree(
  snapshot: AgentHierarchySnapshot,
  expandedIds: ReadonlySet<string>,
  filters: AgentFilterOptions,
): AgentTreeItem[] {
  const normalizedProjectFilter = filters.projectDirectory !== 'all'
    ? normalizeDirectoryKey(filters.projectDirectory)
    : null;
  const filtering = hasActiveFilterCriteria(filters);

  const directMatchById = new Map<string, boolean>();
  const subtreeMatchById = new Map<string, boolean>();

  for (const node of snapshot.nodesById.values()) {
    directMatchById.set(node.id, matchesDirectFilter(node, filters, normalizedProjectFilter));
  }

  const computeSubtreeMatch = (nodeId: string, visited: Set<string>): boolean => {
    const cached = subtreeMatchById.get(nodeId);
    if (cached !== undefined) return cached;
    if (visited.has(nodeId)) return false;
    visited.add(nodeId);

    const direct = directMatchById.get(nodeId) ?? false;
    let descendantMatches = false;
    for (const child of snapshot.childrenByParentId.get(nodeId) ?? []) {
      if (computeSubtreeMatch(child.id, visited)) descendantMatches = true;
    }

    visited.delete(nodeId);
    const matches = direct || descendantMatches;
    subtreeMatchById.set(nodeId, matches);
    return matches;
  };

  for (const root of snapshot.roots) {
    computeSubtreeMatch(root.id, new Set());
  }

  const items: AgentTreeItem[] = [];

  const visit = (node: AgentNode, depth: number, ancestorIds: readonly string[], visited: Set<string>): void => {
    if (visited.has(node.id)) return;
    if (filtering && !(subtreeMatchById.get(node.id) ?? false)) return;
    visited.add(node.id);

    const rawChildren = snapshot.childrenByParentId.get(node.id) ?? [];
    const visibleChildren = filtering
      ? rawChildren.filter((child) => subtreeMatchById.get(child.id) ?? false)
      : rawChildren;
    const hasChildren = visibleChildren.length > 0;
    const directMatch = directMatchById.get(node.id) ?? true;
    const matchedViaDescendant = filtering && !directMatch && hasChildren;
    const isExpanded = hasChildren && (matchedViaDescendant || expandedIds.has(node.id));

    items.push({
      node,
      depth,
      hasChildren,
      isExpanded,
      matchesFilter: directMatch,
      matchedViaDescendant,
      ancestorIds,
    });

    if (isExpanded) {
      const nextAncestors = [...ancestorIds, node.id];
      for (const child of visibleChildren) {
        visit(child, depth + 1, nextAncestors, visited);
      }
    }

    visited.delete(node.id);
  };

  for (const root of snapshot.roots) {
    visit(root, 0, [], new Set());
  }

  return items;
}
