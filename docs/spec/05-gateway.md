# @vict/runtime — HTTP Surface

## Where HTTP Lives

HTTP routing lives in `@vict/runtime`. It's ~100 lines of routing code — not a separate package.

```
Runtime boots the app, then serves it over HTTP.
One process. One port. All endpoints.
```

---

## All Endpoints

### Agent endpoints (grammar + state)

| Method | Path | Purpose | Source |
|---|---|---|---|
| `GET` | `/grammar` | Merged grammar from all languages: types, contracts, behaviors, guide | grammar.yaml files |
| `GET` | `/state` | Live pieces, stores, events | running engine |
| `GET` | `/trace/:id` | Follow graph from a piece, with contracts | running engine |

### Execution endpoints

| Method | Path | Purpose | Notes |
|---|---|---|---|
| `POST` | `/execute` | Inject data, run the full delivery loop | Returns events + errors |
| `POST` | `/test/:id` | Test one piece in isolation | No side effects. No state mutation. |
| `POST` | `/check` | Validate a proposed blueprint without loading | Dry run |

### Live editing endpoints

| Method | Path | Purpose | Notes |
|---|---|---|---|
| `GET` | `/graph` | Current live graph as editable YAML | Round-trippable with /edit |
| `POST` | `/edit` | Add/remove pieces and wires | Atomic. State preserved. |
| `POST` | `/resume/:gateId` | Resume a suspended gate | Inject external signal |

### POST /resume/:gateId

Resume a suspended gate by injecting an external signal.

When a flow hits a `gate` piece, execution suspends until an external signal arrives. Use this endpoint to resume the gate and continue the flow.

**Request:**

```
POST /resume/wait-for-approval
Content-Type: application/json

{ "payload": { "response": "approved", "agent": "bob" } }
```

**Success response (gate found and resumed):**

```json
{
  "resumed": true,
  "gateId": "wait-for-approval",
  "branch": "responded",
  "events": [
    { "t": 0, "event": { "type": "node-processed", "nodeId": "wait-for-approval", "payload": { "response": "approved", "agent": "bob" } } },
    { "t": 5, "event": { "type": "node-processed", "nodeId": "apply", "payload": { "response": "approved", "agent": "bob", "applied": true } } }
  ]
}
```

**Error response (gate not found or not suspended):**

```json
{
  "resumed": false,
  "gateId": "wait-for-approval",
  "error": "Gate 'wait-for-approval' is not suspended"
}
```

**Determining which branch was taken:**
- `branch: "responded"` — the gate received the payload and continued
- `branch: "timeout"` — the gate timed out (if it had a timeout configured)

**Gate timeout:** If a gate has a `timeout` property (in seconds), it will auto-resume with `{ __timedOut: true }` when the timer expires. The timeout branch fires as a normal delivery (not an error).

### Playbook endpoints

| Method | Path | Purpose | Notes |
|---|---|---|---|
| `GET` | `/playbooks` | Playbook catalog (lightweight entries) + composition hints | Returns `{ patterns: [...], composition: [...] }` |
| `GET` | `/playbooks/:name` | Full playbook entry | Returns full entry with graph, choices, variants |

### Playbook catalog response

```json
{
  "patterns": [
    { "name": "search-with-external-api", "tags": ["source", "function", "call", "sink", "error-handling"], "when": "The task needs an entry point..." },
    { "name": "passthrough-pipeline", "tags": ["source", "function", "sink", "transform"], "when": "The task needs to accept input..." }
  ],
  "composition": [
    { "combine": ["passthrough-pipeline", "error-to-local-store"], "when": "pipeline steps need error storage", "hint": "Add an error wire from the failing step to a function with write behavior..." }
  ]
}
```

### Playbook entry response

```json
{
  "name": "search-with-external-api",
  "tags": ["source", "function", "call", "sink", "error-handling"],
  "when": "The task needs an entry point...",
  "reasoning": "1. User input → need a source...",
  "graph": { "pieces": [...], "wires": [...] },
  "choices": ["${entry}: what triggers the search?", ...],
  "variants": [{ "name": "search-with-local-store", "when": "...", "changes": [...] }]
}
```

### Event endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/event-log` | Recorded events with timestamps |
| `DELETE` | `/event-log` | Clear the event log |

---

## Endpoint Details

### POST /edit

**Request:**

The edit batch uses flat `NodeDefinition` and `EdgeDefinition` objects distinguished by fields:
- **Node**: has `type` field
- **Edge**: has `from` and `to` fields

```json
{
  "add": [
    {
      "id": "validate-order",
      "type": "function",
      "properties": {
        "does": "Check order is valid",
        "input": "raw-order",
        "output": "validated-order",
        "behavior": {
          "type": "route",
          "fields": { "field": "items.length", "branches": { "0": "empty", "_": "valid" } }
        }
      }
    },
    {
      "id": "order-flow:order-source->validate-order:1",
      "from": "order-source",
      "to": "validate-order",
      "properties": { "carries": "raw-order" },
      "scope": "checkout"
    },
    {
      "id": "checkout:charge->alert-support:2",
      "from": "charge",
      "to": "alert-support",
      "properties": { "carries": "error-signal", "error": true },
      "scope": "checkout"
    }
  ],
  "remove": [
    { "type": "edge", "id": "order-flow:order-source->charge:0" }
  ]
}
```

**Node fields (add):**
- `id` (required) — piece identifier
- `type` (required) — piece type from grammar (source, function, sink, store, external, fan, gate, join)
- `properties` (optional) — key-value properties carried by the node
- `children` (optional) — child node IDs for composition

**Edge fields (add):**
- `id` (optional) — edge identifier, auto-generated if omitted
- `from` (required) — source node ID
- `to` (required) — target node ID
- `properties` (optional) — key-value properties (carries, on, error)
- `scope` (optional) — flow name scope

**Remove fields:**
- `{ "type": "node", "id": "piece-id" }` — remove a node and its connected edges
- `{ "type": "edge", "id": "edge-id" }` — remove an edge

**Success response:**

```json
{
  "applied": true,
  "changes": {
    "added": ["validate-order", "order-flow:order-source->validate-order:1", "checkout:charge->alert-support:2"],
    "removed": ["order-flow:order-source->charge:0"]
  },
  "errors": [],
  "state": {
    "storesPreserved": true,
    "gatesPreserved": true,
    "joinsPreserved": true
  }
}
```

**Failure response:**

```json
{
  "applied": false,
  "changes": { "added": [], "removed": [] },
  "errors": [
    {
      "message": "Invalid connection: function → external (validate-order → api-handler)"
    }
  ]
}
```

Atomic: if anything in the batch fails, **nothing** applies. State is preserved.

**After a successful edit**, the grammar's piece map is synced with the engine's nodes. Live-edited pieces become fully processable by their type processors (store, fan, gate, etc.).

### POST /test/:id

**Request:**

```json
POST /test/validate-order
{ "payload": { "items": [], "customer": "alice@example.com" } }
```

**Response:**

```json
{
  "pieceId": "validate-order",
  "output": { "branch": "empty", "items": [], "customer": "alice@example.com" },
  "targets": [
    { "edgeId": "validate-order→reject-order", "condition": "empty", "payload": { "branch": "empty", "items": [] } }
  ],
  "contract": { "declared": "validated-order", "valid": true },
  "sideEffects": false,
  "duration": 3
}
```

**Contract violation response:**

```json
{
  "pieceId": "my-handler",
  "output": "unexpected string",
  "contract": {
    "declared": "formatted-message",
    "valid": false,
    "errors": ["Expected object with {display: string, timestamp: string}, got string"]
  }
}
```

### GET /graph

Returns the live graph in the same YAML format the agent writes. Round-trippable.

```yaml
pieces:
  - id: order-source
    type: source
    does: Customer submits an order
    output: raw-order

  - id: validate-order
    type: function
    does: Check order is valid
    behavior:
      type: route
      fields:
        field: items.length
        branches: { "0": empty, "_": valid }
    input: raw-order
    output: validated-order

  - id: charge
    type: function
    does: Charge via Stripe
    handler: chargeCustomer
    input: validated-order
    output: charge-result

  - id: send-receipt
    type: sink
    does: Email receipt
    behavior:
      type: call
      fields:
        url: "https://api.email.example.com/send"
        method: POST
    input: charge-result

  - id: alert-support
    type: function
    does: Alert support on failure
    behavior:
      type: call
      fields:
        url: "https://hooks.slack.com/..."
        method: POST
    input: error-signal

flows:
  - name: checkout
    connections:
      - { from: order-source, to: validate-order, carries: raw-order }
      - { from: validate-order, to: charge, carries: validated-order, condition: valid }
      - { from: validate-order, to: alert-support, carries: error-signal, condition: empty }
      - { from: charge, to: send-receipt, carries: charge-result }
      - { from: charge, to: alert-support, carries: error-signal, error: true }
```

### POST /execute

**Request:**

```json
{ "nodeId": "order-source", "payload": { "items": [{"sku": "A", "qty": 2}], "customer": "alice@test.com" } }
```

**Response:**

```json
{
  "success": true,
  "events": [
    { "t": 0, "event": { "type": "node-processed", "nodeId": "order-source" } },
    { "t": 12, "event": { "type": "node-processed", "nodeId": "validate-order" } },
    { "t": 45, "event": { "type": "node-processed", "nodeId": "charge" } },
    { "t": 230, "event": { "type": "node-processed", "nodeId": "send-receipt" } },
    { "t": 235, "event": { "type": "flow-done", "nodeId": "send-receipt" } }
  ],
  "errors": [],
  "duration": 235
}
```

---

## The CLI

```
npx tsx runtime/src/cli.ts ./my-app --port=4321
```

Reads `blueprint.yaml` and `grammar.yaml`. Discovers handlers from `./my-app/handlers/`. Boots everything. Serves HTTP. One command.

This is the **runtime CLI** — it boots the server. The **agent CLI** (`npx tsx agent/src/cli.ts`) is a separate tool for interacting with a running server. See `08-cli.md`.

### Handler Discovery

Handlers live in the app's `handlers/` directory:

```
my-app/
  blueprint.yaml
  grammar.yaml         (optional, uses default if omitted)
  handlers/
    validate.ts
    charge.ts
    send-message.ts
  effects/
    log.ts
```

File name (without `.ts`/`.js`) becomes the handler name. `handlers/charge.ts` → handler name `charge`. Function pieces reference this via `handler: charge`.

**Important:** Use `handlers/` not `src/handlers/`. The CLI discovers handlers from `{appDir}/handlers/`.

---

## State Survival Guarantees

| State | Survives /edit? | Survives /execute? |
|---|---|---|
| Store contents | ✓ Always | ✓ Always |
| Gate pending signals | ✓ Always | N/A (gate resolves during execute) |
| Join partial collections | ✓ Always | N/A (join fills during execute) |
| Event log | ✓ Always | ✓ Appended |
| Active flow | ✓ Always | ✓ May change via execute |

| What doesn't survive /edit | Why |
|---|---|
| Removing a piece mid-processing | Refused. Wait for processing to finish. |
| Removing a store with data | Refused. Clear the store first. |
| Changing a contract that breaks existing wires | Rejected. Fix the wires in the same edit batch. |
