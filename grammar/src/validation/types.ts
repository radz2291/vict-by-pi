// ============================================================
// VALIDATION — Type adjacency, edge, and contract validation
// ============================================================
//
// Generic type validation. No language-specific types.
// Takes type inventory + adjacency rules + contracts as parameters.
// Supports error wires (relaxed validation) and contract shape checking.

import type { EngineNode, EngineEdge, ValidationResult, ValidationError, ContractShape } from '@vict/engine';
import { ShapeChecker } from '@vict/engine';
import type { Piece, ContractDefinition } from '../types.js';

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
  pieceLookup: (id: string) => Piece | undefined,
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
  fromPiece: Piece,
  toPiece: Piece,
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
  // Only validate carries as a contract when pieces declare contracts
  // If neither piece declares input/output, carries is just a label
  if (wireCarries && (sourceOutputName || targetInputName) && !contracts.has(wireCarries)) {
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
