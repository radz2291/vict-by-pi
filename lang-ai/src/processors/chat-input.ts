// ============================================================
// CHAT-INPUT PROCESSOR — Entry point for user messages
// ============================================================

import type { EngineNode, ProcessResult } from '@vict/engine';
import type { PiChatProcessorContext } from '../types.js';

export async function processChatInput(
  node: EngineNode,
  payload: any,
  ctx: PiChatProcessorContext
): Promise<ProcessResult> {
  const piece = ctx.pieces.get(node.id);
  if (!piece) {
    const outgoing = ctx.getOutgoing(node.id);
    const targets = outgoing.map(edge => ({ edgeId: edge.id, payload }));
    return { result: payload, targets };
  }

  // Validate payload has text
  if (!payload || typeof payload.text !== 'string') {
    const outgoing = ctx.getOutgoing(node.id);
    const targets = outgoing.map(edge => ({ edgeId: edge.id, payload }));
    return { result: payload, targets };
  }

  // Enrich payload with piece properties
  const enriched = {
    text: payload.text,
    images: payload.images ?? [],
    expandTemplates: piece.properties?.expandTemplates ?? payload.expandTemplates,
    streamingBehavior: piece.properties?.streamingBehavior ?? payload.streamingBehavior,
    source: piece.properties?.source ?? payload.source,
    kind: piece.properties?.kind ?? 'text',
  };

  // Build targets — all outgoing edges
  const outgoing = ctx.getOutgoing(node.id);
  const targets = outgoing.map(edge => ({
    edgeId: edge.id,
    payload: enriched,
  }));

  return { result: enriched, targets };
}
