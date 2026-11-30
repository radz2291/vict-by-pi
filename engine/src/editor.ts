// ============================================================
// EDITOR — Live editing with incremental validation
// ============================================================
//
// Validates proposed changes to a running graph.
// Does NOT execute changes — only checks whether they're valid.
//
// Cycle detection uses forward-walk from the target node.
// If we reach the source, adding the edge would create a cycle.

import type {
  EngineNode,
  EngineEdge,
  ProposedNode,
  ProposedEdge,
  ValidationResult,
  ValidationError,
} from './types.js';
import type { EdgeSystem } from './edge.js';
import type { NodeSystem } from './node.js';

export class EditorSystem {
  private nodeSystem: NodeSystem;
  private edgeSystem: EdgeSystem;

  constructor(nodeSystem: NodeSystem, edgeSystem: EdgeSystem) {
    this.nodeSystem = nodeSystem;
    this.edgeSystem = edgeSystem;
  }

  // ── Node Operations ───────────────────────────────────────

  /** Validate adding a new node */
  validateNodeAddition(node: ProposedNode): ValidationResult {
    const errors: ValidationError[] = [];

    if (!node.id || node.id.trim() === '') {
      errors.push({ message: 'Node ID is required', nodeId: node.id });
    }

    if (!node.type || node.type.trim() === '') {
      errors.push({ message: `Node "${node.id}" missing type`, nodeId: node.id });
    }

    if (this.nodeSystem.read(node.id)) {
      errors.push({ message: `Node already exists: ${node.id}`, nodeId: node.id });
    }

    return { valid: errors.length === 0, errors };
  }

  /** Validate removing a node */
  validateNodeRemoval(id: string, affectedEdges: EngineEdge[]): ValidationResult {
    const errors: ValidationError[] = [];

    if (!this.nodeSystem.read(id)) {
      errors.push({ message: `Node not found: ${id}`, nodeId: id });
    }

    if (affectedEdges.length > 0) {
      errors.push({
        message: `Node "${id}" has ${affectedEdges.length} connected wire(s) — remove wires first`,
        nodeId: id,
      });
    }

    return { valid: errors.length === 0, errors };
  }

  // ── Edge Operations ───────────────────────────────────────

  /** Validate adding a new edge */
  validateEdgeAddition(edge: ProposedEdge, nodes: EngineNode[]): ValidationResult {
    const errors: ValidationError[] = [];

    // Self-loop check (before cycle detection, which also catches it)
    if (edge.from === edge.to) {
      errors.push({
        message: `Self-loop not allowed: ${edge.from} → ${edge.to}`,
        edgeId: edge.id,
      });
      return { valid: false, errors };
    }

    // Check source node exists
    if (!this.nodeSystem.read(edge.from)) {
      errors.push({ message: `Edge source node not found: ${edge.from}`, edgeId: edge.id });
    }

    // Check target node exists
    if (!this.nodeSystem.read(edge.to)) {
      errors.push({ message: `Edge target node not found: ${edge.to}`, edgeId: edge.id });
    }

    // Check for duplicate edge (same from/to)
    if (edge.id && this.edgeSystem.read(edge.id)) {
      errors.push({ message: `Edge already exists: ${edge.id}`, edgeId: edge.id });
    }

    // Check for cycle
    if (this.nodeSystem.read(edge.from) && this.nodeSystem.read(edge.to)) {
      if (this.wouldCreateCycle(edge.from, edge.to)) {
        errors.push({
          message: `Edge ${edge.from} → ${edge.to} would create a cycle — forward-only signal flow required`,
          edgeId: edge.id,
        });
      }
    }

    return { valid: errors.length === 0, errors };
  }

  /** Validate removing an edge. Returns warnings for orphans. */
  validateEdgeRemoval(id: string): ValidationResult {
    const errors: ValidationError[] = [];
    const warnings: ValidationError[] = [];

    const edge = this.edgeSystem.read(id);
    if (!edge) {
      errors.push({ message: `Edge not found: ${id}`, edgeId: id });
      return { valid: false, errors };
    }

    // Check if removal orphans the target
    const targetIncoming = this.edgeSystem.getIncoming(edge.to).filter(e => e.id !== id);
    const targetOutgoing = this.edgeSystem.getOutgoing(edge.to);

    if (targetIncoming.length === 0 && targetOutgoing.length > 0) {
      // Target has no incoming wires after removal but still has outgoing
      // Not an error — just a warning (orphaned piece)
      warnings.push({
        message: `Removing edge "${id}" will orphan node "${edge.to}" — no incoming wires`,
        nodeId: edge.to,
      });
    }

    return { valid: true, errors: [...errors, ...warnings] };
  }

  // ── Cycle Detection ───────────────────────────────────────

  /**
   * Would adding an edge from `source` to `target` create a cycle?
   * Walk forward from `target`. If we reach `source`, yes.
   */
  private wouldCreateCycle(source: string, target: string): boolean {
    const visited = new Set<string>();
    const queue: string[] = [target];

    while (queue.length > 0) {
      const current = queue.shift()!;

      if (current === source) {
        return true;
      }

      if (visited.has(current)) {
        continue;
      }
      visited.add(current);

      const outgoing = this.edgeSystem.getOutgoing(current);
      for (const edge of outgoing) {
        if (!visited.has(edge.to)) {
          queue.push(edge.to);
        }
      }
    }

    return false;
  }
}
