import { GraphEngine } from '../src/engine.js';
import { describe, it, expect } from 'vitest';
import { NodeSystem } from '../src/node.js';
import { EdgeSystem } from '../src/edge.js';
import { Runtime } from '../src/runtime.js';
import type { GrammarDefinition, EngineNode, ValidationResult, ProcessResult, RuntimeEvent } from '../src/types.js';

// A grammar that passes data through and fires targets
function makePassthroughGrammar(): GrammarDefinition {
  return {
    id: 'passthrough',
    types: ['source', 'transform', 'sink'],
    validConnections: [['source', 'transform'], ['transform', 'transform'], ['transform', 'sink']],
    validateEdge: () => ({ valid: true, errors: [] }),
    validateGraph: () => ({ valid: true, errors: [] }),
    async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
      // Transform doubles the value
      if (node.type === 'transform') {
        return { result: payload * 2, targets: [] };
      }
      return { result: payload, targets: [] };
    },
    async processError() { return { action: 'stop' }; },
  };
}

// A grammar that knows about edges and routes data through them
function makeRoutingGrammar(edgeSystem: EdgeSystem): GrammarDefinition {
  return {
    id: 'routing',
    types: ['source', 'transform', 'sink'],
    validConnections: [['source', 'transform'], ['transform', 'transform'], ['transform', 'sink']],
    validateEdge: () => ({ valid: true, errors: [] }),
    validateGraph: () => ({ valid: true, errors: [] }),
    async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
      // Get all outgoing edges for this node
      const outgoing = edgeSystem.getOutgoing(node.id);

      // Transform modifies payload
      let result = payload;
      if (node.type === 'transform' && typeof payload === 'number') {
        result = payload * 2;
      }

      // Route to all outgoing edges
      const targets = outgoing.map(edge => ({
        edgeId: edge.id,
        payload: result,
      }));

      return { result, targets };
    },
    async processError() { return { action: 'stop' }; },
  };
}

function setup() {
  const ns = new NodeSystem();
  const es = new EdgeSystem(ns);
  const engine = new GraphEngine();
  const rt = new Runtime(ns, es, engine);
  return { ns, es, engine, rt };
}

describe('Runtime', () => {
  it('injects data at a node and processes it', async () => {
    const { ns, engine, rt } = setup();
    ns.create('n1', 'source');
    engine.registerGrammar(makePassthroughGrammar());

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('n1', 42);

    expect(events).toHaveLength(2); // processed + done
    expect(events[0].type).toBe('node-processed');
    expect(events[0].nodeId).toBe('n1');
    expect(events[0].payload).toBe(42);
    expect(events[1].type).toBe('flow-done');
  });

  it('data flows through a chain of nodes', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('source', 'source');
    ns.create('transform', 'transform');
    ns.create('sink', 'sink');
    es.create('e1', 'source', 'transform');
    es.create('e2', 'transform', 'sink');

    engine.registerGrammar(makeRoutingGrammar(es));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('source', 5);

    // source processed (5) → transform processed (10) → sink processed (10) → done
    const processed = events.filter(e => e.type === 'node-processed');
    expect(processed).toHaveLength(3);
    expect(processed[0].payload).toBe(5);   // source: passthrough
    expect(processed[1].payload).toBe(10);   // transform: doubled
    expect(processed[2].payload).toBe(10);   // sink: passthrough
  });

  it('handles fan-out: one node to multiple targets', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('src', 'source');
    ns.create('a', 'sink');
    ns.create('b', 'sink');
    es.create('e1', 'src', 'a');
    es.create('e2', 'src', 'b');

    engine.registerGrammar(makeRoutingGrammar(es));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('src', 'hello');

    const processed = events.filter(e => e.type === 'node-processed');
    expect(processed).toHaveLength(3); // src + a + b
    expect(processed[1].payload).toBe('hello');
    expect(processed[2].payload).toBe('hello');
  });

  it('emits error when node not found', async () => {
    const { engine, rt } = setup();
    engine.registerGrammar(makePassthroughGrammar());

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('ghost', {});

    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('node-error');
    expect(events[0].error).toContain('Node not found');
  });

  it('emits error when no grammar registered', async () => {
    const { ns, rt } = setup();
    ns.create('n1', 'source');

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('n1', {});

    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('node-error');
    expect(events[0].error).toContain('No grammar registered');
  });

  it('handles processing errors via grammar error handler', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('n1', 'source');

    const errorGrammar: GrammarDefinition = {
      id: 'error-test',
      types: ['source'],
      validConnections: [],
      validateEdge: () => ({ valid: true, errors: [] }),
      validateGraph: () => ({ valid: true, errors: [] }),
      async processNode() { throw new Error('boom'); },
      async processError(node, error) {
        return { action: 'skip' };
      },
    };
    engine.registerGrammar(errorGrammar);

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('n1', {});

    const errors = events.filter(e => e.type === 'node-error');
    expect(errors).toHaveLength(1);
    expect(errors[0].error).toContain('boom');
  });

  it('unsubscribes event listener', async () => {
    const { ns, engine, rt } = setup();
    ns.create('n1', 'source');
    engine.registerGrammar(makePassthroughGrammar());

    const events: RuntimeEvent[] = [];
    const unsub = rt.onEvent(e => events.push(e));
    unsub();

    await rt.inject('n1', 1);
    expect(events).toHaveLength(0);
  });

  it('node with no outgoing edges emits flow-done', async () => {
    const { ns, engine, rt } = setup();
    ns.create('leaf', 'sink');
    engine.registerGrammar(makePassthroughGrammar());

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('leaf', 'end');

    const done = events.filter(e => e.type === 'flow-done');
    expect(done).toHaveLength(1);
    expect(done[0].nodeId).toBe('leaf');
    expect(done[0].payload).toBe('end');
  });
});

// ── Gate Resume Tests ──────────────────────────────────────────

describe('GateResume', () => {
  it('resumes a suspended gate', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('source', 'source');
    ns.create('gate', 'gate');
    ns.create('target', 'function');
    es.create('e1', 'source', 'gate', {}, null);
    es.create('e2', 'gate', 'target', {}, null);

    // Grammar that routes through edges and suspends on 'gate' type
    const gateGrammar: GrammarDefinition = {
      id: 'gate-grammar',
      types: ['source', 'gate', 'function'],
      validConnections: [['source', 'gate'], ['gate', 'function']],
      validateEdge: () => ({ valid: true, errors: [] }),
      validateGraph: () => ({ valid: true, errors: [] }),
      async processNode(node, payload) {
        if (node.type === 'gate') {
          const outgoing = es.getOutgoing(node.id);
          return {
            result: payload,
            targets: outgoing.map(e => ({ edgeId: e.id, payload })),
            deliveryMode: 'suspended',
            gateId: 'gate',
          };
        }
        // Source and function: route through edges
        const outgoing = es.getOutgoing(node.id);
        return {
          result: payload,
          targets: outgoing.map(e => ({ edgeId: e.id, payload })),
        };
      },
      async processError() { return { action: 'stop' }; },
    };

    engine.registerGrammar(gateGrammar);
    engine.load({ grammar: 'gate-grammar', nodes: [], edges: [] });

    // Inject at source — should route to gate and suspend
    await rt.inject('source', { data: 'initial' });

    // Gate should be suspended
    expect(rt.getSuspendedGates()).toContain('gate');

    // Resume the gate
    const resumed = await rt.resume('gate', { response: 'approved' });
    expect(resumed).toBe(true);

    // Gate should no longer be suspended
    expect(rt.getSuspendedGates()).not.toContain('gate');
  });

  it('returns false when resuming non-existent gate', async () => {
    const { engine, rt } = setup();
    engine.registerGrammar(makePassthroughGrammar());

    const resumed = await rt.resume('non-existent', {});
    expect(resumed).toBe(false);
  });

  it('getSuspendedGates lists all suspended gates', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('s1', 'source');
    ns.create('g1', 'gate');
    ns.create('t1', 'function');
    es.create('e1', 's1', 'g1', {}, null);
    es.create('e2', 'g1', 't1', {}, null);

    const gateGrammar: GrammarDefinition = {
      id: 'gate-grammar',
      types: ['source', 'gate', 'function'],
      validConnections: [['source', 'gate'], ['gate', 'function']],
      validateEdge: () => ({ valid: true, errors: [] }),
      validateGraph: () => ({ valid: true, errors: [] }),
      async processNode(node, payload) {
        if (node.type === 'gate') {
          const outgoing = es.getOutgoing(node.id);
          return {
            result: payload,
            targets: outgoing.map(e => ({ edgeId: e.id, payload })),
            deliveryMode: 'suspended',
            gateId: 'g1',
          };
        }
        const outgoing = es.getOutgoing(node.id);
        return {
          result: payload,
          targets: outgoing.map(e => ({ edgeId: e.id, payload })),
        };
      },
      async processError() { return { action: 'stop' }; },
    };

    engine.registerGrammar(gateGrammar);
    engine.load({ grammar: 'gate-grammar', nodes: [], edges: [] });

    await rt.inject('s1', { data: 'test' });

    expect(rt.getSuspendedGates()).toEqual(['g1']);
  });
});
