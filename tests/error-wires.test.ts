import { GraphEngine } from '../src/engine.js';
// ============================================================
// ERROR WIRES TEST — Error-signal routing in the engine
// ============================================================
//
// Tests the engine's error-wire routing:
// - Error wire exists → error-signal delivered to handler piece
// - No error wire → flow stops, node-error event emitted
// - Error-signal shape: { pieceId, error, payload, timestamp }
// - Error handler piece processes error-signal normally
// - Parallel: one item fails → error wire gets that item's error
// - Collected: partial failure → merged output has errors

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

/** Grammar where 'failer' node throws, everything else passes through */
function makeErrorGrammar(es: EdgeSystem, failNodes: string[] = []): GrammarDefinition {
  return {
    id: 'error-test',
    types: ['source', 'transform', 'sink', 'error-handler', 'failer'],
    validConnections: [
      ['source', 'transform'],
      ['source', 'sink'],
      ['transform', 'sink'],
      ['source', 'error-handler'],
      ['transform', 'error-handler'],
    ],
    validateEdge: () => ({ valid: true, errors: [] }),
    validateGraph: () => ({ valid: true, errors: [] }),
    async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
      if (failNodes.includes(node.id)) {
        throw new Error(`${node.id} failed`);
      }

      const outgoing = es.getOutgoing(node.id);
      // Filter out error wires for normal delivery
      const normalEdges = outgoing.filter(
        (e) => !(e.properties?.error === true || e.properties?.error === 'true')
      );

      const targets = normalEdges.map(edge => ({
        edgeId: edge.id,
        payload,
      }));

      return { result: payload, targets };
    },
    async processError() { return { action: 'stop' }; },
  };
}

/** Grammar that supports parallel delivery for fan-error tests */
function makeParallelErrorGrammar(es: EdgeSystem, failNodes: string[] = []): GrammarDefinition {
  return {
    id: 'parallel-error-test',
    types: ['source', 'sink', 'failer'],
    validConnections: [['source', 'sink']],
    validateEdge: () => ({ valid: true, errors: [] }),
    validateGraph: () => ({ valid: true, errors: [] }),
    async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
      if (failNodes.includes(node.id)) {
        throw new Error(`${node.id} failed`);
      }

      const outgoing = es.getOutgoing(node.id);
      const normalEdges = outgoing.filter(
        (e) => !(e.properties?.error === true || e.properties?.error === 'true')
      );

      const targets = normalEdges.map(edge => ({
        edgeId: edge.id,
        payload,
      }));

      return {
        result: payload,
        targets,
        deliveryMode: node.type === 'source' ? 'parallel' : undefined,
      };
    },
    async processError() { return { action: 'stop' }; },
  };
}

// ── Sequential Error Wires ──────────────────────────────────

describe('Error wires — sequential delivery', () => {
  it('piece fails, error wire exists → error-signal delivered to error handler', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('worker', 'transform');
    ns.create('handler', 'error-handler');
    es.create('e1', 'worker', 'handler', { error: true });

    engine.registerGrammar(makeErrorGrammar(es, ['worker']));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('worker', { data: 'important' });

    // Worker should error
    const nodeErrors = events.filter(e => e.type === 'node-error');
    expect(nodeErrors).toHaveLength(1);
    expect(nodeErrors[0].nodeId).toBe('worker');

    // Handler should have been processed with error-signal
    const processed = events.filter(e => e.type === 'node-processed');
    expect(processed.some(e => e.nodeId === 'handler')).toBe(true);

    // Error-signal has correct shape
    const handlerEvent = processed.find(e => e.nodeId === 'handler');
    expect(handlerEvent?.payload).toMatchObject({
      pieceId: 'worker',
      error: 'worker failed',
      payload: { data: 'important' },
    });
    expect(handlerEvent?.payload.timestamp).toBeTruthy();
  });

  it('error handler processes error-signal as normal data', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('failer', 'failer');
    ns.create('rescue', 'transform');
    ns.create('final', 'sink');
    es.create('e1', 'failer', 'rescue', { error: true });
    es.create('e2', 'rescue', 'final');

    engine.registerGrammar(makeErrorGrammar(es, ['failer']));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('failer', { request: 'test' });

    // rescue processes the error-signal
    const rescueEvent = events.find(
      e => e.type === 'node-processed' && e.nodeId === 'rescue'
    );
    expect(rescueEvent).toBeTruthy();

    // final also processes (rescue delivered downstream)
    const finalEvent = events.find(
      e => e.type === 'node-processed' && e.nodeId === 'final'
    );
    expect(finalEvent).toBeTruthy();
  });

  it('piece fails, no error wire → flow stops, node-error emitted', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('worker', 'transform');
    ns.create('next', 'sink');
    es.create('e1', 'worker', 'next'); // normal wire, no error wire

    engine.registerGrammar(makeErrorGrammar(es, ['worker']));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('worker', { data: 'important' });

    // Error emitted
    const nodeErrors = events.filter(e => e.type === 'node-error');
    expect(nodeErrors).toHaveLength(1);
    expect(nodeErrors[0].nodeId).toBe('worker');
    expect(nodeErrors[0].error).toContain('worker failed');

    // next node NOT processed
    expect(events.some(e => e.type === 'node-processed' && e.nodeId === 'next')).toBe(false);
  });

  it('error-signal has correct shape', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('worker', 'transform');
    ns.create('handler', 'error-handler');
    es.create('e1', 'worker', 'handler', { error: true });

    engine.registerGrammar(makeErrorGrammar(es, ['worker']));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('worker', { orderId: 42 });

    const handlerEvent = events.find(
      e => e.type === 'node-processed' && e.nodeId === 'handler'
    );

    const signal = handlerEvent?.payload;
    expect(signal.pieceId).toBe('worker');
    expect(signal.error).toBe('worker failed');
    expect(signal.payload).toEqual({ orderId: 42 });
    expect(typeof signal.timestamp).toBe('string');
    // Verify ISO format
    expect(signal.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('both normal and error wires exist → normal wire skipped on failure, error wire fires', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('worker', 'transform');
    ns.create('happy', 'sink');
    ns.create('sad', 'error-handler');
    es.create('e1', 'worker', 'happy');           // normal wire
    es.create('e2', 'worker', 'sad', { error: true }); // error wire

    engine.registerGrammar(makeErrorGrammar(es, ['worker']));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('worker', { data: 'test' });

    // Error handler gets the error-signal
    expect(events.some(e => e.type === 'node-processed' && e.nodeId === 'sad')).toBe(true);

    // Happy path does NOT fire (worker threw before building targets)
    expect(events.some(e => e.type === 'node-processed' && e.nodeId === 'happy')).toBe(false);
  });

  it('success path: no error → error wire does NOT fire', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('worker', 'transform');
    ns.create('happy', 'sink');
    ns.create('sad', 'error-handler');
    es.create('e1', 'worker', 'happy');
    es.create('e2', 'worker', 'sad', { error: true });

    // No fail nodes — worker succeeds
    engine.registerGrammar(makeErrorGrammar(es, []));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('worker', { data: 'test' });

    // Happy path fires
    expect(events.some(e => e.type === 'node-processed' && e.nodeId === 'happy')).toBe(true);

    // Error handler does NOT fire
    expect(events.some(e => e.type === 'node-processed' && e.nodeId === 'sad')).toBe(false);

    // No errors
    expect(events.some(e => e.type === 'node-error')).toBe(false);
  });
});

// ── Parallel Error Wires ────────────────────────────────────

describe('Error wires — parallel delivery', () => {
  it('one item fails → error wire receives that item\'s error, others succeed', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('src', 'source');
    ns.create('a', 'sink');
    ns.create('b', 'failer');
    ns.create('c', 'sink');
    ns.create('err-handler', 'sink');

    es.create('e1', 'src', 'a');
    es.create('e2', 'src', 'b');
    es.create('e3', 'src', 'c');
    // Error wire is on b — the piece that can fail
    es.create('e-err', 'b', 'err-handler', { error: true });

    engine.registerGrammar(makeParallelErrorGrammar(es, ['b']));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('src', { data: 'test' });

    // a and c should succeed
    expect(events.some(e => e.type === 'node-processed' && e.nodeId === 'a')).toBe(true);
    expect(events.some(e => e.type === 'node-processed' && e.nodeId === 'c')).toBe(true);

    // b should error
    expect(events.some(e => e.type === 'node-error' && e.nodeId === 'b')).toBe(true);

    // Error handler should receive error-signal
    const errHandlerEvent = events.find(
      e => e.type === 'node-processed' && e.nodeId === 'err-handler'
    );
    expect(errHandlerEvent).toBeTruthy();
    expect(errHandlerEvent?.payload.pieceId).toBe('b');
  });
});

// ── Gate Timeout (NOT an error) ─────────────────────────────

describe('Error wires — gate timeout is NOT an error', () => {
  it('timeout fires → timeout branch, error wire does NOT fire', async () => {
    vi.useFakeTimers();

    const { ns, es, engine, rt } = setup();
    ns.create('gate', 'source'); // using source as gate for test
    ns.create('target', 'sink');
    es.create('e1', 'gate', 'target');

    // Grammar that returns suspended delivery
    const gateGrammar: GrammarDefinition = {
      id: 'gate-test',
      types: ['source', 'sink'],
      validConnections: [['source', 'sink']],
      validateEdge: () => ({ valid: true, errors: [] }),
      validateGraph: () => ({ valid: true, errors: [] }),
      async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
        if (node.id === 'gate') {
          return {
            result: payload,
            targets: [{ edgeId: 'e1', payload }],
            deliveryMode: 'suspended',
            gateId: 'gate',
            timeout: 5,
          };
        }
        return { result: payload, targets: [] };
      },
      async processError() { return { action: 'stop' }; },
    };

    engine.registerGrammar(gateGrammar);

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('gate', { request: 'pending' });

    // Advance past timeout
    vi.advanceTimersByTime(6000);
    await vi.runAllTimersAsync();

    // Target should get timeout signal
    const targetEvents = events.filter(
      e => e.type === 'node-processed' && e.nodeId === 'target'
    );
    expect(targetEvents.length).toBeGreaterThan(0);
    expect(targetEvents[0].payload.__timedOut).toBe(true);

    // No error events
    expect(events.some(e => e.type === 'node-error')).toBe(false);

    vi.useRealTimers();
  });
});

// ── Multiple Error Wires ────────────────────────────────────

describe('Error wires — multiple error handlers', () => {
  it('two error wires → both receive error-signal', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('worker', 'transform');
    ns.create('handler1', 'error-handler');
    ns.create('handler2', 'error-handler');
    es.create('e1', 'worker', 'handler1', { error: true });
    es.create('e2', 'worker', 'handler2', { error: true });

    engine.registerGrammar(makeErrorGrammar(es, ['worker']));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('worker', { data: 'test' });

    // Both handlers receive error-signal
    expect(events.some(e => e.type === 'node-processed' && e.nodeId === 'handler1')).toBe(true);
    expect(events.some(e => e.type === 'node-processed' && e.nodeId === 'handler2')).toBe(true);

    // Both get the same error-signal shape
    const h1 = events.find(e => e.type === 'node-processed' && e.nodeId === 'handler1');
    const h2 = events.find(e => e.type === 'node-processed' && e.nodeId === 'handler2');
    expect(h1?.payload.pieceId).toBe('worker');
    expect(h2?.payload.pieceId).toBe('worker');
  });
});

// ── Collected Mode with Errors ──────────────────────────────

describe('Error wires — collected mode receives error-signals', () => {
  it('partial failure in collected mode → merged output has errors', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('collector', 'sink');
    ns.create('target', 'sink');
    es.create('e1', 'collector', 'target');

    // Grammar for collected mode
    const collectedGrammar: GrammarDefinition = {
      id: 'collected-error-test',
      types: ['source', 'sink'],
      validConnections: [['source', 'sink']],
      validateEdge: () => ({ valid: true, errors: [] }),
      validateGraph: () => ({ valid: true, errors: [] }),
      async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
        const outgoing = es.getOutgoing(node.id);
        return {
          result: payload,
          targets: outgoing.map(e => ({ edgeId: e.id, payload })),
        };
      },
      async processError() { return { action: 'stop' }; },
    };

    engine.registerGrammar(collectedGrammar);

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    // Send 2 success + 1 error-signal
    await rt.collect('collector', { id: 1 }, 'e1', 3);
    await rt.collect('collector', { __errorSignal: true, pieceId: 'upstream', error: 'boom' }, 'e1', 3);
    await rt.collect('collector', { id: 3 }, 'e1', 3);

    // Collector processes merged result
    const collectorEvent = events.find(
      e => e.type === 'node-processed' && e.nodeId === 'collector'
    );

    expect(collectorEvent?.payload.results).toHaveLength(2);
    expect(collectorEvent?.payload.errors).toHaveLength(1);
    expect(collectorEvent?.payload.errors[0].error).toBe('boom');
  });
});
