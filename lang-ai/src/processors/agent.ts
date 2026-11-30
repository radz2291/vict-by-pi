// ============================================================
// AGENT PROCESSOR — Wraps Pi SDK session.prompt()
// ============================================================
//
// The hard one. Long-running, streaming, event-rich.
// Calls session.prompt(), bridges 16 Pi SDK events to
// grammar events, returns final message to outgoing edges.

import type { EngineNode, ProcessResult } from '@vict/engine';
import type { PiChatProcessorContext, PiPromptOptions } from '../types.js';

export async function processAgent(
  node: EngineNode,
  payload: any,
  ctx: PiChatProcessorContext
): Promise<ProcessResult> {
  const piece = ctx.pieces.get(node.id);
  if (!piece) {
    // Unknown piece: forward to outgoing edges
    const outgoing = ctx.getOutgoing(node.id);
    const targets = outgoing.map(edge => ({ edgeId: edge.id, payload }));
    return { result: payload, targets };
  }

  // Extract text from payload
  const text = payload?.text ?? (typeof payload === 'string' ? payload : '');
  if (!text) {
    // No text to process: forward payload to outgoing edges
    const outgoing = ctx.getOutgoing(node.id);
    const targets = outgoing.map(edge => ({ edgeId: edge.id, payload }));
    return { result: payload, targets };
  }

  // Build prompt options from piece properties + payload
  const options: PiPromptOptions = {};

  if (payload.images?.length) {
    options.images = payload.images;
  }
  if (payload.expandTemplates !== undefined) {
    options.expandPromptTemplates = payload.expandTemplates;
  }
  if (payload.streamingBehavior) {
    options.streamingBehavior = payload.streamingBehavior;
  }
  if (payload.source) {
    options.source = payload.source;
  }

  // Apply model/thinking overrides from piece properties
  if (piece.properties?.thinkingLevel) {
    ctx.piService.setThinkingLevel(piece.properties.thinkingLevel);
  }

  // Execute prompt (streaming events are handled by the grammar's
  // SDK event bridge — no need to emit agent-start/end here)
  let result: { text: string; messages: any[]; error?: string };
  try {
    result = await ctx.piService.prompt(text, options);
  } catch (err) {
    // Offline mode: PiService not booted. Pass through with error info.
    result = {
      text: '',
      messages: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }

  // Build outgoing payload
  const agentResult = {
    role: 'assistant',
    text: result.text,
    messages: result.messages,
    error: result.error,
    timestamp: Date.now(),
    inputText: text,
  };

  // Build targets — outgoing edges
  const outgoing = ctx.getOutgoing(node.id);
  const targets = outgoing.map(edge => ({
    edgeId: edge.id,
    payload: agentResult,
  }));

  return { result: agentResult, targets };
}
