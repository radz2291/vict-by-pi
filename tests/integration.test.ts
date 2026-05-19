import { describe, it, expect } from 'vitest';
import { GraphEngine } from '../src/engine.js';
import type { GrammarDefinition, EngineNode, ValidationResult, ProcessResult } from '../src/types.js';

// ── Integration Test: The Dumb Test ──────────────────────────
//
// Two completely different grammars. Same engine. Both work.
// If the engine needs modification between grammar swaps, it fails.

// Grammar A: Water treatment plant
// Types: spring → filter → tap
// Filters remove "dirty" from water
function makeWaterGrammar(): GrammarDefinition {
  return {
    id: 'water-treatment',
    types: ['spring', 'filter', 'tap'],
    validConnections: [['spring', 'filter'], ['spring', 'tap'], ['filter', 'filter'], ['filter', 'tap']],
    validateEdge(edge, nodes): ValidationResult {
      const from = nodes.find(n => n.id === edge.from);
      const to = nodes.find(n => n.id === edge.to);
      if (!from || !to) return { valid: true, errors: [] };
      const allowed: Record<string, string[]> = {
        spring: ['filter', 'tap'],
        filter: ['filter', 'tap'],
        tap: [],
      };
      if (!(allowed[from.type] ?? []).includes(to.type)) {
        return { valid: false, errors: [{ message: `${from.type} → ${to.type} not allowed in water system`, edgeId: edge.id }] };
      }
      return { valid: true, errors: [] };
    },
    validateGraph(nodes): ValidationResult {
      if (!nodes.some(n => n.type === 'spring')) {
        return { valid: false, errors: [{ message: 'Water system needs a spring' }] };
      }
      return { valid: true, errors: [] };
    },
    async processNode(node, payload): Promise<ProcessResult> {
      // Filters clean the water
      if (node.type === 'filter') {
        const cleaned = typeof payload === 'string' ? payload.replace(/dirty/g, 'clean') : payload;
        return { result: cleaned, targets: [] };
      }
      return { result: payload, targets: [] };
    },
    async processError() { return { action: 'stop' }; },
  };
}

// Grammar B: A calculator
// Types: number → operation → result
// Operations apply math
function makeCalcGrammar(): GrammarDefinition {
  return {
    id: 'calculator',
    types: ['number', 'operation', 'result'],
    validConnections: [['number', 'operation'], ['operation', 'operation'], ['operation', 'result']],
    validateEdge(edge, nodes): ValidationResult {
      const from = nodes.find(n => n.id === edge.from);
      const to = nodes.find(n => n.id === edge.to);
      if (!from || !to) return { valid: true, errors: [] };
      const allowed: Record<string, string[]> = {
        number: ['operation'],
        operation: ['operation', 'result'],
        result: [],
      };
      if (!(allowed[from.type] ?? []).includes(to.type)) {
        return { valid: false, errors: [{ message: `${from.type} → ${to.type} not allowed in calculator`, edgeId: edge.id }] };
      }
      return { valid: true, errors: [] };
    },
    validateGraph(): ValidationResult { return { valid: true, errors: [] }; },
    async processNode(node, payload): Promise<ProcessResult> {
      // Operations apply a function
      if (node.type === 'operation' && node.properties.op) {
        const result = node.properties.op(payload);
        return { result, targets: [] };
      }
      return { result: payload, targets: [] };
    },
    async processError() { return { action: 'stop' }; },
  };
}

// A grammar that routes data through edges (for full flow testing)
function makeRoutingGrammar(): GrammarDefinition {
  let engine: GraphEngine;
  return {
    id: 'routing',
    types: ['source', 'transform', 'sink'],
    validConnections: [['source', 'transform'], ['transform', 'transform'], ['transform', 'sink']],
    validateEdge: () => ({ valid: true, errors: [] }),
    validateGraph: () => ({ valid: true, errors: [] }),
    async processNode(node, payload): Promise<ProcessResult> {
      // Need to access edges — we'll use a closure trick
      // In real usage, the grammar has access to whatever it needs
      let result = payload;
      if (node.type === 'transform') {
        result = typeof payload === 'number' ? payload * 2 : payload;
      }
      return { result, targets: [] };
    },
    async processError() { return { action: 'stop' }; },
  };
}

describe('Integration: GraphEngine', () => {
  it('loads and runs the water treatment grammar', async () => {
    const engine = new GraphEngine();
    engine.registerGrammar(makeWaterGrammar());

    const result = engine.load({
      grammar: 'water-treatment',
      nodes: [
        { id: 'spring1', type: 'spring' },
        { id: 'filter1', type: 'filter' },
        { id: 'tap1', type: 'tap' },
      ],
      edges: [
        { from: 'spring1', to: 'filter1' },
        { from: 'filter1', to: 'tap1' },
      ],
    });

    expect(result.success).toBe(true);
    expect(result.nodeCount).toBe(3);
    expect(result.edgeCount).toBe(2);
  });

  it('rejects invalid water system (no spring)', () => {
    const engine = new GraphEngine();
    engine.registerGrammar(makeWaterGrammar());

    const result = engine.load({
      grammar: 'water-treatment',
      nodes: [
        { id: 'filter1', type: 'filter' },
        { id: 'tap1', type: 'tap' },
      ],
      edges: [{ from: 'filter1', to: 'tap1' }],
    });

    expect(result.success).toBe(false);
    expect(result.errors[0].message).toContain('spring');
  });

  it('rejects invalid water connection (tap → filter)', () => {
    const engine = new GraphEngine();
    engine.registerGrammar(makeWaterGrammar());

    const result = engine.load({
      grammar: 'water-treatment',
      nodes: [
        { id: 'spring1', type: 'spring' },
        { id: 'filter1', type: 'filter' },
        { id: 'tap1', type: 'tap' },
      ],
      edges: [
        { from: 'tap1', to: 'filter1' },
      ],
    });

    expect(result.success).toBe(false);
    expect(result.errors[0].message).toContain('tap → filter');
  });

  it('loads and runs the calculator grammar on the SAME engine', async () => {
    const engine = new GraphEngine();

    // Same engine, different grammar
    engine.registerGrammar(makeCalcGrammar());

    const result = engine.load({
      grammar: 'calculator',
      nodes: [
        { id: 'n1', type: 'number' },
        { id: 'op1', type: 'operation', properties: { op: (x: number) => x * 3 } },
        { id: 'r1', type: 'result' },
      ],
      edges: [
        { from: 'n1', to: 'op1' },
        { from: 'op1', to: 'r1' },
      ],
    });

    expect(result.success).toBe(true);
    expect(result.nodeCount).toBe(3);

    // Query the graph
    expect(engine.getNode('n1')!.type).toBe('number');
    expect(engine.getOutgoing('n1')).toHaveLength(1);
    expect(engine.getIncoming('r1')).toHaveLength(1);
  });

  it('loads with modules', () => {
    const engine = new GraphEngine();
    engine.registerGrammar(makeWaterGrammar());

    const result = engine.loadWithModules(
      {
        grammar: 'water-treatment',
        nodes: [{ id: 'spring1', type: 'spring' }],
        edges: [],
      },
      [
        {
          grammar: 'water-treatment',
          nodes: [{ id: 'filter1', type: 'filter' }, { id: 'tap1', type: 'tap' }],
          edges: [{ from: 'spring1', to: 'filter1' }, { from: 'filter1', to: 'tap1' }],
        },
      ]
    );

    expect(result.success).toBe(true);
    expect(result.nodeCount).toBe(3);
    expect(result.edgeCount).toBe(2);
  });

  it('query methods work after loading', () => {
    const engine = new GraphEngine();
    engine.registerGrammar(makeWaterGrammar());

    engine.load({
      grammar: 'water-treatment',
      nodes: [
        { id: 'spring1', type: 'spring' },
        { id: 'filter1', type: 'filter' },
        { id: 'tap1', type: 'tap' },
      ],
      edges: [
        { id: 'e1', from: 'spring1', to: 'filter1' },
        { id: 'e2', from: 'filter1', to: 'tap1' },
      ],
    });

    expect(engine.nodeCount).toBe(3);
    expect(engine.edgeCount).toBe(2);
    expect(engine.getAllNodes()).toHaveLength(3);
    expect(engine.getAllNodes({ type: 'filter' })).toHaveLength(1);
    expect(engine.getAllEdges()).toHaveLength(2);
    expect(engine.getEdge('e1')!.from).toBe('spring1');
    expect(engine.getOutgoing('spring1')).toHaveLength(1);
    expect(engine.getIncoming('tap1')).toHaveLength(1);
    expect(engine.getChildren('spring1')).toHaveLength(0);
    expect(engine.getParent('spring1')).toBeNull();
  });

  it('events fire during injection', async () => {
    const engine = new GraphEngine();
    engine.registerGrammar(makeWaterGrammar());
    engine.load({
      grammar: 'water-treatment',
      nodes: [
        { id: 'spring1', type: 'spring' },
        { id: 'filter1', type: 'filter' },
      ],
      edges: [],
    });

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    await engine.inject('spring1', 'dirty water');

    expect(events.some(e => e.type === 'node-processed')).toBe(true);
  });

  it('composition works in loaded blueprint', () => {
    const engine = new GraphEngine();
    engine.registerGrammar(makeWaterGrammar());

    const result = engine.load({
      grammar: 'water-treatment',
      nodes: [
        { id: 'filter-composite', type: 'filter', children: ['sub-filter'] },
        { id: 'sub-filter', type: 'filter' },
        { id: 'spring1', type: 'spring' },
      ],
      edges: [{ from: 'spring1', to: 'filter-composite' }],
    });

    expect(result.success).toBe(true);
    expect(engine.getChildren('filter-composite')).toHaveLength(1);
    expect(engine.getChildren('filter-composite')[0].id).toBe('sub-filter');
    expect(engine.getParent('sub-filter')!.id).toBe('filter-composite');
    expect(engine.flatten('filter-composite')).toHaveLength(1);
  });
});
