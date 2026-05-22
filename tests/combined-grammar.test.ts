import { describe, it, expect } from 'vitest';
import { CombinedGrammar } from '../src/combined-grammar.js';
import type { GrammarDefinition, EngineNode, ValidationResult } from '@vict/engine';

// ── Mock Grammar ────────────────────────────────────────────

function makeMockGrammar(types: string[], validConns: [string, string][]): GrammarDefinition {
  return {
    id: 'mock',
    types,
    validConnections: validConns,
    validateEdge(edge, nodes) {
      const fromNode = nodes.find(n => n.id === edge.from);
      const toNode = nodes.find(n => n.id === edge.to);
      if (!fromNode || !toNode) return { valid: true, errors: [] };
      const valid = validConns.some(([f, t]) => f === fromNode.type && t === toNode.type);
      return valid
        ? { valid: true, errors: [] }
        : { valid: false, errors: [{ message: `Invalid: ${fromNode.type} → ${toNode.type}`, edgeId: edge.id }] };
    },
    validateGraph(nodes, _edges) {
      const errors: { message: string; nodeId?: string }[] = [];
      for (const n of nodes) {
        if (!n.id) errors.push({ message: 'Missing ID', nodeId: n.id });
      }
      return { valid: errors.length === 0, errors };
    },
    async processNode(node, payload) {
      return { result: { processed: node.id, payload }, targets: [] };
    },
    async processError() {
      return { action: 'stop' as const };
    },
    getSchemaData() {
      return { id: 'mock', types, validConnections: validConns };
    },
  };
}

function makeNode(id: string, type: string): EngineNode {
  return { id, type, properties: {}, children: [], parent: null };
}

describe('CombinedGrammar', () => {
  function makeCombined() {
    const grammarA = makeMockGrammar(['source', 'function'], [['source', 'function']]);
    const grammarB = makeMockGrammar(['menu', 'action'], [['menu', 'action']]);

    const grammars = new Map<string, GrammarDefinition>([
      ['app-flow', grammarA],
      ['cli', grammarB],
    ]);

    const typeOwnership = new Map<string, string>([
      ['source', 'app-flow'],
      ['function', 'app-flow'],
      ['menu', 'cli'],
      ['action', 'cli'],
    ]);

    const validConnections: [string, string][] = [
      ['source', 'function'],
      ['menu', 'action'],
      ['action', 'source'],  // cross-grammar
    ];

    const crossConnections = [
      { from: 'cli.action', to: 'app-flow.source' },
    ];

    return new CombinedGrammar(grammars, typeOwnership, validConnections, crossConnections);
  }

  it('collects all types from all grammars', () => {
    const combined = makeCombined();
    expect(combined.types).toContain('source');
    expect(combined.types).toContain('function');
    expect(combined.types).toContain('menu');
    expect(combined.types).toContain('action');
  });

  it('routes processNode to owning grammar', async () => {
    const combined = makeCombined();
    const node = makeNode('my-input', 'source');
    const result = await combined.processNode(node, { text: 'hi' });
    expect(result.result).toEqual({ processed: 'my-input', payload: { text: 'hi' } });
  });

  it('validates internal edge via owning grammar', () => {
    const combined = makeCombined();
    const edge = { id: 'e1', from: 'tap', to: 'run', properties: {}, scope: null };
    const nodes = [makeNode('tap', 'source'), makeNode('run', 'function')];

    const result = combined.validateEdge(edge, nodes);
    expect(result.valid).toBe(true);
  });

  it('rejects invalid internal edge', () => {
    const combined = makeCombined();
    // function → input is not valid in app-flow grammar
    const edge = { id: 'e1', from: 'run', to: 'tap', properties: {}, scope: null };
    const nodes = [makeNode('run', 'function'), makeNode('tap', 'source')];

    const result = combined.validateEdge(edge, nodes);
    expect(result.valid).toBe(false);
  });

  it('allows cross-grammar edge declared in cross-connections', () => {
    const combined = makeCombined();
    const edge = { id: 'e1', from: 'send', to: 'msg-input', properties: {}, scope: 'cli' };
    const nodes = [makeNode('send', 'action'), makeNode('msg-input', 'source')];

    const result = combined.validateEdge(edge, nodes);
    expect(result.valid).toBe(true);
  });

  it('rejects cross-grammar edge not in cross-connections', () => {
    const combined = makeCombined();
    // action → function is NOT in cross-connections
    const edge = { id: 'e1', from: 'send', to: 'process', properties: {}, scope: 'cli' };
    const nodes = [makeNode('send', 'action'), makeNode('process', 'function')];

    const result = combined.validateEdge(edge, nodes);
    expect(result.valid).toBe(false);
    expect(result.errors[0].message).toContain('Cross-grammar connection not allowed');
  });

  it('validates graph with filtered edges per grammar', () => {
    const combined = makeCombined();
    const nodes = [
      makeNode('tap', 'source'),
      makeNode('run', 'function'),
      makeNode('send', 'action'),
    ];
    const edges = [
      { id: 'e1', from: 'tap', to: 'run', properties: {}, scope: null },
      { id: 'e2', from: 'send', to: 'tap', properties: {}, scope: 'cli' },
    ];

    const result = combined.validateGraph(nodes, edges);
    expect(result.valid).toBe(true);
  });

  it('routes processError to owning grammar', async () => {
    const combined = makeCombined();
    const node = makeNode('tap', 'source');
    const result = await combined.processError(node, new Error('fail'));
    expect(result.action).toBe('stop');
  });

  it('returns empty for unknown type in processNode', async () => {
    const combined = makeCombined();
    const node = makeNode('x', 'unknown');
    const result = await combined.processNode(node, {});
    expect(result.targets).toHaveLength(0);
  });
});
