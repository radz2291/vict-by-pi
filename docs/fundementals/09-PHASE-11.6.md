# Phase 11.6 — Fix All Remaining Gaps

## Before you start

1. Phase 11.5 passed — live edits process correctly, gates can resume, edit format matches spec.
2. Phase 11 re-run (fresh eyes) found 8 gaps. Phase 11.5 fixed 3. This phase fixes the remaining 5.
3. READ the full results: `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase11-results-02.md`
4. Run tests to confirm baseline:
   ```bash
   cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/grammar && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/lang-app && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npm test
   ```
   Record the counts. Every fix must not reduce these.

## Purpose

Phase 11 with fresh eyes found 8 gaps. Three are DX issues for later. Five are correctness bugs or agent autonomy blockers that must be fixed before Phase 12. This phase fixes all five, writes tests for each, and re-runs Scenario D to verify.

## The 5 gaps to fix

| # | Gap | What's wrong | Where to fix |
|---|---|---|---|
| **4** | Join doesn't merge fan outputs | Each fan output is delivered individually to join instead of being collected into a single merged result. `fan → join` pattern is broken. | `lang-app/src/processors/join.ts` or equivalent |
| **5** | Gate fires ALL branches on resume | When a gate resumes, every outgoing edge fires regardless of the condition. Only the matching branch should fire. | `lang-app/src/processors/gate.ts` or equivalent |
| **6** | Gate resume payload not carried forward | Downstream pieces receive the original pre-suspension payload, not the resume payload. The agent's response data is lost. | `lang-app/src/processors/gate.ts` or engine delivery logic |
| **7** | No suspension indicator in execute response | When execute hits a gate, the response says `success: true` and `flow-done`. An agent can't distinguish "completed" from "suspended at gate". | `runtime/src/boot.ts` or `runtime/src/app-instance.ts` — execute response |
| **8** | `/grammar` doesn't document `/resume` | The guide section doesn't mention the gate resume workflow. An agent reading `/grammar` can't discover how to resume gates. | `lang-app/grammar.yaml` — guide section |

## Step 1: Fix gap #4 — Join merges fan outputs

### The problem

When a fan splits an array into individual items, each item is delivered to the join piece separately. The join piece processes each delivery independently — it doesn't collect all items and emit a merged result. So after a `fan(foreach) → join(collect)`, the pieces after join fire once per fan item, not once with all items.

Example:
```
source → fan → function → join → sink
```
Fan sends 3 items. Each arrives at join separately. Join sends 3 separate outputs to sink. Sink fires 3 times.

Expected: join collects all 3, emits 1 merged result, sink fires once.

### How it should work

The join processor:
1. Knows how many inputs to expect (from the fan's output — the number of items in the array)
2. Collects each input as it arrives
3. When all expected inputs have arrived, emits a single merged result: an array of all collected outputs
4. Sends the merged result to its downstream targets

### Implementation approach

1. When a fan delivers items, each delivery creates a pending join entry
2. The join processor tracks: `(joinId, expectedCount, collectedResults[])`
3. Each input that arrives at the join is added to `collectedResults`
4. When `collectedResults.length === expectedCount`, the join emits `{ items: collectedResults }` to all downstream targets
5. If `expectedCount` is not known (no upstream fan), join acts as a simple pass-through

**Key fields the join needs:**
- `properties.expectedCount` or derive from the incoming edge's fan metadata
- Or: the join tracks incoming edges and waits until all have delivered

Pick the approach that fits the existing engine architecture. The `join` type definition in `grammar.yaml` should document the `expectedCount` property if needed.

### Tests to write

Write these in `lang-app/tests/join.test.ts` (or add to existing processor tests):

```ts
describe('Join processor', () => {
  it('collects all fan outputs and emits a single merged result', async () => {
    // Build: source → fan (over items) → function → join → sink
    // Fan splits 3 items, each processed by function
    // Join should collect all 3 and emit ONE result with all items
    // Sink should receive exactly ONE delivery
  });

  it('waits for all expected inputs before emitting', async () => {
    // Send 2 of 3 expected inputs to join
    // Verify: no output yet
    // Send 3rd input
    // Verify: one merged output with all 3
  });

  it('acts as pass-through when no fan is upstream', async () => {
    // Build: source → join → sink (no fan)
    // Join should pass input through immediately
  });

  it('handles fan with single item (degenerate case)', async () => {
    // Fan with array of 1 item
    // Join collects 1, emits result with array of 1
  });
});
```

### Verify

After fix, the `fan → join` pattern must work:
1. Source emits `{ items: [A, B, C] }`
2. Fan splits into 3 deliveries
3. Function processes each
4. Join collects all 3, emits `{ items: [resultA, resultB, resultC] }`
5. Sink receives exactly ONE delivery with the merged result

## Step 2: Fix gap #5 — Gate fires only the matching branch

### The problem

When a gate is resumed, ALL outgoing edges fire — both the `responded` branch and the `timeout` branch. Only the branch matching the resume condition should fire.

Example:
```
gate → apply (condition: responded)
gate → timeout-fn (condition: timeout)
```
Resume with `{ condition: "responded" }` → both `apply` AND `timeout-fn` fire.

Expected: only `apply` fires.

### How it should work

When the gate resumes:
1. The resume payload includes a condition (or the condition is determined by the resume type — e.g., explicit signal vs timeout)
2. The gate processor looks at its outgoing edges
3. Edges with `properties.on` matching the condition fire
4. Edges with `properties.on` NOT matching the condition are skipped
5. If an edge has no `on` property, it's the default branch — it fires when no other condition matches, or always fires (this is a design decision — be consistent)

### Implementation approach

When `engine.resume(gateId, payload)` is called:
1. Look up the gate node
2. Get the resume payload — it should include a way to determine which condition (e.g., `payload.condition` or `payload.on`)
3. Get the gate's outgoing edges from the engine
4. Filter edges by `edge.properties.on === condition`
5. Deliver the resume payload only to matching edges

If no edge matches the condition, deliver to the default edge (edge with no `on` property), if one exists.

### Resume payload format

The resume endpoint should accept:
```json
POST /resume/:gateId
{
  "payload": { ... },
  "condition": "responded"
}
```

The `condition` field tells the gate which branch to follow. If omitted, deliver to all edges (backward compatible with current behavior, but agents should always specify).

### Tests to write

Write these in `engine/tests/gate-resume.test.ts` (or add to existing):

```ts
describe('Gate resume — branch filtering', () => {
  it('resumes with condition "responded" — only responded branch fires', async () => {
    // gate → apply (on: responded)
    // gate → timeout-fn (on: timeout)
    // resume with condition: "responded"
    // verify: apply fires, timeout-fn does NOT fire
  });

  it('resumes with condition "timeout" — only timeout branch fires', async () => {
    // gate → apply (on: responded)
    // gate → timeout-fn (on: timeout)
    // resume with condition: "timeout"
    // verify: timeout-fn fires, apply does NOT fire
  });

  it('resumes with no condition — all branches fire (backward compatible)', async () => {
    // gate → apply (on: responded)
    // gate → timeout-fn (on: timeout)
    // resume with no condition
    // verify: both branches fire (existing behavior)
  });

  it('resumes with condition that matches no branch — default branch fires', async () => {
    // gate → apply (on: responded)
    // gate → fallback (no on property = default)
    // resume with condition: "unknown"
    // verify: fallback fires, apply does NOT fire
  });
});
```

### Also update the runtime HTTP endpoint

In `runtime/src/http.ts` (or `app-instance.ts`), update the `/resume/:gateId` endpoint to accept `condition`:

```ts
app.post('/resume/:gateId', async (req, res) => {
  const { gateId } = req.params;
  const { payload, condition } = req.body;
  const result = await app.resumeGate(gateId, payload, condition);
  res.json(result);
});
```

### Verify

1. Build a gate flow with two branches
2. Execute → gate suspends
3. `POST /resume/wait-for-agent` with `{ "payload": { "response": "approved" }, "condition": "responded" }`
4. Only the `responded` branch fires. The `timeout` branch does NOT appear in events.
5. Re-run with `condition: "timeout"` → only the `timeout` branch fires.

## Step 3: Fix gap #6 — Gate resume payload carried forward

### The problem

When a gate is resumed with a payload like `{ response: "approved", agent: "bob" }`, the downstream pieces receive the original pre-suspension payload (the escalation data), not the resume payload. The whole point of resuming is to inject new data.

### How it should work

When `POST /resume/:gateId { "payload": { "response": "approved", "agent": "bob" } }` is called:
1. The gate receives the resume payload
2. The resume payload is delivered to the matching branch's downstream pieces
3. Optionally: merge the resume payload with the original payload (the escalation data)
4. The downstream function receives the merged (or replaced) payload

**Design decision: merge or replace?**

Recommendation: **merge**. The resume payload is merged with the original payload, with resume fields overriding original fields. This way the downstream piece gets both the original context and the new data.

```ts
// Original payload (from escalation):
{ orderId: "123", severity: "high" }

// Resume payload:
{ response: "approved", agent: "bob" }

// Merged payload delivered to downstream:
{ orderId: "123", severity: "high", response: "approved", agent: "bob" }
```

If the resume payload has a field that conflicts with the original, the resume value wins. This is the standard "response overrides request" pattern.

### Implementation approach

In the gate processor, when resuming:
1. Get the suspended payload from the gate's stored state
2. Get the resume payload from the `/resume` call
3. Merge: `{ ...suspendedPayload, ...resumePayload }`
4. Deliver the merged payload to the matching branch's downstream

### Tests to write

```ts
describe('Gate resume — payload forwarding', () => {
  it('resume payload is merged with original and forwarded', async () => {
    // source → function (escalate, payload: { orderId: "123" }) → gate → function (apply)
    // Resume with { response: "approved" }
    // Verify: apply receives { orderId: "123", response: "approved" }
  });

  it('resume payload overrides original fields', async () => {
    // Resume with { status: "resolved" }  where original had { status: "pending" }
    // Verify: downstream gets { status: "resolved" }
  });

  it('resume payload without original — just forwarded', async () => {
    // Gate with no pre-suspension payload (gate is first node)
    // Resume with { data: "hello" }
    // Verify: downstream gets { data: "hello" }
  });
});
```

### Verify

1. Build a gate flow: `escalate → gate → apply (condition: responded)`
2. Execute at `escalate` with `{ orderId: "123", severity: "high" }`
3. Gate suspends
4. `POST /resume/gateId` with `{ "payload": { "response": "approved", "agent": "bob" }, "condition": "responded" }`
5. `apply` receives `{ orderId: "123", severity: "high", response: "approved", agent: "bob" }`
6. Event log shows the full merged payload delivered to `apply`

## Step 4: Fix gap #7 — Suspension indicator in execute response

### The problem

When `POST /execute` hits a gate, the response is:
```json
{ "success": true, "events": [...], "errors": [], "duration": 5 }
```

This is indistinguishable from a normal completion. An agent reading this response can't tell that the flow is suspended at a gate, waiting for a resume call.

### The fix

When execution encounters a gate that suspends, the execute response must include:
```json
{
  "success": true,
  "suspended": true,
  "suspendedAt": "wait-for-agent",
  "events": [...],
  "errors": [],
  "duration": 5
}
```

When execution completes normally (no suspension):
```json
{
  "success": true,
  "suspended": false,
  "events": [...],
  "errors": [],
  "duration": 5
}
```

### Implementation approach

The engine's `runtime.inject()` or the delivery loop must track whether a gate suspension occurred. When a node returns `deliveryMode: 'suspended'`, the execute response should include `suspended: true` and the gate node ID.

In `runtime/src/boot.ts` or `runtime/src/app-instance.ts`:
- After running the delivery loop, check if any node returned `deliveryMode: 'suspended'`
- If yes, set `suspended: true` and `suspendedAt: gateNodeId` in the response
- If no, set `suspended: false`

### Tests to write

```ts
describe('Execute response — suspension indicator', () => {
  it('returns suspended: true when flow hits a gate', async () => {
    // Build: source → gate → sink
    // Execute at source
    // Verify: response.suspended === true
    // Verify: response.suspendedAt === 'gate'
  });

  it('returns suspended: false when flow completes normally', async () => {
    // Build: source → function → sink
    // Execute at source
    // Verify: response.suspended === false
    // Verify: !response.suspendedAt
  });

  it('returns suspended gate ID in suspendedAt field', async () => {
    // Build: source → function → gate1 → sink1, gate1 → sink2
    // Execute at source
    // Verify: response.suspendedAt === 'gate1'
  });
});
```

### Verify

1. Build a gate flow
2. `POST /execute` at the source
3. Response must include `suspended: true` and `suspendedAt: "wait-for-agent"` (or whatever the gate ID is)
4. Build a normal flow (no gate)
5. `POST /execute` at the source
6. Response must include `suspended: false` and no `suspendedAt`

## Step 5: Fix gap #8 — Document `/resume` in grammar guide

### The fix

In `lang-app/grammar.yaml`, add the gate resume workflow to the `guide.procedures` section:

```yaml
guide:
  procedures:
    add-handler:
      steps: [ ... ]
      pitfalls: [ ... ]
    resume-gate:
      steps:
        - "Execute the flow normally — it will suspend at the gate"
        - "Check the response for suspended: true and suspendedAt: <gateId>"
        - "POST /resume/<gateId> with { payload: { ... }, condition: '<branch>' }"
        - "The condition must match one of the gate's outgoing edge conditions (e.g., 'responded', 'timeout')"
        - "Only the matching branch will fire"
        - "The resume payload is merged with the original payload and forwarded to downstream pieces"
      pitfalls:
        - "The condition field is required — without it, all branches fire"
        - "The gate must be in a suspended state — resuming a non-suspended gate returns an error"
        - "The resume payload merges with the original — if both have the same field, resume wins"
  rules:
    - "One verb per behavior"
    - "Error paths optional — no error wire = flow stops"
    - "Gates suspend execution — always check response.suspended after execute"
    - "Fan outputs must be collected by a join — use join after fan to merge results"
```

### Verify

1. `GET /grammar`
2. The response must include `guide.procedures.resume-gate` with the steps above
3. The response must include `guide.rules` with the gate and fan rules

## Step 6: Fix gap #1 — Handler discovery path

### The problem

The `app.yaml` config can specify `handlers: ./src/handlers/*.ts`, but the CLI only looks in the `handlers/` directory relative to the app root. The config path is silently ignored.

### The fix

In `runtime/src/cli.ts`, the handler discovery must respect the `config.handlers` path from `app.yaml`:

```ts
// Current (broken):
const handlerDir = path.resolve(appDir, 'handlers');

// Fixed:
const handlerPath = languageConfig.handlers || './handlers/*.ts';
const handlerDir = path.resolve(appDir, handlerPath);
// Use glob to find .ts files matching the pattern
```

The handler path should:
- Default to `./handlers/*.ts` if not specified in app.yaml
- Support any relative path from the app directory
- Support glob patterns like `*.ts` or `**/*.ts`

### Tests to write

```ts
describe('Handler discovery — respects app.yaml config', () => {
  it('finds handlers in default handlers/ directory', async () => {
    // app.yaml has no handlers config
    // Handlers live in ./handlers/
    // Verify all handlers discovered
  });

  it('finds handlers in src/handlers/ when config specifies it', async () => {
    // app.yaml has config: { handlers: ./src/handlers/*.ts }
    // Handlers live in ./src/handlers/
    // Verify all handlers discovered
  });

  it('finds handlers with glob pattern', async () => {
    // app.yaml has config: { handlers: ./handlers/**/*.ts }
    // Handlers live in nested directories
    // Verify all handlers discovered
  });
});
```

### Verify

1. Create a test app with `handlers: ./src/handlers/*.ts` in app.yaml
2. Place handlers in `src/handlers/`
3. Boot the app
4. Execute a flow that calls a handler
5. Handler must be found and executed

## Step 7: Fix gap #2 — Handler hot-reload (or edit persistence)

### The problem

When a handler throws, the fix is to edit the handler file. But editing the file requires a server restart, which loses all live-edited graph state.

Two possible solutions:

**Option A: Hot-reload handlers**
- Watch handler files for changes
- On change, reload the handler module without restarting
- Live graph state is preserved

**Option B: Persist `/edit` changes to blueprint.yaml**
- On every successful `/edit`, write the updated graph to `blueprint.yaml`
- On restart, the app boots from the persisted blueprint
- Graph state survives restarts

**Recommendation: Option B — persist edits.** It's simpler, more predictable, and doesn't require file watching infrastructure. It also means any edit can be inspected in the blueprint file, which is valuable for debugging.

### Implementation approach

After a successful `/edit` operation:
1. Build the current graph as YAML using `buildGraphYaml(engine)`
2. Write it to the blueprint file path (from app.yaml)
3. The next restart will load from this persisted state

```ts
// In the /edit handler:
const editResult = engine.edit(batch);
if (editResult.applied) {
  grammar.syncPieces(engine.getAllNodes(), editResult.changes.added, editResult.changes.removed);
  // Persist the updated graph
  const yaml = buildGraphYaml(engine);
  fs.writeFileSync(blueprintPath, yaml, 'utf-8');
}
```

### Tests to write

```ts
describe('Edit persistence', () => {
  it('persists added pieces to blueprint.yaml after /edit', async () => {
    // Boot app from blueprint.yaml
    // POST /edit — add a piece
    // Read blueprint.yaml
    // Verify: the added piece is in the file
  });

  it('persists removed pieces to blueprint.yaml after /edit', async () => {
    // Boot app from blueprint.yaml
    // POST /edit — remove a piece
    // Read blueprint.yaml
    // Verify: the removed piece is NOT in the file
  });

  it('round-trips: persisted state survives restart', async () => {
    // Boot app
    // POST /edit — add pieces + wires
    // Restart app
    // GET /state — verify pieces are there
  });

  it('does not persist failed edits', async () => {
    // Boot app
    // POST /edit — with invalid contract (should fail)
    // Read blueprint.yaml
    // Verify: no changes to the file
  });
});
```

### Verify

1. Boot a test app
2. `POST /edit` — add a piece
3. Read `blueprint.yaml` — the added piece must appear in the YAML
4. Restart the server
5. `GET /state` — the added piece must be present
6. `POST /edit` — add a piece with an invalid contract (should fail)
7. Read `blueprint.yaml` — no changes (edit was not applied, so no persist)

## Step 8: Fix gap #3 — app.yaml handler path respect

This is the same as gap #1. If you fix the handler discovery path in Step 6, this is already done. Verify that `config.handlers` in `app.yaml` is respected by the CLI.

## Step 9: Re-run Phase 11 Scenario D

After all fixes, re-run Scenario D from Phase 11.

### Fan → Join test

1. Build: `source[fetch-orders] → fan[charge-each] → function[charge-one] → join[all-done] → sink[summary]`
2. Handler for `fetch-orders` returns `{ items: [{sku: "A", qty: 1}, {sku: "B", qty: 2}] }`
3. `POST /execute` at `fetch-orders`
4. Verify: `summary` fires **once** with a merged result containing both items
5. Verify: event log shows fan splitting, join collecting, single delivery to sink

### Gate resume test

1. Build: `function[escalate] → gate[wait-for-agent] → function[apply] (condition: responded) / function[timeout] (condition: timeout)`
2. `POST /execute` at `escalate`
3. Verify: response includes `suspended: true` and `suspendedAt: "wait-for-agent"`
4. `POST /resume/wait-for-agent` with `{ "payload": { "response": "approved", "agent": "bob" }, "condition": "responded" }`
5. Verify: only `apply` fires. `timeout` does NOT appear in events.
6. Verify: `apply` receives the merged payload `{ ...escalationData, ...resumePayload }`

### Write results

Append to `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase11-results-02.md`:

```markdown
---

## Phase 11.6 — All Gaps Fix Verification

### Gap #4: Join merges fan outputs
- Fan splits 3 items, join collects and emits 1 merged result? yes/no
- Sink fires exactly once? yes/no
- Event log shows fan → join → single delivery? yes/no

### Gap #5: Gate fires only matching branch
- Resume with condition "responded" → only responded branch fires? yes/no
- Resume with condition "timeout" → only timeout branch fires? yes/no
- Resume with no condition → all branches fire? yes/no

### Gap #6: Gate resume payload carried forward
- Resume payload merged with original? yes/no
- Downstream function receives merged payload? yes/no
- Resume fields override original fields? yes/no

### Gap #7: Suspension indicator in execute response
- Execute response includes suspended: true when gate is hit? yes/no
- Execute response includes suspended: false when flow completes? yes/no
- suspendedAt field contains the gate node ID? yes/no

### Gap #8: /resume documented in grammar guide
- GET /grammar includes resume-gate procedure? yes/no
- Procedure documents condition field? yes/no
- Procedure documents payload merge behavior? yes/no

### Gap #1: Handler discovery path
- app.yaml config.handlers path respected? yes/no
- Default handlers/ directory works when no config? yes/no

### Gap #2: Edit persistence
- POST /edit persists changes to blueprint.yaml? yes/no
- Restarted app loads persisted state? yes/no
- Failed edit does not modify blueprint.yaml? yes/no

### Test counts

| Package | Before 11.6 | After 11.6 | Delta |
|---|---|---|---|
| engine | N | N | +N |
| grammar | N | N | +N |
| lang-app | N | N | +N |
| runtime | N | N | +N |

### Verdict

- **PASS** — All 8 gaps fixed. Fan→join works. Gate resumes with correct branch and payload. Execute response shows suspension. Grammar guide documents resume. Handlers discovered from config. Edits persist. Ready for Phase 12.
- **RETRY** — One or more gaps still present. List them.
```

**Do NOT proceed to Phase 12 until this verdict is PASS.**

## What NOT to do

- Do NOT implement hot-reload (Option A for gap #2) — persist edits to blueprint.yaml instead. Hot-reload requires file watching and is harder to reason about.
- Do NOT make the gate fire all branches by default — the `condition` field in the resume payload determines which branch fires. No condition = all branches is acceptable as backward compat, but agents should always specify.
- Do NOT let join be a pass-through when it has a fan upstream — that defeats the entire purpose of fan→join.
- Do NOT skip the re-run — Scenario D is where the bugs were found. It's where they must be verified fixed.
- Do NOT skip writing tests — every fix needs at least 2 test cases (happy path + edge case).