// ============================================================
// GATE RESUME TEST — Branch filtering + payload forwarding
// ============================================================

import { describe, it, expect, vi } from 'vitest';
import { NodeSystem } from '../src/node.js';
import { EdgeSystem } from '../src/edge.js';
import { Runtime } from '../src/runtime.js';
import { GraphEngine } from '../src/engine.js';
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

function makeGateGrammar(es: EdgeSystem): GrammarDefinition {
  return {
    id: 'gate-test',
    types: ['source', 'gate', 'sink', 'function'],
    validConnections: [['source', 'gate'], ['gate', 'sink'], ['gate', 'function']],
    validateEdge: () => ({ valid: true, errors: [] }),
    validateGraph: () => ({ valid: true, errors: [] }),
    async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
      const outgoing = es.getOutgoing(node.id);

      if (node.type === 'gate') {
        return {
          result: payload,
          targets: outgoing.map(edge => ({
            edgeId: edge.id,
            payload,
          })),
          deliveryMode: 'suspended',
          gateId: node.id,
        };
      }

      // All other types: passthrough
      return {
        result: payload,
        targets: outgoing.map(edge => ({
          edgeId: edge.id,
          payload,
        })),
      };
    },
    async processError() { return { action: 'stop' }; },
  };
}

// ── Branch Filtering ────────────────────────────────────────

describe('Gate resume — branch filtering', () => {
  it('resumes with condition "responded" — only responded branch fires', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('source', 'source');
    ns.create('gate', 'gate');
    ns.create('apply', 'function');
    ns.create('timeout-fn', 'function');
    es.create('e-src', 'source', 'gate');
    es.create('e-responded', 'gate', 'apply', { on: 'responded' });
    es.create('e-timeout', 'gate', 'timeout-fn', { on: 'timeout' });

    engine.registerGrammar(makeGateGrammar(es));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    // Execute → gate suspends
    await rt.inject('source', { orderId: '123' });

    // Clear events to isolate resume behavior
    events.length = 0;

    // Resume with condition "responded"
    const resumed = await rt.resume('gate', { response: 'approved' }, { condition: 'responded' });
    expect(resumed).toBe(true);

    // Only "apply" should have fired, NOT "timeout-fn"
    const processed = events.filter(e => e.type === 'node-processed');
    const applyEvents = processed.filter(e => e.nodeId === 'apply');
    const timeoutEvents = processed.filter(e => e.nodeId === 'timeout-fn');

    expect(applyEvents.length).toBe(1);
    expect(timeoutEvents.length).toBe(0);
  });

  it('resumes with condition "timeout" — only timeout branch fires', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('source', 'source');
    ns.create('gate', 'gate');
    ns.create('apply', 'function');
    ns.create('timeout-fn', 'function');
    es.create('e-src', 'source', 'gate');
    es.create('e-responded', 'gate', 'apply', { on: 'responded' });
    es.create('e-timeout', 'gate', 'timeout-fn', { on: 'timeout' });

    engine.registerGrammar(makeGateGrammar(es));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('source', { orderId: '123' });
    events.length = 0;

    await rt.resume('gate', { __timedOut: true }, { condition: 'timeout' });

    const processed = events.filter(e => e.type === 'node-processed');
    const applyEvents = processed.filter(e => e.nodeId === 'apply');
    const timeoutEvents = processed.filter(e => e.nodeId === 'timeout-fn');

    expect(applyEvents.length).toBe(0);
    expect(timeoutEvents.length).toBe(1);
  });

  it('resumes with no condition — all branches fire (backward compatible)', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('source', 'source');
    ns.create('gate', 'gate');
    ns.create('apply', 'function');
    ns.create('timeout-fn', 'function');
    es.create('e-src', 'source', 'gate');
    es.create('e-responded', 'gate', 'apply', { on: 'responded' });
    es.create('e-timeout', 'gate', 'timeout-fn', { on: 'timeout' });

    engine.registerGrammar(makeGateGrammar(es));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('source', { orderId: '123' });
    events.length = 0;

    // No condition → all branches fire
    await rt.resume('gate', { response: 'approved' });

    const processed = events.filter(e => e.type === 'node-processed');
    const applyEvents = processed.filter(e => e.nodeId === 'apply');
    const timeoutEvents = processed.filter(e => e.nodeId === 'timeout-fn');

    expect(applyEvents.length).toBe(1);
    expect(timeoutEvents.length).toBe(1);
  });

  it('resumes with condition that matches no branch — default branch fires', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('source', 'source');
    ns.create('gate', 'gate');
    ns.create('apply', 'function');
    ns.create('fallback', 'function');
    es.create('e-src', 'source', 'gate');
    es.create('e-responded', 'gate', 'apply', { on: 'responded' });
    es.create('e-default', 'gate', 'fallback'); // no "on" = default

    engine.registerGrammar(makeGateGrammar(es));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('source', { orderId: '123' });
    events.length = 0;

    // Unknown condition → default branch fires
    await rt.resume('gate', { response: 'unknown' }, { condition: 'unknown' });

    const processed = events.filter(e => e.type === 'node-processed');
    const applyEvents = processed.filter(e => e.nodeId === 'apply');
    const fallbackEvents = processed.filter(e => e.nodeId === 'fallback');

    expect(applyEvents.length).toBe(0);
    expect(fallbackEvents.length).toBe(1);
  });
});

// ── Payload Forwarding ──────────────────────────────────────

describe('Gate resume — payload forwarding', () => {
  it('resume payload is merged with original and forwarded', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('source', 'source');
    ns.create('gate', 'gate');
    ns.create('apply', 'function');
    es.create('e-src', 'source', 'gate');
    es.create('e-responded', 'gate', 'apply', { on: 'responded' });

    engine.registerGrammar(makeGateGrammar(es));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    // Execute with original payload
    await rt.inject('source', { orderId: '123', severity: 'high' });
    events.length = 0;

    // Resume with new payload — should merge
    await rt.resume('gate', { response: 'approved', agent: 'bob' }, { condition: 'responded' });

    const processed = events.filter(e => e.type === 'node-processed');
    const applyEvent = processed.find(e => e.nodeId === 'apply');

    // Merged payload: original + resume, resume wins on conflicts
    expect(applyEvent?.payload).toEqual({
      orderId: '123',
      severity: 'high',
      response: 'approved',
      agent: 'bob',
    });
  });

  it('resume payload overrides original fields', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('gate', 'gate');
    ns.create('apply', 'function');
    es.create('e-responded', 'gate', 'apply', { on: 'responded' });

    engine.registerGrammar(makeGateGrammar(es));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    // Inject directly at gate with status: pending
    await rt.inject('gate', { status: 'pending', orderId: '456' });
    events.length = 0;

    // Resume with status: resolved — should override
    await rt.resume('gate', { status: 'resolved' }, { condition: 'responded' });

    const processed = events.filter(e => e.type === 'node-processed');
    const applyEvent = processed.find(e => e.nodeId === 'apply');

    expect(applyEvent?.payload.status).toBe('resolved');
    expect(applyEvent?.payload.orderId).toBe('456');
  });

  it('resume without mergeOriginal — only resume payload forwarded', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('gate', 'gate');
    ns.create('apply', 'function');
    es.create('e-responded', 'gate', 'apply', { on: 'responded' });

    engine.registerGrammar(makeGateGrammar(es));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    await rt.inject('gate', { originalData: 'here' });
    events.length = 0;

    // Resume with mergeOriginal: false
    await rt.resume('gate', { newData: 'only' }, { condition: 'responded', mergeOriginal: false });

    const processed = events.filter(e => e.type === 'node-processed');
    const applyEvent = processed.find(e => e.nodeId === 'apply');

    expect(applyEvent?.payload).toEqual({ newData: 'only' });
  });
});

// ── Resume Error Handling ──────────────────────────────────

// Regression tests for: server crash on gate resume when downstream
// processing throws. The resume itself should succeed and errors
// should appear as node-error events, not as unhandled rejections.

describe('Gate resume — error handling', () => {
  it('resume does not throw when downstream handler throws', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('source', 'source');
    ns.create('gate', 'gate');
    ns.create('bad-handler', 'function');
    es.create('e-src', 'source', 'gate');
    es.create('e-approved', 'gate', 'bad-handler', { on: 'approved' });

    // Grammar that throws when processing "bad-handler"
    const grammar: GrammarDefinition = {
      id: 'error-test',
      types: ['source', 'gate', 'function'],
      validConnections: [['source', 'gate'], ['gate', 'function']],
      validateEdge: () => ({ valid: true, errors: [] }),
      validateGraph: () => ({ valid: true, errors: [] }),
      async processNode(node: EngineNode, payload: any): Promise<ProcessResult> {
        if (node.type === 'gate') {
          const outgoing = es.getOutgoing(node.id);
          return {
            result: payload,
            targets: outgoing.map(edge => ({ edgeId: edge.id, payload })),
            deliveryMode: 'suspended',
            gateId: node.id,
          };
        }
        if (node.id === 'bad-handler') {
          throw new Error('Handler intentionally failed!');
        }
        const outgoing = es.getOutgoing(node.id);
        return {
          result: payload,
          targets: outgoing.map(edge => ({ edgeId: edge.id, payload })),
        };
      },
      async processError() { return { action: 'stop' }; },
    };
    engine.registerGrammar(grammar);

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    // Execute → suspend
    await rt.inject('source', { data: 'test' });
    events.length = 0;

    // Resume — the downstream handler will throw, but resume should NOT throw
    const resumed = await rt.resume('gate', { approved: true }, { condition: 'approved' });
    expect(resumed).toBe(true);

    // The error should be in the events as a node-error
    const errorEvents = events.filter(e => e.type === 'node-error');
    expect(errorEvents.length).toBeGreaterThan(0);
    expect(errorEvents[0].error).toContain('Handler intentionally failed');
  });

  it('resume with rejected condition completes without crash', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('source', 'source');
    ns.create('gate', 'gate');
    ns.create('approve', 'function');
    ns.create('reject', 'function');
    es.create('e-src', 'source', 'gate');
    es.create('e-approved', 'gate', 'approve', { on: 'approved' });
    es.create('e-rejected', 'gate', 'reject', { on: 'rejected' });

    engine.registerGrammar(makeGateGrammar(es));

    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));

    // Execute → suspend
    await rt.inject('source', { data: 'test' });
    events.length = 0;

    // Resume with rejected
    const resumed = await rt.resume('gate', { reason: 'denied' }, { condition: 'rejected' });
    expect(resumed).toBe(true);

    // Only reject should fire, not approve
    const processed = events.filter(e => e.type === 'node-processed');
    const approveEvents = processed.filter(e => e.nodeId === 'approve');
    const rejectEvents = processed.filter(e => e.nodeId === 'reject');

    expect(approveEvents.length).toBe(0);
    expect(rejectEvents.length).toBe(1);
  });

  it('can resume the same gate multiple times across different executions', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('source', 'source');
    ns.create('gate', 'gate');
    ns.create('approve', 'function');
    ns.create('reject', 'function');
    es.create('e-src', 'source', 'gate');
    es.create('e-approved', 'gate', 'approve', { on: 'approved' });
    es.create('e-rejected', 'gate', 'reject', { on: 'rejected' });

    engine.registerGrammar(makeGateGrammar(es));

    // Execution 1 → suspend → resume approved
    await rt.inject('source', { id: 1 });
    const resumed1 = await rt.resume('gate', { approved: true }, { condition: 'approved' });
    expect(resumed1).toBe(true);

    // Execution 2 → suspend → resume rejected
    await rt.inject('source', { id: 2 });
    const resumed2 = await rt.resume('gate', { reason: 'denied' }, { condition: 'rejected' });
    expect(resumed2).toBe(true);

    // Both should work without crashes
  });

  it('resume of non-existent gate returns false without crashing', async () => {
    const { ns, es, engine, rt } = setup();
    ns.create('source', 'source');
    engine.registerGrammar(makeGateGrammar(es));

    // Resume a gate that doesn't exist
    const resumed = await rt.resume('nonexistent-gate', {}, { condition: 'approved' });
    expect(resumed).toBe(false);

    // Runtime should still work
    const events: RuntimeEvent[] = [];
    rt.onEvent(e => events.push(e));
    await rt.inject('source', { data: 'test' });
    expect(events.length).toBeGreaterThan(0);
  });
});
