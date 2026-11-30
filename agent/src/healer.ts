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
// Key insight: when error wires exist, the processor catches
// handler errors and returns them as normal output (error signal
// objects). The healer must detect these hidden errors.
//
// Fix flow:
//   1. Separate actions: executable (add-wire, remove-wire,
//      resume-gate) vs advisory (replace-handler, replace-piece,
//      clear-store)
//   2. Apply only executable actions
//   3. Advisory actions return success: false with the note
//   4. Verify by re-testing
//   5. Report results honestly — no rollback, no corruption
//
// The healer NEVER rolls back. Applied actions are safe (wires,
// gate resumes). Advisory actions are notes for the agent.

import type { Operator } from './operator.js';
import type {
  Diagnosis,
  Symptom,
  SymptomType,
  FixAction,
  HealResult,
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
 * Find the best target for an error wire.
 * Priority:
 *   1. Existing function with write behavior (error handler)
 *   2. Store in the trace neighborhood
 *   3. Store in the full state
 *   4. Suggestion name for the agent to create
 */
function findOrCreateErrorTarget(
  traceResult: OperatorTraceResult,
  state: OperatorAppState,
  pieceId: string,
): string {
  // 1. Prefer existing function with write behavior (error handler)
  for (const node of traceResult.nodes ?? []) {
    if (node.type === 'function' && node.id !== pieceId) {
      const hasWriteBehavior = node.properties?.behavior === 'write';
      if (hasWriteBehavior) {
        return node.id;
      }
    }
  }

  // 1.5. Check ALL pieces in full state for write behavior (not just trace neighborhood).
  //      When the error wire to log-error is removed, log-error drops out of the trace
  //      but still exists in the graph.
  for (const piece of state.pieces ?? []) {
    if (piece.type === 'function' && piece.id !== pieceId) {
      const hasWriteBehavior = piece.behavior === 'write'
        || piece.properties?.behavior === 'write';
      if (hasWriteBehavior) {
        return piece.id;
      }
    }
  }

  // 2. Check if there's already a store in the trace neighborhood
  const storeNode = traceResult.nodes?.find(n => n.type === 'store');
  if (storeNode) return storeNode.id;

  // 3. Check if there's a store in the full state
  const storeNames = Object.keys(state.dataStores ?? {});
  if (storeNames.length > 0) return storeNames[0];

  // 4. No error target exists — suggest creating one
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
        // Find what conditions the gate's outgoing wires have.
        // Use the `on` field from trace edges (set from edge.properties.on).
        const conditions = traceResult.edges
          .filter(e => e.from === pieceId)
          .map(e => ({
            to: e.to,
            condition: e.on ?? null,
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

    // G. Store full: check ALL stores in state (not just the diagnosed piece)
    const STORE_THRESHOLD = 20;

    // Words that commonly appear in error messages but are error circumstances,
    // not data field names. Used to filter field-extraction results.
    const NON_FIELD_WORDS = new Set([
      'database', 'server', 'network', 'connection', 'request', 'response',
      'timeout', 'error', 'failed', 'refused', 'unavailable', 'service',
      'handler', 'invalid', 'missing', 'empty', 'null', 'undefined',
      'api', 'http', 'url', 'file', 'module',
    ]);
    for (const [storeName, entries] of Object.entries(state.dataStores ?? {})) {
      if (Array.isArray(entries) && entries.length >= STORE_THRESHOLD) {
        if (!symptoms.some(s => s.type === 'store-full' && s.pieceId === storeName)) {
          symptoms.push({
            type: 'store-full',
            pieceId: storeName,
            detail: `Store '${storeName}' has ${entries.length} entries`,
            evidence: { storeName, entryCount: entries.length },
          });
        }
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

    // J. Degraded language: check if the piece belongs to a degraded/fallback language
    try {
      const languages = await this.operator.languages();
      const degradedLangs = languages.filter(l => l.status && l.status !== 'ready');
      if (degradedLangs.length > 0 && pieceNode) {
        for (const lang of degradedLangs) {
          if (lang.types.includes(pieceNode.type)) {
            symptoms.push({
              type: 'degraded-language',
              pieceId,
              detail: `Piece '${pieceId}' (type: ${pieceNode.type}) belongs to language '${lang.id}' which is in ${lang.status} mode${lang.bootError ? ': ' + lang.bootError : ''}`,
              evidence: {
                languageId: lang.id,
                languageStatus: lang.status,
                bootError: lang.bootError,
                pieceType: pieceNode.type,
              },
            });
            break;
          }
        }
      }
    } catch {
      // Language endpoint not available — skip this check
    }

    // I. Contract mismatch from upstream data shape: if handler-error was detected,
    //    check whether the error is caused by an upstream piece sending wrong data.
    const handlerError = symptoms.find(s => s.type === 'handler-error');
    if (handlerError && traceResult.edges && traceResult.edges.length > 0) {
      const incomingEdgesForUpstream = traceResult.edges.filter(e => e.to === pieceId);

      for (const edge of incomingEdgesForUpstream) {
        const upstreamNode = traceResult.nodes?.find(n => n.id === edge.from);
        if (!upstreamNode) continue;

        // Check the event log for data that flowed through this edge
        const recentEvents = eventLog
          .filter((e: any) => {
            const evt = e?.event ?? e;
            return evt?.type === 'node-processed' && evt?.nodeId === upstreamNode.id;
          })
          .slice(-3);

        if (recentEvents.length > 0) {
          const lastPayload = recentEvents[recentEvents.length - 1]?.event?.payload;
          if (lastPayload && typeof lastPayload === 'object') {
            // Heuristic: if the handler error mentions a field that doesn't exist
            const errorStr = handlerError.detail ?? '';
            const missingFieldMatch = errorStr.match(/cannot read propert.*?'(\w+)'/i)
              ?? errorStr.match(/undefined.*\.(\w+)/i)
              ?? errorStr.match(/property.*?'(\w+)'.*?not exist/i);

            if (missingFieldMatch) {
              const missingField = missingFieldMatch[1];
              const upstreamKeys = Object.keys(lastPayload);
              const fieldExists = upstreamKeys.includes(missingField);

              if (!fieldExists) {
                symptoms.push({
                  type: 'contract-mismatch',
                  pieceId,
                  detail: `Handler expects '${missingField}' but upstream '${upstreamNode.id}' outputs: [${upstreamKeys.join(', ')}]. ` +
                    `The data shape changed between '${upstreamNode.id}' and '${pieceId}'.`,
                  evidence: {
                    missingField,
                    upstreamOutput: lastPayload,
                    upstreamPieceId: upstreamNode.id,
                    upstreamKeys,
                  },
                });
              }
            }
          }
        }
      }

      // Additional heuristic: compare input contract with upstream output contract
      // This catches cases like: handler expects {query} but upstream sends {searchQuery}
      // Only run if we haven't already detected a contract-mismatch from the property-access heuristic
      if (!symptoms.some(s => s.type === 'contract-mismatch' && s.pieceId === pieceId) && handlerError && incomingEdgesForUpstream.length > 0) {
        const pieceNode = traceResult.nodes?.find(n => n.id === pieceId);
        const inputContract = pieceNode?.contracts?.input ?? pieceNode?.properties?.input;

        if (inputContract && typeof inputContract === 'object' && !Array.isArray(inputContract)) {
          const expectedFields = Object.keys(inputContract);

          for (const edge of incomingEdgesForUpstream) {
            const upstreamNode = traceResult.nodes?.find(n => n.id === edge.from);
            if (!upstreamNode) continue;

            const upstreamContract = upstreamNode?.contracts?.output ?? upstreamNode?.properties?.output;
            if (!upstreamContract || typeof upstreamContract !== 'object' || Array.isArray(upstreamContract)) continue;

            const upstreamOutputFields = Object.keys(upstreamContract);
            const mismatchedFields = expectedFields.filter(f => !upstreamOutputFields.includes(f));

            if (mismatchedFields.length > 0) {
              symptoms.push({
                type: 'contract-mismatch',
                pieceId,
                detail: `Contract mismatch: '${pieceId}' expects [${mismatchedFields.join(', ')}] ` +
                  `but upstream '${upstreamNode.id}' outputs [${upstreamOutputFields.join(', ')}]. ` +
                  `The data shape changed between '${upstreamNode.id}' and '${pieceId}'.`,
                evidence: {
                  missingFields: mismatchedFields,
                  upstreamPieceId: upstreamNode.id,
                  expectedFields,
                  upstreamOutputFields,
                },
              });
              break; // One upstream mismatch is enough
            }
          }
        }
      }

      // Event-log field verification: extract field names from the handler error
      // message and check whether they exist in the upstream output. Only adds
      // contract-mismatch when there's POSITIVE EVIDENCE the field is missing.
      if (
        !symptoms.some(s => s.type === 'contract-mismatch' && s.pieceId === pieceId)
        && handlerError
        && incomingEdgesForUpstream.length > 0
      ) {
        // Try to extract a field name from the error message using common patterns
        const errorStr = handlerError.detail ?? '';
        let extractedField: string | null = null;
        const fieldPatterns = [
          /cannot read propert.*?'(\w+)'/i,
          /undefined.*\.(\w+)/i,
          /property.*?'(\w+)'.*?not exist/i,
          /(?:\w+\s+)?(\w+)\s+is\s+empty/i,     // "Search query is empty" → "query"; "Query is empty" → "Query"
          /(?:\w+\s+)?(\w+)\s+is\s+required/i,   // "Search query is required" → "query"; "Query is required" → "Query"
          /(?:\w+\s+)?(\w+)\s+not\s+found/i,     // "Search query not found" → "query"; "Query not found" → "Query"
          /empty\s+\w+\s+(\w+)/i,   // "Empty search query" → "query"
          /empty\s+(\w+)/i,          // "Empty query" → "query"
          /missing\s+(?:field\s+)?['"?]?(\w+)['"?]?/i,
          /invalid\s+(\w+)/i,
        ];
        for (const pattern of fieldPatterns) {
          const m = errorStr.match(pattern);
          if (m) {
            extractedField = m[1];
            break;
          }
        }

        // Reject extracted "fields" that are error circumstances, not data field names
        if (extractedField && NON_FIELD_WORDS.has(extractedField.toLowerCase())) {
          extractedField = null;
        }

        if (extractedField) {
          for (const edge of incomingEdgesForUpstream) {
            const upstreamNode = traceResult.nodes?.find(n => n.id === edge.from);
            if (!upstreamNode) continue;

            // Get the upstream output shape from event log
            const recentUpstream = eventLog
              .filter((e: any) => {
                const evt = e?.event ?? e;
                return evt?.type === 'node-processed' && evt?.nodeId === upstreamNode.id;
              })
              .slice(-1);

            if (recentUpstream.length > 0) {
              const payload = recentUpstream[0]?.event?.payload;
              if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
                const upstreamKeys = Object.keys(payload);
                // Skip error-signal-shaped payloads
                const isErrorLike = upstreamKeys.length <= 3
                  && upstreamKeys.includes('error')
                  && upstreamKeys.includes('timestamp');
                if (isErrorLike) continue;

                // Check: does the extracted field exist in the upstream output?
                const fieldExists = upstreamKeys.includes(extractedField);
                if (!fieldExists) {
                  // Positive evidence: the handler references a field that
                  // doesn't exist in the upstream output → contract mismatch
                  symptoms.push({
                    type: 'contract-mismatch',
                    pieceId,
                    detail: `Handler expects '${extractedField}' but upstream '${upstreamNode.id}' outputs: [${upstreamKeys.join(', ')}]. ` +
                      `The data shape changed between '${upstreamNode.id}' and '${pieceId}'.`,
                    evidence: {
                      missingField: extractedField,
                      upstreamPieceId: upstreamNode.id,
                      upstreamKeys,
                    },
                  });
                  break;
                }
              }
            }
          }
        }

        // If no contract-mismatch was found, add upstream data shape as evidence
        // on the handler-error symptom (not a new symptom — just enrichment)
        // This gives the agent enough info to investigate further.
        if (!symptoms.some(s => s.type === 'contract-mismatch' && s.pieceId === pieceId)) {
          for (const edge of incomingEdgesForUpstream) {
            const upstreamNode = traceResult.nodes?.find(n => n.id === edge.from);
            if (!upstreamNode) continue;

            const recentUpstream = eventLog
              .filter((e: any) => {
                const evt = e?.event ?? e;
                return evt?.type === 'node-processed' && evt?.nodeId === upstreamNode.id;
              })
              .slice(-1);

            if (recentUpstream.length > 0) {
              const payload = recentUpstream[0]?.event?.payload;
              if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
                const upstreamKeys = Object.keys(payload);
                const isErrorLike = upstreamKeys.length <= 3
                  && upstreamKeys.includes('error')
                  && upstreamKeys.includes('timestamp');
                if (!isErrorLike && upstreamKeys.length > 0) {
                  // Enrich the handler-error symptom with upstream data evidence
                  const handlerSymptom = symptoms.find(s => s.type === 'handler-error' && s.pieceId === pieceId);
                  if (handlerSymptom) {
                    handlerSymptom.evidence = {
                      ...handlerSymptom.evidence,
                      upstreamPieceId: upstreamNode.id,
                      upstreamOutputFields: upstreamKeys,
                    };
                  }
                  break;
                }
              }
            }
          }
        }
      }
    }

    // ── Build diagnosis ──────────────────────────────────────

    return this.buildDiagnosis(pieceId, symptoms, traceResult, state);
  }

  // ── Heal ──────────────────────────────────────────────────

  async heal(diagnosis: Diagnosis): Promise<HealResult> {
    const actionResults: HealResult['actions'] = [];
    const appliedActionTypes = new Set<string>();

    // Separate actions into: executable (healer can do) and advisory (agent must do)
    const executable = diagnosis.fix.actions.filter(a =>
      ['add-wire', 'remove-wire', 'resume-gate'].includes(a.type),
    );
    const advisory = diagnosis.fix.actions.filter(a =>
      ['replace-handler', 'replace-piece', 'clear-store'].includes(a.type),
    );

    // Check: if resume-gate has multiple conditions, don't auto-resume.
    // Return available conditions and let the agent choose.
    const gateAction = executable.find(a => a.type === 'resume-gate');
    if (gateAction) {
      const conditions = gateAction.detail?.conditions ?? [];
      if (conditions.length > 1) {
        const conditionNames = conditions
          .map((c: any) => c.condition)
          .filter(Boolean);

        // Don't auto-resume — return a note telling the agent the options
        return {
          applied: false,
          verified: false,
          diagnosis,
          actions: [{
            action: gateAction,
            success: false,
            error: `Gate '${diagnosis.pieceId}' has multiple conditions: [${conditionNames.join(', ')}]. ` +
              `Choose one: vict resume-gate ${diagnosis.pieceId} --condition <name>`,
          }],
          postFixTest: undefined,
        };
      }
    }

    // Apply executable actions only
    for (const action of executable) {
      const result = await this.applyAction(action);
      actionResults.push(result);
      if (result.success) appliedActionTypes.add(action.type);
    }

    // Add advisory actions as pending (not applied)
    for (const action of advisory) {
      actionResults.push({
        action,
        success: false,
        error: `Advisory: ${action.detail?.note ?? 'Manual intervention required'}`,
      });
    }

    // Verify only if we applied executable actions
    let postFixTest: any = undefined;
    let verified = false;

    if (executable.length > 0) {
      const retest = await this.operator.test(diagnosis.pieceId, {});
      postFixTest = {
        output: retest.output,
        error: retest.error,
        contract: retest.contract,
      };

      // For add-wire fixes: success means the error wire now catches failures.
      // The handler may still throw, but the error is now ROUTED (not lost).
      if (appliedActionTypes.has('add-wire')) {
        // If error wire was added and test routes to error target, that's a partial win
        verified = !isErrorSignal(retest.output) || retest.targets?.length > 0;
      } else if (appliedActionTypes.has('resume-gate')) {
        // Gate resume: verified if the gate is no longer suspended
        const postState = await this.operator.readState();
        verified = !(postState.suspendedGates?.includes(diagnosis.pieceId));
      }
    }

    const allApplied = executable.length > 0
      ? actionResults.filter(r => ['add-wire', 'remove-wire', 'resume-gate'].includes(r.action.type)).every(r => r.success)
      : false;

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
      'degraded-language',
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
    const hasContractMismatch = symptoms.some(s => s.type === 'contract-mismatch');

    switch (primary.type) {
      case 'handler-error': {
        // If contract mismatch is also detected, the real root cause is upstream
        const contractMismatch = symptoms.find(s => s.type === 'contract-mismatch');

        if (contractMismatch && contractMismatch.evidence?.upstreamPieceId) {
          return {
            pieceId,
            symptoms,
            rootCause: 'contract-mismatch',
            fix: {
              description: contractMismatch.detail,
              actions: [
                {
                  type: 'replace-piece',
                  pieceId: contractMismatch.evidence.upstreamPieceId,
                  detail: {
                    note: `Upstream piece '${contractMismatch.evidence.upstreamPieceId}' transforms data in a way that breaks '${pieceId}'. ` +
                      `Fix: adjust the upstream handler to include the '${contractMismatch.evidence.missingField ?? contractMismatch.evidence.missingFields?.join(', ') ?? 'expected'}' field, ` +
                      `or adjust '${pieceId}' to read from the transformed shape. ` +
                      `Upstream output fields: [${(contractMismatch.evidence.upstreamKeys ?? contractMismatch.evidence.upstreamOutputFields ?? []).join(', ')}]`,
                    upstreamPieceId: contractMismatch.evidence.upstreamPieceId,
                    missingField: contractMismatch.evidence.missingField ?? contractMismatch.evidence.missingFields?.join(', ') ?? 'check upstream output fields',
                    upstreamKeys: contractMismatch.evidence.upstreamKeys ?? contractMismatch.evidence.upstreamOutputFields,
                  },
                },
              ],
              risk: 'moderate',
            },
            confidence: contractMismatch.evidence?.missingField || contractMismatch.evidence?.missingFields ? 'medium' : 'low',
          };
        }

        // Standard handler-error path (no upstream contract mismatch)
        const actions: FixAction[] = [];

        // If no error wire exists, add one first
        if (hasMissingErrorWire) {
          const errorTarget = findOrCreateErrorTarget(traceResult, state, pieceId);
          actions.push({
            type: 'add-wire',
            pieceId,
            detail: {
              from: pieceId,
              to: errorTarget,
              carries: 'error-signal',
              error: true,
            },
          });
        }

        // Note that the handler code needs fixing
        let handlerNote = `Handler on '${pieceId}' throws: "${primary.detail}". Fix the handler source code.`;
        // If upstream data evidence is available, suggest what might need to change
        if (primary.evidence?.upstreamPieceId && primary.evidence?.upstreamOutputFields) {
          const upstreamFields = primary.evidence.upstreamOutputFields;
          handlerNote += ` Upstream '${primary.evidence.upstreamPieceId}' provides: [${upstreamFields.join(', ')}]. ` +
            `Check if the handler reads a field that was renamed or removed upstream.`;
        }
        actions.push({
          type: 'replace-handler',
          pieceId,
          detail: {
            note: handlerNote,
            error: primary.evidence?.testError ?? primary.evidence?.errorSignal?.error,
          },
        });

        const upstreamNote = primary.evidence?.upstreamPieceId && primary.evidence?.upstreamOutputFields
          ? ` Upstream '${primary.evidence.upstreamPieceId}' provides: [${primary.evidence.upstreamOutputFields.join(', ')}]`
          : '';

        return {
          pieceId,
          symptoms,
          rootCause: 'handler-error',
          fix: {
            description: `Handler on '${pieceId}' throws: "${primary.detail}"${upstreamNote}`,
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
        const errorTarget = findOrCreateErrorTarget(traceResult, state, pieceId);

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
          confidence: 'low',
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
        // Check for degraded-language as root cause
        const degradedLang = symptoms.find(s => s.type === 'degraded-language');
        if (degradedLang) {
          return {
            pieceId,
            symptoms,
            rootCause: 'degraded-language',
            fix: {
              description: `Language '${degradedLang.evidence.languageId}' is in ${degradedLang.evidence.languageStatus} mode${degradedLang.evidence.bootError ? ': ' + degradedLang.evidence.bootError : ''}`,
              actions: [
                {
                  type: 'replace-handler',
                  pieceId,
                  detail: {
                    note: `This piece's language '${degradedLang.evidence.languageId}' is running in ${degradedLang.evidence.languageStatus} mode. ${degradedLang.evidence.languageStatus === 'fallback' ? 'The language module could not be loaded — install the correct package for full support.' : 'The language booted with errors — check server logs for details.'}`,
                  },
                },
              ],
              risk: 'safe',
            },
            confidence: 'high',
          };
        }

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
          // Advisory actions (replace-handler, replace-piece, clear-store)
          // should not reach here — they're handled in heal() as pending.
          return { action, success: false, error: `Unknown action type: ${action.type}` };
      }
    } catch (err: any) {
      return { action, success: false, error: err.message ?? String(err) };
    }
  }
}
