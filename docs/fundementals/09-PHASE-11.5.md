# Phase 11.5 — Fix Critical Gaps Found in Phase 11

## Before you start

1. Phase 11 completed with PASS WITH GAPS. The results doc is at `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase11-results-01.md`. READ IT.
2. All Phase 11 fixes (gaps 1-10) are already in the codebase. The 3 critical gaps below are still unfixed.
3. Run tests to confirm nothing regressed:
   ```bash
   cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/grammar && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/lang-app && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npm test
   ```

## Purpose

Phase 11 found 3 critical gaps that block Phase 12. Fix them, then re-run the affected scenarios to verify.

The 3 gaps are:

| # | Gap | Why it blocks Phase 12+ |
|---|---|---|
| **4b** | Live-edited pieces invisible to type processors | Operator will add pieces that don't process. Store writes nothing, fan doesn't fan, handlers don't run. |
| **15** | No gate resume API | Planner will plan gates that can't be resumed. Agent hits a wall at every gate pattern. |
| **2/3** | Edit format spec/engine mismatch | Any agent reading the gateway spec will send the wrong format. The most basic operation has wrong documentation. |

## Step 1: Fix Gap #4b — Live-edited pieces invisible to type processors

### The problem

When `/edit` adds a node to the engine, the grammar's `pieces` Map (a `Map<string, PieceDefinition>`) is not updated. When the engine processes that node, the grammar's `processNode` does:

```ts
const piece = ctx.pieces.get(node.id);
if (!piece) return { result: payload, targets: [] }; // passthrough — piece not found
```

So any piece added via `/edit` that needs its type processor (store, fan, gate, join, function with handler, function with behavior) falls through to passthrough. Only pieces that were in the original blueprint load have their definitions in the grammar's Map.

### The fix

When `/edit` adds or removes pieces, the grammar's `pieces` Map must be updated to match.

Two approaches. Pick one and implement it:

**Approach A: Engine emits events, grammar listens**

The engine fires `node-added` and `node-removed` events during `/edit`. The grammar subscribes to these events and updates its `pieces` Map.

```ts
// In grammar module
engine.on('node-added', (node) => {
  const piece = nodeToPiece(node);
  this.pieces.set(piece.id, piece);
});
engine.on('node-removed', (nodeId) => {
  this.pieces.delete(nodeId);
});
```

Pros: Clean separation. Grammar stays reactive. No coupling in the HTTP handler.
Cons: Grammar must know how to convert engine nodes to piece definitions.

**Approach B: Edit handler syncs explicitly**

The HTTP `/edit` handler, after successfully adding nodes to the engine, calls a sync method on the grammar.

```ts
// In runtime HTTP handler
const result = engine.edit(batch);
if (result.applied) {
  app.grammar.syncPieces(engine.getNodes());
}
```

Pros: Simple. Explicit. Easy to trace.
Cons: HTTP handler knows about grammar internals. Tighter coupling.

**Pick whichever approach fits the architecture better.** The key requirement is: after any `/edit` call, `ctx.pieces.get(nodeId)` must return the piece definition for every node in the engine.

### Verify

After fix, this must work:

1. Boot an app with an empty blueprint
2. `POST /edit` — add a `store` piece called `my-store`
3. `POST /edit` — add a wire from an existing function to `my-store`
4. `POST /execute` — run the flow
5. `GET /state` — `my-store` must contain data (not empty passthrough)

If `my-store` is empty or the processor fell through to passthrough, the fix didn't work.

Also test with `fan`, `gate`, and a `function` with a handler. All must process correctly after live edit.

## Step 2: Fix Gap #15 — Add gate resume API

### The problem

`POST /execute` at a source node runs the flow. When execution hits a gate, it suspends and returns `deliveryMode: 'suspended'`. There is no way to resume a suspended gate from the HTTP API.

An agent can:
- Execute a flow → see the gate suspend
- See `suspended` in the execution result
- But cannot resume the gate to continue the flow

### The fix

Add a `POST /resume/:gateId` endpoint to the HTTP surface.

```
POST /resume/:gateId
Body: { "payload": { ... } }   // the external signal to inject

Success response:
{
  "resumed": true,
  "gateId": "wait-for-agent",
  "branch": "responded",
  "events": [ ... continuation events ... ],
  "duration": 45
}

Error response (gate not found or not suspended):
{
  "resumed": false,
  "error": "Gate 'wait-for-agent' is not suspended"
}
```

Implementation:

1. The engine stores suspended gate state (input signal + which gate node).
2. `POST /resume/:gateId` looks up the suspended gate.
3. Injects the payload at the gate.
4. The gate's condition logic determines which outgoing wire to follow (`responded` or `timeout`).
5. Delivery continues from the gate along the chosen wire.
6. Returns continuation events.

### Where to add

In `runtime/src/http.ts` (or wherever the HTTP routes are defined), add a new route:

```ts
app.post('/resume/:gateId', async (req, res) => {
  const { gateId } = req.params;
  const { payload } = req.body;
  const result = await app.resumeGate(gateId, payload);
  res.json(result);
});
```

The `AppInstance` or `Servable` interface needs a `resumeGate` method. The engine needs a way to look up suspended gates and inject a signal.

### Verify

After fix, this must work:

1. Build a gate flow: `escalate → wait-for-agent → apply (condition: responded) / timeout (condition: timeout)`
2. `POST /execute` at `escalate` with a payload
3. Response shows `deliveryMode: 'suspended'` at the gate
4. `POST /resume/wait-for-agent` with `{ "responded": true, "text": "approved" }`
5. Response shows continuation through the `apply` branch
6. `GET /event-log` shows the full sequence: escalate → gate → resume → apply

If the gate can't be resumed, or the response doesn't show which branch was taken, the fix didn't work.

## Step 3: Fix Gaps #2/#3 — Edit format reconciliation

### The problem

The gateway spec (`05-GATEWAY.md`) documents the `/edit` request body using a `piece`/`wire` wrapper format:

```json
{
  "add": [
    { "piece": { "id": "...", "type": "...", ... } },
    { "wire": { "from": "...", "to": "...", "carries": "...", ... } }
  ],
  "remove": [...]
}
```

But the engine actually uses a flat format where pieces and wires are different shapes in the same array, distinguished by their fields:

```json
{
  "add": [
    { "id": "...", "type": "...", "does": "...", ... },
    { "from": "...", "to": "...", "carries": "...", ... }
  ],
  "remove": [...]
}
```

### The fix

**Pick one format. Make the code and the spec match.**

Recommendation: **Use the flat format.** It's what the engine already processes. It's simpler. It doesn't require nested wrappers. The spec should document the flat format.

If the engine's edit API doesn't have a formal type definition for the request body, add one. Then update `05-GATEWAY.md` to document the actual format.

### What to update

1. **`05-GATEWAY.md`** — Update the `POST /edit` section to show the flat format. Update the request body example.
2. **Engine types** — Add `EditBatch`, `NodeDefinition`, `EdgeDefinition` types if they don't exist. These become the contract.
3. **Gateway HTTP handler** — If there's any transformation code that converts from wrapper to flat format, remove it. The flat format goes straight to the engine.
4. **Phase 12 operator** — The operator methods (`addPiece`, `addWire`, `edit`) should use these types. Document this in the operator interface.

### Verify

After fix:

1. Read `05-GATEWAY.md` — the edit format in the doc matches the format the engine accepts
2. `POST /edit` with the documented format — must work (add a piece, add a wire)
3. The format shown in `/graph` YAML output matches the format `/edit` accepts (round-trippable)

## Step 4: Fix Gap #5 — Handler path

### The problem

The spec says handlers live in `./src/handlers/*.ts` but the CLI boots with `handlers/` as the handler directory. Agent creates `test-app/src/handlers/` but the runtime looks for `test-app/handlers/`.

### The fix

Pick one. Align the code with the spec.

Recommendation: **Use `src/handlers/`** — it matches the 06-TEMPLATES.md convention and keeps all source under `src/`. Update the CLI to look for `config.handlers` relative to the app directory, with `./src/handlers/*.ts` as the default.

### Verify

Create a test app with handlers in `src/handlers/`. Boot it. Execute a flow that calls the handler. It must find and run the handler.

## Step 5: Fix Gap #7 — Make `carries` optional for unlabeled connections

### The problem

The parser requires `carries` on every connection, even when pieces don't declare `input`/`output` contracts. An agent adding a simple wire between two pieces with no contract declares `carries: "text"` as a guess.

### The fix

When pieces don't declare `input` or `output` contracts, `carries` should be optional on the connection. The parser should accept connections without `carries` if neither the source nor target piece declares a contract on that side.

Implementation in the blueprint parser: if `carries` is missing, generate a default contract name from the connection (e.g., `fromId-toId` or just `any`).

### Verify

1. Create a blueprint with a connection that has no `carries` and pieces that have no `input`/`output`
2. Load it — must not throw a parse error
3. Execute the flow — data must pass through the unlabeled connection

## Step 6: Re-run Phase 11 scenarios

After fixing all gaps, re-run the 3 scenarios that hit them. Use the same steps from Phase 11.

### Re-run Scenario A: Build from scratch

1. Boot test app
2. `GET /grammar` — must return types, contracts, behaviors, guide
3. `POST /edit` — add 4 pieces + 3 wires using the **documented flat format**
4. `GET /state` — all 4 pieces must appear with correct types
5. `POST /test/run-search` — must call the handler and return results (not passthrough)
6. `POST /execute` — full flow must run correctly

**Critical verify:** pieces added via `/edit` must be processed by their type processors. A `store` added via `/edit` must store data. A `function` with a handler added via `/edit` must call the handler.

### Re-run Scenario C: Iterate on live graph

1. Add a `store` piece via `POST /edit`
2. Add a wire to the store
3. `POST /execute`
4. `GET /state` — store must contain data (not empty passthrough)

This was the core of Gap #4b. If the store has data, the fix works.

### Re-run Scenario D: Gate

1. Build a gate flow
2. `POST /execute` → gate suspends
3. `POST /resume/:gateId` with payload → gate continues
4. `GET /event-log` → shows the full sequence including resume

This was Gap #15. If the gate can be resumed, the fix works.

### Write results

Add to `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase11-results-01.md` at the bottom:

```markdown
---

## Phase 11.5 — Gap Fix Verification

### Scenario A re-run
- GET /grammar returned full types/contracts/behaviors/guide? yes/no
- POST /edit with documented format worked? yes/no
- Live-edited pieces processed by type processors? yes/no
- Full flow executed correctly? yes/no

### Scenario C re-run
- Store added via /edit received data? yes/no
- Store contents persisted? yes/no

### Scenario D re-run
- Gate suspended correctly? yes/no
- Gate resumed via POST /resume/:gateId? yes/no
- Event log shows full sequence? yes/no

### Remaining gaps
[None, or list any that persist]

### Verdict
- **PASS** — All 3 scenarios pass clean. No remaining blockers. Ready for Phase 12.
- **RETRY** — One or more gaps still present. List them.
```

**Do NOT proceed to Phase 12 until this verdict is PASS.**

## What NOT to do

- Do NOT skip the re-run — "the fix should work" is not acceptable. Phase 11 proved that assumption wrong.
- Do NOT leave the edit format split — code and spec must agree. This is the contract agents depend on.
- Do NOT add the gate resume as a hack — it's a first-class HTTP endpoint with a clear request/response shape.
- Do NOT make `carries` optional everywhere — only when pieces don't declare contracts. If a piece declares `output: search-query`, the wire MUST carry `search-query`.