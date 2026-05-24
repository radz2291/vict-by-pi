// ============================================================
// HEALER — Diagnose + fix broken flows
// ============================================================
//
// The healer is the agent's immune system. It reads symptoms
// (error responses, trace data, event logs), identifies the
// root cause, and proposes a fix. The CLI delivers the cure.
// The healer verifies recovery. On failure, it rolls back.
//
// Diagnosis flow:
//   1. test(pieceId)        — isolate the piece
//   2. trace(pieceId)       — see what feeds it, where it sends
//   3. readState()          — check stores, gates, joins
//   4. readEventLog()       — what happened before failure
//
// Key insight: when error wires exist, the processor catches
// handler errors and returns them as normal output (error signal
// objects). The healer must detect these hidden errors.
//
// Fix flow:
//   1. Snapshot piece state before applying fixes
//   2. Apply fix actions via operator
//   3. Re-test the piece
//   4. If test passes → verified, keep the fix
//   5. If test fails → rollback to snapshot, return verified: false
//
// The healer only EXECUTES safe actions (add-wire, resume-gate).
// Other actions (replace-handler, replace-piece, clear-store)
// are notes for the agent — they can't be auto-applied.

import type { Operator } from './operator.js';
import type {
  Diagnosis,
  Symptom,
  SymptomType,
  FixAction,
  HealResult,
  PieceDef,
  OperatorTraceResult,
  OperatorAppState,
} from './types.js';

// ── Helpers ─────────────────────────────────────────────────

/**
 * Detect if a test output is an error signal produced by the processor's
 * error routing (rather than a normal output). When error wires exist,
 * the processor catches handler throws and returns them as:
 * { pieceId, error, payload, timestamp }
 */
function isErrorSignal(output: any): boolean {
  return (
    output !== null
    && output !== undefined
    && typeof output === 'object'
    && typeof output.pieceId === 'string'
    && typeof output.error === 'string'
    && typeof output.timestamp === 'string'
    && 'payload' in output
  );
}

/**
 * Find the most recent event of a given type for a given piece.
 */
function findLatestEvent(
  eventLog: any[],
  type: string,
  pieceId: string,
): any | null {
  for (let i = eventLog.length - 1; i >= 0; i--) {
    const entry = eventLog[i];
    const evt = entry?.event ?? entry;
    if (
      evt?.type === type
      && (evt?.nodeId === pieceId || evt?.gateId === pieceId || evt?.pieceId === pieceId)
    ) {
      return entry;
    }
  }
  return null;
}

/**
 * Find the nearest store piece that could serve as an error target.
 * If no store exists, return a suggestion name for the agent to create.
 */
function findOrCreateErrorTarget(
  traceResult: OperatorTraceResult,
  state: OperatorAppState,
): string {
  // 1. Check if there's already a store in the trace neighborhood
  const storeNode = traceResult.nodes?.find(n => n.type === 'store');
  if (storeNode) return storeNode.id;

  // 2. Check if there's a store in the full state
  const storeNames = Object.keys(state.dataStores ?? {});
  if (storeNames.length > 0) return storeNames[0];

  // 3. No store exists — return a suggestion name
  return 'error-store';
}

// ── Healer class ────────────────────────────────────────────

export class Healer {
  constructor(private operator: Operator) {}

  // ── Diagnose ──────────────────────────────────────────────

  async diagnose(pieceId: string): Promise<Diagnosis> {
    const symptoms: Symptom[] = [];

    // 1. Test the piece in isolation
    const testResult = await this.operator.test(pieceId, {});

    // 2. Trace the piece — graph neighborhood
    const traceResult = await this.operator.trace(pieceId);

    // 3. Read full state — stores, pieces, suspended gates
    const state = await this.operator.readState();

    // 4. Read event log — recent errors, suspensions
    const eventLog = await this.operator.readEventLog();

    // ── Symptom detection ───────────────────────────────────

    const pieceNode = traceResult.nodes?.find(n => n.id === pieceId);

    // A. Handler error: test returned an explicit error
    if (testResult.error) {
      symptoms.push({
        type: 'handler-error',
        pieceId,
        detail: testResult.error,
        evidence: { testOutput: testResult.output, testError: testResult.error },
      });
    }

    // B. Handler error (hidden): output IS an error signal.
    //    The processor caught the error and returned it as normal output
    //    because error wires exist.
    if (!testResult.error && isErrorSignal(testResult.output)) {
      symptoms.push({
        type: 'handler-error',
        pieceId,
        detail: `Handler threw: "${testResult.output.error}" (caught by error wire)`,
        evidence: { errorSignal: testResult.output },
      });
    }

    // C. Contract mismatch: test returned contract validation failure
    if (testResult.contract && !testResult.contract.valid) {
      symptoms.push({
        type: 'contract-mismatch',
        pieceId,
        detail: `Contract '${testResult.contract.declared}' validation failed: ${testResult.contract.errors?.join(', ') ?? 'unknown'}`,
        evidence: { contract: testResult.contract },
      });
    }

    // D. Gate stuck: piece is a gate AND currently suspended
    if (pieceNode?.type === 'gate') {
      const isSuspended = state.suspendedGates?.includes(pieceId) ?? false;
      const suspendedEvent = findLatestEvent(eventLog, 'gate-suspended', pieceId);

      if (isSuspended || suspendedEvent) {
        // Find what conditions the gate's outgoing wires have
        const conditions = traceResult.edges
          .filter(e => e.from === pieceId)
          .map(e => ({
            to: e.to,
            condition: (e as any).condition ?? null,
          }));

        symptoms.push({
          type: 'gate-stuck',
          pieceId,
          detail: `Gate '${pieceId}' is suspended — awaiting resume`,
          evidence: {
            conditions,
            suspendedEvent,
            isSuspended,
          },
        });
      }
    }

    // E. Missing error wire: piece can fail but has no error wire
    if (pieceNode && ['function', 'external'].includes(pieceNode.type)) {
      const outgoingError = traceResult.edges.filter(e => e.from === pieceId && e.error);
      const outgoingNormal = traceResult.edges.filter(e => e.from === pieceId && !e.error);

      const hasHandlerError = testResult.error || isErrorSignal(testResult.output);
      if (hasHandlerError && outgoingNormal.length > 0 && outgoingError.length === 0) {
        symptoms.push({
          type: 'missing-error-wire',
          pieceId,
          detail: `Piece '${pieceId}' throws but has no error wire — failures go nowhere`,
          evidence: {
            outgoingEdges: outgoingNormal.map(e => ({ to: e.to, carries: e.carries })),
            testError: testResult.error ?? testResult.output?.error,
          },
        });
      }
    }

    // F. Dead letter: piece receives data but produces nothing
    const incomingEdges = traceResult.edges.filter(e => e.to === pieceId);
    if (
      incomingEdges.length > 0
      && !testResult.error
      && !isErrorSignal(testResult.output)
      && (testResult.output === undefined || testResult.output === null)
      && testResult.targets.length === 0
    ) {
      symptoms.push({
        type: 'dead-letter',
        pieceId,
        detail: `Piece '${pieceId}' receives data but produces no output and no errors`,
        evidence: { testOutput: testResult.output, incomingEdges: incomingEdges.length },
      });
    }

    // G. Store full: check state for stores with many entries
    if (pieceNode?.type === 'store' || pieceNode?.properties?.behavior === 'write') {
      const storeName = pieceId;
      const entries = state.dataStores?.[storeName];
      if (Array.isArray(entries) && entries.length >= 100) {
        symptoms.push({
          type: 'store-full',
          pieceId: storeName,
          detail: `Store '${storeName}' has ${entries.length} entries`,
          evidence: { storeName, entryCount: entries.length },
        });
      }
    }

    // H. Join timeout: check event log for join-related errors
    if (pieceNode?.type === 'join') {
      const joinError = findLatestEvent(eventLog, 'node-error', pieceId);
      if (joinError) {
        symptoms.push({
          type: 'join-timeout',
          pieceId,
          detail: `Join '${pieceId}' encountered error: ${joinError.event?.error ?? 'unknown'}`,
          evidence: { event: joinError },
        });
      }
    }

    // ── Build diagnosis ──────────────────────────────────────

    return this.buildDiagnosis(pieceId, symptoms, traceResult, state);
  }

  // ── Heal ──────────────────────────────────────────────────

  async heal(diagnosis: Diagnosis): Promise<HealResult> {
    const actionResults: HealResult['actions'] = [];

    // Snapshot the piece state before applying any fix
    const pieceSnapshot = await this.snapshotPiece(diagnosis.pieceId);
    const connectedWires = await this.snapshotWires(diagnosis.pieceId);

    // Apply each fix action
    for (const action of diagnosis.fix.actions) {
      const result = await this.applyAction(action);
      actionResults.push(result);
    }

    const allApplied = actionResults.every(r => r.success);

    // Verify by re-testing
    let postFixTest: any = undefined;
    let verified = false;

    if (allApplied) {
      const retest = await this.operator.test(diagnosis.pieceId, {});
      postFixTest = {
        output: retest.output,
        error: retest.error,
        contract: retest.contract,
      };

      verified = !retest.error
        && (retest.contract?.valid ?? true)
        && !isErrorSignal(retest.output);
    }

    // Rollback if verification failed AND we applied changes
    if (!verified && actionResults.some(r => r.success)) {
      await this.rollback(diagnosis.pieceId, pieceSnapshot, connectedWires);
    }

    return {
      applied: allApplied,
      verified,
      diagnosis,
      actions: actionResults,
      postFixTest,
    };
  }

  // ── Private: build diagnosis from symptoms ────────────────

  private buildDiagnosis(
    pieceId: string,
    symptoms: Symptom[],
    traceResult: OperatorTraceResult,
    state: OperatorAppState,
  ): Diagnosis {
    if (symptoms.length === 0) {
      return {
        pieceId,
        symptoms: [],
        rootCause: 'no-issue-detected',
        fix: { description: 'No fix needed — piece appears healthy', actions: [], risk: 'safe' },
        confidence: 'low',
      };
    }

    const priority: SymptomType[] = [
      'handler-error',
      'gate-stuck',
      'missing-error-wire',
      'contract-mismatch',
      'join-timeout',
      'store-full',
      'dead-letter',
    ];

    const ranked = [...symptoms].sort(
      (a, b) => priority.indexOf(a.type) - priority.indexOf(b.type),
    );

    const primary = ranked[0];
    const hasHandlerError = symptoms.some(s => s.type === 'handler-error');
    const hasMissingErrorWire = symptoms.some(s => s.type === 'missing-error-wire');

    switch (primary.type) {
      case 'handler-error': {
        const actions: FixAction[] = [];

        // If no error wire exists, add one first
        if (hasMissingErrorWire) {
          const errorStore = findOrCreateErrorTarget(traceResult, state);
          actions.push({
            type: 'add-wire',
            pieceId,
            detail: {
              from: pieceId,
              to: errorStore,
              carries: 'error-signal',
              error: true,
            },
          });
        }

        // Note that the handler code needs fixing
        actions.push({
          type: 'replace-handler',
          pieceId,
          detail: {
            note: `Handler on '${pieceId}' throws: "${primary.detail}". Fix the handler source code.`,
            error: primary.evidence?.testError ?? primary.evidence?.errorSignal?.error,
          },
        });

        return {
          pieceId,
          symptoms,
          rootCause: 'handler-error',
          fix: {
            description: `Handler on '${pieceId}' throws: "${primary.detail}"`,
            actions,
            risk: hasMissingErrorWire ? 'safe' : 'moderate',
          },
          confidence: 'high',
        };
      }

      case 'gate-stuck': {
        const conditions = primary.evidence?.conditions ?? [];
        const conditionList = conditions
          .map((c: any) => `"${c.condition ?? 'default'}" → ${c.to}`)
          .join(', ');

        return {
          pieceId,
          symptoms,
          rootCause: 'gate-stuck',
          fix: {
            description: `Resume stuck gate '${pieceId}'. Available conditions: ${conditionList}`,
            actions: [
              {
                type: 'resume-gate',
                pieceId,
                detail: {
                  note: `Gate '${pieceId}' is suspended. Resume with a condition to continue the flow.`,
                  conditions,
                },
              },
            ],
            risk: 'safe',
          },
          confidence: 'high',
        };
      }

      case 'missing-error-wire': {
        const errorTarget = findOrCreateErrorTarget(traceResult, state);

        return {
          pieceId,
          symptoms,
          rootCause: 'missing-error-wire',
          fix: {
            description: `Add error wire from '${pieceId}' to '${errorTarget}'`,
            actions: [
              {
                type: 'add-wire',
                pieceId,
                detail: {
                  from: pieceId,
                  to: errorTarget,
                  carries: 'error-signal',
                  error: true,
                },
              },
            ],
            risk: 'safe',
          },
          confidence: 'high',
        };
      }

      case 'contract-mismatch': {
        return {
          pieceId,
          symptoms,
          rootCause: 'contract-mismatch',
          fix: {
            description: `Contract mismatch on '${pieceId}': ${primary.detail}`,
            actions: [
              {
                type: 'replace-piece',
                pieceId,
                detail: {
                  note: `Input/output contracts may not match the data flowing through this piece.`,
                  contractFix: primary.evidence?.contract,
                },
              },
            ],
            risk: 'moderate',
          },
          confidence: 'medium',
        };
      }

      case 'store-full': {
        return {
          pieceId,
          symptoms,
          rootCause: 'store-full',
          fix: {
            description: `Clear store '${primary.pieceId}' (${primary.evidence?.entryCount ?? 'many'} entries)`,
            actions: [
              {
                type: 'clear-store',
                pieceId: primary.pieceId,
                detail: { storeName: primary.pieceId },
              },
            ],
            risk: 'destructive',
          },
          confidence: 'high',
        };
      }

      case 'join-timeout': {
        return {
          pieceId,
          symptoms,
          rootCause: 'join-timeout',
          fix: {
            description: `Join '${pieceId}' failed — check upstream fan and source for errors`,
            actions: [],
            risk: 'safe',
          },
          confidence: 'medium',
        };
      }

      case 'dead-letter': {
        return {
          pieceId,
          symptoms,
          rootCause: 'dead-letter',
          fix: {
            description: `Dead letter at '${pieceId}' — receives data but produces no output`,
            actions: [
              {
                type: 'replace-handler',
                pieceId,
                detail: {
                  note: `Piece receives data but produces nothing. Add a handler or behavior to process input.`,
                },
              },
            ],
            risk: 'moderate',
          },
          confidence: 'medium',
        };
      }

      default: {
        return {
          pieceId,
          symptoms,
          rootCause: 'unknown',
          fix: {
            description: 'Unknown issue — manual investigation needed',
            actions: [],
            risk: 'safe',
          },
          confidence: 'low',
        };
      }
    }
  }

  // ── Private: apply a single fix action ────────────────────

  private async applyAction(
    action: FixAction,
  ): Promise<{ action: FixAction; success: boolean; error?: string }> {
    try {
      switch (action.type) {
        case 'replace-handler': {
          // replace-handler is a NOTE to the agent — the healer can't actually
          // write handler code. Return success=true so the diagnosis is marked
          // as "action needed but healer can't do it automatically."
          return {
            action,
            success: true,
          };
        }

        case 'add-wire': {
          const result = await this.operator.addWire({
            from: action.detail.from,
            to: action.detail.to,
            carries: action.detail.carries ?? 'error-signal',
            error: action.detail.error ?? false,
            condition: action.detail.condition,
          });
          return {
            action,
            success: result.applied,
            error: result.applied ? undefined : result.errors.map(e => e.message).join('; '),
          };
        }

        case 'remove-wire': {
          const result = await this.operator.removeWire(
            action.detail.from,
            action.detail.to,
          );
          return {
            action,
            success: result.applied,
            error: result.applied ? undefined : result.errors.map(e => e.message).join('; '),
          };
        }

        case 'replace-piece': {
          // Same as replace-handler — note to the agent
          return { action, success: true };
        }

        case 'clear-store': {
          // No direct clear-store endpoint — note to the agent
          return { action, success: true };
        }

        case 'resume-gate': {
          const conditions = action.detail?.conditions ?? [];
          const firstCondition = conditions[0];

          if (firstCondition?.condition) {
            const result = await this.operator.resumeGate(
              action.pieceId,
              {},
              firstCondition.condition,
            );
            return {
              action,
              success: result.resumed,
              error: result.error,
            };
          }

          // Resume without condition
          const result = await this.operator.resumeGate(action.pieceId, {});
          return {
            action,
            success: result.resumed,
            error: result.error,
          };
        }

        default:
          return { action, success: false, error: `Unknown action type: ${(action as any).type}` };
      }
    } catch (err: any) {
      return { action, success: false, error: err.message ?? String(err) };
    }
  }

  // ── Snapshot helpers ──────────────────────────────────────

  private async snapshotPiece(pieceId: string): Promise<PieceDef | null> {
    const trace = await this.operator.trace(pieceId);
    if (trace.error || !trace.nodes) return null;
    const node = trace.nodes.find(n => n.id === pieceId);
    if (!node) return null;

    const def: PieceDef = {
      id: node.id,
      type: node.type,
      does: node.properties?.does ?? '',
    };
    if (node.contracts?.input) def.input = node.contracts.input;
    if (node.contracts?.output) def.output = node.contracts.output;
    if (node.properties?.handler) def.handler = node.properties.handler;
    if (node.properties?.behavior) {
      const fields: Record<string, any> = {};
      for (const [key, value] of Object.entries(node.properties)) {
        if (['does', 'handler', 'behavior', 'input', 'output'].includes(key)) continue;
        fields[key] = value;
      }
      def.behavior = { type: node.properties.behavior, fields };
    }
    return def;
  }

  private async snapshotWires(
    pieceId: string,
  ): Promise<Array<{ from: string; to: string; carries?: string; error?: boolean }>> {
    const trace = await this.operator.trace(pieceId);
    if (trace.error || !trace.edges) return [];

    return trace.edges
      .filter(e => e.from === pieceId || e.to === pieceId)
      .map(e => ({
        from: e.from,
        to: e.to,
        carries: e.carries,
        error: e.error,
      }));
  }

  // ── Rollback ──────────────────────────────────────────────

  private async rollback(
    pieceId: string,
    snapshot: PieceDef | null,
    wires: Array<{ from: string; to: string; carries?: string; error?: boolean }>,
  ): Promise<void> {
    if (!snapshot) return;

    // Remove current wires
    for (const wire of wires) {
      await this.operator.removeWire(wire.from, wire.to).catch(() => {});
    }

    // Remove the broken piece
    await this.operator.removePiece(pieceId).catch(() => {});

    // Re-add the original piece
    await this.operator.addPiece(snapshot).catch(() => {});

    // Re-add original wires
    for (const wire of wires) {
      await this.operator.addWire({
        from: wire.from,
        to: wire.to,
        carries: wire.carries ?? 'data',
        error: wire.error,
      }).catch(() => {});
    }
  }
}
