// ── Route Behavior with Conditional Edges ──────────────────────
//
// Tests that the route behavior correctly delivers data through
// conditional `on` edges. This is the bug reported by field testers:
// route behavior processes correctly (branch name appears in events)
// but downstream pieces on `on` edges never receive data.

import { describe, it, expect } from 'vitest';
import { AppGrammar, StateManager, HandlerRegistry } from '../src/module.js';
import type { GrammarData, AppPiece, AppFlow, AppEffect } from '../src/module.js';
import { GraphEngine } from '@vict/engine';

// ── Helper ──────────────────────────────────────────────────────

type TestPiece = {
  id: string;
  type: string;
  does: string;
  contains?: string[];
  [key: string]: any;
};

function toAppPiece(tp: TestPiece): AppPiece {
  const { id, type, does, contains, bin, ...rest } = tp;
  return { id, type, does, contains: contains || undefined, bin, properties: { ...rest } };
}

function buildEngine(blueprint: {
  pieces: TestPiece[];
  flows: AppFlow[];
  effects?: AppEffect[];
  handlers?: Record<string, (input: any, ctx: any) => Promise<any>>;
}) {
  const pieces = blueprint.pieces.map(toAppPiece);

  const registry = new HandlerRegistry();
  if (blueprint.handlers) {
    for (const [name, handler] of Object.entries(blueprint.handlers)) {
      registry.registerHandler(name, handler);
    }
  }

  const stateManager = new StateManager();

  const defaultPhases: GrammarData = {
    id: 'test-grammar',
    types: ['source', 'function', 'sink', 'store', 'external', 'fan', 'join', 'gate'],
    validConnections: [
      ['source', 'function'],
      ['source', 'fan'],
      ['source', 'gate'],
      ['function', 'function'],
      ['function', 'sink'],
      ['function', 'store'],
      ['function', 'external'],
      ['function', 'fan'],
      ['function', 'gate'],
      ['function', 'join'],
      ['store', 'function'],
      ['external', 'function'],
      ['fan', 'function'],
      ['fan', 'sink'],
      ['fan', 'external'],
      ['fan', 'fan'],
      ['join', 'function'],
      ['join', 'sink'],
      ['join', 'external'],
      ['gate', 'function'],
      ['gate', 'sink'],
      ['gate', 'external'],
    ],
    effectPhases: new Map(),
  };

  const grammar = new AppGrammar(defaultPhases, registry, stateManager);

  for (const piece of pieces) {
    grammar.pieces.set(piece.id, piece);
  }
  for (const flow of blueprint.flows) {
    grammar.flows.set(flow.name, flow);
  }

  const engine = new GraphEngine();
  engine.registerGrammar(grammar);

  const engineBlueprint = {
    grammar: 'ara-app-grammar',
    nodes: pieces.map((p: any) => ({
      id: p.id,
      type: p.type,
      properties: p.properties,
      children: p.contains,
    })),
    edges: blueprint.flows.flatMap((flow: any) =>
      flow.connections.map((conn: any, i: number) => ({
        id: `${flow.name}:${conn.from}->${conn.to}:${i}`,
        from: conn.from,
        to: conn.to,
        properties: { carries: conn.carries, on: conn.on },
        scope: flow.name,
      }))
    ),
  };

  engine.load(engineBlueprint);

  grammar.loadBlueprint(
    { pieces, flows: blueprint.flows, effects: blueprint.effects ?? [] },
    (nodeId: string) => engine.getOutgoing(nodeId)
  );

  return { engine, grammar, stateManager, registry };
}

// ── Tests ──────────────────────────────────────────────────────

describe('Route behavior with conditional edges', () => {
  it('delivers data only to the matching `on` edge (flat behavior)', async () => {
    const { engine, grammar } = buildEngine({
      pieces: [
        { id: 'source', type: 'source', does: 'Start' },
        {
          id: 'router',
          type: 'function',
          does: 'Route by status',
          behavior: 'route',
          field: 'status',
          branches: { approved: 'approved', rejected: 'rejected' },
        },
        { id: 'approved-handler', type: 'sink', does: 'Handle approved' },
        { id: 'rejected-handler', type: 'sink', does: 'Handle rejected' },
      ],
      flows: [{
        name: 'route-test',
        does: 'Route test',
        connections: [
          { from: 'source', to: 'router', carries: 'input' },
          { from: 'router', to: 'approved-handler', carries: 'result', on: 'approved' },
          { from: 'router', to: 'rejected-handler', carries: 'result', on: 'rejected' },
        ],
      }],
    });

    grammar.setExecutionFlow('route-test');

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    await engine.inject('source', { status: 'approved', data: 'test-payload' });

    const processed = events.filter(e => e.type === 'node-processed');

    // Router should process the data
    const routerProcessed = processed.find(e => e.nodeId === 'router');
    expect(routerProcessed).toBeDefined();
    // The result should be the data passthrough (route extracts data from { branch, data })
    expect(routerProcessed.payload).toEqual({ status: 'approved', data: 'test-payload' });

    // Approved handler should receive data
    const approvedProcessed = processed.find(e => e.nodeId === 'approved-handler');
    expect(approvedProcessed).toBeDefined();

    // Rejected handler should NOT receive data
    const rejectedProcessed = processed.find(e => e.nodeId === 'rejected-handler');
    expect(rejectedProcessed).toBeUndefined();
  });

  it('delivers data to the fallback edge when branch matches with underscore default', async () => {
    const { engine, grammar } = buildEngine({
      pieces: [
        { id: 'source', type: 'source', does: 'Start' },
        {
          id: 'router',
          type: 'function',
          does: 'Route by status',
          behavior: 'route',
          field: 'status',
          branches: { approved: 'approved', _: 'default' },
        },
        { id: 'approved-handler', type: 'sink', does: 'Handle approved' },
        { id: 'default-handler', type: 'sink', does: 'Handle default' },
      ],
      flows: [{
        name: 'route-default-test',
        does: 'Route with default',
        connections: [
          { from: 'source', to: 'router', carries: 'input' },
          { from: 'router', to: 'approved-handler', carries: 'result', on: 'approved' },
          { from: 'router', to: 'default-handler', carries: 'result', on: 'default' },
        ],
      }],
    });

    grammar.setExecutionFlow('route-default-test');

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    // Inject with a status value that matches the default branch
    await engine.inject('source', { status: 'unknown', data: 'fallback' });

    const processed = events.filter(e => e.type === 'node-processed');
    const approvedProcessed = processed.find(e => e.nodeId === 'approved-handler');
    const defaultProcessed = processed.find(e => e.nodeId === 'default-handler');

    expect(approvedProcessed).toBeUndefined();
    expect(defaultProcessed).toBeDefined();
  });

  it('delivers data on rejected branch correctly', async () => {
    const { engine, grammar } = buildEngine({
      pieces: [
        { id: 'source', type: 'source', does: 'Start' },
        {
          id: 'router',
          type: 'function',
          does: 'Route by status',
          behavior: 'route',
          field: 'status',
          branches: { approved: 'approved', rejected: 'rejected' },
        },
        { id: 'approved-handler', type: 'sink', does: 'Handle approved' },
        { id: 'rejected-handler', type: 'sink', does: 'Handle rejected' },
      ],
      flows: [{
        name: 'route-reject-test',
        does: 'Route reject test',
        connections: [
          { from: 'source', to: 'router', carries: 'input' },
          { from: 'router', to: 'approved-handler', carries: 'result', on: 'approved' },
          { from: 'router', to: 'rejected-handler', carries: 'result', on: 'rejected' },
        ],
      }],
    });

    grammar.setExecutionFlow('route-reject-test');

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    await engine.inject('source', { status: 'rejected', data: 'denied' });

    const processed = events.filter(e => e.type === 'node-processed');
    const approvedProcessed = processed.find(e => e.nodeId === 'approved-handler');
    const rejectedProcessed = processed.find(e => e.nodeId === 'rejected-handler');

    expect(approvedProcessed).toBeUndefined();
    expect(rejectedProcessed).toBeDefined();
  });

  it('delivers data to unconditional edge when no on-edges match (raw value fallback)', async () => {
    const { engine, grammar } = buildEngine({
      pieces: [
        { id: 'source', type: 'source', does: 'Start' },
        {
          id: 'router',
          type: 'function',
          does: 'Route by category',
          behavior: 'route',
          field: 'category',
          branches: { billing: 'finance' },
        },
        { id: 'finance', type: 'sink', does: 'Finance' },
        { id: 'catch-all', type: 'sink', does: 'Catch all' },
      ],
      flows: [{
        name: 'route-catchall-test',
        does: 'Route with catch-all',
        connections: [
          { from: 'source', to: 'router', carries: 'input' },
          { from: 'router', to: 'finance', carries: 'result', on: 'finance' },
          { from: 'router', to: 'catch-all', carries: 'result' },
        ],
      }],
    });

    grammar.setExecutionFlow('route-catchall-test');

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    // Inject with category that has no branch match — falls back to raw value
    await engine.inject('source', { category: 'technical', data: 'help' });

    const processed = events.filter(e => e.type === 'node-processed');
    const financeProcessed = processed.find(e => e.nodeId === 'finance');
    const catchAllProcessed = processed.find(e => e.nodeId === 'catch-all');

    // 'technical' doesn't match any branch key, so branch = 'technical'
    // The unconditional edge (catch-all) should fire since no `on` matches 'technical'
    expect(financeProcessed).toBeUndefined();
    expect(catchAllProcessed).toBeDefined();
  });

  it('handler returning { branch, data } also routes through on-edges (regression)', async () => {
    const { engine, grammar } = buildEngine({
      pieces: [
        { id: 'source', type: 'source', does: 'Start' },
        { id: 'decide', type: 'function', does: 'Decide', handler: 'decider' },
        { id: 'path-a', type: 'sink', does: 'Path A' },
        { id: 'path-b', type: 'sink', does: 'Path B' },
      ],
      flows: [{
        name: 'handler-branch-test',
        does: 'Handler branch test',
        connections: [
          { from: 'source', to: 'decide', carries: 'value' },
          { from: 'decide', to: 'path-a', carries: 'result', on: 'a' },
          { from: 'decide', to: 'path-b', carries: 'result', on: 'b' },
        ],
      }],
      handlers: {
        decider: async (input: any) => ({ branch: 'a', data: `chosen-a for ${input}` }),
      },
    });

    grammar.setExecutionFlow('handler-branch-test');

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    await engine.inject('source', 'test');

    const processed = events.filter(e => e.type === 'node-processed');
    expect(processed.some(e => e.nodeId === 'path-a')).toBe(true);
    expect(processed.some(e => e.nodeId === 'path-b')).toBe(false);
  });
});