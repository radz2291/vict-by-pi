import { describe, it, expect } from 'vitest';
import { GraphEngine } from '@vict/engine';
import { AppGrammar } from '../src/module.js';
import { HandlerRegistry } from '../src/handler-registry.js';
import { StateManager } from '../src/state.js';
import type { AppPiece, AppFlow, AppEffect, GrammarData } from '../src/module.js';

// ── Helper: convert plain blueprint data to AppPiece format ──
//
// Tests use shorthand { id, type, does, ...fields } and we convert
// to the new AppPiece shape where extra fields go into properties.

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

  // Provide standard effect phases so validation/auth run as pre-effects
  const defaultPhases: GrammarData = {
    id: 'test-grammar',
    types: ['source', 'function', 'sink', 'store', 'external'],
    validConnections: [
      ['source', 'function'],
      ['function', 'function'],
      ['function', 'sink'],
      ['function', 'store'],
      ['store', 'function'],
      ['function', 'external'],
      ['external', 'function'],
    ],
    effectPhases: new Map([
      ['auth', 'pre'],
      ['validation', 'pre'],
      ['loading', 'wrap'],
      ['caching', 'wrap'],
      ['error', 'post'],
      ['logging', 'post'],
    ]),
  };

  const grammar = new AppGrammar(defaultPhases, registry, stateManager);

  // Pre-load pieces into grammar so validation works during engine.load()
  for (const piece of pieces) {
    grammar.pieces.set(piece.id, piece);
  }
  for (const flow of blueprint.flows) {
    grammar.flows.set(flow.name, flow);
  }

  const engine = new GraphEngine();
  engine.registerGrammar(grammar);

  // Convert app blueprint to engine blueprint format
  const engineBlueprint = {
    grammar: 'ara-app-grammar',
    nodes: pieces.map(p => ({
      id: p.id,
      type: p.type,
      properties: p.properties,
      children: p.contains,
    })),
    edges: blueprint.flows.flatMap(flow =>
      flow.connections.map((conn, i) => ({
        id: `${flow.name}:${conn.from}->${conn.to}:${i}`,
        from: conn.from,
        to: conn.to,
        properties: { carries: conn.carries, on: conn.on },
        scope: flow.name,
      }))
    ),
  };

  const loadResult = engine.load(engineBlueprint);

  // Full grammar load (data layer, effects, edge lookup)
  grammar.loadBlueprint(
    {
      pieces,
      flows: blueprint.flows,
      effects: blueprint.effects ?? [],
    },
    (nodeId) => engine.getOutgoing(nodeId)
  );

  return { engine, grammar, stateManager, registry, loadResult };
}

// ── Tests ───────────────────────────────────────────────────

describe('Grammar Integration', () => {
  it('loads a valid blueprint', () => {
    const { loadResult } = buildEngine({
      pieces: [
        { id: 'tap', type: 'source', does: 'User taps button', kind: 'tap' },
        { id: 'process', type: 'function', does: 'Process the tap', handler: 'echo' },
        { id: 'display', type: 'sink', does: 'Show result', format: 'single' },
      ],
      flows: [
        {
          name: 'main',
          does: 'Main flow',
          connections: [
            { from: 'tap', to: 'process', carries: 'tap payload' },
            { from: 'process', to: 'display', carries: 'processed result' },
          ],
        },
      ],
      handlers: { echo: async (input) => input },
    });

    expect(loadResult.success).toBe(true);
    expect(loadResult.nodeCount).toBe(3);
    expect(loadResult.edgeCount).toBe(2);
  });

  it('rejects invalid connection (source → sink)', () => {
    const { loadResult } = buildEngine({
      pieces: [
        { id: 'tap', type: 'source', does: 'Tap' },
        { id: 'display', type: 'sink', does: 'Display' },
      ],
      flows: [
        {
          name: 'bad',
          does: 'Bad flow',
          connections: [{ from: 'tap', to: 'display', carries: 'data' }],
        },
      ],
    });

    expect(loadResult.success).toBe(false);
    expect(loadResult.errors[0].message).toContain('source → sink');
  });

  it('executes a simple flow: input → function → output', async () => {
    const { engine, grammar } = buildEngine({
      pieces: [
        { id: 'tap', type: 'source', does: 'Tap', kind: 'tap' },
        { id: 'double', type: 'function', does: 'Double the value', handler: 'double-it' },
        { id: 'display', type: 'sink', does: 'Show result' },
      ],
      flows: [{
        name: 'double-flow',
        does: 'Double a number',
        connections: [
          { from: 'tap', to: 'double', carries: 'number' },
          { from: 'double', to: 'display', carries: 'doubled number' },
        ],
      }],
      handlers: {
        'double-it': async (input) => {
          const num = typeof input === 'number' ? input : input.value ?? input;
          return typeof num === 'number' ? num * 2 : num;
        },
      },
    });

    grammar.setExecutionFlow('double-flow');

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    await engine.inject('tap', 5);

    const processed = events.filter(e => e.type === 'node-processed');
    expect(processed.length).toBeGreaterThanOrEqual(2);

    const fnEvent = processed.find(e => e.nodeId === 'double');
    expect(fnEvent?.payload).toBe(10);
  });

  it('executes a chain: input → function → function → output', async () => {
    const { engine, grammar } = buildEngine({
      pieces: [
        { id: 'tap', type: 'source', does: 'Tap' },
        { id: 'add1', type: 'function', does: 'Add 1', handler: 'add-one' },
        { id: 'multiply2', type: 'function', does: 'Multiply by 2', handler: 'mul-two' },
        { id: 'display', type: 'sink', does: 'Show result' },
      ],
      flows: [{
        name: 'chain',
        does: 'Chain operations',
        connections: [
          { from: 'tap', to: 'add1', carries: 'number' },
          { from: 'add1', to: 'multiply2', carries: 'number + 1' },
          { from: 'multiply2', to: 'display', carries: 'result' },
        ],
      }],
      handlers: {
        'add-one': async (input) => (typeof input === 'number' ? input : 0) + 1,
        'mul-two': async (input) => (typeof input === 'number' ? input : 0) * 2,
      },
    });

    grammar.setExecutionFlow('chain');

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    await engine.inject('tap', 3);

    const add1Event = events.find(e => e.nodeId === 'add1' && e.type === 'node-processed');
    const mul2Event = events.find(e => e.nodeId === 'multiply2' && e.type === 'node-processed');
    expect(add1Event?.payload).toBe(4);
    expect(mul2Event?.payload).toBe(8);
  });

  it('writes to data store via function', async () => {
    const { engine, grammar, stateManager } = buildEngine({
      pieces: [
        { id: 'tap', type: 'source', does: 'Tap' },
        { id: 'save', type: 'function', does: 'Save data', handler: 'save-data' },
        { id: 'items', type: 'store', does: 'Stored items' },
      ],
      flows: [{
        name: 'save-flow',
        does: 'Save items',
        connections: [
          { from: 'tap', to: 'save', carries: 'item' },
          { from: 'save', to: 'items', carries: 'data to store' },
        ],
      }],
      handlers: {
        'save-data': async (input) => ({ id: '1', value: input }),
      },
    });

    grammar.setExecutionFlow('save-flow');

    const events: any[] = [];
    grammar.onEvent(e => events.push(e));

    await engine.inject('tap', 'hello');

    const stored = stateManager.read('items');
    expect(stored).toHaveLength(1);
    expect(stored[0].id).toBe('1');
    expect(stored[0].value).toBe('hello');

    expect(events.some(e => e.type === 'data-written' && e.pieceId === 'items')).toBe(true);
  });

  it('uses external handler for request/response', async () => {
    const { engine, grammar, registry, loadResult } = buildEngine({
      pieces: [
        { id: 'tap', type: 'source', does: 'Tap' },
        { id: 'fetch', type: 'function', does: 'Call fetch', handler: 'call-api' },
        { id: 'api', type: 'external', does: 'External API', handler: 'api' },
        { id: 'fetch-result', type: 'function', does: 'Format API result', handler: 'format-result' },
        { id: 'show', type: 'sink', does: 'Show API result' },
      ],
      flows: [{
        name: 'api-flow',
        does: 'Call external API',
        connections: [
          { from: 'tap', to: 'fetch', carries: 'request' },
          { from: 'fetch', to: 'api', carries: 'api call' },
          { from: 'api', to: 'fetch-result', carries: 'api response' },
          { from: 'fetch-result', to: 'show', carries: 'formatted result' },
        ],
      }],
      handlers: {
        'call-api': async (input) => ({ query: input }),
        'format-result': async (input) => ({ display: input }),
      },
    });

    registry.registerExternal('api', {
      request: async (op, payload) => ({ result: `got: ${JSON.stringify(payload.query)}` }),
    });

    grammar.setExecutionFlow('api-flow');

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    await engine.inject('tap', 'hello');

    expect(loadResult.success).toBe(true);
    const processed = events.filter(e => e.type === 'node-processed');
    expect(processed.length).toBeGreaterThanOrEqual(2);
  });

  it('composed function runs inner handlers sequentially', async () => {
    const callOrder: string[] = [];

    const { engine, grammar } = buildEngine({
      pieces: [
        { id: 'tap', type: 'source', does: 'Tap' },
        { id: 'composite', type: 'function', does: 'Composed', contains: ['step1', 'step2'] },
        { id: 'step1', type: 'function', does: 'Step 1', handler: 's1' },
        { id: 'step2', type: 'function', does: 'Step 2', handler: 's2' },
        { id: 'display', type: 'sink', does: 'Result' },
      ],
      flows: [{
        name: 'composed-flow',
        does: 'Test composition',
        connections: [
          { from: 'tap', to: 'composite', carries: 'input' },
          { from: 'composite', to: 'display', carries: 'result' },
        ],
      }],
      handlers: {
        's1': async (input) => { callOrder.push('step1'); return input + '-step1'; },
        's2': async (input) => { callOrder.push('step2'); return input + '-step2'; },
      },
    });

    grammar.setExecutionFlow('composed-flow');

    await engine.inject('tap', 'start');

    expect(callOrder).toEqual(['step1', 'step2']);
  });

  it('navigation event fires on goesTo', async () => {
    const { engine, grammar } = buildEngine({
      pieces: [
        { id: 'back-btn', type: 'source', does: 'Go back', goesTo: '__back__' },
        { id: 'fn1', type: 'function', does: 'Process', handler: 'echo' },
      ],
      flows: [{
        name: 'nav-flow',
        does: 'Navigation test',
        connections: [
          { from: 'back-btn', to: 'fn1', carries: 'nav' },
        ],
      }],
      handlers: { echo: async (x) => x },
    });

    grammar.setExecutionFlow('nav-flow');

    const navEvents: any[] = [];
    grammar.onEvent(e => {
      if (e.type === 'navigation-request') navEvents.push(e);
    });

    await engine.inject('back-btn', {});

    expect(navEvents).toHaveLength(1);
    expect(navEvents[0].payload.direction).toBe('back');
  });

  // ── PARAMS INTEGRATION ──────────────────────────────────────

  it('resolves piece params and merges into payload', async () => {
    const { engine, grammar } = buildEngine({
      pieces: [
        { id: 'tap', type: 'source', does: 'Tap', params: { source: 'ui' } },
        { id: 'process', type: 'function', does: 'Process', handler: 'check-params' },
        { id: 'display', type: 'sink', does: 'Result' },
      ],
      flows: [{
        name: 'param-flow',
        does: 'Test params',
        connections: [
          { from: 'tap', to: 'process', carries: 'input' },
          { from: 'process', to: 'display', carries: 'result' },
        ],
      }],
      handlers: {
        'check-params': async (input) => ({ receivedSource: input.source, receivedValue: input.value }),
      },
    });

    grammar.setExecutionFlow('param-flow');

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    await engine.inject('tap', { value: 42 });

    const fnEvent = events.find(e => e.nodeId === 'process' && e.type === 'node-processed');
    expect(fnEvent?.payload.receivedSource).toBe('ui');
    expect(fnEvent?.payload.receivedValue).toBe(42);
  });

  it('resolves {{data}} references in params from live stores', async () => {
    const { engine, grammar, stateManager } = buildEngine({
      pieces: [
        { id: 'session', type: 'store', does: 'Session', structure: 'user session' },
        { id: 'tap', type: 'source', does: 'Tap' },
        { id: 'process', type: 'function', does: 'Process', handler: 'check-user', params: { userId: '{{session.userId}}' } },
        { id: 'display', type: 'sink', does: 'Result' },
      ],
      flows: [{
        name: 'dataref-flow',
        does: 'Test data refs',
        connections: [
          { from: 'tap', to: 'process', carries: 'input' },
          { from: 'process', to: 'display', carries: 'result' },
        ],
      }],
      handlers: {
        'check-user': async (input) => ({ userId: input.userId, action: 'done' }),
      },
    });

    stateManager.write('session', { userId: 'user-abc123', role: 'admin' });

    grammar.setExecutionFlow('dataref-flow');

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    await engine.inject('tap', {});

    const fnEvent = events.find(e => e.nodeId === 'process' && e.type === 'node-processed');
    expect(fnEvent?.payload.userId).toBe('user-abc123');
  });

  it('flow config overrides piece params', async () => {
    const { engine, grammar } = buildEngine({
      pieces: [
        { id: 'tap', type: 'source', does: 'Tap' },
        { id: 'process', type: 'function', does: 'Process', handler: 'check-scope', params: { scope: 'default' } },
        { id: 'display', type: 'sink', does: 'Result' },
      ],
      flows: [{
        name: 'override-flow',
        does: 'Test override',
        connections: [
          { from: 'tap', to: 'process', carries: 'input' },
          { from: 'process', to: 'display', carries: 'result' },
        ],
        config: {
          'process': { scope: 'overridden' },
        },
      }],
      handlers: {
        'check-scope': async (input) => ({ scope: input.scope }),
      },
    });

    grammar.setExecutionFlow('override-flow');

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    await engine.inject('tap', {});

    const fnEvent = events.find(e => e.nodeId === 'process' && e.type === 'node-processed');
    expect(fnEvent?.payload.scope).toBe('overridden');
  });

  // ── EFFECTS INTEGRATION ──────────────────────────────────────

  it('validation effect rejects invalid input and stops flow', async () => {
    const { engine, grammar, registry } = buildEngine({
      pieces: [
        { id: 'tap', type: 'source', does: 'Tap' },
        { id: 'validate-and-save', type: 'function', does: 'Validate then save', handler: 'save' },
        { id: 'display', type: 'sink', does: 'Result' },
      ],
      flows: [{
        name: 'validation-flow',
        does: 'Test validation',
        connections: [
          { from: 'tap', to: 'validate-and-save', carries: 'input' },
          { from: 'validate-and-save', to: 'display', carries: 'result' },
        ],
      }],
      effects: [
        { on: 'validate-and-save', type: 'validation', handler: 'not-empty', rule: 'message must not be empty' },
      ],
      handlers: {
        'save': async (input) => ({ saved: true, text: input.text }),
      },
    });

    registry.registerEffectHandler('not-empty', async (input) => {
      if (!input.text || input.text.trim() === '') {
        return { pass: false, error: 'Text is empty' };
      }
      return { pass: true };
    });

    grammar.loadBlueprint(
      { pieces: [...grammar.pieces.values()], flows: [...grammar.flows.values()], effects: [{ on: 'validate-and-save', type: 'validation' as any, handler: 'not-empty', rule: 'not empty' }] },
      (nodeId) => engine.getOutgoing(nodeId)
    );

    grammar.setExecutionFlow('validation-flow');

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    await engine.inject('tap', { text: '' });

    const processed = events.filter(e => e.type === 'node-processed');
    expect(processed.some(e => e.nodeId === 'display')).toBe(false);
    expect(events.some(e => e.type === 'node-error')).toBe(true);
  });

  it('validation effect passes valid input and flow continues', async () => {
    const { engine, grammar, registry } = buildEngine({
      pieces: [
        { id: 'tap', type: 'source', does: 'Tap' },
        { id: 'validate-and-save', type: 'function', does: 'Validate then save', handler: 'save' },
        { id: 'display', type: 'sink', does: 'Result' },
      ],
      flows: [{
        name: 'validation-pass-flow',
        does: 'Test validation pass',
        connections: [
          { from: 'tap', to: 'validate-and-save', carries: 'input' },
          { from: 'validate-and-save', to: 'display', carries: 'result' },
        ],
      }],
      effects: [
        { on: 'validate-and-save', type: 'validation', handler: 'not-empty', rule: 'message must not be empty' },
      ],
      handlers: {
        'save': async (input) => ({ saved: true, text: input.text }),
      },
    });

    registry.registerEffectHandler('not-empty', async (input) => {
      if (!input.text || input.text.trim() === '') return { pass: false, error: 'Text is empty' };
      return { pass: true };
    });

    grammar.loadBlueprint(
      { pieces: [...grammar.pieces.values()], flows: [...grammar.flows.values()], effects: [{ on: 'validate-and-save', type: 'validation' as any, handler: 'not-empty', rule: 'not empty' }] },
      (nodeId) => engine.getOutgoing(nodeId)
    );

    grammar.setExecutionFlow('validation-pass-flow');

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    await engine.inject('tap', { text: 'hello' });

    const processed = events.filter(e => e.type === 'node-processed');
    expect(processed.some(e => e.nodeId === 'display')).toBe(true);
  });

  it('caching effect skips execution on cache hit', async () => {
    let executionCount = 0;

    const { engine, grammar } = buildEngine({
      pieces: [
        { id: 'tap', type: 'source', does: 'Tap' },
        { id: 'expensive', type: 'function', does: 'Expensive op', handler: 'expensive-op' },
        { id: 'display', type: 'sink', does: 'Result' },
      ],
      flows: [{
        name: 'cache-flow',
        does: 'Test caching',
        connections: [
          { from: 'tap', to: 'expensive', carries: 'input' },
          { from: 'expensive', to: 'display', carries: 'result' },
        ],
      }],
      effects: [
        { on: 'expensive', type: 'caching', handler: 'cache', rule: '60' },
      ],
      handlers: {
        'expensive-op': async (input) => { executionCount++; return { computed: true, input }; },
      },
    });

    grammar.loadBlueprint(
      { pieces: [...grammar.pieces.values()], flows: [...grammar.flows.values()], effects: [{ on: 'expensive', type: 'caching' as any, handler: 'cache', rule: '60' }] },
      (nodeId) => engine.getOutgoing(nodeId)
    );

    grammar.setExecutionFlow('cache-flow');

    await engine.inject('tap', 'data-1');
    expect(executionCount).toBe(1);

    await engine.inject('tap', 'data-1');
    expect(executionCount).toBe(1);
  });

  it('function branching filters connections', async () => {
    const { engine, grammar } = buildEngine({
      pieces: [
        { id: 'tap', type: 'source', does: 'Tap' },
        { id: 'decide', type: 'function', does: 'Branch', handler: 'brancher' },
        { id: 'path-a', type: 'sink', does: 'Path A' },
        { id: 'path-b', type: 'sink', does: 'Path B' },
      ],
      flows: [{
        name: 'branch-flow',
        does: 'Branch test',
        connections: [
          { from: 'tap', to: 'decide', carries: 'value' },
          { from: 'decide', to: 'path-a', carries: 'result', on: 'a' },
          { from: 'decide', to: 'path-b', carries: 'result', on: 'b' },
        ],
      }],
      handlers: {
        'brancher': async (input) => ({ branch: 'a', data: `chosen-a for ${input}` }),
      },
    });

    grammar.setExecutionFlow('branch-flow');

    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    await engine.inject('tap', 'test');

    const processed = events.filter(e => e.type === 'node-processed');
    expect(processed.some(e => e.nodeId === 'path-a')).toBe(true);
    expect(processed.some(e => e.nodeId === 'path-b')).toBe(false);
  });
});

// ── LIVE EDIT SYNC TESTS ─────────────────────────────────────

describe('Live Edit Sync (syncPieces)', () => {
  it('adds piece to grammar after live-edit adds a node', () => {
    const { engine, grammar } = buildEngine({
      pieces: [
        { id: 'tap', type: 'source', does: 'Tap' },
        { id: 'process', type: 'function', does: 'Process', handler: 'echo' },
        { id: 'display', type: 'sink', does: 'Result' },
      ],
      flows: [{
        name: 'main',
        does: 'Test sync',
        connections: [
          { from: 'tap', to: 'process', carries: 'data' },
          { from: 'process', to: 'display', carries: 'result' },
        ],
      }],
      handlers: { echo: async (input) => input },
    });

    grammar.setExecutionFlow('main');

    // Before edit: grammar has 3 pieces, not "my-store"
    expect(grammar.pieces.has('my-store')).toBe(false);

    // Add a store node via live edit
    const result = engine.edit({
      add: [
        { id: 'my-store', type: 'store', properties: { does: 'Store data' } },
      ],
      remove: [],
    });

    expect(result.applied).toBe(true);

    // Sync grammar pieces
    grammar.syncPieces(engine.getAllNodes(), result.changes.added, result.changes.removed);

    // Now grammar should have the new piece
    expect(grammar.pieces.has('my-store')).toBe(true);
    expect(grammar.pieces.get('my-store')!.type).toBe('store');
  });

  it('removes piece from grammar after live-edit removes a node', () => {
    const { engine, grammar } = buildEngine({
      pieces: [
        { id: 'tap', type: 'source', does: 'Tap' },
        { id: 'process', type: 'function', does: 'Process', handler: 'echo' },
        { id: 'display', type: 'sink', does: 'Result' },
      ],
      flows: [{
        name: 'main',
        does: 'Test removal',
        connections: [
          { from: 'tap', to: 'process', carries: 'data' },
          { from: 'process', to: 'display', carries: 'result' },
        ],
      }],
      handlers: { echo: async (input) => input },
    });

    grammar.setExecutionFlow('main');

    expect(grammar.pieces.has('display')).toBe(true);

    // Remove display node via live edit
    const result = engine.edit({
      add: [],
      remove: [
        // Remove the edge first, then the node
        { type: 'edge', id: 'main:process->display:1' },
        { type: 'node', id: 'display' },
      ],
    });

    expect(result.applied).toBe(true);

    // Sync grammar pieces
    grammar.syncPieces(engine.getAllNodes(), result.changes.added, result.changes.removed);

    // Now grammar should NOT have the removed piece
    expect(grammar.pieces.has('display')).toBe(false);
  });

  it('live-added store piece processes data correctly after sync', async () => {
    const { engine, grammar, stateManager } = buildEngine({
      pieces: [
        { id: 'tap', type: 'source', does: 'Tap' },
        { id: 'process', type: 'function', does: 'Process', handler: 'echo' },
      ],
      flows: [{
        name: 'main',
        does: 'Test store sync',
        connections: [
          { from: 'tap', to: 'process', carries: 'data' },
        ],
      }],
      handlers: { echo: async (input) => input },
    });

    grammar.setExecutionFlow('main');

    // Add a store piece + wire via live edit
    const result = engine.edit({
      add: [
        { id: 'my-store', type: 'store', properties: { does: 'Store data' } },
        { id: 'main:process->my-store:1', from: 'process', to: 'my-store', properties: { carries: 'data' }, scope: 'main' },
      ],
      remove: [],
    });

    expect(result.applied).toBe(true);

    // Sync grammar pieces
    grammar.syncPieces(engine.getAllNodes(), result.changes.added, result.changes.removed);

    // Verify the store piece is in grammar
    expect(grammar.pieces.has('my-store')).toBe(true);

    // Inject data — should reach store and write
    const events: any[] = [];
    engine.onEvent(e => events.push(e));

    await engine.inject('tap', { value: 42 });

    // The store should have received and stored the data
    const stored = stateManager.read('my-store');
    expect(stored.length).toBeGreaterThanOrEqual(1);
    expect(stored[0].value).toBe(42);
  });
});
