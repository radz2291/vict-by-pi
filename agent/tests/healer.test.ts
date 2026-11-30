// ============================================================
// HEALER TEST — diagnose + fix broken flows
// ============================================================
//
// Tests the Healer class by mocking the Operator. The healer
// reads symptoms from test/trace/state/event-log and produces
// a diagnosis. It then applies fix actions and verifies recovery.
//
// Key scenarios:
//   - Handler error visible via testResult.error
//   - Handler error HIDDEN by error wire (output is error signal)
//   - Gate stuck via suspendedGates array
//   - Gate stuck via gate-suspended event in event log
//   - Gate condition names from `on` field (not null)
//   - Missing error wire when handler fails
//   - Contract mismatch from test result
//   - Contract mismatch from upstream data shape (handler-error + contract-mismatch)
//   - Dead letter
//   - Store full (any store, any diagnosed piece)
//   - Error wire routes to write-behavior function (not store)
//   - Advisory actions return success: false with note
//   - No rollback — fixes stay even when verification fails
//   - Fix proposals: NEVER add-behavior with default:null

import { describe, it, expect, vi } from 'vitest';
import { Healer } from '../src/healer.js';
import type { Operator } from '../src/operator.js';
import type {
  OperatorTestResult,
  OperatorTraceResult,
  OperatorAppState,
  OperatorEditResult,
  OperatorResumeResult,
} from '../src/types.js';

// ── Mock factory ────────────────────────────────────────────

function createMockOperator(overrides: Partial<Operator> = {}): Operator {
  return {
    brief: vi.fn(),
    readState: vi.fn(),
    readGraph: vi.fn(),
    trace: vi.fn(),
    readEventLog: vi.fn(),
    addPiece: vi.fn(),
    addWire: vi.fn(),
    removePiece: vi.fn(),
    removeWire: vi.fn(),
    edit: vi.fn(),
    test: vi.fn(),
    execute: vi.fn(),
    check: vi.fn(),
    resumeGate: vi.fn(),
    clearEventLog: vi.fn(),
    playbooks: vi.fn(),
    playbook: vi.fn(),
    playbookWithVariant: vi.fn(),
    buildPlan: vi.fn(),
    ...overrides,
  } as unknown as Operator;
}

// ── Default healthy responses ───────────────────────────────

const healthyTest: OperatorTestResult = {
  pieceId: 'test-piece',
  output: { result: 'ok' },
  targets: [],
  contract: { declared: '', valid: true },
  sideEffects: 'internal-only',
  duration: 5,
};

const healthyTrace: OperatorTraceResult = {
  pieceId: 'test-piece',
  nodes: [{ id: 'test-piece', type: 'function', properties: { does: 'Test' } }],
  edges: [
    { id: '__edge_1__', from: 'test-piece', to: 'downstream', carries: 'data', error: false, on: null },
    { id: '__edge_2__', from: 'test-piece', to: 'error-sink', carries: 'error-signal', error: true, on: null },
  ],
};

const healthyState: OperatorAppState = {
  grammar: {},
  pieces: [{ id: 'test-piece', type: 'function', does: 'Test' }],
  flows: [],
  dataStores: {},
  eventLog: [],
  errors: [],
  suspendedGates: [],
};

const okEditResult: OperatorEditResult = {
  applied: true,
  changes: { added: [], removed: [] },
  errors: [],
  warnings: [],
  state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true },
};

// ── Diagnosis tests ─────────────────────────────────────────

describe('Healer.diagnose', () => {
  it('returns low-confidence diagnosis for a healthy piece', async () => {
    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(healthyTest),
      trace: vi.fn().mockResolvedValue(healthyTrace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('test-piece');

    expect(diagnosis.pieceId).toBe('test-piece');
    expect(diagnosis.symptoms).toEqual([]);
    expect(diagnosis.rootCause).toBe('no-issue-detected');
    expect(diagnosis.confidence).toBe('low');
    expect(diagnosis.fix.actions).toEqual([]);
  });

  it('detects handler error from testResult.error', async () => {
    const failingTest: OperatorTestResult = {
      pieceId: 'broken-fn',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 2,
      error: 'Handler "bad-handler" threw: Cannot read property "x" of undefined',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'broken-fn',
      nodes: [{ id: 'broken-fn', type: 'function', properties: { does: 'Broken', handler: 'bad-handler' } }],
      edges: [
        { id: '__edge_1__', from: 'broken-fn', to: 'downstream', carries: 'data', error: false, on: null },
        { id: '__edge_2__', from: 'broken-fn', to: 'error-sink', carries: 'error-signal', error: true, on: null },
      ],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(failingTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('broken-fn');

    expect(diagnosis.rootCause).toBe('handler-error');
    expect(diagnosis.symptoms.some(s => s.type === 'handler-error')).toBe(true);
    expect(diagnosis.confidence).toBe('high');
    expect(diagnosis.fix.actions.some(a => a.type === 'replace-handler')).toBe(true);
    expect(diagnosis.fix.actions.every(a => a.type !== 'add-behavior')).toBe(true);
  });

  it('detects handler error from error signal output (hidden by error wire)', async () => {
    const hiddenErrorTest: OperatorTestResult = {
      pieceId: 'hidden-broken-fn',
      output: {
        pieceId: 'hidden-broken-fn',
        error: 'API call failed with status 500',
        payload: { query: 'test' },
        timestamp: '2026-05-24T12:00:00Z',
      },
      targets: [{ edgeId: '__edge_err__', condition: null, payload: { pieceId: 'hidden-broken-fn', error: 'API call failed' } }],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 3,
    };

    const trace: OperatorTraceResult = {
      pieceId: 'hidden-broken-fn',
      nodes: [{ id: 'hidden-broken-fn', type: 'function', properties: { does: 'API call', handler: 'search-api' } }],
      edges: [
        { id: '__edge_1__', from: 'hidden-broken-fn', to: 'downstream', carries: 'data', error: false, on: null },
        { id: '__edge_2__', from: 'hidden-broken-fn', to: 'error-sink', carries: 'error-signal', error: true, on: null },
      ],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(hiddenErrorTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('hidden-broken-fn');

    expect(diagnosis.rootCause).toBe('handler-error');
    expect(diagnosis.symptoms.some(s => s.type === 'handler-error')).toBe(true);
    expect(diagnosis.confidence).toBe('high');
    expect(diagnosis.symptoms[0].detail).toContain('caught by error wire');
  });

  it('detects stuck gate via suspendedGates in state', async () => {
    const test: OperatorTestResult = {
      pieceId: 'approval-gate',
      output: { suspended: true },
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
    };

    const trace: OperatorTraceResult = {
      pieceId: 'approval-gate',
      nodes: [{ id: 'approval-gate', type: 'gate', properties: { does: 'Approval gate' } }],
      edges: [
        { id: '__edge_yes__', from: 'approval-gate', to: 'on-approved', carries: 'data', error: false, on: 'approved' },
        { id: '__edge_no__', from: 'approval-gate', to: 'on-rejected', carries: 'data', error: false, on: 'rejected' },
      ],
    };

    const state: OperatorAppState = {
      grammar: {},
      pieces: [{ id: 'approval-gate', type: 'gate', does: 'Approval gate' }],
      flows: [],
      dataStores: {},
      eventLog: [],
      errors: [],
      suspendedGates: ['approval-gate'],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(test),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(state),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('approval-gate');

    expect(diagnosis.rootCause).toBe('gate-stuck');
    expect(diagnosis.symptoms.some(s => s.type === 'gate-stuck')).toBe(true);
    expect(diagnosis.confidence).toBe('high');
    expect(diagnosis.fix.actions[0].type).toBe('resume-gate');
    // Conditions should include the `on` values from edges
    expect(diagnosis.fix.actions[0].detail.conditions).toEqual([
      { to: 'on-approved', condition: 'approved' },
      { to: 'on-rejected', condition: 'rejected' },
    ]);
    // Description should show condition names, not null
    expect(diagnosis.fix.description).toContain('approved');
    expect(diagnosis.fix.description).toContain('rejected');
  });

  it('detects stuck gate via gate-suspended event in event log', async () => {
    const test: OperatorTestResult = {
      pieceId: 'wait-gate',
      output: { suspended: true },
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
    };

    const trace: OperatorTraceResult = {
      pieceId: 'wait-gate',
      nodes: [{ id: 'wait-gate', type: 'gate', properties: { does: 'Wait gate' } }],
      edges: [
        { id: '__edge_1__', from: 'wait-gate', to: 'next', carries: 'data', error: false, on: null },
      ],
    };

    const state: OperatorAppState = {
      grammar: {},
      pieces: [],
      flows: [],
      dataStores: {},
      eventLog: [],
      errors: [],
      suspendedGates: [],
    };

    const eventLog = [
      { t: 1, event: { type: 'gate-suspended', nodeId: 'wait-gate', payload: { gateId: 'wait-gate' } } },
    ];

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(test),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(state),
      readEventLog: vi.fn().mockResolvedValue(eventLog),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('wait-gate');

    expect(diagnosis.rootCause).toBe('gate-stuck');
    expect(diagnosis.symptoms.some(s => s.type === 'gate-stuck')).toBe(true);
    expect(diagnosis.confidence).toBe('high');
  });

  it('detects missing error wire when handler fails and no error wire exists', async () => {
    const failingTest: OperatorTestResult = {
      pieceId: 'no-err-wire-fn',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
      error: 'Something went wrong',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'no-err-wire-fn',
      nodes: [{ id: 'no-err-wire-fn', type: 'function', properties: { does: 'Fn without error wire' } }],
      edges: [
        { id: '__edge_1__', from: 'no-err-wire-fn', to: 'downstream', carries: 'data', error: false, on: null },
      ],
    };

    const state: OperatorAppState = {
      grammar: {},
      pieces: [{ id: 'downstream', type: 'sink', does: 'Sink' }],
      flows: [],
      dataStores: {},
      eventLog: [],
      errors: [],
      suspendedGates: [],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(failingTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(state),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('no-err-wire-fn');

    expect(diagnosis.symptoms.some(s => s.type === 'handler-error')).toBe(true);
    expect(diagnosis.symptoms.some(s => s.type === 'missing-error-wire')).toBe(true);
    expect(diagnosis.rootCause).toBe('handler-error');
    const addWireAction = diagnosis.fix.actions.find(a => a.type === 'add-wire');
    expect(addWireAction).toBeDefined();
    expect(addWireAction!.detail.error).toBe(true);
  });

  it('detects contract mismatch from test result', async () => {
    const test: OperatorTestResult = {
      pieceId: 'contract-fn',
      output: { wrong: 'shape' },
      targets: [],
      contract: { declared: 'search-results', valid: false, errors: ['Missing field: items'] },
      sideEffects: 'internal-only',
      duration: 3,
    };

    const trace: OperatorTraceResult = {
      pieceId: 'contract-fn',
      nodes: [{ id: 'contract-fn', type: 'function', properties: { does: 'Contract fn' }, contracts: { input: 'query', output: 'search-results' } }],
      edges: [
        { id: '__edge_1__', from: 'contract-fn', to: 'downstream', carries: 'data', error: false, on: null },
        { id: '__edge_2__', from: 'contract-fn', to: 'error-sink', carries: 'error-signal', error: true, on: null },
      ],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(test),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('contract-fn');

    expect(diagnosis.symptoms.some(s => s.type === 'contract-mismatch')).toBe(true);
    expect(diagnosis.confidence).toBe('medium');
  });

  it('detects dead letter when piece produces no output', async () => {
    const test: OperatorTestResult = {
      pieceId: 'dead-fn',
      output: undefined,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
    };

    const trace: OperatorTraceResult = {
      pieceId: 'dead-fn',
      nodes: [
        { id: 'dead-fn', type: 'function', properties: { does: 'Dead fn' } },
        { id: 'source', type: 'source', properties: { does: 'Source' } },
      ],
      edges: [
        { id: '__edge_in__', from: 'source', to: 'dead-fn', carries: 'data', error: false, on: null },
      ],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(test),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('dead-fn');

    expect(diagnosis.symptoms.some(s => s.type === 'dead-letter')).toBe(true);
    expect(diagnosis.confidence).toBe('medium');
  });

  it('detects store-full from ANY store regardless of diagnosed piece', async () => {
    // Diagnose a function, but a store in the graph has 50+ entries
    const test: OperatorTestResult = {
      pieceId: 'some-fn',
      output: { ok: true },
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 2,
    };

    const trace: OperatorTraceResult = {
      pieceId: 'some-fn',
      nodes: [
        { id: 'some-fn', type: 'function', properties: { does: 'Some fn' } },
      ],
      edges: [],
    };

    const entries = Array.from({ length: 25 }, (_, i) => ({ error: `err-${i}` }));
    const state: OperatorAppState = {
      grammar: {},
      pieces: [{ id: 'some-fn', type: 'function', does: 'Some fn' }],
      flows: [],
      dataStores: { 'error-log': entries },
      eventLog: [],
      errors: [],
      suspendedGates: [],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(test),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(state),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('some-fn');

    // Store-full should be detected even though we diagnosed 'some-fn'
    expect(diagnosis.symptoms.some(s => s.type === 'store-full' && s.pieceId === 'error-log')).toBe(true);
  });

  it('does NOT flag store with 19 entries (below threshold)', async () => {
    const test: OperatorTestResult = {
      pieceId: 'some-fn',
      output: { ok: true },
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 2,
    };

    const trace: OperatorTraceResult = {
      pieceId: 'some-fn',
      nodes: [
        { id: 'some-fn', type: 'function', properties: { does: 'Some fn' } },
      ],
      edges: [],
    };

    const entries = Array.from({ length: 19 }, (_, i) => ({ error: `err-${i}` }));
    const state: OperatorAppState = {
      grammar: {},
      pieces: [{ id: 'some-fn', type: 'function', does: 'Some fn' }],
      flows: [],
      dataStores: { 'error-log': entries },
      eventLog: [],
      errors: [],
      suspendedGates: [],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(test),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(state),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('some-fn');

    // 19 entries is below the threshold — should NOT flag store-full
    expect(diagnosis.symptoms.some(s => s.type === 'store-full')).toBe(false);
  });

  it('detects handler-error AND missing-error-wire simultaneously', async () => {
    const failingTest: OperatorTestResult = {
      pieceId: 'multi-symptom',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
      error: 'Handler threw',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'multi-symptom',
      nodes: [{ id: 'multi-symptom', type: 'function', properties: { does: 'Multi' } }],
      edges: [
        { id: '__edge_1__', from: 'multi-symptom', to: 'downstream', carries: 'data', error: false, on: null },
      ],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(failingTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue({ ...healthyState, suspendedGates: [] }),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('multi-symptom');

    expect(diagnosis.symptoms.some(s => s.type === 'handler-error')).toBe(true);
    expect(diagnosis.symptoms.some(s => s.type === 'missing-error-wire')).toBe(true);
    expect(diagnosis.rootCause).toBe('handler-error');
    expect(diagnosis.fix.actions.some(a => a.type === 'add-wire')).toBe(true);
    expect(diagnosis.fix.actions.some(a => a.type === 'replace-handler')).toBe(true);
  });

  it('detects upstream contract mismatch when handler error mentions missing field', async () => {
    // Handler throws "Cannot read property 'items'" and upstream sends { results: [...] }
    // not { items: [...] } — the upstream changed the data shape.
    const failingTest: OperatorTestResult = {
      pieceId: 'display-results',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
      error: "Cannot read properties of undefined (reading 'items')",
    };

    const trace: OperatorTraceResult = {
      pieceId: 'display-results',
      nodes: [
        { id: 'display-results', type: 'function', properties: { does: 'Display', handler: 'render' } },
        { id: 'transform-data', type: 'function', properties: { does: 'Transform' } },
      ],
      edges: [
        { id: '__edge_in__', from: 'transform-data', to: 'display-results', carries: 'data', error: false, on: null },
        { id: '__edge_out__', from: 'display-results', to: 'sink', carries: 'data', error: false, on: null },
        { id: '__edge_err__', from: 'display-results', to: 'error-sink', carries: 'error-signal', error: true, on: null },
      ],
    };

    const eventLog = [
      {
        t: 1,
        event: {
          type: 'node-processed',
          nodeId: 'transform-data',
          payload: { results: ['a', 'b', 'c'], total: 3 }, // sends 'results', not 'items'
        },
      },
    ];

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(failingTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue(eventLog),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('display-results');

    // Should detect both handler-error and contract-mismatch
    expect(diagnosis.symptoms.some(s => s.type === 'handler-error')).toBe(true);
    expect(diagnosis.symptoms.some(s => s.type === 'contract-mismatch')).toBe(true);
    // Root cause should be contract-mismatch (the upstream data shape is wrong)
    expect(diagnosis.rootCause).toBe('contract-mismatch');
    expect(diagnosis.fix.description).toContain('transform-data');
    expect(diagnosis.fix.description).toContain('items');
  });

  it('routes error wire to write-behavior function over store', async () => {
    // When a function with write behavior exists in the trace, the error
    // wire should route to it (not to a store)
    const failingTest: OperatorTestResult = {
      pieceId: 'api-call',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
      error: 'API timeout',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'api-call',
      nodes: [
        { id: 'api-call', type: 'function', properties: { does: 'API call' } },
        { id: 'log-error', type: 'function', properties: { does: 'Log errors', behavior: 'write' } },
        { id: 'error-store', type: 'store', properties: { does: 'Error store' } },
      ],
      edges: [
        { id: '__edge_1__', from: 'api-call', to: 'downstream', carries: 'data', error: false, on: null },
        // No error wire from api-call
      ],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(failingTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue({ ...healthyState, suspendedGates: [] }),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('api-call');

    // Fix should include add-wire to log-error (write behavior), NOT error-store
    const addWireAction = diagnosis.fix.actions.find(a => a.type === 'add-wire');
    expect(addWireAction).toBeDefined();
    expect(addWireAction!.detail.to).toBe('log-error');
  });

  it('routes error wire to write-behavior function in STATE (not just trace)', async () => {
    // The error wire to log-error was removed for a break test.
    // log-error is NOT in traceResult.nodes (disconnected) but IS in state.pieces.
    const failingTest: OperatorTestResult = {
      pieceId: 'api-call',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
      error: 'API timeout',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'api-call',
      nodes: [
        { id: 'api-call', type: 'function', properties: { does: 'API call' } },
        // log-error is NOT here — error wire was removed
        { id: 'error-store', type: 'store', properties: { does: 'Error store' } },
      ],
      edges: [
        { id: '__edge_1__', from: 'api-call', to: 'downstream', carries: 'data', error: false, on: null },
      ],
    };

    const state: OperatorAppState = {
      grammar: {},
      pieces: [
        { id: 'api-call', type: 'function', does: 'API call' },
        { id: 'log-error', type: 'function', does: 'Log errors', behavior: 'write' },
        { id: 'error-store', type: 'store', does: 'Error store' },
      ],
      flows: [],
      dataStores: { 'error-store': [] },
      eventLog: [],
      errors: [],
      suspendedGates: [],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(failingTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(state),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('api-call');

    // Fix should route error wire to log-error (from state), NOT error-store
    const addWireAction = diagnosis.fix.actions.find(a => a.type === 'add-wire');
    expect(addWireAction).toBeDefined();
    expect(addWireAction!.detail.to).toBe('log-error');
  });

  it('detects upstream contract mismatch via input/output contract comparison', async () => {
    // Handler expects {query} (input contract) but upstream outputs {searchQuery, validated}
    const failingTest: OperatorTestResult = {
      pieceId: 'run-search',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
      error: 'Empty search query', // Not a property-access error
    };

    const trace: OperatorTraceResult = {
      pieceId: 'run-search',
      nodes: [
        {
          id: 'run-search',
          type: 'function',
          properties: { does: 'Search', handler: 'search-handler' },
          contracts: { input: { query: 'string' }, output: { results: 'array' } },
        },
        {
          id: 'validate-search',
          type: 'function',
          properties: { does: 'Validate', handler: 'validate-handler' },
          contracts: { output: { searchQuery: 'string', validated: 'boolean', originalQuery: 'string' } },
        },
      ],
      edges: [
        { id: '__edge_in__', from: 'validate-search', to: 'run-search', carries: 'data', error: false, on: null },
        { id: '__edge_out__', from: 'run-search', to: 'sink', carries: 'data', error: false, on: null },
        { id: '__edge_err__', from: 'run-search', to: 'error-sink', carries: 'error-signal', error: true, on: null },
      ],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(failingTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue([]), // No event log data needed
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('run-search');

    // Should detect handler-error AND contract-mismatch
    expect(diagnosis.symptoms.some(s => s.type === 'handler-error')).toBe(true);
    expect(diagnosis.symptoms.some(s => s.type === 'contract-mismatch')).toBe(true);
    // Root cause should be contract-mismatch (upstream shape is wrong)
    expect(diagnosis.rootCause).toBe('contract-mismatch');
    // Fix should mention the upstream piece and the missing field
    expect(diagnosis.fix.description).toContain('validate-search');
    expect(diagnosis.fix.description).toContain('query');
  });

  it('detects upstream contract mismatch via event log (no declared contracts)', async () => {
    // Same as Break 4: no declared input/output contracts on pieces.
    // Handler throws "Empty search query" — not a property access error.
    // But the event log shows validate-search sent {searchQuery, validated, originalQuery}.
    const failingTest: OperatorTestResult = {
      pieceId: 'run-search',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
      error: 'Empty search query',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'run-search',
      nodes: [
        { id: 'run-search', type: 'function', properties: { does: 'Search', handler: 'search-handler' } },
        { id: 'validate-search', type: 'function', properties: { does: 'Validate', handler: 'validate-handler' } },
        // NO contracts declared on either piece
      ],
      edges: [
        { id: '__edge_in__', from: 'validate-search', to: 'run-search', carries: 'data', error: false, on: null },
        { id: '__edge_out__', from: 'run-search', to: 'sink', carries: 'data', error: false, on: null },
        { id: '__edge_err__', from: 'run-search', to: 'error-sink', carries: 'error-signal', error: true, on: null },
      ],
    };

    // Event log shows validate-search produced data with 'searchQuery' not 'query'
    const eventLog = [
      {
        t: 1,
        event: {
          type: 'node-processed',
          nodeId: 'validate-search',
          payload: { searchQuery: 'laptop', validated: true, originalQuery: 'laptop' },
        },
      },
    ];

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(failingTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue(eventLog),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('run-search');

    // Should detect contract-mismatch even without declared contracts
    expect(diagnosis.symptoms.some(s => s.type === 'contract-mismatch')).toBe(true);
    // Root cause should be contract-mismatch (upstream shape is different)
    expect(diagnosis.rootCause).toBe('contract-mismatch');
    // Fix should mention the upstream piece and its output fields
    expect(diagnosis.fix.description).toContain('validate-search');
    expect(diagnosis.fix.description).toContain('searchQuery');
    // Confidence should be medium (has missingField evidence from event log)
    expect(diagnosis.confidence).toBe('medium');
  });

  it('does NOT add contract-mismatch when upstream data matches handler expectation', async () => {
    // Break 1 scenario: handler is broken (throws "Database connection failed"),
    // but upstream search-input correctly provides {query: "laptop"}.
    // The handler error doesn't reference a field name, so no contract-mismatch
    // should be added.
    const failingTest: OperatorTestResult = {
      pieceId: 'run-search',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
      error: 'Database connection failed',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'run-search',
      nodes: [
        { id: 'run-search', type: 'function', properties: { does: 'Search', handler: 'search-handler' } },
        { id: 'search-input', type: 'function', properties: { does: 'Input source' } },
      ],
      edges: [
        { id: '__edge_in__', from: 'search-input', to: 'run-search', carries: 'data', error: false, on: null },
        { id: '__edge_err__', from: 'run-search', to: 'error-sink', carries: 'error-signal', error: true, on: null },
      ],
    };

    // Event log shows search-input correctly provides {query: "laptop"}
    const eventLog = [
      {
        t: 1,
        event: {
          type: 'node-processed',
          nodeId: 'search-input',
          payload: { query: 'laptop' },
        },
      },
    ];

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(failingTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue(eventLog),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('run-search');

    // Should NOT detect contract-mismatch — the error doesn't reference a field
    // name, and even if it did, upstream provides it
    expect(diagnosis.symptoms.some(s => s.type === 'contract-mismatch')).toBe(false);
    // Root cause should be handler-error (the handler is broken)
    expect(diagnosis.rootCause).toBe('handler-error');
    // Upstream data should be included as evidence on the handler-error symptom
    const handlerSymptom = diagnosis.symptoms.find(s => s.type === 'handler-error');
    expect(handlerSymptom?.evidence?.upstreamPieceId).toBe('search-input');
    expect(handlerSymptom?.evidence?.upstreamOutputFields).toEqual(['query']);
    // Description should include upstream info
    expect(diagnosis.fix.description).toContain('search-input');
    expect(diagnosis.fix.description).toContain('query');
  });

  it('detects contract-mismatch when error mentions field missing from upstream output', async () => {
    // Error "Empty search query" → extract "query" → upstream has "searchQuery" not "query"
    const failingTest: OperatorTestResult = {
      pieceId: 'run-search',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
      error: 'Empty search query',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'run-search',
      nodes: [
        { id: 'run-search', type: 'function', properties: { does: 'Search', handler: 'search-handler' } },
        { id: 'validate-search', type: 'function', properties: { does: 'Validate' } },
      ],
      edges: [
        { id: '__edge_in__', from: 'validate-search', to: 'run-search', carries: 'data', error: false, on: null },
        { id: '__edge_err__', from: 'run-search', to: 'error-sink', carries: 'error-signal', error: true, on: null },
      ],
    };

    // Upstream validate-search renamed "query" to "searchQuery"
    const eventLog = [
      {
        t: 1,
        event: {
          type: 'node-processed',
          nodeId: 'validate-search',
          payload: { searchQuery: 'laptop', validated: true, originalQuery: 'laptop' },
        },
      },
    ];

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(failingTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue(eventLog),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('run-search');

    // Should detect contract-mismatch: handler expects "query" but upstream has "searchQuery"
    expect(diagnosis.symptoms.some(s => s.type === 'contract-mismatch')).toBe(true);
    expect(diagnosis.rootCause).toBe('contract-mismatch');
    expect(diagnosis.fix.description).toContain('query');
    expect(diagnosis.fix.description).toContain('validate-search');
  });

  it('detects contract-mismatch when error says field is empty and field missing from upstream', async () => {
    // Break 4 actual: "Search query is empty" → extract "query"
    const failingTest: OperatorTestResult = {
      pieceId: 'run-search',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
      error: 'Search query is empty',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'run-search',
      nodes: [
        { id: 'run-search', type: 'function', properties: { does: 'Search', handler: 'search-handler' } },
        { id: 'validate-search', type: 'function', properties: { does: 'Validate', handler: 'validate-handler' } },
      ],
      edges: [
        { id: '__edge_in__', from: 'validate-search', to: 'run-search', carries: 'data', error: false, on: null },
        { id: '__edge_err__', from: 'run-search', to: 'error-sink', carries: 'error-signal', error: true, on: null },
      ],
    };

    // Upstream validate-search renamed "query" to "searchQuery"
    const eventLog = [
      {
        t: 1,
        event: {
          type: 'node-processed',
          nodeId: 'validate-search',
          payload: { searchQuery: 'laptop', validated: true, originalInput: 'laptop' },
        },
      },
    ];

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(failingTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue(eventLog),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('run-search');

    // Should detect contract-mismatch: handler expects "query" but upstream has "searchQuery"
    expect(diagnosis.symptoms.some(s => s.type === 'contract-mismatch')).toBe(true);
    expect(diagnosis.rootCause).toBe('contract-mismatch');
    // Confidence medium (event-log evidence with extracted field name)
    expect(diagnosis.confidence).toBe('medium');
    // Fix should target upstream validate-search
    const replaceAction = diagnosis.fix.actions.find(a => a.type === 'replace-piece');
    expect(replaceAction?.pieceId).toBe('validate-search');
    // Fix description should mention the missing field
    expect(diagnosis.fix.description).toContain('query');
    expect(diagnosis.fix.description).toContain('validate-search');
  });

  it('does NOT add contract-mismatch when extracted field is a stop-word', async () => {
    // "Database is empty" extracts "Database" — but "database" is a stop-word.
    // Should NOT produce contract-mismatch.
    const failingTest: OperatorTestResult = {
      pieceId: 'save-order',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
      error: 'Database is empty',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'save-order',
      nodes: [
        { id: 'save-order', type: 'function', properties: { does: 'Save', handler: 'save-handler' } },
        { id: 'source', type: 'function', properties: { does: 'Source' } },
      ],
      edges: [
        { id: '__edge_in__', from: 'source', to: 'save-order', carries: 'data', error: false, on: null },
        { id: '__edge_err__', from: 'save-order', to: 'error-sink', carries: 'error-signal', error: true, on: null },
      ],
    };

    const eventLog = [
      {
        t: 1,
        event: {
          type: 'node-processed',
          nodeId: 'source',
          payload: { orderId: '123' },
        },
      },
    ];

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(failingTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue(eventLog),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('save-order');

    // "Database" extracted but rejected as stop-word → no contract-mismatch
    expect(diagnosis.symptoms.some(s => s.type === 'contract-mismatch')).toBe(false);
    expect(diagnosis.rootCause).toBe('handler-error');
  });

  it('extracts field name from compound phrase like "Search query is empty"', async () => {
    // "Search query is empty" → should extract "query" (not "Search")
    const failingTest: OperatorTestResult = {
      pieceId: 'run-search',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
      error: 'Search query is empty',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'run-search',
      nodes: [
        { id: 'run-search', type: 'function', properties: { does: 'Search' } },
        { id: 'validate-input', type: 'function', properties: { does: 'Validate' } },
      ],
      edges: [
        { id: '__e1__', from: 'validate-input', to: 'run-search', carries: 'data', error: false, on: null },
        { id: '__e2__', from: 'run-search', to: 'error-sink', carries: 'error-signal', error: true, on: null },
      ],
    };

    const eventLog = [
      {
        t: 1,
        event: {
          type: 'node-processed',
          nodeId: 'validate-input',
          payload: { searchQuery: 'laptop', validated: true, originalInput: 'laptop' },
        },
      },
    ];

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(failingTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue(eventLog),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('run-search');

    // Should extract "query" (not "Search"), find it missing from upstream → contract-mismatch
    expect(diagnosis.symptoms.some(s => s.type === 'contract-mismatch')).toBe(true);
    expect(diagnosis.rootCause).toBe('contract-mismatch');
    const mismatch = diagnosis.symptoms.find(s => s.type === 'contract-mismatch');
    expect(mismatch?.evidence?.missingField).toBe('query');
  });

  it('detects contract-mismatch when error says field is required and field missing from upstream', async () => {
    const failingTest: OperatorTestResult = {
      pieceId: 'save-order',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
      error: 'Order ID is required',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'save-order',
      nodes: [
        { id: 'save-order', type: 'function', properties: { does: 'Save', handler: 'save-handler' } },
        { id: 'transform', type: 'function', properties: { does: 'Transform', handler: 'transform-handler' } },
      ],
      edges: [
        { id: '__edge_in__', from: 'transform', to: 'save-order', carries: 'data', error: false, on: null },
        { id: '__edge_err__', from: 'save-order', to: 'error-sink', carries: 'error-signal', error: true, on: null },
      ],
    };

    const eventLog = [
      {
        t: 1,
        event: {
          type: 'node-processed',
          nodeId: 'transform',
          payload: { orderIdRef: '123', status: 'new' },
        },
      },
    ];

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(failingTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue(eventLog),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('save-order');

    expect(diagnosis.symptoms.some(s => s.type === 'contract-mismatch')).toBe(true);
    expect(diagnosis.rootCause).toBe('contract-mismatch');
    // "ID" extracted from "Order ID is required" — /(\w+)\s+is\s+required/ gets "ID"
    // This is acceptable — the agent can see "ID" missing and infer the rest
    expect(diagnosis.confidence).toBe('medium');
  });
});

// ── Fix proposal tests ──────────────────────────────────────

describe('Healer fix proposals', () => {
  it('never proposes add-behavior with default:null', async () => {
    const failingTest: OperatorTestResult = {
      pieceId: 'any-fn',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
      error: 'Handler threw',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'any-fn',
      nodes: [{ id: 'any-fn', type: 'function', properties: { does: 'Any' } }],
      edges: [
        { id: '__edge_1__', from: 'any-fn', to: 'sink', carries: 'data', error: false, on: null },
      ],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(failingTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue({ ...healthyState, suspendedGates: [] }),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('any-fn');

    expect(diagnosis.fix.actions.every(a => a.type !== 'add-behavior')).toBe(true);
  });

  it('proposes replace-handler for handler-error (NOT add-behavior)', async () => {
    const failingTest: OperatorTestResult = {
      pieceId: 'handler-fn',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
      error: 'Handler threw: TypeError',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'handler-fn',
      nodes: [{ id: 'handler-fn', type: 'function', properties: { does: 'Handler', handler: 'bad' } }],
      edges: [
        { id: '__edge_1__', from: 'handler-fn', to: 'sink', carries: 'data', error: false, on: null },
        { id: '__edge_2__', from: 'handler-fn', to: 'err-sink', carries: 'error-signal', error: true, on: null },
      ],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(failingTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('handler-fn');

    expect(diagnosis.fix.actions.some(a => a.type === 'replace-handler')).toBe(true);
    expect(diagnosis.fix.actions.every(a => a.type !== 'add-behavior')).toBe(true);
  });

  it('proposes resume-gate for stuck gate with condition names from `on` field', async () => {
    const trace: OperatorTraceResult = {
      pieceId: 'stuck-gate',
      nodes: [{ id: 'stuck-gate', type: 'gate', properties: { does: 'Stuck' } }],
      edges: [
        { id: '__edge_yes__', from: 'stuck-gate', to: 'on-yes', carries: 'data', error: false, on: 'approved' },
        { id: '__edge_no__', from: 'stuck-gate', to: 'on-no', carries: 'data', error: false, on: 'rejected' },
      ],
    };

    const state: OperatorAppState = {
      grammar: {},
      pieces: [],
      flows: [],
      dataStores: {},
      eventLog: [],
      errors: [],
      suspendedGates: ['stuck-gate'],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue({ ...healthyTest, pieceId: 'stuck-gate' }),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(state),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('stuck-gate');

    expect(diagnosis.fix.actions[0].type).toBe('resume-gate');
    // Condition names from `on` field, not null
    expect(diagnosis.fix.description).toContain('approved');
    expect(diagnosis.fix.description).toContain('rejected');
    expect(diagnosis.fix.actions[0].detail.conditions).toEqual([
      { to: 'on-yes', condition: 'approved' },
      { to: 'on-no', condition: 'rejected' },
    ]);
  });
});

// ── Heal tests ──────────────────────────────────────────────

describe('Healer.heal', () => {
  it('heals missing error wire (add-wire) and verifies', async () => {
    const diagnosis = {
      pieceId: 'needs-err-wire',
      symptoms: [{ type: 'missing-error-wire' as const, pieceId: 'needs-err-wire', detail: 'No error wire', evidence: {} }],
      rootCause: 'missing-error-wire',
      fix: {
        description: 'Add error wire',
        actions: [{
          type: 'add-wire' as const,
          pieceId: 'needs-err-wire',
          detail: { from: 'needs-err-wire', to: 'error-sink', carries: 'error-signal', error: true },
        }],
        risk: 'safe' as const,
      },
      confidence: 'high' as const,
    };

    const op = createMockOperator({
      addWire: vi.fn().mockResolvedValue({
        applied: true,
        changes: { added: ['__edge_err__'], removed: [] },
        errors: [],
        warnings: [],
        state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true },
      }),
      test: vi.fn().mockResolvedValue({
        pieceId: 'needs-err-wire',
        output: { ok: true },
        targets: [],
        contract: { declared: '', valid: true },
        sideEffects: 'internal-only',
        duration: 3,
      }),
    });

    const healer = new Healer(op);
    const result = await healer.heal(diagnosis);

    expect(result.applied).toBe(true);
    expect(result.verified).toBe(true);
    expect(result.actions).toHaveLength(1);
    expect(result.actions[0].success).toBe(true);
    expect(result.postFixTest).toBeDefined();
  });

  it('heals stuck gate (resume-gate) and verifies via state', async () => {
    const diagnosis = {
      pieceId: 'stuck-gate',
      symptoms: [{ type: 'gate-stuck' as const, pieceId: 'stuck-gate', detail: 'Gate suspended', evidence: { conditions: [{ to: 'on-yes', condition: 'yes' }] } }],
      rootCause: 'gate-stuck',
      fix: {
        description: 'Resume gate',
        actions: [{
          type: 'resume-gate' as const,
          pieceId: 'stuck-gate',
          detail: {
            note: 'Resume the gate',
            conditions: [{ to: 'on-yes', condition: 'yes' }],
          },
        }],
        risk: 'safe' as const,
      },
      confidence: 'high' as const,
    };

    const op = createMockOperator({
      resumeGate: vi.fn().mockResolvedValue({
        resumed: true,
        gateId: 'stuck-gate',
        branch: 'yes',
        events: [],
      } as OperatorResumeResult),
      test: vi.fn().mockResolvedValue({
        pieceId: 'stuck-gate',
        output: { resumed: true },
        targets: [],
        contract: { declared: '', valid: true },
        sideEffects: 'internal-only',
        duration: 1,
      }),
      readState: vi.fn().mockResolvedValue({
        ...healthyState,
        suspendedGates: [], // Gate no longer suspended after resume
      }),
    });

    const healer = new Healer(op);
    const result = await healer.heal(diagnosis);

    expect(result.applied).toBe(true);
    expect(result.verified).toBe(true);
    expect(result.actions[0].success).toBe(true);
    expect(op.resumeGate).toHaveBeenCalledWith('stuck-gate', {}, 'yes');
    // Verification reads state to check gate is no longer suspended
    expect(op.readState).toHaveBeenCalled();
  });

  it('does NOT rollback when verification fails — fix stays applied', async () => {
    // After adding an error wire, the handler still throws. But the wire
    // is applied and stays — no rollback, no corruption.
    const diagnosis = {
      pieceId: 'cant-fix-fn',
      symptoms: [{ type: 'missing-error-wire' as const, pieceId: 'cant-fix-fn', detail: 'No error wire', evidence: {} }],
      rootCause: 'missing-error-wire',
      fix: {
        description: 'Add error wire',
        actions: [{
          type: 'add-wire' as const,
          pieceId: 'cant-fix-fn',
          detail: { from: 'cant-fix-fn', to: 'error-sink', carries: 'error-signal', error: true },
        }],
        risk: 'safe' as const,
      },
      confidence: 'high' as const,
    };

    const op = createMockOperator({
      addWire: vi.fn().mockResolvedValue({
        applied: true,
        changes: { added: ['__edge_err__'], removed: [] },
        errors: [],
        warnings: [],
        state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true },
      }),
      // Test after fix still shows handler error, but now error wire catches it
      test: vi.fn().mockResolvedValue({
        pieceId: 'cant-fix-fn',
        output: {
          pieceId: 'cant-fix-fn',
          error: 'Still broken',
          payload: {},
          timestamp: '2026-05-24T12:00:00Z',
        },
        targets: [{ edgeId: '__edge_err__', condition: null, payload: { error: 'Still broken' } }],
        contract: { declared: '', valid: true },
        sideEffects: 'internal-only',
        duration: 1,
      }),
      // These should NOT be called — no rollback
      removeWire: vi.fn().mockResolvedValue(okEditResult),
      removePiece: vi.fn().mockResolvedValue(okEditResult),
      addPiece: vi.fn().mockResolvedValue(okEditResult),
    });

    const healer = new Healer(op);
    const result = await healer.heal(diagnosis);

    // Wire was applied
    expect(result.applied).toBe(true);
    // Verified because error wire now catches the failure (targets.length > 0)
    expect(result.verified).toBe(true);
    // NO rollback — removePiece/removeWire/addPiece should NOT be called
    expect(op.removePiece).not.toHaveBeenCalled();
    expect(op.removeWire).not.toHaveBeenCalled();
  });

  it('returns advisory actions as success:false with note', async () => {
    // replace-handler is advisory — healer can't actually write handler code
    const diagnosis = {
      pieceId: 'code-broken-fn',
      symptoms: [{ type: 'handler-error' as const, pieceId: 'code-broken-fn', detail: 'Handler threw', evidence: {} }],
      rootCause: 'handler-error',
      fix: {
        description: 'Handler needs fixing',
        actions: [{
          type: 'replace-handler' as const,
          pieceId: 'code-broken-fn',
          detail: { note: 'Fix the handler source code', error: 'Handler threw' },
        }],
        risk: 'moderate' as const,
      },
      confidence: 'high' as const,
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue({
        pieceId: 'code-broken-fn',
        output: null,
        targets: [],
        contract: { declared: '', valid: true },
        sideEffects: 'internal-only',
        duration: 1,
        error: 'Still broken',
      }),
    });

    const healer = new Healer(op);
    const result = await healer.heal(diagnosis);

    // replace-handler is advisory — returns success:false with the note
    expect(result.actions[0].success).toBe(false);
    expect(result.actions[0].error).toContain('Advisory');
    expect(result.actions[0].error).toContain('Fix the handler source code');
    // No executable actions were applied
    expect(result.applied).toBe(false);
    // No verification attempted (no executable actions)
    expect(result.verified).toBe(false);
  });

  it('handles diagnosis with no fix actions (informational)', async () => {
    const diagnosis = {
      pieceId: 'healthy-piece',
      symptoms: [],
      rootCause: 'no-issue-detected',
      fix: { description: 'No fix needed', actions: [], risk: 'safe' as const },
      confidence: 'low' as const,
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue({
        pieceId: 'healthy-piece',
        output: { ok: true },
        targets: [],
        contract: { declared: '', valid: true },
        sideEffects: 'internal-only',
        duration: 1,
      }),
    });

    const healer = new Healer(op);
    const result = await healer.heal(diagnosis);

    // No actions to apply
    expect(result.applied).toBe(false);
    expect(result.verified).toBe(false);
    expect(result.actions).toHaveLength(0);
  });

  it('returns applied:false when fix action fails', async () => {
    const diagnosis = {
      pieceId: 'bad-target',
      symptoms: [{ type: 'missing-error-wire' as const, pieceId: 'bad-target', detail: 'No error wire', evidence: {} }],
      rootCause: 'missing-error-wire',
      fix: {
        description: 'Add error wire to nonexistent target',
        actions: [{
          type: 'add-wire' as const,
          pieceId: 'bad-target',
          detail: { from: 'bad-target', to: 'nonexistent-sink', carries: 'error-signal', error: true },
        }],
        risk: 'safe' as const,
      },
      confidence: 'high' as const,
    };

    const op = createMockOperator({
      addWire: vi.fn().mockResolvedValue({
        applied: false,
        changes: { added: [], removed: [] },
        errors: [{ message: 'Edge target node not found: nonexistent-sink' }],
        warnings: [],
        state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true },
      }),
      test: vi.fn().mockResolvedValue({
        pieceId: 'bad-target',
        output: null,
        targets: [],
        contract: { declared: '', valid: true },
        sideEffects: 'internal-only',
        duration: 1,
      }),
    });

    const healer = new Healer(op);
    const result = await healer.heal(diagnosis);

    expect(result.applied).toBe(false);
    expect(result.verified).toBe(false);
    expect(result.actions[0].success).toBe(false);
    expect(result.actions[0].error).toContain('not found');
  });

  it('separates executable and advisory actions correctly', async () => {
    // A fix with both add-wire (executable) and replace-handler (advisory)
    const diagnosis = {
      pieceId: 'broken-fn',
      symptoms: [],
      rootCause: 'handler-error',
      fix: {
        description: 'Fix handler + add error wire',
        actions: [
          {
            type: 'add-wire' as const,
            pieceId: 'broken-fn',
            detail: { from: 'broken-fn', to: 'error-sink', carries: 'error-signal', error: true },
          },
          {
            type: 'replace-handler' as const,
            pieceId: 'broken-fn',
            detail: { note: 'Fix the handler source code' },
          },
        ],
        risk: 'safe' as const,
      },
      confidence: 'high' as const,
    };

    const op = createMockOperator({
      addWire: vi.fn().mockResolvedValue({
        applied: true,
        changes: { added: ['__edge_err__'], removed: [] },
        errors: [],
        warnings: [],
        state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true },
      }),
      test: vi.fn().mockResolvedValue({
        pieceId: 'broken-fn',
        output: { ok: true },
        targets: [],
        contract: { declared: '', valid: true },
        sideEffects: 'internal-only',
        duration: 1,
      }),
    });

    const healer = new Healer(op);
    const result = await healer.heal(diagnosis);

    // add-wire executed and succeeded
    expect(result.actions[0].success).toBe(true);
    // replace-handler is advisory — success:false with note
    expect(result.actions[1].success).toBe(false);
    expect(result.actions[1].error).toContain('Advisory');
    // Overall: executable action was applied
    expect(result.applied).toBe(true);
    expect(result.verified).toBe(true);
  });

  it('does NOT auto-resume multi-branch gate — exposes conditions for agent choice', async () => {
    const diagnosis = {
      pieceId: 'decision-gate',
      symptoms: [{ type: 'gate-stuck' as const, pieceId: 'decision-gate', detail: 'Gate suspended', evidence: {} }],
      rootCause: 'gate-stuck',
      fix: {
        description: 'Resume gate',
        actions: [{
          type: 'resume-gate' as const,
          pieceId: 'decision-gate',
          detail: {
            note: 'Resume the gate',
            conditions: [
              { to: 'on-approved', condition: 'approved' },
              { to: 'on-rejected', condition: 'rejected' },
            ],
          },
        }],
        risk: 'safe' as const,
      },
      confidence: 'high' as const,
    };

    const op = createMockOperator({
      resumeGate: vi.fn().mockResolvedValue({
        resumed: true,
        gateId: 'decision-gate',
        events: [],
      } as OperatorResumeResult),
      test: vi.fn().mockResolvedValue({
        pieceId: 'decision-gate',
        output: {},
        targets: [],
        contract: { declared: '', valid: true },
        sideEffects: 'internal-only',
        duration: 1,
      }),
    });

    const healer = new Healer(op);
    const result = await healer.heal(diagnosis);

    // Should NOT have auto-resumed
    expect(result.applied).toBe(false);
    expect(result.verified).toBe(false);
    // Should tell the agent the available conditions
    expect(result.actions[0].success).toBe(false);
    expect(result.actions[0].error).toContain('approved');
    expect(result.actions[0].error).toContain('rejected');
    expect(result.actions[0].error).toContain('vict resume-gate');
    // resumeGate should NOT have been called
    expect(op.resumeGate).not.toHaveBeenCalled();
  });
});

// ── Error signal detection ──────────────────────────────────

describe('isErrorSignal detection', () => {
  it('detects a valid error signal', async () => {
    const errorSignalTest: OperatorTestResult = {
      pieceId: 'sig-fn',
      output: {
        pieceId: 'sig-fn',
        error: 'API timeout',
        payload: { request: 'data' },
        timestamp: '2026-05-24T12:00:00Z',
      },
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
    };

    const trace: OperatorTraceResult = {
      pieceId: 'sig-fn',
      nodes: [{ id: 'sig-fn', type: 'function', properties: { does: 'API call' } }],
      edges: [
        { id: '__edge_1__', from: 'sig-fn', to: 'downstream', carries: 'data', error: false, on: null },
        { id: '__edge_2__', from: 'sig-fn', to: 'err-sink', carries: 'error-signal', error: true, on: null },
      ],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(errorSignalTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('sig-fn');

    expect(diagnosis.symptoms.some(s => s.type === 'handler-error')).toBe(true);
    expect(diagnosis.symptoms[0].detail).toContain('caught by error wire');
  });

  it('does not false-positive on normal output', async () => {
    const normalTest: OperatorTestResult = {
      pieceId: 'normal-fn',
      output: { result: 'all good', count: 5 },
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(normalTest),
      trace: vi.fn().mockResolvedValue(healthyTrace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('normal-fn');

    expect(diagnosis.symptoms).toEqual([]);
    expect(diagnosis.rootCause).toBe('no-issue-detected');
  });
});

// ═══════════════════════════════════════════════════════════════
// Phase 15C — Degraded language detection
// ═══════════════════════════════════════════════════════════════

describe('Phase 15C — Diagnose detects degraded language', () => {
  it('detects degraded language from /languages endpoint', async () => {
    const degradedTest: OperatorTestResult = {
      pieceId: 'ai-agent',
      output: { text: '', role: 'assistant', error: undefined },
      targets: [{ edgeId: 'e1', payload: {} }],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
    };

    const degradedTrace: OperatorTraceResult = {
      pieceId: 'ai-agent',
      nodes: [{ id: 'ai-agent', type: 'agent', properties: { does: 'AI agent' } }],
      edges: [],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(degradedTest),
      trace: vi.fn().mockResolvedValue(degradedTrace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue([]),
      languages: vi.fn().mockResolvedValue([
        { id: 'ara-app', typeCount: 3, types: ['source', 'function', 'sink'], contractCount: 0, behaviorCount: 0, effectCount: 0, status: undefined },
        { id: 'pi-chat', typeCount: 4, types: ['chat-input', 'agent', 'chat-store', 'session-control'], contractCount: 0, behaviorCount: 0, effectCount: 0, status: 'degraded', bootError: 'PiService boot failed: offline' },
      ]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('ai-agent');

    expect(diagnosis.symptoms.some(s => s.type === 'degraded-language')).toBe(true);
    expect(diagnosis.rootCause).toBe('degraded-language');
    expect(diagnosis.confidence).toBe('high');
    expect(diagnosis.fix.description).toContain('pi-chat');
    expect(diagnosis.fix.description).toContain('degraded');
  });

  it('detects fallback language status', async () => {
    const degradedTest: OperatorTestResult = {
      pieceId: 'ai-agent',
      output: { text: '', role: 'assistant' },
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
    };

    const degradedTrace: OperatorTraceResult = {
      pieceId: 'ai-agent',
      nodes: [{ id: 'ai-agent', type: 'agent', properties: { does: 'AI agent' } }],
      edges: [],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(degradedTest),
      trace: vi.fn().mockResolvedValue(degradedTrace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue([]),
      languages: vi.fn().mockResolvedValue([
        { id: 'ara-app', typeCount: 3, types: ['source', 'function', 'sink'], contractCount: 0, behaviorCount: 0, effectCount: 0 },
        { id: 'pi-chat', typeCount: 4, types: ['chat-input', 'agent', 'chat-store', 'session-control'], contractCount: 0, behaviorCount: 0, effectCount: 0, status: 'fallback', bootError: 'Could not import @vict/lang-ai' },
      ]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('ai-agent');

    expect(diagnosis.symptoms.some(s => s.type === 'degraded-language')).toBe(true);
    expect(diagnosis.rootCause).toBe('degraded-language');
  });

  it('does not false-positive when all languages are ready', async () => {
    const healthyAgentTest: OperatorTestResult = {
      pieceId: 'ai-agent',
      output: { text: 'Hello!', role: 'assistant' },
      targets: [{ edgeId: 'e1', payload: {} }],
      contract: { declared: '', valid: true },
      sideEffects: 'internal-only',
      duration: 1,
    };

    const agentTrace: OperatorTraceResult = {
      pieceId: 'ai-agent',
      nodes: [{ id: 'ai-agent', type: 'agent', properties: { does: 'AI agent' } }],
      edges: [{ id: 'e1', from: 'ai-agent', to: 'sink', carries: 'reply', error: false, on: null }],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(healthyAgentTest),
      trace: vi.fn().mockResolvedValue(agentTrace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue([]),
      languages: vi.fn().mockResolvedValue([
        { id: 'ara-app', typeCount: 3, types: ['source', 'function', 'sink'], contractCount: 0, behaviorCount: 0, effectCount: 0 },
        { id: 'pi-chat', typeCount: 4, types: ['chat-input', 'agent', 'chat-store', 'session-control'], contractCount: 0, behaviorCount: 0, effectCount: 0 },
      ]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('ai-agent');

    expect(diagnosis.rootCause).toBe('no-issue-detected');
  });

  it('gracefully handles missing /languages endpoint', async () => {
    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(healthyTest),
      trace: vi.fn().mockResolvedValue(healthyTrace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue([]),
      languages: vi.fn().mockRejectedValue(new Error('Not available')),
    });

    const healer = new Healer(op);
    // Should not throw
    const diagnosis = await healer.diagnose('test-piece');
    // No degraded-language symptom
    expect(diagnosis.symptoms.some(s => s.type === 'degraded-language')).toBe(false);
  });
});
