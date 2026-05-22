// ============================================================
// ERROR WIRING TEST — App-flow error routing + validation
// ============================================================
//
// Tests:
// 1. Function processor routes errors to error wires
// 2. Function processor re-throws when no error wires
// 3. Blueprint validation: error wire targets must be function/sink/external
// 4. Blueprint validation: error wire with valid target → accepted

import { describe, it, expect } from 'vitest';
import { processFunction } from '../src/processors/function.js';
import { validateEdge } from '../src/validators.js';
import type { ProcessorContext, AppPiece, ContractDefinition } from '../src/types.js';
import type { EngineNode, EngineEdge } from '@vict/engine';

// ── Helpers ─────────────────────────────────────────────────

function makeNode(id: string): EngineNode {
  return { id, type: 'function', properties: {}, children: [], parent: null };
}

function makePiece(overrides: Partial<AppPiece> & { id: string }): AppPiece {
  return {
    type: 'function',
    does: 'test',
    properties: {},
    ...overrides,
  };
}

function makeCtx(overrides?: Partial<ProcessorContext>): ProcessorContext {
  return {
    pieces: new Map(),
    flows: new Map(),
    effects: new Map(),
    dataLayer: {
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

// ── Function Processor Error Routing ────────────────────────

describe('Function processor — error wire routing', () => {
  it('handler throws, error wire exists → returns error-signal target', async () => {
    const edges = [
      { id: 'e1', from: 'worker', to: 'happy', properties: {}, scope: null },
      { id: 'e2', from: 'worker', to: 'error-handler', properties: { error: true }, scope: null },
    ];

    const ctx = makeCtx({
      pieces: new Map([['worker', makePiece({
        id: 'worker',
        type: 'function',
        does: 'Do work',
        properties: { handler: 'failHandler' },
      })]]),
      getOutgoing: () => edges as any[],
      handlerRegistry: {
        getHandler: (name: string) => {
          if (name === 'failHandler') {
            return async () => { throw new Error('handler blew up'); };
          }
          return undefined;
        },
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
    });

    const result = await processFunction(makeNode('worker'), { data: 'test' }, ctx);

    // Error-signal routed to error wire
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e2');

    // Error-signal shape
    const signal = result.targets[0].payload;
    expect(signal.pieceId).toBe('worker');
    expect(signal.error).toBe('handler blew up');
    expect(signal.payload).toEqual({ data: 'test' });
    expect(typeof signal.timestamp).toBe('string');
  });

  it('handler throws, no error wire → re-throws', async () => {
    const edges = [
      { id: 'e1', from: 'worker', to: 'happy', properties: {}, scope: null },
    ];

    const ctx = makeCtx({
      pieces: new Map([['worker', makePiece({
        id: 'worker',
        type: 'function',
        does: 'Do work',
        properties: { handler: 'failHandler' },
      })]]),
      getOutgoing: () => edges as any[],
      handlerRegistry: {
        getHandler: (name: string) => {
          if (name === 'failHandler') {
            return async () => { throw new Error('no error wire'); };
          }
          return undefined;
        },
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
    });

    await expect(
      processFunction(makeNode('worker'), { data: 'test' }, ctx)
    ).rejects.toThrow('no error wire');
  });

  it('behavior throws, error wire exists → error-signal with behavior source', async () => {
    const edges = [
      { id: 'e1', from: 'worker', to: 'handler', properties: { error: true }, scope: null },
    ];

    const ctx = makeCtx({
      pieces: new Map([['worker', makePiece({
        id: 'worker',
        type: 'function',
        does: 'Do work',
        properties: {
          behavior: { type: 'call', handler: 'nonexistent' },
        },
      })]]),
      getOutgoing: () => edges as any[],
      handlerRegistry: {
        getHandler: () => undefined,
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
    });

    // call behavior with nonexistent handler throws
    const result = await processFunction(makeNode('worker'), { data: 'test' }, ctx);

    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].payload.pieceId).toBe('worker');
    expect(result.targets[0].payload.error).toBeTruthy();
  });

  it('success → error wire NOT in targets', async () => {
    const edges = [
      { id: 'e1', from: 'worker', to: 'happy', properties: {}, scope: null },
      { id: 'e2', from: 'worker', to: 'err', properties: { error: true }, scope: null },
    ];

    const ctx = makeCtx({
      pieces: new Map([['worker', makePiece({
        id: 'worker',
        type: 'function',
        does: 'Do work',
        properties: { handler: 'goodHandler' },
      })]]),
      getOutgoing: () => edges as any[],
      handlerRegistry: {
        getHandler: (name: string) => {
          if (name === 'goodHandler') {
            return async (payload: any) => ({ ...payload, processed: true });
          }
          return undefined;
        },
        getEffectHandler: () => undefined,
        getExternal: () => undefined,
      },
    });

    const result = await processFunction(makeNode('worker'), { data: 'test' }, ctx);

    // Only normal wire in targets
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0].edgeId).toBe('e1');
    expect(result.targets[0].payload).toEqual({ data: 'test', processed: true });
  });
});

// ── Blueprint Validation: Error Wires ───────────────────────

describe('Blueprint validation — error wires', () => {
  const validConnections: [string, string][] = [
    ['source', 'function'],
    ['function', 'sink'],
    ['function', 'function'],
    ['function', 'external'],
    ['store', 'function'],
  ];

  it('error wire to function → accepted', () => {
    const edge: EngineEdge = {
      id: 'e1',
      from: 'worker',
      to: 'error-handler',
      properties: { error: true },
      scope: null,
    };

    const nodes: EngineNode[] = [
      { id: 'worker', type: 'function', properties: {}, children: [], parent: null },
      { id: 'error-handler', type: 'function', properties: {}, children: [], parent: null },
    ];

    const pieceLookup = (id: string) => {
      if (id === 'worker') return { id: 'worker', type: 'function', does: 'work', properties: {} };
      if (id === 'error-handler') return { id: 'error-handler', type: 'function', does: 'handle', properties: {} };
      return undefined;
    };

    const result = validateEdge(edge, nodes, pieceLookup, validConnections);
    expect(result.valid).toBe(true);
  });

  it('error wire to sink → accepted', () => {
    const edge: EngineEdge = {
      id: 'e1',
      from: 'worker',
      to: 'log-error',
      properties: { error: true },
      scope: null,
    };

    const nodes: EngineNode[] = [
      { id: 'worker', type: 'function', properties: {}, children: [], parent: null },
      { id: 'log-error', type: 'sink', properties: {}, children: [], parent: null },
    ];

    const pieceLookup = (id: string) => {
      if (id === 'worker') return { id: 'worker', type: 'function', does: 'work', properties: {} };
      if (id === 'log-error') return { id: 'log-error', type: 'sink', does: 'log', properties: {} };
      return undefined;
    };

    const result = validateEdge(edge, nodes, pieceLookup, validConnections);
    expect(result.valid).toBe(true);
  });

  it('error wire to external → accepted', () => {
    const edge: EngineEdge = {
      id: 'e1',
      from: 'worker',
      to: 'slack-alert',
      properties: { error: true },
      scope: null,
    };

    const nodes: EngineNode[] = [
      { id: 'worker', type: 'function', properties: {}, children: [], parent: null },
      { id: 'slack-alert', type: 'external', properties: {}, children: [], parent: null },
    ];

    const pieceLookup = (id: string) => {
      if (id === 'worker') return { id: 'worker', type: 'function', does: 'work', properties: {} };
      if (id === 'slack-alert') return { id: 'slack-alert', type: 'external', does: 'alert', properties: {} };
      return undefined;
    };

    const result = validateEdge(edge, nodes, pieceLookup, validConnections);
    expect(result.valid).toBe(true);
  });

  it('error wire to store → rejected', () => {
    const edge: EngineEdge = {
      id: 'e1',
      from: 'worker',
      to: 'bad-target',
      properties: { error: true },
      scope: null,
    };

    const nodes: EngineNode[] = [
      { id: 'worker', type: 'function', properties: {}, children: [], parent: null },
      { id: 'bad-target', type: 'store', properties: {}, children: [], parent: null },
    ];

    const pieceLookup = (id: string) => {
      if (id === 'worker') return { id: 'worker', type: 'function', does: 'work', properties: {} };
      if (id === 'bad-target') return { id: 'bad-target', type: 'store', does: 'data', properties: {} };
      return undefined;
    };

    const result = validateEdge(edge, nodes, pieceLookup, validConnections);
    expect(result.valid).toBe(false);
    expect(result.errors[0].message).toContain('Error wire target must be function, sink, or external');
  });

  it('error wire to source → rejected', () => {
    const edge: EngineEdge = {
      id: 'e1',
      from: 'worker',
      to: 'bad-target',
      properties: { error: true },
      scope: null,
    };

    const nodes: EngineNode[] = [
      { id: 'worker', type: 'function', properties: {}, children: [], parent: null },
      { id: 'bad-target', type: 'source', properties: {}, children: [], parent: null },
    ];

    const pieceLookup = (id: string) => {
      if (id === 'worker') return { id: 'worker', type: 'function', does: 'work', properties: {} };
      if (id === 'bad-target') return { id: 'bad-target', type: 'source', does: 'input', properties: {} };
      return undefined;
    };

    const result = validateEdge(edge, nodes, pieceLookup, validConnections);
    expect(result.valid).toBe(false);
    expect(result.errors[0].message).toContain('Error wire target must be function, sink, or external');
  });

  it('normal wire with invalid type combination → still rejected', () => {
    const edge: EngineEdge = {
      id: 'e1',
      from: 'worker',
      to: 'bad-target',
      properties: {},
      scope: null,
    };

    const nodes: EngineNode[] = [
      { id: 'worker', type: 'function', properties: {}, children: [], parent: null },
      { id: 'bad-target', type: 'source', properties: {}, children: [], parent: null },
    ];

    const pieceLookup = (id: string) => {
      if (id === 'worker') return { id: 'worker', type: 'function', does: 'work', properties: {} };
      if (id === 'bad-target') return { id: 'bad-target', type: 'source', does: 'input', properties: {} };
      return undefined;
    };

    const result = validateEdge(edge, nodes, pieceLookup, validConnections);
    expect(result.valid).toBe(false);
    expect(result.errors[0].message).toContain('Invalid connection');
  });
});
