// ============================================================
// NODE SYSTEM — Store and find nodes
// ============================================================
//
// Creates, reads, updates, deletes nodes.
// Stores properties it doesn't interpret.
// Doesn't know what a "Function" or "Data" is.

import type { EngineNode } from './types.js';

export class NodeSystem {
  private nodes = new Map<string, EngineNode>();

  /** Register a new node. Rejects if ID already exists. */
  create(id: string, type: string, properties: Record<string, any> = {}): EngineNode {
    if (this.nodes.has(id)) {
      throw new Error(`Node already exists: ${id}`);
    }
    const node: EngineNode = { id, type, properties, children: [], parent: null };
    this.nodes.set(id, node);
    return node;
  }

  /** Retrieve a node by ID */
  read(id: string): EngineNode | undefined {
    return this.nodes.get(id);
  }

  /** Update a node's properties (merges with existing) */
  update(id: string, properties: Record<string, any>): void {
    const node = this.nodes.get(id);
    if (!node) throw new Error(`Node not found: ${id}`);
    node.properties = { ...node.properties, ...properties };
  }

  /** Delete a node. Does NOT delete connected edges — that's the caller's job. */
  delete(id: string): void {
    const node = this.nodes.get(id);
    if (!node) return;

    // Remove from parent's children list
    if (node.parent) {
      const parent = this.nodes.get(node.parent);
      if (parent) {
        parent.children = parent.children.filter(cid => cid !== id);
      }
    }

    // Orphan children — they become root-level
    for (const childId of node.children) {
      const child = this.nodes.get(childId);
      if (child) {
        child.parent = null;
      }
    }

    this.nodes.delete(id);
  }

  /** Check if a node exists */
  exists(id: string): boolean {
    return this.nodes.has(id);
  }

  /** List all nodes, optionally filtered by type or parent */
  list(filter?: { type?: string; parent?: string | null }): EngineNode[] {
    let result = Array.from(this.nodes.values());

    if (filter?.type !== undefined) {
      result = result.filter(n => n.type === filter.type);
    }
    if (filter?.parent !== undefined) {
      result = result.filter(n => n.parent === filter.parent);
    }

    return result;
  }

  /** Remove all nodes */
  clear(): void {
    this.nodes.clear();
  }

  /** Total node count */
  get size(): number {
    return this.nodes.size;
  }
}
