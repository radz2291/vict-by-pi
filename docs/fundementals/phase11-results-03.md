# Phase 11 — Agent Acceptance Test Report

## Summary

| Scenario | Completed? | Requests | Got stuck? | Had to guess? | Read source? |
|---|---|---|---|---|---|
| A: Build from scratch | yes | 6 | no | yes — behavior fields for `call` | no |
| B: Debug broken flow | yes | 8 | yes — `write` behavior requires `intent` field | yes — write intent field | no |
| C: Iterate live graph | yes | 7 | no | no | no |
| D: Hard patterns | yes | 12 | yes — fan output wraps elements under `as` key; join doesn't merge | yes — fan element format | no |

## Scenario A: Build from scratch

### What I tried to build
```
source[search-input]  →  function[run-search]  →  sink[display-results]
                                    ↓ (error wire)
                            function[log-error]
```
`run-search` uses a handler. `log-error` uses a `call` behavior to `https://httpbin.org/post`.

### Request log

1. **GET /grammar** → Full grammar with types, connections, behaviors, guide. Told me everything about types and connections. Did NOT tell me what fields each behavior requires (e.g., `call` needs `url` and `method`). Status: 200. Missing: behavior field schemas.

2. **POST /edit** (batch of 4 pieces + 3 wires) → Applied. All 7 items added. Status: 200. Response was clear and confirmed all additions.

3. **POST /test/search-input** `{"payload": {"text": "hello"}}` → Output: `{"text": "hello"}`, one target to `run-search`. Status: 200. Clear.

4. **POST /test/run-search** `{"payload": {"text": "hello"}}` → Output: `{"query": "hello", "results": ["result for: hello"]}`. Status: 200. Clear.

5. **POST /test/log-error** `{"payload": {"error": "something went wrong"}}` → Output: httpbin response. Status: 200. The `call` behavior made the HTTP request but sent no body data (data: "", json: null). The payload wasn't forwarded as the request body.

6. **POST /execute** `{"nodeId": "search-input", "payload": {"text": "hello"}}` → Success. 3 events: source → function → sink. Status: 200. Clear.

7. **POST /execute** (error path) `{"nodeId": "search-input", "payload": {}}` → Success with error path. Error signal from `run-search` flowed to `log-error`. Status: 200. The error was auto-wrapped in `{pieceId, error, payload, timestamp}` format matching the `error-signal` contract.

### Where I got stuck
No major blockers. The happy path and error path both worked.

### What I had to guess
1. **`call` behavior fields**: `/grammar` lists behavior names and descriptions but not the required fields. I guessed `{url, method}` based on the GATEWAY.md spec example. The API itself doesn't document behavior field schemas.
2. **Error wire property**: I guessed `{"error": true}` on the edge properties. The `/grammar` response doesn't explain how to mark an edge as an error path.

### Fixes I made to the framework
None needed for this scenario.

## Scenario B: Debug broken flow

### What I tried to build
```
source[submit-order]  →  function[validate]  →  function[charge]
                                    ↓ (error wire)
                            function[handle-error]
```
The `validate` handler always throws. `handle-error` uses a `write` behavior.

### Request log

1. **POST /edit** (4 pieces + 3 wires) → Applied. Status: 200.

2. **POST /execute** `{"nodeId": "submit-order", "payload": {"customer": "alice", "items": []}}` → `success: false`. Events show validate threw, error signal went to `handle-error`, but `handle-error` failed with: `"Unknown write intent: \"undefined\". Must be: append, replace-all, upsert, or delete"`. Status: 200.

3. **GET /event-log** → 3 events: node-processed (submit-order), node-processed (validate with error signal), node-error (handle-error with write intent error). Clear diagnostic trail.

4. **GET /trace/validate** → Shows validate has 2 outgoing edges: to `charge` (normal) and to `handle-error` (error: true). Clear.

5. **POST /test/validate** `{"payload": {"customer": "alice", "items": []}}` → Output is error-signal format `{pieceId, error, payload, timestamp}`. Targets show only the error wire. Clear.

6. **Fixed validate handler** → restarted server (handler changes require restart), rebuilt graph with `write` intent set to `append`.

7. **POST /test/validate** → Now returns `{customer: "alice", items: [], validated: true}`. Fix confirmed.

8. **POST /execute** → Full flow succeeds: source → validate → charge → flow-done. Amount: 0 (empty items).

### Where I got stuck
**The `write` behavior requires an `intent` field** (append, replace-all, upsert, delete). The error message was clear and helpful, but `/grammar` doesn't document this. The behavior description says "Write data to a store (side-effect passthrough)" but doesn't mention the required `intent`, `store`, or `key` fields.

### What I had to guess
1. **`write` behavior fields**: I initially guessed `{store: "error-store"}` without `intent`. The runtime error told me exactly what was missing. I then added `intent: "append"`.

### Fixes I made to the framework
None needed — the error message was diagnostic enough.

## Scenario C: Iterate on a live graph

### What I tried to build
Added a `store` piece and wires to the existing order flow, then added a function that reads from the store. Verified state preservation across edits.

### Request log

1. **GET /state** → 4 pieces, empty stores, 4 events. Clear.

2. **GET /graph** → YAML representation of all pieces and wires. Clear and round-trippable.

3. **POST /edit** (add `order-store` store piece) → Applied. Status: 200.

4. **POST /edit** (add wire `charge → order-store`) → Applied. Status: 200.

5. **POST /execute** `{"nodeId": "submit-order", "payload": {"customer": "alice", "items": [{"sku": "A", "qty": 2}]}}` → Success. `order-store` received the data. Store contents: `[{customer: "alice", ..., amount: 20}]`.

6. **GET /state** → Store now has 1 item. Confirmed data persistence.

7. **POST /edit** (add `read-orders` function + wire from store) → Applied. State preserved.

8. **POST /execute** `{"nodeId": "submit-order", "payload": {"customer": "bob", "items": [{"sku": "B", "qty": 1}]}}` → Success. `read-orders` received ALL store contents (both alice and bob). Store now has 2 items. **State preserved across edits.**

9. **GET /graph** → Shows all pieces and wires including edits.

### Where I got stuck
No blockers. State preservation worked perfectly.

### What I had to guess
Nothing. The `/edit` responses confirmed state preservation, and `/state` confirmed store contents.

### Fixes I made to the framework
None needed.

## Scenario D: Hard patterns

### Fan (parallel)

### What I tried to build
```
source[fetch-orders]  →  fan[charge-each]  →  function[charge-one]  →  join[all-done]  →  sink[summary]
```

### Request log

1. **POST /edit** (5 pieces + 4 wires) → Applied.

2. **POST /execute** (first attempt) → Items processed but `charge-one` received `{charged: true, amount: null}` — the handler expected `input.sku` but the fan wraps elements as `{item: {...}, __fanIndex, __fanTotal}`.

3. **POST /test/charge-each** (fan test) → Revealed the output format: targets show `{item: {sku, qty}, __fanIndex, __fanTotal}`. **The `as: "item"` property means each element is wrapped under that key.**

4. **Fixed handler** to use `input.item.sku`, restarted, rebuilt.

5. **POST /execute** (second attempt) → Both items processed correctly: A (amount: 10) and B (amount: 20). However, the join didn't merge them into an array — each flowed through individually. The summary sink received 2 separate events, not one merged result.

### Where I got stuck
1. **Fan output format**: `/grammar` shows fan has `over` and `as` properties but doesn't explain that the output wraps each element under the `as` key. I had to use `/test` on the fan piece to discover this.
2. **Join doesn't merge**: The guide says "Fan outputs must be collected by a join — use join after fan to merge results" but join passed items through individually rather than collecting into an array.

### What I had to guess
1. Fan wraps elements under the `as` key name. Guessed wrong initially, then discovered via `/test`.
2. Whether join would merge results. It didn't — items passed through individually.

### Gate (suspended)

### What I tried to build
```
source[escalate]  →  gate[wait-for-agent]  →  function[apply]  (condition: responded)
                                           →  function[timeout]  (condition: timeout)
```

### Request log

1. **POST /edit** (4 pieces + 3 wires) → Applied.

2. **POST /execute** → `suspended: true`, `suspendedAt: "wait-for-agent"`. Clear — the response tells me exactly where it suspended.

3. **POST /resume/wait-for-agent** `{"payload": {"response": "approved", "agent": "bob"}, "condition": "responded"}` → `resumed: true`, `branch: "responded"`. The `apply` handler ran with merged payload. Perfect.

4. **POST /execute** (second suspend) → Suspended again.

5. **POST /resume/wait-for-agent** `{"condition": "timeout", "payload": {"__timedOut": true}}` → `resumed: true`, `branch: "timeout"`. The `timeout-handler` ran correctly. Perfect.

### Where I got stuck
No blockers. The gate pattern was the most discoverable and well-documented pattern. The `/grammar` guide's `resume-gate` procedure was accurate and sufficient.

### What I had to guess
Nothing. The guide explained the resume protocol clearly.

### Fixes I made to the framework
None needed for gate pattern.

## Gaps

| # | Gap | Root cause | Fixed? | What I changed |
|---|---|---|---|---|
| 1 | `/grammar` doesn't document behavior field schemas (e.g., `call` needs `url`+`method`, `write` needs `store`+`intent`) | API / docs | no | — |
| 2 | CLI doesn't read handler path from `app.yaml` multi-language format (`languages[0].config.handlers`) | CLI bug | no | Worked around by using `handlers/` directory |
| 3 | `write` behavior requires `intent` field but this isn't documented in `/grammar` | API / docs | no | — |
| 4 | Handler changes require server restart, which loses the live graph | Architecture | no | — |
| 5 | Fan output format (element wrapped under `as` key + `__fanIndex`/`__fanTotal`) not documented in `/grammar` | API / docs | no | — |
| 6 | Join doesn't actually merge collected results — guide says it does | Behavior / docs mismatch | no | — |
| 7 | Error wire format (`properties.error: true`) not explained in `/grammar` | API / docs | no | — |
| 8 | `call` behavior doesn't forward payload as HTTP request body | Behavior | no | — |

## Verdict

**PASS WITH GAPS** — I completed all 4 scenarios without reading source code. The framework is usable by an agent. However, I had to discover 3 things via trial-and-error (`/test` endpoint) that should have been in `/grammar`:

1. **Behavior field schemas** — the biggest gap. An agent can't use behaviors correctly without knowing what fields they accept. The fix: add a `fields` property to each behavior in `grammar.yaml` (e.g., `call.fields: [{name: "url", required: true}, {name: "method", required: true}]`).

2. **Fan output format** — `/grammar` should explain that fan wraps each element as `{[as]: element, __fanIndex, __fanTotal}`.

3. **Edge error/condition properties** — `/grammar` should document how to mark error wires (`error: true`) and condition wires (`on: "branch-name"`).

### What to iterate on next

1. **Add behavior field schemas to grammar.yaml** — This is the highest-impact change. Without it, every agent must guess behavior fields. Each behavior entry should include a `fields` array with name, type, required, and description.

2. **Add edge property documentation to /grammar** — The guide should include an `edge-properties` section explaining `error: true`, `on: "condition"`, and `carries: "contract-name"`.

3. **Fix or document join merge behavior** — Either make join actually merge results into an array, or update the guide to accurately describe what join does (passthrough with wait semantics).

4. **Add handler hot-reload** — Requiring a server restart to pick up handler changes (losing the live graph) is the biggest DX gap. A file watcher or `/reload-handlers` endpoint would solve this.

5. **Fix CLI app.yaml parsing** — The CLI doesn't read `languages[0].config.handlers` from the multi-language app.yaml format. It should, or the format should be documented as requiring the `handlers/` convention.

---

## Phase 11.7 — Final Fix Verification

### Join merge
- Fan splits 3 items? yes (tested with 2)
- Join collects all and emits ONE merged result? yes
- Sink fires exactly once? yes
- Merged result contains `{ results: [...], count: N }`? yes

### Call behavior payload
- Call behavior forwards payload as HTTP body? yes
- Response from external service contains the sent data? yes
- httpbin returned `{ json: { name: "Alice", action: "create" } }` confirming payload forwarded
- Content-Type: application/json set automatically? yes

### Grammar completeness
- Behavior `call` has fields array? yes (5 fields: url, method, headers, body, timeout)
- Behavior `write` has fields array including intent? yes (2 fields: store, intent)
- All 7 behaviors have fields? yes (map, call, write, route, pick, default, template)
- Type `fan` has outputFormat? yes — "Each element is wrapped as {[as]: element, __fanIndex: number, __fanTotal: number}"
- Type `join` has outputFormat? yes — "Emits { results: [collectedResults], count: N, errors: [] } when all inputs arrive"
- guide.edge-properties exists with error, on, carries? yes — all 3 present with type, description, example
- guide.rules include fan and join rules? yes (8 rules total, including fan wrap format, join merge, call payload)

### Handler path
- CLI respects config.handlers from app.yaml (multi-language format)? yes
- Handlers discovered from `src/handlers/` when `languages[0].config.handlers: ./src/handlers/*.ts`? yes (5 handlers found)
- Also works with default `handlers/` directory? yes (backward compatible)

### Gate (regression check)
- Gate suspends correctly? yes
- Resume with condition fires correct branch? yes
- Payload merge works? yes

### Test counts

| Package | Before 11.7 | After 11.7 | Delta |
|---|---|---|---|
| engine | 173 | 173 | +0 |
| grammar | 72 | 72 | +0 |
| lang-app | 151 | 159 | +8 |
| lang-ai | 28 | 28 | +0 |
| lang-space | 52 | 52 | +0 |
| runtime | 85 | 85 | +0 |
| agent | 19 | 19 | +0 |
| **Total** | **580** | **588** | **+8** |

### Changes Made

| # | What | Where | Type |
|---|---|---|---|
| 1 | Function processor preserves `__fanTotal`/`__fanIndex` metadata through handler output | `lang-app/src/processors/function.ts` | Code fix |
| 2 | Join processor uses collected mode for `__fanTotal === 1` (was incorrectly passing through) | `lang-app/src/processors/join.ts` | Code fix |
| 3 | Call behavior forwards entire payload as JSON body when no explicit `body` field configured | `lang-app/src/behaviors.ts` | Code fix |
| 4 | Call behavior sets `Content-Type: application/json` header automatically | `lang-app/src/behaviors.ts` | Code fix |
| 5 | Behavior field schemas added to grammar.yaml (all 7 behaviors) | `lang-app/grammar.yaml` | Docs |
| 6 | Fan outputFormat added to grammar.yaml type definition | `lang-app/grammar.yaml` | Docs |
| 7 | Join outputFormat added to grammar.yaml type definition | `lang-app/grammar.yaml` | Docs |
| 8 | Edge properties (error, on, carries) added to grammar.yaml guide | `lang-app/grammar.yaml` | Docs |
| 9 | Updated rules in guide (fan format, join merge, call payload) | `lang-app/grammar.yaml` | Docs |
| 10 | Engine types updated (BehaviorDefinition +fields, GrammarTypeDefinition +outputFormat, GuideDefinition +edge-properties) | `engine/src/types.ts` | Types |
| 11 | Grammar types updated (same additions as engine) | `grammar/src/types.ts` | Types |
| 12 | Grammar parser updated to parse behavior fields, outputFormat, edge-properties | `grammar/src/parsing/grammar-parser.ts` | Parser |
| 13 | Module getSchemaData() updated to surface new fields | `lang-app/src/module.ts` | Schema |
| 14 | CLI reads handler path from `languages[0].config.handlers` in app.yaml | `runtime/src/cli.ts` | CLI fix |
| 15 | CLI glob regex fixed to strip `/*.ts` correctly | `runtime/src/cli.ts` | CLI fix |

### Verdict

**PASS** — All fixes verified. Fan→join merges into single result. Call forwards payload as JSON body. Grammar is complete with all 7 behavior field schemas, fan/join outputFormat, and edge-property documentation. CLI reads handler path from app.yaml. No regressions. 8 new tests (4 join-merge + 4 call behavior). Ready for Phase 12.
