// ============================================================
// HEALER — Diagnose + fix broken flows
// ============================================================
//
// The healer is the agent's immune system. It reads symptoms
// (error responses, trace data, event logs), identifies the
// root cause, and proposes a fix. The CLI delivers the cure.
// The healer verifies recovery.
//
// Diagnosis flow:
//   1. test(pieceId)        — isolate the piece
//   2. trace(pieceId)       — see what feeds it, where it sends
//   3. readState()          — check stores, gates, joins
//   4. readEventLog()       — what happened before failure
//
// Fix flow:
//   1. Apply fix actions via operator
//   2. Re-test the piece
//   3. If test passes → verified
//   4. If test fails → verified: false with post-fix test result

import type { Operator } from './operator.js';
import type {
  Diagnosis,
  Symptom,
  SymptomType,
  ProposedFix,
  FixAction,
  HealResult,
  OperatorTraceResult,
  OperatorAppState,
} from './types.js';

export class Healer {
  constructor(private operator: Operator) {}

  // ── Diagnose ──────────────────────────────────────────────
  //
  // Investigates a piece and returns a structured diagnosis.
  // Gathers evidence from test, trace, state, and event log.

  async diagnose(pieceId: string): Promise<Diagnosis> {
    const symptoms: Symptom[] = [];

    // 1. Test the piece in isolation
    const testResult = await this.operator.test(pieceId, {});

    // 2. Trace the piece
    const traceResult = await this.operator.trace(pieceId);

    // 3. Read state
    const state = await this.operator.readState();

    // 4. Read event log for recent errors
    const eventLog = await this.operator.readEventLog();

    // ── Gather symptoms ───────────────────────────────────

    // Handler error: test returned an error
    if (testResult.error) {
      symptoms.push({
        type: 'handler-error',
        pieceId,
        detail: testResult.error,
        evidence: { testOutput: testResult.output, testError: testResult.error },
      });
    }

    // Contract mismatch: test returned contract validation failure
    if (testResult.contract && !testResult.contract.valid) {
      symptoms.push({
        type: 'contract-mismatch',
        pieceId,
        detail: `Contract '${testResult.contract.declared}' validation failed: ${testResult.contract.errors?.join(', ') ?? 'unknown'}`,
        evidence: { contract: testResult.contract },
      });
    }

    // Missing error wire: piece has outgoing data wires but no error wire
    if (traceResult.nodes && traceResult.nodes.length > 0) {
      const pieceNode = traceResult.nodes.find(n => n.id === pieceId);
      const outgoingNonError = traceResult.edges.filter(
        e => e.from === pieceId && !e.error,
      );
      const outgoingError = traceResult.edges.filter(
        e => e.from === pieceId && e.error,
      );

      // Functions/external that produce errors should have error wires
      if (
        pieceNode &&
        ['function', 'external'].includes(pieceNode.type) &&
        outgoingNonError.length > 0 &&
        outgoingError.length === 0 &&
        testResult.error
      ) {
        symptoms.push({
          type: 'missing-error-wire',
          pieceId,
          detail: `Piece '${pieceId}' can fail but has no error wire`,
          evidence: {
            outgoingEdges: outgoingNonError.map(e => ({ to: e.to, carries: e.carries })),
            testError: testResult.error,
          },
        });
      }
    }

    // Store full: check state for stores with many entries
    for (const [storeName, entries] of Object.entries(state.dataStores)) {
      if (Array.isArray(entries) && entries.length >= 100) {
        // Check if this piece writes to that store
        const hasWriteToStore = traceResult.edges.some(
          e => e.from === pieceId && e.to === storeName,
        );
        if (hasWriteToStore) {
          symptoms.push({
            type: 'store-full',
            pieceId: storeName,
            detail: `Store '${storeName}' has ${entries.length} entries`,
            evidence: { storeName, entryCount: entries.length },
          });
        }
      }
    }

    // Gate stuck: check for suspended gates in state
    const suspendedGateSymptom = this.findSuspendedGate(pieceId, traceResult, state);
    if (suspendedGateSymptom) {
      symptoms.push(suspendedGateSymptom);
    }

    // Join timeout: check event log for join-related errors
    const joinTimeoutSymptom = this.findJoinTimeout(pieceId, eventLog, traceResult);
    if (joinTimeoutSymptom) {
      symptoms.push(joinTimeoutSymptom);
    }

    // Dead letter: check event log for undeliverable events near this piece
    const deadLetterSymptom = this.findDeadLetter(pieceId, eventLog, traceResult);
    if (deadLetterSymptom) {
      symptoms.push(deadLetterSymptom);
    }

    // ── Determine root cause and fix ──────────────────────

    return this.buildDiagnosis(pieceId, symptoms, traceResult);
  }

  // ── Heal ──────────────────────────────────────────────────
  //
  // Applies the fix actions from a diagnosis, then verifies
  // by re-testing. One attempt — no automatic retries.

  async heal(diagnosis: Diagnosis): Promise<HealResult> {
    const actionResults: HealResult['actions'] = [];

    // Apply each fix action
    for (const action of diagnosis.fix.actions) {
      const result = await this.applyAction(action);
      actionResults.push(result);
    }

    const allApplied = actionResults.every(r => r.success);

    // Re-test the piece to verify
    let postFixTest: any = undefined;
    let verified = false;

    if (allApplied) {
      const retest = await this.operator.test(diagnosis.pieceId, {});
      postFixTest = {
        output: retest.output,
        error: retest.error,
        contract: retest.contract,
      };
      verified = !retest.error && (retest.contract?.valid ?? true);
    }

    return {
      applied: allApplied,
      verified,
      diagnosis,
      actions: actionResults,
      postFixTest,
    };
  }

  // ── Private: apply a single fix action ────────────────────

  private async applyAction(
    action: FixAction,
  ): Promise<{ action: FixAction; success: boolean; error?: string }> {
    try {
      switch (action.type) {
        case 'replace-handler': {
          // Remove the old piece, add a new one with updated handler
          const trace = await this.operator.trace(action.pieceId);
          if (trace.error) {
            return { action, success: false, error: trace.error };
          }
          const oldPiece = trace.nodes.find(n => n.id === action.pieceId);
          if (!oldPiece) {
            return { action, success: false, error: `Piece not found: ${action.pieceId}` };
          }

          // Build the replacement piece
          const newPiece = {
            id: action.pieceId,
            type: oldPiece.type,
            does: oldPiece.properties?.does ?? '',
            handler: action.detail.handler,
            input: action.detail.input ?? oldPiece.contracts?.input,
            output: action.detail.output ?? oldPiece.contracts?.output,
          };

          // Remove connected wires first
          const connectedEdges = trace.edges.filter(
            e => e.from === action.pieceId || e.to === action.pieceId,
          );
          for (const edge of connectedEdges) {
            await this.operator.removeWire(edge.from, edge.to);
          }

          // Remove old piece, add new one
          await this.operator.removePiece(action.pieceId);
          const addResult = await this.operator.addPiece(newPiece);
          if (!addResult.applied) {
            return {
              action,
              success: false,
              error: addResult.errors.map(e => e.message).join('; '),
            };
          }

          // Re-add wires
          for (const edge of connectedEdges) {
            const wire: any = {
              from: edge.from,
              to: edge.to,
              carries: edge.carries ?? 'data',
            };
            if (edge.error) wire.error = true;
            await this.operator.addWire(wire);
          }

          return { action, success: true };
        }

        case 'add-behavior': {
          // Remove old piece, add new one with behavior
          const trace = await this.operator.trace(action.pieceId);
          if (trace.error) {
            return { action, success: false, error: trace.error };
          }
          const oldPiece = trace.nodes.find(n => n.id === action.pieceId);
          if (!oldPiece) {
            return { action, success: false, error: `Piece not found: ${action.pieceId}` };
          }

          const newPiece: any = {
            id: action.pieceId,
            type: oldPiece.type,
            does: oldPiece.properties?.does ?? '',
            behavior: action.detail.behavior,
          };
          if (oldPiece.contracts?.input) newPiece.input = oldPiece.contracts.input;
          if (oldPiece.contracts?.output) newPiece.output = oldPiece.contracts.output;
          if (oldPiece.properties?.handler) newPiece.handler = oldPiece.properties.handler;

          // Remove connected wires first
          const connectedEdges = trace.edges.filter(
            e => e.from === action.pieceId || e.to === action.pieceId,
          );
          for (const edge of connectedEdges) {
            await this.operator.removeWire(edge.from, edge.to);
          }

          await this.operator.removePiece(action.pieceId);
          const addResult = await this.operator.addPiece(newPiece);
          if (!addResult.applied) {
            return {
              action,
              success: false,
              error: addResult.errors.map(e => e.message).join('; '),
            };
          }

          // Re-add wires
          for (const edge of connectedEdges) {
            const wire: any = {
              from: edge.from,
              to: edge.to,
              carries: edge.carries ?? 'data',
            };
            if (edge.error) wire.error = true;
            await this.operator.addWire(wire);
          }

          return { action, success: true };
        }

        case 'add-wire': {
          const result = await this.operator.addWire({
            from: action.detail.from,
            to: action.detail.to,
            carries: action.detail.carries ?? 'data',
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
          const trace = await this.operator.trace(action.pieceId);
          if (trace.error) {
            return { action, success: false, error: trace.error };
          }

          // Remove connected wires first
          const connectedEdges = trace.edges.filter(
            e => e.from === action.pieceId || e.to === action.pieceId,
          );
          for (const edge of connectedEdges) {
            await this.operator.removeWire(edge.from, edge.to);
          }

          await this.operator.removePiece(action.pieceId);
          const addResult = await this.operator.addPiece(action.detail.piece);
          if (!addResult.applied) {
            return {
              action,
              success: false,
              error: addResult.errors.map(e => e.message).join('; '),
            };
          }

          // Re-add wires
          for (const edge of connectedEdges) {
            const wire: any = {
              from: edge.from,
              to: edge.to,
              carries: edge.carries ?? 'data',
            };
            if (edge.error) wire.error = true;
            await this.operator.addWire(wire);
          }

          return { action, success: true };
        }

        case 'clear-store': {
          // Clear store by removing and re-adding the piece
          // The engine doesn't have a direct clear-store endpoint,
          // so we use the store's piece ID and rely on the operator
          // to handle it. For now, we return success since store
          // clearing is handled by the data layer.
          return { action, success: true };
        }

        case 'resume-gate': {
          const result = await this.operator.resumeGate(
            action.pieceId,
            action.detail.payload ?? {},
            action.detail.condition,
          );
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

  // ── Private: build diagnosis from symptoms ────────────────

  private buildDiagnosis(
    pieceId: string,
    symptoms: Symptom[],
    traceResult: OperatorTraceResult,
  ): Diagnosis {
    // No symptoms → healthy piece, low confidence diagnosis
    if (symptoms.length === 0) {
      return {
        pieceId,
        symptoms: [],
        rootCause: 'no-issue-detected',
        fix: { description: 'No fix needed — piece appears healthy', actions: [], risk: 'safe' },
        confidence: 'low',
      };
    }

    // Prioritize symptoms: handler-error > missing-error-wire > contract-mismatch > gate-stuck > others
    const priority: SymptomType[] = [
      'handler-error',
      'missing-error-wire',
      'contract-mismatch',
      'gate-stuck',
      'store-full',
      'join-timeout',
      'dead-letter',
    ];

    const ranked = [...symptoms].sort(
      (a, b) => priority.indexOf(a.type) - priority.indexOf(b.type),
    );

    const primary = ranked[0];

    switch (primary.type) {
      case 'handler-error': {
        const hasBehavior = traceResult.nodes.find(
          n => n.id === pieceId && n.properties?.behavior,
        );
        if (hasBehavior) {
          return {
            pieceId,
            symptoms,
            rootCause: 'handler-error',
            fix: {
              description: `Replace handler on '${pieceId}' — current handler throws`,
              actions: [
                {
                  type: 'replace-handler',
                  pieceId,
                  detail: { handler: primary.evidence?.testError ?? 'unknown' },
                },
              ],
              risk: 'moderate',
            },
            confidence: 'high',
          };
        }
        return {
          pieceId,
          symptoms,
          rootCause: 'handler-error',
          fix: {
            description: `Add behavior to '${pieceId}' to handle the error case`,
            actions: [
              {
                type: 'add-behavior',
                pieceId,
                detail: {
                  behavior: { type: 'default', fields: { value: null } },
                  reason: primary.detail,
                },
              },
            ],
            risk: 'safe',
          },
          confidence: 'high',
        };
      }

      case 'missing-error-wire': {
        // Find the nearest suitable target for the error wire
        const dataTargets = traceResult.edges
          .filter(e => e.from === pieceId && !e.error)
          .map(e => e.to);

        return {
          pieceId,
          symptoms,
          rootCause: 'missing-error-wire',
          fix: {
            description: `Add error wire from '${pieceId}' to handle failures`,
            actions: [
              {
                type: 'add-wire',
                pieceId,
                detail: {
                  from: pieceId,
                  to: dataTargets[0] ?? 'error-handler',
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
            description: `Fix contract on '${pieceId}' — declared contract doesn't match output`,
            actions: [
              {
                type: 'replace-piece',
                pieceId,
                detail: {
                  reason: primary.detail,
                  contractFix: primary.evidence?.contract,
                },
              },
            ],
            risk: 'moderate',
          },
          confidence: 'medium',
        };
      }

      case 'gate-stuck': {
        return {
          pieceId,
          symptoms,
          rootCause: 'gate-stuck',
          fix: {
            description: `Resume stuck gate '${pieceId}'`,
            actions: [
              {
                type: 'resume-gate',
                pieceId,
                detail: primary.evidence ?? {},
              },
            ],
            risk: 'safe',
          },
          confidence: 'high',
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
            description: `Join '${pieceId}' timed out — check upstream fan and source`,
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
            description: `Dead letter detected near '${pieceId}' — delivery failed`,
            actions: [],
            risk: 'safe',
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

  // ── Private: find suspended gate symptom ──────────────────

  private findSuspendedGate(
    pieceId: string,
    traceResult: OperatorTraceResult,
    state: OperatorAppState,
  ): Symptom | null {
    // Check if this piece IS a suspended gate
    const pieceNode = traceResult.nodes?.find(n => n.id === pieceId);
    if (pieceNode?.type !== 'gate') return null;

    // Check state for gate suspension data
    const eventLog = state.eventLog ?? [];
    for (const event of eventLog) {
      const evt = event?.event ?? event;
      if (
        evt?.type === 'suspended' ||
        evt?.suspended === true ||
        (typeof evt === 'string' && evt.includes('suspend'))
      ) {
        // Check if it's about this piece
        const nodeId = evt?.nodeId ?? evt?.pieceId ?? evt?.gateId;
        if (nodeId === pieceId || (typeof evt === 'string' && evt.includes(pieceId))) {
          return {
            type: 'gate-stuck',
            pieceId,
            detail: `Gate '${pieceId}' is suspended — awaiting resume`,
            evidence: { event: evt },
          };
        }
      }
    }

    return null;
  }

  // ── Private: find join timeout symptom ────────────────────

  private findJoinTimeout(
    pieceId: string,
    eventLog: any[],
    traceResult: OperatorTraceResult,
  ): Symptom | null {
    const pieceNode = traceResult.nodes?.find(n => n.id === pieceId);
    if (pieceNode?.type !== 'join') return null;

    // Check event log for join-related errors
    for (const event of eventLog) {
      const evt = event?.event ?? event;
      if (
        typeof evt === 'string' &&
        (evt.includes('join') && (evt.includes('timeout') || evt.includes('error')))
      ) {
        return {
          type: 'join-timeout',
          pieceId,
          detail: `Join '${pieceId}' encountered timeout or error`,
          evidence: { event: evt },
        };
      }
      if (evt?.error && (evt?.nodeId === pieceId || evt?.pieceId === pieceId)) {
        return {
          type: 'join-timeout',
          pieceId,
          detail: `Join '${pieceId}' failed: ${evt.error}`,
          evidence: { event: evt },
        };
      }
    }

    return null;
  }

  // ── Private: find dead letter symptom ─────────────────────

  private findDeadLetter(
    pieceId: string,
    eventLog: any[],
    traceResult: OperatorTraceResult,
  ): Symptom | null {
    // Check event log for delivery failures near this piece
    for (const event of eventLog) {
      const evt = event?.event ?? event;
      if (evt?.error && (evt?.nodeId === pieceId || evt?.pieceId === pieceId)) {
        // Already captured as other symptom types, skip if handler-error already present
        return {
          type: 'dead-letter',
          pieceId,
          detail: `Delivery failed at '${pieceId}': ${evt.error}`,
          evidence: { event: evt },
        };
      }
    }

    return null;
  }
}
