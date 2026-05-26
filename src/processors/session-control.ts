// ============================================================
// SESSION-CONTROL PROCESSOR — Imperative session operations
// ============================================================
//
// Dispatches Pi SDK control operations based on piece.properties.command.
// Always passes payload through — control ops don't transform data.

import type { EngineNode, ProcessResult } from '@vict/engine';
import type { PiChatProcessorContext } from '../types.js';

export async function processSessionControl(
  node: EngineNode,
  payload: any,
  ctx: PiChatProcessorContext
): Promise<ProcessResult> {
  const piece = ctx.pieces.get(node.id);
  if (!piece) {
    return buildPassthrough(node, payload, ctx);
  }

  const command = piece.properties?.command;
  if (!command) {
    // No command — passthrough
    return buildPassthrough(node, payload, ctx);
  }

  try {
    switch (command) {
      case 'compact': {
        const messages = ctx.piService.getMessages();
        const threshold = piece.properties?.threshold ?? 80;

        // Only compact if conversation is long enough
        if (needsCompaction(messages, threshold)) {
          await ctx.piService.compact(piece.properties?.instructions);
        }
        break;
      }

      case 'setModel': {
        const modelId = piece.properties?.model ?? payload?.model;
        if (modelId) {
          const [provider, id] = modelId.split('/');
          const model = ctx.piService.findModel(provider, id);
          if (model) {
            await ctx.piService.setModel(model);
          }
        }
        break;
      }

      case 'setThinkingLevel': {
        const level = piece.properties?.thinkingLevel ?? payload?.thinkingLevel;
        if (level) {
          ctx.piService.setThinkingLevel(level);
        }
        break;
      }

      case 'abort': {
        await ctx.piService.abort();
        break;
      }

      case 'steer': {
        const text = payload?.text ?? payload;
        if (text) {
          await ctx.piService.steer(typeof text === 'string' ? text : String(text));
        }
        break;
      }

      case 'followUp': {
        const text = payload?.text ?? payload;
        if (text) {
          await ctx.piService.followUp(typeof text === 'string' ? text : String(text));
        }
        break;
      }

      case 'fork': {
        const entryId = piece.properties?.entryId ?? payload?.entryId;
        if (entryId) {
          await ctx.piService.fork(entryId);
        }
        break;
      }

      case 'branch': {
        const entryId = piece.properties?.entryId ?? payload?.entryId;
        if (entryId) {
          ctx.piService.branch(entryId);
        }
        break;
      }

      case 'newSession': {
        await ctx.piService.newSession();
        break;
      }

      case 'switchSession': {
        const path = payload?.path;
        if (path) {
          await ctx.piService.switchSession(path);
        }
        break;
      }

      case 'navigateTree': {
        const targetId = piece.properties?.entryId ?? payload?.entryId;
        if (targetId) {
          await ctx.piService.navigateTree(targetId, {
            summarize: piece.properties?.summarize,
            label: piece.properties?.label,
          });
        }
        break;
      }

      case 'dispose': {
        ctx.piService.dispose();
        break;
      }

      default:
        // Unknown command — passthrough silently
        break;
    }
  } catch (err: any) {
    // Control operations fail gracefully — don't crash the graph
    ctx.emitEvent({
      type: 'agent-end',
      pieceId: node.id,
      error: `session-control "${command}" failed: ${err.message}`,
    });
  }

  return buildPassthrough(node, payload, ctx);
}

// ── Helpers ─────────────────────────────────────────────────

function buildPassthrough(
  node: EngineNode,
  payload: any,
  ctx: PiChatProcessorContext
): ProcessResult {
  const outgoing = ctx.getOutgoing(node.id);
  return {
    result: payload,
    targets: outgoing.map(edge => ({ edgeId: edge.id, payload })),
  };
}

function needsCompaction(messages: any[], threshold: number): boolean {
  if (!messages || messages.length === 0) return false;
  // Rough heuristic: more than threshold messages
  return messages.length > threshold;
}
