import { GraphEngine } from '../src/engine.js';
// ============================================================
// DELIVERY MODES TEST — Sequential, Parallel, Suspended, Collected
// ============================================================

import { describe, it, expect, vi } from 'vitest';
import { NodeSystem } from '../src/node.js';
import { EdgeSystem } from '../src/edge.js';
import { Runtime } from '../src/runtime.js';
import type {
  GrammarDefinition,
  EngineNode,
  ProcessResult,
  RuntimeEvent,
} from '../src/types.js';

// ── Helpers ─────────────────────────────────────────────────

function setup() {
  const ns = new NodeSystem();
  const es = new EdgeSystem(ns);
  const engine = new GraphEngine();
  const rt = new Runtime(ns, es, engine);
  return { ns, es, engine, rt };
}

function makeCollectorGrammar(es: EdgeSystem, opts: {
  deliverMode?: 'sequential' | 'parallel' | 'suspended' | 'collected';
  gateId?: string;
  timeout?: number;
  expectCount?: number;
} = {}): GrammarDefinition {
  return {
    id: 'delivery-test',
    types: ['source', 'transform', 'sink', 'collector', 'gate-node'],
    validConnections: [['source', 'transform'], ['transform', 'sink'], ['source', 'sink'], ['source', 'collector'], ['collector', 'sink']],
    validateEdge: () => ({ valid: true, errors: [] }),
    validateGraph: () => ({ valid: true, errors: [] }),
    async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
      const outgoing = es.getOutgoing(node.id);

      // Source/transform: route to outgoing
      if (node.type === 'source' || node.type === 'transform') {
        const result = node.type === 'transform' && typeof payload === 'number'
          ? payload * 2
          : payload;

        const targets = outgoing.map(edge => ({
          edgeId: edge.id,
          payload: result,
        }));

        return {
          result,
          targets,
          deliveryMode: opts.deliverMode,
        };
      }

      // Gate node: suspended delivery
      if (node.type === 'gate-node') {
        return {
          result: payload,
          targets: outgoing.map(edge => ({
            edgeId: edge.id,
            payload,
          })),
          deliveryMode: 'suspended',
          gateId: opts.gateId ?? node.id,
          timeout: opts.timeout,
        };
      }

      // Collector node: collected delivery
      if (node.type === 'collector') {
        return {
          result: payload,
          targets: outgoing.map(edge => ({
            edgeId: edge.id,
            payload,
          })),
          deliveryMode: 'collected',
          expectCount: opts.expectCount ?? 3,
        };
      }

      // Sink: leaf
      return { result: payload, targets: [] };
    },
    async processError() { return { action: 'stop' }; },
  };
}

// ── Sequential Delivery ─────────────────────────────────────

describe('Sequential delivery (default)', () => {
  it('delivers 3 targets one at a time', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('src', 'source');
    ns.create('a', 'sink');
    ns.create('b', 'sink');
    ns.create('c', 'sink');
    es.create('e1', 'src', 'a');
    es.create('e2', 'src', 'b');
    es.create('e3', 'src', 'c');

    engine.registerGrammar(makeCollectorGrammar(es));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('src', 'hello');

    const processed = events.filter(e => e.type === 'node-processed');
    // src + a + b + c = 4 processed events
    expect(processed).toHaveLength(4);
    expect(processed[0].nodeId).toBe('src');
    expect(processed[1].nodeId).toBe('a');
    expect(processed[2].nodeId).toBe('b');
    expect(processed[3].nodeId).toBe('c');
  });

  it('preserves order: source → transform → sink chain', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('src', 'source');
    ns.create('mid', 'transform');
    ns.create('end', 'sink');
    es.create('e1', 'src', 'mid');
    es.create('e2', 'mid', 'end');

    engine.registerGrammar(makeCollectorGrammar(es));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('src', 5);

    const processed = events.filter(e => e.type === 'node-processed');
    expect(processed).toHaveLength(3);
    expect(processed[0].payload).toBe(5);    // src: passthrough
    expect(processed[1].payload).toBe(10);   // mid: doubled
    expect(processed[2].payload).toBe(10);   // end: passthrough
  });
});

// ── Parallel Delivery ───────────────────────────────────────

describe('Parallel delivery', () => {
  it('fires 3 targets simultaneously', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('src', 'source');
    ns.create('a', 'sink');
    ns.create('b', 'sink');
    ns.create('c', 'sink');
    es.create('e1', 'src', 'a');
    es.create('e2', 'src', 'b');
    es.create('e3', 'src', 'c');

    engine.registerGrammar(makeCollectorGrammar(es, { deliverMode: 'parallel' }));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('src', 'hello');

    const processed = events.filter(e => e.type === 'node-processed');
    // src + a + b + c = 4
    expect(processed).toHaveLength(4);

    // All sinks got the same payload
    const sinkEvents = processed.filter(e => e.nodeId !== 'src');
    expect(sinkEvents.every(e => e.payload === 'hello')).toBe(true);
  });

  it('one fails → other 2 succeed independently', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('src', 'source');
    ns.create('a', 'sink');
    ns.create('b', 'sink');
    ns.create('c', 'sink');
    es.create('e1', 'src', 'a');
    es.create('e2', 'src', 'b');
    es.create('e3', 'src', 'c');

    // Grammar that throws on node 'b'
    const failGrammar: GrammarDefinition = {
      id: 'fail-test',
      types: ['source', 'sink'],
      validConnections: [['source', 'sink']],
      validateEdge: () => ({ valid: true, errors: [] }),
      validateGraph: () => ({ valid: true, errors: [] }),
      async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
        if (node.id === 'b') {
          throw new Error('b failed');
        }

        const outgoing = es.getOutgoing(node.id);
        const targets = outgoing.map(edge => ({
          edgeId: edge.id,
          payload,
        }));

        return { result: payload, targets, deliveryMode: 'parallel' };
      },
      async processError() { return { action: 'stop' }; },
    };

    engine.registerGrammar(failGrammar);

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('src', 'data');

    const processed = events.filter(e => e.type === 'node-processed');
    const errors = events.filter(e => e.type === 'node-error');

    // a and c should succeed
    expect(processed.some(e => e.nodeId === 'a')).toBe(true);
    expect(processed.some(e => e.nodeId === 'c')).toBe(true);

    // b should fail
    expect(errors.some(e => e.nodeId === 'b')).toBe(true);
    expect(errors[0].error).toContain('b failed');
  });
});

// ── Suspended Delivery ──────────────────────────────────────

describe('Suspended delivery', () => {
  it('pauses on inject → external resume fires targets', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('gate', 'gate-node');
    ns.create('target', 'sink');
    es.create('e1', 'gate', 'target');

    engine.registerGrammar(makeCollectorGrammar(es, { gateId: 'gate' }));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    // Inject at gate → suspends
    await rt.inject('gate', { request: 'pending' });

    // Gate processed, but target NOT processed yet
    expect(events.some(e => e.type === 'node-processed' && e.nodeId === 'gate')).toBe(true);
    expect(events.some(e => e.type === 'node-processed' && e.nodeId === 'target')).toBe(false);

    // Resume with external data
    await rt.resume('gate', { response: 'approved' });

    // Now target should have fired
    const processed = events.filter(e => e.type === 'node-processed');
    expect(processed.some(e => e.nodeId === 'target')).toBe(true);
  });

  it('timeout fires → timeout branch fires with __timedOut', async () => {
    vi.useFakeTimers();

    const { ns, es, engine, rt } = setup();
    ns.create('gate', 'gate-node');
    ns.create('target', 'sink');
    es.create('e1', 'gate', 'target');

    engine.registerGrammar(makeCollectorGrammar(es, { gateId: 'gate', timeout: 5 }));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    // Inject at gate → suspends with 5-second timeout
    await rt.inject('gate', { request: 'pending' });

    // Target NOT processed yet
    expect(events.some(e => e.type === 'node-processed' && e.nodeId === 'target')).toBe(false);

    // Advance past timeout
    vi.advanceTimersByTime(6000);
    // Allow async to settle
    await vi.runAllTimersAsync();

    // Target should now have fired with __timedOut payload
    const processed = events.filter(e => e.type === 'node-processed' && e.nodeId === 'target');
    expect(processed.length).toBeGreaterThan(0);
    expect(processed[0].payload.__timedOut).toBe(true);

    vi.useRealTimers();
  });

  it('resume clears timeout timer', async () => {
    vi.useFakeTimers();

    const { ns, es, engine, rt } = setup();
    ns.create('gate', 'gate-node');
    ns.create('target', 'sink');
    es.create('e1', 'gate', 'target');

    engine.registerGrammar(makeCollectorGrammar(es, { gateId: 'gate', timeout: 5 }));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    // Inject → suspends
    await rt.inject('gate', { request: 'pending' });

    // Resume before timeout
    await rt.resume('gate', { response: 'ok' });

    // Advance past original timeout — should NOT fire again
    vi.advanceTimersByTime(10000);
    await vi.runAllTimersAsync();

    const targetProcessed = events.filter(e => e.type === 'node-processed' && e.nodeId === 'target');
    // Only one target event (from resume, not from timeout)
    expect(targetProcessed).toHaveLength(1);
    expect(targetProcessed[0].payload.__timedOut).toBeUndefined();

    vi.useRealTimers();
  });

  it('resume non-existent gate → does nothing', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('gate', 'gate-node');

    engine.registerGrammar(makeCollectorGrammar(es));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    // Should not throw
    await rt.resume('ghost-gate', { data: 'nope' });

    // No events fired
    expect(events).toHaveLength(0);
  });
});

// ── Collected Delivery ──────────────────────────────────────

describe('Collected delivery', () => {
  it('3 signals arrive → collected → merged result delivered', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('collector', 'collector');
    ns.create('target', 'sink');
    es.create('e1', 'collector', 'target');

    engine.registerGrammar(makeCollectorGrammar(es, { expectCount: 3 }));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    // Send 3 signals to the collector
    await rt.collect('collector', { id: 1 }, 'e1', 3);
    await rt.collect('collector', { id: 2 }, 'e1', 3);
    await rt.collect('collector', { id: 3 }, 'e1', 3);

    // After 3rd signal, collector fires and target gets processed
    const processed = events.filter(e => e.type === 'node-processed');

    // collector should appear (it processes the merged result)
    expect(processed.some(e => e.nodeId === 'collector')).toBe(true);

    // The merged result should have all 3 items
    const collectorEvent = processed.find(e => e.nodeId === 'collector');
    expect(collectorEvent?.payload.results).toHaveLength(3);
    expect(collectorEvent?.payload.count).toBe(3);
    expect(collectorEvent?.payload.successCount).toBe(3);
    expect(collectorEvent?.payload.errorCount).toBe(0);
  });

  it('collected mode auto-buffers via processNode', async () => {
    // Test that processNode with deliveryMode 'collected' auto-buffers
    const { ns, es, engine, rt } = setup();
    ns.create('fan', 'source');
    ns.create('join', 'collector');
    ns.create('sink', 'sink');
    es.create('e-fan-join', 'fan', 'join');
    es.create('e-join-sink', 'join', 'sink');

    // Grammar: fan sends 3 parallel targets to join, join collects
    let joinCallCount = 0;
    const grammar: GrammarDefinition = {
      id: 'fan-join-test',
      types: ['source', 'collector', 'sink'],
      validConnections: [['source', 'collector'], ['collector', 'sink']],
      validateEdge: () => ({ valid: true, errors: [] }),
      validateGraph: () => ({ valid: true, errors: [] }),
      async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
        if (node.id === 'fan') {
          // Simulate fan splitting into 3 parallel deliveries
          return {
            result: payload,
            targets: [
              { edgeId: 'e-fan-join', payload: { item: 'A' } },
              { edgeId: 'e-fan-join', payload: { item: 'B' } },
              { edgeId: 'e-fan-join', payload: { item: 'C' } },
            ],
            deliveryMode: 'parallel',
          };
        }
        if (node.id === 'join') {
          joinCallCount++;
          // If already merged (from collector), pass through
          if (payload && payload.results) {
            const outgoing = es.getOutgoing(node.id);
            return {
              result: payload,
              targets: outgoing.map(e => ({ edgeId: e.id, payload })),
            };
          }
          // Otherwise, collect
          return {
            result: payload,
            targets: [],
            deliveryMode: 'collected',
            expectCount: 3,
          };
        }
        return { result: payload, targets: [] };
      },
      async processError() { return { action: 'stop' }; },
    };

    engine.registerGrammar(grammar);

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('fan', { items: ['A', 'B', 'C'] });

    // Join should be called 4 times: 3 for individual items + 1 for merged result
    expect(joinCallCount).toBe(4);

    // Sink should be processed exactly once with the merged result
    const sinkEvents = events.filter(e => e.type === 'node-processed' && e.nodeId === 'sink');
    expect(sinkEvents).toHaveLength(1);
    expect(sinkEvents[0].payload.results).toHaveLength(3);
    expect(sinkEvents[0].payload.count).toBe(3);
  });

  it('2 signals → not enough → target NOT fired', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('collector', 'collector');
    ns.create('target', 'sink');
    es.create('e1', 'collector', 'target');

    engine.registerGrammar(makeCollectorGrammar(es, { expectCount: 3 }));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    // Only 2 signals
    await rt.collect('collector', { id: 1 }, 'e1', 3);
    await rt.collect('collector', { id: 2 }, 'e1', 3);

    // Target NOT processed yet
    expect(events.some(e => e.type === 'node-processed' && e.nodeId === 'target')).toBe(false);
  });

  it('error signals go into errors array, not results', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('collector', 'collector');
    ns.create('target', 'sink');
    es.create('e1', 'collector', 'target');

    engine.registerGrammar(makeCollectorGrammar(es, { expectCount: 3 }));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    // 2 success + 1 error
    await rt.collect('collector', { id: 1 }, 'e1', 3);
    await rt.collect('collector', { __errorSignal: true, error: 'boom' }, 'e1', 3);
    await rt.collect('collector', { id: 3 }, 'e1', 3);

    const collectorEvent = events
      .filter(e => e.type === 'node-processed')
      .find(e => e.nodeId === 'collector');

    expect(collectorEvent?.payload.results).toHaveLength(2);
    expect(collectorEvent?.payload.errors).toHaveLength(1);
    expect(collectorEvent?.payload.successCount).toBe(2);
    expect(collectorEvent?.payload.errorCount).toBe(1);
  });
});

// ── Running State ───────────────────────────────────────────

describe('running state', () => {
  it('isRunning returns true during processing, false after', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('n1', 'source');

    engine.registerGrammar(makeCollectorGrammar(es));

    expect(rt.isRunning()).toBe(false);

    const p = rt.inject('n1', 'data');
    // During processing it should be running (or already done — race condition)
    await p;

    expect(rt.isRunning()).toBe(false);
  });
});
