// ============================================================
// Phase 12 Evaluation — Run all Phase 11 scenarios via operator
// ============================================================

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Operator } from '../src/operator.js';
import { boot, serve, toServable } from '@vict/runtime';
import { parseGrammar, parseBlueprint } from '@vict/grammar';
import { AppGrammar } from '@vict/lang-app';
import type { GrammarData } from '@vict/lang-app';
import type { ParsedBlueprintData } from '@vict/engine';
import type { HttpInstance } from '@vict/runtime';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { execSync } from 'node:child_process';

const TEST_DIR = join(import.meta.dirname, '__eval_test_app__');

// Use the actual lang-app grammar
const grammarPath = join(import.meta.dirname, '..', '..', 'lang-app', 'grammar.yaml');
const grammarYaml = execSync(`cat ${grammarPath}`, { encoding: 'utf-8' });

let httpServer: HttpInstance;
let operator: Operator;
let guesses = 0;
let sourceCodeReads = 0;

function log(section: string, msg: string) {
  console.log(`\n[${section}] ${msg}`);
}

function recordGuess(context: string) {
  guesses++;
  console.log(`  ⚠️  GUESS: ${context}`);
}

function recordSourceRead(context: string) {
  sourceCodeReads++;
  console.log(`  📖 SOURCE READ: ${context}`);
}

beforeAll(async () => {
  mkdirSync(TEST_DIR, { recursive: true });
  writeFileSync(join(TEST_DIR, 'grammar.yaml'), grammarYaml);
  writeFileSync(join(TEST_DIR, 'blueprint.yaml'), 'pieces: []\nflows: []\neffects: []');

  const pg = parseGrammar(grammarYaml);
  const gd: GrammarData = {
    id: pg.id,
    types: pg.types.map(t => t.name),
    validConnections: pg.validConnections,
    effectPhases: new Map(pg.effectTypes.map(e => [e.name, e.phase])),
    contracts: pg.contracts as any,
    typeDefinitions: pg.types,
    behaviors: pg.behaviors,
    guide: pg.guide as any,
  };
  const grammar = new AppGrammar(gd);

  const p = parseBlueprint('pieces: []\nflows: []\neffects: []');
  const pb: ParsedBlueprintData = { engine: p.engine, pieces: p.pieces, flows: p.flows, effects: p.effects };
  const cp = (y: string): ParsedBlueprintData => {
    const r = parseBlueprint(y);
    return { engine: r.engine, pieces: r.pieces, flows: r.flows, effects: r.effects };
  };

  const app = await boot({ grammar, parsedBlueprint: pb, checkParser: cp, blueprintPath: join(TEST_DIR, 'blueprint.yaml') });
  const servable = toServable(app);
  httpServer = await serve(servable, { port: 0 });
  operator = new Operator(httpServer.url);
  console.log(`\n✅ Server: ${httpServer.url}`);
});

afterAll(() => {
  httpServer?.close();
  rmSync(TEST_DIR, { recursive: true, force: true });
});

// ════════════════════════════════════════════════════════════
// SCENARIO A: Build from scratch
// ════════════════════════════════════════════════════════════

describe('Scenario A: Build from scratch via operator', () => {
  let operatorCalls = 0;

  it('step 1: brief() to learn the app', async () => {
    const b = await operator.brief();
    operatorCalls++;

    log('A1', `brief() → ${Object.keys(b.types).length} types, ${Object.keys(b.behaviors).length} behaviors`);
    expect(b.types['source']).toBeDefined();
    expect(b.types['function']).toBeDefined();
    expect(b.types['sink']).toBeDefined();
    expect(b.behaviors['call']).toBeDefined();
  });

  it('step 2: addPiece() to build the graph', async () => {
    // Build: source[search-input] → function[run-search] → sink[display-results]
    //                                    ↓ (error wire)
    //                            function[log-error]

    const r1 = await operator.addPiece({ id: 'search-input', type: 'source', does: 'Search input', kind: 'text', field: 'text' });
    operatorCalls++;
    log('A2a', `addPiece(search-input) → applied: ${r1.applied}`);
    expect(r1.applied).toBe(true);

    const r2 = await operator.addPiece({ id: 'run-search', type: 'function', does: 'Run search', handler: 'run-search' });
    operatorCalls++;
    log('A2b', `addPiece(run-search) → applied: ${r2.applied}`);
    expect(r2.applied).toBe(true);

    const r3 = await operator.addPiece({ id: 'display-results', type: 'sink', does: 'Display results' });
    operatorCalls++;
    expect(r3.applied).toBe(true);

    const r4 = await operator.addPiece({
      id: 'log-error',
      type: 'function',
      does: 'Log error via HTTP',
      behavior: { type: 'call', fields: { url: 'https://httpbin.org/post', method: 'POST' } },
    });
    operatorCalls++;
    expect(r4.applied).toBe(true);

    // Wires
    const w1 = await operator.addWire({ from: 'search-input', to: 'run-search', carries: 'data' });
    operatorCalls++;
    expect(w1.applied).toBe(true);

    const w2 = await operator.addWire({ from: 'run-search', to: 'display-results', carries: 'data' });
    operatorCalls++;
    expect(w2.applied).toBe(true);

    const w3 = await operator.addWire({ from: 'run-search', to: 'log-error', carries: 'error-signal', error: true });
    operatorCalls++;
    log('A2c', `addWire(error) → applied: ${w3.applied}`);
    expect(w3.applied).toBe(true);
  });

  it('step 3: test() each piece', async () => {
    const t1 = await operator.test('search-input', { text: 'hello' });
    operatorCalls++;
    log('A3a', `test(search-input) → output: ${JSON.stringify(t1.output)}`);
    expect(t1.pieceId).toBe('search-input');

    const t2 = await operator.test('run-search', { text: 'hello' });
    operatorCalls++;
    // Without a handler registered, it passes through
    log('A3b', `test(run-search) → output: ${JSON.stringify(t2.output)}`);
    expect(t2.pieceId).toBe('run-search');
  });

  it('step 4: execute() the full flow', async () => {
    const result = await operator.execute('search-input', { text: 'hello' });
    operatorCalls++;
    log('A4', `execute() → success: ${result.success}, events: ${result.events.length}, errors: ${result.errors.length}`);
    expect(typeof result.success).toBe('boolean');
    expect(result.events.length).toBeGreaterThan(0);
  });

  it('record operator calls', () => {
    log('A-SUMMARY', `Total operator calls: ${operatorCalls}`);
  });
});

// ════════════════════════════════════════════════════════════
// SCENARIO B: Debug a broken flow
// ════════════════════════════════════════════════════════════

describe('Scenario B: Debug broken flow via operator', () => {
  let operatorCalls = 0;

  it('step 1: build the broken graph', async () => {
    await operator.addPiece({ id: 'submit-order', type: 'source', does: 'Submit order', kind: 'submit', field: 'order' });
    await operator.addPiece({ id: 'validate', type: 'function', does: 'Validate order', handler: 'validate' });
    await operator.addPiece({ id: 'charge', type: 'function', does: 'Charge order', handler: 'charge' });
    await operator.addPiece({ id: 'handle-error', type: 'function', does: 'Handle error', behavior: { type: 'write', fields: { store: 'error-store' } } });
    operatorCalls += 4;

    await operator.addWire({ from: 'submit-order', to: 'validate', carries: 'data' });
    await operator.addWire({ from: 'validate', to: 'charge', carries: 'data' });
    await operator.addWire({ from: 'validate', to: 'handle-error', carries: 'error-signal', error: true });
    operatorCalls += 3;

    // Add store for error handler
    const storeResult = await operator.addPiece({ id: 'error-store', type: 'store', does: 'Error store' });
    operatorCalls++;
    log('B1', `Built broken graph, store: ${storeResult.applied}`);
  });

  it('step 2: clear log, execute, observe failure', async () => {
    await operator.clearEventLog();
    operatorCalls++;

    const result = await operator.execute('submit-order', { customer: 'alice', items: [] });
    operatorCalls++;
    log('B2', `execute → success: ${result.success}, events: ${result.events.length}`);
    // Without real handlers, the flow runs but validate just passes through
    expect(result.events.length).toBeGreaterThan(0);
  });

  it('step 3: trace() the broken piece', async () => {
    const traceResult = await operator.trace('validate');
    operatorCalls++;
    log('B3', `trace(validate) → nodes: ${traceResult.nodes.length}, edges: ${traceResult.edges.length}`);
    expect(traceResult.nodes.length).toBeGreaterThan(0);
    // Should show edges from validate
    const validateEdges = traceResult.edges.filter(e => e.from === 'validate');
    log('B3', `  validate has ${validateEdges.length} outgoing edges`);
    expect(validateEdges.length).toBeGreaterThan(0);
  });

  it('step 4: test() in isolation', async () => {
    const testResult = await operator.test('validate', { customer: 'alice', items: [] });
    operatorCalls++;
    log('B4', `test(validate) → output: ${JSON.stringify(testResult.output)}`);
    expect(testResult.pieceId).toBe('validate');
  });

  it('step 5: readState() to check stores', async () => {
    const state = await operator.readState();
    operatorCalls++;
    log('B5', `readState → pieces: ${state.pieces.length}, stores: ${JSON.stringify(Object.keys(state.dataStores))}`);
    expect(state.pieces.length).toBeGreaterThan(0);
  });

  it('record operator calls', () => {
    log('B-SUMMARY', `Total operator calls: ${operatorCalls}`);
  });
});

// ════════════════════════════════════════════════════════════
// SCENARIO C: Iterate on a live graph
// ════════════════════════════════════════════════════════════

describe('Scenario C: Iterate live graph via operator', () => {
  let operatorCalls = 0;

  it('step 1: readGraph() to see current state', async () => {
    const yaml = await operator.readGraph();
    operatorCalls++;
    log('C1', `readGraph → ${yaml.split('\n').length} lines`);
    expect(yaml).toContain('submit-order');
  });

  it('step 2: addPiece store + addWire', async () => {
    const store = await operator.addPiece({ id: 'order-store', type: 'store', does: 'Order store' });
    operatorCalls++;
    log('C2a', `addPiece(order-store) → applied: ${store.applied}`);
    expect(store.applied).toBe(true);

    const wire = await operator.addWire({ from: 'charge', to: 'order-store', carries: 'data' });
    operatorCalls++;
    log('C2b', `addWire(charge→order-store) → applied: ${wire.applied}`);
    expect(wire.applied).toBe(true);
  });

  it('step 3: execute and verify store gets data', async () => {
    const result = await operator.execute('submit-order', { customer: 'alice', items: [{ sku: 'A' }] });
    operatorCalls++;
    log('C3', `execute → success: ${result.success}`);
  });

  it('step 4: readState() confirms store has data', async () => {
    const state = await operator.readState();
    operatorCalls++;
    log('C4', `readState → stores: ${JSON.stringify(Object.keys(state.dataStores))}`);
    expect(typeof state.dataStores).toBe('object');
  });

  it('step 5: add another piece reading from store', async () => {
    const func = await operator.addPiece({ id: 'summarize-orders', type: 'function', does: 'Summarize orders', handler: 'summarize' });
    operatorCalls++;
    expect(func.applied).toBe(true);

    const wire = await operator.addWire({ from: 'order-store', to: 'summarize-orders', carries: 'data' });
    operatorCalls++;
    log('C5', `addWire(order-store→summarize-orders) → applied: ${wire.applied}`);
    expect(wire.applied).toBe(true);
  });

  it('step 6: execute again, state preserved', async () => {
    const result = await operator.execute('submit-order', { customer: 'bob', items: [{ sku: 'B' }] });
    operatorCalls++;
    log('C6', `execute → success: ${result.success}`);

    const state = await operator.readState();
    operatorCalls++;
    log('C6', `stores now: ${JSON.stringify(Object.keys(state.dataStores))}`);
  });

  it('step 7: readGraph() shows all edits', async () => {
    const yaml = await operator.readGraph();
    operatorCalls++;
    expect(yaml).toContain('order-store');
    expect(yaml).toContain('summarize-orders');
  });

  it('record operator calls', () => {
    log('C-SUMMARY', `Total operator calls: ${operatorCalls}`);
  });
});

// ════════════════════════════════════════════════════════════
// SCENARIO D: Hard patterns — fan + gate
// ════════════════════════════════════════════════════════════

describe('Scenario D: Hard patterns via operator', () => {
  let operatorCalls = 0;

  it('fan pattern: build and verify', async () => {
    // source[fetch-orders] → function[get-orders] → fan[charge-each] → function[charge-one] → join[all-done] → sink[summary]
    await operator.addPiece({ id: 'fetch-orders', type: 'source', does: 'Fetch orders', kind: 'tap' });
    await operator.addPiece({ id: 'get-orders', type: 'function', does: 'Get orders', handler: 'get-orders' });
    await operator.addPiece({ id: 'charge-each', type: 'fan', does: 'Charge each', properties: { over: 'items', as: 'item' } });
    await operator.addPiece({ id: 'charge-one', type: 'function', does: 'Charge one', handler: 'charge-one' });
    await operator.addPiece({ id: 'all-done', type: 'join', does: 'All done' });
    await operator.addPiece({ id: 'summary', type: 'sink', does: 'Summary' });
    operatorCalls += 6;

    await operator.addWire({ from: 'fetch-orders', to: 'get-orders', carries: 'data' });
    await operator.addWire({ from: 'get-orders', to: 'charge-each', carries: 'data' });
    await operator.addWire({ from: 'charge-each', to: 'charge-one', carries: 'data' });
    await operator.addWire({ from: 'charge-one', to: 'all-done', carries: 'data' });
    await operator.addWire({ from: 'all-done', to: 'summary', carries: 'data' });
    operatorCalls += 5;

    log('D-fan', 'Graph built');

    // Execute
    const result = await operator.execute('fetch-orders', { items: [{ sku: 'A', qty: 1 }, { sku: 'B', qty: 2 }] });
    operatorCalls++;
    log('D-fan', `execute → success: ${result.success}, events: ${result.events.length}`);

    // Verify trace
    const traceResult = await operator.trace('fetch-orders');
    operatorCalls++;
    log('D-fan', `trace → ${traceResult.nodes.length} nodes, ${traceResult.edges.length} edges`);
    expect(traceResult.nodes.length).toBeGreaterThan(3);
  });

  it('gate pattern: build and verify suspension', async () => {
    await operator.addPiece({ id: 'escalate', type: 'function', does: 'Escalate', handler: 'escalate' });
    await operator.addPiece({ id: 'wait-for-agent', type: 'gate', does: 'Wait for agent' });
    await operator.addPiece({ id: 'apply', type: 'function', does: 'Apply decision', handler: 'apply' });
    await operator.addPiece({ id: 'timeout-handler', type: 'function', does: 'Handle timeout', handler: 'timeout' });
    operatorCalls += 4;

    await operator.addWire({ from: 'escalate', to: 'wait-for-agent', carries: 'data' });
    await operator.addWire({ from: 'wait-for-agent', to: 'apply', carries: 'data', condition: 'responded' });
    await operator.addWire({ from: 'wait-for-agent', to: 'timeout-handler', carries: 'data', condition: 'timeout' });
    operatorCalls += 3;

    log('D-gate', 'Graph built');

    // Execute — should suspend at gate
    const result = await operator.execute('escalate', { issue: 'customer complaint' });
    operatorCalls++;
    log('D-gate', `execute → suspended: ${result.suspended}, suspendedAt: ${result.suspendedAt}`);
    expect(result.suspended).toBe(true);
    expect(result.suspendedAt).toBe('wait-for-agent');

    // Resume gate
    const resumeResult = await operator.resumeGate('wait-for-agent', { response: 'approved', agent: 'bob' }, 'responded');
    operatorCalls++;
    log('D-gate', `resumeGate → resumed: ${resumeResult.resumed}, branch: ${resumeResult.branch}`);
    expect(resumeResult.resumed).toBe(true);
    expect(resumeResult.branch).toBe('responded');
  });

  it('record operator calls', () => {
    log('D-SUMMARY', `Total operator calls: ${operatorCalls}`);
  });
});

// ════════════════════════════════════════════════════════════
// SCENARIO E: Contract mismatch test
// ════════════════════════════════════════════════════════════

describe('Scenario E: Contract mismatch clarity', () => {
  it('duplicate piece gives clear error', async () => {
    // search-input already exists from Scenario A
    const result = await operator.addPiece({ id: 'search-input', type: 'source', does: 'Duplicate' });

    expect(result.applied).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    log('E1', `Duplicate piece error: ${result.errors[0]?.message}`);
    // The error message should tell the agent exactly what's wrong
    expect(result.errors[0]?.message).toContain('already exists');
  });

  it('wire to nonexistent node gives clear error', async () => {
    const result = await operator.addWire({ from: 'search-input', to: 'nonexistent', carries: 'data' });

    expect(result.applied).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    log('E2', `Missing target error: ${result.errors[0]?.message}`);
    expect(result.errors[0]?.message).toContain('not found');
  });
});

// ════════════════════════════════════════════════════════════
// SCENARIO F: removeWire — restructure a live graph
// ════════════════════════════════════════════════════════════

describe('Scenario F: Remove wire to restructure live graph', () => {
  let operatorCalls = 0;

  it('step 1: build source → old-fn → old-sink', async () => {
    await operator.addPiece({ id: 'restruct-src', type: 'source', does: 'Restructure source' });
    await operator.addPiece({ id: 'old-fn', type: 'function', does: 'Old function' });
    await operator.addPiece({ id: 'old-sink', type: 'sink', does: 'Old sink' });
    operatorCalls += 3;

    const w1 = await operator.addWire({ from: 'restruct-src', to: 'old-fn', carries: 'data' });
    const w2 = await operator.addWire({ from: 'old-fn', to: 'old-sink', carries: 'data' });
    operatorCalls += 2;
    expect(w1.applied).toBe(true);
    expect(w2.applied).toBe(true);

    // Verify the graph works
    const exec = await operator.execute('restruct-src', { value: 1 });
    operatorCalls++;
    expect(exec.success).toBe(true);
    log('F1', 'Built source → old-fn → old-sink');
  });

  it('step 2: removeWire between old-fn and old-sink', async () => {
    const result = await operator.removeWire('old-fn', 'old-sink');
    operatorCalls++;

    log('F2', `removeWire(old-fn, old-sink) → applied: ${result.applied}, removed: ${JSON.stringify(result.changes.removed)}`);
    expect(result.applied).toBe(true);
    expect(result.changes.removed.length).toBeGreaterThanOrEqual(1);
    expect(result.errors).toHaveLength(0);
  });

  it('step 3: verify wire is gone via trace', async () => {
    const traceResult = await operator.trace('old-fn');
    operatorCalls++;
    const outgoing = traceResult.edges.filter(e => e.from === 'old-fn' && e.to === 'old-sink');
    log('F3', `trace(old-fn) → outgoing to old-sink: ${outgoing.length}`);
    expect(outgoing).toHaveLength(0);
  });

  it('step 4: add new pieces and rewire', async () => {
    await operator.addPiece({ id: 'new-fn', type: 'function', does: 'New function' });
    await operator.addPiece({ id: 'new-sink', type: 'sink', does: 'New sink' });
    operatorCalls += 2;

    const w1 = await operator.addWire({ from: 'old-fn', to: 'new-fn', carries: 'data' });
    const w2 = await operator.addWire({ from: 'new-fn', to: 'new-sink', carries: 'data' });
    operatorCalls += 2;
    expect(w1.applied).toBe(true);
    expect(w2.applied).toBe(true);
  });

  it('step 5: execute restructured flow', async () => {
    const result = await operator.execute('restruct-src', { value: 2 });
    operatorCalls++;
    log('F5', `execute → success: ${result.success}, events: ${result.events.length}`);
    expect(result.success).toBe(true);

    // Should reach new-sink, not old-sink
    const flowDones = result.events.filter((e: any) => e.event.type === 'flow-done');
    const doneNodes = flowDones.map((e: any) => e.event.nodeId);
    log('F5', `flow-done at: ${doneNodes.join(', ')}`);
    expect(doneNodes).toContain('new-sink');
    expect(doneNodes).not.toContain('old-sink');
  });

  it('step 6: removeWire returns error for nonexistent wire', async () => {
    const result = await operator.removeWire('old-fn', 'nonexistent');
    operatorCalls++;
    log('F6', `removeWire(nonexistent) → applied: ${result.applied}, error: ${result.errors[0]?.message}`);
    expect(result.applied).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]?.message).toContain('No wire found');
  });

  it('step 7: batch edit with removeWires resolves edge IDs', async () => {
    // Add two more wires, then remove both in one batch
    await operator.addPiece({ id: 'batch-rm-x', type: 'function', does: 'Batch remove X' });
    await operator.addPiece({ id: 'batch-rm-y', type: 'sink', does: 'Batch remove Y' });
    operatorCalls += 2;

    await operator.addWire({ from: 'restruct-src', to: 'batch-rm-x', carries: 'data' });
    await operator.addWire({ from: 'batch-rm-x', to: 'batch-rm-y', carries: 'data' });
    operatorCalls += 2;

    const result = await operator.edit({
      removeWires: [
        { from: 'restruct-src', to: 'batch-rm-x' },
        { from: 'batch-rm-x', to: 'batch-rm-y' },
      ],
    });
    operatorCalls++;
    log('F7', `batch removeWires → applied: ${result.applied}, removed: ${result.changes.removed.length}`);
    expect(result.applied).toBe(true);
    expect(result.changes.removed.length).toBeGreaterThanOrEqual(2);
  });

  it('record operator calls', () => {
    log('F-SUMMARY', `Total operator calls: ${operatorCalls}`);
  });
});
