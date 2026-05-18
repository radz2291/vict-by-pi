// ============================================================
// VALIDATORS — Structural validation for parsed YAML
// ============================================================
//
// Validates structure, not meaning.
// "Does this piece have an ID?" → yes/no (our job)
// "Is input→output valid?" → not our job (grammar's job)

import type { AppPiece, AppConnection, ParserValidationError } from './types.js';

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

export function validateDuplicateIds(pieces: AppPiece[]): ParserValidationError[] {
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

// ── Connection Reference Check ──────────────────────────────

export function validateConnectionReferences(
  connections: AppConnection[],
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
  pieces: AppPiece[],
  pieceMap: Map<string, AppPiece>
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

// ── Full Structural Validation ──────────────────────────────

export function validateStructure(
  pieces: AppPiece[],
  flows: { name: string; connections: AppConnection[] }[],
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
