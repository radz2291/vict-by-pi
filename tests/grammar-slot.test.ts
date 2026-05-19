import { describe, it, expect } from 'vitest';
import { GrammarSlot } from '../src/grammar-slot.js';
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

describe('GrammarSlot', () => {
  it('registers and retrieves a grammar', () => {
    const slot = new GrammarSlot();
    const grammar = makeTestGrammar();
    slot.register(grammar);
    expect(slot.getGrammar()).toBe(grammar);
  });

  it('registering replaces previous grammar', () => {
    const slot = new GrammarSlot();
    const g1 = makeTestGrammar();
    const g2: GrammarDefinition = { ...makeTestGrammar(), id: 'grammar-2' };
    slot.register(g1);
    slot.register(g2);
    expect(slot.getGrammar()!.id).toBe('grammar-2');
  });

  it('isActive checks if grammar is registered', () => {
    const slot = new GrammarSlot();
    expect(slot.isActive()).toBe(false);
    slot.register(makeTestGrammar());
    expect(slot.isActive()).toBe(true);
  });

  it('unregister removes grammar', () => {
    const slot = new GrammarSlot();
    slot.register(makeTestGrammar());
    slot.unregister();
    expect(slot.isActive()).toBe(false);
    expect(slot.getGrammar()).toBeUndefined();
  });

  it('validateEdge delegates to grammar', () => {
    const slot = new GrammarSlot();
    slot.register(makeTestGrammar());

    const nodes: EngineNode[] = [
      { id: 's', type: 'source', properties: {}, children: [], parent: null },
      { id: 't', type: 'transform', properties: {}, children: [], parent: null },
    ];
    const edge: EngineEdge = { id: 'e1', from: 's', to: 't', properties: {}, scope: null };

    expect(slot.validateEdge(edge, nodes).valid).toBe(true);
  });

  it('validateEdge rejects invalid connection', () => {
    const slot = new GrammarSlot();
    slot.register(makeTestGrammar());

    const nodes: EngineNode[] = [
      { id: 's', type: 'sink', properties: {}, children: [], parent: null },
      { id: 't', type: 'transform', properties: {}, children: [], parent: null },
    ];
    const edge: EngineEdge = { id: 'e1', from: 's', to: 't', properties: {}, scope: null };

    expect(slot.validateEdge(edge, nodes).valid).toBe(false);
  });

  it('validateEdge passes when no grammar registered', () => {
    const slot = new GrammarSlot();
    const edge: EngineEdge = { id: 'e1', from: 'a', to: 'b', properties: {}, scope: null };
    expect(slot.validateEdge(edge, []).valid).toBe(true);
  });

  it('processNode delegates to grammar', async () => {
    const slot = new GrammarSlot();
    slot.register(makeTestGrammar());

    const node: EngineNode = {
      id: 't1', type: 'transform',
      properties: { transformFn: (p: number) => p * 2 },
      children: [], parent: null,
    };

    const result = await slot.processNode(node, 5);
    expect(result.result).toBe(10);
  });

  it('processNode throws when no grammar registered', async () => {
    const slot = new GrammarSlot();
    const node: EngineNode = { id: 'n', type: 'x', properties: {}, children: [], parent: null };
    await expect(slot.processNode(node, {})).rejects.toThrow('No grammar registered');
  });

  it('processError delegates to grammar', async () => {
    const slot = new GrammarSlot();
    slot.register(makeTestGrammar());
    const node: EngineNode = { id: 'n', type: 'x', properties: {}, children: [], parent: null };
    const result = await slot.processError(node, new Error('fail'));
    expect(result.action).toBe('stop');
  });

  it('processError returns stop when no grammar registered', async () => {
    const slot = new GrammarSlot();
    const node: EngineNode = { id: 'n', type: 'x', properties: {}, children: [], parent: null };
    const result = await slot.processError(node, new Error('fail'));
    expect(result.action).toBe('stop');
  });
});
