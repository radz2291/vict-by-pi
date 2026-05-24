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
//   - Missing error wire when handler fails
//   - Contract mismatch
//   - Dead letter
//   - Store full
//   - Rollback on failed heal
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
  sideEffects: false,
  duration: 5,
};

const healthyTrace: OperatorTraceResult = {
  pieceId: 'test-piece',
  nodes: [{ id: 'test-piece', type: 'function', properties: { does: 'Test' } }],
  edges: [
    { id: '__edge_1__', from: 'test-piece', to: 'downstream', carries: 'data', error: false },
    { id: '__edge_2__', from: 'test-piece', to: 'error-sink', carries: 'error-signal', error: true },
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
      sideEffects: false,
      duration: 2,
      error: 'Handler "bad-handler" threw: Cannot read property "x" of undefined',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'broken-fn',
      nodes: [{ id: 'broken-fn', type: 'function', properties: { does: 'Broken', handler: 'bad-handler' } }],
      edges: [
        { id: '__edge_1__', from: 'broken-fn', to: 'downstream', carries: 'data', error: false },
        { id: '__edge_2__', from: 'broken-fn', to: 'error-sink', carries: 'error-signal', error: true },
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
    // Should propose replace-handler, NOT add-behavior
    expect(diagnosis.fix.actions.some(a => a.type === 'replace-handler')).toBe(true);
    expect(diagnosis.fix.actions.every(a => a.type !== 'add-behavior')).toBe(true);
  });

  it('detects handler error from error signal output (hidden by error wire)', async () => {
    // When error wires exist, the processor catches the error and returns
    // it as normal output. testResult.error is undefined but the output
    // is an error signal object.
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
      sideEffects: false,
      duration: 3,
      // error is UNDEFINED — the processor caught it
    };

    const trace: OperatorTraceResult = {
      pieceId: 'hidden-broken-fn',
      nodes: [{ id: 'hidden-broken-fn', type: 'function', properties: { does: 'API call', handler: 'search-api' } }],
      edges: [
        { id: '__edge_1__', from: 'hidden-broken-fn', to: 'downstream', carries: 'data', error: false },
        { id: '__edge_2__', from: 'hidden-broken-fn', to: 'error-sink', carries: 'error-signal', error: true },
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
      sideEffects: false,
      duration: 1,
    };

    const trace: OperatorTraceResult = {
      pieceId: 'approval-gate',
      nodes: [{ id: 'approval-gate', type: 'gate', properties: { does: 'Approval gate' } }],
      edges: [
        { id: '__edge_yes__', from: 'approval-gate', to: 'on-approved', carries: 'data', error: false },
        { id: '__edge_no__', from: 'approval-gate', to: 'on-rejected', carries: 'data', error: false },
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
    // Should include conditions from outgoing wires
    expect(diagnosis.fix.actions[0].detail.conditions).toBeDefined();
  });

  it('detects stuck gate via gate-suspended event in event log', async () => {
    const test: OperatorTestResult = {
      pieceId: 'wait-gate',
      output: { suspended: true },
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: false,
      duration: 1,
    };

    const trace: OperatorTraceResult = {
      pieceId: 'wait-gate',
      nodes: [{ id: 'wait-gate', type: 'gate', properties: { does: 'Wait gate' } }],
      edges: [
        { id: '__edge_1__', from: 'wait-gate', to: 'next', carries: 'data', error: false },
      ],
    };

    const state: OperatorAppState = {
      grammar: {},
      pieces: [],
      flows: [],
      dataStores: {},
      eventLog: [],
      errors: [],
      // suspendedGates is EMPTY — but event log has the event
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
      sideEffects: false,
      duration: 1,
      error: 'Something went wrong',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'no-err-wire-fn',
      nodes: [{ id: 'no-err-wire-fn', type: 'function', properties: { does: 'Fn without error wire' } }],
      edges: [
        { id: '__edge_1__', from: 'no-err-wire-fn', to: 'downstream', carries: 'data', error: false },
        // NO error wire!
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

    // Both handler-error AND missing-error-wire should be detected
    expect(diagnosis.symptoms.some(s => s.type === 'handler-error')).toBe(true);
    expect(diagnosis.symptoms.some(s => s.type === 'missing-error-wire')).toBe(true);
    // Root cause is handler-error (higher priority)
    expect(diagnosis.rootCause).toBe('handler-error');
    // Fix should include add-wire with error:true for the missing error wire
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
      sideEffects: false,
      duration: 3,
    };

    const trace: OperatorTraceResult = {
      pieceId: 'contract-fn',
      nodes: [{ id: 'contract-fn', type: 'function', properties: { does: 'Contract fn' }, contracts: { input: 'query', output: 'search-results' } }],
      edges: [
        { id: '__edge_1__', from: 'contract-fn', to: 'downstream', carries: 'data', error: false },
        { id: '__edge_2__', from: 'contract-fn', to: 'error-sink', carries: 'error-signal', error: true },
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
      sideEffects: false,
      duration: 1,
    };

    const trace: OperatorTraceResult = {
      pieceId: 'dead-fn',
      nodes: [
        { id: 'dead-fn', type: 'function', properties: { does: 'Dead fn' } },
        { id: 'source', type: 'source', properties: { does: 'Source' } },
      ],
      edges: [
        { id: '__edge_in__', from: 'source', to: 'dead-fn', carries: 'data', error: false },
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

  it('detects store-full when store has 100+ entries', async () => {
    const test: OperatorTestResult = {
      pieceId: 'error-store',
      output: { ok: true },
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: false,
      duration: 2,
    };

    const trace: OperatorTraceResult = {
      pieceId: 'error-store',
      nodes: [
        { id: 'error-store', type: 'store', properties: { does: 'Error store' } },
      ],
      edges: [],
    };

    const entries = Array.from({ length: 150 }, (_, i) => ({ error: `err-${i}` }));
    const state: OperatorAppState = {
      grammar: {},
      pieces: [{ id: 'error-store', type: 'store', does: 'Error store' }],
      flows: [],
      dataStores: { 'error-store': entries },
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
    const diagnosis = await healer.diagnose('error-store');

    expect(diagnosis.symptoms.some(s => s.type === 'store-full')).toBe(true);
    expect(diagnosis.confidence).toBe('high');
    expect(diagnosis.fix.actions[0].type).toBe('clear-store');
  });

  it('detects handler-error AND missing-error-wire simultaneously', async () => {
    const failingTest: OperatorTestResult = {
      pieceId: 'multi-symptom',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: false,
      duration: 1,
      error: 'Handler threw',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'multi-symptom',
      nodes: [{ id: 'multi-symptom', type: 'function', properties: { does: 'Multi' } }],
      edges: [
        { id: '__edge_1__', from: 'multi-symptom', to: 'downstream', carries: 'data', error: false },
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

    // Both symptoms detected
    expect(diagnosis.symptoms.some(s => s.type === 'handler-error')).toBe(true);
    expect(diagnosis.symptoms.some(s => s.type === 'missing-error-wire')).toBe(true);
    // Root cause is handler-error (higher priority)
    expect(diagnosis.rootCause).toBe('handler-error');
    // Fix should include BOTH add-wire AND replace-handler
    expect(diagnosis.fix.actions.some(a => a.type === 'add-wire')).toBe(true);
    expect(diagnosis.fix.actions.some(a => a.type === 'replace-handler')).toBe(true);
  });
});

// ── Fix proposal tests ──────────────────────────────────────

describe('Healer fix proposals', () => {
  it('never proposes add-behavior with default:null', async () => {
    // Any scenario that triggers handler-error should NOT propose add-behavior
    const failingTest: OperatorTestResult = {
      pieceId: 'any-fn',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: false,
      duration: 1,
      error: 'Handler threw',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'any-fn',
      nodes: [{ id: 'any-fn', type: 'function', properties: { does: 'Any' } }],
      edges: [
        { id: '__edge_1__', from: 'any-fn', to: 'sink', carries: 'data', error: false },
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

    // Verify NO add-behavior action with default:null
    for (const action of diagnosis.fix.actions) {
      if (action.type === 'add-behavior') {
        expect((action.detail as any)?.behavior?.type).not.toBe('default');
      }
    }
    // More strictly: no add-behavior at all
    expect(diagnosis.fix.actions.every(a => a.type !== 'add-behavior')).toBe(true);
  });

  it('proposes replace-handler for handler-error (NOT add-behavior)', async () => {
    const failingTest: OperatorTestResult = {
      pieceId: 'handler-fn',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: false,
      duration: 1,
      error: 'Handler threw: TypeError',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'handler-fn',
      nodes: [{ id: 'handler-fn', type: 'function', properties: { does: 'Handler', handler: 'bad' } }],
      edges: [
        { id: '__edge_1__', from: 'handler-fn', to: 'sink', carries: 'data', error: false },
        { id: '__edge_2__', from: 'handler-fn', to: 'err-sink', carries: 'error-signal', error: true },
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

  it('proposes resume-gate for stuck gate with conditions from trace', async () => {
    const trace: OperatorTraceResult = {
      pieceId: 'stuck-gate',
      nodes: [{ id: 'stuck-gate', type: 'gate', properties: { does: 'Stuck' } }],
      edges: [
        { id: '__edge_yes__', from: 'stuck-gate', to: 'on-yes', carries: 'data', error: false },
        { id: '__edge_no__', from: 'stuck-gate', to: 'on-no', carries: 'data', error: false },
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
    expect(diagnosis.fix.description).toContain('stuck-gate');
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
      trace: vi.fn().mockResolvedValue({
        pieceId: 'needs-err-wire',
        nodes: [{ id: 'needs-err-wire', type: 'function', properties: { does: 'Fn' } }],
        edges: [
          { id: '__edge_1__', from: 'needs-err-wire', to: 'sink', carries: 'data', error: false },
          { id: '__edge_2__', from: 'needs-err-wire', to: 'error-sink', carries: 'error-signal', error: true },
        ],
      }),
      test: vi.fn().mockResolvedValue({
        pieceId: 'needs-err-wire',
        output: { ok: true },
        targets: [],
        contract: { declared: '', valid: true },
        sideEffects: false,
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

  it('heals stuck gate (resume-gate) and verifies', async () => {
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
      trace: vi.fn().mockResolvedValue({
        pieceId: 'stuck-gate',
        nodes: [{ id: 'stuck-gate', type: 'gate', properties: { does: 'Gate' } }],
        edges: [],
      }),
      test: vi.fn().mockResolvedValue({
        pieceId: 'stuck-gate',
        output: { resumed: true },
        targets: [],
        contract: { declared: '', valid: true },
        sideEffects: false,
        duration: 1,
      }),
    });

    const healer = new Healer(op);
    const result = await healer.heal(diagnosis);

    expect(result.applied).toBe(true);
    expect(result.verified).toBe(true);
    expect(result.actions[0].success).toBe(true);
    expect(op.resumeGate).toHaveBeenCalledWith('stuck-gate', {}, 'yes');
  });

  it('rolls back when verification fails', async () => {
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

    // Snapshot of the piece before fix
    const snapshotTrace: OperatorTraceResult = {
      pieceId: 'cant-fix-fn',
      nodes: [{ id: 'cant-fix-fn', type: 'function', properties: { does: 'Broken fn', handler: 'bad' } }],
      edges: [
        { id: '__edge_1__', from: 'cant-fix-fn', to: 'sink', carries: 'data', error: false },
      ],
    };

    const op = createMockOperator({
      addWire: vi.fn().mockResolvedValue({
        applied: true,
        changes: { added: ['__edge_err__'], removed: [] },
        errors: [],
        warnings: [],
        state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true },
      }),
      // First trace: snapshot. Second trace: same (for snapshot). Third+: post-rollback.
      trace: vi.fn().mockResolvedValue(snapshotTrace),
      // Test after fix still fails
      test: vi.fn().mockResolvedValue({
        pieceId: 'cant-fix-fn',
        output: null,
        targets: [],
        contract: { declared: '', valid: true },
        sideEffects: false,
        duration: 1,
        error: 'Still broken',
      }),
      removeWire: vi.fn().mockResolvedValue(okEditResult),
      removePiece: vi.fn().mockResolvedValue(okEditResult),
      addPiece: vi.fn().mockResolvedValue(okEditResult),
    });

    const healer = new Healer(op);
    const result = await healer.heal(diagnosis);

    expect(result.verified).toBe(false);
    // Rollback should have been called — verify the sequence
    expect(op.removeWire).toHaveBeenCalled();
    expect(op.removePiece).toHaveBeenCalledWith('cant-fix-fn');
    expect(op.addPiece).toHaveBeenCalled();
  });

  it('returns verified:false for replace-handler actions (agent must fix code)', async () => {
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
      trace: vi.fn().mockResolvedValue({
        pieceId: 'code-broken-fn',
        nodes: [{ id: 'code-broken-fn', type: 'function', properties: { does: 'Fn' } }],
        edges: [],
      }),
      test: vi.fn().mockResolvedValue({
        pieceId: 'code-broken-fn',
        output: null,
        targets: [],
        contract: { declared: '', valid: true },
        sideEffects: false,
        duration: 1,
        error: 'Still broken — handler code unchanged',
      }),
      removePiece: vi.fn().mockResolvedValue(okEditResult),
      addPiece: vi.fn().mockResolvedValue(okEditResult),
    });

    const healer = new Healer(op);
    const result = await healer.heal(diagnosis);

    // replace-handler returns success (note delivered) but verification fails
    expect(result.actions[0].success).toBe(true);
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
      trace: vi.fn().mockResolvedValue({
        pieceId: 'healthy-piece',
        nodes: [{ id: 'healthy-piece', type: 'function', properties: { does: 'Ok' } }],
        edges: [],
      }),
      test: vi.fn().mockResolvedValue({
        pieceId: 'healthy-piece',
        output: { ok: true },
        targets: [],
        contract: { declared: '', valid: true },
        sideEffects: false,
        duration: 1,
      }),
    });

    const healer = new Healer(op);
    const result = await healer.heal(diagnosis);

    expect(result.applied).toBe(true);
    expect(result.verified).toBe(true);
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
      trace: vi.fn().mockResolvedValue({
        pieceId: 'bad-target',
        nodes: [{ id: 'bad-target', type: 'function', properties: { does: 'Fn' } }],
        edges: [],
      }),
      addWire: vi.fn().mockResolvedValue({
        applied: false,
        changes: { added: [], removed: [] },
        errors: [{ message: 'Edge target node not found: nonexistent-sink' }],
        warnings: [],
        state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true },
      }),
    });

    const healer = new Healer(op);
    const result = await healer.heal(diagnosis);

    expect(result.applied).toBe(false);
    expect(result.verified).toBe(false);
    expect(result.actions[0].success).toBe(false);
    expect(result.actions[0].error).toContain('not found');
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
      sideEffects: false,
      duration: 1,
    };

    const trace: OperatorTraceResult = {
      pieceId: 'sig-fn',
      nodes: [{ id: 'sig-fn', type: 'function', properties: { does: 'API call' } }],
      edges: [
        { id: '__edge_1__', from: 'sig-fn', to: 'downstream', carries: 'data', error: false },
        { id: '__edge_2__', from: 'sig-fn', to: 'err-sink', carries: 'error-signal', error: true },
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
      sideEffects: false,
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
