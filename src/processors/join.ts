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
    const outgoing = ctx.getOutgoing(node.id);
    const targets = outgoing.map(edge => ({ edgeId: edge.id, payload }));
    return { result: payload, targets };
  }

  // If payload is already a merged result from the collector, pass through
  if (payload && typeof payload === 'object' && 'results' in payload && 'count' in payload) {
    const outgoing = ctx.getOutgoing(node.id);
    const targets = outgoing.map(edge => ({
      edgeId: edge.id,
      payload,
    }));
    return { result: payload, targets };
  }

  // Determine expected count from:
  // 1. Explicit piece property
  // 2. Fan metadata in payload (__fanTotal)
  // 3. Incoming wire count
  const explicitCount = piece.properties?.expectedCount;
  const fanTotal = payload?.__fanTotal;
  const incoming = ctx.getIncoming(node.id);
  const expectCount = explicitCount ?? fanTotal ?? incoming.length;

  if (expectCount <= 1 && !fanTotal) {
    // Only one incoming wire and no fan metadata — just pass through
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
