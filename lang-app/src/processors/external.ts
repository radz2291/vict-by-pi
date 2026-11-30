// ============================================================
// EXTERNAL PROCESSOR — Gateway to outside systems
// ============================================================

import type { EngineNode, ProcessResult } from '@vict/engine';
import type { ProcessorContext } from '../types.js';
import { resolveValue } from '../params.js';

export async function processExternal(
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

  // Resolve config values ({{storeId.field}} references)
  const rawConfig = piece.properties?.config ?? {};
  const config: Record<string, any> = {};
  for (const [key, value] of Object.entries(rawConfig)) {
    config[key] = resolveValue(value, ctx.stateManager);
  }

  // Merge config into payload
  const enrichedPayload = { ...payload, config };

  // Look up handler
  const handlerName = piece.properties?.handler ?? node.id;
  const externalHandler = ctx.handlerRegistry.getExternal(handlerName);

  if (!externalHandler) {
    throw new Error(`External handler not found: ${handlerName}`);
  }

  // Handle subscribe action
  if (payload?.action === 'subscribe' && externalHandler.subscribe) {
    const channel = payload.channel;
    externalHandler.subscribe(channel, (data: any) => {
      // Subscription messages arrive asynchronously
      // They're handled by the grammar's subscription system, not here
    });

    return { result: { subscribed: true, channel }, targets: [] };
  }

  // Handle unsubscribe action
  if (payload?.action === 'unsubscribe' && externalHandler.unsubscribe) {
    externalHandler.unsubscribe(payload.channel ?? '*');
    return { result: { unsubscribed: true }, targets: [] };
  }

  // Standard request/response
  if (!externalHandler.request) {
    throw new Error(`External handler has no request method: ${handlerName}`);
  }

  const operation = node.properties?.carries ?? 'default';
  const result = await externalHandler.request(operation, enrichedPayload);

  // Check for error — errors never flow as valid data
  if (result && typeof result === 'object' && result.__error === true) {
    await ctx.effectRunner.runErrorEffect(node.id, result.message);
    throw new Error(result.message ?? 'External request failed');
  }

  // Emit function-complete (externals behave like functions in the flow)
  ctx.emitEvent({ type: 'function-complete', pieceId: node.id, payload: result });

  // Build targets — outgoing edges (External → Function)
  const outgoing = ctx.getOutgoing(node.id);
  const targets = outgoing.map(edge => ({
    edgeId: edge.id,
    payload: result,
  }));

  return { result, targets };
}
