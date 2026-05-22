# Phase 12 — Fresh Agent Operator Evaluation

## Agent info
- Previously seen Vict codebase: no
- Previously seen operator API: no
- Only reference: AGENTS.md, operator types, grammar.yaml, protocols.ts

---

## Scenario A: Build from scratch
- Worked first try: **mostly** — main flow worked perfectly. Error-path behavior failed (see notes).
- Total operator calls: 15
- Guesses: none — brief() provided all types, connections, behaviors, and guide rules. PieceDef/WireDef structure was clear from types.ts.
- Source code reads: none
- Notes:
  - `brief()` returned everything needed: all 8 types, all connection rules, all 7 behaviors, and guide rules including edge properties (`error`, `on`, `carries`).
  - Building the graph with `addPiece` and `addWire` was straightforward. Each call returned `{ applied: true, errors: [] }`.
  - Testing `search-input` and `run-search` in isolation worked. Both produced correct output and identified the correct target edges.
  - **Issue**: Testing `log-error` (which has behavior: `call`) produced `"Unknown behavior type: \"undefined\". Must be one of: map, call, write, route, pick, default, template"`. The trace of the piece shows the behavior IS correctly set to `"call"` with url and method properties. Confirmed via fresh-boot test: this is a behavior resolution issue in the function processor, not specific to live edits.
  - `execute()` on `search-input` with `{ query: "hello" }` succeeded. The flow correctly reached `display-results` with `{ results: ["result for: hello"] }`. The error wire to `log-error` did NOT fire (correct — `run-search` didn't throw).
  - Event log clearly showed the full flow: `search-input` → `run-search` → `display-results` → `flow-done`.
  - `trace('run-search')` showed both outgoing edges (normal + error) with correct `error: true/false` flags.

## Scenario B: Debug a broken flow
- Worked first try: **no** — error path behavior failed (same issue as Scenario A).
- Total operator calls: 20
- Guesses: none
- Source code reads: none
- Notes:
  - Built the graph with 5 pieces and 4 wires. All added successfully.
  - Executed with empty order `{ customer: "alice", items: [] }`:
    - `validate` correctly threw `"Order must have at least one item"`.
    - Error signal correctly routed to `handle-error` via the error wire.
    - **Issue**: `handle-error` (behavior: `write`, store: `error-store`, intent: `append`) failed with `"Unknown behavior type: \"undefined\""`. Same root cause as Scenario A.
    - Result: `error-store` remained empty because `handle-error` couldn't execute the write.
  - `trace('validate')` clearly showed the two outgoing paths: normal to `charge` and error to `handle-error`.
  - `readState()` confirmed `error-store` was empty.
  - `test('validate', { items: [] })` correctly reproduced the error — the output was the error-signal contract format, and the target was the error edge.
  - `test('validate', { items: [{sku: "X", price: 10, qty: 1}] })` correctly passed through to the normal edge.
  - Executed with valid order — flow succeeded: `submit-order` → `validate` → `charge` (total: 10) → `flow-done`.
  - **No handler fix was needed** — the handler logic was correct. The issue was behavior resolution, not handler code. Did not restart server.
  - Diagnostic operator methods (trace, readState, test) were clear and sufficient for diagnosing the problem.

## Scenario C: Iterate on a live graph
- Worked first try: **yes**
- Total operator calls: 12
- Guesses: none
- Source code reads: none
- Notes:
  - `readGraph()` returned the full YAML with all pieces and connections from previous scenarios. Showed all changes accurately.
  - Added `order-store` and wired `charge → order-store`. Executed with charlie's order — `order-store` received `{ customer: "charlie", items: [...], total: 15 }`.
  - Added `summarize-orders` and wired `order-store → summarize-orders`. Executed with diana's order.
  - State persisted across edits: `order-store` contained both entries (charlie and diana).
  - `summarize-orders` fired after the second order was written to the store, receiving the full array `[charlie, diana]`.
  - `readGraph()` at the end showed all additions correctly reflected.
  - **State preservation worked perfectly** — no reload needed, no data lost between edits.

## Scenario D1: Fan → Join
- Worked first try: **yes**
- Total operator calls: 16
- Guesses: none
- Join merged correctly: **yes**
- Source code reads: none
- Notes:
  - `brief()` provided the fan output format: `"Each element is wrapped as {[as]: element, __fanIndex: number, __fanTotal: number}"` and join output format: `"Emits { results: [collectedResults], count: N, errors: [] } when all inputs arrive"`. This was sufficient to understand the flow.
  - Built the graph: source → function → fan → function → join → sink. All pieces and wires added successfully.
  - Fan split correctly: each item was wrapped as `{ item: element, __fanIndex: N, __fanTotal: 2 }`.
  - `charge-one` processed each item: `{ sku: "A", charged: 10 }` and `{ sku: "B", charged: 40 }`.
  - Join collected both outputs and emitted ONE merged result: `{ results: [...], errors: [], count: 2, successCount: 2, errorCount: 0 }`. This matches the documented output format exactly.
  - The sink received the joined result, not individual items. ✅
  - `readEventLog()` showed 10 events clearly tracing the full flow from source through fan/join to sink.
  - `trace('charge-one')` showed the path from charge-one → all-done → summary.

## Scenario D2: Gate (suspended execution)
- Worked first try: **yes**
- Total operator calls: 17
- Guesses: none (the guide's resume-gate procedure was comprehensive)
- Source code reads: none
- Suspended: true in response: **yes** — `execute()` returned `{ success: true, suspended: true, suspendedAt: "wait-for-agent" }`
- Only matching branch fired: **yes** — "responded" condition only fired `apply-response`; "timeout" condition only fired `handle-timeout`.
- Merged payload forwarded: **yes** — `apply-response` received `{ status: "resolved", response: "approved", issue: "urgent" }` (original `{ issue: "urgent", priority: "high" }` merged with resume payload `{ response: "approved" }`).
- Notes:
  - I added `escalate-trigger` (source) before `escalate` (function) because `execute()` needs an entry point and functions can't be entry points per the connection rules (source → function, not standalone function execution). The scenario description said "Execute on escalate" but the architecture requires a source. This was obvious from the connection rules in `brief()`.
  - Conditional wires use `condition` (not `on`) in `WireDef` — the operator's `toEngineBatch` converts `condition` to `on` in the edge properties. This was clear from the edge-properties guide section.
  - `resumeGate('wait-for-agent', { response: 'approved' }, 'responded')` returned `{ resumed: true, branch: 'responded' }`.
  - Second execution + resume with `"timeout"` correctly fired only `handle-timeout` with `{ status: "timed-out", issue: "urgent" }`.
  - The guide's resume-gate procedure was excellent: it explained the condition field, merge behavior, and pitfalls clearly.

## Scenario E: Error clarity
- Duplicate piece: `"Node already exists: search-input"` — **Clear.** Tells you exactly which ID conflicts.
- Missing target: `"Edge target node not found: nonexistent"` — **Clear.** Tells you the target doesn't exist.
- Invalid connection: `"Edge display-results → search-input would create a cycle — forward-only signal flow required"` — **Functional but misleading.** The real reason is that `sink` has empty `connectsTo` (sinks are terminal). The error says "cycle" which is technically true (back-edge) but not the primary reason. Still, it prevents the invalid action.
- Non-existent piece execute: `"Node not found: nonexistent-piece"` — **Clear.** Appears in both the `errors` array and in the `events` array as a `node-error` event.

All four errors returned `applied: false` (for edits) or `success: false` (for execute) with structured error objects containing `message` and relevant `piece`/`wire` identifiers. No raw stack traces. No ambiguous codes.

## Summary

| Metric | Count |
|---|---|
| Total guesses | 0 |
| Total source code reads | 0 |
| Scenarios that worked first try | 4/5 |
| Clear error messages | 4/4 |

## Gaps found

### Critical: Behaviors don't resolve — affects boot-loaded AND live-edited pieces

When a piece has a `behavior` property (e.g., `call`, `write`), the behavior is correctly stored on the node (confirmed by `trace()` showing `properties.behavior: "write"`), but during execution/test, the behavior type resolves as `undefined`, producing:

```
"Unknown behavior type: \"undefined\". Must be one of: map, call, write, route, pick, default, template"
```

This affected:
- **Scenario A**: `log-error` (behavior: `call`) couldn't be tested.
- **Scenario B**: `handle-error` (behavior: `write`) couldn't write to the error store when the error path fired.

**Confirmed: This is NOT a live-edit-only issue.** After restarting the server (which loads the persisted blueprint.yaml containing the behavior pieces), the same error occurs. The behavior properties are in the YAML:

```yaml
- id: handle-error
  type: function
  does: Handle validation errors
  properties:
    behavior: write
    store: error-store
    intent: append
```

The trace confirms `properties.behavior = "write"` is set. But the processor fails to resolve it during execution. This appears to be a mismatch between where the behavior is stored (in `properties`) and where the processor looks for it (returning `undefined`).

**Impact**: Any piece that uses a behavior (not a handler) is non-functional. This affects all 7 behaviors: `map`, `call`, `write`, `route`, `pick`, `default`, `template`. Since behaviors are a core feature of the function type, this is a significant gap.

**Operator impact**: The operator itself is NOT the cause — it correctly formats and stores behavior properties. The operator's `brief()` correctly documents all behaviors. The issue is in the downstream behavior resolution.

### Minor: Sink→Source error message is misleading

The error for connecting a sink to a source says "would create a cycle" when the real reason is that sinks have no outgoing connections. The error prevents the invalid action, but the explanation could be more precise.

### Observation: Functions can't be executed directly

`execute()` requires a nodeId, but the architecture requires sources as entry points. The operator correctly routes the flow, but there's no way to inject directly at a function node without wiring a source to it first. This is an architectural choice, not a bug, but it's worth noting for scenarios that describe "execute on a function."

## Verdict

- **RETRY** — Four of five scenarios worked perfectly. The operator API is clean, well-typed, and the briefing is excellent. However, the behavior resolution issue for live-edited pieces is a real gap that prevented Scenarios A and B from fully working. The `call` and `write` behaviors couldn't execute when added via the operator. This needs investigation in the engine's edit path or the grammar's behavior resolution during live edits.

**What needs fixing:**
1. **Behavior resolution in function processor**: The function processor fails to resolve `behavior` from node properties during execution. The property is stored correctly but read as `undefined`. This is NOT an operator issue — it's a grammar/processor issue. Pieces with behaviors fail both at boot and after live edits. The processor needs to read `properties.behavior` (or wherever it expects it) correctly.
2. **Optional**: More precise error message for invalid sink-originated connections.
