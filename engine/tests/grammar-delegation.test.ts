import { GraphEngine } from '../src/engine.js';
import { describe, it, expect } from 'vitest';
import type { GrammarDefinition, EngineNode, EngineEdge, ValidationResult, ProcessResult } from '../src/types.js';

// A simple test grammar
function makeTestGrammar(): GrammarDefinition {
  return {
    id: 'test-grammar',
    types: ['source', 'transform', 'sink'],
    validConnections: [['source', 'transform'], ['transform', 'transform'], ['transform', 'sink']],
    validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult {
      const from = nodes.find(n => n.id === edge.from);
      const to = nodes.find(n => n.id === edge.to);
      if (!from || !to) return { valid: false, errors: [{ message: 'Missing node' }] };

      const validFlows: Record<string, string[]> = {
        source: ['transform'],
        transform: ['transform', 'sink'],
        sink: [],
      };
      const allowed = validFlows[from.type] ?? [];
      if (!allowed.includes(to.type)) {
        return { valid: false, errors: [{ message: `${from.type} → ${to.type} not allowed`, edgeId: edge.id }] };
      }
      return { valid: true, errors: [] };
    },
    validateGraph(nodes: EngineNode[], edges: EngineEdge[]): ValidationResult {
      return { valid: true, errors: [] };
    },
    async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
      if (node.type === 'transform' && node.properties.transformFn) {
        const fn = node.properties.transformFn as (p: any) => any;
        const result = fn(payload);
        return { result, targets: [] };
      }
      return { result: payload, targets: [] };
    },
    async processError(node: EngineNode, error: any): Promise<{ action: 'stop' | 'retry' | 'skip'; targets?: any[] }> {
      return { action: 'stop' };
    },
  };
}

describe('Grammar Delegation (engine)', () => {
  it('registers and retrieves a grammar', () => {
    const engine = new GraphEngine();
    const grammar = makeTestGrammar();
    engine.registerGrammar(grammar);
    expect(engine.getGrammar()).toBe(grammar);
  });

  it('registering replaces previous grammar', () => {
    const engine = new GraphEngine();
    const g1 = makeTestGrammar();
    const g2: GrammarDefinition = { ...makeTestGrammar(), id: 'grammar-2' };
    engine.registerGrammar(g1);
    engine.registerGrammar(g2);
    expect(engine.getGrammar()!.id).toBe('grammar-2');
  });

  it('isActive checks if grammar is registered', () => {
    const engine = new GraphEngine();
    expect(engine.isGrammarActive()).toBe(false);
    engine.registerGrammar(makeTestGrammar());
    expect(engine.isGrammarActive()).toBe(true);
  });

  it('unregister removes grammar', () => {
    const engine = new GraphEngine();
    engine.registerGrammar(makeTestGrammar());
    engine.unregisterGrammar();
    expect(engine.isGrammarActive()).toBe(false);
    expect(engine.getGrammar()).toBeUndefined();
  });

  it('validateEdge delegates to grammar', () => {
    const engine = new GraphEngine();
    engine.registerGrammar(makeTestGrammar());

    const nodes: EngineNode[] = [
      { id: 's', type: 'source', properties: {}, children: [], parent: null },
      { id: 't', type: 'transform', properties: {}, children: [], parent: null },
    ];
    const edge: EngineEdge = { id: 'e1', from: 's', to: 't', properties: {}, scope: null };

    expect(engine.validateEdge(edge, nodes).valid).toBe(true);
  });

  it('validateEdge rejects invalid connection', () => {
    const engine = new GraphEngine();
    engine.registerGrammar(makeTestGrammar());

    const nodes: EngineNode[] = [
      { id: 's', type: 'sink', properties: {}, children: [], parent: null },
      { id: 't', type: 'transform', properties: {}, children: [], parent: null },
    ];
    const edge: EngineEdge = { id: 'e1', from: 's', to: 't', properties: {}, scope: null };

    expect(engine.validateEdge(edge, nodes).valid).toBe(false);
  });

  it('validateEdge passes when no grammar registered', () => {
    const engine = new GraphEngine();
    const edge: EngineEdge = { id: 'e1', from: 'a', to: 'b', properties: {}, scope: null };
    expect(engine.validateEdge(edge, []).valid).toBe(true);
  });

  it('processNode delegates to grammar', async () => {
    const engine = new GraphEngine();
    engine.registerGrammar(makeTestGrammar());

    const node: EngineNode = {
      id: 't1', type: 'transform',
      properties: { transformFn: (p: number) => p * 2 },
      children: [], parent: null,
    };

    const result = await engine.processNode(node, 5);
    expect(result.result).toBe(10);
  });

  it('processNode throws when no grammar registered', async () => {
    const engine = new GraphEngine();
    const node: EngineNode = { id: 'n', type: 'x', properties: {}, children: [], parent: null };
    await expect(engine.processNode(node, {})).rejects.toThrow('No grammar registered');
  });

  it('processError delegates to grammar', async () => {
    const engine = new GraphEngine();
    engine.registerGrammar(makeTestGrammar());
    const node: EngineNode = { id: 'n', type: 'x', properties: {}, children: [], parent: null };
    const result = await engine.processError(node, new Error('fail'));
    expect(result.action).toBe('stop');
  });

  it('processError returns stop when no grammar registered', async () => {
    const engine = new GraphEngine();
    const node: EngineNode = { id: 'n', type: 'x', properties: {}, children: [], parent: null };
    const result = await engine.processError(node, new Error('fail'));
    expect(result.action).toBe('stop');
  });
});
