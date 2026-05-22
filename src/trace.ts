// ============================================================
// TRACE — Follows graph from any piece
// ============================================================
//
// Pure graph traversal. No processing. No mutation.
// Reads from engine query methods only.

import type { GraphEngine } from '@vict/engine';
import type { TraceResult, TraceWire } from './types.js';

export function trace(engine: GraphEngine, pieceId: string): TraceResult {
  const node = engine.getNode(pieceId);
  if (!node) {
    return {
      receivesFrom: [],
      flowsTo: [],
      contains: [],
      containedBy: null,
      storeState: null,
      error: `Piece not found: ${pieceId}`,
    };
  }

  const receivesFrom: TraceWire[] = engine.getIncoming(pieceId).map(edge => ({
    edge: edge.id,
    source: edge.from,
    scope: edge.scope,
    condition: edge.properties?.on ?? null,
    error: edge.properties?.error ?? false,
  }));

  const flowsTo: TraceWire[] = engine.getOutgoing(pieceId).map(edge => ({
    edge: edge.id,
    source: pieceId,
    target: edge.to,
    scope: edge.scope,
    condition: edge.properties?.on ?? null,
    error: edge.properties?.error ?? false,
  }));

  const children = engine.getChildren(pieceId);
  const contains = children.map(c => c.id);

  const parent = engine.getParent(pieceId);
  const containedBy = parent?.id ?? null;

  // Store state: engine doesn't own data, but we try
  let storeState: any[] | null = null;
  if (node.type === 'store') {
    // Engine doesn't have readStore — this would come from a data layer
    // For now, return null. HTTP endpoint can populate this from app state.
    storeState = null;
  }

  return {
    piece: {
      id: node.id,
      type: node.type,
      properties: node.properties,
    },
    receivesFrom,
    flowsTo,
    contains,
    containedBy,
    storeState,
  };
}
