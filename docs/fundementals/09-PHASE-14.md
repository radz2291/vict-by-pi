# Phase 14 — Agent Healer

## Before you start

1. Phase 13 passed. The planner designs correct graphs. The operator builds them.
2. READ `phase13-results.md` — understand what works and where the edges are.

## Purpose

Graphs break. Handlers throw. Contracts get violated. Error wires are missing. Stores fill up. The agent needs to diagnose these problems and fix them — without a human pointing at the broken piece.

The healer is the agent's immune system. It reads the symptoms (error responses, trace data, event logs), identifies the disease (root cause), and proposes a cure (fix). The operator applies the cure. The healer verifies recovery.

## What to build

### Add `healer.ts` to `@vict/agent`

```
agent/src/
  briefing.ts        ← existing
  trace.ts           ← existing
  protocols.ts       ← existing
  operator.ts        ← existing (Phase 12)
  planner.ts         ← existing (Phase 13)
  healer.ts          ← NEW — diagnose + fix broken flows
  types.ts           ← updated with diagnosis types
  index.ts           ← updated to export healer
```

### `healer.ts`

```ts
export class Healer {
  constructor(private operator: Operator) {}

  async diagnose(pieceId: string): Promise<Diagnosis>
  async heal(diagnosis: Diagnosis): Promise<HealResult>
}
```

### Diagnosis structure

```ts
interface Diagnosis {
  pieceId: string;
  symptoms: Symptom[];          // what's wrong
  rootCause: string;           // the actual problem
  fix: ProposedFix;            // what to do about it
  confidence: 'high' | 'medium' | 'low';
}

interface Symptom {
  type: 'handler-error' | 'contract-mismatch' | 'missing-error-wire' | 'store-full' | 'dead-letter' | 'gate-stuck' | 'join-timeout';
  pieceId: string;
  detail: string;
  evidence: any;               // the raw data that revealed this symptom
}

interface ProposedFix {
  description: string;          // human-readable explanation
  actions: FixAction[];        // concrete operations to perform
  risk: 'safe' | 'moderate' | 'destructive';
}

interface FixAction {
  type: 'replace-handler' | 'add-behavior' | 'add-wire' | 'remove-wire' | 'replace-piece' | 'clear-store' | 'resume-gate';
  pieceId: string;
  detail: any;                  // varies by type
}

interface HealResult {
  applied: boolean;
  verified: boolean;           // did the fix work? (re-tested after applying)
  diagnosis: Diagnosis;        // what was wrong
  actions: Array<{ action: FixAction; success: boolean; error?: string }>;
  postFixTest?: TestResult;    // re-test result after fix applied
}
```

### How the healer diagnoses

The healer follows a systematic investigation:

1. **Test the piece in isolation** — `operator.test(pieceId, minimalPayload)`. If this fails, the problem is IN the piece.
2. **Trace the piece** — `operator.trace(pieceId)`. See what feeds it and where it sends. Missing error wire? Contract mismatch on input?
3. **Read state** — `operator.readState()`. Is a store full? Is a gate stuck? Is the event log showing repeated failures?
4. **Read event log** — `operator.readEventLog()`. What happened before the failure? Did a upstream piece produce bad output?

From this evidence, the healer identifies:
- **handler-error**: The handler threw. Fix: replace handler code or add a `default` behavior as fallback.
- **contract-mismatch**: Output contract doesn't match input contract on a wire. Fix: add a `map` or `pick` behavior piece to reshape data.
- **missing-error-wire**: A function has no error path. When it fails, the flow silently stops. Fix: add an error wire.
- **store-full**: A store has too much data or stale data. Fix: clear the store or add a cleanup mechanism.
- **gate-stuck**: A gate is waiting for a signal that never comes. Fix: inject the signal or add a timeout wire.
- **join-timeout**: A join is waiting for a branch that will never complete. Fix: check if a fan's count matches the join's expected count.

### How the healer fixes

For each diagnosis:
1. Apply the fix actions via `operator.edit()` or `operator.addPiece()` / `operator.addWire()`
2. Re-test the piece: `operator.test(pieceId, payload)`
3. If test passes, re-execute the flow: `operator.execute(sourceId, payload)`
4. If all events processed without error → verified

If the fix doesn't work, the healer does NOT retry blindly. It returns `verified: false` with the post-fix test result so the caller knows the fix failed and can decide what to do next.

### Update `protocols.ts`

```ts
export const protocols = {
  // ... existing protocols ...

  heal: [
    "1. healer.diagnose(brokenPieceId) — investigate and find root cause",
    "2. Review the diagnosis — is the fix safe? Does it make sense?",
    "3. healer.heal(diagnosis) — apply the fix and verify",
    "4. If verified: done. If not: read diagnosis.fix.risk, decide manually.",
  ],
};
```

## Write tests FIRST

Tests use a real running app with deliberately broken pieces.

- `healer.diagnose(pieceWithBadHandler)` → returns `{ rootCause: 'handler-error', fix: { type: 'replace-handler' or 'add-behavior' } }`
- `healer.diagnose(pieceWithContractMismatch)` → returns `{ rootCause: 'contract-mismatch', fix: { type: 'add-wire', detail: 'map behavior between pieces' } }`
- `healer.diagnose(pieceWithMissingErrorWire)` → returns `{ rootCause: 'missing-error-wire', fix: { type: 'add-wire', error: true } }`
- `healer.diagnose(stuckGate)` → returns `{ rootCause: 'gate-stuck', fix: { type: 'resume-gate' } }`
- `healer.heal(diagnosis)` → applies fix, re-tests, returns HealResult with `verified: true`
- `healer.heal(diagnosis)` where fix fails → returns HealResult with `verified: false`
- `healer.diagnose(healthyPiece)` → returns diagnosis with no symptoms and confidence 'low'

## Evaluation — break things, heal things

Boot the test app with a working graph, then deliberately break it. The healer must diagnose and fix each break.

### Eval 1: Handler throws

1. Build a working graph via planner + operator
2. Replace a handler with one that always throws
3. Execute → observe failure
4. `healer.diagnose(brokenPieceId)` → must identify `handler-error` as root cause
5. `healer.heal(diagnosis)` → must apply fix (add `default` behavior) and verify
6. After heal, `operator.execute()` must succeed

### Eval 2: Contract mismatch

1. Build a graph where piece A outputs `{ text: string }` but piece B expects `{ items: array }`
2. Load it → edit should fail with contract error, OR if already loaded, execute should fail
3. `healer.diagnose(pieceBId)` → must identify `contract-mismatch`
4. `healer.heal(diagnosis)` → must propose and apply a `map` or `pick` behavior between them
5. After heal, the wire must pass contract validation

### Eval 3: Missing error wire

1. Build a graph with a function that calls an external service, but no error wire
2. Execute with a payload that makes the call fail
3. `healer.diagnose(functionId)` → must identify `missing-error-wire`
4. Fix: add error wire to a logging function
5. Re-execute → error is now routed instead of silently stopping

### Eval 4: Gate stuck

1. Build an escalation flow with a gate
2. Execute → gate suspends, waiting for external signal
3. `healer.diagnose(gateId)` → must identify `gate-stuck`
4. Fix: inject the response signal at the gate
5. Verify the correct branch (responded) fires

### Eval 5: Self-healing loop

Break three things at once in a complex graph:
- A handler that throws
- A missing error wire on a different piece
- A contract mismatch on a third wire

The agent must:
1. Execute → observe multiple failures
2. Diagnose each broken piece
3. Heal each one
4. Re-execute → all must pass

### Loop until all 5 evals pass

Write `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase14-results.md`:

```markdown
# Phase 14 — Agent Healer Report

## Eval results

| Eval | Break type | Diagnosed correctly? | Fix applied? | Verified? | Confidence |
|---|---|---|---|---|---|
| 1 | Handler throws | yes/no | yes/no | yes/no | high/med/low |
| 2 | Contract mismatch | yes/no | yes/no | yes/no | high/med/low |
| 3 | Missing error wire | yes/no | yes/no | yes/no | high/med/low |
| 4 | Gate stuck | yes/no | yes/no | yes/no | high/med/low |
| 5 | Multiple breaks | yes/no | yes/no | yes/no | high/med/low |

## Diagnosis quality

For each eval:
- Did the healer find the RIGHT root cause, or did it identify a symptom as the cause?
- Did the fix actually solve the problem, or just mask the symptom?
- Was confidence accurate? (High confidence should mean the fix is correct)

## Fix safety

For each eval:
- Was the fix risk level appropriate? (Replacing a handler is more risky than adding an error wire)
- Did the fix preserve state? (Stores should keep their data after healing)

## Gaps

| # | Gap | Root cause | Fix |
|---|---|---|---|
| 1 | ... | ... | ... |

## Verdict

- **PASS** — All 5 evals pass. Healer correctly diagnoses and fixes all break types. Verified by re-execution.
- **RETRY** — Some evals fail. List what needs fixing. Loop back.
```

**Do NOT proceed to Phase 15 until this verdict is PASS.** If the healer can't reliably diagnose and fix broken flows, it's not ready.

## What NOT to do

- Do NOT have the healer retry fixes automatically — it applies once and reports. The caller decides whether to retry with a different approach.
- Do NOT have the healer modify handler source code — it can only replace handlers, add behaviors, add/remove wires. Handler code changes are outside its scope.
- Do NOT skip the multi-break eval — real failures are often compound.
- Do NOT proceed to Phase 15 if the healer gets the root cause wrong more than once