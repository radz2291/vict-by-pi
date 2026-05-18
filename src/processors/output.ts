// ============================================================
// OUTPUT PROCESSOR — The leaf node, displays data
// ============================================================

import type { EngineNode, ProcessResult } from '@vict/engine';
import type { ProcessorContext } from '../types.js';

export async function processOutput(
  node: EngineNode,
  payload: any,
  ctx: ProcessorContext
): Promise<ProcessResult> {
  // Output is a leaf — receive data, emit as result, no outgoing targets
  return { result: payload, targets: [] };
}
