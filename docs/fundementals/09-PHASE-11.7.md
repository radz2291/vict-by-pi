# Phase 11.7 — Fix Remaining Bugs and Grammar Documentation

## Before you start

1. Phase 11.6 completed. Gate branch filtering, resume payload, suspension indicator, and edit persistence all working. Fresh Phase 11 run (results-03) passed all 4 scenarios.
2. READ the full results: `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase11-results-03.md`
3. Run tests to confirm baseline:
   ```bash
   cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/grammar && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/lang-app && npm test
   cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npm test
   ```
   Record the counts. No regression allowed.

## Purpose

Phase 11 with fresh eyes found 8 gaps. Phase 11.5 and 11.6 fixed 5. This phase fixes the remaining 3: one code bug (join), one code bug (call behavior), and one documentation gap (grammar.yaml missing behavior schemas, fan output format, and edge properties). After this phase, an agent can use the framework without guessing.

## The 5 fixes

| # | What | Type | Where |
|---|---|---|---|
| 6 | Join doesn't merge fan outputs into single result | Code bug | `lang-app/src/processors/join.ts` |
| 8 | `call` behavior doesn't forward payload as HTTP body | Code bug | `lang-app/src/behaviors.ts` (call behavior) |
| 1/3 | Behavior field schemas missing from `/grammar` response | Docs | `lang-app/grammar.yaml` |
| 5 | Fan output format not documented | Docs | `lang-app/grammar.yaml` |
| 7 | Edge properties (error, on, carries) not documented | Docs | `lang-app/grammar.yaml` |

## Step 1: Fix join — collect all fan outputs, emit single merged result

### The problem

When a fan splits an array into individual items and each flows through a function to a join, the join passes each item through individually. The pieces after join fire once per fan item, not once with a merged result.

Example:
```
source → fan (over: items, as: item) → function → join → sink
```
Fan splits `[A, B]` into 2 deliveries. Function processes each. Join receives 2 inputs. Currently: join emits each individually, so sink fires 2 times.

Expected: join collects all 2 inputs, emits `{ items: [resultA, resultB] }` once, so sink fires 1 time.

### How to verify the current state

Check if Phase 11.6's join fix was implemented. Read the join processor:

```bash
cat /Users/YBRJ/Desktop/RZ/Vict/lang-app/src/processors/join.ts
```

If it collects and merges — the fix exists but may have a bug. Debug why merge isn't working.
If it passes through — the fix wasn't implemented. Implement it.

### The fix

The join processor must:

1. **Know how many inputs to expect.** When a fan delivers items, each delivery creates a pending entry at the join. The join needs to know the total count. This can come from:
   - `__fanTotal` metadata on the incoming payload (set by the fan processor)
   - A `expectedCount` property on the join piece
   - The number of incoming edges (if the join has multiple explicit inputs)

   Use `__fanTotal` as the primary source. Fall back to `expectedCount` if no fan metadata. Fall back to pass-through if neither exists.

2. **Collect each input as it arrives.** Store `{ joinId: { collected: [], expectedCount: N } }`. Each time a delivery arrives at the join, add it to `collected`.

3. **Emit when all inputs are collected.** When `collected.length === expectedCount`, emit `{ items: collected }` to all downstream targets. Clear the pending entry.

4. **Handle edge cases:**
   - If `expectedCount === 1` (degenerate case), emit on first arrival
   - If no fan metadata and no `expectedCount` property, pass through immediately (backward compatible)
   - If a delivery arrives but the join has no pending entry, create one with `expectedCount` from `__fanTotal`

### Implementation

The join processor needs state to track pending collections. This state should live on the engine's delivery runtime or in a store-like mechanism on the join piece itself.

The most natural approach: use a store keyed by the piece ID. When the first fan item arrives at the join, create a collection entry. On each subsequent arrival, append. When the count matches `__fanTotal`, emit and clear.

However, the engine's delivery loop is sequential per flow — it doesn't actually deliver fan items in parallel. The fan processor delivers items one at a time through the same flow. So the join can track count per-flow using the flow context.

Read `engine/src/runtime.ts` to understand how the delivery loop works, then implement the collection logic in the join processor.

### Tests to write

Write these in `lang-app/tests/join.test.ts`:

```ts
describe('Join processor', () => {
  it('collects all fan outputs and emits a single merged result', async () => {
    // Build: source → fan → function → join → sink
    // Source emits { items: [A, B, C] }
    // Fan splits into 3 deliveries
    // Function processes each
    // Join collects all 3 and emits { items: [resultA, resultB, resultC] }
    // Sink receives exactly ONE delivery
  });

  it('waits for all expected inputs before emitting', async () => {
    // Send 2 of 3 expected inputs to join
    // Verify: no output emitted yet
    // Send 3rd input
    // Verify: one merged output emitted
  });

  it('passes through when no fan upstream (no __fanTotal)', async () => {
    // Build: source → join → sink (no fan)
    // Join should pass input through immediately
  });

  it('handles fan with single item (degenerate case)', async () => {
    // Fan with array of 1 item
    // Join collects 1, emits { items: [result] }
  });

  it('preserves each item in the merged result', async () => {
    // Fan splits [{sku: "A"}, {sku: "B"}]
    // Each item processed by function (adds .processed: true)
    // Join merges to { items: [{sku: "A", processed: true}, {sku: "B", processed: true}] }
  });
});
```

### Verify

1. Build: `source → fan → function → join → sink`
2. `POST /execute` with `{ items: [{sku: "A", qty: 1}, {sku: "B", qty: 2}] }`
3. The sink must receive exactly ONE delivery with `{ items: [{...processed A}, {...processed B}] }`
4. `GET /event-log` — must show: source → fan (split) → function (×2) → join (merge) → sink (×1)

## Step 2: Fix call behavior — forward payload as HTTP request body

### The problem

The `call` behavior makes HTTP requests to external services but doesn't forward the incoming payload as the request body. When called with a payload like `{name: "Alice"}`, the HTTP request goes out with an empty body (or `data: ""`). The receiving service gets no data.

### The fix

In `lang-app/src/behaviors.ts`, the `call` behavior implementation should:

- For `POST`, `PUT`, `PATCH` methods: forward the payload as the request body (JSON-encoded)
- For `GET`, `DELETE` methods: forward the payload as query parameters
- Set `Content-Type: application/json` header for JSON bodies
- Merge any `headers` from the behavior config with the default headers

The behavior config in the blueprint specifies:
```yaml
behavior:
  type: call
  fields:
    url: "https://api.example.com/endpoint"
    method: POST
    headers:
      Authorization: "Bearer {{token}}"
```

The implementation should:
1. Take the incoming payload
2. JSON.stringify it
3. Send it as the body for POST/PUT/PATCH
4. For GET/DELETE, convert payload fields to URL query params
5. Include any configured headers

### Tests to write

Add to `lang-app/tests/behaviors.test.ts`:

```ts
describe('call behavior', () => {
  it('forwards payload as JSON body for POST requests', async () => {
    // Mock fetch/http
    // Call behavior with method: POST, url: "https://test.example/api"
    // Input payload: { name: "Alice", action: "create" }
    // Verify: request body is JSON.stringify(input payload)
    // Verify: Content-Type header is application/json
  });

  it('forwards payload as query params for GET requests', async () => {
    // Call behavior with method: GET, url: "https://test.example/api"
    // Input payload: { name: "Alice" }
    // Verify: URL includes ?name=Alice or similar
    // Verify: no request body
  });

  it('merges configured headers with default headers', async () => {
    // Call behavior with headers: { Authorization: "Bearer token123" }
    // Verify: request includes both Content-Type: application/json and Authorization
  });

  it('handles response from external service', async () => {
    // Mock returns { status: "ok", id: "123" }
    // Verify: call behavior returns the response as its output
  });

  it('handles external service errors gracefully', async () => {
    // Mock returns 500 error
    // Verify: call behavior returns an error result, not an unhandled crash
  });
});
```

### Verify

1. Build a graph: `source → function[send-notification] → sink`
2. `send-notification` has behavior: `{ type: call, fields: { url: "https://httpbin.org/post", method: "POST" } }`
3. `POST /execute` with `{ message: "hello", user: "alice" }`
4. Check the behavior's output — it should contain the httpbin response with `json: { message: "hello", user: "alice" }` (proving the payload was sent as body)
5. If httpbin is unavailable, use a mock in the test

## Step 3: Add behavior field schemas to grammar.yaml

### The problem

`GET /grammar` returns behavior names and descriptions but doesn't include what fields each behavior accepts. An agent reading `/grammar` knows there's a `call` behavior but has no idea it needs `url` and `method`. The only way to discover this is trial and error (`/test`) or reading the GATEWAY.md spec — which an agent using only the HTTP API can't do.

### The fix

In `lang-app/grammar.yaml`, add a `fields` array to each behavior. Each field has: `name`, `type`, `required`, and `description`.

Update each behavior entry:

```yaml
behaviors:
  map:
    description: "Transform fields from input to output"
    fields:
      - name: mapping
        type: object
        required: true
        description: "Key-value pairs. Keys are output field names, values use {{inputField}} templates"
  call:
    description: "HTTP request to an external service"
    fields:
      - name: url
        type: string
        required: true
        description: "The URL to call"
      - name: method
        type: string
        required: true
        description: "HTTP method: GET, POST, PUT, PATCH, DELETE"
      - name: headers
        type: object
        required: false
        description: "HTTP headers. Values can use {{config.VAR}} for environment variables"
    body: "Incoming payload is forwarded as the request body (POST/PUT/PATCH) or query params (GET)"
  write:
    description: "Write data to a store"
    fields:
      - name: store
        type: string
        required: true
        description: "Name of the store to write to"
      - name: intent
        type: string
        required: true
        description: "Write mode: append (add to array), replace-all (overwrite entire store), upsert (update or add), delete (remove by key)"
  route:
    description: "Branch on a field value"
    fields:
      - name: field
        type: string
        required: true
        description: "Input field name to branch on"
      - name: branches
        type: object
        required: true
        description: "Map of field values to branch names. Use '_' as default"
  pick:
    description: "Select specific fields from input"
    fields:
      - name: fields
        type: array
        required: true
        description: "List of field names to keep from input"
  default:
    description: "Fill in missing fields with default values"
    fields:
      - name: values
        type: object
        required: true
        description: "Default values for missing fields. Existing fields are not overwritten"
  template:
    description: "Produce a string from a template with variable interpolation"
    fields:
      - name: template
        type: string
        required: true
        description: "Template string with {{field}} references from input"
```

Also update the `fan` type to document its output format:

```yaml
fan:
  description: "Split an array into individual items for parallel processing"
  connectsTo: [function, sink, external, fan]
  properties:
    over:
      type: string
      description: "Name of the input field containing the array to split"
    as:
      type: string
      description: "Name to wrap each element under in the output"
  outputFormat: "Each element is wrapped as {[as]: element, __fanIndex: number, __fanTotal: number}"
```

Also add the `join` type's expected behavior:

```yaml
join:
  description: "Collect all fan outputs and emit a single merged result"
  connectsTo: [function, sink, external]
  properties:
    expectedCount:
      type: number
      description: "Optional. Number of inputs to collect before emitting. If omitted, uses fan metadata"
  outputFormat: "Emits { items: [collectedResults] } when all inputs arrive"
```

### Make the schema surface in /grammar

After updating grammar.yaml, verify that `GET /grammar` now includes the `fields` array for each behavior and the `outputFormat` for fan and join.

If the `fields` data doesn't appear in the `/grammar` response, update the `getSchemaData()` method in `lang-app/src/module.ts` to include behavior fields in the schema output.

### Tests to write

```ts
describe('Grammar behavior field schemas', () => {
  it('includes fields for each behavior in /grammar response', async () => {
    // GET /grammar
    // Verify: each behavior has a fields array
    // Verify: call has fields with name, type, required, description
    // Verify: write has fields including intent with description of valid values
  });

  it('includes fan outputFormat in /grammar response', async () => {
    // GET /grammar
    // Verify: fan type has outputFormat field
    // Verify: outputFormat mentions __fanIndex and __fanTotal
  });

  it('includes join outputFormat in /grammar response', async () => {
    // GET /grammar
    // Verify: join type has outputFormat field
    // Verify: outputFormat mentions items array
  });
});
```

## Step 4: Add edge properties to grammar guide

### The problem

The `guide` section in grammar.yaml doesn't explain how to create error wires, conditional wires, or labeled connections. An agent using `/grammar` can't discover that `error: true` marks an error path, or that `on: "responded"` creates a conditional branch.

### The fix

Add an `edge-properties` section to the guide in `lang-app/grammar.yaml`:

```yaml
guide:
  procedures:
    add-handler:
      steps:
        - "Create src/handlers/[name].ts"
        - "Export default async function(input, ctx)"
        - "Return value must match piece's output contract"
      pitfalls:
        - "Filename must match properties.handler value"
        - "Output validated against declared contract at runtime"
    resume-gate:
      steps:
        - "Execute the flow normally — it will suspend at the gate"
        - "Check the response for suspended: true and suspendedAt: <gateId>"
        - "POST /resume/<gateId> with { payload: { ... }, condition: '<branch>' }"
        - "The condition must match one of the gate's outgoing edge conditions"
        - "Only the matching branch will fire"
        - "The resume payload is merged with the original — resume fields override"
      pitfalls:
        - "The condition field is required — without it, all branches fire"
        - "The gate must be suspended — resuming a non-suspended gate returns an error"
        - "The resume payload merges with the original — if both have the same field, resume wins"
  edge-properties:
    error:
      type: boolean
      values: [true]
      description: "Marks this wire as an error path. When the source piece throws an error, the error signal flows here instead of crashing the flow. Only function and external pieces can produce errors."
      example:
        from: run-search
        to: log-error
        carries: error-signal
        error: true
    on:
      type: string
      values: ["Any condition name defined by the source piece"]
      description: "Makes this wire conditional. Only fires when the condition matches. Used with gates (on: responded, on: timeout) and route behavior (on: branch-name)."
      example:
        from: wait-for-agent
        to: apply-response
        carries: agent-response
        on: responded
    carries:
      type: string
      description: "The contract name carried by this wire. Required when pieces declare input/output contracts. Optional when neither piece declares a contract."
  rules:
    - "One verb per behavior. Multiple steps = write a handler."
    - "Error paths optional. No error wire = flow stops on error."
    - "Gates suspend execution. Check response.suspended after execute."
    - "Fan outputs must be collected by a join. Use join after fan to merge results."
    - "Fan wraps each element as {[as]: element, __fanIndex, __fanTotal}"
    - "Join emits { items: [collectedResults] } when all inputs arrive"
```

### Verify

1. `GET /grammar`
2. Response must include `guide.edge-properties.error`
3. Response must include `guide.edge-properties.on`
4. Response must include `guide.edge-properties.carries`
5. Each edge property must have `type`, `description`, and `example`

### Tests to write

```ts
describe('Grammar guide edge properties', () => {
  it('includes edge-properties in /grammar response', async () => {
    // GET /grammar
    // Verify: guide.edge-properties exists
    // Verify: error, on, carries each have type, description, example
  });
});
```

## Step 5: Fix CLI handler path from app.yaml

### The problem

The CLI only looks for handlers in the `handlers/` directory. If `app.yaml` specifies `config.handlers: ./src/handlers/*.ts`, that path is ignored.

### The fix

In `runtime/src/cli.ts` (or wherever handler discovery happens), read the `config.handlers` path from the language config in `app.yaml`. Use it as the handler glob pattern. Fall back to `./handlers/*.ts` if not specified.

### Tests to write

```ts
describe('Handler discovery from app.yaml config', () => {
  it('finds handlers in default handlers/ directory', async () => {
    // app.yaml has no handlers config
    // Verify: handlers discovered from ./handlers/
  });

  it('finds handlers in src/handlers/ when config specifies it', async () => {
    // app.yaml has config.handlers: ./src/handlers/*.ts
    // Verify: handlers discovered from ./src/handlers/
  });
});
```

### Verify

1. Create a test app with `config.handlers: ./src/handlers/*.ts` in app.yaml
2. Place a handler in `src/handlers/test-handler.ts`
3. Boot the app
4. `GET /state` — the handler must be registered
5. `POST /test/test-handler` — must work

## Step 6: Run the full test suite

After all fixes, run every package's tests:

```bash
cd /Users/YBRJ/Desktop/RZ/Vict/engine && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/grammar && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/lang-app && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/lang-ai && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/lang-space && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/runtime && npm test
cd /Users/YBRJ/Desktop/RZ/Vict/agent && npm test
```

Record the counts. No regressions allowed.

## Step 7: Re-run Phase 11 Scenario D — the final verification

After all fixes, re-run Scenario D from Phase 11 with a fresh server.

### Fan → Join test

1. Build: `source[fetch-orders] → fan[charge-each] → function[charge-one] → join[all-done] → sink[summary]`
2. `POST /execute` with `{ items: [{sku: "A", qty: 1}, {sku: "B", qty: 2}] }`
3. **The join must emit ONE merged result.** The summary sink must fire exactly ONCE with `{ items: [...] }` containing both results.
4. `GET /event-log` — must show fan split, function ×2, join merge (1 event), sink (1 event)

### Call behavior test

1. Build: `source[trigger] → function[send-data] → sink[display]`
2. `send-data` has behavior: `{ type: call, fields: { url: "https://httpbin.org/post", method: "POST" } }`
3. `POST /execute` with `{ name: "Alice" }`
4. The call behavior must forward `{ name: "Alice" }` as the HTTP request body
5. The response must include the payload in httpbin's `json` or `data` field

### Grammar completeness test

1. `GET /grammar`
2. Behavior `call` must have `fields` array with `url`, `method`, `headers` (each with name, type, required, description)
3. Behavior `write` must have `fields` array with `store`, `intent` (intent must list valid values: append, replace-all, upsert, delete)
4. Type `fan` must have `outputFormat` field
5. Type `join` must have `outputFormat` field
6. `guide.edge-properties` must exist with `error`, `on`, `carries`
7. `guide.rules` must include rules about fan output format and join merging

### Write results

Append to `/Users/YBRJ/Desktop/RZ/Vict/docs/fundementals/v4-B/phase11-results-03.md`:

```markdown
---

## Phase 11.7 — Final Fix Verification

### Join merge
- Fan splits 3 items? yes/no
- Join collects all 3 and emits ONE merged result? yes/no
- Sink fires exactly once? yes/no

### Call behavior payload
- Call behavior forwards payload as HTTP body? yes/no
- Response from external service contains the sent data? yes/no

### Grammar completeness
- Behavior `call` has fields array? yes/no
- Behavior `write` has fields array including intent valid values? yes/no
- All 7 behaviors have fields? yes/no
- Type `fan` has outputFormat? yes/no
- Type `join` has outputFormat? yes/no
- guide.edge-properties exists with error, on, carries? yes/no
- guide.rules include fan and join rules? yes/no

### Handler path
- CLI respects config.handlers from app.yaml? yes/no

### Test counts

| Package | Before 11.7 | After 11.7 | Delta |
|---|---|---|---|
| engine | N | N | +N |
| grammar | N | N | +N |
| lang-app | N | N | +N |
| runtime | N | N | +N |

### Verdict

- **PASS** — All fixes verified. Fan→join merges. Call forwards payload. Grammar is complete. No behavior field is undocumented. No edge property is undocumented. Ready for Phase 12.
- **RETRY** — One or more fixes incomplete. List what needs more work.
```

**Do NOT proceed to Phase 12 until this verdict is PASS.** This is the last gate. After this, the framework is complete and the agent package can be built against a stable, fully documented API.

## What NOT to do

- Do NOT skip the join fix — fan→join is a core pattern and must work correctly
- Do NOT skip the call fix — `call` is the second most useful behavior after `write`. An empty request body is a data loss bug.
- Do NOT add behavior fields as a separate endpoint — they belong in the same `/grammar` response, inside each behavior entry
- Do NOT add `outputFormat` as a separate field — it belongs on the type definition, next to `description` and `properties`
- Do NOT make join a pass-through — it MUST collect and merge. A pass-through join defeats the fan→join pattern.
- Do NOT over-document — the grammar guide should explain what an agent needs to know, not implement the framework internally. Concise examples, not essays.