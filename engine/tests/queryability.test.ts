import { describe, it, expect } from 'vitest';
import { GraphEngine } from '../src/engine.js';
import { NodeSystem } from '../src/node.js';
import { EdgeSystem } from '../src/edge.js';
import { Runtime } from '../src/runtime.js';
import { Loader } from '../src/loader.js';
import { CompositionSystem } from '../src/composition.js';
import type { GrammarDefinition, EngineNode, ProcessResult, RuntimeEvent, LoggedEvent } from '../src/types.js';

// ── Test Grammar ────────────────────────────────────────────

function makeTestGrammar(): GrammarDefinition {
  return {
    id: 'test-grammar',
    types: ['source', 'transform', 'sink'],
    validConnections: [['source', 'transform'], ['transform', 'transform'], ['transform', 'sink']],
    validateEdge: () => ({ valid: true, errors: [] }),
    validateGraph: () => ({ valid: true, errors: [] }),
    async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
      let result = payload;
      if (node.type === 'transform' && typeof payload === 'number') {
        result = payload * 2;
      }
      return { result, targets: [] };
    },
    async processError() { return { action: 'stop' }; },
  };
}

// ── DESCRIBE ─────────────────────────────────────────────────

describe('describe()', () => {
  it('returns { id, types, validConnections } from registered grammar', () => {
    const engine = new GraphEngine();
    engine.registerGrammar(makeTestGrammar());

    const schema = engine.describe();

    expect(schema.id).toBe('test-grammar');
    expect(schema.types).toEqual(['source', 'transform', 'sink']);
    expect(schema.validConnections).toEqual([
      ['source', 'transform'],
      ['transform', 'transform'],
      ['transform', 'sink'],
    ]);
  });

  it('returns { id: "none" } when no grammar registered', () => {
    const engine = new GraphEngine();

    const schema = engine.describe();

    expect(schema.id).toBe('none');
    expect(schema.types).toEqual([]);
    expect(schema.validConnections).toEqual([]);
  });
});

// ── GET EVENT LOG ────────────────────────────────────────────

describe('getEventLog()', () => {
  it('returns empty log after construction', () => {
    const ns = new NodeSystem();
    const es = new EdgeSystem(ns);
    const engine = new GraphEngine();
    const rt = new Runtime(ns, es, engine);

    expect(rt.getEventLog()).toEqual([]);
  });

  it('records node-processed events after inject', async () => {
    const ns = new NodeSystem();
    const es = new EdgeSystem(ns);
    const engine = new GraphEngine();
    const rt = new Runtime(ns, es, engine);

    ns.create('n1', 'source');
    engine.registerGrammar(makeTestGrammar());

    await rt.inject('n1', 42);

    const log = rt.getEventLog();
    expect(log.length).toBeGreaterThanOrEqual(1);
    expect(log.some(e => e.event.type === 'node-processed')).toBe(true);
  });

  it('records node-error events', async () => {
    const ns = new NodeSystem();
    const es = new EdgeSystem(ns);
    const engine = new GraphEngine();
    const rt = new Runtime(ns, es, engine);

    engine.registerGrammar(makeTestGrammar());

    await rt.inject('ghost', {});

    const log = rt.getEventLog();
    expect(log.some(e => e.event.type === 'node-error')).toBe(true);
  });

  it('records flow-done events', async () => {
    const ns = new NodeSystem();
    const es = new EdgeSystem(ns);
    const engine = new GraphEngine();
    const rt = new Runtime(ns, es, engine);

    ns.create('leaf', 'sink');
    engine.registerGrammar(makeTestGrammar());

    await rt.inject('leaf', 'end');

    const log = rt.getEventLog();
    expect(log.some(e => e.event.type === 'flow-done')).toBe(true);
  });

  it('records events in chronological order with timestamps', async () => {
    const ns = new NodeSystem();
    const es = new EdgeSystem(ns);
    const engine = new GraphEngine();
    const rt = new Runtime(ns, es, engine);

    ns.create('n1', 'source');
    engine.registerGrammar(makeTestGrammar());

    await rt.inject('n1', 1);
    await rt.inject('n1', 2);

    const log = rt.getEventLog();
    // Timestamps should be non-decreasing
    for (let i = 1; i < log.length; i++) {
      expect(log[i].t).toBeGreaterThanOrEqual(log[i - 1].t);
    }
  });

  it('caps at 500 events, discarding oldest', async () => {
    const ns = new NodeSystem();
    const es = new EdgeSystem(ns);
    const engine = new GraphEngine();
    const rt = new Runtime(ns, es, engine);

    ns.create('n1', 'source');
    engine.registerGrammar(makeTestGrammar());

    // Inject 510 times — each inject generates at least 1 event
    for (let i = 0; i < 510; i++) {
      await rt.inject('n1', i);
    }

    const log = rt.getEventLog();
    expect(log.length).toBeLessThanOrEqual(500);
  });

  it('returns a copy, not a reference', async () => {
    const ns = new NodeSystem();
    const es = new EdgeSystem(ns);
    const engine = new GraphEngine();
    const rt = new Runtime(ns, es, engine);

    ns.create('n1', 'source');
    engine.registerGrammar(makeTestGrammar());

    await rt.inject('n1', 1);

    const log1 = rt.getEventLog();
    const log2 = rt.getEventLog();
    expect(log1).not.toBe(log2);
    expect(log1).toEqual(log2);
  });
});

// ── CLEAR EVENT LOG ──────────────────────────────────────────

describe('clearEventLog()', () => {
  it('clears the log', async () => {
    const ns = new NodeSystem();
    const es = new EdgeSystem(ns);
    const engine = new GraphEngine();
    const rt = new Runtime(ns, es, engine);

    ns.create('n1', 'source');
    engine.registerGrammar(makeTestGrammar());

    await rt.inject('n1', 1);
    expect(rt.getEventLog().length).toBeGreaterThan(0);

    rt.clearEventLog();
    expect(rt.getEventLog()).toEqual([]);
  });

  it('does not affect onEvent listeners — events still broadcast after clear', async () => {
    const ns = new NodeSystem();
    const es = new EdgeSystem(ns);
    const engine = new GraphEngine();
    const rt = new Runtime(ns, es, engine);

    ns.create('n1', 'source');
    engine.registerGrammar(makeTestGrammar());

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    rt.clearEventLog();
    await rt.inject('n1', 1);

    // Listener should still have received events
    expect(events.length).toBeGreaterThan(0);
  });
});

// ── CHECK ────────────────────────────────────────────────────

describe('check()', () => {
  function makeStrictGrammar(): GrammarDefinition {
    return {
      id: 'strict',
      types: ['source', 'transform', 'sink'],
      validConnections: [['source', 'transform'], ['transform', 'sink']],
      validateEdge(edge: any, nodes: any[]) {
        const from = nodes.find(n => n.id === edge.from);
        const to = nodes.find(n => n.id === edge.to);
        if (!from || !to) return { valid: true, errors: [] };
        if (from.type === 'sink') {
          return { valid: false, errors: [{ message: 'Sink cannot connect to anything' }] };
        }
        return { valid: true, errors: [] };
      },
      validateGraph(nodes: any[]) {
        if (!nodes.some(n => n.type === 'source')) {
          return { valid: false, errors: [{ message: 'Must have at least one source' }] };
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

  it('returns success for a valid blueprint', () => {
    const { loader, engine } = makeSystems();
    engine.registerGrammar(makeStrictGrammar());

    const result = loader.check({
      grammar: 'strict',
      nodes: [
        { id: 's', type: 'source' },
        { id: 't', type: 'transform' },
        { id: 'k', type: 'sink' },
      ],
      edges: [
        { from: 's', to: 't' },
        { from: 't', to: 'k' },
      ],
    });

    expect(result.success).toBe(true);
    expect(result.nodeCount).toBe(3);
    expect(result.edgeCount).toBe(2);
  });

  it('returns failure for invalid connections', () => {
    const { loader, engine } = makeSystems();
    engine.registerGrammar(makeStrictGrammar());

    const result = loader.check({
      grammar: 'strict',
      nodes: [
        { id: 'k', type: 'sink' },
        { id: 't', type: 'transform' },
      ],
      edges: [{ from: 'k', to: 't' }],
    });

    expect(result.success).toBe(false);
    expect(result.errors[0].message).toContain('Sink cannot connect');
  });

  it('returns failure for duplicate node IDs', () => {
    const { loader, engine } = makeSystems();
    engine.registerGrammar(makeStrictGrammar());

    const result = loader.check({
      grammar: 'strict',
      nodes: [
        { id: 'dup', type: 'source' },
        { id: 'dup', type: 'transform' },
      ],
      edges: [],
    });

    expect(result.success).toBe(false);
    expect(result.errors[0].message).toContain('Duplicate node ID: dup');
  });

  it('returns failure for non-existent edge targets', () => {
    const { loader, engine } = makeSystems();
    engine.registerGrammar(makeStrictGrammar());

    const result = loader.check({
      grammar: 'strict',
      nodes: [{ id: 's', type: 'source' }],
      edges: [{ from: 's', to: 'ghost' }],
    });

    expect(result.success).toBe(false);
    expect(result.errors[0].message).toContain('Edge creation failed');
  });

  it('does not modify the loaded graph — nodeCount unchanged before and after', () => {
    const { loader, ns, engine } = makeSystems();
    engine.registerGrammar(makeStrictGrammar());

    // Load a real blueprint
    loader.load({
      grammar: 'strict',
      nodes: [
        { id: 's', type: 'source' },
        { id: 't', type: 'transform' },
      ],
      edges: [{ from: 's', to: 't' }],
    });

    expect(ns.size).toBe(2);

    // Check a different blueprint
    loader.check({
      grammar: 'strict',
      nodes: [
        { id: 'x', type: 'source' },
        { id: 'y', type: 'transform' },
        { id: 'z', type: 'sink' },
      ],
      edges: [{ from: 'x', to: 'y' }, { from: 'y', to: 'z' }],
    });

    // Real graph should be unchanged
    expect(ns.size).toBe(2);
    expect(ns.exists('s')).toBe(true);
    expect(ns.exists('x')).toBe(false);
  });

  it('accepts same blueprints as load()', () => {
    const { loader, engine } = makeSystems();
    engine.registerGrammar(makeStrictGrammar());

    const blueprint = {
      grammar: 'strict',
      nodes: [
        { id: 's', type: 'source' },
        { id: 't', type: 'transform' },
        { id: 'k', type: 'sink' },
      ],
      edges: [
        { from: 's', to: 't' },
        { from: 't', to: 'k' },
      ],
    };

    const checkResult = loader.check(blueprint);
    const loadResult = loader.load(blueprint);

    expect(checkResult.success).toBe(loadResult.success);
    expect(checkResult.nodeCount).toBe(loadResult.nodeCount);
    expect(checkResult.edgeCount).toBe(loadResult.edgeCount);
  });

  it('rejects same blueprints as load()', () => {
    const { loader, engine } = makeSystems();
    engine.registerGrammar(makeStrictGrammar());

    const blueprint = {
      grammar: 'strict',
      nodes: [
        { id: 't', type: 'transform' },
        { id: 'k', type: 'sink' },
      ],
      edges: [{ from: 't', to: 'k' }],
    };

    const checkResult = loader.check(blueprint);

    // Load would also reject this (no source node)
    expect(checkResult.success).toBe(false);
  });
});
