// ============================================================
// VALIDATION — Type adjacency and edge validation
// ============================================================
//
// Generic type validation. No AppPiece or language-specific types.
// Takes type inventory + adjacency rules as parameters.

import type { EngineNode, EngineEdge, ValidationResult, ValidationError } from '@vict/engine';
import type { Piece } from '../types.js';

// ── Connection Rules ────────────────────────────────────────

export function isConnectionValid(
  from: string,
  to: string,
  validConnections: [string, string][]
): boolean {
  return validConnections.some(([f, t]) => f === from && t === to);
}

// ── Edge Validation ─────────────────────────────────────────

export function validateEdge(
  edge: EngineEdge,
  nodes: EngineNode[],
  pieceLookup: (id: string) => Piece | undefined,
  validConnections: [string, string][]
): ValidationResult {
  const fromNode = nodes.find(n => n.id === edge.from);
  const toNode = nodes.find(n => n.id === edge.to);

  if (!fromNode || !toNode) {
    return { valid: true, errors: [] }; // node existence checked by engine
  }

  const fromPiece = pieceLookup(edge.from);
  const toPiece = pieceLookup(edge.to);

  if (!fromPiece || !toPiece) {
    return { valid: true, errors: [] };
  }

  if (!isConnectionValid(fromPiece.type, toPiece.type, validConnections)) {
    return {
      valid: false,
      errors: [{
        message: `Invalid connection: ${fromPiece.type} → ${toPiece.type} (${edge.from} → ${edge.to})`,
        edgeId: edge.id,
      }],
    };
  }

  return { valid: true, errors: [] };
}
