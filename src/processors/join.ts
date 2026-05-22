// ============================================================
// JOIN PROCESSOR — Parallel merge, waits for all inputs
// ============================================================
//
// Waits for all expected signals. Merges into one output.
// Auto-detects expected count from incoming wire count.
//
// Delivery mode: collected. The engine accumulates signals
// until expectCount is reached, then produces merged result.

import type { EngineNode, ProcessResult } from '@vict/engine';
import type { ProcessorContext } from '../types.js';

export async function processJoin(
  node: EngineNode,
  payload: any,
  ctx: ProcessorContext
): Promise<ProcessResult> {
  const piece = ctx.pieces.get(node.id);
  if (!piece) {
    return { result: payload, targets: [] };
  }

  // Count incoming wires
  const incoming = ctx.getIncoming(node.id);
  const expectCount = incoming.length;

  if (expectCount <= 1) {
    // Only one incoming wire (or none) — just pass through
    const outgoing = ctx.getOutgoing(node.id);
    const targets = outgoing.map(edge => ({
      edgeId: edge.id,
      payload,
    }));
    return { result: payload, targets };
  }

  // Return with collected mode — engine will buffer
  return {
    result: payload,
    targets: [],
    deliveryMode: 'collected',
    expectCount,
  };
}
