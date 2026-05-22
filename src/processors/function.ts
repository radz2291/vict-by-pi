// ============================================================
// FUNCTION PROCESSOR — The brain
// ============================================================

import type { EngineNode, ProcessResult } from '@vict/engine';
import type { ProcessorContext } from '../types.js';
import { resolvePieceParams } from '../params.js';

export async function processFunction(
  node: EngineNode,
  payload: any,
  ctx: ProcessorContext
): Promise<ProcessResult> {
  const piece = ctx.pieces.get(node.id);
  if (!piece) {
    return { result: payload, targets: [] };
  }

  // Resolve params
  const flowConfig = ctx.executionFlow
    ? ctx.flows.get(ctx.executionFlow)?.config
    : undefined;
  const params = resolvePieceParams(piece, ctx.dataLayer, flowConfig);
  if (Object.keys(params).length > 0) {
    payload = { ...payload, ...params };
  }

  // Run pre-effects (validation, auth)
  const preResult = await ctx.effectRunner.runPreEffects(node.id, payload);
  if (preResult && !preResult.pass) {
    throw new Error(preResult.error ?? 'Pre-effect rejected');
  }

  // Check cache
  const cached = ctx.effectRunner.checkCache(node.id);
  if (cached !== null) {
    return buildTargets(node.id, cached, ctx);
  }

  // Emit loading start
  if (ctx.effectRunner.hasLoadingEffect(node.id)) {
    ctx.emitEvent({ type: 'loading', pieceId: node.id, payload: true });
  }

  try {
    let result: any;

    // Execute
    const handlerCtx = { dataLayer: ctx.dataLayer };
    const handlerName = piece.properties?.handler;
    const contains = piece.contains;

    if (contains && contains.length > 0) {
      // Composed function — run parent handler, then inner handlers sequentially
      const handler = handlerName ? ctx.handlerRegistry.getHandler(handlerName) : undefined;
      let currentPayload = payload;

      if (handler) {
        result = await handler(currentPayload, handlerCtx);
        currentPayload = result;
      }

      for (const innerId of contains) {
        const innerPiece = ctx.pieces.get(innerId);
        if (!innerPiece) continue;
        const innerHandlerName = innerPiece.properties?.handler;
        const innerHandler = innerHandlerName ? ctx.handlerRegistry.getHandler(innerHandlerName) : undefined;
        if (innerHandler) {
          currentPayload = await innerHandler(currentPayload, handlerCtx);
        }
      }

      result = currentPayload;
    } else {
      // Simple function
      const handler = handlerName
        ? ctx.handlerRegistry.getHandler(handlerName)
        : undefined;

      if (handler) {
        result = await handler(payload, handlerCtx);
      } else {
        result = payload; // no handler → pass through
      }
    }

    // Store cache
    ctx.effectRunner.storeCache(node.id, result);

    // Emit function-complete
    ctx.emitEvent({ type: 'function-complete', pieceId: node.id, payload: result });

    return buildTargets(node.id, result, ctx);

  } catch (err) {
    // Run error effect
    await ctx.effectRunner.runErrorEffect(node.id, err);
    throw err;

  } finally {
    // Emit loading end
    if (ctx.effectRunner.hasLoadingEffect(node.id)) {
      ctx.emitEvent({ type: 'loading', pieceId: node.id, payload: false });
    }
  }
}

// ── Target Builder ──────────────────────────────────────────

function buildTargets(
  nodeId: string,
  result: any,
  ctx: ProcessorContext
): ProcessResult {
  const outgoing = ctx.getOutgoing(nodeId);

  // Handle branching
  let branch: string | undefined;
  let data = result;
  let navigateTo: string | undefined;

  if (result && typeof result === 'object') {
    if (result.branch) {
      branch = result.branch;
      data = result.data;
    }
    if (result.__navigate__) {
      navigateTo = result.__navigate__;
    }
    if (result.__skip) {
      return { result: data, targets: [] };
    }
  }

  // Emit navigation if handler requested it
  if (navigateTo) {
    ctx.emitEvent({
      type: 'navigation-request',
      pieceId: nodeId,
      payload: { direction: 'to', target: navigateTo },
    });
  }

  // Filter edges by branch and flow scope
  const targets = [];
  for (const edge of outgoing) {
    // Branch filter
    if (edge.properties?.on && edge.properties.on !== branch) continue;

    // Flow scope — connections only fire within their flow
    // Exception: Data → Function is cross-flow
    const fromPiece = ctx.pieces.get(edge.from);
    if (ctx.executionFlow && edge.scope && edge.scope !== ctx.executionFlow) {
      if (fromPiece?.type !== 'store') continue;
    }

    targets.push({ edgeId: edge.id, payload: data });
  }

  return { result: data, targets };
}
