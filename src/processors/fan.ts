// ============================================================
// FAN PROCESSOR — Parallel split across an array field
// ============================================================
//
// Receives a payload with an array field. Splits into one
// signal per element. All signals run in parallel.
//
// Properties:
//   over: array field to iterate
//   as:   name for each element in the output payload

import type { EngineNode, ProcessResult } from '@vict/engine';
import type { ProcessorContext } from '../types.js';

export async function processFan(
  node: EngineNode,
  payload: any,
  ctx: ProcessorContext
): Promise<ProcessResult> {
  const piece = ctx.pieces.get(node.id);
  if (!piece) {
    const outgoing = ctx.getOutgoing(node.id);
    const targets = outgoing.map(edge => ({ edgeId: edge.id, payload }));
    return { result: payload, targets };
  }

  const overField = piece.properties?.over;
  const asName = piece.properties?.as ?? 'item';

  if (!overField) {
    throw new Error(`Fan piece "${node.id}" missing required property "over"`);
  }

  const items = payload[overField];

  if (!Array.isArray(items)) {
    throw new Error(`Fan piece "${node.id}": field "${overField}" is not an array (got ${typeof items})`);
  }

  // Build payload without the array field (avoid carrying the full array downstream)
  const { [overField]: _, ...rest } = payload;

  // Get outgoing edges — fan produces one target per item
  const outgoing = ctx.getOutgoing(node.id);

  if (outgoing.length === 0 || items.length === 0) {
    // No edges or empty array → nothing to deliver
    return { result: payload, targets: [], deliveryMode: 'parallel' };
  }

  // Each item gets sent to all outgoing edges
  // Annotate each payload with fan metadata for downstream join detection
  const totalItems = items.length;
  const targets = [];
  for (let i = 0; i < items.length; i++) {
    for (const edge of outgoing) {
      targets.push({
        edgeId: edge.id,
        payload: { ...rest, [asName]: items[i], __fanIndex: i, __fanTotal: totalItems },
      });
    }
  }

  return {
    result: payload,
    targets,
    deliveryMode: 'parallel',
  };
}
