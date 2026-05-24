# @vict/agent — Healer

## Why This Exists

When a Vict app breaks, the symptoms are ambiguous. A handler throws, but is it a handler bug or an upstream data shape change? A gate suspends, but is it stuck or just waiting? A store fills up, but is it a leak or normal accumulation? The event log records what happened, not why it matters.

An agent reading raw event logs must diagnose from scratch every time: trace the graph, compare data shapes, check upstream outputs, correlate errors with stores and gates. Every agent reinvents this. Slowly. Inconsistently.

**The healer is the agent's immune system.** It reads symptoms (error responses, trace data, event logs), identifies the root cause, and proposes a fix. For safe operations (adding wires, resuming gates), it applies the fix and verifies recovery. For code changes (replacing handlers, clearing stores), it reports what needs doing and why.

```
Before:  read event log → trace graph → compare shapes → guess root cause → manual fix
After:   vict diagnose broken-piece → read diagnosis → vict heal --diagnosis "$DIAGNOSIS"
```

The critical insight: **when error wires exist, handler errors look like normal output.** The processor catches the throw and returns an error signal object `{ pieceId, error, payload, timestamp }` instead of an error response. Without the healer, the agent sees "test passed, output received" and misses the handler failure entirely.

Field-tested in Phase 14: 7 evaluation runs, 5/5 breaks diagnosed, healer stable, 0 source code reads.

---

## The Model

The healer operates on a four-stage pipeline:

```
symptoms → diagnosis → fix → verify
```

**Symptoms** are observable facts: handler threw, gate suspended, store has 50 entries, piece produces nothing. A single diagnosis may have multiple symptoms — the healer collects them all, then ranks by priority to select a root cause.

**Diagnosis** is the root cause selected from symptoms plus a fix proposal. The fix has actions (executable and advisory), a risk level, and a confidence rating.

**Fix** is two categories:
- **Executable** — the healer applies these directly: `add-wire`, `remove-wire`, `resume-gate`
- **Advisory** — the healer reports these for the agent to act on: `replace-handler`, `replace-piece`, `clear-store`

**Verify** — after applying executable actions, the healer re-tests the piece and checks state. No rollback — applied actions stay applied.

---

## Symptom Detection

The healer collects symptoms from four data sources:

1. **test(pieceId, {})** — isolate the piece, observe output
2. **trace(pieceId)** — graph neighborhood (nodes + edges)
3. **readState()** — stores, pieces, suspended gates
4. **readEventLog()** — recent processing events

Seven symptom types, detected in order:

### handler-error

Two detection paths:

**Explicit error:** `testResult.error` is set — the handler threw and the test caught it.

**Hidden error (error signal):** `testResult.error` is falsy but `testResult.output` matches the error signal shape: `{ pieceId: string, error: string, timestamp: string, payload }`. This happens when error wires exist — the processor catches the throw and routes it as normal output. The healer detects these via `isErrorSignal()`.

Evidence collected: `{ testOutput, testError }` for explicit errors, `{ errorSignal }` for hidden errors.

After detecting handler-error, the healer runs contract mismatch heuristics (see below) and may enrich the symptom with upstream data: `{ upstreamPieceId, upstreamOutputFields }`.

### contract-mismatch

**Detection path 1:** `testResult.contract.valid` is `false` — the engine's contract validation rejected the output shape.

Evidence: `{ contract: { declared, valid, errors } }`.

### missing-error-wire

Detected when all of:
- Piece type is `function` or `external`
- Handler error is present (explicit or hidden)
- Piece has outgoing normal wires but zero outgoing error wires

Evidence: `{ outgoingEdges, testError }`.

### gate-stuck

Detected when all of:
- Piece type is `gate`
- Piece is in `state.suspendedGates` **OR** a `gate-suspended` event exists for this piece in the event log

The healer reads outgoing edge conditions from the `on` field of each edge (not `null`) to report available resume options.

Evidence: `{ conditions: Array<{ to, condition }>, suspendedEvent, isSuspended }`.

### store-full

Detected when any store in the app state has ≥ 20 entries. Checks ALL stores, not just stores connected to the diagnosed piece.

Evidence: `{ storeName, entryCount }`.

### dead-letter

Detected when all of:
- Piece has incoming edges (it receives data)
- Test produces no output (`undefined` or `null`)
- No error (explicit or hidden)
- No targets routed to

Evidence: `{ testOutput, incomingEdges }`.

### join-timeout

Detected when:
- Piece type is `join`
- A `node-error` event exists for this piece in the event log

Evidence: `{ event }`.

---

## Diagnosis

### Symptom Ranking

Symptoms are ranked by a fixed priority order:

```
1. handler-error
2. gate-stuck
3. missing-error-wire
4. contract-mismatch
5. join-timeout
6. store-full
7. dead-letter
```

The highest-priority symptom becomes the primary symptom. All symptoms are included in the diagnosis.

### Root Cause Selection

The root cause is determined from the primary symptom type, with one override: when both `handler-error` and `contract-mismatch` symptoms exist, the root cause is `contract-mismatch` (the handler error is a downstream effect of the data shape mismatch).

Seven root cause types:

| Root Cause | Trigger | Fix Direction |
|---|---|---|
| `handler-error` | Primary: handler-error (no contract-mismatch) | Fix the handler source code |
| `contract-mismatch` | Primary: handler-error + contract-mismatch symptom | Fix the upstream piece that sends wrong shape |
| `gate-stuck` | Primary: gate-stuck | Resume the gate |
| `missing-error-wire` | Primary: missing-error-wire | Add an error wire |
| `store-full` | Primary: store-full | Clear the store (advisory) |
| `join-timeout` | Primary: join-timeout | Check upstream fan/source |
| `dead-letter` | Primary: dead-letter | Add handler or behavior |

One special case: when no symptoms are detected, the root cause is `no-issue-detected` with low confidence and no fix actions.

---

## Fix Actions

Seven action types, split into two categories:

### Executable (healer applies)

| Action | What it does | Risk |
|---|---|---|
| `add-wire` | Adds an edge between two pieces | safe |
| `remove-wire` | Removes an edge between two pieces | safe |
| `resume-gate` | Resumes a suspended gate with a condition | safe |

### Advisory (healer reports, agent acts)

| Action | What it means | Risk |
|---|---|---|
| `replace-handler` | Handler source code needs fixing | moderate |
| `replace-piece` | Piece definition needs changing (data shape fix) | moderate |
| `clear-store` | Store entries need clearing | destructive |

Advisory actions appear in `HealResult.actions` with `success: false` and an error string prefixed with `"Advisory:"`.

---

## Heal Flow

Step by step:

1. **Separate actions.** Split diagnosis.fix.actions into executable (`add-wire`, `remove-wire`, `resume-gate`) and advisory (`replace-handler`, `replace-piece`, `clear-store`).

2. **Check multi-condition gates.** If the only executable action is `resume-gate` and it has multiple conditions, do NOT auto-resume. Return `applied: false` with a message listing available conditions and the CLI command to choose one.

3. **Apply executable actions.** Each action is applied via the operator:
   - `add-wire` → `operator.addWire({ from, to, carries, error, condition })`
   - `remove-wire` → `operator.removeWire(from, to)`
   - `resume-gate` → `operator.resumeGate(pieceId, {}, firstCondition)` (uses the first condition from the conditions list)

4. **Add advisory actions as pending.** Each advisory action appears in the result with `success: false` and its note.

5. **Verify** (only if executable actions were applied):
   - Re-test the piece via `operator.test(pieceId, {})`
   - For `add-wire` fixes: verified if output is not an error signal, OR targets were routed (error wire catches the failure)
   - For `resume-gate` fixes: verified by reading state and confirming the gate is no longer in `suspendedGates`

6. **Report.** Return `HealResult` with `applied`, `verified`, all action results, and the post-fix test output.

### No Rollback

The healer never rolls back applied actions. `add-wire` and `resume-gate` are safe operations. If the wrong wire was added, the agent can `remove-wire` manually. This is a deliberate design choice — rollback adds complexity (what if the rollback fails?) without meaningful safety benefit for these operations.

### Multi-Condition Gates

When a gate has multiple outgoing conditions (e.g., `approved` and `rejected`), the healer does NOT auto-resume. It returns `applied: false` with a message:

```
Gate 'decision-gate' has multiple conditions: [approved, rejected].
Choose one: vict resume-gate decision-gate --condition <name>
```

The agent must choose which condition to resume. Auto-resuming with the first condition would be a silent decision that the agent didn't make.

---

## Confidence Calibration

Three confidence levels, calibrated by evidence strength:

| Level | When it fires |
|---|---|
| **high** | Handler error with clear evidence (explicit error or error signal). Gate stuck with suspended state. Missing error wire when handler throws. |
| **medium** | Contract mismatch detected (missing field identified, but whether to fix upstream or downstream is a judgment call). Join timeout (upstream cause uncertain). Dead letter (piece might intentionally produce nothing). |
| **low** | No symptoms detected. Store full (accumulation might be intentional — 20 entries could be normal operation). |

Store-full is always low confidence because the healer cannot distinguish intentional accumulation from a leak. A search history store with 50 entries might be working as designed. An error log with 50 entries is clearly broken. The agent makes that call.

---

## Contract Mismatch Detection

When a `handler-error` symptom is detected, the healer runs three heuristics to check whether the error is caused by an upstream data shape change. They run in order — if an earlier heuristic produces a contract-mismatch, the later ones are skipped.

### Heuristic 1: Property-Access Regex

Error message matches one of:
- `/cannot read propert.*?'(\w+)'/i`
- `/undefined.*\.(\w+)/i`
- `/property.*?'(\w+)'.*?not exist/i`

If matched, extract the field name. Check the event log for the most recent `node-processed` event from each upstream piece. If the extracted field doesn't exist in the upstream output keys → `contract-mismatch` with evidence `{ missingField, upstreamPieceId, upstreamOutput, upstreamKeys }`.

### Heuristic 2: Input/Output Contract Cross-Reference

Only runs when heuristic 1 did not produce a contract-mismatch.

Compares the diagnosed piece's declared input contract fields with the upstream piece's declared output contract fields. Only works when **both** pieces declare contracts (via `contracts.input` / `contracts.output` or `properties.input` / `properties.output`).

If the diagnosed piece expects fields that the upstream doesn't declare → `contract-mismatch` with evidence `{ missingFields, upstreamPieceId, expectedFields, upstreamOutputFields }`.

### Heuristic 3: Field Extraction + Upstream Evidence

Only runs when heuristics 1 and 2 did not produce a contract-mismatch.

Extracts a field name from the error message using broader patterns:
- `/(?:\w+\s+)?(\w+)\s+is\s+empty/i` — "Search query is empty" → `query`
- `/(?:\w+\s+)?(\w+)\s+is\s+required/i` — "Order ID is required" → `ID`
- `/(?:\w+\s+)?(\w+)\s+not\s+found/i` — "User not found" → `User`
- `/empty\s+\w+\s+(\w+)/i` — "Empty search query" → `query`
- `/empty\s+(\w+)/i` — "Empty query" → `query`
- `/missing\s+(?:field\s+)?['"?]?(\w+)['"?]?/i`
- `/invalid\s+(\w+)/i`

Also includes the property-access patterns from heuristic 1 (for error messages that don't have event log data in heuristic 1's scope but do in heuristic 3's).

**Stop-word filter:** Extracted fields are checked against `NON_FIELD_WORDS`:
```
database, server, network, connection, request, response,
timeout, error, failed, refused, unavailable, service,
handler, invalid, missing, empty, null, undefined,
api, http, url, file, module
```

If the extracted field matches a stop-word (case-insensitive), it is rejected — "Database is empty" extracts "database" but that describes the error circumstance, not a data field.

If the extracted field passes the filter, check the event log for the upstream piece's most recent output. If the field doesn't exist in the upstream output keys (and the upstream payload isn't error-signal-shaped) → `contract-mismatch`.

### Safety Net: Upstream Evidence Enrichment

If all three heuristics fail to produce a contract-mismatch, the handler-error symptom is enriched with upstream data as evidence:
- `upstreamPieceId` — the upstream piece ID
- `upstreamOutputFields` — the keys of the upstream's most recent output

This gives the agent enough information to investigate further, even when the heuristics can't confirm a mismatch. The enrichment only happens when the upstream payload is not error-signal-shaped and has at least one key.

---

## Error Wire Target Selection

When `missing-error-wire` is detected, the healer must determine where to route the new error wire. `findOrCreateErrorTarget()` checks in priority order:

1. **Function with write behavior in trace neighborhood.** Scan trace nodes for a `function` piece whose `behavior === 'write'`. This catches dedicated error handlers like `log-error`.

2. **Function with write behavior in full state.** When the error wire to the error handler was removed (the break that caused the problem), the handler drops out of the trace but still exists in the graph. Scan ALL pieces in `state.pieces` for write-behavior functions.

3. **Store in trace neighborhood.** If no write-behavior function exists, check trace nodes for a `store` piece.

4. **Store in full state.** Check `state.dataStores` for any existing store.

5. **Suggestion.** If none of the above exist, return `"error-store"` as a suggested piece name for the agent to create.

---

## CLI Surface

Two commands, designed to be piped together.

### vict diagnose \<piece-id\>

Returns a `Diagnosis` JSON object.

```bash
vict diagnose broken-piece
```

Output:
```json
{
  "pieceId": "broken-piece",
  "symptoms": [
    { "type": "handler-error", "pieceId": "broken-piece", "detail": "...", "evidence": {...} }
  ],
  "rootCause": "handler-error",
  "fix": {
    "description": "Handler on 'broken-piece' throws: ...",
    "actions": [
      { "type": "replace-handler", "pieceId": "broken-piece", "detail": {...} }
    ],
    "risk": "moderate"
  },
  "confidence": "high"
}
```

Options:
- `--port <number>` — server port (default: 4321)
- `--host <string>` — server host (default: localhost)
- `--format <json|compact>` — output format (default: json)

### vict heal --diagnosis \<json\>

Applies a diagnosis and returns a `HealResult` JSON object. Accepts diagnosis JSON via `--diagnosis` flag or stdin.

```bash
# Via flag
vict heal --diagnosis '{"pieceId":"broken-piece",...}'

# Via pipe
DIAGNOSIS=$(vict diagnose broken-piece)
vict heal --diagnosis "$DIAGNOSIS"
```

Output:
```json
{
  "applied": true,
  "verified": true,
  "diagnosis": { ... },
  "actions": [
    { "action": { "type": "add-wire", ... }, "success": true }
  ],
  "postFixTest": {
    "output": { ... },
    "error": null,
    "contract": { "declared": "", "valid": true }
  }
}
```

### The Pipe Pattern

The diagnose → heal pipeline is the standard agent workflow:

```bash
DIAGNOSIS=$(vict diagnose broken-piece)
vict heal --diagnosis "$DIAGNOSIS"
```

This separation lets the agent inspect the diagnosis before healing. The agent can modify the diagnosis JSON (e.g., choosing a different error wire target) before passing it to `heal`.

---

## Type Definitions

All healer types from `agent/src/types.ts`.

```ts
/** Symptom types the healer detects */
type SymptomType =
  | 'handler-error'       // Handler threw (explicit or hidden by error wire)
  | 'contract-mismatch'   // Data shape doesn't match expectations
  | 'missing-error-wire'  // Piece can fail but has no error wire
  | 'store-full'          // Store has ≥ 20 entries
  | 'dead-letter'         // Piece receives data but produces nothing
  | 'gate-stuck'          // Gate is suspended awaiting resume
  | 'join-timeout';       // Join encountered an error

/** A single observed symptom */
interface Symptom {
  type: SymptomType;
  pieceId: string;        // Piece that exhibits this symptom
  detail: string;         // Human-readable description
  evidence: any;          // Structured evidence (varies by type)
}

/** Complete diagnosis of a piece */
interface Diagnosis {
  pieceId: string;        // The diagnosed piece
  symptoms: Symptom[];    // All detected symptoms
  rootCause: string;      // Selected root cause type
  fix: ProposedFix;       // Proposed fix with actions
  confidence: 'high' | 'medium' | 'low';
}

/** Fix proposal */
interface ProposedFix {
  description: string;    // Human-readable fix summary
  actions: FixAction[];   // Actions to take
  risk: 'safe' | 'moderate' | 'destructive';
}

/** Fix action types */
type FixActionType =
  | 'replace-handler'     // Advisory: fix handler source code
  | 'add-behavior'        // (reserved, not used by healer)
  | 'add-wire'            // Executable: add an edge
  | 'remove-wire'         // Executable: remove an edge
  | 'replace-piece'       // Advisory: change piece definition
  | 'clear-store'         // Advisory: clear store entries
  | 'resume-gate';        // Executable: resume a suspended gate

/** A single fix action */
interface FixAction {
  type: FixActionType;
  pieceId: string;        // Target piece
  detail: any;            // Action-specific details
}

/** Result from applying a diagnosis */
interface HealResult {
  applied: boolean;       // Whether executable actions were applied
  verified: boolean;      // Whether post-fix verification passed
  diagnosis: Diagnosis;   // The diagnosis that was applied
  actions: Array<{
    action: FixAction;    // The action that was attempted
    success: boolean;     // Whether it succeeded
    error?: string;       // Error message if not successful
  }>;
  postFixTest?: any;      // Test result after applying fixes
}
```

---

## Design Decisions

### Why No Rollback

Applied actions are safe, reversible operations. `add-wire` adds a wire — the agent can `remove-wire` if it was wrong. `resume-gate` resumes a gate — the flow continues. Rollback adds complexity (partial failures, state corruption from failed rollbacks) without meaningful safety benefit. The healer reports honestly: applied, verified, and what the post-fix state looks like.

### Why Advisory vs Executable Split

The healer cannot write code, modify blueprints, or make semantic decisions about handler logic. It can add wires and resume gates — mechanical operations with clear success/failure semantics. Handler fixes require understanding business logic. Store clears require knowing whether accumulation is intentional. The split ensures the healer only does what it can do correctly.

### Why Store-Full is Low Confidence

20 entries might be a leak or normal operation. A search history store with 25 entries is probably fine. An error log with 25 entries is probably broken. The healer cannot distinguish these cases. Low confidence signals to the agent: "I noticed this, but you decide."

### Why Multi-Condition Gates Don't Auto-Resume

Choosing between `approved` and `rejected` is a business decision. Auto-resuming with the first condition would be a silent choice the agent didn't make. The healer reports the options and lets the agent decide. Single-condition gates are auto-resumed because there's only one possible path.

### Why Field Extraction Uses Regex Patterns

Error messages are freeform strings from handler code. There's no structured error format — handlers throw whatever they throw. Regex extraction is the pragmatic approach: catch the common patterns (`"X is empty"`, `"cannot read property 'X'"`, `"X is required"`), filter out error circumstances via stop-words, and check against actual upstream data. It's not perfect, but it's honest — when it can't confirm a mismatch, the upstream evidence enrichment gives the agent raw data to reason from.

### Why Error Signal Detection Matters

When error wires exist, the processor catches handler throws and returns them as normal output. Without `isErrorSignal()`, the healer would see a successful test with output data and miss the handler failure entirely. This is not an edge case — it's the normal behavior for any function that has error handling wired up.

### Why Error Wire Target Scans Full State (Not Just Trace)

When an error wire is removed as part of a break test, the error handler piece drops out of the trace neighborhood (it's no longer reachable from the diagnosed piece). But it still exists in the graph. Scanning `state.pieces` in addition to the trace ensures the healer finds existing error handlers even when they're disconnected.

---

## Field-Tested Evidence

Phase 14 evaluation results:

- **7 evaluation runs** against progressively harder breaks
- **Final result: PASS** — 5/5 breaks diagnosed correctly
- **0 source code reads** — the healer's diagnosis provided enough information
- **Breaks tested:**
  1. Handler error (broken handler code) — detected as `handler-error`, enriched with upstream evidence
  2. Error wire removed — detected as `handler-error` + `missing-error-wire`, fix proposed `add-wire` to existing error handler
  3. Upstream data shape change (field rename) — detected as `handler-error` + `contract-mismatch` via property-access regex, root cause correctly identified as upstream piece
  4. Upstream data shape change (no declared contracts) — detected as `handler-error` + `contract-mismatch` via event log field extraction, extracted "query" from "Empty search query" and found it missing from upstream `{searchQuery, validated}`
  5. Gate stuck — detected as `gate-stuck`, conditions listed correctly

The healer never produced a false positive contract-mismatch. Stop-word filtering correctly rejected "database" from "Database is empty". Upstream evidence enrichment fired for genuine handler errors that weren't data shape problems.
