// ============================================================
// OUTPUT PROCESSOR — The leaf node, displays data
// ============================================================
//
// Receives data from upstream and auto-writes to the piece's
// `source` data store if one is declared. Emits a data-written
// grammar event so the app layer can react.
//
// Principle 7: the grammar owns the mechanism. Any output piece
// with `source: messages` automatically writes to that store.
// The app just declares the source — the grammar handles the rest.

import type { EngineNode, ProcessResult } from '@vict/engine';
import type { ProcessorContext } from '../types.js';

export async function processOutput(
  node: EngineNode,
  payload: any,
  ctx: ProcessorContext
): Promise<ProcessResult> {
  const piece = ctx.pieces.get(node.id);

  // Auto-write to source data store if declared
  if (piece?.properties?.source) {
    const source = piece.properties.source as string;
    ctx.stateManager.write(source, payload);
    ctx.emitEvent({ type: 'data-written', pieceId: source, payload });
  }

  // Output is a leaf — receive data, emit as result, no outgoing targets
  return { result: payload, targets: [] };
}
