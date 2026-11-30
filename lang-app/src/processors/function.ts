// ============================================================
// FUNCTION PROCESSOR — Behavior → Handler → Passthrough
// ============================================================
//
// Priority: behavior property → handler property → passthrough.
// If both behavior and handler are set, behavior wins.
//
// Contract enforcement wraps both behaviors and handlers.
// Error path routing delivers errors to error-output wires.

import type { EngineNode, ProcessResult } from '@vict/engine';
import type { ProcessorContext, ContractDefinition } from '../types.js';
import { resolvePieceParams } from '../params.js';
import { executeBehavior } from '../behaviors.js';
import type { BehaviorContext } from '../behaviors.js';
import { ShapeChecker } from '@vict/engine';

const shapeChecker = new ShapeChecker();

export async function processFunction(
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

  // Resolve params — merge into payload
  const flowConfig = ctx.executionFlow
    ? ctx.flows.get(ctx.executionFlow)?.config
    : undefined;
  const params = resolvePieceParams(piece, ctx.stateManager, flowConfig);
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

    // 1. Check for behavior property → execute behavior
    const behaviorProp = piece.properties?.behavior;
    if (behaviorProp) {
      // Behavior can be stored in two formats:
      //   Object: { type: 'map', fields: { ... } } — from test setup or future API
      //   String: 'call' with fields flattened into properties — from YAML/operator
      let behaviorConfig: { type: string; fields: Record<string, any> };
      if (typeof behaviorProp === 'string') {
        // Flat format: behavior is a string, fields are sibling properties
        const { behavior, handler, does, input, output, contains, params, logic, config: _, ...behaviorFields } = piece.properties;
        behaviorConfig = {
          type: behaviorProp,
          fields: behaviorFields,
        };
      } else if (typeof behaviorProp === 'object' && behaviorProp.type) {
        // Object format: behavior is { type, fields } or { type, ...flatFields }
        // Support both { type: 'write', fields: { store: 'x' } } and
        // { type: 'write', store: 'x', intent: 'replace-all' }
        if (behaviorProp.fields && typeof behaviorProp.fields === 'object') {
          behaviorConfig = behaviorProp;
        } else {
          // Flat object format: extract all props except 'type' into 'fields'
          const { type, ...rest } = behaviorProp;
          behaviorConfig = { type, fields: rest };
        }
      } else {
        throw new Error(`Invalid behavior definition on piece "${node.id}": expected a string or { type, fields } object`);
      }

      const behaviorCtx: BehaviorContext = {
        stateManager: ctx.stateManager,
        config: piece.properties?.config ?? {},
        emitEvent: (event) => ctx.emitEvent(event),
      };
      result = await executeBehavior(behaviorConfig, payload, behaviorCtx);
    }
    // 2. Check for handler property → call handler
    else {
      const handlerName = piece.properties?.handler;
      const contains = piece.contains;

      if (contains && contains.length > 0) {
        // Composed function — run parent handler, then inner handlers sequentially
        const handler = handlerName ? ctx.handlerRegistry.getHandler(handlerName) : undefined;
        let currentPayload = payload;

        if (handler) {
          result = await handler(currentPayload, { stateManager: ctx.stateManager });
          currentPayload = result;
        }

        for (const innerId of contains) {
          const innerPiece = ctx.pieces.get(innerId);
          if (!innerPiece) continue;
          const innerHandlerName = innerPiece.properties?.handler;
          const innerHandler = innerHandlerName ? ctx.handlerRegistry.getHandler(innerHandlerName) : undefined;
          if (innerHandler) {
            currentPayload = await innerHandler(currentPayload, { stateManager: ctx.stateManager });
          }
        }

        result = currentPayload;
      } else {
        // Simple function
        const handler = handlerName
          ? ctx.handlerRegistry.getHandler(handlerName)
          : undefined;

        if (handler) {
          result = await handler(payload, { stateManager: ctx.stateManager });
        } else {
          // 3. No behavior, no handler → passthrough
          result = payload;
        }
      }
    }

    // Preserve fan metadata through the chain so downstream join nodes
    // can detect how many items to collect
    if (payload?.__fanTotal !== undefined && result && typeof result === 'object') {
      if (result.__fanTotal === undefined) {
        result.__fanTotal = payload.__fanTotal;
        result.__fanIndex = payload.__fanIndex;
      }
    }

    // Enforce output contract (if declared)
    enforceOutputContract(node.id, piece, result, ctx);

    // Store cache
    ctx.effectRunner.storeCache(node.id, result);

    // Emit function-complete
    ctx.emitEvent({ type: 'function-complete', pieceId: node.id, payload: result });

    return buildTargets(node.id, result, ctx);

  } catch (err) {
    // Try error wire routing
    const errorTargets = routeError(node.id, payload, err, ctx);
    if (errorTargets) {
      return errorTargets;
    }

    // No error wire → run error effect and re-throw
    await ctx.effectRunner.runErrorEffect(node.id, err);
    throw err;

  } finally {
    // Emit loading end
    if (ctx.effectRunner.hasLoadingEffect(node.id)) {
      ctx.emitEvent({ type: 'loading', pieceId: node.id, payload: false });
    }
  }
}

// ── Contract Enforcement ────────────────────────────────────

function enforceOutputContract(
  nodeId: string,
  piece: import('../types.js').AppPiece,
  result: any,
  ctx: ProcessorContext
): void {
  const contractName = piece.output;
  if (!contractName) return;

  const contracts = (ctx as any).contracts as Map<string, ContractDefinition> | undefined;
  if (!contracts || !contracts.has(contractName)) return;

  const contract = contracts.get(contractName)!;
  const contractShape = {
    fields: contract.fields.map(f => ({
      name: f.name,
      type: f.type,
      required: f.required,
      values: f.values,
      of: f.of,
    })),
  };

  const validation = shapeChecker.validate(result, contractShape);
  if (!validation.valid) {
    const source = piece.properties?.behavior
      ? `Behavior "${typeof piece.properties.behavior === 'string' ? piece.properties.behavior : piece.properties.behavior.type}"`
      : piece.properties?.handler
        ? `Handler "${piece.properties.handler}"`
        : 'Passthrough';

    throw new Error(
      `${source} on "${nodeId}" violated output contract "${contractName}": ` +
      validation.errors.map(e => e.message).join('; ')
    );
  }
}

// ── Error Wire Routing ──────────────────────────────────────

/**
 * When a function throws, check for error-output wires.
 * If found, construct error-signal and deliver to those wires.
 * If not found, return null (caller re-throws).
 */
function routeError(
  nodeId: string,
  payload: any,
  err: unknown,
  ctx: ProcessorContext
): ProcessResult | null {
  const outgoing = ctx.getOutgoing(nodeId);
  const errorWires = outgoing.filter(
    (edge: any) => edge.properties?.error === true || edge.properties?.error === 'true'
  );

  if (errorWires.length === 0) return null;

  const errorSignal = {
    pieceId: nodeId,
    error: err instanceof Error ? err.message : String(err),
    payload: payload,
    timestamp: new Date().toISOString(),
  };

  return {
    result: errorSignal,
    targets: errorWires.map((edge: any) => ({
      edgeId: edge.id,
      payload: errorSignal,
    })),
  };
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
    if (result.branch !== undefined && result.branch !== null) {
      branch = String(result.branch);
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
    // Skip error wires for normal delivery
    if (edge.properties?.error) continue;

    // Branch filter
    if (edge.properties?.on && edge.properties.on !== branch) continue;

    // Flow scope — connections only fire within their flow
    // Exception: Store → Function is cross-flow
    const fromPiece = ctx.pieces.get(edge.from);
    if (ctx.executionFlow && edge.scope && edge.scope !== ctx.executionFlow) {
      if (fromPiece?.type !== 'store') continue;
    }

    targets.push({ edgeId: edge.id, payload: data });
  }

  return { result: data, targets };
}
