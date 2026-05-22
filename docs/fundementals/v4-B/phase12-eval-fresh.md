# Phase 12 — Field Test Results

## About this agent
- First time using Vict: yes
- Previously seen Vict source code: no
- Documentation used: brief(), grammar.yaml, protocols.ts, operator.ts, types.ts

## Step 1: Learn the framework
- Brief() provided enough to start: **yes**
- Missing from briefing:
  - Handler file location convention — the guide says "Create src/handlers/[name].ts" but doesn't specify relative to what (app dir? root?). Had to grep runtime/src/cli.ts to confirm it's `<app-dir>/handlers/*.ts`.
- Guesses during brief: **none**

## Step 2: Search flow
- Worked first try: **yes**
- Operator calls: 11 (4 addPiece, 3 addWire, 2 test, 1 execute, 1 readState)
- Guesses: **none** — all piece types, properties, behaviors, and wire formats were clear from the briefing
- Source code reads: **1** — grepped `runtime/src/cli.ts` for handler directory path
- Failures: **none**

## Step 3: Order validation
- Worked first try: **yes**
- Operator calls: 14 (1 readGraph, 5 addPiece, 4 addWire, 2 execute, 1 readState, 1 clearEventLog)
- Error wire worked: **yes** — empty order correctly routed through validate → handle-error → error-store
- Write behavior fields clear: **yes** — briefing clearly listed `store` (required) and `intent` (required: append, replace-all, upsert, delete)
- Guesses: **none**
- Source code reads: **none**
- Note: Error store had duplicate entries per error (2 instead of 1). Likely the write behavior writes AND the node-processed event also stores. Not a blocker.

## Step 4: Fan → Join
- Worked first try: **mostly** — fan/join pipeline worked perfectly, but couldn't remove old `charge` piece via operator
- Operator calls: 19 (initial build: 1 removePiece + 5 addPiece + 5 addWire + 1 execute + 1 trace = 13; cleanup attempts: 2 removeWire + 1 removePiece + 1 trace + 1 readGraph = 5; verify: 1 execute)
- Join merged correctly: **yes** — emitted exactly `{ results: [...], count: N }` with all items, sink received ONE delivery
- Fan outputFormat clear from briefing: **yes** — `"Each element is wrapped as {[as]: element, __fanIndex: number, __fanTotal: number}"`
- Join behavior clear from briefing: **yes** — `"Emits { results: [collectedResults], count: N, errors: [] } when all inputs arrive"`
- Guesses: **1** — assumed `removeWire('validate', 'charge')` would work with `from->to` format. It didn't.
- Source code reads: **none**
- Failures: `removeWire` failed because the operator constructs edge IDs as `from->to` but actual engine edge IDs are scoped like `flow:from->to:N`. Had to manually edit `blueprint.yaml` to remove the old wire and piece.

## Step 5: Gate
- Worked first try: **yes**
- Operator calls: 17 (5 addPiece, 8 addWire, 4 execute/resume)
- Execute returned suspended: true: **yes** — `suspended: true, suspendedAt: "wait-for-manager"`
- ResumeGate returned correct branch: **yes** — `branch: "approved"` and `branch: "rejected"` respectively
- Only matching branch fired: **yes** — approved branch went through approve→charge-each→...→order-result; rejected branch went through reject→order-result only
- Merged payload correct: **yes** — resume payload `{ manager: "John" }` merged with original order data
- Gate/resume in briefing: **yes** — guide has a full `resume-gate` procedure with steps and pitfalls
- Guesses: **none**
- Source code reads: **none**
- Note: Cheap orders ran through old wire too (because removeWire bug), but gate mechanism itself was flawless.

## Step 6: Live iteration
- State persisted across edits: **yes** — added analytics-store, write-analytics, generate-report, and wires without restart. Existing data preserved.
- Operator calls: 11 (1 readGraph, 3 addPiece, 3 addWire, 2 execute, 2 readState)
- Guesses: **none**

## Step 7: Error responses
- Duplicate piece error: `"Node already exists: validate"`
- Missing target error: `"Edge target node not found: non-existent-piece"`
- Non-existent piece execute error: `"Node not found: non-existent-source"`
- Were errors clear and specific: **yes** — all errors identify the exact problem and the affected node/edge
- Bonus findings:
  - Missing source error: `"Edge source node not found: ghost-piece"` — also clear
  - Invalid piece type: accepted silently (engine design — types are interpreted by grammar, not engine)

## Total counts
- Total operator calls: ~78
- Total guesses: 1 (removeWire ID format)
- Total source code reads: 1 (grepped runtime/src/cli.ts for handler path)
- Scenarios that worked first try: 5/6 (Step 4 had the removeWire edge ID mismatch)

## Gaps

### Critical

1. **`removeWire` constructs wrong edge IDs** — The operator's `toEngineBatch` converts `{ from, to }` to edge ID `from->to`, but the engine generates edge IDs as `flow:from->to:N` (scoped with flow name and counter). This makes `removeWire` non-functional for any wire that was added via `addWire`. The operator has no way to remove edges at all through its API. **Workaround:** manually edit `blueprint.yaml` and restart.

### Minor

2. **Handler directory not in briefing** — The guide says "Create src/handlers/[name].ts" but doesn't specify it's relative to the app directory. The actual convention is `<app-dir>/handlers/*.ts`. Not in the briefing, had to check runtime source.

3. **Store duplication with write behavior** — When a function with `write` behavior writes to a store AND has a wire to that store, data appears twice. Not clear from briefing whether the write behavior alone is sufficient (no wire needed) or if the wire is needed.

4. **Invalid piece type accepted silently** — Adding a piece with type `nonexistent-type` succeeds. This is by design (engine doesn't interpret types), but an agent might expect validation.

## What Worked Well

1. **brief() is comprehensive** — Everything needed to build was there: types, behaviors with all fields, connection rules, edge properties, guide procedures. No need to read source.
2. **Error wire mechanism** — Dead simple: `error: true` on the wire. Error signals flow automatically.
3. **Fan/Join** — Worked exactly as described. Fan splits, join collects into `{ results: [...], count: N }`.
4. **Gate suspension** — `execute()` clearly returns `suspended: true`. `resumeGate()` clearly returns the branch. Merged payloads work.
5. **Live editing** — State persists perfectly across `addPiece`/`addWire` calls. No restart needed for graph changes.
6. **Error messages** — Every error is specific, identifies the exact node/edge, and tells you what went wrong.
7. **route behavior** — Clean branching on a field value with named conditions. Wires use `condition` property to match.

## Verdict

- **RETRY** — Step 4 revealed that `removeWire` is broken due to edge ID mismatch. An agent cannot remove wires from a live graph, which makes iterative editing impossible when you need to restructure connections. Everything else worked. The fix is straightforward: the operator needs to either:
  1. Look up the actual edge ID before removing (using trace or state), or
  2. Support removing by `{ from, to }` pattern and let the engine find the matching edge, or
  3. Change `addWire` to use `from->to` as the edge ID format (matching removeWire expectations)
