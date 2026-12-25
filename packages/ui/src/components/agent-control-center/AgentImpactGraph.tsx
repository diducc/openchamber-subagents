import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { isExecutionActivity, type AgentImpactActivity } from '@/hooks/useAgentImpactPanel';
import { isAgentOutcomeInExecution } from '@/lib/agentControlCenter/agentHierarchy';
import type { AgentFileChange } from '@/lib/agentControlCenter/agentImpact';
import type { AgentHierarchySnapshot, AgentNode } from '@/lib/agentControlCenter/types';
import { useI18n } from '@/lib/i18n';
import { getRelativeFilePath } from '@/lib/path-utils';
import { cn } from '@/lib/utils';
import type { AgentReviewStatus } from '@/stores/useAgentControlCenterStore';
import { AgentStatusBadge } from './AgentStatusBadge';
import { formatAgentOperationSummary } from './agentFormatters';

type Point = { x: number; y: number };

type PromptNodeData = {
  id: string;
  key: string;
  label: string;
  fullText: string;
  isLive: boolean;
};

type AgentNodeMeta = {
  node: AgentNode;
  subagentPrompt: string | null;
};

type FileNodeData = {
  id: string;
  fileKey: string;
  label: string;
  changes: AgentFileChange[];
  latest: AgentFileChange;
  isLive: boolean;
  isApproved: boolean;
};

type Wire = {
  id: string;
  fromNodeId: string;
  fromPort: string;
  toNodeId: string;
  toPort: string;
  color: string;
  isLive: boolean;
  highlightKeys: string[];
};

type WirePath = Wire & {
  d: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

const NODE_WIDTH = 228;
const COL_GAP = 110;
const ROW_GAP = 22;
const CANVAS_PAD = 28;

const OPERATION_ACCENT = {
  added: 'var(--status-success)',
  modified: 'var(--status-info)',
  deleted: 'var(--status-error)',
  renamed: 'var(--status-warning)',
  write: 'var(--status-info)',
  patch: 'var(--status-info)',
} as const;

export function AgentImpactGraph({
  snapshot,
  activities,
  executionStartedAt,
  reviewStatuses,
  onSelectFile,
  onSelectAgent,
  onSelectConversation,
}: {
  snapshot: AgentHierarchySnapshot;
  activities: ReadonlyMap<string, AgentImpactActivity>;
  executionStartedAt: number | null;
  reviewStatuses: Record<string, AgentReviewStatus>;
  onSelectFile: (change: AgentFileChange) => void;
  onSelectAgent: (node: AgentNode) => void;
  onSelectConversation: (node: AgentNode) => void;
}) {
  const { t } = useI18n();
  const [zoom, setZoom] = React.useState(1);
  const [pan, setPan] = React.useState<Point>({ x: 0, y: 0 });
  const [nodeOffsets, setNodeOffsets] = React.useState<Record<string, Point>>({});
  const [hoveredKey, setHoveredKey] = React.useState<string | null>(null);
  const [inspectedAgentId, setInspectedAgentId] = React.useState<string | null>(null);
  const [inspectedPrompt, setInspectedPrompt] = React.useState<PromptNodeData | null>(null);
  const [wirePaths, setWirePaths] = React.useState<WirePath[]>([]);

  const viewportRef = React.useRef<HTMLDivElement | null>(null);
  const stageRef = React.useRef<HTMLDivElement | null>(null);
  const portRefs = React.useRef(new Map<string, HTMLElement>());
  const dragStateRef = React.useRef<
    | { kind: 'node'; nodeId: string; startX: number; startY: number; origX: number; origY: number; moved: boolean }
    | { kind: 'pan'; startX: number; startY: number; origX: number; origY: number }
    | null
  >(null);
  const suppressClickRef = React.useRef(false);

  const setPortRef = React.useCallback((key: string) => (el: HTMLElement | null) => {
    if (el) portRefs.current.set(key, el);
    else portRefs.current.delete(key);
  }, []);

  const { prompts, agents, agentMetaById, files, wires, defaultPositions, stageSize } = React.useMemo(() => {
    const promptMap = new Map<string, PromptNodeData>();
    const agentList: AgentNode[] = [];
    const metaById = new Map<string, AgentNodeMeta>();
    const fileMap = new Map<string, AgentFileChange[]>();
    const wireList: Wire[] = [];
    const promptToAgentSeen = new Set<string>();
    const agentToFileSeen = new Set<string>();

    const findRootSessionId = (start: AgentNode): string => {
      let curr: AgentNode | undefined = start;
      const seen = new Set<string>();
      while (curr?.parentId && !seen.has(curr.id)) {
        seen.add(curr.id);
        const parent = snapshot.nodesById.get(curr.parentId);
        if (!parent) break;
        curr = parent;
      }
      return curr?.id ?? start.id;
    };

    for (const node of snapshot.nodesById.values()) {
      const activity = activities.get(node.id);
      const subagentInExecution = node.isSubagent && (
        node.status === 'active' ||
        node.status === 'waiting' ||
        ((node.status === 'completed' || node.status === 'error') &&
          isAgentOutcomeInExecution(node, executionStartedAt))
      );
      const nodeChanges = subagentInExecution
        ? [...(activity?.changes ?? [])]
        : (activity?.changes ?? []).filter((change) =>
            isExecutionActivity(change.entry, executionStartedAt),
          );
      const inExecution =
        subagentInExecution ||
        node.status === 'active' ||
        node.status === 'waiting' ||
        nodeChanges.length > 0 ||
        ((node.status === 'completed' || node.status === 'error') &&
          isAgentOutcomeInExecution(node, executionStartedAt));

      if (!inExecution) continue;
      agentList.push(node);

      const nodeIsLive = node.status === 'active' || node.status === 'waiting';
      const ownPromptEntries = (activity?.entries ?? []).filter(
        (entry) => entry.kind === 'prompt' && isExecutionActivity(entry, executionStartedAt),
      );
      const ownPrimaryPrompt = ownPromptEntries[ownPromptEntries.length - 1];
      const subagentPrompt =
        ownPrimaryPrompt?.prompt?.text?.trim() ||
        node.assignedTask?.trim() ||
        null;
      metaById.set(node.id, { node, subagentPrompt });

      const rootId = findRootSessionId(node);
      const rootNode = snapshot.nodesById.get(rootId) ?? node;
      const rootActivity = activities.get(rootId);
      const rootPrompts = (rootActivity?.entries ?? []).filter(
        (entry) => entry.kind === 'prompt' && isExecutionActivity(entry, executionStartedAt),
      );
      const rootPrimaryPrompt = rootPrompts[rootPrompts.length - 1];
      const promptKey = rootPrimaryPrompt?.prompt?.id
        ? `root-prompt:${rootPrimaryPrompt.prompt.id}`
        : `root-session:${rootId}`;
      const promptFullText =
        rootPrimaryPrompt?.prompt?.text?.trim() ||
        rootNode.assignedTask?.trim() ||
        rootNode.sessionTitle;

      const existingPrompt = promptMap.get(promptKey);
      if (existingPrompt) {
        if (nodeIsLive) existingPrompt.isLive = true;
      } else {
        promptMap.set(promptKey, {
          id: promptKey,
          key: promptKey,
          label: promptFullText,
          fullText: promptFullText,
          isLive: nodeIsLive,
        });
      }

      const p2aId = `${promptKey}->agent:${node.id}`;
      if (!promptToAgentSeen.has(p2aId)) {
        promptToAgentSeen.add(p2aId);
        wireList.push({
          id: p2aId,
          fromNodeId: promptKey,
          fromPort: `prompt-out:${promptKey}`,
          toNodeId: `agent:${node.id}`,
          toPort: `agent-in:${node.id}`,
          color: nodeIsLive ? 'var(--status-info)' : 'var(--primary)',
          isLive: nodeIsLive,
          highlightKeys: [promptKey, `agent:${node.id}`],
        });
      }

      for (const change of nodeChanges) {
        const list = fileMap.get(change.fileKey);
        if (list) list.push(change);
        else fileMap.set(change.fileKey, [change]);

        const a2fId = `agent:${node.id}->file:${change.fileKey}`;
        const existingWire = wireList.find((w) => w.id === a2fId);
        const wireIsLive = Boolean(change.live) || node.status === 'active';
        if (existingWire) {
          if (wireIsLive) existingWire.isLive = true;
        } else if (!agentToFileSeen.has(a2fId)) {
          agentToFileSeen.add(a2fId);
          wireList.push({
            id: a2fId,
            fromNodeId: `agent:${node.id}`,
            fromPort: `agent-out:${node.id}`,
            toNodeId: `file:${change.fileKey}`,
            toPort: `file-in:${change.fileKey}`,
            color: OPERATION_ACCENT[change.operation],
            isLive: wireIsLive,
            highlightKeys: [`agent:${node.id}`, `file:${change.fileKey}`, promptKey],
          });
        }
      }
    }

    const promptNodes = [...promptMap.values()];
    const fileNodes: FileNodeData[] = [...fileMap.entries()].map(([fileKey, changes]) => {
      const latest = changes[changes.length - 1];
      return {
        id: `file:${fileKey}`,
        fileKey,
        label: getRelativeFilePath(latest.path, latest.directory),
        changes,
        latest,
        isLive: changes.some((c) => Boolean(c.live)),
        isApproved: changes.every((c) => reviewStatuses[c.id] === 'approved'),
      };
    });

    const positions: Record<string, Point> = {};
    const colX = [
      CANVAS_PAD,
      CANVAS_PAD + NODE_WIDTH + COL_GAP,
      CANVAS_PAD + (NODE_WIDTH + COL_GAP) * 2,
    ];
    promptNodes.forEach((p, idx) => {
      positions[p.id] = { x: colX[0], y: CANVAS_PAD + idx * (112 + ROW_GAP) };
    });
    agentList.forEach((a, idx) => {
      positions[`agent:${a.id}`] = { x: colX[1], y: CANVAS_PAD + idx * (124 + ROW_GAP) };
    });
    fileNodes.forEach((f, idx) => {
      positions[f.id] = { x: colX[2], y: CANVAS_PAD + idx * (96 + ROW_GAP) };
    });

    const maxRows = Math.max(promptNodes.length, agentList.length, fileNodes.length, 1);
    const width = CANVAS_PAD * 2 + NODE_WIDTH * 3 + COL_GAP * 2;
    const height = Math.max(360, CANVAS_PAD * 2 + maxRows * 146);

    return {
      prompts: promptNodes,
      agents: agentList,
      agentMetaById: metaById,
      files: fileNodes,
      wires: wireList,
      defaultPositions: positions,
      stageSize: { width, height },
    };
  }, [activities, executionStartedAt, reviewStatuses, snapshot.nodesById]);

  const getNodePos = React.useCallback(
    (id: string): Point => {
      const base = defaultPositions[id] ?? { x: CANVAS_PAD, y: CANVAS_PAD };
      const offset = nodeOffsets[id];
      return offset ? { x: base.x + offset.x, y: base.y + offset.y } : base;
    },
    [defaultPositions, nodeOffsets],
  );

  const measureWires = React.useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const stageRect = stage.getBoundingClientRect();
    const nextWires: WirePath[] = [];
    for (const wire of wires) {
      const fromEl = portRefs.current.get(wire.fromPort);
      const toEl = portRefs.current.get(wire.toPort);
      if (!fromEl || !toEl) continue;
      const fromRect = fromEl.getBoundingClientRect();
      const toRect = toEl.getBoundingClientRect();
      const x1 = (fromRect.left + fromRect.width / 2 - stageRect.left) / zoom;
      const y1 = (fromRect.top + fromRect.height / 2 - stageRect.top) / zoom;
      const x2 = (toRect.left + toRect.width / 2 - stageRect.left) / zoom;
      const y2 = (toRect.top + toRect.height / 2 - stageRect.top) / zoom;
      const dx = Math.max(52, Math.abs(x2 - x1) * 0.55);
      const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      nextWires.push({ ...wire, d, x1, y1, x2, y2 });
    }
    setWirePaths(nextWires);
  }, [wires, zoom]);

  React.useLayoutEffect(() => {
    measureWires();
  }, [measureWires, nodeOffsets, pan, prompts, agents, files]);

  React.useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measureWires());
    observer.observe(stage);
    return () => observer.disconnect();
  }, [measureWires]);

  React.useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (drag.kind === 'pan') {
        setPan({ x: drag.origX + dx, y: drag.origY + dy });
        return;
      }
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        drag.moved = true;
      }
      setNodeOffsets((prev) => ({
        ...prev,
        [drag.nodeId]: { x: drag.origX + dx / zoom, y: drag.origY + dy / zoom },
      }));
    };

    const handlePointerUp = () => {
      const drag = dragStateRef.current;
      if (drag?.kind === 'node' && drag.moved) {
        suppressClickRef.current = true;
        setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
      dragStateRef.current = null;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [zoom]);

  const startNodeDrag = (nodeId: string) => (event: React.PointerEvent) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const current = nodeOffsets[nodeId] ?? { x: 0, y: 0 };
    dragStateRef.current = {
      kind: 'node',
      nodeId,
      startX: event.clientX,
      startY: event.clientY,
      origX: current.x,
      origY: current.y,
      moved: false,
    };
  };

  const startCanvasPan = (event: React.PointerEvent) => {
    if (event.button !== 0 || event.target !== viewportRef.current && event.target !== stageRef.current) return;
    dragStateRef.current = {
      kind: 'pan',
      startX: event.clientX,
      startY: event.clientY,
      origX: pan.x,
      origY: pan.y,
    };
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setNodeOffsets({});
  };

  React.useEffect(() => {
    if (!inspectedPrompt && !inspectedAgentId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setInspectedPrompt(null);
        setInspectedAgentId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectedAgentId, inspectedPrompt]);

  if (agents.length === 0 && files.length === 0) {
    return (
      <p className="typography-meta text-muted-foreground">
        {t('agentImpact.noFiles')}
      </p>
    );
  }

  return (
    <div className="relative flex h-full min-h-[380px] flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="typography-micro text-muted-foreground">
          {t('agentControlCenter.activity.promptReceived')} → {t('agentControlCenter.details.agentName')} → {t('gitView.changes.changedFilesAria')}
        </span>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="xs"
            aria-label="Zoom out"
            disabled={zoom <= 0.6}
            onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.15) * 100) / 100))}
          >
            -
          </Button>
          <Button type="button" variant="ghost" size="xs" aria-label="Reset zoom" onClick={() => setZoom(1)}>
            <span dir="ltr" className="tabular-nums">{Math.round(zoom * 100)}%</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            aria-label="Zoom in"
            disabled={zoom >= 1.4}
            onClick={() => setZoom((z) => Math.min(1.4, Math.round((z + 0.15) * 100) / 100))}
          >
            +
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={resetView} aria-label={t('agentControlCenter.actions.refresh')}>
            <Icon name="refresh" className="size-3.5" aria-hidden />
          </Button>
        </div>
      </div>

      <div
        ref={viewportRef}
        onPointerDown={startCanvasPan}
        onWheel={(event) => {
          if (!event.ctrlKey && !event.metaKey) return;
          event.preventDefault();
          const delta = event.deltaY < 0 ? 0.1 : -0.1;
          setZoom((z) => Math.min(1.4, Math.max(0.6, Math.round((z + delta) * 100) / 100)));
        }}
        className="relative flex-1 cursor-grab overflow-auto rounded-xl border border-edge-muted active:cursor-grabbing"
        style={{
          backgroundColor: 'var(--background)',
          backgroundImage: 'radial-gradient(circle, var(--edge-muted) 1px, transparent 1px)',
          backgroundSize: `${Math.round(18 * zoom)}px ${Math.round(18 * zoom)}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
        }}
      >
        <div
          ref={stageRef}
          className="relative origin-top-left"
          style={{
            width: stageSize.width,
            height: stageSize.height,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
        >
          <svg
            aria-hidden="true"
            width={stageSize.width}
            height={stageSize.height}
            className="pointer-events-none absolute inset-0 overflow-visible"
          >
            {wirePaths.map((wire) => {
              const highlighted = hoveredKey !== null && wire.highlightKeys.includes(hoveredKey);
              const dimmed = hoveredKey !== null && !highlighted;
              const strokeColor = wire.isLive ? 'var(--status-info)' : wire.color;
              return (
                <g key={wire.id} opacity={dimmed ? 0.18 : 0.92}>
                  {wire.isLive || highlighted ? (
                    <path
                      d={wire.d}
                      fill="none"
                      stroke={strokeColor}
                      strokeOpacity={0.22}
                      strokeWidth={7}
                      strokeLinecap="round"
                    />
                  ) : null}
                  <path
                    d={wire.d}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={wire.isLive || highlighted ? 2.75 : 2.1}
                    strokeDasharray={wire.isLive ? '7 5' : undefined}
                    strokeLinecap="round"
                  >
                    {wire.isLive ? (
                      <animate
                        attributeName="stroke-dashoffset"
                        from="24"
                        to="0"
                        dur="0.8s"
                        repeatCount="indefinite"
                      />
                    ) : null}
                  </path>
                  <circle cx={wire.x1} cy={wire.y1} r={3} fill={strokeColor} />
                  <circle cx={wire.x2} cy={wire.y2} r={3} fill={strokeColor} />
                </g>
              );
            })}
          </svg>

          {prompts.map((prompt) => {
            const pos = getNodePos(prompt.id);
            return (
              <div
                key={prompt.id}
                onMouseEnter={() => setHoveredKey(prompt.key)}
                onMouseLeave={() => setHoveredKey(null)}
                style={{ width: NODE_WIDTH, transform: `translate(${pos.x}px, ${pos.y}px)` }}
                className={cn(
                  'oc-tile absolute top-0 left-0 z-10 rounded-xl border bg-background/95 shadow-sm backdrop-blur-xs transition-shadow',
                  prompt.isLive ? 'border-[var(--status-info)]' : 'border-edge-strong',
                  hoveredKey === prompt.key && 'ring-1 ring-foreground/30',
                )}
              >
                <div
                  onPointerDown={startNodeDrag(prompt.id)}
                  className="flex cursor-move items-center justify-between gap-2 rounded-t-xl border-b border-edge-muted bg-muted/40 px-2.5 py-1.5"
                >
                  <span className="flex items-center gap-1.5 typography-micro font-semibold uppercase tracking-wide text-foreground">
                    <span className="size-2 rounded-full bg-[var(--primary)]" />
                    {t('agentControlCenter.activity.promptReceived')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (suppressClickRef.current) return;
                    setInspectedPrompt(prompt);
                  }}
                  className="relative block w-full p-2.5 text-start hover:bg-interactive-hover/40"
                >
                  <p dir="auto" className="line-clamp-3 typography-meta text-foreground" title={prompt.label}>
                    {prompt.label}
                  </p>
                  <span
                    ref={setPortRef(`prompt-out:${prompt.key}`)}
                    aria-hidden
                    className="pointer-events-none absolute -end-2 top-1/2 size-3.5 -translate-y-1/2 rounded-full border-2 border-[var(--primary)] bg-background"
                  />
                </button>
              </div>
            );
          })}

          {agents.map((node) => {
            const nodeId = `agent:${node.id}`;
            const pos = getNodePos(nodeId);
            const operation = formatAgentOperationSummary(node, t);
            const isLive = node.status === 'active' || node.status === 'waiting';
            return (
              <div
                key={node.id}
                onMouseEnter={() => setHoveredKey(nodeId)}
                onMouseLeave={() => setHoveredKey(null)}
                style={{ width: NODE_WIDTH, transform: `translate(${pos.x}px, ${pos.y}px)` }}
                className={cn(
                  'oc-tile absolute top-0 left-0 z-10 rounded-xl border bg-background/95 shadow-sm backdrop-blur-xs transition-shadow',
                  isLive ? 'border-[var(--status-info)]' : 'border-edge-strong',
                  hoveredKey === nodeId && 'ring-1 ring-foreground/30',
                )}
              >
                <div
                  onPointerDown={startNodeDrag(nodeId)}
                  className="flex cursor-move items-center justify-between gap-2 rounded-t-xl border-b border-edge-muted bg-muted/40 px-2.5 py-1.5"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <AgentStatusBadge status={node.status} compact />
                    <span dir="auto" className="truncate typography-ui-label font-medium">
                      {node.agentName}
                    </span>
                  </span>
                  {isLive ? <span className="size-2 shrink-0 animate-pulse rounded-full bg-[var(--status-info)]" /> : null}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (suppressClickRef.current) return;
                    setInspectedAgentId(node.id);
                  }}
                  className="relative block w-full p-2.5 text-start hover:bg-interactive-hover/40"
                >
                  <span
                    ref={setPortRef(`agent-in:${node.id}`)}
                    aria-hidden
                    className="pointer-events-none absolute -start-2 top-1/2 size-3.5 -translate-y-1/2 rounded-full border-2 border-[var(--primary)] bg-background"
                  />
                  {node.modelName ? (
                    <span dir="ltr" className="block truncate typography-micro text-muted-foreground">
                      {node.modelName}
                    </span>
                  ) : null}
                  <span dir="auto" className="mt-0.5 block truncate typography-meta text-foreground">
                    {operation ?? node.assignedTask ?? node.sessionTitle}
                  </span>
                  <span
                    ref={setPortRef(`agent-out:${node.id}`)}
                    aria-hidden
                    className="pointer-events-none absolute -end-2 top-1/2 size-3.5 -translate-y-1/2 rounded-full border-2 border-[var(--status-info)] bg-background"
                  />
                </button>
              </div>
            );
          })}

          {files.map((file) => {
            const pos = getNodePos(file.id);
            const accent = OPERATION_ACCENT[file.latest.operation];
            return (
              <div
                key={file.fileKey}
                onMouseEnter={() => setHoveredKey(file.id)}
                onMouseLeave={() => setHoveredKey(null)}
                style={{ width: NODE_WIDTH, transform: `translate(${pos.x}px, ${pos.y}px)` }}
                className={cn(
                  'oc-tile absolute top-0 left-0 z-10 rounded-xl border bg-background/95 shadow-sm backdrop-blur-xs transition-shadow',
                  file.isLive ? 'border-[var(--status-info)]' : 'border-edge-strong',
                  hoveredKey === file.id && 'ring-1 ring-foreground/30',
                )}
              >
                <div
                  onPointerDown={startNodeDrag(file.id)}
                  className="flex cursor-move items-center justify-between gap-2 rounded-t-xl border-b border-edge-muted bg-muted/40 px-2.5 py-1.5"
                >
                  <span className="flex items-center gap-1.5 typography-micro font-semibold uppercase tracking-wide">
                    <span className="size-2 rounded-full" style={{ backgroundColor: accent }} />
                    {file.latest.operation}
                  </span>
                  <span className="flex items-center gap-1">
                    {file.isLive ? (
                      <span className="size-2 animate-pulse rounded-full bg-[var(--status-info)]" />
                    ) : file.isApproved ? (
                      <Icon name="check" className="size-3.5 text-status-success" aria-hidden />
                    ) : null}
                    <span className="tabular-nums typography-micro text-muted-foreground">
                      {file.changes.length}
                    </span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (suppressClickRef.current) return;
                    onSelectFile(file.latest);
                  }}
                  title={file.label}
                  className="relative flex w-full items-center gap-1.5 p-2.5 text-start hover:bg-interactive-hover/40"
                >
                  <span
                    ref={setPortRef(`file-in:${file.fileKey}`)}
                    aria-hidden
                    className="pointer-events-none absolute -start-2 top-1/2 size-3.5 -translate-y-1/2 rounded-full border-2 bg-background"
                    style={{ borderColor: accent }}
                  />
                  <Icon name="file-edit" className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  <span dir="ltr" className="min-w-0 flex-1 truncate typography-meta text-foreground">
                    {file.label}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {inspectedPrompt ? (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setInspectedPrompt(null)}
          className="absolute inset-0 z-30 flex items-center justify-center rounded-xl bg-background/75 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="oc-tile flex w-full max-w-lg flex-col gap-3 rounded-xl border border-edge-strong bg-background p-4 shadow-lg"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="typography-ui-header font-medium">
                {t('agentControlCenter.activity.promptReceived')}
              </h3>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t('dialog.common.actions.close')}
                onClick={() => setInspectedPrompt(null)}
              >
                <Icon name="close" className="size-4" aria-hidden />
              </Button>
            </div>
            <p dir="auto" className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-edge-muted bg-muted/30 p-3 typography-meta text-foreground">
              {inspectedPrompt.fullText}
            </p>
          </div>
        </div>
      ) : null}

      {inspectedAgentId && agentMetaById.get(inspectedAgentId) ? (() => {
        const meta = agentMetaById.get(inspectedAgentId)!;
        const targetNode = meta.node;
        return (
          <div
            role="dialog"
            aria-modal="true"
            onClick={() => setInspectedAgentId(null)}
            className="absolute inset-0 z-30 flex items-center justify-center rounded-xl bg-background/75 p-4 backdrop-blur-xs"
          >
            <div
              onClick={(event) => event.stopPropagation()}
              className="oc-tile flex w-full max-w-lg flex-col gap-3 rounded-xl border border-edge-strong bg-background p-4 shadow-lg"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <AgentStatusBadge status={targetNode.status} compact />
                  <h3 className="truncate typography-ui-header font-medium">
                    {targetNode.agentName}
                  </h3>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {targetNode.modelName ? (
                    <span dir="ltr" className="truncate typography-micro text-muted-foreground">
                      {targetNode.modelName}
                    </span>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t('dialog.common.actions.close')}
                    onClick={() => setInspectedAgentId(null)}
                  >
                    <Icon name="close" className="size-4" aria-hidden />
                  </Button>
                </div>
              </div>
              <div className="space-y-1">
                <p className="typography-micro font-medium uppercase tracking-wide text-muted-foreground">
                  {t('agentControlCenter.activity.promptReceived')}
                </p>
                <p dir="auto" className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-edge-muted bg-muted/30 p-3 typography-meta text-foreground">
                  {meta.subagentPrompt ?? t('common.unavailable')}
                </p>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setInspectedAgentId(null);
                    onSelectAgent(targetNode);
                  }}
                >
                  {t('agentControlCenter.tabs.details')}
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => {
                    setInspectedAgentId(null);
                    onSelectConversation(targetNode);
                  }}
                >
                  <Icon name="chat-1" className="size-3.5" aria-hidden />
                  {t('agentControlCenter.tabs.chat')}
                </Button>
              </div>
            </div>
          </div>
        );
      })() : null}
    </div>
  );
}
