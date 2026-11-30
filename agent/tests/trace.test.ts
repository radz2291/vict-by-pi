// ============================================================
// TRACE TEST — trace() follows graph from a piece
// ============================================================

import { describe, it, expect } from 'vitest';
import { GraphEngine } from '@vict/engine';
import { trace } from '../src/trace.js';
import type { GrammarDefinition } from '@vict/engine';

// ── Helpers ─────────────────────────────────────────────────

function makeGrammar(): GrammarDefinition {
  return {
    id: 'test',
    types: ['source', 'function', 'sink', 'store'],
    validConnections: [
      ['source', 'function'],
      ['function', 'sink'],
      ['function', 'store'],
      ['function', 'function'],
    ],
    validateEdge: () => ({ valid: true, errors: [] }),
    validateGraph: () => ({ valid: true, errors: [] }),
    async processNode(node, payload) {
      return { result: payload, targets: [] };
    },
    async processError() {
      return { action: 'stop' };
    },
  };
}

function makeEngine(): GraphEngine {
  const engine = new GraphEngine();
  engine.registerGrammar(makeGrammar());

  engine.load({
    grammar: 'test',
    nodes: [
      { id: 'input', type: 'source', properties: {} },
      { id: 'process', type: 'function', properties: { handler: 'echo' } },
      { id: 'output', type: 'sink', properties: {} },
      { id: 'store', type: 'store', properties: {} },
      { id: 'error-handler', type: 'function', properties: { handler: 'handle-error' } },
    ],
    edges: [
      { id: 'e1', from: 'input', to: 'process', properties: { carries: 'text' }, scope: null },
      { id: 'e2', from: 'process', to: 'output', properties: { carries: 'data' }, scope: null },
      { id: 'e3', from: 'process', to: 'store', properties: { carries: 'data' }, scope: null },
      { id: 'e4', from: 'process', to: 'error-handler', properties: { error: true }, scope: null },
    ],
  });

  return engine;
}

// ── Tests ───────────────────────────────────────────────────

describe('trace()', () => {
  it('on a connected piece → receivesFrom and flowsTo populated', () => {
    const engine = makeEngine();
    const result = trace(engine, 'process');

    expect(result.error).toBeUndefined();
    expect(result.piece!.id).toBe('process');
    expect(result.piece!.type).toBe('function');

    // receivesFrom
    expect(result.receivesFrom).toHaveLength(1);
    expect(result.receivesFrom[0]!.source).toBe('input');
    expect(result.receivesFrom[0]!.edge).toBe('e1');

    // flowsTo
    expect(result.flowsTo).toHaveLength(3);
    expect(result.flowsTo.some(w => w.target === 'output')).toBe(true);
    expect(result.flowsTo.some(w => w.target === 'store')).toBe(true);
  });

  it('on an isolated piece → receivesFrom and flowsTo are empty', () => {
    const engine = new GraphEngine();
    engine.registerGrammar(makeGrammar());
    engine.load({
      grammar: 'test',
      nodes: [{ id: 'lonely', type: 'sink', properties: {} }],
      edges: [],
    });

    const result = trace(engine, 'lonely');

    expect(result.receivesFrom).toHaveLength(0);
    expect(result.flowsTo).toHaveLength(0);
  });

  it('on a piece with error wires → flowsTo includes error wires with error: true', () => {
    const engine = makeEngine();
    const result = trace(engine, 'process');

    const errorWire = result.flowsTo.find(w => w.error === true);
    expect(errorWire).toBeDefined();
    expect(errorWire!.target).toBe('error-handler');
  });

  it('on a store → storeState is null (engine doesn\'t store data)', () => {
    const engine = makeEngine();
    const result = trace(engine, 'store');

    // The engine itself doesn't have a readStore method — store state comes from
    // the grammar's data layer. The trace returns null if it can't read.
    expect(result.storeState).toBeNull();
  });

  it('on a missing piece → returns error', () => {
    const engine = makeEngine();
    const result = trace(engine, 'ghost');

    expect(result.error).toContain('not found');
    expect(result.piece).toBeUndefined();
    expect(result.receivesFrom).toHaveLength(0);
    expect(result.flowsTo).toHaveLength(0);
  });

  it('wire condition is populated from edge properties.on', () => {
    const engine = new GraphEngine();
    engine.registerGrammar(makeGrammar());
    engine.load({
      grammar: 'test',
      nodes: [
        { id: 'router', type: 'function', properties: {} },
        { id: 'path-a', type: 'sink', properties: {} },
        { id: 'path-b', type: 'sink', properties: {} },
      ],
      edges: [
        { id: 'e1', from: 'router', to: 'path-a', properties: { on: 'success' }, scope: null },
        { id: 'e2', from: 'router', to: 'path-b', properties: { on: 'error' }, scope: null },
      ],
    });

    const result = trace(engine, 'router');

    expect(result.flowsTo).toHaveLength(2);
    expect(result.flowsTo.find(w => w.condition === 'success')).toBeDefined();
    expect(result.flowsTo.find(w => w.condition === 'error')).toBeDefined();
  });
});
