// ============================================================
// VALIDATION — Full graph validation
// ============================================================
//
// Generic graph validation. Works with any language's pieces.
// Takes pieceLookup + validTypes + validConnections as parameters.

import type { EngineNode, EngineEdge, ValidationResult, ValidationError } from '@vict/engine';
import type { Piece } from '../types.js';

export interface GraphValidationOptions {
  hasModules?: boolean;
}

export function validateGraph(
  nodes: EngineNode[],
  _edges: EngineEdge[],
  pieceLookup: (id: string) => Piece | undefined,
  validConnections: [string, string][],
  validTypes: string[],
  options?: GraphValidationOptions
): ValidationResult {
  const errors: ValidationError[] = [];
  const hasModules = options?.hasModules ?? false;

  // Validate each piece
  const seenIds = new Set<string>();
  for (const node of nodes) {
    const piece = pieceLookup(node.id);
    if (!piece) continue;

    if (!piece.id) {
      errors.push({ message: `Piece missing ID`, nodeId: node.id });
    }
    if (!piece.type) {
      errors.push({ message: `Piece "${piece.id}" missing type`, nodeId: node.id });
    }
    if (!piece.does) {
      errors.push({ message: `Piece "${piece.id}" missing does`, nodeId: node.id });
    }

    if (piece.type && !validTypes.includes(piece.type)) {
      errors.push({ message: `Piece "${piece.id}" has invalid type "${piece.type}"`, nodeId: node.id });
    }

    if (seenIds.has(piece.id)) {
      errors.push({ message: `Duplicate piece ID "${piece.id}"`, nodeId: node.id });
    }
    seenIds.add(piece.id);
  }

  // Skip cross-reference checks when modules present
  if (!hasModules) {
    // Validate composition
    for (const node of nodes) {
      const piece = pieceLookup(node.id);
      if (!piece?.contains) continue;

      for (const innerId of piece.contains) {
        const innerPiece = pieceLookup(innerId);
        if (!innerPiece) {
          errors.push({ message: `Piece "${piece.id}" contains "${innerId}" which doesn't exist`, nodeId: piece.id });
        } else if (innerPiece.type !== piece.type) {
          errors.push({ message: `Piece "${piece.id}" (${piece.type}) contains "${innerId}" (${innerPiece.type}) — composition requires same type`, nodeId: piece.id });
        }
      }
    }

    // Validate source references
    for (const node of nodes) {
      const piece = pieceLookup(node.id);
      if (piece?.properties?.source && !pieceLookup(piece.properties.source)) {
        errors.push({ message: `Piece "${piece.id}" has source "${piece.properties.source}" which doesn't exist`, nodeId: piece.id });
      }
    }

    // Orphan warnings
    for (const node of nodes) {
      const piece = pieceLookup(node.id);
      if (!piece) continue;

      const usedInEdge = _edges.some(e => e.from === piece.id || e.to === piece.id);
      const usedAsSource = nodes.some(n => {
        const p = pieceLookup(n.id);
        return p?.properties?.source === piece.id;
      });

      if (!usedInEdge && !usedAsSource) {
        errors.push({ message: `Piece "${piece.id}" is defined but not used`, nodeId: piece.id });
      }
    }
  }

  const realErrors = errors.filter(e => !e.message.includes('not used'));
  const warnings = errors.filter(e => e.message.includes('not used'));

  return {
    valid: realErrors.length === 0,
    errors: [...realErrors, ...warnings],
  };
}
