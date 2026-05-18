// ============================================================
// EDGE SYSTEM — Store and find connections between nodes
// ============================================================
//
// Creates, reads, updates, deletes edges.
// Validates that from/to reference existing nodes.
// Doesn't know which connections are semantically legal.

import type { EngineEdge } from './types.js';
import type { NodeSystem } from './node.js';

export class EdgeSystem {
  private edges = new Map<string, EngineEdge>();
  private outgoing = new Map<string, EngineEdge[]>();  // from → edges
  private incoming = new Map<string, EngineEdge[]>();  // to → edges
  private nodeSystem: NodeSystem;

  constructor(nodeSystem: NodeSystem) {
    this.nodeSystem = nodeSystem;
  }

  /** Create a new edge. Rejects if from/to don't exist as nodes. */
  create(
    id: string,
    from: string,
    to: string,
    properties: Record<string, any> = {},
    scope: string | null = null
  ): EngineEdge {
    if (this.edges.has(id)) {
      throw new Error(`Edge already exists: ${id}`);
    }
    if (!this.nodeSystem.exists(from)) {
      throw new Error(`Edge source node not found: ${from}`);
    }
    if (!this.nodeSystem.exists(to)) {
      throw new Error(`Edge target node not found: ${to}`);
    }

    const edge: EngineEdge = { id, from, to, properties, scope };
    this.edges.set(id, edge);

    // Index for fast lookup
    this.addToIndex(this.outgoing, from, edge);
    this.addToIndex(this.incoming, to, edge);

    return edge;
  }

  /** Retrieve an edge by ID */
  read(id: string): EngineEdge | undefined {
    return this.edges.get(id);
  }

  /** Update an edge's properties (merges with existing) */
  update(id: string, properties: Record<string, any>): void {
    const edge = this.edges.get(id);
    if (!edge) throw new Error(`Edge not found: ${id}`);
    edge.properties = { ...edge.properties, ...properties };
  }

  /** Delete an edge */
  delete(id: string): void {
    const edge = this.edges.get(id);
    if (!edge) return;

    // Remove from indexes
    this.removeFromIndex(this.outgoing, edge.from, id);
    this.removeFromIndex(this.incoming, edge.to, id);

    this.edges.delete(id);
  }

  /** List all edges, optionally filtered */
  list(filter?: { from?: string; to?: string; scope?: string | null }): EngineEdge[] {
    let result = Array.from(this.edges.values());

    if (filter?.from !== undefined) {
      result = result.filter(e => e.from === filter.from);
    }
    if (filter?.to !== undefined) {
      result = result.filter(e => e.to === filter.to);
    }
    if (filter?.scope !== undefined) {
      result = result.filter(e => e.scope === filter.scope);
    }

    return result;
  }

  /** Get all edges leaving a node */
  getOutgoing(nodeId: string): EngineEdge[] {
    return this.outgoing.get(nodeId) ?? [];
  }

  /** Get all edges arriving at a node */
  getIncoming(nodeId: string): EngineEdge[] {
    return this.incoming.get(nodeId) ?? [];
  }

  /** Delete all edges connected to a node (both incoming and outgoing) */
  deleteAllForNode(nodeId: string): void {
    const outEdges = this.getOutgoing(nodeId);
    const inEdges = this.getIncoming(nodeId);
    for (const e of outEdges) this.delete(e.id);
    for (const e of inEdges) this.delete(e.id);
  }

  /** Remove all edges */
  clear(): void {
    this.edges.clear();
    this.outgoing.clear();
    this.incoming.clear();
  }

  /** Total edge count */
  get size(): number {
    return this.edges.size;
  }

  // ── Internal ──

  private addToIndex(index: Map<string, EngineEdge[]>, key: string, edge: EngineEdge): void {
    if (!index.has(key)) {
      index.set(key, []);
    }
    index.get(key)!.push(edge);
  }

  private removeFromIndex(index: Map<string, EngineEdge[]>, key: string, edgeId: string): void {
    const list = index.get(key);
    if (!list) return;
    const filtered = list.filter(e => e.id !== edgeId);
    if (filtered.length === 0) {
      index.delete(key);
    } else {
      index.set(key, filtered);
    }
  }
}
