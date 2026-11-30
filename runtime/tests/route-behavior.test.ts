// ── Route Behavior E2E — Full YAML Parse → Boot → Execute Path ──
//
// Tests the complete path from YAML blueprint parsing through
// runtime boot to execution, verifying that route behavior
// correctly delivers data through conditional `on` edges.

import { describe, it, expect } from 'vitest';
import { boot } from '../src/boot.js';
import { createTestEntry } from './helpers.js';

const GRAMMAR_YAML = `
grammar:
  name: test-grammar
  types:
    - name: source
      description: Entry point
      connectsTo: [function]
      processor: source
    - name: function
      description: Transforms payloads
      connectsTo: [function, sink, store, external, fan, gate, join]
      properties:
        - name: handler
          description: Handler function name
        - name: behavior
          description: Built-in behavior type
        - name: field
          description: Input field for behavior
        - name: branches
          description: Branch map for route behavior
      processor: function
    - name: sink
      description: Renders data
      connectsTo: []
      processor: sink
    - name: store
      description: Reactive store
      connectsTo: [function]
      processor: store
    - name: external
      description: External service
      connectsTo: [function]
      processor: external
    - name: fan
      description: Split array
      connectsTo: [function, sink]
      processor: fan
    - name: gate
      description: Suspend until event
      connectsTo: [function, sink]
      processor: gate
    - name: join
      description: Collect fan outputs
      connectsTo: [function, sink]
      processor: join
`;

// ── Test: route via YAML flat behavior ─────────────────────────

describe('Route behavior via YAML bootstrap', () => {
  it('routes payload through on-edge by branch name (flat YAML)', async () => {
    const yaml = `
pieces:
  - id: start
    type: source
    does: Start
  - id: router
    type: function
    does: Route by status
    behavior: route
    field: status
    branches:
      approved: approved
      rejected: rejected
  - id: approved-sink
    type: sink
    does: Approved path
  - id: rejected-sink
    type: sink
    does: Rejected path
flows:
  - name: route-flow
    does: Route test flow
    connections:
      - { from: start, to: router, carries: input }
      - { from: router, to: approved-sink, carries: result, on: approved }
      - { from: router, to: rejected-sink, carries: result, on: rejected }
`;
    const entry = createTestEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: yaml,
    });

    const app = await boot({
      grammar: entry.grammar,
      parsedBlueprint: entry.parsedBlueprint,
      checkParser: entry.checkParser,
    });

    app.setFlow('route-flow');

    const events: any[] = [];
    app.onEvent(e => events.push(e));

    // Inject with status: approved — should route to approved-sink only
    await app.inject('start', { status: 'approved', amount: 100 });

    const processed = events.filter(e => e.type === 'node-processed');

    // Router should process
    const routerEvent = processed.find(e => e.nodeId === 'router');
    expect(routerEvent).toBeDefined();
    expect(routerEvent.payload).toEqual({ status: 'approved', amount: 100 });

    // Approved sink should receive data
    const approvedEvent = processed.find(e => e.nodeId === 'approved-sink');
    expect(approvedEvent).toBeDefined();

    // Rejected sink should NOT receive data
    const rejectedEvent = processed.find(e => e.nodeId === 'rejected-sink');
    expect(rejectedEvent).toBeUndefined();
  });

  it('routes payload to rejected branch', async () => {
    const yaml = `
pieces:
  - id: start
    type: source
    does: Start
  - id: router
    type: function
    does: Route by status
    behavior: route
    field: status
    branches:
      approved: approved
      rejected: rejected
  - id: approved-sink
    type: sink
    does: Approved path
  - id: rejected-sink
    type: sink
    does: Rejected path
flows:
  - name: route-flow
    does: Route test
    connections:
      - { from: start, to: router, carries: input }
      - { from: router, to: approved-sink, carries: result, on: approved }
      - { from: router, to: rejected-sink, carries: result, on: rejected }
`;
    const entry = createTestEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: yaml,
    });

    const app = await boot({
      grammar: entry.grammar,
      parsedBlueprint: entry.parsedBlueprint,
      checkParser: entry.checkParser,
    });

    app.setFlow('route-flow');

    const events: any[] = [];
    app.onEvent(e => events.push(e));

    // Inject with status: rejected
    await app.inject('start', { status: 'rejected', reason: 'bad' });

    const processed = events.filter(e => e.type === 'node-processed');
    const approvedEvent = processed.find(e => e.nodeId === 'approved-sink');
    const rejectedEvent = processed.find(e => e.nodeId === 'rejected-sink');

    expect(approvedEvent).toBeUndefined();
    expect(rejectedEvent).toBeDefined();
  });

  it('routes to default branch with underscore fallback', async () => {
    const yaml = `
pieces:
  - id: start
    type: source
    does: Start
  - id: router
    type: function
    does: Route by category
    behavior: route
    field: category
    branches:
      billing: finance
      _: general
  - id: finance-sink
    type: sink
    does: Finance
  - id: general-sink
    type: sink
    does: General
flows:
  - name: default-flow
    does: Default route test
    connections:
      - { from: start, to: router, carries: input }
      - { from: router, to: finance-sink, carries: result, on: finance }
      - { from: router, to: general-sink, carries: result, on: general }
`;
    const entry = createTestEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: yaml,
    });

    const app = await boot({
      grammar: entry.grammar,
      parsedBlueprint: entry.parsedBlueprint,
      checkParser: entry.checkParser,
    });

    app.setFlow('default-flow');

    const events: any[] = [];
    app.onEvent(e => events.push(e));

    // Inject with unknown category — should fall back to `_` → "general"
    await app.inject('start', { category: 'unknown' });

    const processed = events.filter(e => e.type === 'node-processed');
    const financeEvent = processed.find(e => e.nodeId === 'finance-sink');
    const generalEvent = processed.find(e => e.nodeId === 'general-sink');

    expect(financeEvent).toBeUndefined();
    expect(generalEvent).toBeDefined();
  });

  it('routes to unconditional edge when no on-edge matches', async () => {
    const yaml = `
pieces:
  - id: start
    type: source
    does: Start
  - id: router
    type: function
    does: Route by level
    behavior: route
    field: level
    branches:
      high: urgent
  - id: urgent-sink
    type: sink
    does: Urgent
  - id: fallback-sink
    type: sink
    does: Fallback
flows:
  - name: fallback-flow
    does: Fallback route test
    connections:
      - { from: start, to: router, carries: input }
      - { from: router, to: urgent-sink, carries: result, on: urgent }
      - { from: router, to: fallback-sink, carries: result }
`;
    const entry = createTestEntry({
      grammarYaml: GRAMMAR_YAML,
      blueprintYaml: yaml,
    });

    const app = await boot({
      grammar: entry.grammar,
      parsedBlueprint: entry.parsedBlueprint,
      checkParser: entry.checkParser,
    });

    app.setFlow('fallback-flow');

    const events: any[] = [];
    app.onEvent(e => events.push(e));

    // Inject with medium level — no branch match → raw value "medium"
    // Only unconditional edge fires
    await app.inject('start', { level: 'medium' });

    const processed = events.filter(e => e.type === 'node-processed');
    const urgentEvent = processed.find(e => e.nodeId === 'urgent-sink');
    const fallbackEvent = processed.find(e => e.nodeId === 'fallback-sink');

    expect(urgentEvent).toBeUndefined();
    expect(fallbackEvent).toBeDefined();
  });
});