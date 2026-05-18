// ============================================================
// VALIDATORS — Connection rules and graph validation
// ============================================================

import type { PiChatPiece } from './types.js';
import type { EngineNode, EngineEdge, ValidationResult, ValidationError } from '@vict/engine';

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
  pieceLookup: (id: string) => PiChatPiece | undefined,
  validConnections: [string, string][]
): ValidationResult {
  const fromNode = nodes.find(n => n.id === edge.from);
  const toNode = nodes.find(n => n.id === edge.to);

  if (!fromNode || !toNode) {
    return { valid: true, errors: [] };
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

// ── Graph Validation ────────────────────────────────────────

export function validateGraph(
  nodes: EngineNode[],
  _edges: EngineEdge[],
  pieceLookup: (id: string) => PiChatPiece | undefined,
  validConnections: [string, string][],
  validTypes: string[]
): ValidationResult {
  const errors: ValidationError[] = [];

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
      errors.push({
        message: `Piece "${piece.id}" has invalid type "${piece.type}"`,
        nodeId: node.id,
      });
    }

    if (seenIds.has(piece.id)) {
      errors.push({ message: `Duplicate piece ID "${piece.id}"`, nodeId: node.id });
    }
    seenIds.add(piece.id);
  }

  // Validate session-control has a command property
  for (const node of nodes) {
    const piece = pieceLookup(node.id);
    if (!piece) continue;

    if (piece.type === 'session-control' && !piece.properties?.command) {
      errors.push({
        message: `session-control piece "${piece.id}" missing required property "command"`,
        nodeId: node.id,
      });
    }
  }

  // Orphan warnings
  for (const node of nodes) {
    const piece = pieceLookup(node.id);
    if (!piece) continue;

    const usedInEdge = _edges.some(e => e.from === piece.id || e.to === piece.id);
    if (!usedInEdge) {
      errors.push({ message: `Piece "${piece.id}" is defined but not used`, nodeId: piece.id });
    }
  }

  const realErrors = errors.filter(e => !e.message.includes('not used'));
  const warnings = errors.filter(e => e.message.includes('not used'));

  return {
    valid: realErrors.length === 0,
    errors: [...realErrors, ...warnings],
  };
}
