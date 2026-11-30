// ============================================================
// STRUCTURE — Piece + contract shape validation
// ============================================================
//
// Validates piece structure and contract declarations.
// Extracted from app-flow/blueprint-validators.ts.
// Generic — works with any language's Piece type.

import type { Piece, Connection, ParserValidationError } from '../types.js';

// ── Piece Validation ────────────────────────────────────────

export function validatePieceStructure(piece: any): ParserValidationError[] {
  const errors: ParserValidationError[] = [];

  if (!piece?.id) {
    errors.push({ message: `Piece missing required field: id` });
  }
  if (!piece?.type) {
    errors.push({ message: `Piece missing required field: type${piece?.id ? ` (id: ${piece.id})` : ''}` });
  }
  if (!piece?.does) {
    errors.push({ message: `Piece missing required field: does${piece?.id ? ` (id: ${piece.id})` : ''}` });
  }

  return errors;
}

// ── Duplicate ID Check ──────────────────────────────────────

export function validateDuplicateIds(pieces: Piece[]): ParserValidationError[] {
  const errors: ParserValidationError[] = [];
  const seen = new Set<string>();

  for (const piece of pieces) {
    if (seen.has(piece.id)) {
      errors.push({ message: `Duplicate piece ID "${piece.id}"`, pieceId: piece.id });
    }
    seen.add(piece.id);
  }

  return errors;
}

// ── Full Structural Validation ──────────────────────────────

export function validateStructure(
  pieces: Piece[],
  flows: { name: string; connections: Connection[] }[],
  skipReferenceCheck: boolean = false
): ParserValidationError[] {
  const errors: ParserValidationError[] = [];

  // 1. Required fields
  for (const piece of pieces) {
    errors.push(...validatePieceStructure(piece));
  }

  // 2. Duplicate IDs
  errors.push(...validateDuplicateIds(pieces));

  // 3. Connection references (skip when modules may contain referenced pieces)
  if (!skipReferenceCheck) {
    const pieceIds = new Set(pieces.map(p => p.id));
    const pieceMap = new Map(pieces.map(p => [p.id, p]));

    for (const flow of flows) {
      errors.push(...validateConnectionReferences(flow.connections, pieceIds, flow.name));
    }

    // 4. Composition type match
    errors.push(...validateComposition(pieces, pieceMap));
  }

  return errors;
}

// ── Connection Reference Check ──────────────────────────────

export function validateConnectionReferences(
  connections: Connection[],
  pieceIds: Set<string>,
  flowName: string
): ParserValidationError[] {
  const errors: ParserValidationError[] = [];

  for (const conn of connections) {
    if (!pieceIds.has(conn.from)) {
      errors.push({
        message: `Connection From "${conn.from}" not found in pool (flow: ${flowName})`,
        flowName,
      });
    }
    if (!pieceIds.has(conn.to)) {
      errors.push({
        message: `Connection To "${conn.to}" not found in pool (flow: ${flowName})`,
        flowName,
      });
    }
    if (!conn.carries) {
      errors.push({
        message: `Connection ${conn.from} → ${conn.to} missing carries (flow: ${flowName})`,
        flowName,
      });
    }
  }

  return errors;
}

// ── Composition Type Match ──────────────────────────────────

export function validateComposition(
  pieces: Piece[],
  pieceMap: Map<string, Piece>
): ParserValidationError[] {
  const errors: ParserValidationError[] = [];

  for (const piece of pieces) {
    if (piece.contains && piece.contains.length > 0) {
      for (const innerId of piece.contains) {
        const inner = pieceMap.get(innerId);
        if (inner && inner.type !== piece.type) {
          errors.push({
            message: `Piece "${piece.id}" (${piece.type}) contains "${innerId}" (${inner.type}) — composition requires same type`,
            pieceId: piece.id,
          });
        }
      }
    }
  }

  return errors;
}
