// ============================================================
// HARD PATTERNS TEST — Fan, Join, Gate processors
// ============================================================

import { describe, it, expect, vi } from 'vitest';
import { processFan } from '../src/processors/fan.js';
import { processJoin } from '../src/processors/join.js';
import { processGate } from '../src/processors/gate.js';
import type { ProcessorContext, AppPiece } from '../src/types.js';
import type { EngineNode, EngineEdge } from '@vict/engine';

// ── Helpers ─────────────────────────────────────────────────

function makeNode(id: string, type: string = 'function'): EngineNode {
  return { id, type, properties: {}, children: [], parent: null };
}

function makePiece(overrides: Partial<AppPiece> & { id: string }): AppPiece {
  return {
    type: 'function',
    does: 'test piece',
    properties: {},
    ...overrides,
  };
}

function makeCtx(overrides?: Partial<ProcessorContext>): ProcessorContext {
  return {
    pieces: new Map(),
    flows: new Map(),
    effects: new Map(),
    stateManager: {
      read: () => [],
      write: () => {},
      remove: () => {},
      clear: () => {},
      update: () => {},
      setAll: () => {},
      getStore: () => undefined,
      init: () => {},
      executeWriteIntent: () => {},
    },
    handlerRegistry: {
      getHandler: () => undefined,
      getEffectHandler: () => undefined,
      getExternal: () => undefined,
    },
    effectRunner: {
      runPreEffects: async () => null,
      checkCache: () => null,
      storeCache: () => {},
      runErrorEffect: async () => {},
      hasLoadingEffect: () => false,
      hasCachingEffect: () => false,
    },
    getOutgoing: () => [],
    getIncoming: () => [],
    emitEvent: () => {},
    executionFlow: null,
    ...overrides,
  };
}

// ── Fan Processor ───────────────────────────────────────────

describe('Fan processor', () => {
  it('array of 3 items → 3 targets per edge', async () => {
    const edges = [
      { id: 'e1', from: 'fan', to: 'target', properties: {}, scope: null },
    ];

    const ctx = makeCtx({
      pieces: new Map([['fan', makePiece({
        id: 'fan',
        type: 'fan',
        does: 'Split items',
        properties: { over: 'items', as: 'order' },
      })]]),
      getOutgoing: () => edges as any[],
    });

    const result = await processFan(
      makeNode('fan'),
      { items: [{ id: 1 }, { id: 2 }, { id: 3 }], extra: 'keep' },
      ctx
    );

    expect(result.deliveryMode).toBe('parallel');
    expect(result.targets).toHaveLength(3);

    // Each target has the item wrapped with 'as' name + fan metadata
    expect(result.targets[0].payload).toEqual({ extra: 'keep', order: { id: 1 }, __fanIndex: 0, __fanTotal: 3 });
    expect(result.targets[1].payload).toEqual({ extra: 'keep', order: { id: 2 }, __fanIndex: 1, __fanTotal: 3 });
    expect(result.targets[2].payload).toEqual({ extra: 'keep', order: { id: 3 }, __fanIndex: 2, __fanTotal: 3 });
  });

  it('multiple outgoing edges → each item sent to all edges', async () => {
    const edges = [
      { id: 'e1', from: 'fan', to: 'a', properties: {}, scope: null },
      { id: 'e2', from: 'fan', to: 'b', properties: {}, scope: null },
    ];

    const ctx = makeCtx({
      pieces: new Map([['fan', makePiece({
        id: 'fan',
        type: 'fan',
        does: 'Split items',
        properties: { over: 'items', as: 'item' },
      })]]),
      getOutgoing: () => edges as any[],
    });

    const result = await processFan(
      makeNode('fan'),
      { items: [1, 2] },
      ctx
    );

    // 2 items × 2 edges = 4 targets
    expect(result.targets).toHaveLength(4);
    expect(result.targets[0].edgeId).toBe('e1');
    expect(result.targets[1].edgeId).toBe('e2');
    expect(result.targets[2].edgeId).toBe('e1');
    expect(result.targets[3].edgeId).toBe('e2');
  });

  it('empty array → 0 targets', async () => {
    const edges = [
      { id: 'e1', from: 'fan', to: 'target', properties: {}, scope: null },
    ];

    const ctx = makeCtx({
      pieces: new Map([['fan', makePiece({
        id: 'fan',
        type: 'fan',
        does: 'Split items',
        properties: { over: 'items', as: 'order' },
      })]]),
      getOutgoing: () => edges as any[],
    });

    const result = await processFan(
      makeNode('fan'),
      { items: [] },
      ctx
    );

    expect(result.targets).toHaveLength(0);
    expect(result.deliveryMode).toBe('parallel');
  });

  it('missing array field → throws', async () => {
    const ctx = makeCtx({
      pieces: new Map([['fan', makePiece({
        id: 'fan',
        type: 'fan',
        does: 'Split items',
        properties: { over: 'items', as: 'order' },
      })]]),
      getOutgoing: () => [],
    });

    await expect(
      processFan(makeNode('fan'), { noItemsHere: true }, ctx)
    ).rejects.toThrow('field "items" is not an array');
  });

  it('non-array field → throws', async () => {
    const ctx = makeCtx({
      pieces: new Map([['fan', makePiece({
        id: 'fan',
        type: 'fan',
        does: 'Split items',
        properties: { over: 'items', as: 'order' },
      })]]),
      getOutgoing: () => [],
    });

    await expect(
      processFan(makeNode('fan'), { items: 'not-array' }, ctx)
    ).rejects.toThrow('field "items" is not an array');
  });

  it('missing piece → passthrough', async () => {
    const ctx = makeCtx(); // no pieces
    const result = await processFan(makeNode('fan'), { items: [1, 2] }, ctx);
    expect(result.result).toEqual({ items: [1, 2] });
    expect(result.targets).toHaveLength(0);
  });

  it('missing "over" property → throws', async () => {
    const ctx = makeCtx({
      pieces: new Map([['fan', makePiece({
        id: 'fan',
        type: 'fan',
        does: 'Split items',
        properties: { as: 'order' }, // no 'over'
      })]]),
      getOutgoing: () => [],
    });

    await expect(
      processFan(makeNode('fan'), { items: [1] }, ctx)
    ).rejects.toThrow('missing required property "over"');
  });
});

// ── Join Processor ──────────────────────────────────────────

describe('Join processor', () => {
  it('3 incoming wires → expectCount = 3, deliveryMode = collected', async () => {
    const incoming = [
      { id: 'e1', from: 'a', to: 'join', properties: {}, scope: null },
      { id: 'e2', from: 'b', to: 'join', properties: {}, scope: null },
      { id: 'e3', from: 'c', to: 'join', properties: {}, scope: null },
    ];

    const ctx = makeCtx({
      pieces: new Map([['join', makePiece({
        id: 'join',
        type: 'join',
        does: 'Wait for all',
        properties: {},
      })]]),
      getIncoming: () => incoming as any[],
    });

    const result = await processJoin(makeNode('join'), { data: 'test' }, ctx);

    expect(result.deliveryMode).toBe('collected');
    expect(result.expectCount).toBe(3);
    expect(result.targets).toHaveLength(0);
  });

  it('1 incoming wire → passthrough (no collection needed)', async () => {
    const incoming = [
      { id: 'e1', from: 'a', to: 'join', properties: {}, scope: null },
    ];

    const outgoing = [
      { id: 'e2', from: 'join', to: 'target', properties: {}, scope: null },
    ];

    const ctx = makeCtx({
      pieces: new Map([['join', makePiece({
        id: 'join',
        type: 'join',
        does: 'Wait for all',
        properties: {},
      })]]),
      getIncoming: () => incoming as any[],
      getOutgoing: () => outgoing as any[],
    });

    const result = await processJoin(makeNode('join'), { data: 'test' }, ctx);

    // Single wire → just pass through
    expect(result.deliveryMode).toBeUndefined();
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e2');
  });

  it('0 incoming wires → passthrough', async () => {
    const ctx = makeCtx({
      pieces: new Map([['join', makePiece({
        id: 'join',
        type: 'join',
        does: 'Wait for all',
        properties: {},
      })]]),
      getIncoming: () => [],
    });

    const result = await processJoin(makeNode('join'), { data: 'test' }, ctx);

    expect(result.deliveryMode).toBeUndefined();
  });

  it('missing piece → passthrough', async () => {
    const ctx = makeCtx(); // no pieces
    const result = await processJoin(makeNode('join'), { data: 'test' }, ctx);
    expect(result.result).toEqual({ data: 'test' });
  });

  it('detects __fanTotal from upstream fan for expectCount', async () => {
    // Fan split 3 items, each arrives at join via same edge
    // Join should use __fanTotal as expectCount
    const incoming = [
      { id: 'e1', from: 'function', to: 'join', properties: {}, scope: null },
    ];

    const ctx = makeCtx({
      pieces: new Map([['join', makePiece({
        id: 'join',
        type: 'join',
        does: 'Collect all',
        properties: {},
      })]]),
      getIncoming: () => incoming as any[],
    });

    const result = await processJoin(
      makeNode('join'),
      { item: { sku: 'A' }, __fanIndex: 0, __fanTotal: 3 },
      ctx
    );

    // Should detect __fanTotal = 3 and use collected mode
    expect(result.deliveryMode).toBe('collected');
    expect(result.expectCount).toBe(3);
  });

  it('merged result from collector → pass through with targets', async () => {
    // When the collector re-processes the join with a merged result,
    // the join should detect it and pass through to downstream
    const outgoing = [
      { id: 'e2', from: 'join', to: 'sink', properties: {}, scope: null },
    ];

    const ctx = makeCtx({
      pieces: new Map([['join', makePiece({
        id: 'join',
        type: 'join',
        does: 'Collect all',
        properties: {},
      })]]),
      getOutgoing: () => outgoing as any[],
    });

    const merged = {
      results: [{ sku: 'A', charged: true }, { sku: 'B', charged: true }],
      count: 2,
      successCount: 2,
      errorCount: 0,
      errors: [],
    };

    const result = await processJoin(makeNode('join'), merged, ctx);

    // Should pass through to downstream
    expect(result.deliveryMode).toBeUndefined();
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].payload).toEqual(merged);
  });

  it('explicit expectedCount property overrides auto-detection', async () => {
    const incoming = [
      { id: 'e1', from: 'a', to: 'join', properties: {}, scope: null },
    ];

    const ctx = makeCtx({
      pieces: new Map([['join', makePiece({
        id: 'join',
        type: 'join',
        does: 'Collect all',
        properties: { expectedCount: 5 },
      })]]),
      getIncoming: () => incoming as any[],
    });

    const result = await processJoin(makeNode('join'), { data: 'test' }, ctx);

    expect(result.deliveryMode).toBe('collected');
    expect(result.expectCount).toBe(5);
  });
});

// ── Gate Processor ──────────────────────────────────────────

describe('Gate processor', () => {
  it('timeout set → suspended mode with correct timeout', async () => {
    const outgoing = [
      { id: 'e1', from: 'gate', to: 'target', properties: {}, scope: null },
    ];

    const ctx = makeCtx({
      pieces: new Map([['gate', makePiece({
        id: 'gate',
        type: 'gate',
        does: 'Wait for response',
        properties: { timeout: 3600 },
      })]]),
      getOutgoing: () => outgoing as any[],
    });

    const result = await processGate(makeNode('gate'), { request: 'pending' }, ctx);

    expect(result.deliveryMode).toBe('suspended');
    expect(result.gateId).toBe('gate');
    expect(result.timeout).toBe(3600);
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].payload).toEqual({ request: 'pending' });
  });

  it('no timeout → suspended mode with no timer', async () => {
    const outgoing = [
      { id: 'e1', from: 'gate', to: 'target', properties: {}, scope: null },
    ];

    const ctx = makeCtx({
      pieces: new Map([['gate', makePiece({
        id: 'gate',
        type: 'gate',
        does: 'Wait forever',
        properties: {}, // no timeout
      })]]),
      getOutgoing: () => outgoing as any[],
    });

    const result = await processGate(makeNode('gate'), { request: 'pending' }, ctx);

    expect(result.deliveryMode).toBe('suspended');
    expect(result.timeout).toBeUndefined();
  });

  it('missing piece → passthrough', async () => {
    const ctx = makeCtx(); // no pieces
    const result = await processGate(makeNode('gate'), { data: 'test' }, ctx);
    expect(result.result).toEqual({ data: 'test' });
  });

  it('no outgoing edges → suspended with empty targets', async () => {
    const ctx = makeCtx({
      pieces: new Map([['gate', makePiece({
        id: 'gate',
        type: 'gate',
        does: 'Wait',
        properties: { timeout: 60 },
      })]]),
      getOutgoing: () => [],
    });

    const result = await processGate(makeNode('gate'), { data: 'test' }, ctx);

    expect(result.deliveryMode).toBe('suspended');
    expect(result.targets).toHaveLength(0);
  });
});
