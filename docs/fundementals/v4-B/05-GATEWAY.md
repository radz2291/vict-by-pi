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

### Event endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/event-log` | Recorded events with timestamps |
| `DELETE` | `/event-log` | Clear the event log |

---

## Endpoint Details

### POST /edit

**Request:**

```json
{
  "add": [
    {
      "piece": {
        "id": "validate-order",
        "type": "function",
        "does": "Check order is valid",
        "input": "raw-order",
        "output": "validated-order",
        "properties": {
          "behavior": {
            "type": "route",
            "fields": { "field": "items.length", "branches": { "0": "empty", "_": "valid" } }
          }
        }
      }
    },
    {
      "wire": {
        "from": "order-source",
        "to": "validate-order",
        "carries": "raw-order",
        "flow": "checkout"
      }
    },
    {
      "wire": {
        "from": "charge",
        "to": "alert-support",
        "carries": "error-signal",
        "error": true,
        "flow": "checkout"
      }
    }
  ],
  "remove": [
    { "wire": { "from": "order-source", "to": "charge" } }
  ]
}
```

**Success response:**

```json
{
  "applied": true,
  "changes": {
    "added": ["piece:validate-order", "wire:order-source→validate-order", "wire:charge→alert-support"],
    "removed": ["wire:order-source→charge"]
  },
  "state": {
    "storesPreserved": true,
    "gatesPreserved": true,
    "joinsPreserved": true
  }
}
```

**Failure response (contract mismatch):**

```json
{
  "applied": false,
  "changes": { "added": [], "removed": [] },
  "errors": [
    {
      "message": "Wire 'validate-order → charge': source outputs 'validated-order' ({items: array, customer: string}), target accepts 'raw-order' ({text: string}). Missing field: text.",
      "wire": "validate-order→charge"
    }
  ]
}
```

Atomic: if anything in the batch fails, nothing applies.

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

```bash
npx vict ./my-app --port 4321
```

Reads app.yaml. Boots everything. Serves HTTP. One command.

```ts
// cli.ts
const appYaml = readFileSync(resolve(appDir, 'app.yaml'), 'utf-8');
const app = await boot(appYaml);
const server = serve(app, { port });
console.log(`Vict on ${server.url}`);
```

No language-specific imports. No boot factories. The runtime reads app.yaml and boots whatever is declared.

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
