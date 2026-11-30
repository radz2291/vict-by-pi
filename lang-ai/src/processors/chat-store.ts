// ============================================================
// CHAT-STORE PROCESSOR — Persists conversation history
// ============================================================
//
// Writes agent responses to the data layer.
// Supports all write intents (append, upsert, replace-all, etc.).
// Fires outgoing edges with the full current store contents.

import type { EngineNode, ProcessResult } from '@vict/engine';
import type { PiChatProcessorContext } from '../types.js';
import { parseWriteIntent } from '../chat-store.js';

export async function processChatStore(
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

  // Check for explicit write intent
  const intent = parseWriteIntent(payload);
  if (intent) {
    ctx.dataLayer.executeWriteIntent(piece.id, intent);
  } else if (payload) {
    // Default: append message
    const message = {
      id: payload.id ?? `msg-${Date.now()}`,
      role: payload.role ?? 'assistant',
      text: payload.text ?? '',
      timestamp: payload.timestamp ?? Date.now(),
      ...(payload.error ? { error: payload.error } : {}),
    };
    ctx.dataLayer.write(piece.id, message);
  }

  // Read full current store
  const allMessages = ctx.dataLayer.read(piece.id);

  // Build targets — outgoing edges carry full store contents
  const outgoing = ctx.getOutgoing(node.id);
  const targets = outgoing.map(edge => ({
    edgeId: edge.id,
    payload: {
      messages: allMessages,
      storeId: piece.id,
      count: allMessages.length,
    },
  }));

  return {
    result: { messages: allMessages, count: allMessages.length },
    targets,
  };
}
