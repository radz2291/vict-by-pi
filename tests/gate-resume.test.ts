// ============================================================
// GATE + EXECUTE INTEGRATION TEST — Suspension indicator + resume
// ============================================================
//
// Tests the full runtime flow for gate suspension and resume:
// - Execute response includes suspension indicator
// - Resume with condition filters branches
// - Resume payload merges with original

import { describe, it, expect } from 'vitest';
import { boot } from '../src/boot.js';
import { createTestEntry } from './helpers.js';
import { toServable } from '../src/app-instance.js';
import { serve } from '../src/http.js';
import type { HttpInstance } from '../src/types.js';

const GRAMMAR_YAML = `
grammar:
  name: gate-test
  types:
    - name: source
      description: Entry point
      connectsTo: [function, gate, fan]
      properties:
        - name: kind
      processor: source
    - name: function
      description: Transforms data
      connectsTo: [function, sink, gate, join]
      properties:
        - name: handler
      processor: function
    - name: sink
      description: Sink
      connectsTo: []
      properties: []
      processor: sink
    - name: gate
      description: Suspends until external event
      connectsTo: [function, sink]
      properties:
        - name: timeout
          type: number
      processor: gate
    - name: fan
      description: Splits across array
      connectsTo: [function, join]
      properties:
        - name: over
        - name: as
      processor: fan
    - name: join
      description: Waits for all inputs
      connectsTo: [function, sink]
      processor: join
  effects: []
`;

let server: HttpInstance | null = null;

function cleanup() {
  if (server) {
    server.close();
    server = null;
  }
}

async function setupGateApp() {
  const blueprintYaml = `
pieces:
  - id: escalate
    type: function
    does: Escalate order
    handler: escalate
  - id: wait-for-agent
    type: gate
    does: Wait for agent response
    timeout: 300
  - id: apply
    type: function
    does: Apply response
    handler: applyResponse
  - id: timeout-fn
    type: function
    does: Handle timeout
    handler: handleTimeout
  - id: fallback
    type: function
    does: Default fallback
    handler: fallback

flows:
  - name: escalation
    does: Escalation flow
    connections:
      - { from: escalate, to: wait-for-agent }
      - { from: wait-for-agent, to: apply, on: responded }
      - { from: wait-for-agent, to: timeout-fn, on: timeout }
      - { from: wait-for-agent, to: fallback }
`;

  const handlers = {
    escalate: async (input: any) => ({ ...input, escalated: true }),
    applyResponse: async (input: any) => ({ ...input, applied: true }),
    handleTimeout: async (input: any) => ({ ...input, timedOut: true }),
    fallback: async (input: any) => ({ ...input, fellBack: true }),
  };

  const entry = createTestEntry({ grammarYaml: GRAMMAR_YAML, blueprintYaml, handlers });
  const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });
  app.setFlow('escalation');
  return app;
}

async function setupFanJoinApp() {
  const blueprintYaml = `
pieces:
  - id: fetch-orders
    type: source
    does: Fetch orders
    kind: tap
  - id: charge-each
    type: fan
    does: Charge each order
    properties:
      over: items
      as: order
  - id: charge-one
    type: function
    does: Charge one order
    handler: chargeOne
  - id: all-done
    type: join
    does: All charges done
  - id: summary
    type: sink
    does: Summary
    format: list

flows:
  - name: charge-flow
    does: Charge all orders
    connections:
      - { from: fetch-orders, to: charge-each }
      - { from: charge-each, to: charge-one }
      - { from: charge-one, to: all-done }
      - { from: all-done, to: summary }
`;

  const handlers = {
    chargeOne: async (input: any) => ({
      ...input,
      charged: true,
      sku: input.order?.sku ?? input.sku,
    }),
  };

  const entry = createTestEntry({ grammarYaml: GRAMMAR_YAML, blueprintYaml, handlers });
  const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });
  app.setFlow('charge-flow');
  return app;
}

// ── Suspension Indicator Tests ──────────────────────────────

describe('Execute response — suspension indicator', () => {
  it('returns suspended: true when flow hits a gate', async () => {
    const app = await setupGateApp();

    const result = await app.execute('escalate', { orderId: '123', severity: 'high' });

    expect(result.success).toBe(true);
    expect(result.suspended).toBe(true);
    expect(result.suspendedAt).toBe('wait-for-agent');
  });

  it('returns suspended: false when flow completes normally', async () => {
    const blueprintYaml = `
pieces:
  - id: input
    type: source
    does: Input
    kind: text
  - id: transform
    type: function
    does: Transform
    handler: identity
  - id: output
    type: sink
    does: Output
    format: list

flows:
  - name: simple
    does: Simple flow
    connections:
      - { from: input, to: transform }
      - { from: transform, to: output }
`;

    const handlers = {
      identity: async (input: any) => ({ ...input, processed: true }),
    };

    const entry = createTestEntry({ grammarYaml: GRAMMAR_YAML, blueprintYaml, handlers });
    const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });
    app.setFlow('simple');

    const result = await app.execute('input', { text: 'hello' });

    expect(result.success).toBe(true);
    expect(result.suspended).toBe(false);
    expect(result.suspendedAt).toBeUndefined();
  });
});

// ── Resume with Condition Tests ─────────────────────────────

describe('Resume with condition', () => {
  it('condition "responded" → only apply fires', async () => {
    const app = await setupGateApp();

    await app.execute('escalate', { orderId: '123' });
    app.clearLogs();

    const result = await app.resumeGate('wait-for-agent', { response: 'approved', agent: 'bob' }, 'responded');

    expect(result.resumed).toBe(true);
    expect(result.branch).toBe('responded');

    // Check events — only apply should have fired
    const processedNodes = result.events
      .filter(e => e.event.type === 'node-processed')
      .map(e => e.event.nodeId);

    expect(processedNodes).toContain('apply');
    expect(processedNodes).not.toContain('timeout-fn');
  });

  it('condition "timeout" → only timeout-fn fires', async () => {
    const app = await setupGateApp();

    await app.execute('escalate', { orderId: '123' });
    app.clearLogs();

    const result = await app.resumeGate('wait-for-agent', { __timedOut: true }, 'timeout');

    expect(result.resumed).toBe(true);
    expect(result.branch).toBe('timeout');

    const processedNodes = result.events
      .filter(e => e.event.type === 'node-processed')
      .map(e => e.event.nodeId);

    expect(processedNodes).not.toContain('apply');
    expect(processedNodes).toContain('timeout-fn');
  });

  it('no condition → all branches fire', async () => {
    const app = await setupGateApp();

    await app.execute('escalate', { orderId: '123' });
    app.clearLogs();

    const result = await app.resumeGate('wait-for-agent', { response: 'approved' });

    expect(result.resumed).toBe(true);

    const processedNodes = result.events
      .filter(e => e.event.type === 'node-processed')
      .map(e => e.event.nodeId);

    expect(processedNodes).toContain('apply');
    expect(processedNodes).toContain('timeout-fn');
    expect(processedNodes).toContain('fallback');
  });
});

// ── Resume Payload Merge Tests ──────────────────────────────

describe('Resume payload merge', () => {
  it('resume payload merges with original', async () => {
    const app = await setupGateApp();

    await app.execute('escalate', { orderId: '123', severity: 'high' });
    app.clearLogs();

    const result = await app.resumeGate('wait-for-agent', { response: 'approved', agent: 'bob' }, 'responded');

    // Find the apply event and check payload has both original and resume data
    const applyEvent = result.events.find(
      e => e.event.type === 'node-processed' && e.event.nodeId === 'apply'
    );

    expect(applyEvent).toBeDefined();
    expect(applyEvent!.event.payload).toEqual({
      orderId: '123',
      severity: 'high',
      escalated: true,  // from escalate handler
      response: 'approved',
      agent: 'bob',
      applied: true,    // from apply handler
    });
  });

  it('resume payload overrides conflicting original fields', async () => {
    const app = await setupGateApp();

    await app.execute('escalate', { status: 'pending', orderId: '456' });
    app.clearLogs();

    const result = await app.resumeGate('wait-for-agent', { status: 'resolved' }, 'responded');

    const applyEvent = result.events.find(
      e => e.event.type === 'node-processed' && e.event.nodeId === 'apply'
    );

    expect(applyEvent!.event.payload.status).toBe('resolved');
    expect(applyEvent!.event.payload.orderId).toBe('456');
    expect(applyEvent!.event.payload.applied).toBe(true);
  });
});

// ── Fan → Join Integration ─────────────────────────────────

describe('Fan → Join integration', () => {
  it('fan splits, join collects, sink receives once', async () => {
    const app = await setupFanJoinApp();

    const result = await app.execute('fetch-orders', {
      items: [
        { sku: 'A', qty: 1 },
        { sku: 'B', qty: 2 },
        { sku: 'C', qty: 3 },
      ],
    });

    expect(result.success).toBe(true);

    // Find how many times summary was processed
    const summaryEvents = result.events.filter(
      e => e.event.type === 'node-processed' && e.event.nodeId === 'summary'
    );

    // Summary should fire exactly once (after join collects all)
    expect(summaryEvents).toHaveLength(1);

    // The merged result should have 3 items
    expect(summaryEvents[0].event.payload.results).toHaveLength(3);
    expect(summaryEvents[0].event.payload.count).toBe(3);
  });
});

// ── Suspension Isolation Tests ─────────────────────────────

// Tests that `suspended: true` only reports gates suspended by THIS execution,
// not gates left suspended by previous executions.
// Regression test for: POST /execute returns suspended: true for executions
// that never hit a gate if a previous execution left a different gate suspended.

describe('Execute suspension isolation', () => {
  it('reports suspended: false for a gateless flow after another flow suspends at a gate', async () => {
    // Two separate flows: one with a gate, one without
    const blueprintYaml = `
pieces:
  - id: source-with-gate
    type: source
    does: Entry that hits a gate
    kind: tap
  - id: gate-a
    type: gate
    does: A gate
  - id: sink-a
    type: sink
    does: Sink after gate
    format: single
  - id: source-no-gate
    type: source
    does: Entry with no gate
    kind: tap
  - id: func-b
    type: function
    does: Simple function
    handler: identity
  - id: sink-b
    type: sink
    does: Sink no gate
    format: list

flows:
  - name: gated
    does: Flow with a gate
    connections:
      - { from: source-with-gate, to: gate-a }
      - { from: gate-a, to: sink-a, on: approved }
  - name: gateless
    does: Flow without a gate
    connections:
      - { from: source-no-gate, to: func-b }
      - { from: func-b, to: sink-b }
`;

    const handlers = {
      identity: async (input: any) => ({ ...input, processed: true }),
    };

    const entry = createTestEntry({ grammarYaml: GRAMMAR_YAML, blueprintYaml, handlers });
    const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });

    // Execute the gated flow → should suspend
    app.setFlow('gated');
    const result1 = await app.execute('source-with-gate', { data: 'test' });
    expect(result1.suspended).toBe(true);
    expect(result1.suspendedAt).toBe('gate-a');

    // Execute the gateless flow → should NOT report suspended
    app.setFlow('gateless');
    const result2 = await app.execute('source-no-gate', { data: 'test' });
    expect(result2.suspended).toBe(false);
    expect(result2.suspendedAt).toBeUndefined();
    expect(result2.success).toBe(true);
  });

  it('reports the correct gate when multiple gates exist', async () => {
    const blueprintYaml = `
pieces:
  - id: source-x
    type: source
    does: Source X
    kind: tap
  - id: gate-x
    type: gate
    does: Gate X
  - id: sink-x
    type: sink
    does: Sink X
    format: single
  - id: source-y
    type: source
    does: Source Y
    kind: tap
  - id: gate-y
    type: gate
    does: Gate Y
  - id: sink-y
    type: sink
    does: Sink Y
    format: single

flows:
  - name: flow-x
    does: Flow X
    connections:
      - { from: source-x, to: gate-x }
      - { from: gate-x, to: sink-x, on: approved }
  - name: flow-y
    does: Flow Y
    connections:
      - { from: source-y, to: gate-y }
      - { from: gate-y, to: sink-y, on: approved }
`;

    const entry = createTestEntry({ grammarYaml: GRAMMAR_YAML, blueprintYaml, handlers: {} });
    const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });

    // Execute flow X → suspends at gate-x
    app.setFlow('flow-x');
    const resultX = await app.execute('source-x', {});
    expect(resultX.suspended).toBe(true);
    expect(resultX.suspendedAt).toBe('gate-x');

    // Execute flow Y → suspends at gate-y (not gate-x)
    app.setFlow('flow-y');
    const resultY = await app.execute('source-y', {});
    expect(resultY.suspended).toBe(true);
    expect(resultY.suspendedAt).toBe('gate-y');
  });

  it('reports suspended: false when no gate exists in the entire graph', async () => {
    const blueprintYaml = `
pieces:
  - id: input
    type: source
    does: Input
    kind: text
  - id: transform
    type: function
    does: Transform
    handler: identity
  - id: output
    type: sink
    does: Output
    format: list

flows:
  - name: simple
    does: Simple flow
    connections:
      - { from: input, to: transform }
      - { from: transform, to: output }
`;

    const handlers = {
      identity: async (input: any) => ({ ...input, processed: true }),
    };

    const entry = createTestEntry({ grammarYaml: GRAMMAR_YAML, blueprintYaml, handlers });
    const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });
    app.setFlow('simple');

    const result = await app.execute('input', { text: 'hello' });
    expect(result.success).toBe(true);
    expect(result.suspended).toBe(false);
    expect(result.suspendedAt).toBeUndefined();
  });

  it('reports suspended: true again after resuming a gate and hitting it again', async () => {
    const app = await setupGateApp();

    // First execution → suspends
    const result1 = await app.execute('escalate', { orderId: '100' });
    expect(result1.suspended).toBe(true);
    expect(result1.suspendedAt).toBe('wait-for-agent');

    // Resume the gate
    await app.resumeGate('wait-for-agent', { response: 'ok' }, 'responded');

    // Second execution → should suspend again (new suspension)
    const result2 = await app.execute('escalate', { orderId: '200' });
    expect(result2.suspended).toBe(true);
    expect(result2.suspendedAt).toBe('wait-for-agent');
  });

  it('reports suspended: false for gateless flow after gate is resumed', async () => {
    // Set up a gated flow that suspends, then resume it, then run a gateless flow
    const blueprintYaml = `
pieces:
  - id: source-gated
    type: source
    does: Entry to gated flow
    kind: tap
  - id: gate-a
    type: gate
    does: A gate
  - id: sink-a
    type: sink
    does: Sink after gate
    format: single
  - id: source-simple
    type: source
    does: Simple entry
    kind: tap
  - id: func-simple
    type: function
    does: Simple function
    handler: identity
  - id: sink-simple
    type: sink
    does: Simple sink
    format: list

flows:
  - name: gated
    does: Flow with a gate
    connections:
      - { from: source-gated, to: gate-a }
      - { from: gate-a, to: sink-a, on: approved }
  - name: simple
    does: Simple flow
    connections:
      - { from: source-simple, to: func-simple }
      - { from: func-simple, to: sink-simple }
`;

    const handlers = {
      identity: async (input: any) => ({ ...input, processed: true }),
    };

    const entry = createTestEntry({ grammarYaml: GRAMMAR_YAML, blueprintYaml, handlers });
    const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });

    // Execute gated flow → suspend
    app.setFlow('gated');
    const result1 = await app.execute('source-gated', { data: 'test' });
    expect(result1.suspended).toBe(true);
    expect(result1.suspendedAt).toBe('gate-a');

    // Resume the gate
    await app.resumeGate('gate-a', { approved: true }, 'approved');

    // Execute simple (gateless) flow → should not report suspended
    app.setFlow('simple');
    const result2 = await app.execute('source-simple', { data: 'test' });
    expect(result2.suspended).toBe(false);
    expect(result2.suspendedAt).toBeUndefined();
  });
});

// ── HTTP Resume with Condition ──────────────────────────────

describe('HTTP /resume/:gateId with condition', () => {
  it('accepts condition field in body', async () => {
    const app = await setupGateApp();
    const servable = toServable(app);
    server = await serve(servable, { port: 0 });

    // Execute to suspend gate
    await fetch(`${server.url}/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nodeId: 'escalate', payload: { orderId: '789' } }),
    });

    // Resume with condition
    const res = await fetch(`${server.url}/resume/wait-for-agent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        payload: { response: 'approved' },
        condition: 'responded',
      }),
    });

    const result = await res.json();

    expect(result.resumed).toBe(true);
    expect(result.branch).toBe('responded');

    const processedNodes = result.events
      .filter((e: any) => e.event.type === 'node-processed')
      .map((e: any) => e.event.nodeId);

    expect(processedNodes).toContain('apply');
    expect(processedNodes).not.toContain('timeout-fn');
  });
});

// ── Resume Error Handling Tests ────────────────────────────

// Tests that gate resume handles downstream errors gracefully
// without crashing the server or leaving unhandled rejections.
// Regression test for: server crash (ECONNRESET) during gate resume.

describe('Resume error handling', () => {
  it('resumeGate does not crash when downstream handler throws', async () => {
    const blueprintYaml = `
pieces:
  - id: source
    type: source
    does: Entry
    kind: tap
  - id: gate
    type: gate
    does: Gate
  - id: bad-handler
    type: function
    does: Handler that throws
    handler: badHandler
  - id: sink
    type: sink
    does: Sink
    format: single

flows:
  - name: default
    does: Main
    connections:
      - { from: source, to: gate }
      - { from: gate, to: bad-handler, on: approved }
      - { from: bad-handler, to: sink }
`;

    const handlers = {
      badHandler: async (input: any) => {
        throw new Error('Handler intentionally failed!');
      },
    };

    const entry = createTestEntry({ grammarYaml: GRAMMAR_YAML, blueprintYaml, handlers });
    const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });

    // Execute → suspend at gate
    const result1 = await app.execute('source', { data: 'test' });
    expect(result1.suspended).toBe(true);

    // Resume — downstream handler will throw, but resumeGate should not crash
    const result2 = await app.resumeGate('gate', { approved: true }, 'approved');
    expect(result2.resumed).toBe(true);
    expect(result2.error).toBeUndefined();
  });

  it('sequential approve then rejected resumes both work', async () => {
    const blueprintYaml = `
pieces:
  - id: source
    type: source
    does: Entry
    kind: tap
  - id: gate
    type: gate
    does: Gate
  - id: approve
    type: function
    does: Approve
    handler: approveHandler
  - id: reject
    type: function
    does: Reject
    handler: rejectHandler
  - id: sink
    type: sink
    does: Sink
    format: single

flows:
  - name: default
    does: Main
    connections:
      - { from: source, to: gate }
      - { from: gate, to: approve, on: approved }
      - { from: gate, to: reject, on: rejected }
      - { from: approve, to: sink }
      - { from: reject, to: sink }
`;

    let approveCalled = false;
    let rejectCalled = false;
    const handlers = {
      approveHandler: async (input: any) => { approveCalled = true; return { ...input, approved: true }; },
      rejectHandler: async (input: any) => { rejectCalled = true; return { ...input, rejected: true }; },
    };

    const entry = createTestEntry({ grammarYaml: GRAMMAR_YAML, blueprintYaml, handlers });
    const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });

    // Execution 1 → suspend → resume approved
    approveCalled = false;
    rejectCalled = false;
    await app.execute('source', { id: 1 });
    const resume1 = await app.resumeGate('gate', { approved: true }, 'approved');
    expect(resume1.resumed).toBe(true);
    expect(resume1.branch).toBe('approved');
    expect(approveCalled).toBe(true);
    expect(rejectCalled).toBe(false);

    // Execution 2 → suspend → resume rejected
    approveCalled = false;
    rejectCalled = false;
    await app.execute('source', { id: 2 });
    const resume2 = await app.resumeGate('gate', { reason: 'denied' }, 'rejected');
    expect(resume2.resumed).toBe(true);
    expect(resume2.branch).toBe('rejected');
    expect(approveCalled).toBe(false);
    expect(rejectCalled).toBe(true);
  });

  it('resumeGate of non-existent gate returns error without crash', async () => {
    const blueprintYaml = `
pieces:
  - id: source
    type: source
    does: Entry
    kind: tap
  - id: func
    type: function
    does: Func
    handler: identity
  - id: sink
    type: sink
    does: Sink
    format: list

flows:
  - name: default
    does: Main
    connections:
      - { from: source, to: func }
      - { from: func, to: sink }
`;

    const handlers = {
      identity: async (input: any) => ({ ...input, processed: true }),
    };

    const entry = createTestEntry({ grammarYaml: GRAMMAR_YAML, blueprintYaml, handlers });
    const app = await boot({ grammar: entry.grammar, parsedBlueprint: entry.parsedBlueprint });

    // Resume a gate that doesn't exist
    const result = await app.resumeGate('nonexistent-gate', {}, 'approved');
    expect(result.resumed).toBe(false);
    expect(result.error).toBeDefined();

    // App should still work
    const exec = await app.execute('source', { data: 'test' });
    expect(exec.success).toBe(true);
    expect(exec.suspended).toBe(false);
  });
});
