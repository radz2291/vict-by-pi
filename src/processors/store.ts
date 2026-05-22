// ============================================================
// DATA PROCESSOR — Write intents and reactive stores
// ============================================================

import type { EngineNode, ProcessResult } from '@vict/engine';
import type { ProcessorContext, WriteIntent } from '../types.js';
import { parseWriteIntent } from '../types.js';

export async function processData(
  node: EngineNode,
  payload: any,
  ctx: ProcessorContext
): Promise<ProcessResult> {
  // Write to the data store
  if (payload !== undefined && payload !== null) {
    // Check for explicit write intent
    const intent = parseWriteIntent(payload);
    if (intent) {
      ctx.stateManager.executeWriteIntent(node.id, intent);
    } else if (Array.isArray(payload)) {
      // Array — append each item
      for (const item of payload) {
        ctx.stateManager.write(node.id, item);
      }
    } else if (typeof payload === 'object') {
      // Regular write (auto-upsert for items with id)
      ctx.stateManager.write(node.id, payload);
    }
  }

  // Emit data-written event
  ctx.emitEvent({ type: 'data-written', pieceId: node.id, payload });

  // Build targets — outgoing edges (Data → Function, cross-flow)
  const outgoing = ctx.getOutgoing(node.id);
  const targets = outgoing.map(edge => ({
    edgeId: edge.id,
    payload: ctx.stateManager.read(node.id),
  }));

  return { result: payload, targets };
}
