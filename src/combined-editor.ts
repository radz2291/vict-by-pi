// ============================================================
// COMBINED EDITOR — Routes edit validation to owning grammar
// ============================================================
//
// For now, this is a pass-through that delegates to the engine's
// built-in editor validation. Language-specific editors can be
// plugged in later via the Editor interface.

import type {
  EngineNode,
  EngineEdge,
  ValidationResult,
  Editor,
  ProposedNode,
} from '@vict/engine';

export class CombinedEditor implements Editor {
  validateNodeAddition(node: ProposedNode): ValidationResult {
    // Default: accept everything (engine checks duplicates, empty IDs)
    return { valid: true, errors: [] };
  }

  validateEdgeAddition(edge: { id?: string; from: string; to: string; properties: Record<string, any>; scope: string | null }, nodes: EngineNode[]): ValidationResult {
    // Default: accept (engine checks nodes exist, cycles, self-loops)
    return { valid: true, errors: [] };
  }

  validateNodeRemoval(id: string, affectedEdges: EngineEdge[]): ValidationResult {
    // Default: accept (engine checks for connected wires)
    return { valid: true, errors: [] };
  }
}
