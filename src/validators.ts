// ============================================================
// VALIDATORS — Connection rules and graph validation (v2)
// ============================================================
//
// Connection rules come from parsed grammar.yaml data.
// No more hardcoded VALID_CONNECTIONS array.

import type { AppPiece, ContractDefinition } from './types.js';
import type { EngineNode, EngineEdge, ValidationResult, ValidationError, ContractShape } from '@vict/engine';
import { ShapeChecker } from '@vict/engine';

// ── Connection Rules ────────────────────────────────────────

export function isConnectionValid(
  from: string,
  to: string,
  validConnections: [string, string][]
): boolean {
  return validConnections.some(([f, t]) => f === from && t === to);
}

// ── Edge Validation ─────────────────────────────────────────

const shapeChecker = new ShapeChecker();

export function validateEdge(
  edge: EngineEdge,
  nodes: EngineNode[],
  pieceLookup: (id: string) => AppPiece | undefined,
  validConnections: [string, string][],
  contracts?: Map<string, ContractDefinition>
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
    // Check if this is an error wire — error wires have relaxed validation
    const isErrorWire = edge.properties?.error === true || edge.properties?.error === 'true';
    if (!isErrorWire) {
      return {
        valid: false,
        errors: [{
          message: `Invalid connection: ${fromPiece.type} → ${toPiece.type} (${edge.from} → ${edge.to})`,
          edgeId: edge.id,
        }],
      };
    }

    // Error wire: target must be a valid error handler type
    const validErrorTargets = ['function', 'sink', 'external'];
    if (!validErrorTargets.includes(toPiece.type)) {
      return {
        valid: false,
        errors: [{
          message: `Error wire target must be function, sink, or external, got ${toPiece.type} (${edge.to})`,
          edgeId: edge.id,
        }],
      };
    }
  }

  // Contract validation
  if (contracts && contracts.size > 0) {
    const contractErrors = validateWireContracts(
      edge, fromPiece, toPiece, contracts
    );
    if (contractErrors.length > 0) {
      return { valid: false, errors: contractErrors };
    }
  }

  return { valid: true, errors: [] };
}

// ── Wire Contract Validation ───────────────────────────────

function validateWireContracts(
  edge: EngineEdge,
  fromPiece: AppPiece,
  toPiece: AppPiece,
  contracts: Map<string, ContractDefinition>
): ValidationError[] {
  const errors: ValidationError[] = [];
  const wireCarries = edge.properties?.carries as string | undefined;

  const sourceOutputName = fromPiece.output;
  const targetInputName = toPiece.input;

  // No contracts declared on pieces → skip (carries is just a label)
  if (!sourceOutputName && !targetInputName) {
    return errors;
  }

  // Resolve contract shapes
  const sourceOutput = sourceOutputName
    ? contractToShape(contracts.get(sourceOutputName))
    : undefined;
  const wireContract = wireCarries
    ? contractToShape(contracts.get(wireCarries))
    : undefined;
  const targetInput = targetInputName
    ? contractToShape(contracts.get(targetInputName))
    : undefined;

  // Check source output → wire carries
  if (sourceOutput && wireContract) {
    const result = shapeChecker.isCompatible(sourceOutput, wireContract);
    if (!result.valid) {
      errors.push({
        message: `Wire ${edge.from} → ${edge.to}: source output "${sourceOutputName}" incompatible with wire carries "${wireCarries}": ${result.errors.map(e => e.message).join('; ')}`,
        edgeId: edge.id,
      });
    }
  }

  // Check wire carries → target input
  if (wireContract && targetInput) {
    const result = shapeChecker.isCompatible(wireContract, targetInput);
    if (!result.valid) {
      errors.push({
        message: `Wire ${edge.from} → ${edge.to}: wire carries "${wireCarries}" incompatible with target input "${targetInputName}": ${result.errors.map(e => e.message).join('; ')}`,
        edgeId: edge.id,
      });
    }
  }

  // Direct check: source output → target input (if no wire carries)
  if (!wireContract && sourceOutput && targetInput) {
    const result = shapeChecker.isCompatible(sourceOutput, targetInput);
    if (!result.valid) {
      errors.push({
        message: `Wire ${edge.from} → ${edge.to}: source output "${sourceOutputName}" incompatible with target input "${targetInputName}": ${result.errors.map(e => e.message).join('; ')}`,
        edgeId: edge.id,
      });
    }
  }

  // Unknown contract name referenced
  if (sourceOutputName && !contracts.has(sourceOutputName)) {
    errors.push({
      message: `Piece "${fromPiece.id}" references unknown output contract "${sourceOutputName}"`,
      nodeId: fromPiece.id,
    });
  }
  if (wireCarries && !contracts.has(wireCarries)) {
    errors.push({
      message: `Wire ${edge.from} → ${edge.to} references unknown carries contract "${wireCarries}"`,
      edgeId: edge.id,
    });
  }
  if (targetInputName && !contracts.has(targetInputName)) {
    errors.push({
      message: `Piece "${toPiece.id}" references unknown input contract "${targetInputName}"`,
      nodeId: toPiece.id,
    });
  }

  return errors;
}

/** Convert a ContractDefinition to a ContractShape for ShapeChecker */
function contractToShape(def: ContractDefinition | undefined): ContractShape | undefined {
  if (!def) return undefined;
  return {
    fields: def.fields.map(f => ({
      name: f.name,
      type: f.type,
      required: f.required,
      values: f.values,
      of: f.of,
    })),
  };
}

// ── Graph Validation ────────────────────────────────────────

export function validateGraph(
  nodes: EngineNode[],
  _edges: EngineEdge[],
  pieceLookup: (id: string) => AppPiece | undefined,
  validConnections: [string, string][],
  validTypes: string[],
  options?: { hasModules?: boolean }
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
