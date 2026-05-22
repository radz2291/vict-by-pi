# Phase 12 — Field Test Results

## About this agent
- First time using Vict: yes
- Previously seen Vict source code: no
- Documentation used: brief(), grammar.yaml, protocols.ts, operator.ts types

## Step 1: Learn the framework
- Brief() provided enough to start: yes
- Missing from briefing: The relationship between handlers and behaviors — that a piece with a behavior does NOT run its handler (the behavior replaces the handler logic). This was the single biggest gap.
- Guesses during brief: none

## Step 2: Search flow
- Worked first try: yes
- Operator calls: 11
- Guesses: none — all piece types, behaviors, wire properties were clear from briefing
- Source code reads: none
- Failures: none

## Step 3: Order validation
- Worked first try: yes
- Operator calls: 13
- Error wire worked: yes — empty order correctly routed through error path (validate → handle-error → flow-done)
- Write behavior fields clear: yes — `store` and `intent` were well-documented in the briefing behaviors section
- Guesses: none
- Source code reads: none

## Step 4: Fan → Join
- Worked first try: yes
- Operator calls: 14
- Join merged correctly: yes — emitted exactly ONE delivery with `{ results: [...], count: 3, errors: [], successCount: 3, errorCount: 0 }`
- Fan outputFormat clear from briefing: yes — grammar.yaml says `{[as]: element, __fanIndex, __fanTotal}`
- Join behavior clear from briefing: yes — grammar.yaml says `{ results: [...], count: N, errors: [], successCount: N, errorCount: N }`
- Guesses: none
- Source code reads: none

## Step 5: Gate
- Worked first try: no
- Operator calls: ~40 (across multiple debugging attempts)
- Execute returned suspended: true: yes — `suspended: true, suspendedAt: 'wait-for-manager'`
- ResumeGate returned correct branch: yes — `branch: 'approved'` and `branch: 'rejected'`
- Only matching branch fired: yes — approved path went through approve → charge pipeline; rejected path went through reject → order-result
- Merged payload correct: partially — the merge happens at the gate, but top-level fields (manager, approved) are lost when the payload passes through fan (which wraps only the array items)
- Gate/resume in briefing: yes — guide.procedures['resume-gate'] clearly explains the flow
- Guesses: 1 — Initially combined handler + route behavior on one piece, assuming both would run. The behavior replaced the handler. The guide says "One verb per behavior. Multiple steps = write a handler" which hints at this, but it was easy to miss.
- Source code reads: none
- Additional issue: Removing a piece with connected wires requires removing wires first — this was discovered through error messages (which were clear: "Node has N connected wire(s) — remove wires first"). This is reasonable but caused friction during debugging.
- Additional issue: Server crashed (ECONNRESET) on one rejected gate resume. The rejected flow worked correctly on a fresh server restart.

## Step 6: Live iteration
- State persisted across edits: yes — analytics-store retained data across piece additions and wire changes
- Operator calls: 14 (10 + 4 across two runs)
- Guesses: 1 — initially wired summary directly to analytics-store, but realized stores need a write behavior to accept data. Added an intermediate log-analytics function with write behavior instead. The guide actually says "Write behavior stores data automatically — no wire from the function to the store is needed" which explains this, but I misread it initially.

## Step 7: Error responses
- Duplicate piece error: `"Node already exists: validate"`
- Missing target error: `"Edge target node not found: nonexistent-piece"`
- Non-existent piece execute error: `"Node not found: nonexistent-piece"`
- Missing source error: `"Edge source node not found: ghost"`
- Non-existent piece remove error: `"Node not found: phantom"`
- Were errors clear and specific: yes — every error message tells you exactly what went wrong and includes the relevant piece ID. The edit operations return `applied: false` with structured errors.

## Total counts
- Total operator calls: ~97 (11 + 13 + 14 + ~40 + 14 + 5, approximate due to Step 5 debugging)
- Total guesses: 2
- Total source code reads: 0
- Scenarios that worked first try: 4/6 (Steps 1, 2, 3, 4, 6 worked cleanly; Steps 5 had friction)

## Gaps

1. **Handler vs behavior interaction**: The briefing does not clearly state that a behavior on a function piece REPLACES the handler execution. The guide rule says "One verb per behavior. Multiple steps = write a handler" — this is a hint, but it reads as advice, not a constraint. The briefing should explicitly state: "If a piece has both a handler and a behavior, the behavior takes precedence and the handler will NOT execute."

2. **Piece removal requires wire removal first**: The operator's `removePiece` fails if the piece has connected wires. The error message is clear ("remove wires first"), but the operator could auto-remove wires, or at least provide a convenience method. This is a UX gap, not a documentation gap.

3. **Merged payload through fan/join**: When a gate-resumed payload passes through a fan, top-level fields from the merge (like `manager`, `approved`) are lost because fan only wraps the array elements. This is expected behavior given fan's documented output format, but it's a subtle gotcha when combining gates with fan/join pipelines.

4. **Execute returning suspended for completed cheap orders**: In Step 6, a cheap order ($15) returned `suspended: true` despite completing the full flow without hitting the gate. The event log showed it went through the charge pipeline correctly. This might be stale gate state or a reporting issue.

5. **Server crash on rejected gate flow**: The server crashed (ECONNRESET) during the rejected gate resume test. The rejected flow itself worked correctly after a restart, but the crash during the test was unexpected.

6. **Handler file naming**: The guide says "Filename must match properties.handler value" — this was clear. But it doesn't explain the export convention in detail. The add-handler procedure says "Export default async function(input, ctx)" which was sufficient.

## Verdict

- **RETRY** — 4 of 6 steps worked first try. The remaining 2 (Steps 5 and 6) had friction that could be resolved.

### What needs fixing:

1. **Brief should explain behavior/handler precedence**. Add a clear rule: "A piece can have a handler OR a behavior, not both. If both are specified, the behavior takes precedence." This single addition would have prevented the Step 5 debugging loop.

2. **removePiece should auto-disconnect wires** (or provide `removePieceDeep`). Requiring manual wire removal before piece removal is correct for safety, but for an agent workflow, a batch removal would be more efficient. The operator could provide `removePiece(id, { disconnectWires: true })`.

3. **Investigate the `suspended: true` on non-suspended executions**. A cheap order that completes the full flow without hitting a gate should return `suspended: false`.

4. **Investigate server crash on rejected gate resume**. The server should not crash on a valid gate resume operation.

5. **Consider adding fan metadata passthrough**. When a payload with extra top-level fields (like `manager`, `approved`) passes through a fan, those fields are lost. Consider allowing fan to attach parent metadata to each emitted item, or provide a way to merge context back after join.

### What worked well:

- `brief()` is excellent — comprehensive, structured, provides everything needed
- Piece types, behaviors, and connection rules are all discoverable from the briefing
- Error messages are specific and actionable
- `test()` for isolated piece testing is very useful for debugging
- `trace()` provides clear visibility into the graph structure
- Fan/join pipeline worked exactly as documented on first try
- Live editing with state persistence is seamless
- The operator API surface is well-designed — each method maps to one operation
- Wire properties (error, condition/carries) are intuitive
