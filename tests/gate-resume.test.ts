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
