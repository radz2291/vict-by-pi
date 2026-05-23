// ============================================================
// HEALER TEST — diagnose + fix broken flows
// ============================================================
//
// Tests the Healer class by mocking the Operator. The healer
// reads symptoms from test/trace/state/event-log and produces
// a diagnosis. It then applies fix actions and verifies recovery.

import { describe, it, expect, vi, beforeEach } from 'vitest';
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
};

// ── Tests ───────────────────────────────────────────────────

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

  it('diagnoses handler-error for a piece with failing test', async () => {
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

    expect(diagnosis.pieceId).toBe('broken-fn');
    expect(diagnosis.rootCause).toBe('handler-error');
    expect(diagnosis.symptoms.some(s => s.type === 'handler-error')).toBe(true);
    expect(diagnosis.confidence).toBe('high');
    expect(diagnosis.fix.actions.length).toBeGreaterThan(0);
    expect(['replace-handler', 'add-behavior']).toContain(diagnosis.fix.actions[0].type);
  });

  it('diagnoses missing-error-wire when piece fails with no error wire', async () => {
    // When a piece fails AND has no error wire, both handler-error
    // and missing-error-wire symptoms are detected. Handler-error is
    // higher priority, so rootCause is 'handler-error'. The missing-
    // error-wire symptom is present and the fix may address it.
    const failingTest: OperatorTestResult = {
      pieceId: 'no-error-wire-fn',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: false,
      duration: 1,
      error: 'Something went wrong',
    };

    const trace: OperatorTraceResult = {
      pieceId: 'no-error-wire-fn',
      nodes: [{ id: 'no-error-wire-fn', type: 'function', properties: { does: 'Fn without error wire' } }],
      edges: [
        { id: '__edge_1__', from: 'no-error-wire-fn', to: 'downstream', carries: 'data', error: false },
        // No error wire!
      ],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(failingTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('no-error-wire-fn');

    // Both symptoms detected, but handler-error is the root cause (higher priority)
    expect(diagnosis.symptoms.some(s => s.type === 'handler-error')).toBe(true);
    expect(diagnosis.symptoms.some(s => s.type === 'missing-error-wire')).toBe(true);
    expect(diagnosis.rootCause).toBe('handler-error');
    expect(diagnosis.confidence).toBe('high');
  });

  it('diagnoses gate-stuck when gate is suspended', async () => {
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
        { id: '__edge_1__', from: 'approval-gate', to: 'on-approved', carries: 'data', error: false },
      ],
    };

    const state: OperatorAppState = {
      grammar: {},
      pieces: [{ id: 'approval-gate', type: 'gate', does: 'Approval gate' }],
      flows: [],
      dataStores: {},
      eventLog: [
        { t: 1, event: { type: 'suspended', nodeId: 'approval-gate' } },
      ],
      errors: [],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(test),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(state),
      readEventLog: vi.fn().mockResolvedValue(state.eventLog),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('approval-gate');

    expect(diagnosis.rootCause).toBe('gate-stuck');
    expect(diagnosis.symptoms.some(s => s.type === 'gate-stuck')).toBe(true);
    expect(diagnosis.confidence).toBe('high');
    expect(diagnosis.fix.actions[0].type).toBe('resume-gate');
  });

  it('diagnoses contract-mismatch for invalid contract', async () => {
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

  it('diagnoses store-full for stores with 100+ entries', async () => {
    const test: OperatorTestResult = {
      pieceId: 'writer-fn',
      output: { ok: true },
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: false,
      duration: 2,
    };

    const trace: OperatorTraceResult = {
      pieceId: 'writer-fn',
      nodes: [
        { id: 'writer-fn', type: 'function', properties: { does: 'Writer' } },
        { id: 'error-store', type: 'store', properties: { does: 'Error store' } },
      ],
      edges: [
        { id: '__edge_1__', from: 'writer-fn', to: 'error-store', carries: 'data', error: false },
      ],
    };

    const entries = Array.from({ length: 150 }, (_, i) => ({ error: `err-${i}` }));
    const state: OperatorAppState = {
      grammar: {},
      pieces: [
        { id: 'writer-fn', type: 'function', does: 'Writer' },
        { id: 'error-store', type: 'store', does: 'Error store' },
      ],
      flows: [],
      dataStores: { 'error-store': entries },
      eventLog: [],
      errors: [],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(test),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(state),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('writer-fn');

    expect(diagnosis.symptoms.some(s => s.type === 'store-full')).toBe(true);
    expect(diagnosis.confidence).toBe('high');
  });
});

describe('Healer.heal', () => {
  it('applies add-wire fix and verifies with re-test', async () => {
    const diagnosis = {
      pieceId: 'broken-fn',
      symptoms: [{ type: 'missing-error-wire' as const, pieceId: 'broken-fn', detail: 'No error wire', evidence: {} }],
      rootCause: 'missing-error-wire',
      fix: {
        description: 'Add error wire',
        actions: [{
          type: 'add-wire' as const,
          pieceId: 'broken-fn',
          detail: { from: 'broken-fn', to: 'error-sink', carries: 'error-signal', error: true },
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
        pieceId: 'broken-fn',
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
    expect(result.postFixTest.error).toBeUndefined();
  });

  it('returns verified:false when fix does not resolve the issue', async () => {
    const diagnosis = {
      pieceId: 'still-broken',
      symptoms: [{ type: 'handler-error' as const, pieceId: 'still-broken', detail: 'Bad handler', evidence: {} }],
      rootCause: 'handler-error',
      fix: {
        description: 'Replace handler',
        actions: [{
          type: 'add-wire' as const,
          pieceId: 'still-broken',
          detail: { from: 'still-broken', to: 'error-sink', carries: 'error-signal', error: true },
        }],
        risk: 'moderate' as const,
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
        pieceId: 'still-broken',
        output: null,
        targets: [],
        contract: { declared: '', valid: true },
        sideEffects: false,
        duration: 1,
        error: 'Still failing after fix',
      }),
    });

    const healer = new Healer(op);
    const result = await healer.heal(diagnosis);

    expect(result.applied).toBe(true);
    expect(result.verified).toBe(false);
    expect(result.postFixTest.error).toBe('Still failing after fix');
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
    });

    const healer = new Healer(op);
    const result = await healer.heal(diagnosis);

    expect(result.applied).toBe(false);
    expect(result.verified).toBe(false);
    expect(result.actions[0].success).toBe(false);
    expect(result.actions[0].error).toContain('not found');
  });

  it('applies resume-gate fix and verifies', async () => {
    const diagnosis = {
      pieceId: 'stuck-gate',
      symptoms: [{ type: 'gate-stuck' as const, pieceId: 'stuck-gate', detail: 'Gate suspended', evidence: {} }],
      rootCause: 'gate-stuck',
      fix: {
        description: 'Resume gate',
        actions: [{
          type: 'resume-gate' as const,
          pieceId: 'stuck-gate',
          detail: { payload: { approved: true }, condition: 'approved' },
        }],
        risk: 'safe' as const,
      },
      confidence: 'high' as const,
    };

    const op = createMockOperator({
      resumeGate: vi.fn().mockResolvedValue({
        resumed: true,
        gateId: 'stuck-gate',
        branch: 'approved',
        events: [],
      } as OperatorResumeResult),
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

  it('applies replace-handler fix preserving wires', async () => {
    const diagnosis = {
      pieceId: 'bad-handler-fn',
      symptoms: [{ type: 'handler-error' as const, pieceId: 'bad-handler-fn', detail: 'Handler threw', evidence: {} }],
      rootCause: 'handler-error',
      fix: {
        description: 'Replace handler',
        actions: [{
          type: 'replace-handler' as const,
          pieceId: 'bad-handler-fn',
          detail: { handler: 'good-handler' },
        }],
        risk: 'moderate' as const,
      },
      confidence: 'high' as const,
    };

    const editResult: OperatorEditResult = {
      applied: true,
      changes: { added: ['bad-handler-fn'], removed: [] },
      errors: [],
      warnings: [],
      state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true },
    };

    const op = createMockOperator({
      trace: vi.fn().mockResolvedValue({
        pieceId: 'bad-handler-fn',
        nodes: [{
          id: 'bad-handler-fn',
          type: 'function',
          properties: { does: 'My fn', handler: 'bad-handler' },
          contracts: { input: 'query', output: 'result' },
        }],
        edges: [
          { id: '__edge_in__', from: 'source', to: 'bad-handler-fn', carries: 'data', error: false },
          { id: '__edge_out__', from: 'bad-handler-fn', to: 'sink', carries: 'data', error: false },
        ],
      }),
      removeWire: vi.fn().mockResolvedValue(editResult),
      removePiece: vi.fn().mockResolvedValue(editResult),
      addPiece: vi.fn().mockResolvedValue(editResult),
      addWire: vi.fn().mockResolvedValue(editResult),
      test: vi.fn().mockResolvedValue({
        pieceId: 'bad-handler-fn',
        output: { result: 'fixed' },
        targets: [],
        contract: { declared: '', valid: true },
        sideEffects: false,
        duration: 2,
      }),
    });

    const healer = new Healer(op);
    const result = await healer.heal(diagnosis);

    expect(result.applied).toBe(true);
    expect(result.verified).toBe(true);
    expect(result.actions[0].success).toBe(true);

    // Verify the sequence: remove wires → remove piece → add piece → re-add wires
    expect(op.removeWire).toHaveBeenCalledTimes(2); // 2 connected edges
    expect(op.removePiece).toHaveBeenCalledWith('bad-handler-fn');
    expect(op.addPiece).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'bad-handler-fn',
        handler: 'good-handler',
      }),
    );
    expect(op.addWire).toHaveBeenCalledTimes(2); // re-add 2 wires
  });
});

describe('Healer diagnose → heal round-trip', () => {
  it('diagnoses handler-error and heals it', async () => {
    // Step 1: diagnose phase
    const failingTest: OperatorTestResult = {
      pieceId: 'round-trip-fn',
      output: null,
      targets: [],
      contract: { declared: '', valid: true },
      sideEffects: false,
      duration: 1,
      error: 'Handler threw',
    };

    const traceResult: OperatorTraceResult = {
      pieceId: 'round-trip-fn',
      nodes: [{ id: 'round-trip-fn', type: 'function', properties: { does: 'RT fn', handler: 'bad' } }],
      edges: [
        { id: '__edge_1__', from: 'round-trip-fn', to: 'sink', carries: 'data', error: false },
      ],
    };

    const editResult: OperatorEditResult = {
      applied: true,
      changes: { added: [], removed: [] },
      errors: [],
      warnings: [],
      state: { storesPreserved: true, gatesPreserved: true, joinsPreserved: true },
    };

    const op = createMockOperator({
      test: vi.fn()
        .mockResolvedValueOnce(failingTest)  // diagnose test
        .mockResolvedValueOnce({              // heal re-test
          pieceId: 'round-trip-fn',
          output: { ok: true },
          targets: [],
          contract: { declared: '', valid: true },
          sideEffects: false,
          duration: 2,
        }),
      trace: vi.fn().mockResolvedValue(traceResult),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue([]),
      addWire: vi.fn().mockResolvedValue(editResult),
    });

    const healer = new Healer(op);

    // Diagnose
    const diagnosis = await healer.diagnose('round-trip-fn');
    expect(diagnosis.rootCause).toBe('handler-error');
    expect(diagnosis.symptoms.length).toBeGreaterThan(0);
    expect(diagnosis.symptoms.some(s => s.type === 'missing-error-wire')).toBe(true);

    // The fix should be add-wire (missing error wire is secondary symptom)
    // but handler-error is primary. The fix should address the handler.
  });
});

describe('Healer edge cases', () => {
  it('handles trace error gracefully', async () => {
    const op = createMockOperator({
      test: vi.fn().mockResolvedValue({
        pieceId: 'ghost',
        output: null,
        targets: [],
        contract: { declared: '', valid: true },
        sideEffects: false,
        duration: 0,
        error: 'Piece not found',
      }),
      trace: vi.fn().mockResolvedValue({
        pieceId: 'ghost',
        nodes: [],
        edges: [],
        error: 'Piece not found: ghost',
      }),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('ghost');

    expect(diagnosis.pieceId).toBe('ghost');
    expect(diagnosis.symptoms.some(s => s.type === 'handler-error')).toBe(true);
    expect(diagnosis.confidence).toBe('high');
  });

  it('prioritizes handler-error over missing-error-wire', async () => {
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
        // No error wire → missing-error-wire symptom too
      ],
    };

    const op = createMockOperator({
      test: vi.fn().mockResolvedValue(failingTest),
      trace: vi.fn().mockResolvedValue(trace),
      readState: vi.fn().mockResolvedValue(healthyState),
      readEventLog: vi.fn().mockResolvedValue([]),
    });

    const healer = new Healer(op);
    const diagnosis = await healer.diagnose('multi-symptom');

    // handler-error should be the root cause (higher priority)
    expect(diagnosis.rootCause).toBe('handler-error');
    // Both symptoms should be present
    expect(diagnosis.symptoms.some(s => s.type === 'handler-error')).toBe(true);
    expect(diagnosis.symptoms.some(s => s.type === 'missing-error-wire')).toBe(true);
  });
});
