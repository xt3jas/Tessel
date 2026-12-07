import type { Bookmark } from '@tessel/core';

import type { LibrarySnapshot } from '../../bridge/index.js';

export type GraphNodeKind = 'topic' | 'tag' | 'author' | 'bookmark';

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  entityId: string;
  label: string;
  subtitle: string;
  color: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  degree: number;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: 'topic' | 'tag' | 'author';
}

export interface GraphFilterOptions {
  includeTopics: boolean;
  includeTags: boolean;
  includeAuthors: boolean;
  includeBookmarks: boolean;
  query: string;
}

export interface KnowledgeGraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
  nodeById: Map<string, GraphNode>;
}

const DEFAULT_FILTER_OPTIONS: GraphFilterOptions = {
  includeTopics: true,
  includeTags: true,
  includeAuthors: true,
  includeBookmarks: true,
  query: '',
};

const KIND_COLORS: Record<GraphNodeKind, string> = {
  topic: '#0a84ff',
  tag: '#10b981',
  author: '#f59e0b',
  bookmark: '#8b5cf6',
};

function placeOnRing(
  index: number,
  total: number,
  ringRadius: number,
  phaseOffset: number,
): { x: number; y: number } {
  const safeTotal = Math.max(1, total);
  const angle = (index / safeTotal) * Math.PI * 2 + phaseOffset;
  return {
    x: 420 + Math.cos(angle) * ringRadius,
    y: 280 + Math.sin(angle) * ringRadius,
  };
}

function truncateLabel(raw: string, maxLen = 36): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

/**
 * Builds a Knowledge Graph connecting active bookmarks to their Topics, Tags, and Authors.
 */
export function buildKnowledgeGraph(
  snapshot: LibrarySnapshot | null,
  options: Partial<GraphFilterOptions> = {},
): KnowledgeGraphData {
  const opts: GraphFilterOptions = { ...DEFAULT_FILTER_OPTIONS, ...options };
  if (!snapshot) {
    return { nodes: [], edges: [], nodeById: new Map() };
  }

  const normalizedQuery = opts.query.trim().toLowerCase();
  const activeTopics = snapshot.topics.filter((t) => t.deletedAt === null);
  const activeTags = snapshot.tags.filter((t) => t.deletedAt === null);
  const activeBookmarks = snapshot.bookmarks.filter((b) => b.deletedAt === null);

  const topicById = new Map(activeTopics.map((t) => [t.id, t]));
  const tagById = new Map(activeTags.map((t) => [t.id, t]));

  const nodeMap = new Map<string, GraphNode>();
  const edgeMap = new Map<string, GraphEdge>();

  const ensureNode = (
    id: string,
    kind: GraphNodeKind,
    entityId: string,
    label: string,
    subtitle: string,
    color: string,
  ): GraphNode => {
    const existing = nodeMap.get(id);
    if (existing) return existing;
    const node: GraphNode = {
      id,
      kind,
      entityId,
      label,
      subtitle,
      color,
      x: 420,
      y: 280,
      vx: 0,
      vy: 0,
      radius: kind === 'topic' ? 14 : kind === 'bookmark' ? 8 : 10,
      degree: 0,
    };
    nodeMap.set(id, node);
    return node;
  };

  const addEdge = (source: string, target: string, kind: GraphEdge['kind']) => {
    const id = `${kind}:${source}->${target}`;
    if (!edgeMap.has(id)) {
      edgeMap.set(id, { id, source, target, kind });
    }
  };

  const matchesBookmarkQuery = (bm: Bookmark): boolean => {
    if (!normalizedQuery) return true;
    const topicName = bm.topicId ? (topicById.get(bm.topicId)?.name ?? '') : '';
    const tagNames = bm.tagIds.map((tid) => tagById.get(tid)?.name ?? '').join(' ');
    const haystack = [
      bm.summary ?? '',
      bm.text,
      bm.authorHandle,
      bm.authorName,
      topicName,
      tagNames,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  };

  for (const bm of activeBookmarks) {
    if (!matchesBookmarkQuery(bm)) continue;

    const bmNodeId = `bookmark:${bm.id}`;
    if (opts.includeBookmarks) {
      ensureNode(
        bmNodeId,
        'bookmark',
        bm.id,
        truncateLabel(bm.summary ?? bm.text, 34),
        `@${bm.authorHandle} · ${bm.contentType}`,
        KIND_COLORS.bookmark,
      );
    }

    if (opts.includeTopics && bm.topicId) {
      const topic = topicById.get(bm.topicId);
      if (topic) {
        const topicNodeId = `topic:${topic.id}`;
        ensureNode(
          topicNodeId,
          'topic',
          topic.id,
          topic.name,
          topic.description ?? 'Topic bucket',
          topic.color || KIND_COLORS.topic,
        );
        if (opts.includeBookmarks) {
          addEdge(bmNodeId, topicNodeId, 'topic');
        }
      }
    }

    if (opts.includeTags) {
      for (const tagId of bm.tagIds) {
        const tag = tagById.get(tagId);
        if (!tag) continue;
        const tagNodeId = `tag:${tag.id}`;
        ensureNode(
          tagNodeId,
          'tag',
          tag.id,
          `#${tag.name}`,
          'Semantic Tag',
          tag.color ?? KIND_COLORS.tag,
        );
        if (opts.includeBookmarks) {
          addEdge(bmNodeId, tagNodeId, 'tag');
        }
        if (opts.includeTopics && bm.topicId && topicById.has(bm.topicId)) {
          addEdge(tagNodeId, `topic:${bm.topicId}`, 'topic');
        }
      }
    }

    if (opts.includeAuthors) {
      const handle = bm.authorHandle.replace(/^@/, '').toLowerCase();
      const authorNodeId = `author:${handle}`;
      ensureNode(
        authorNodeId,
        'author',
        handle,
        `@${handle}`,
        bm.authorName,
        KIND_COLORS.author,
      );
      if (opts.includeBookmarks) {
        addEdge(bmNodeId, authorNodeId, 'author');
      }
      if (opts.includeTopics && bm.topicId && topicById.has(bm.topicId)) {
        addEdge(authorNodeId, `topic:${bm.topicId}`, 'topic');
      }
    }
  }

  // Filter standalone entity matches when bookmarks are hidden and query is active
  if (!opts.includeBookmarks && normalizedQuery) {
    for (const [id, node] of nodeMap.entries()) {
      if (
        !node.label.toLowerCase().includes(normalizedQuery) &&
        !node.subtitle.toLowerCase().includes(normalizedQuery)
      ) {
        nodeMap.delete(id);
      }
    }
    for (const [edgeId, edge] of edgeMap.entries()) {
      if (!nodeMap.has(edge.source) || !nodeMap.has(edge.target)) {
        edgeMap.delete(edgeId);
      }
    }
  }

  const nodes = Array.from(nodeMap.values());
  const edges = Array.from(edgeMap.values());

  // Compute node degree and degree-scaled radii
  for (const edge of edges) {
    const src = nodeMap.get(edge.source);
    const dst = nodeMap.get(edge.target);
    if (src) src.degree += 1;
    if (dst) dst.degree += 1;
  }

  // Arrange initial positions deterministically on concentric rings by node kind
  const byKind: Record<GraphNodeKind, GraphNode[]> = {
    topic: [],
    tag: [],
    author: [],
    bookmark: [],
  };
  for (const node of nodes) {
    byKind[node.kind].push(node);
    const base = node.kind === 'topic' ? 12 : node.kind === 'bookmark' ? 7 : 9;
    node.radius = Math.min(24, base + Math.sqrt(node.degree) * 2.1);
  }

  const rings: Array<{ list: GraphNode[]; radius: number; phase: number }> = [
    { list: byKind.topic, radius: 75, phase: 0.1 },
    { list: byKind.tag, radius: 145, phase: 0.5 },
    { list: byKind.author, radius: 185, phase: 1.1 },
    { list: byKind.bookmark, radius: 235, phase: 0.25 },
  ];

  for (const ring of rings) {
    for (let i = 0; i < ring.list.length; i += 1) {
      const node = ring.list[i];
      if (!node) continue;
      const pos = placeOnRing(i, ring.list.length, ring.radius, ring.phase);
      node.x = pos.x;
      node.y = pos.y;
    }
  }

  return { nodes, edges, nodeById: nodeMap };
}

/**
 * Advances the force-directed layout simulation in-place by `iterations` ticks.
 */
export function stepForceLayout(
  nodes: GraphNode[],
  edges: readonly GraphEdge[],
  bounds: { width: number; height: number },
  iterations = 1,
): void {
  if (nodes.length === 0) return;

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const cx = bounds.width / 2;
  const cy = bounds.height / 2;
  const repulsion = 1400;
  const springRest = 78;
  const springStrength = 0.032;
  const gravity = 0.012;
  const damping = 0.78;
  const margin = 28;

  for (let step = 0; step < iterations; step += 1) {
    // Pairwise Coulomb repulsion
    for (let i = 0; i < nodes.length; i += 1) {
      const a = nodes[i];
      if (!a) continue;
      for (let j = i + 1; j < nodes.length; j += 1) {
        const b = nodes[j];
        if (!b) continue;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let distSq = dx * dx + dy * dy;
        if (distSq < 1) {
          dx = 1;
          dy = 0.5;
          distSq = 1.25;
        }
        const dist = Math.sqrt(distSq);
        const force = repulsion / distSq;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        a.vx -= fx;
        a.vy -= fy;
        b.vx += fx;
        b.vy += fy;
      }
    }

    // Hooke spring attraction along edges
    for (const edge of edges) {
      const src = nodeById.get(edge.source);
      const dst = nodeById.get(edge.target);
      if (!src || !dst) continue;
      const dx = dst.x - src.x;
      const dy = dst.y - src.y;
      const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
      const delta = dist - springRest;
      const force = delta * springStrength;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      src.vx += fx;
      src.vy += fy;
      dst.vx -= fx;
      dst.vy -= fy;
    }

    // Center gravity, integration & bounds clamping
    for (const node of nodes) {
      node.vx = (node.vx + (cx - node.x) * gravity) * damping;
      node.vy = (node.vy + (cy - node.y) * gravity) * damping;
      node.x += Math.max(-18, Math.min(18, node.vx));
      node.y += Math.max(-18, Math.min(18, node.vy));
      node.x = Math.max(margin, Math.min(bounds.width - margin, node.x));
      node.y = Math.max(margin, Math.min(bounds.height - margin, node.y));
    }
  }
}

/** Hit-tests screen coordinates against graph nodes under the current pan/zoom transform. */
export function hitTestGraphNode(
  nodes: readonly GraphNode[],
  screenX: number,
  screenY: number,
  transform: { panX: number; panY: number; zoom: number },
): GraphNode | null {
  const safeZoom = Math.max(0.1, transform.zoom);
  const worldX = (screenX - transform.panX) / safeZoom;
  const worldY = (screenY - transform.panY) / safeZoom;

  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const node = nodes[i];
    if (!node) continue;
    const dx = worldX - node.x;
    const dy = worldY - node.y;
    const hitRadius = node.radius + 5;
    if (dx * dx + dy * dy <= hitRadius * hitRadius) {
      return node;
    }
  }
  return null;
}
