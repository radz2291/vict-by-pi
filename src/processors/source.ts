// ============================================================
// INPUT PROCESSOR — Triggers flows from user actions
// ============================================================

import type { EngineNode, ProcessResult } from '@vict/engine';
import type { ProcessorContext } from '../types.js';
import { resolvePieceParams } from '../params.js';

export async function processInput(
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

  // Resolve params
  const flowConfig = ctx.executionFlow
    ? ctx.flows.get(ctx.executionFlow)?.config
    : undefined;
  const params = resolvePieceParams(piece, ctx.stateManager, flowConfig);

  // Merge params into payload
  if (Object.keys(params).length > 0) {
    payload = { ...payload, ...params };
  }

  // Navigation — emit event if goesTo is set
  const goesTo = piece.properties?.goesTo;
  if (goesTo) {
    ctx.emitEvent({
      type: 'navigation-request',
      pieceId: node.id,
      payload: {
        direction: goesTo === '__back__' ? 'back' : 'to',
        target: goesTo === '__back__' ? undefined : goesTo,
      },
    });
  }

  // Build targets — outgoing edges
  const outgoing = ctx.getOutgoing(node.id);
  const targets = outgoing.map(edge => ({
    edgeId: edge.id,
    payload,
  }));

  return { result: payload, targets };
}
