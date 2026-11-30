import { GraphEngine } from '../src/engine.js';
import { describe, it, expect } from 'vitest';
import { NodeSystem } from '../src/node.js';
import { EdgeSystem } from '../src/edge.js';
import { CompositionSystem } from '../src/composition.js';
import { Loader } from '../src/loader.js';
import type { GrammarDefinition, EngineNode, EngineEdge, ValidationResult } from '../src/types.js';

function makePermissiveGrammar(): GrammarDefinition {
  return {
    id: 'permissive',
    types: ['a', 'b', 'c'],
    validConnections: [['a', 'b'], ['a', 'c'], ['b', 'c']],
    validateEdge(): ValidationResult { return { valid: true, errors: [] }; },
    validateGraph(): ValidationResult { return { valid: true, errors: [] }; },
    async processNode(node: EngineNode, payload: any) {
      return { result: payload, targets: [] };
    },
    async processError() { return { action: 'stop' }; },
  };
}

function makeStrictGrammar(): GrammarDefinition {
  return {
    id: 'strict',
    types: ['source', 'transform', 'sink'],
    validConnections: [['source', 'transform'], ['transform', 'transform'], ['transform', 'sink']],
    validateEdge(edge: EngineEdge, nodes: EngineNode[]): ValidationResult {
      const from = nodes.find(n => n.id === edge.from);
      const to = nodes.find(n => n.id === edge.to);
      if (!from || !to) return { valid: true, errors: [] };
      if (from.type === 'sink') {
        return { valid: false, errors: [{ message: 'Sink cannot connect to anything', edgeId: edge.id }] };
      }
      return { valid: true, errors: [] };
    },
    validateGraph(nodes: EngineNode[], edges: EngineEdge[]): ValidationResult {
      const sources = nodes.filter(n => n.type === 'source');
      if (sources.length === 0) {
        return { valid: false, errors: [{ message: 'Graph must have at least one source' }] };
      }
      return { valid: true, errors: [] };
    },
    async processNode(node: EngineNode, payload: any) {
      return { result: payload, targets: [] };
    },
    async processError() { return { action: 'stop' }; },
  };
}

function makeSystems() {
  const ns = new NodeSystem();
  const es = new EdgeSystem(ns);
  const cs = new CompositionSystem(ns);
  const engine = new GraphEngine();
  const loader = new Loader(ns, es, cs, engine);
  return { ns, es, cs, engine, loader };
}

describe('Loader', () => {
  it('loads a simple blueprint', () => {
    const { loader } = makeSystems();
    const result = loader.load({
      grammar: 'permissive',
      nodes: [
        { id: 'a', type: 'source' },
        { id: 'b', type: 'transform' },
      ],
      edges: [
        { from: 'a', to: 'b' },
      ],
    });

    // No grammar registered, so all edges pass validation
    expect(result.success).toBe(true);
    expect(result.nodeCount).toBe(2);
    expect(result.edgeCount).toBe(1);
  });

  it('rejects duplicate node IDs', () => {
    const { loader } = makeSystems();
    const result = loader.load({
      grammar: 'test',
      nodes: [
        { id: 'dup', type: 'a' },
        { id: 'dup', type: 'b' },
      ],
      edges: [],
    });

    expect(result.success).toBe(false);
    expect(result.errors[0].message).toContain('Duplicate node ID: dup');
  });

  it('rejects edges to non-existent nodes', () => {
    const { loader } = makeSystems();
    const result = loader.load({
      grammar: 'test',
      nodes: [{ id: 'a', type: 'source' }],
      edges: [{ from: 'a', to: 'ghost' }],
    });

    expect(result.success).toBe(false);
    expect(result.errors[0].message).toContain('Edge creation failed');
  });

  it('validates edges against grammar', () => {
    const { loader, engine } = makeSystems();
    engine.registerGrammar(makeStrictGrammar());

    const result = loader.load({
      grammar: 'strict',
      nodes: [
        { id: 'sink1', type: 'sink' },
        { id: 't1', type: 'transform' },
      ],
      edges: [{ from: 'sink1', to: 't1' }],
    });

    expect(result.success).toBe(false);
    expect(result.errors[0].message).toContain('Sink cannot connect');
  });

  it('validates full graph against grammar', () => {
    const { loader, engine } = makeSystems();
    engine.registerGrammar(makeStrictGrammar());

    // No source node — graph validation fails
    const result = loader.load({
      grammar: 'strict',
      nodes: [
        { id: 't1', type: 'transform' },
        { id: 's1', type: 'sink' },
      ],
      edges: [{ from: 't1', to: 's1' }],
    });

    expect(result.success).toBe(false);
    expect(result.errors[0].message).toContain('at least one source');
  });

  it('loads blueprint with modules', () => {
    const { loader } = makeSystems();

    const result = loader.loadWithModules(
      {
        grammar: 'test',
        nodes: [{ id: 'a', type: 'source' }],
        edges: [],
      },
      [
        {
          grammar: 'test',
          nodes: [{ id: 'b', type: 'transform' }],
          edges: [],
        },
      ]
    );

    expect(result.success).toBe(true);
    expect(result.nodeCount).toBe(2);
  });

  it('rejects duplicate node IDs across modules', () => {
    const { loader } = makeSystems();

    const result = loader.loadWithModules(
      {
        grammar: 'test',
        nodes: [{ id: 'dup', type: 'a' }],
        edges: [],
      },
      [
        {
          grammar: 'test',
          nodes: [{ id: 'dup', type: 'b' }],
          edges: [],
        },
      ]
    );

    expect(result.success).toBe(false);
    expect(result.errors[0].message).toContain('Duplicate node ID: dup');
  });

  it('clears existing graph before loading', () => {
    const { loader, ns, es } = makeSystems();

    // First load
    loader.load({
      grammar: 'test',
      nodes: [{ id: 'a', type: 'x' }],
      edges: [],
    });
    expect(ns.size).toBe(1);

    // Second load — should replace
    loader.load({
      grammar: 'test',
      nodes: [{ id: 'b', type: 'y' }, { id: 'c', type: 'z' }],
      edges: [{ from: 'b', to: 'c' }],
    });
    expect(ns.size).toBe(2);
    expect(es.size).toBe(1);
    expect(ns.exists('a')).toBe(false);
  });

  it('loads composition (children)', () => {
    const { loader, ns } = makeSystems();
    const result = loader.load({
      grammar: 'test',
      nodes: [
        { id: 'parent', type: 'a', children: ['child'] },
        { id: 'child', type: 'a' },
      ],
      edges: [],
    });

    expect(result.success).toBe(true);
    expect(ns.read('parent')!.children).toEqual(['child']);
    expect(ns.read('child')!.parent).toBe('parent');
  });

  it('handles custom edge IDs', () => {
    const { loader, es } = makeSystems();
    const result = loader.load({
      grammar: 'test',
      nodes: [{ id: 'a', type: 'x' }, { id: 'b', type: 'y' }],
      edges: [{ id: 'my-edge', from: 'a', to: 'b' }],
    });

    expect(result.success).toBe(true);
    expect(es.read('my-edge')).toBeDefined();
  });
});
