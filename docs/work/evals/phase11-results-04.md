# Phase 11 — Agent Acceptance Test Report

## Summary

| Scenario | Completed? | Requests | Got stuck? | Had to guess? | Read source? |
|---|---|---|---|---|---|
| A: Build from scratch | yes | 5 | no | no | no |
| B: Debug broken flow | yes | 9 | no | no | no |
| C: Iterate live graph | yes | 9 | no | no | no |
| D: Hard patterns | yes | 8 (fan: 5, gate: 3) | yes (fan wiring) | yes (source vs function) | no |

## Scenario A: Build from scratch

### What I tried to build

```
source[search-input]  →  function[run-search]  →  sink[display-results]
                                    ↓ (error wire)
                            function[log-error]
```

The `run-search` piece uses a handler. The `log-error` piece uses a `call` behavior to `https://httpbin.org/post`.

### Request log

1. **POST /edit** — Added all 4 pieces + 3 wires in one batch
   - Response: `{ applied: true, changes: { added: [7 items] } }`
   - **Enough to proceed?** Yes. Clear success confirmation with full list of added IDs.

2. **POST /test/search-input** — `{ payload: { text: "hello" } }`
   - Response: `{ output: { text: "hello" }, targets: [{ edgeId: "e1", payload: { text: "hello" } }] }`
   - **Enough?** Yes. Shows the source passes through the payload and which edge it targets.

3. **POST /test/run-search** — `{ payload: { text: "hello" } }`
   - Response: `{ output: { query: "hello", results: ["result for: hello"] }, targets: [{ edgeId: "e2" }] }`
   - **Enough?** Yes. Handler executed, output correct, target edge identified.

4. **POST /test/log-error** — `{ payload: { pieceId: "run-search", error: "test", ... } }`
   - Response: `{ output: { args: {}, data: "...", json: { ... } }, targets: [] }`
   - **Enough?** Yes. Call behavior made the HTTP request, got response from httpbin. No outgoing targets (sink-like end node). Duration ~4.3s (network call).

5. **POST /execute** — `{ nodeId: "search-input", payload: { text: "hello" } }`
   - Response: `{ success: true, events: [4 events], errors: [] }`
   - **Enough?** Yes. Full flow ran end-to-end: search-input → run-search → display-results.

### Where I got stuck

Nowhere. The `/grammar` endpoint provided everything needed: types, their properties, connection rules, behaviors with fields, and edge properties.

### What I had to guess

Nothing. The grammar response clearly describes:
- `source` is an entry point, connects to `function`
- `function` takes a `handler` property (name matches filename)
- `sink` renders data, no outgoing connections
- Error wires use `{ error: true }` on edge properties
- `call` behavior needs `url` and `method` fields

### Fixes I made to the framework

None needed.

## Scenario B: Debug broken flow

### What I tried to build

```
source[submit-order]  →  function[validate]  →  function[charge]
                                    ↓ (error wire)
                            function[handle-error]  →  store[error-store]
```

The `validate` handler always throws. The `handle-error` piece uses a `write` behavior to store errors.

### Request log

1. **POST /edit** — Built the broken order graph (5 pieces, 3 wires)
   - Response: `{ applied: true, changes: { added: [8 items] } }`
   - **Enough?** Yes.

2. **DELETE /event-log** — Clear event history
   - Response: `{ ok: true }`

3. **POST /execute** — `{ nodeId: "submit-order", payload: { customer: "alice", items: [] } }`
   - Response: `{ success: true, events: [4 events], errors: [] }`
   - The flow went: submit-order → validate (error!) → handle-error → flow-done
   - **Enough?** Yes. The error was caught and routed to the error handler. The `charge` piece was never reached.

4. **GET /event-log** — Confirmed error event with full payload including `error: "invalid order: missing items"`
   - **Enough?** Yes. Clear error signal with original payload preserved.

5. **GET /trace/validate** — Saw incoming wire from submit-order, two outgoing wires (charge + handle-error with error:true)
   - **Enough?** Yes. Clearly shows the error wire exists and goes to handle-error.

6. **POST /test/validate** — `{ payload: { customer: "alice", items: [] } }`
   - Response: Error routed to `e-validate-error` (error wire)
   - **Enough?** Yes. Confirms the error path fires.

7. **POST /test/validate** (after fix) — Now returns `{ customer: "alice", items: [], validated: true }`, routes to `e-validate-charge`
   - **Enough?** Yes. Fix confirmed.

8. **POST /execute** — Full flow: submit-order → validate → charge → flow-done
   - **Enough?** Yes. Flow succeeds end-to-end.

### Where I got stuck

Nowhere. The error-wire mechanism was well-documented in `/grammar` edge properties.

### What I had to guess

Nothing. The `error: true` edge property, the error-signal contract fields, and the write behavior were all clear from the grammar.

### Fixes I made to the framework

None needed. Note: I had to restart the server to pick up the fixed handler, which lost the live graph state. This is expected since handlers are file-based and discovered at boot. In a production scenario, the agent would need to rebuild the graph after restart.

## Scenario C: Iterate on live graph

### What I tried to build

Starting from the working order flow, I:
1. Added a `store` piece called `order-store`
2. Added a wire from `charge` to `order-store`
3. Ran the flow and verified the store accumulated data
4. Added a `summarize-orders` function reading from `order-store`
5. Ran the flow again and verified both old and new data were preserved

### Request log

1. **GET /state** — Confirmed 5 pieces, `error-store: []`
   - **Enough?** Yes.

2. **GET /graph** — Full YAML graph with all pieces and wires
   - **Enough?** Yes. Round-trippable representation.

3. **POST /edit** — Added `order-store` (store piece)
   - Response: `{ applied: true, changes: { added: ["order-store"] } }`
   - **Enough?** Yes.

4. **POST /edit** — Added wire `charge → order-store`
   - Response: `{ applied: true, state: { storesPreserved: true } }`
   - **Enough?** Yes. Explicitly confirms state preservation.

5. **POST /execute** — `{ nodeId: "submit-order", payload: { customer: "alice", items: [...] } }`
   - Response: Full flow including `order-store` processing. `grammarEvents` includes `data-written` for order-store.
   - **Enough?** Yes.

6. **GET /state** — `order-store: [{ customer: "alice", ... }]`
   - **Enough?** Yes. Store has data.

7. **POST /edit** — Added `summarize-orders` function + wire from `order-store` to `summarize-orders`
   - Response: `{ applied: true }`
   - **Enough?** Yes.

8. **POST /execute** — New customer "bob"
   - Response: Flow reaches `summarize-orders` with BOTH alice and bob data
   - **Enough?** Yes. State preserved across edits.

9. **GET /graph** — Shows all 7 pieces and 5 wires
   - **Enough?** Yes. Graph reflects all live edits.

### Where I got stuck

Nowhere. State preservation worked exactly as documented.

### What I had to guess

Nothing. The `state.storesPreserved: true` in edit responses is reassuring.

### Fixes I made to the framework

None needed.

## Scenario D: Hard patterns

### Fan (parallel)

#### What I tried to build

```
source[fetch-orders] → function[get-orders] → fan[charge-each] → function[charge-one] → join[all-done] → sink[summary]
```

#### Request log

1. **POST /edit** — Built the fan graph initially without the `get-orders` function
   - Response: `{ applied: true }`

2. **POST /execute** — `{ nodeId: "fetch-orders", payload: {} }`
   - Response: `{ success: false, errors: ["Fan piece 'charge-each': field 'items' is not an array (got undefined)"] }`
   - **Got stuck here:** Source pieces don't call handlers — they just pass through the injected payload. I needed a `function` piece between the source and the fan to call the `fetch-orders` handler.

3. **POST /edit** — Added `get-orders` function, rewired source→function→fan
   - Accidentally removed the fan→charge-one wire in the process

4. **POST /execute** — Flow stopped at the fan (no outgoing wire to charge-one)
   - **Got stuck here:** I made an editing mistake removing the wrong wire. Not a framework bug.

5. **POST /edit** — Added the missing fan→charge-one wire

6. **POST /execute** — `{ nodeId: "fetch-orders", payload: {} }`
   - Response: Full fan-out worked! Both items processed, joined, sent to summary.
   - Join emitted: `{ results: [...], count: 2, successCount: 2, errorCount: 0 }`

#### Where I got stuck

Two issues:
1. **Source ≠ function with handler.** The `source` type description says "Entry point for user actions. Triggers flows when fired." It doesn't call handlers. I initially put the `fetch-orders` handler on a source piece. The grammar docs clearly state sources don't have a `handler` property — only `kind`, `field`, `goesTo`. This was my mistake for not reading carefully. The fix was adding a `function` piece.
2. **Self-inflicted wire removal.** I accidentally removed the fan→charge-one wire while rewiring. That's not a framework issue.

#### What I had to guess

- Whether `fan.over` needs to match the field name exactly (yes, it does — `"over": "items"` matches the `items` array field)
- Whether `fan.as` wraps each element (yes — `{"as": "item"}` produces `{ item: {...}, __fanIndex: 0, __fanTotal: 2 }`)
- Both guesses were correct and confirmed by the grammar's `outputFormat` field.

### Gate (suspended)

#### What I tried to build

```
function[escalate]  →  gate[wait-for-agent]  →  function[apply]      (condition: responded)
                                              →  function[timeout-handler] (condition: timeout)
```

#### Request log

1. **POST /edit** — Built the gate graph (4 pieces, 3 wires)
   - Response: `{ applied: true }`

2. **POST /execute** — `{ nodeId: "escalate", payload: { issue: "customer complaint" } }`
   - Response: `{ success: true, suspended: true, suspendedAt: "wait-for-agent" }`
   - **Enough?** Yes! The `suspended: true` and `suspendedAt` fields clearly told me execution paused at the gate.

3. **POST /resume/wait-for-agent** — `{ payload: { response: "approved", agent: "bob" }, condition: "responded" }`
   - Response: `{ resumed: true, gateId: "wait-for-agent", branch: "responded", events: [3 events] }`
   - The `apply` piece received the merged payload. The `timeout-handler` was NOT triggered.
   - **Enough?** Yes. Clear confirmation of which branch fired.

#### Where I got stuck

Nowhere. The gate was well-documented in the grammar guide:
- "Gates suspend execution — always check response.suspended after execute"
- "POST /resume/<gateId> with { payload: { ... }, condition: '<branch>' }"
- The `on` edge property for conditional wires

#### What I had to guess

Nothing. The `/grammar` guide's `resume-gate` procedure was complete and accurate.

#### Fixes I made to the framework

None needed.

## Gaps

| # | Gap | Root cause | Fixed? | What I changed |
|---|---|---|---|---|
| 1 | Handler changes require server restart | By design (file-based discovery) | no | Not a bug — but an agent needs to know this. Could be added to the guide. |
| 2 | Source pieces don't support handlers — only functions do | Not obvious from grammar alone if you don't read the `source` properties list carefully | no | The `source` type has no `handler` property in its schema — this IS documented, just needs careful reading. |
| 3 | Live edits don't persist to blueprint.yaml | By design (in-memory graph) | no | Expected behavior. The `/graph` endpoint returns the live state for round-tripping. |

## Verdict

**PASS WITH GAPS** — I completed all 4 scenarios without reading source code. The framework is usable by an agent. The gaps are minor:

1. **Handler restart requirement** — An agent modifying a handler file needs to restart the server and rebuild the graph. This is a workflow gap, not a framework bug. A note in the guide would help.

2. **Source vs function confusion** — The `source` type schema clearly shows it has no `handler` property, but the name "source" combined with the scenario saying "create a handler file for run-search" initially led me to put a handler on a source. Careful reading of the grammar schema avoids this.

3. **Wire management during edits** — When rewiring, it's easy to accidentally remove the wrong wire. The atomic edit batch helps (you can add and remove in one call), but the agent needs to be careful about which edge IDs it removes.

### What to iterate on next

1. **Guide: add a "handler lifecycle" note** — Explain that handlers are discovered at boot, so changes to handler files require a server restart. Include steps for restarting and rebuilding the graph from the current `/graph` output.

2. **Guide: add a "source is not a function" clarification** — In the source type description, add: "Sources do not run handlers. They are entry points only. Use a function piece to execute logic."

3. **Consider: handler hot-reload** — Watch the handlers directory for changes and auto-reload without restart. This would eliminate the biggest workflow gap.

4. **Consider: /edit should support updating piece properties** — Currently you can add and remove pieces, but not update a piece's properties (e.g., change the handler name) without removing and re-adding it.
