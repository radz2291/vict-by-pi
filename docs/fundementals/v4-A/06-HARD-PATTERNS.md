# Hard Patterns — Fan, Join, Gate, Error Paths

## What This Document Covers

The four patterns that previous Vict versions couldn't represent in the graph. Each is a piece type that uses one of the engine's delivery primitives. Each is visible in the blueprint — no hidden logic.

---

## 1. Fan — Parallel Split

**What it does:** Receives a payload with an array field. Splits into one signal per element. All signals run in parallel.

**Delivery primitive:** Parallel. The engine fires all targets simultaneously and awaits all.

### Blueprint example

```yaml
pieces:
  - id: fetch-orders
    type: transform
    does: Fetch today's orders
    handler: fetchOrders
    output: order-list

  - id: charge-each
    type: fan
    does: Charge each order
    properties:
      over: items
      as: order
    input: order-list
    output: charge-result

  - id: charge-customer
    type: transform
    does: Charge one customer
    handler: chargeCustomer
    input: order
    output: charge-result

  - id: all-done
    type: join
    does: Wait for all charges
    input: charge-result
    output: charge-summary

  - id: send-summary
    type: sink
    does: Email summary to merchant
    handler: emailSummary
    input: charge-summary

flows:
  - name: order-processing
    connections:
      - { from: fetch-orders, to: charge-each, carries: order-list }
      - { from: charge-each, to: charge-customer, carries: order }
      - { from: charge-customer, to: all-done, carries: charge-result }
      - { from: all-done, to: send-summary, carries: charge-summary }
```

### What the graph shows

```
fetch-orders → charge-each (fan) ─┬→ charge-customer → all-done (join) → send-summary
                                   ├→ charge-customer → all-done
                                   └→ charge-customer → all-done
```

The fan splits one signal into N. The join collects N back into one.

### How the fan processor works

```ts
async function processFan(node, payload, ctx) {
  const piece = ctx.pieces.get(node.id);
  const arrayField = piece.properties.over;
  const itemName = piece.properties.as;
  const items = payload[arrayField] ?? [];

  const outgoing = ctx.getOutgoing(node.id);

  // Create one target per item, using parallel delivery mode
  const targets = items.map((item, i) => ({
    edgeId: outgoing[0].id,  // fan has one outgoing wire pattern
    payload: { [itemName]: item, ...withoutField(payload, arrayField) },
  }));

  return { result: payload, targets, deliveryMode: 'parallel' };
}
```

The processor tells the engine to use parallel delivery. The engine handles the concurrent execution.

### Failure semantics

One item fails → that item's error flows to the fan's error wire (if wired). Other items continue. The join receives successful results + error signals.

If the fan has no error wire, failed items are lost. The join still waits for all expected signals — the failed ones arrive as error-signals in the collected results.

---

## 2. Join — Parallel Merge

**What it does:** Waits for all expected signals. Merges them into one output.

**Delivery primitive:** Collected. The engine accumulates signals until the expected count is reached, then emits.

### How the join processor works

```ts
async function processJoin(node, payload, ctx) {
  const incomingCount = ctx.getIncoming(node.id).length;

  return {
    result: payload,
    targets: [],
    deliveryMode: 'collected',
    expectCount: incomingCount,
  };
}
```

The join tells the engine how many signals to expect (auto-detected from incoming wires). The engine collects that many, then delivers the merged result.

### The merged output

When all signals are collected, the join produces:

```ts
{
  results: [...],        // all successful results
  errors: [...],         // all error-signals from failed items
  count: number,         // total signals received
  successCount: number,  // successful signals
  errorCount: number     // failed signals
}
```

Both results and errors are present. The downstream piece can handle both or focus on results.

### Example: charge summary

```yaml
# all-done receives the merged output from join
# output contract:
#   results: array of charge-result
#   errors: array of error-signal
#   count: number
```

The `send-summary` handler reads `results` for successful charges and `errors` for failures, then sends a combined email.

---

## 3. Gate — Suspended Execution

**What it does:** Pauses execution until an external signal arrives or a timeout fires.

**Delivery primitive:** Suspended. The engine holds state and resumes when triggered.

### Blueprint example

```yaml
pieces:
  - id: escalate
    type: transform
    does: Send to human agent
    handler: notifyAgent
    output: escalation-signal

  - id: wait-for-response
    type: gate
    does: Wait for agent response
    properties:
      timeout: 3600              # seconds (1 hour)
    input: escalation-signal
    output: agent-response

  - id: apply-response
    type: transform
    does: Apply agent's resolution
    handler: applyResolution
    input: agent-response

  - id: timeout-alert
    type: transform
    does: Alert manager about timeout
    handler: alertManager
    input: agent-response

flows:
  - name: escalation
    connections:
      - { from: escalate, to: wait-for-response, carries: escalation-signal }
      - { from: wait-for-response, to: apply-response, carries: agent-response, condition: responded }
      - { from: wait-for-response, to: timeout-alert, carries: agent-response, condition: timeout }
```

### What the graph shows

```
escalate → wait-for-response (gate) ─┬→ apply-response  (condition: responded)
                                      └→ timeout-alert   (condition: timeout)
```

The gate is visible. The human can see "the app pauses here." The timeout is a branch, not hidden error handling.

### How the gate processor works

```ts
async function processGate(node, payload, ctx) {
  const piece = ctx.pieces.get(node.id);
  const timeout = piece.properties?.timeout;

  return {
    result: payload,
    targets: [],
    deliveryMode: 'suspended',
    gateId: node.id,
    timeout,
  };
}
```

The processor tells the engine to suspend. The engine registers the gate and starts a timeout timer.

### How the gate resumes

Two ways:

1. **External injection:** `POST /execute { nodeId: 'wait-for-response', payload: {response: 'refund issued'} }`. The engine matches the injection to the suspended gate, fires the `responded` branch.

2. **Timeout:** After N seconds, the engine fires the `timeout` branch with `{ __timedOut: true }`.

In both cases, the gate's output wires carry the signal to the matching downstream piece.

### Error path for gates

If a gate's error wire is wired, any error during gate setup (invalid configuration, missing handler) flows there. The timeout is NOT an error — it's a normal branch. Errors are for genuine failures (misconfiguration, missing context).

---

## 4. Error Paths — Failure Is Visible

**What it does:** Every piece has an implicit error output. Wire it with `error: true` to handle failures in the graph. If not wired, the flow stops.

### The error-signal contract

Built into every grammar. No declaration needed.

```yaml
contracts:
  - name: error-signal
    fields:
      - name: pieceId
        type: string
        required: true
      - name: error
        type: string
        required: true
      - name: payload
        type: object
        required: true
      - name: timestamp
        type: string
        required: true
```

### Blueprint example

```yaml
flows:
  - name: checkout
    connections:
      # Happy path
      - { from: validate-order, to: charge-customer, carries: validated-order, condition: valid }
      - { from: charge-customer, to: send-receipt, carries: charge-result }

      # Failure paths
      - { from: validate-order, to: alert-support, carries: error-signal, error: true }
      - { from: charge-customer, to: alert-support, carries: error-signal, error: true }
      - { from: send-receipt, to: log-error, carries: error-signal, error: true }
```

### What the graph shows

```
validate-order ─┬→ charge-customer ─┬→ send-receipt
                 │                    │        │
                 │                    │        └→ log-error (error: true)
                 │                    │
                 │                    └→ alert-support (error: true)
                 │
                 └→ alert-support (error: true)
```

Both paths visible. Success flows forward. Failure flows to error handlers.

### How the engine handles errors

When a piece throws during processing:

1. Engine catches the error
2. Engine constructs error-signal: `{pieceId, error: String(error), payload, timestamp}`
3. Engine checks for outgoing wires with `error: true`
4. If found: deliver error-signal to the error handler piece
5. If not found: emit `node-error` event and stop the flow

### Error handling by delivery mode

| Delivery mode | What happens on failure | Error wire? |
|---|---|---|
| **Sequential** | Error flows to error wire. No wire = flow stops. | Optional |
| **Parallel (fan)** | Failed item's error flows to fan's error wire. Other items continue. Join gets results + errors. | Optional per fan |
| **Suspended (gate)** | Timeout fires `condition: timeout` branch. Setup errors flow to error wire. | Optional |
| **Collected (join)** | No error wire needed. Errors are part of the merged output: `{results, errors}`. | Not applicable |

### Error handler pieces can use behaviors

```yaml
- id: alert-support
  type: transform
  does: Alert support team about failures
  behavior:
    type: call
    fields:
      url: "https://hooks.slack.com/services/..."
      method: POST
      body:
        text: "'Error at ' + pieceId + ': ' + error"
  input: error-signal
```

The error handler is a declarative behavior — an HTTP call to Slack. No handler code needed.

---

## Composition Example: Full Escalation Flow

```yaml
pieces:
  - id: ticket-arrives
    type: source
    does: Customer submits a support ticket
    output: raw-ticket

  - id: categorize
    type: transform
    does: AI categorizes the ticket
    behavior:
      type: route
      fields:
        field: category
        branches: { billing: billing, technical: technical, _: general }
    input: raw-ticket
    output: categorized-ticket

  - id: auto-resolve-billing
    type: transform
    does: Auto-resolve billing tickets
    handler: autoResolveBilling
    input: categorized-ticket
    output: resolution

  - id: escalate-to-engineer
    type: transform
    does: Send to on-call engineer
    behavior:
      type: call
      fields:
        url: "https://api.pagerduty.com/incidents"
        method: POST
        headers:
          Authorization: "'Token ' + {{config.PAGERDUTY_KEY}}"
        body: payload
    input: categorized-ticket
    output: escalation-signal

  - id: wait-for-engineer
    type: gate
    does: Wait for engineer response (1 hour max)
    properties:
      timeout: 3600
    input: escalation-signal
    output: engineer-response

  - id: apply-resolution
    type: transform
    does: Apply the resolution
    handler: applyResolution
    input: resolution

  - id: timeout-manager
    type: transform
    does: Escalate timeout to VP
    behavior:
      type: call
      fields:
        url: "https://hooks.slack.com/..."
        method: POST
        body: { text: "'Engineer did not respond to ticket ' + payload.ticketId" }
    input: engineer-response

  - id: error-handler
    type: transform
    does: Log all errors to monitoring
    behavior:
      type: call
      fields:
        url: "https://api.datadog.com/logs"
        method: POST
        body: { message: "'ERROR: ' + error + ' at ' + pieceId" }
    input: error-signal

flows:
  - name: support-flow
    connections:
      - { from: ticket-arrives, to: categorize, carries: raw-ticket }
      - { from: categorize, to: auto-resolve-billing, carries: categorized-ticket, condition: billing }
      - { from: categorize, to: escalate-to-engineer, carries: categorized-ticket, condition: technical }
      - { from: auto-resolve-billing, to: apply-resolution, carries: resolution }
      - { from: escalate-to-engineer, to: wait-for-engineer, carries: escalation-signal }
      - { from: wait-for-engineer, to: apply-resolution, carries: engineer-response, condition: responded }
      - { from: wait-for-engineer, to: timeout-manager, carries: engineer-response, condition: timeout }

      # Error paths
      - { from: categorize, to: error-handler, carries: error-signal, error: true }
      - { from: auto-resolve-billing, to: error-handler, carries: error-signal, error: true }
      - { from: escalate-to-engineer, to: error-handler, carries: error-signal, error: true }
```

This flow shows everything:
- **Branching:** categorize routes by category
- **Behaviors:** call (PagerDuty), call (Slack), route (categorize)
- **Suspended execution:** gate waits for engineer
- **Error paths:** all critical pieces wired to error handler
- **The full story is visible in the graph**
