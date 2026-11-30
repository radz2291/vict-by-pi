// ============================================================
// COMPOSITION SYSTEM — Nodes inside nodes
// ============================================================
//
// Manages parent-child relationships between nodes.
// Enables sub-graphs: a node can contain other nodes,
// which can contain other nodes, as deep as needed.
// The engine treats every level the same.

import type { EngineNode } from './types.js';
import type { NodeSystem } from './node.js';

export class CompositionSystem {
  private nodeSystem: NodeSystem;

  constructor(nodeSystem: NodeSystem) {
    this.nodeSystem = nodeSystem;
  }

  /** Add a child node to a parent. Rejects cycles. */
  addChild(parentId: string, childId: string): void {
    const parent = this.nodeSystem.read(parentId);
    if (!parent) throw new Error(`Parent node not found: ${parentId}`);

    const child = this.nodeSystem.read(childId);
    if (!child) throw new Error(`Child node not found: ${childId}`);

    // Can't be its own child
    if (parentId === childId) {
      throw new Error(`A node cannot contain itself: ${parentId}`);
    }

    // Check for cycles: child cannot be an ancestor of parent
    if (this.isAncestor(childId, parentId)) {
      throw new Error(`Cycle detected: adding ${childId} as child of ${parentId} would create a cycle`);
    }

    // If child already has a parent, remove from old parent first
    if (child.parent) {
      this.removeChild(child.parent, childId);
    }

    // Wire it up
    parent.children.push(childId);
    child.parent = parentId;
  }

  /** Remove a child from its parent. Child becomes root-level. */
  removeChild(parentId: string, childId: string): void {
    const parent = this.nodeSystem.read(parentId);
    if (!parent) throw new Error(`Parent node not found: ${parentId}`);

    const child = this.nodeSystem.read(childId);
    if (!child) throw new Error(`Child node not found: ${childId}`);

    parent.children = parent.children.filter(id => id !== childId);
    child.parent = null;
  }

  /** Get all direct children of a node */
  getChildren(parentId: string): EngineNode[] {
    const parent = this.nodeSystem.read(parentId);
    if (!parent) return [];

    const children: EngineNode[] = [];
    for (const childId of parent.children) {
      const child = this.nodeSystem.read(childId);
      if (child) children.push(child);
    }
    return children;
  }

  /** Get the parent of a node, or null if root */
  getParent(nodeId: string): EngineNode | null {
    const node = this.nodeSystem.read(nodeId);
    if (!node || !node.parent) return null;
    return this.nodeSystem.read(node.parent) ?? null;
  }

  /** Get how deep a node is nested. Root = 0. */
  getDepth(nodeId: string): number {
    let depth = 0;
    let current = this.nodeSystem.read(nodeId);
    while (current?.parent) {
      depth++;
      current = this.nodeSystem.read(current.parent);
    }
    return depth;
  }

  /** Get all descendants of a node (recursive, depth-first) */
  flatten(parentId: string): EngineNode[] {
    const result: EngineNode[] = [];
    const stack = [...this.getChildren(parentId)];

    while (stack.length > 0) {
      const current = stack.pop()!;
      result.push(current);
      // Push children in reverse so we get left-to-right order
      const children = this.getChildren(current.id);
      for (let i = children.length - 1; i >= 0; i--) {
        stack.push(children[i]);
      }
    }

    return result;
  }

  /** Check if a node is root (no parent) */
  isRoot(nodeId: string): boolean {
    const node = this.nodeSystem.read(nodeId);
    return node ? node.parent === null : false;
  }

  // ── Internal ──

  /** Check if ancestorId is an ancestor of nodeId (walk up the tree) */
  private isAncestor(ancestorId: string, nodeId: string): boolean {
    let current = this.nodeSystem.read(nodeId);
    while (current?.parent) {
      if (current.parent === ancestorId) return true;
      current = this.nodeSystem.read(current.parent);
    }
    return false;
  }
}
