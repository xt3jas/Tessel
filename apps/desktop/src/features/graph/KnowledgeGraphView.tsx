import { useEffect, useMemo, useRef, useState } from 'react';
import type { Bookmark } from '@tessel/core';
import {
  ArrowLeft,
  BookOpen,
  Filter,
  Maximize2,
  Network,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

import type { LibrarySnapshot } from '../../bridge/index.js';
import type { WorkspaceNavFilter } from '../workspace/types.js';
import {
  buildKnowledgeGraph,
  hitTestGraphNode,
  stepForceLayout,
  type GraphNode,
  type GraphNodeKind,
} from './graphEngine.js';

export interface KnowledgeGraphViewProps {
  snapshot: LibrarySnapshot | null;
  onOpenBookmark: (bookmark: Bookmark) => void;
  onFilterByNav: (nav: WorkspaceNavFilter) => void;
  onFilterByQuery: (query: string) => void;
  onExitGraph: () => void;
}

const KIND_LABELS: Record<GraphNodeKind, string> = {
  topic: 'Topics',
  tag: 'Tags',
  author: 'Authors',
  bookmark: 'Bookmarks',
};

export function KnowledgeGraphView({
  snapshot,
  onOpenBookmark,
  onFilterByNav,
  onFilterByQuery,
  onExitGraph,
}: KnowledgeGraphViewProps) {
  const [includeTopics, setIncludeTopics] = useState(true);
  const [includeTags, setIncludeTags] = useState(true);
  const [includeAuthors, setIncludeAuthors] = useState(true);
  const [includeBookmarks, setIncludeBookmarks] = useState(true);
  const [query, setQuery] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
    moved: boolean;
  } | null>(null);

  const graph = useMemo(() => {
    const built = buildKnowledgeGraph(snapshot, {
      includeTopics,
      includeTags,
      includeAuthors,
      includeBookmarks,
      query,
    });
    // Pre-settle force layout synchronously so initial frame & headless renders are crisp.
    stepForceLayout(built.nodes, built.edges, { width: 840, height: 560 }, 45);
    return built;
  }, [includeAuthors, includeBookmarks, includeTags, includeTopics, query, snapshot]);

  const bookmarkLookup = useMemo(
    () => new Map((snapshot?.bookmarks ?? []).map((bm) => [bm.id, bm])),
    [snapshot?.bookmarks],
  );

  const selectedNode = selectedNodeId ? (graph.nodeById.get(selectedNodeId) ?? null) : null;
  const activeFocusId = hoveredNodeId ?? selectedNodeId;

  const neighborIds = useMemo(() => {
    const set = new Set<string>();
    if (!activeFocusId) return set;
    for (const edge of graph.edges) {
      if (edge.source === activeFocusId) set.add(edge.target);
      if (edge.target === activeFocusId) set.add(edge.source);
    }
    return set;
  }, [activeFocusId, graph.edges]);

  const selectedNeighbors = useMemo(() => {
    if (!selectedNode) return [];
    const list: GraphNode[] = [];
    for (const edge of graph.edges) {
      const otherId =
        edge.source === selectedNode.id
          ? edge.target
          : edge.target === selectedNode.id
            ? edge.source
            : null;
      if (!otherId) continue;
      const other = graph.nodeById.get(otherId);
      if (other) list.push(other);
    }
    return list.slice(0, 12);
  }, [graph.edges, graph.nodeById, selectedNode]);

  // Animate & render the HTML5 2D Canvas when running in a canvas-capable WebView/browser.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof canvas.getContext !== 'function') return;

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    let rafId = 0;
    let ticks = 0;

    const renderFrame = () => {
      if (ticks < 70) {
        stepForceLayout(graph.nodes, graph.edges, { width: canvas.width, height: canvas.height }, 1);
        ticks += 1;
      }

      const styles = getComputedStyle(document.documentElement);
      const textColor = styles.getPropertyValue('--tessel-text-primary').trim() || '#e2e8f0';
      const mutedBorder = styles.getPropertyValue('--tessel-border-color').trim() || '#64748b';
      const accent = styles.getPropertyValue('--tessel-accent').trim() || '#3b82f6';

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.translate(pan.x, pan.y);
      ctx.scale(zoom, zoom);

      // Draw edges
      for (const edge of graph.edges) {
        const src = graph.nodeById.get(edge.source);
        const dst = graph.nodeById.get(edge.target);
        if (!src || !dst) continue;
        const isHighlighted =
          activeFocusId !== null &&
          (edge.source === activeFocusId || edge.target === activeFocusId);

        ctx.beginPath();
        ctx.moveTo(src.x, src.y);
        ctx.lineTo(dst.x, dst.y);
        ctx.strokeStyle = isHighlighted ? accent : mutedBorder;
        ctx.globalAlpha = activeFocusId ? (isHighlighted ? 0.85 : 0.14) : 0.38;
        ctx.lineWidth = isHighlighted ? 1.75 : 1;
        ctx.stroke();
      }

      // Draw nodes
      for (const node of graph.nodes) {
        const isFocus = node.id === activeFocusId;
        const isNeighbor = neighborIds.has(node.id);
        ctx.globalAlpha = activeFocusId ? (isFocus || isNeighbor ? 1 : 0.28) : 0.94;

        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
        ctx.fillStyle = node.color;
        ctx.fill();

        if (isFocus) {
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = textColor;
          ctx.stroke();
        }

        if (node.kind === 'topic' || isFocus || isNeighbor || zoom >= 1.15) {
          ctx.globalAlpha = 0.92;
          ctx.font = `${node.kind === 'topic' ? '600 11px' : '500 10px'} sans-serif`;
          ctx.fillStyle = textColor;
          ctx.fillText(node.label, node.x + node.radius + 5, node.y + 3);
        }
      }

      ctx.restore();
      if (ticks < 70) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [activeFocusId, graph, neighborIds, pan.x, pan.y, zoom]);

  const sortedQuickNodes = useMemo(() => {
    return [...graph.nodes].sort((a, b) => {
      if (a.kind !== b.kind) {
        const order: Record<GraphNodeKind, number> = {
          topic: 0,
          tag: 1,
          author: 2,
          bookmark: 3,
        };
        return order[a.kind] - order[b.kind];
      }
      return b.degree - a.degree || a.label.localeCompare(b.label);
    });
  }, [graph.nodes]);

  const handleTriggerNodeAction = (node: GraphNode) => {
    if (node.kind === 'bookmark') {
      const bm = bookmarkLookup.get(node.entityId);
      if (bm) onOpenBookmark(bm);
      return;
    }
    if (node.kind === 'topic') {
      onFilterByNav({ kind: 'topic', topicId: node.entityId });
      return;
    }
    if (node.kind === 'tag') {
      onFilterByNav({ kind: 'tag', tagId: node.entityId });
      return;
    }
    onFilterByQuery(`@${node.entityId}`);
  };

  const getCanvasCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
    const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  };

  return (
    <section
      aria-label="Knowledge Graph Workspace"
      className="flex flex-col gap-4 h-full"
      data-testid="knowledge-graph-view"
    >
      {/* Controls Bar */}
      <div className="tessel-card flex flex-wrap items-center justify-between gap-3 py-3 px-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onExitGraph}
            className="tessel-pressable tessel-control px-2.5 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer"
            style={{
              backgroundColor: 'var(--tessel-bg-elevated)',
              color: 'var(--tessel-text-primary)',
            }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Feed
          </button>

          <span
            className="tessel-mono text-xs px-2 inline-flex items-center gap-1.5"
            style={{ color: 'var(--tessel-text-secondary)' }}
          >
            <Network className="h-3.5 w-3.5" style={{ color: 'var(--tessel-accent)' }} />
            <span data-testid="graph-stats">
              {graph.nodes.length} nodes · {graph.edges.length} links
            </span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center">
            <Search
              className="h-3.5 w-3.5 absolute left-2.5 pointer-events-none"
              style={{ color: 'var(--tessel-text-muted)' }}
            />
            <input
              type="search"
              aria-label="Filter graph nodes"
              placeholder="Search nodes…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="tessel-control pl-8 pr-2.5 py-1 text-xs w-44 outline-none"
              style={{
                backgroundColor: 'var(--tessel-bg-canvas)',
                color: 'var(--tessel-text-primary)',
              }}
            />
          </div>

          {(
            [
              ['topic', includeTopics, setIncludeTopics],
              ['tag', includeTags, setIncludeTags],
              ['author', includeAuthors, setIncludeAuthors],
              ['bookmark', includeBookmarks, setIncludeBookmarks],
            ] as const
          ).map(([kind, active, toggle]) => (
            <button
              key={kind}
              type="button"
              aria-pressed={active}
              onClick={() => toggle((prev) => !prev)}
              className="tessel-pressable tessel-pill px-2.5 py-1 text-[11px] font-medium cursor-pointer"
              style={{
                backgroundColor: active ? 'var(--tessel-accent-soft)' : 'var(--tessel-bg-canvas)',
                color: active ? 'var(--tessel-accent)' : 'var(--tessel-text-muted)',
              }}
            >
              {KIND_LABELS[kind]}
            </button>
          ))}
        </div>
      </div>

      {/* Canvas + Inspector Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 min-h-[440px]">
        <div className="lg:col-span-8 tessel-card p-0 relative overflow-hidden flex items-center justify-center">
          <canvas
            ref={canvasRef}
            width={840}
            height={560}
            aria-label="Interactive Bookmark Knowledge Graph Canvas"
            className="w-full h-[480px] cursor-grab active:cursor-grabbing block"
            onPointerDown={(e) => {
              dragStateRef.current = {
                active: true,
                startX: e.clientX,
                startY: e.clientY,
                origPanX: pan.x,
                origPanY: pan.y,
                moved: false,
              };
            }}
            onPointerMove={(e) => {
              const drag = dragStateRef.current;
              if (drag?.active) {
                const dx = e.clientX - drag.startX;
                const dy = e.clientY - drag.startY;
                if (Math.abs(dx) + Math.abs(dy) > 3) {
                  drag.moved = true;
                  setPan({ x: drag.origPanX + dx, y: drag.origPanY + dy });
                }
                return;
              }
              const pos = getCanvasCoords(e.clientX, e.clientY);
              const hit = hitTestGraphNode(graph.nodes, pos.x, pos.y, {
                panX: pan.x,
                panY: pan.y,
                zoom,
              });
              setHoveredNodeId(hit?.id ?? null);
            }}
            onPointerUp={(e) => {
              const drag = dragStateRef.current;
              dragStateRef.current = null;
              if (drag?.moved) return;

              const pos = getCanvasCoords(e.clientX, e.clientY);
              const hit = hitTestGraphNode(graph.nodes, pos.x, pos.y, {
                panX: pan.x,
                panY: pan.y,
                zoom,
              });
              setSelectedNodeId(hit?.id ?? null);
            }}
            onDoubleClick={(e) => {
              const pos = getCanvasCoords(e.clientX, e.clientY);
              const hit = hitTestGraphNode(graph.nodes, pos.x, pos.y, {
                panX: pan.x,
                panY: pos.y,
                zoom,
              });
              if (hit) handleTriggerNodeAction(hit);
            }}
            onWheel={(e) => {
              const factor = e.deltaY < 0 ? 1.1 : 0.9;
              setZoom((prev) => Math.max(0.45, Math.min(2.5, Number((prev * factor).toFixed(2)))));
            }}
          />

          {/* Canvas Zoom Controls */}
          <div className="absolute bottom-3 right-3 flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Zoom out graph"
              onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.15).toFixed(2))))}
              className="tessel-pressable tessel-control p-1.5 cursor-pointer"
              style={{
                backgroundColor: 'var(--tessel-bg-elevated)',
                color: 'var(--tessel-text-primary)',
              }}
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Zoom in graph"
              onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
              className="tessel-pressable tessel-control p-1.5 cursor-pointer"
              style={{
                backgroundColor: 'var(--tessel-bg-elevated)',
                color: 'var(--tessel-text-primary)',
              }}
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Reset graph view"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className="tessel-pressable tessel-control p-1.5 cursor-pointer"
              style={{
                backgroundColor: 'var(--tessel-bg-elevated)',
                color: 'var(--tessel-text-primary)',
              }}
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Accessible Inspector & Quick-Jump Index */}
        <aside
          aria-label="Graph Node Inspector"
          className="lg:col-span-4 tessel-card flex flex-col gap-4 max-h-[520px] overflow-y-auto"
        >
          {selectedNode ? (
            <div data-testid="graph-node-inspector" className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span
                    className="tessel-pill px-2 py-0.5 tessel-mono text-[10px] uppercase"
                    style={{
                      backgroundColor: 'var(--tessel-accent-soft)',
                      color: 'var(--tessel-accent)',
                    }}
                  >
                    {selectedNode.kind}
                  </span>
                  <h3 className="tessel-heading text-sm mt-2">{selectedNode.label}</h3>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--tessel-text-secondary)' }}>
                    {selectedNode.subtitle}
                  </p>
                </div>
                <span className="tessel-mono text-[11px]" style={{ color: 'var(--tessel-text-muted)' }}>
                  {selectedNode.degree} links
                </span>
              </div>

              <button
                type="button"
                onClick={() => handleTriggerNodeAction(selectedNode)}
                className="tessel-pressable tessel-control px-3 py-2 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                style={{
                  backgroundColor: 'var(--tessel-accent)',
                  color: '#ffffff',
                }}
              >
                {selectedNode.kind === 'bookmark' ? (
                  <>
                    <BookOpen className="h-3.5 w-3.5" />
                    Open in Reader
                  </>
                ) : selectedNode.kind === 'author' ? (
                  <>
                    <Filter className="h-3.5 w-3.5" />
                    Filter by Author
                  </>
                ) : (
                  <>
                    <Filter className="h-3.5 w-3.5" />
                    Filter Feed
                  </>
                )}
              </button>

              {selectedNeighbors.length > 0 ? (
                <div className="flex flex-col gap-1.5 pt-1 border-t" style={{ borderColor: 'var(--tessel-border-color)' }}>
                  <span className="text-[11px] font-medium" style={{ color: 'var(--tessel-text-muted)' }}>
                    Connected Nodes
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedNeighbors.map((nb) => (
                      <button
                        key={nb.id}
                        type="button"
                        onClick={() => setSelectedNodeId(nb.id)}
                        className="tessel-pressable tessel-pill px-2 py-0.5 text-[11px] cursor-pointer"
                        style={{
                          backgroundColor: 'var(--tessel-bg-canvas)',
                          color: 'var(--tessel-text-primary)',
                        }}
                      >
                        {nb.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              <h3 className="tessel-heading text-xs uppercase tracking-wider" style={{ color: 'var(--tessel-text-muted)' }}>
                Select a Node
              </h3>
              <p className="text-xs" style={{ color: 'var(--tessel-text-secondary)' }}>
                Click any canvas node or select from the accessible index below to inspect
                topic/tag/author connections or jump directly to the feed or reader.
              </p>
            </div>
          )}

          <div
            className="border-t pt-3 flex flex-col gap-1.5"
            style={{ borderColor: 'var(--tessel-border-color)' }}
            data-testid="graph-node-list"
          >
            <span className="text-[11px] font-medium" style={{ color: 'var(--tessel-text-muted)' }}>
              Graph Index ({sortedQuickNodes.length})
            </span>
            <div className="flex flex-col gap-1 max-h-60 overflow-y-auto">
              {sortedQuickNodes.map((node) => {
                const isSelected = node.id === selectedNodeId;
                return (
                  <button
                    key={node.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedNodeId(node.id)}
                    className="tessel-pressable tessel-control px-2.5 py-1.5 text-left text-xs flex items-center justify-between gap-2 cursor-pointer"
                    style={{
                      backgroundColor: isSelected
                        ? 'var(--tessel-accent-soft)'
                        : 'var(--tessel-bg-canvas)',
                      color: isSelected
                        ? 'var(--tessel-accent)'
                        : 'var(--tessel-text-primary)',
                    }}
                  >
                    <span className="inline-flex items-center gap-2 min-w-0 truncate">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: node.color }}
                      />
                      <span className="truncate">{node.label}</span>
                    </span>
                    <span className="tessel-mono text-[10px] shrink-0" style={{ color: 'var(--tessel-text-muted)' }}>
                      {node.kind}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
