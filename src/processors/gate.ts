// ============================================================
// GATE PROCESSOR — Suspends until external event or timeout
// ============================================================
//
// Pauses execution. Returns suspended delivery mode.
// The engine registers the gate and starts a timeout timer.
//
// Two resume paths:
//   1. External injection via runtime.resume(gateId, payload)
//   2. Timeout fires → timeout branch with { __timedOut: true }
//
// Properties:
//   timeout: seconds before auto-timeout (optional)

import type { EngineNode, ProcessResult } from '@vict/engine';
import type { ProcessorContext } from '../types.js';

export async function processGate(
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

  const timeout = piece.properties?.timeout;
  const outgoing = ctx.getOutgoing(node.id);

  return {
    result: payload,
    targets: outgoing.map(edge => ({
      edgeId: edge.id,
      payload,
    })),
    deliveryMode: 'suspended',
    gateId: node.id,
    timeout: timeout ?? undefined,
  };
}
